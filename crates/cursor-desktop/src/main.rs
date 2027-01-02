//! Native cross-platform desktop shell for Lilyco Cursor Studio (Linux AppImage / Windows MSI).
//! Starts the headless OpenAPI 3.1 `cursor-api` on an ephemeral localhost port (zero port conflicts)
//! and opens a native `tao` + `wry` WebView window pointing to the bundled independent frontend.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use cursor_api::{build_router, ApiState};
use tao::dpi::LogicalSize;
use tao::event::{Event, StartCause, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoop};
use tao::window::WindowBuilder;
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tracing::{info, warn};
use wry::WebViewBuilder;

/// Locate bundled `web/dist` directory cleanly across dev runs, AppImage, and Windows MSI installs.
fn resolve_web_dist() -> PathBuf {
    if let Ok(explicit) = std::env::var("LILYCO_WEB_DIST") {
        let p = PathBuf::from(explicit);
        if p.join("index.html").is_file() {
            return p;
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let candidates = [
                dir.join("../share/lilyco-cursor-studio/web"),
                dir.join("web"),
                dir.join("../web/dist"),
                dir.join("../../web/dist"),
            ];
            for c in candidates {
                if c.join("index.html").is_file() {
                    return c;
                }
            }
        }
    }
    PathBuf::from("web/dist")
}

/// Bind localhost API listener; falls back to ephemeral `:0` when a preferred port is busy.
async fn bind_local_listener(preferred_port: Option<u16>) -> Result<TcpListener, std::io::Error> {
    if let Some(port) = preferred_port {
        if let Ok(l) = TcpListener::bind(("127.0.0.1", port)).await {
            return Ok(l);
        }
        warn!("preferred port {port} busy, falling back to ephemeral localhost port");
    }
    TcpListener::bind(("127.0.0.1", 0)).await
}

fn parse_preferred_port() -> Option<u16> {
    std::env::var("LILYCO_PORT").ok()?.parse::<u16>().ok()
}

fn parse_auto_close_ms() -> Option<u64> {
    std::env::var("LILYCO_SMOKE_CLOSE_MS")
        .ok()?
        .parse::<u64>()
        .ok()
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--install-shortcut") {
        let st = cursor_api::install_shortcut()?;
        println!(
            "SHORTCUT_INSTALLED: menu={} desktop={} target={}",
            st.menu_path, st.desktop_path, st.target_exec
        );
        return Ok(());
    }
    if args.iter().any(|a| a == "--uninstall-shortcut") {
        let st = cursor_api::uninstall_shortcut()?;
        println!("SHORTCUT_UNINSTALLED: installed={}", st.installed);
        return Ok(());
    }

    tracing_subscriber::fmt()
        .with_env_filter(std::env::var("RUST_LOG").unwrap_or_else(|_| "info".to_string()))
        .init();

    let web_dist = resolve_web_dist();
    let preferred_port = parse_preferred_port();
    let auto_close_ms = parse_auto_close_ms();

    let (addr_tx, addr_rx) = oneshot::channel::<std::net::SocketAddr>();
    let (stop_tx, stop_rx) = oneshot::channel::<()>();

    let dist_for_srv = web_dist.clone();
    std::thread::spawn(move || {
        let rt = match tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
        {
            Ok(r) => r,
            Err(err) => {
                eprintln!("[E_DESKTOP_RT] failed to start tokio runtime: {err}");
                return;
            }
        };
        rt.block_on(async move {
            let listener = match bind_local_listener(preferred_port).await {
                Ok(l) => l,
                Err(err) => {
                    eprintln!("[E_DESKTOP_BIND] failed to bind localhost: {err}");
                    return;
                }
            };
            let Ok(addr) = listener.local_addr() else {
                return;
            };
            let _ = addr_tx.send(addr);
            let state = Arc::new(ApiState::default());
            state.cloud.set_local_port(addr.port());
            let router = build_router(state, Some(dist_for_srv));
            info!("lilyco-cursor-studio API listening on http://{addr}");
            let _ = axum::serve(listener, router)
                .with_graceful_shutdown(async move {
                    let _ = stop_rx.await;
                })
                .await;
        });
    });

    let addr = addr_rx.blocking_recv()?;
    let url = format!("http://{addr}/");
    info!(%url, web_dist = %web_dist.display(), "launching native desktop window");

    let event_loop = EventLoop::new();
    let window = WindowBuilder::new()
        .with_title("Lilyco Cursor Studio · 宠物鼠标指针桌面工坊")
        .with_inner_size(LogicalSize::new(1120.0, 760.0))
        .with_min_inner_size(LogicalSize::new(360.0, 560.0))
        .build(&event_loop)?;

    #[cfg(target_os = "linux")]
    let _webview = {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        let vbox = window.default_vbox().ok_or("missing GTK vbox container")?;
        WebViewBuilder::new().with_url(&url).build_gtk(vbox)?
    };

    #[cfg(not(target_os = "linux"))]
    let _webview = WebViewBuilder::new().with_url(&url).build(&window)?;

    let mut stop_tx = Some(stop_tx);
    let close_deadline =
        auto_close_ms.map(|ms| std::time::Instant::now() + Duration::from_millis(ms));

    event_loop.run(move |event, _, control_flow| {
        if let Some(deadline) = close_deadline {
            *control_flow = ControlFlow::WaitUntil(deadline);
            if std::time::Instant::now() >= deadline {
                if let Some(tx) = stop_tx.take() {
                    let _ = tx.send(());
                }
                *control_flow = ControlFlow::Exit;
                return;
            }
        } else {
            *control_flow = ControlFlow::Wait;
        }

        match event {
            Event::NewEvents(StartCause::Init) => {}
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if let Some(tx) = stop_tx.take() {
                    let _ = tx.send(());
                }
                *control_flow = ControlFlow::Exit;
            }
            _ => {}
        }
    });
}
