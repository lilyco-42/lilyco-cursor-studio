//! Cloud bridge connecting the native desktop app to `https://lilyco42.top`:
//! - Persisted user session (`sub_token`, 0600 on Unix)
//! - Email OTP & direct token login + live wallet balance sync
//! - Community UGC Cursor Marketplace browse, preview, paid download (5% creator royalty) & publish
//! - 1-click WeChat Native QR & Alipay top-up intents + status polling
//!
//! Strictly typed with `#[serde(deny_unknown_fields)]` and zero `.unwrap()` in production paths.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::extract::{Path, Query, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::ApiState;

const DEFAULT_CLOUD_URL: &str = "https://lilyco42.top";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredSession {
    pub sub_token: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
}

/// Thread-safe cloud client and local session store.
#[derive(Debug)]
pub struct CloudBridge {
    base_url: String,
    session_path: PathBuf,
    session: Mutex<Option<StoredSession>>,
    http: reqwest::Client,
}

impl CloudBridge {
    pub fn from_env() -> Self {
        let base_url = std::env::var("LILYCO_CLOUD_URL")
            .ok()
            .map(|s| s.trim().trim_end_matches('/').to_string())
            .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
            .unwrap_or_else(|| DEFAULT_CLOUD_URL.to_string());
        let session_path = resolve_session_path();
        let initial = load_session(&session_path);
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(25))
            .user_agent(format!("LilycoCursorStudio/{}", env!("CARGO_PKG_VERSION")))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            base_url,
            session_path,
            session: Mutex::new(initial),
            http,
        }
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    pub fn current_session(&self) -> Option<StoredSession> {
        self.session.lock().ok().and_then(|g| g.clone())
    }

    pub fn save_session(&self, sess: StoredSession) {
        if let Ok(mut g) = self.session.lock() {
            *g = Some(sess.clone());
        }
        persist_session(&self.session_path, &sess);
    }

    pub fn clear_session(&self) {
        if let Ok(mut g) = self.session.lock() {
            *g = None;
        }
        let _ = std::fs::remove_file(&self.session_path);
    }
}

fn resolve_session_path() -> PathBuf {
    if let Ok(explicit) = std::env::var("LILYCO_SESSION_FILE") {
        if !explicit.trim().is_empty() {
            return PathBuf::from(explicit);
        }
    }
    #[cfg(windows)]
    {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            return PathBuf::from(appdata)
                .join("LilycoCursorStudio")
                .join("session.json");
        }
    }
    if let Some(xdg) = std::env::var_os("XDG_CONFIG_HOME") {
        return PathBuf::from(xdg)
            .join("lilyco-cursor-studio")
            .join("session.json");
    }
    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home)
            .join(".config")
            .join("lilyco-cursor-studio")
            .join("session.json");
    }
    PathBuf::from(".lilyco-cursor-session.json")
}

fn load_session(path: &PathBuf) -> Option<StoredSession> {
    let raw = std::fs::read_to_string(path).ok()?;
    let sess: StoredSession = serde_json::from_str(&raw).ok()?;
    if sess.sub_token.trim().is_empty() {
        return None;
    }
    Some(sess)
}

fn persist_session(path: &PathBuf, sess: &StoredSession) {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(sess) {
        if std::fs::write(path, json).is_ok() {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
            }
        }
    }
}

fn mask_token(tok: &str) -> String {
    let chars: Vec<char> = tok.chars().collect();
    if chars.len() <= 8 {
        return "****".to_string();
    }
    let head: String = chars.iter().take(4).collect();
    let tail: String = chars
        .iter()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("{head}…{tail}")
}

fn make_reference(prefix: &str) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{prefix}_{nanos:x}")
}

fn json_err(status: StatusCode, code: &str, message: impl Into<String>) -> Response {
    (
        status,
        Json(serde_json::json!({
            "ok": false,
            "code": code,
            "message": message.into(),
        })),
    )
        .into_response()
}

