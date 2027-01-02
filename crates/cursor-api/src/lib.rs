//! Headless OpenAPI 3.1 REST service for Lilyco Cursor Studio (zero UI rendering).
//! Exposes `/openapi.json` and strongly-typed `/api/v1/*` endpoints with `deny_unknown_fields`.

pub mod cloud;

use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;

use axum::extract::{DefaultBodyLimit, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use cursor_core::linux::{build_linux_theme_tar, encode_xcursor};
use cursor_core::win::{build_install_inf, build_store_zip, encode_ani, encode_cur};
use cursor_core::{sanitize_theme_name, CursorFrame, CursorRole, Hotspot, PackEntry, SlotBundle};
pub use cursor_sys::{inspect_shortcut, install_shortcut, uninstall_shortcut, ShortcutStatus};
use cursor_sys::{ApplyResult, OsCursorStatus};
use flate2::write::GzEncoder;
use flate2::Compression;
use serde::{Deserialize, Serialize};
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};
use utoipa::{OpenApi, ToSchema};

/// Shared runtime configuration loaded from external `config/app.toml`.
#[derive(Debug)]
pub struct ApiState {
    pub version: String,
    pub inherits: String,
    pub site_url: String,
    pub win_reg_flag: String,
    pub cloud: cloud::CloudBridge,
}

impl Default for ApiState {
    fn default() -> Self {
        Self {
            version: env!("CARGO_PKG_VERSION").to_string(),
            inherits: "breeze_cursors,Adwaita,default".to_string(),
            site_url: "https://lilyco42.top/tools/?tool=cursor".to_string(),
            win_reg_flag: "0x00020000".to_string(),
            cloud: cloud::CloudBridge::from_env(),
        }
    }
}

/// Structured API error body (never exposes stack traces).
#[derive(Debug, Serialize, ToSchema)]
pub struct ApiErrorBody {
    pub code: String,
    pub message: String,
    pub hint: String,
}

struct ApiError {
    status: StatusCode,
    code: String,
    message: String,
    hint: String,
}

impl ApiError {
    fn bad_request(code: &str, msg: impl Into<String>, hint: &str) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            code: code.to_string(),
            message: msg.into(),
            hint: hint.to_string(),
        }
    }

    fn internal(code: &str, msg: impl Into<String>, hint: &str) -> Self {
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            code: code.to_string(),
            message: msg.into(),
            hint: hint.to_string(),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.status,
            Json(ApiErrorBody {
                code: self.code,
                message: self.message,
                hint: self.hint,
            }),
        )
            .into_response()
    }
}

/// Health & OS capability response DTO.
#[derive(Debug, Serialize, ToSchema)]
pub struct HealthResponse {
    pub ok: bool,
    pub version: String,
    pub os: String,
    pub desktop: String,
    pub active_theme: String,
    pub installed_themes: Vec<String>,
}

/// One RGBA frame payload encoded in base64 (strict DTO: `deny_unknown_fields`).
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct FrameInput {
    pub size: u16,
    pub hot_x: u16,
    pub hot_y: u16,
    pub delay_ms: u32,
    pub rgba_b64: String,
}

/// One cursor slot containing animation steps (each step holds 1..N DPI variants).
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SlotInput {
    pub role: CursorRoleDto,
    pub steps: Vec<Vec<FrameInput>>,
}

/// OpenAPI-documented cursor role enum.
#[derive(Debug, Clone, Copy, Deserialize, Serialize, ToSchema)]
pub enum CursorRoleDto {
    Arrow,
    Hand,
    IBeam,
    Wait,
    AppStarting,
    Unavailable,
}

impl From<CursorRoleDto> for CursorRole {
    fn from(v: CursorRoleDto) -> Self {
        match v {
            CursorRoleDto::Arrow => CursorRole::Arrow,
            CursorRoleDto::Hand => CursorRole::Hand,
            CursorRoleDto::IBeam => CursorRole::IBeam,
            CursorRoleDto::Wait => CursorRole::Wait,
            CursorRoleDto::AppStarting => CursorRole::AppStarting,
            CursorRoleDto::Unavailable => CursorRole::Unavailable,
        }
    }
}

