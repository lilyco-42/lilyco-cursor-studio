// Typed API client matching OpenAPI 3.1 contract from crates/cursor-api (/openapi.json).

export type CursorRole = "Arrow" | "Hand" | "IBeam" | "Wait" | "AppStarting" | "Unavailable";

export interface HealthResponse {
  ok: boolean;
  version: string;
  os: string;
  desktop: string;
  active_theme: string;
  installed_themes: string[];
}

export interface FrameInput {
  size: number;
  hot_x: number;
  hot_y: number;
  delay_ms: number;
  rgba_b64: string;
}

export interface SlotInput {
  role: CursorRole;
  steps: FrameInput[][];
}

export interface ThemeBundleRequest {
  theme_name: string;
  slots: SlotInput[];
}

export interface ApplyResponse {
  theme_name: string;
  install_dir: string;
  switched: boolean;
  note: string;
}

export interface CloudSessionResponse {
  ok: boolean;
  signed_in: boolean;
  cloud_url: string;
  email: string | null;
  display_name: string | null;
  token_masked: string | null;
  paid_points: number;
  bonus_points: number;
  total_points: number;
  is_vip: boolean;
  royalty_percent: number;
  ssh_pool_online: number;
  gcloud_overflow_ready: boolean;
}

export interface OAuthStartResponse {
  ok: boolean;
  authorize_url: string;
  callback_url: string;
  state: string;
  browser_opened: boolean;
}

export interface OAuthStatusResponse {
  ok: boolean;
  pending: boolean;
  signed_in: boolean;
  error: string | null;
}

export interface MarketThemeCard {
  id: string;
  author_name: string;
  is_mine: boolean;
  already_owned: boolean;
  title: string;
  description: string;
  tags: string[];
  price_points: number;
  royalty_points: number;
  preview_arrow_b64: string;
  downloads_count: number;
  royalty_earned_points: number;
  created_at: number;
}

export interface CreatorSummary {
  published_count: number;
  total_downloads: number;
  total_royalty_earned: number;
}

export interface MarketListResponse {
  ok: boolean;
  royalty_bps: number;
  royalty_percent: number;
  themes: MarketThemeCard[];
  creator_summary?: CreatorSummary | null;
}

export interface CloudSlotPayload {
  frames?: string[];
  frames_b64?: string[];
  hotX?: number;
  hotY?: number;
  hot_x?: number;
  hot_y?: number;
  delayMs?: number;
  delay_ms?: number;
}

export interface ShortcutStatusResponse {
  ok: boolean;
  installed: boolean;
  menu_path: string;
  desktop_path: string;
  target_exec: string;
}

export interface DownloadThemeResponse {
  ok: boolean;
  theme_id: string;
  title: string;
  already_owned: boolean;
  price_paid: number;
  royalty_paid: number;
  remaining_points: number;
  slots: Record<string, CloudSlotPayload>;
}

export interface WechatPayResponse {
  ok: boolean;
  order_no: string;
  code_url: string;
  amount_fen?: number;
  points_credit?: number;
  message?: string;
}

export interface AlipayPayResponse {
  ok: boolean;
  order_no: string;
  payment_url: string;
  amount_cny?: number;
  points_credit?: number;
  message?: string;
}

export interface PayCheckResponse {
  ok: boolean;
  order_no: string;
  status: string;
}

export interface PublishThemePayload {
  title: string;
  description: string;
  tags: string[];
  price_points: number;
  preview_arrow_b64: string;
  slots: Record<string, { frames: string[]; hotX: number; hotY: number; delayMs: number }>;
  attest_original: boolean;
}

export interface PublishThemeResponse {
  ok: boolean;
  theme_id: string;
  price_points: number;
  royalty_bps: number;
  message: string;
}

export class ApiHttpError extends Error {
  status: number;
  code: string;
  required?: number;
  available?: number;

  constructor(status: number, code: string, message: string, required?: number, available?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.required = required;
    this.available = available;
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({ message: res.statusText }));
  if (!res.ok) {
    throw new ApiHttpError(
      res.status,
      String(body.code || `HTTP_${res.status}`),
      String(body.message || body.detail || `HTTP ${res.status}`),
      typeof body.required === "number" ? body.required : undefined,
      typeof body.available === "number" ? body.available : undefined,
    );
  }
  return body as T;
}