async fn forward_upstream(resp: Result<reqwest::Response, reqwest::Error>) -> Response {
    match resp {
        Ok(r) => {
            let status =
                StatusCode::from_u16(r.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
            match r.json::<serde_json::Value>().await {
                Ok(v) => (status, Json(v)).into_response(),
                Err(e) => json_err(
                    StatusCode::BAD_GATEWAY,
                    "E_CLOUD_DECODE",
                    format!("云端响应解析失败: {e}"),
                ),
            }
        }
        Err(e) => json_err(
            StatusCode::BAD_GATEWAY,
            "E_CLOUD_UNREACHABLE",
            format!("无法连接云端服务: {e}"),
        ),
    }
}

// ---------- Typed DTOs ----------

#[derive(Debug, Serialize, ToSchema)]
pub struct CloudSessionResponse {
    pub ok: bool,
    pub signed_in: bool,
    pub cloud_url: String,
    pub email: Option<String>,
    pub display_name: Option<String>,
    pub token_masked: Option<String>,
    pub paid_points: i64,
    pub bonus_points: i64,
    pub total_points: i64,
    pub is_vip: bool,
    pub royalty_percent: f64,
    pub ssh_pool_online: usize,
    pub gcloud_overflow_ready: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct EmailCodeRequest {
    pub email: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct EmailVerifyRequest {
    pub email: String,
    pub challenge_id: String,
    pub code: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct TokenLoginRequest {
    pub token: String,
}

#[derive(Debug, Deserialize)]
pub struct MarketQuery {
    #[serde(default)]
    pub sort: Option<String>,
    #[serde(default)]
    pub q: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct WechatPayRequest {
    pub amount_fen: i64,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct AlipayPayRequest {
    pub amount_cny: f64,
}

#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct PublishCloudThemeRequest {
    pub title: String,
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub price_points: i64,
    pub preview_arrow_b64: String,
    pub slots: serde_json::Value,
    pub attest_original: bool,
}

// ---------- Handlers ----------

async fn fetch_session_snapshot(bridge: &CloudBridge) -> CloudSessionResponse {
    let mut royalty_percent = 5.0;
    let mut ssh_pool_online = 0usize;
    let mut gcloud_overflow_ready = false;

    let status_url = format!("{}/api/v1/cursors/workers/status", bridge.base_url());
    if let Ok(r) = bridge.http.get(&status_url).send().await {
        if let Ok(v) = r.json::<serde_json::Value>().await {
            if let Some(rp) = v.get("royalty_percent").and_then(|x| x.as_f64()) {
                royalty_percent = rp;
            }
            if let Some(n) = v.get("ssh_pool_online").and_then(|x| x.as_u64()) {
                ssh_pool_online = n as usize;
            }
            if let Some(gc) = v.get("gcloud_overflow_ready").and_then(|x| x.as_bool()) {
                gcloud_overflow_ready = gc;
            }
        }
    }

    let Some(sess) = bridge.current_session() else {
        return CloudSessionResponse {
            ok: true,
            signed_in: false,
            cloud_url: bridge.base_url().to_string(),
            email: None,
            display_name: None,
            token_masked: None,
            paid_points: 0,
            bonus_points: 0,
            total_points: 0,
            is_vip: false,
            royalty_percent,
            ssh_pool_online,
            gcloud_overflow_ready,
        };
    };

    let wallet_url = format!("{}/api/v1/ecosystem/wallet", bridge.base_url());
    let mut paid_points = 0i64;
    let mut bonus_points = 0i64;
    let mut total_points = 0i64;
    let mut signed_in = true;

    if let Ok(r) = bridge
        .http
        .get(&wallet_url)
        .header(header::AUTHORIZATION, format!("Bearer {}", sess.sub_token))
        .send()
        .await
    {
        if r.status() == reqwest::StatusCode::UNAUTHORIZED {
            signed_in = false;
        } else if let Ok(v) = r.json::<serde_json::Value>().await {
            paid_points = v.get("paid_points").and_then(|x| x.as_i64()).unwrap_or(0);
            bonus_points = v.get("bonus_points").and_then(|x| x.as_i64()).unwrap_or(0);
            total_points = v
                .get("total_points")
                .and_then(|x| x.as_i64())
                .unwrap_or(paid_points + bonus_points);
        }
    }

    CloudSessionResponse {
        ok: true,
        signed_in,
        cloud_url: bridge.base_url().to_string(),
        email: sess.email.clone(),
        display_name: sess.display_name.clone().or(sess.email.clone()),
        token_masked: Some(mask_token(&sess.sub_token)),
        paid_points,
        bonus_points,
        total_points,
        is_vip: paid_points > 0,
        royalty_percent,
        ssh_pool_online,
        gcloud_overflow_ready,
    }
}

#[utoipa::path(
    get,
    path = "/api/v1/cloud/session",
    responses((status = 200, description = "Cloud login status, wallet balance and cluster state", body = CloudSessionResponse))
)]
pub(crate) async fn get_cloud_session(
    State(st): State<Arc<ApiState>>,
) -> Json<CloudSessionResponse> {
    Json(fetch_session_snapshot(&st.cloud).await)
}

#[utoipa::path(
    post,
    path = "/api/v1/cloud/login/email-code",
    request_body = EmailCodeRequest,
    responses((status = 200, description = "Email OTP code dispatched"))
)]
pub(crate) async fn post_email_code(
    State(st): State<Arc<ApiState>>,
    Json(req): Json<EmailCodeRequest>,
) -> Response {
    let email = req.email.trim();
    if !email.contains('@') || email.len() < 5 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "E_BAD_EMAIL",
            "请输入有效的邮箱地址",
        );
    }
    let url = format!("{}/api/v1/auth/email/code", st.cloud.base_url());
    let resp = st
        .cloud
        .http
        .post(&url)
        .json(&serde_json::json!({ "email": email, "turnstile_token": "" }))
        .send()
        .await;
    forward_upstream(resp).await
}