/// Request payload for installing/switching or exporting a cursor theme.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ThemeBundleRequest {
    pub theme_name: String,
    pub slots: Vec<SlotInput>,
}

/// Request payload to switch to an already-installed OS cursor theme.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SwitchThemeRequest {
    pub theme_name: String,
}

/// OpenAPI response mirroring `cursor_sys::ApplyResult`.
#[derive(Debug, Serialize, ToSchema)]
pub struct ApplyResponse {
    pub theme_name: String,
    pub install_dir: String,
    pub switched: bool,
    pub note: String,
}

impl From<ApplyResult> for ApplyResponse {
    fn from(r: ApplyResult) -> Self {
        Self {
            theme_name: r.theme_name,
            install_dir: r.install_dir,
            switched: r.switched,
            note: r.note,
        }
    }
}

fn decode_slots(inputs: &[SlotInput]) -> Result<Vec<SlotBundle>, ApiError> {
    if inputs.is_empty() {
        return Err(ApiError::bad_request(
            "E_API_EMPTY_SLOTS",
            "at least one cursor slot is required",
            "load the built-in Orange Cat demo or upload an image first",
        ));
    }
    let mut bundles = Vec::with_capacity(inputs.len());
    for slot in inputs {
        let mut steps = Vec::with_capacity(slot.steps.len());
        for step in &slot.steps {
            let mut frames = Vec::with_capacity(step.len());
            for f in step {
                let rgba = B64.decode(&f.rgba_b64).map_err(|e| {
                    ApiError::bad_request(
                        "E_API_BAD_BASE64",
                        e.to_string(),
                        "send valid base64 RGBA",
                    )
                })?;
                let frame = CursorFrame {
                    size: f.size,
                    hotspot: Hotspot {
                        x: f.hot_x,
                        y: f.hot_y,
                    },
                    delay_ms: f.delay_ms,
                    rgba,
                };
                frame.validate().map_err(|e| {
                    ApiError::bad_request(
                        "E_API_BAD_FRAME",
                        e.to_string(),
                        "check size and RGBA bytes",
                    )
                })?;
                frames.push(frame);
            }
            if !frames.is_empty() {
                steps.push(frames);
            }
        }
        if !steps.is_empty() {
            bundles.push(SlotBundle {
                role: slot.role.into(),
                steps,
            });
        }
    }
    if bundles.is_empty() {
        return Err(ApiError::bad_request(
            "E_API_EMPTY_FRAMES",
            "no valid cursor frames provided",
            "ensure each slot has at least one RGBA frame",
        ));
    }
    Ok(bundles)
}

/// Cross-platform desktop & start-menu shortcut status DTO.
#[derive(Debug, Serialize, ToSchema)]
pub struct ShortcutStatusDto {
    pub ok: bool,
    pub installed: bool,
    pub menu_path: String,
    pub desktop_path: String,
    pub target_exec: String,
}

impl From<ShortcutStatus> for ShortcutStatusDto {
    fn from(s: ShortcutStatus) -> Self {
        Self {
            ok: true,
            installed: s.installed,
            menu_path: s.menu_path,
            desktop_path: s.desktop_path,
            target_exec: s.target_exec,
        }
    }
}

#[utoipa::path(
    get,
    path = "/api/v1/system/shortcut",
    responses((status = 200, description = "Desktop & Start Menu shortcut registration status", body = ShortcutStatusDto))
)]
async fn get_shortcut_status() -> Json<ShortcutStatusDto> {
    Json(cursor_sys::inspect_shortcut().into())
}