export const cursorApi = {
  async health(): Promise<HealthResponse> {
    return parseJson<HealthResponse>(await fetch("/api/v1/health"));
  },
  async apply(req: ThemeBundleRequest): Promise<ApplyResponse> {
    return parseJson<ApplyResponse>(
      await fetch("/api/v1/themes/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
      }),
    );
  },
  async switchTheme(themeName: string): Promise<ApplyResponse> {
    return parseJson<ApplyResponse>(
      await fetch("/api/v1/themes/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme_name: themeName }),
      }),
    );
  },
  async restoreDefault(): Promise<ApplyResponse> {
    return parseJson<ApplyResponse>(
      await fetch("/api/v1/themes/restore", { method: "POST" }),
    );
  },
  async shortcutStatus(): Promise<ShortcutStatusResponse> {
    return parseJson<ShortcutStatusResponse>(await fetch("/api/v1/system/shortcut"));
  },
  async installShortcut(): Promise<ShortcutStatusResponse> {
    return parseJson<ShortcutStatusResponse>(
      await fetch("/api/v1/system/shortcut", { method: "POST" }),
    );
  },
  async exportPack(kind: "windows" | "linux", req: ThemeBundleRequest): Promise<Blob> {
    const res = await fetch(`/api/v1/export/${kind}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(body.message || `Export failed (${res.status})`);
    }
    return await res.blob();
  },
};

export const cloudApi = {
  async session(): Promise<CloudSessionResponse> {
    return parseJson<CloudSessionResponse>(await fetch("/api/v1/cloud/session"));
  },
  async startOAuth(): Promise<OAuthStartResponse> {
    return parseJson<OAuthStartResponse>(
      await fetch("/api/v1/cloud/oauth/start", { method: "POST" }),
    );
  },
  async oauthStatus(): Promise<OAuthStatusResponse> {
    return parseJson<OAuthStatusResponse>(await fetch("/api/v1/cloud/oauth/status"));
  },
  async sendEmailCode(email: string): Promise<{ challenge_id: string; expires_in: number }> {
    return parseJson(
      await fetch("/api/v1/cloud/login/email-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      }),
    );
  },
  async verifyEmailCode(email: string, challenge_id: string, code: string): Promise<CloudSessionResponse> {
    return parseJson<CloudSessionResponse>(
      await fetch("/api/v1/cloud/login/email-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, challenge_id, code }),
      }),
    );
  },
  async loginWithToken(token: string): Promise<CloudSessionResponse> {
    return parseJson<CloudSessionResponse>(
      await fetch("/api/v1/cloud/login/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      }),
    );
  },
  async logout(): Promise<{ ok: boolean }> {
    return parseJson(await fetch("/api/v1/cloud/logout", { method: "POST" }));
  },
  async listMarket(sort = "hot", q = ""): Promise<MarketListResponse> {
    const qs = new URLSearchParams();
    if (sort) qs.set("sort", sort);
    if (q.trim()) qs.set("q", q.trim());
    return parseJson<MarketListResponse>(await fetch(`/api/v1/cloud/market?${qs.toString()}`));
  },
  async downloadTheme(themeId: string): Promise<DownloadThemeResponse> {
    return parseJson<DownloadThemeResponse>(
      await fetch(`/api/v1/cloud/market/${encodeURIComponent(themeId)}/download`, {
        method: "POST",
      }),
    );
  },
  async publishTheme(payload: PublishThemePayload): Promise<PublishThemeResponse> {
    return parseJson<PublishThemeResponse>(
      await fetch("/api/v1/cloud/market/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    );
  },
  async createWechatOrder(amount_fen: number): Promise<WechatPayResponse> {
    return parseJson<WechatPayResponse>(
      await fetch("/api/v1/cloud/pay/wechat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount_fen }),
      }),
    );
  },
  async checkWechatOrder(orderNo: string): Promise<PayCheckResponse> {
    return parseJson<PayCheckResponse>(
      await fetch(`/api/v1/cloud/pay/wechat/${encodeURIComponent(orderNo)}/check`, {
        method: "POST",
      }),
    );
  },
  async createAlipayOrder(amount_cny: number): Promise<AlipayPayResponse> {
    return parseJson<AlipayPayResponse>(
      await fetch("/api/v1/cloud/pay/alipay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount_cny }),
      }),
    );
  },
  async checkAlipayOrder(orderNo: string): Promise<PayCheckResponse> {
    return parseJson<PayCheckResponse>(
      await fetch(`/api/v1/cloud/pay/alipay/${encodeURIComponent(orderNo)}/check`, {
        method: "POST",
      }),
    );
  },
};