#[utoipa::path(
    post,
    path = "/api/v1/cloud/login/email-verify",
    request_body = EmailVerifyRequest,
    responses((status = 200, description = "Verified OTP and persisted cloud session", body = CloudSessionResponse))
)]
pub(crate) async fn post_email_verify(
    State(st): State<Arc<ApiState>>,
    Json(req): Json<EmailVerifyRequest>,
) -> Response {
    let url = format!("{}/api/v1/auth/email/verify", st.cloud.base_url());
    let resp = match st
        .cloud
        .http
        .post(&url)
        .json(&serde_json::json!({
            "challenge_id": req.challenge_id.trim(),
            "code": req.code.trim(),
        }))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            return json_err(
                StatusCode::BAD_GATEWAY,
                "E_CLOUD_UNREACHABLE",
                format!("无法连接云端验证接口: {e}"),
            );
        }
    };
    let status = StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let body: serde_json::Value = match resp.json().await {
        Ok(v) => v,
        Err(e) => {
            return json_err(
                StatusCode::BAD_GATEWAY,
                "E_CLOUD_DECODE",
                format!("云端响应解析失败: {e}"),
            );
        }
    };
    if !status.is_success() {
        return (status, Json(body)).into_response();
    }
    let Some(token) = body
        .get("sub_token")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return json_err(StatusCode::BAD_GATEWAY, "E_NO_TOKEN", "登录响应缺少令牌");
    };
    let email = req.email.trim().to_string();
    st.cloud.save_session(StoredSession {
        sub_token: token.to_string(),
        email: Some(email.clone()),
        display_name: Some(email),
    });
    Json(fetch_session_snapshot(&st.cloud).await).into_response()
}

#[utoipa::path(
    post,
    path = "/api/v1/cloud/login/token",
    request_body = TokenLoginRequest,
    responses((status = 200, description = "Validated token and persisted cloud session", body = CloudSessionResponse))
)]
pub(crate) async fn post_token_login(
    State(st): State<Arc<ApiState>>,
    Json(req): Json<TokenLoginRequest>,
) -> Response {
    let token = req.token.trim();
    if token.len() < 6 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "E_BAD_TOKEN",
            "请粘贴有效的 Lilyco 订阅/账号令牌",
        );
    }
    let wallet_url = format!("{}/api/v1/ecosystem/wallet", st.cloud.base_url());
    let resp = match st
        .cloud
        .http
        .get(&wallet_url)
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            return json_err(
                StatusCode::BAD_GATEWAY,
                "E_CLOUD_UNREACHABLE",
                format!("无法连接云端校验令牌: {e}"),
            );
        }
    };
    if !resp.status().is_success() {
        return json_err(
            StatusCode::UNAUTHORIZED,
            "E_INVALID_TOKEN",
            "令牌无效或已过期，请重新复制或使用邮箱验证码登录",
        );
    }

    // Best-effort fetch display name via passport login
    let mut display_name: Option<String> = None;
    let mut email: Option<String> = None;
    let passport_url = format!("{}/api/v1/passport/auth/login", st.cloud.base_url());
    if let Ok(pr) = st
        .cloud
        .http
        .post(&passport_url)
        .json(&serde_json::json!({ "username_or_token": token }))
        .send()
        .await
    {
        if let Ok(pv) = pr.json::<serde_json::Value>().await {
            if let Some(u) = pv.get("data") {
                email = u.get("email").and_then(|x| x.as_str()).map(String::from);
                display_name = u
                    .get("username")
                    .and_then(|x| x.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(String::from)
                    .or_else(|| email.clone());
            }
        }
    }

    st.cloud.save_session(StoredSession {
        sub_token: token.to_string(),
        email,
        display_name,
    });
    Json(fetch_session_snapshot(&st.cloud).await).into_response()
}

#[utoipa::path(
    post,
    path = "/api/v1/cloud/logout",
    responses((status = 200, description = "Cleared persisted cloud session"))
)]
pub(crate) async fn post_cloud_logout(State(st): State<Arc<ApiState>>) -> Json<serde_json::Value> {
    st.cloud.clear_session();
    Json(serde_json::json!({ "ok": true }))
}