#[utoipa::path(
    post,
    path = "/api/v1/system/shortcut",
    responses((status = 200, description = "Registered Desktop & Start Menu shortcuts", body = ShortcutStatusDto))
)]
async fn post_install_shortcut() -> Result<Json<ShortcutStatusDto>, ApiError> {
    let st = cursor_sys::install_shortcut().map_err(|e| {
        ApiError::internal(
            "E_SHORTCUT_INSTALL",
            e.to_string(),
            "check write permissions for user applications and desktop folders",
        )
    })?;
    Ok(Json(st.into()))
}

#[utoipa::path(
    delete,
    path = "/api/v1/system/shortcut",
    responses((status = 200, description = "Removed Desktop & Start Menu shortcuts", body = ShortcutStatusDto))
)]
async fn delete_uninstall_shortcut() -> Result<Json<ShortcutStatusDto>, ApiError> {
    let st = cursor_sys::uninstall_shortcut().map_err(|e| {
        ApiError::internal(
            "E_SHORTCUT_UNINSTALL",
            e.to_string(),
            "check write permissions for user shortcut folders",
        )
    })?;
    Ok(Json(st.into()))
}

#[utoipa::path(
    get,
    path = "/api/v1/health",
    responses((status = 200, description = "OS cursor status and API health", body = HealthResponse))
)]
async fn get_health(State(st): State<Arc<ApiState>>) -> Json<HealthResponse> {
    let os: OsCursorStatus = cursor_sys::inspect_status();
    Json(HealthResponse {
        ok: true,
        version: st.version.clone(),
        os: os.os,
        desktop: os.desktop,
        active_theme: os.active_theme,
        installed_themes: os.installed_themes,
    })
}

#[utoipa::path(
    post,
    path = "/api/v1/themes/apply",
    request_body = ThemeBundleRequest,
    responses(
        (status = 200, description = "Theme installed and applied to live OS", body = ApplyResponse),
        (status = 400, description = "Invalid payload", body = ApiErrorBody)
    )
)]
async fn post_apply(
    State(st): State<Arc<ApiState>>,
    Json(req): Json<ThemeBundleRequest>,
) -> Result<Json<ApplyResponse>, ApiError> {
    let slots = decode_slots(&req.slots)?;
    let applied =
        cursor_sys::install_and_switch(&req.theme_name, &slots, &st.inherits, &st.site_url)
            .map_err(|e| {
                ApiError::internal(
                    "E_SYS_APPLY",
                    e.to_string(),
                    "check desktop session permissions",
                )
            })?;
    Ok(Json(applied.into()))
}

#[utoipa::path(
    post,
    path = "/api/v1/themes/switch",
    request_body = SwitchThemeRequest,
    responses(
        (status = 200, description = "Switched to installed OS theme", body = ApplyResponse),
        (status = 400, description = "Invalid theme name", body = ApiErrorBody)
    )
)]
async fn post_switch(Json(req): Json<SwitchThemeRequest>) -> Result<Json<ApplyResponse>, ApiError> {
    let switched = cursor_sys::switch_theme(&req.theme_name).map_err(|e| {
        ApiError::bad_request(
            "E_SYS_SWITCH",
            e.to_string(),
            "pick a theme from /api/v1/health",
        )
    })?;
    Ok(Json(switched.into()))
}

#[utoipa::path(
    post,
    path = "/api/v1/themes/restore",
    responses((status = 200, description = "Restored system default cursor", body = ApplyResponse))
)]
async fn post_restore() -> Result<Json<ApplyResponse>, ApiError> {
    let restored = cursor_sys::restore_default().map_err(|e| {
        ApiError::internal("E_SYS_RESTORE", e.to_string(), "retry from system settings")
    })?;
    Ok(Json(restored.into()))
}

