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

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(body.message || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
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