#[utoipa::path(
    get,
    path = "/api/v1/cloud/market",
    responses((status = 200, description = "Community UGC cursor skins catalog"))
)]
pub(crate) async fn get_cloud_market(
    State(st): State<Arc<ApiState>>,
    Query(q): Query<MarketQuery>,
) -> Response {
    let mut url = format!("{}/api/v1/cursors/market", st.cloud.base_url());
    let mut params: Vec<(&str, String)> = Vec::new();
    if let Some(sort) = q.sort.filter(|s| !s.trim().is_empty()) {
        params.push(("sort", sort));
    }
    if let Some(search) = q.q.filter(|s| !s.trim().is_empty()) {
        params.push(("q", search));
    }
    if !params.is_empty() {
        url.push('?');
        let mut first = true;
        for (k, v) in params {
            if !first {
                url.push('&');
            }
            first = false;
            url.push_str(k);
            url.push('=');
            url.push_str(&urlencoding_basic(&v));
        }
    }
    let mut req = st.cloud.http.get(&url);
    if let Some(sess) = st.cloud.current_session() {
        req = req
            .header(header::AUTHORIZATION, format!("Bearer {}", sess.sub_token))
            .header(header::COOKIE, format!("lilyco_sub={}", sess.sub_token));
    }
    forward_upstream(req.send().await).await
}

fn urlencoding_basic(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push('%');
                out.push_str(&format!("{b:02X}"));
            }
        }
    }
    out
}

#[utoipa::path(
    post,
    path = "/api/v1/cloud/market/{theme_id}/download",
    responses(
        (status = 200, description = "Downloaded theme slots (points charged & 5% royalty settled)"),
        (status = 401, description = "Not signed in"),
        (status = 402, description = "Insufficient points")
    )
)]
pub(crate) async fn post_cloud_market_download(
    State(st): State<Arc<ApiState>>,
    Path(theme_id): Path<String>,
) -> Response {
    let Some(sess) = st.cloud.current_session() else {
        return json_err(
            StatusCode::UNAUTHORIZED,
            "E_UNAUTHORIZED",
            "请先登录 Lilyco 账号后再购买或下载社区皮肤",
        );
    };
    let clean_id = theme_id.trim();
    if clean_id.is_empty() || clean_id.contains('/') || clean_id.contains("..") {
        return json_err(StatusCode::BAD_REQUEST, "E_BAD_ID", "无效的皮肤 ID");
    }
    let url = format!(
        "{}/api/v1/cursors/market/{}/download",
        st.cloud.base_url(),
        urlencoding_basic(clean_id)
    );
    let resp = st
        .cloud
        .http
        .post(&url)
        .header(header::AUTHORIZATION, format!("Bearer {}", sess.sub_token))
        .header(header::COOKIE, format!("lilyco_sub={}", sess.sub_token))
        .send()
        .await;
    forward_upstream(resp).await
}

#[utoipa::path(
    post,
    path = "/api/v1/cloud/market/publish",
    request_body = PublishCloudThemeRequest,
    responses((status = 200, description = "Published cursor theme to community store with 5% royalty"))
)]
pub(crate) async fn post_cloud_market_publish(
    State(st): State<Arc<ApiState>>,
    Json(req): Json<PublishCloudThemeRequest>,
) -> Response {
    let Some(sess) = st.cloud.current_session() else {
        return json_err(
            StatusCode::UNAUTHORIZED,
            "E_UNAUTHORIZED",
            "请先登录 Lilyco 账号后再发布作品赚取 5% 永久积分分成",
        );
    };
    let url = format!("{}/api/v1/cursors/market/publish", st.cloud.base_url());
    let resp = st
        .cloud
        .http
        .post(&url)
        .header(header::AUTHORIZATION, format!("Bearer {}", sess.sub_token))
        .header(header::COOKIE, format!("lilyco_sub={}", sess.sub_token))
        .json(&req)
        .send()
        .await;
    forward_upstream(resp).await
}