#[utoipa::path(
    post,
    path = "/api/v1/export/windows",
    request_body = ThemeBundleRequest,
    responses((status = 200, description = "Windows .zip cursor installer package"))
)]
async fn post_export_windows(
    State(st): State<Arc<ApiState>>,
    Json(req): Json<ThemeBundleRequest>,
) -> Result<Response, ApiError> {
    let slots = decode_slots(&req.slots)?;
    let safe = sanitize_theme_name(&req.theme_name, "LilycoPetCursor", 36);
    let mut entries = Vec::new();
    let mut role_names: Vec<(CursorRole, String)> = Vec::new();

    for slot in &slots {
        let (fname, bytes) = if slot.steps.len() > 1 {
            (
                format!("{}.ani", slot.role.win_file_base()),
                encode_ani(&slot.steps)
                    .map_err(|e| ApiError::bad_request("E_ANI", e.to_string(), "check frames"))?,
            )
        } else {
            (
                format!("{}.cur", slot.role.win_file_base()),
                encode_cur(&slot.steps[0])
                    .map_err(|e| ApiError::bad_request("E_CUR", e.to_string(), "check frames"))?,
            )
        };
        role_names.push((slot.role, fname.clone()));
        entries.push(PackEntry {
            name: fname,
            data: bytes,
        });
    }
    let refs: Vec<(CursorRole, &str)> = role_names.iter().map(|(r, n)| (*r, n.as_str())).collect();
    let inf = build_install_inf(&safe, &refs, &st.win_reg_flag);
    entries.push(PackEntry {
        name: "Install.inf".to_string(),
        data: inf.into_bytes(),
    });
    let zip = build_store_zip(&entries);
    Ok((
        [
            (header::CONTENT_TYPE, "application/zip".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{safe}_Windows_CursorPack.zip\""),
            ),
        ],
        zip,
    )
        .into_response())
}

#[utoipa::path(
    post,
    path = "/api/v1/export/linux",
    request_body = ThemeBundleRequest,
    responses((status = 200, description = "Linux Xcursor .tar.gz theme package"))
)]
async fn post_export_linux(
    State(st): State<Arc<ApiState>>,
    Json(req): Json<ThemeBundleRequest>,
) -> Result<Response, ApiError> {
    let slots = decode_slots(&req.slots)?;
    let safe = sanitize_theme_name(&req.theme_name, "LilycoPetCursor", 36);
    let mut encoded = Vec::with_capacity(slots.len());
    for slot in &slots {
        let flat: Vec<_> = slot.steps.iter().flatten().cloned().collect();
        let xcur = encode_xcursor(&flat)
            .map_err(|e| ApiError::bad_request("E_XCUR", e.to_string(), "check frames"))?;
        encoded.push((slot.role, xcur));
    }
    let tar = build_linux_theme_tar(&safe, &encoded, &st.inherits, &st.site_url);
    let mut gz = GzEncoder::new(Vec::new(), Compression::default());
    gz.write_all(&tar)
        .map_err(|e| ApiError::internal("E_GZIP", e.to_string(), "gzip compression failed"))?;
    let gz_bytes = gz
        .finish()
        .map_err(|e| ApiError::internal("E_GZIP", e.to_string(), "gzip finish failed"))?;

    Ok((
        [
            (header::CONTENT_TYPE, "application/gzip".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{safe}_Linux_Xcursor.tar.gz\""),
            ),
        ],
        gz_bytes,
    )
        .into_response())
}

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Lilyco Cursor Studio API",
        version = "0.4.0",
        description = "Headless OpenAPI 3.1 REST API for Windows/Linux cursor encoding, live OS cursor switching, and Lilyco Cloud Market & 1-click payment linkage."
    ),
    paths(
        get_health,
        post_apply,
        post_switch,
        post_restore,
        post_export_windows,
        post_export_linux,
        get_shortcut_status,
        post_install_shortcut,
        delete_uninstall_shortcut,
        cloud::get_cloud_session,
        cloud::post_oauth_start,
        cloud::get_oauth_status,
        cloud::get_oauth_callback,
        cloud::post_email_code,
        cloud::post_email_verify,
        cloud::post_token_login,
        cloud::post_cloud_logout,
        cloud::get_cloud_market,
        cloud::post_cloud_market_download,
        cloud::post_cloud_market_publish,
        cloud::post_pay_wechat,
        cloud::post_pay_wechat_check,
        cloud::post_pay_alipay,
        cloud::post_pay_alipay_check
    ),
    components(schemas(
        HealthResponse,
        ApiErrorBody,
        FrameInput,
        SlotInput,
        CursorRoleDto,
        ThemeBundleRequest,
        SwitchThemeRequest,
        ApplyResponse,
        ShortcutStatusDto,
        cloud::CloudSessionResponse,
        cloud::OAuthStartResponse,
        cloud::OAuthStatusResponse,
        cloud::EmailCodeRequest,
        cloud::EmailVerifyRequest,
        cloud::TokenLoginRequest,
        cloud::WechatPayRequest,
        cloud::AlipayPayRequest,
        cloud::PublishCloudThemeRequest
    ))
)]
pub struct CursorApiDoc;