#[utoipa::path(
    post,
    path = "/api/v1/cloud/pay/wechat",
    request_body = WechatPayRequest,
    responses((status = 200, description = "Created WeChat Native QR top-up order"))
)]
pub(crate) async fn post_pay_wechat(
    State(st): State<Arc<ApiState>>,
    Json(req): Json<WechatPayRequest>,
) -> Response {
    let Some(sess) = st.cloud.current_session() else {
        return json_err(
            StatusCode::UNAUTHORIZED,
            "E_UNAUTHORIZED",
            "请先登录后再充值积分",
        );
    };
    let url = format!(
        "{}/wallet-api/api/payments/wechat/intents",
        st.cloud.base_url()
    );
    let reference = make_reference("cur_desk_wx");
    let resp = st
        .cloud
        .http
        .post(&url)
        .header(header::AUTHORIZATION, format!("Bearer {}", sess.sub_token))
        .json(&serde_json::json!({
            "product": "points_topup",
            "amount_fen": req.amount_fen,
            "reference": reference,
        }))
        .send()
        .await;
    forward_upstream(resp).await
}

#[utoipa::path(
    post,
    path = "/api/v1/cloud/pay/wechat/{order_no}/check",
    responses((status = 200, description = "WeChat payment order status"))
)]
pub(crate) async fn post_pay_wechat_check(
    State(st): State<Arc<ApiState>>,
    Path(order_no): Path<String>,
) -> Response {
    let Some(sess) = st.cloud.current_session() else {
        return json_err(StatusCode::UNAUTHORIZED, "E_UNAUTHORIZED", "请先登录");
    };
    let url = format!(
        "{}/wallet-api/api/payments/wechat/orders/{}/check",
        st.cloud.base_url(),
        urlencoding_basic(order_no.trim())
    );
    let resp = st
        .cloud
        .http
        .post(&url)
        .header(header::AUTHORIZATION, format!("Bearer {}", sess.sub_token))
        .send()
        .await;
    forward_upstream(resp).await
}

#[utoipa::path(
    post,
    path = "/api/v1/cloud/pay/alipay",
    request_body = AlipayPayRequest,
    responses((status = 200, description = "Created Alipay top-up checkout URL"))
)]
pub(crate) async fn post_pay_alipay(
    State(st): State<Arc<ApiState>>,
    Json(req): Json<AlipayPayRequest>,
) -> Response {
    let Some(sess) = st.cloud.current_session() else {
        return json_err(
            StatusCode::UNAUTHORIZED,
            "E_UNAUTHORIZED",
            "请先登录后再充值积分",
        );
    };
    let url = format!(
        "{}/wallet-api/api/payments/alipay/intents",
        st.cloud.base_url()
    );
    let reference = make_reference("cur_desk_ap");
    let resp = st
        .cloud
        .http
        .post(&url)
        .header(header::AUTHORIZATION, format!("Bearer {}", sess.sub_token))
        .json(&serde_json::json!({
            "product": "points_topup",
            "amount_cny": req.amount_cny,
            "reference": reference,
        }))
        .send()
        .await;
    forward_upstream(resp).await
}

#[utoipa::path(
    post,
    path = "/api/v1/cloud/pay/alipay/{order_no}/check",
    responses((status = 200, description = "Alipay payment order status"))
)]
pub(crate) async fn post_pay_alipay_check(
    State(st): State<Arc<ApiState>>,
    Path(order_no): Path<String>,
) -> Response {
    let Some(sess) = st.cloud.current_session() else {
        return json_err(StatusCode::UNAUTHORIZED, "E_UNAUTHORIZED", "请先登录");
    };
    let url = format!(
        "{}/wallet-api/api/payments/alipay/orders/{}/check",
        st.cloud.base_url(),
        urlencoding_basic(order_no.trim())
    );
    let resp = st
        .cloud
        .http
        .post(&url)
        .header(header::AUTHORIZATION, format!("Bearer {}", sess.sub_token))
        .send()
        .await;
    forward_upstream(resp).await
}

pub fn cloud_router() -> Router<Arc<ApiState>> {
    Router::new()
        .route("/api/v1/cloud/session", get(get_cloud_session))
        .route("/api/v1/cloud/login/email-code", post(post_email_code))
        .route("/api/v1/cloud/login/email-verify", post(post_email_verify))
        .route("/api/v1/cloud/login/token", post(post_token_login))
        .route("/api/v1/cloud/logout", post(post_cloud_logout))
        .route("/api/v1/cloud/market", get(get_cloud_market))
        .route(
            "/api/v1/cloud/market/{theme_id}/download",
            post(post_cloud_market_download),
        )
        .route(
            "/api/v1/cloud/market/publish",
            post(post_cloud_market_publish),
        )
        .route("/api/v1/cloud/pay/wechat", post(post_pay_wechat))
        .route(
            "/api/v1/cloud/pay/wechat/{order_no}/check",
            post(post_pay_wechat_check),
        )
        .route("/api/v1/cloud/pay/alipay", post(post_pay_alipay))
        .route(
            "/api/v1/cloud/pay/alipay/{order_no}/check",
            post(post_pay_alipay_check),
        )
}