async fn get_openapi() -> Json<utoipa::openapi::OpenApi> {
    Json(CursorApiDoc::openapi())
}

/// Build the headless Axum router; optionally serves pre-built static web assets from `web_dist`.
pub fn build_router(state: Arc<ApiState>, web_dist: Option<PathBuf>) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let api = Router::new()
        .route("/openapi.json", get(get_openapi))
        .route("/api/v1/health", get(get_health))
        .route("/api/v1/themes/apply", post(post_apply))
        .route("/api/v1/themes/switch", post(post_switch))
        .route("/api/v1/themes/restore", post(post_restore))
        .route("/api/v1/export/windows", post(post_export_windows))
        .route("/api/v1/export/linux", post(post_export_linux))
        .route(
            "/api/v1/system/shortcut",
            get(get_shortcut_status)
                .post(post_install_shortcut)
                .delete(delete_uninstall_shortcut),
        )
        .merge(cloud::cloud_router())
        .with_state(state)
        .layer(DefaultBodyLimit::max(8 * 1024 * 1024))
        .layer(cors);

    if let Some(dir) = web_dist {
        let index = dir.join("index.html");
        api.fallback_service(ServeDir::new(dir).fallback(ServeFile::new(index)))
    } else {
        api
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    #[tokio::test]
    async fn openapi_and_health_and_reject_unknown_fields() {
        let app = build_router(Arc::new(ApiState::default()), None);

        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/openapi.json")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let spec = res.into_body().collect().await.unwrap().to_bytes();
        let v: serde_json::Value = serde_json::from_slice(&spec).unwrap();
        assert!(v["paths"]["/api/v1/themes/apply"].is_object());

        let health = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/v1/health")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(health.status(), StatusCode::OK);

        // Zero-trust deny_unknown_fields rejects unexpected keys
        let bad = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/themes/switch")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"theme_name":"ok","evil":true}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad.status(), StatusCode::UNPROCESSABLE_ENTITY);

        // Cloud routes are documented in OpenAPI 3.1
        assert!(v["paths"]["/api/v1/cloud/market"].is_object());
        assert!(v["paths"]["/api/v1/cloud/market/{theme_id}/download"].is_object());
        assert!(v["paths"]["/api/v1/cloud/oauth/start"].is_object());
        assert!(v["paths"]["/api/v1/cloud/oauth/callback"].is_object());
        assert!(v["paths"]["/api/v1/cloud/pay/wechat"].is_object());

        // Unsigned download must return 401 E_UNAUTHORIZED (never leak or bypass)
        std::env::set_var(
            "LILYCO_SESSION_FILE",
            std::env::temp_dir().join("lyco_test_nonexistent_session.json"),
        );
        let fresh_app = build_router(Arc::new(ApiState::default()), None);
        let unauth = fresh_app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/cloud/market/cth_demo/download")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);

        // Unknown fields in cloud payment DTO are rejected
        let bad_pay = fresh_app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/cloud/pay/wechat")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"amount_fen":100,"tamper":true}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad_pay.status(), StatusCode::UNPROCESSABLE_ENTITY);
    }
}
