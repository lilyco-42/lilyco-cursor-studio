import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parse as parseToml } from "smol-toml";
import rawAppToml from "../../config/app.toml?raw";
import { cursorApi, type CursorRole, type DownloadThemeResponse, type HealthResponse, type SlotInput } from "./api";
import { CloudMarket } from "./CloudMarket";
import { buildThemePackById, bytesToBase64, DESKTOP_THEMES, loadThemePackAsync, renderFrameRgba, type SlotState } from "./orangeCat";

interface AppToml {
  app: { default_theme: string; ai_draw_url: string; cutout_url: string };
  slots: Array<{ role: CursorRole; label_zh: string; label_en: string; hot_x: number; hot_y: number }>;
  i18n: Record<"zh-CN" | "en", Record<string, string>>;
}

const APP_CONFIG = parseToml(rawAppToml) as unknown as AppToml;
const DPI_SIZES = [32, 48, 64, 96];

type ThemePref = "auto" | "light" | "dark";
type LangPref = "auto" | "zh-CN" | "en";

const memStore: Record<string, string> = {};
function safeGet(k: string): string | null {
  try { return localStorage.getItem(k); } catch { return memStore[k] ?? null; }
}
function safeSet(k: string, v: string) {
  memStore[k] = v;
  try { localStorage.setItem(k, v); } catch { /* ignore */ }
}

export default function App() {
  const [themePref, setThemePref] = useState<ThemePref>(() => (safeGet("lyco.desk.theme") as ThemePref) || "auto");
  const [langPref, setLangPref] = useState<LangPref>(() => (safeGet("lyco.desk.lang") as LangPref) || "auto");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [shortcutInstalled, setShortcutInstalled] = useState(false);
  const [slots, setSlots] = useState<Record<CursorRole, SlotState>>(() => buildThemePackById("OrangeCat"));
  const [selectedThemeId, setSelectedThemeId] = useState("OrangeCat");
  const [activeRole, setActiveRole] = useState<CursorRole>("Arrow");
  const [themeName, setThemeName] = useState(APP_CONFIG.app.default_theme);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [clicks, setClicks] = useState(0);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdIdx, setCmdIdx] = useState(0);
  const stageRef = useRef<HTMLCanvasElement>(null);

  const effLang: "zh-CN" | "en" = useMemo(() => {
    if (langPref === "zh-CN" || langPref === "en") return langPref;
    return (navigator.language || "zh-CN").toLowerCase().startsWith("en") ? "en" : "zh-CN";
  }, [langPref]);

  const t = useCallback((k: string) => APP_CONFIG.i18n[effLang][k] ?? k, [effLang]);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const sync = () => {
      const eff = themePref === "auto" ? (mq?.matches ? "dark" : "light") : themePref;
      document.documentElement.dataset.theme = eff;
      document.documentElement.style.colorScheme = eff;
    };
    sync();
    safeSet("lyco.desk.theme", themePref);
    mq?.addEventListener?.("change", sync);
    return () => mq?.removeEventListener?.("change", sync);
  }, [themePref]);

  useEffect(() => {
    document.documentElement.lang = effLang;
    document.title = t("title");
    safeSet("lyco.desk.lang", langPref);
  }, [effLang, langPref, t]);

  const refreshHealth = useCallback(async () => {
    try {
      const [h, sc] = await Promise.all([
        cursorApi.health(),
        cursorApi.shortcutStatus().catch(() => null),
      ]);
      setHealth(h);
      if (sc) setShortcutInstalled(sc.installed);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleInstallShortcut = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const st = await cursorApi.installShortcut();
      setShortcutInstalled(st.installed);
      const loc = st.desktop_path ? `${st.menu_path} + ${st.desktop_path}` : st.menu_path;
      setStatusMsg(
        effLang === "en"
          ? `✅ Desktop & Start Menu shortcuts registered: ${loc}`
          : `✅ 已成功注册桌面与开始菜单快捷方式：${loc}`,
      );
    } catch (err) {
      setStatusMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [busy, effLang]);

  useEffect(() => {
    void refreshHealth();
    setStatusMsg(t("status_ready"));
  }, [refreshHealth, t]);

  const activeSlot = slots[activeRole];

  // Redraw stage canvas
  useEffect(() => {
    const cv = stageRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, 256, 256);
    if (activeSlot.frames.length > 0) {
      const src = activeSlot.frames[Math.min(activeSlot.activeFrame, activeSlot.frames.length - 1)];
      const rgba = renderFrameRgba(src, 64, activeSlot.bgTol);
      const tmp = document.createElement("canvas");
      tmp.width = 64; tmp.height = 64;
      tmp.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(rgba), 64, 64), 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, 256, 256);
    }
    const cx = activeSlot.hotX * 8 + 4;
    const cy = activeSlot.hotY * 8 + 4;
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx - 14, cy); ctx.lineTo(cx + 14, cy); ctx.moveTo(cx, cy - 14); ctx.lineTo(cx, cy + 14); ctx.stroke();
    ctx.strokeStyle = "#ef4444"; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(cx - 14, cy); ctx.lineTo(cx + 14, cy); ctx.moveTo(cx, cy - 14); ctx.lineTo(cx, cy + 14); ctx.stroke();
  }, [activeSlot]);

  // Compute live hover cursor CSS data URL
  const hoverCursorCss = useMemo(() => {
    if (!activeSlot.frames.length) return "default";
    const src = activeSlot.frames[Math.min(activeSlot.activeFrame, activeSlot.frames.length - 1)];
    const rgba = renderFrameRgba(src, 32, activeSlot.bgTol);
    const tmp = document.createElement("canvas");
    tmp.width = 32; tmp.height = 32;
    tmp.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(rgba), 32, 32), 0, 0);
    return `url("${tmp.toDataURL("image/png")}") ${activeSlot.hotX} ${activeSlot.hotY}, auto`;
  }, [activeSlot]);

  const buildPayloadFrom = useCallback((sourceSlots: Record<CursorRole, SlotState>): SlotInput[] => {
    const out: SlotInput[] = [];
    for (const meta of APP_CONFIG.slots) {
      const st = sourceSlots[meta.role];
      if (!st || !st.frames.length) continue;
      const steps = st.frames.map((fr) =>
        DPI_SIZES.map((sz) => ({
          size: sz,
          hot_x: Math.max(0, Math.min(sz - 1, Math.round((st.hotX * sz) / 32))),
          hot_y: Math.max(0, Math.min(sz - 1, Math.round((st.hotY * sz) / 32))),
          delay_ms: st.frames.length > 1 ? st.delayMs : 50,
          rgba_b64: bytesToBase64(renderFrameRgba(fr, sz, st.bgTol)),
        })),
      );
      out.push({ role: meta.role, steps });
    }
    return out;
  }, []);

  const buildPayload = useCallback((): SlotInput[] => buildPayloadFrom(slots), [buildPayloadFrom, slots]);

  const handleApplyCloudTheme = useCallback(
    async (
      safeName: string,
      decoded: Record<CursorRole, SlotState>,
      applyNow: boolean,
      _meta: DownloadThemeResponse,
    ) => {
      setSlots(decoded);
      setThemeName(safeName);
      setActiveRole("Arrow");
      setSelectedThemeId("");
      if (applyNow) {
        const res = await cursorApi.apply({
          theme_name: safeName,
          slots: buildPayloadFrom(decoded),
        });
        setStatusMsg(`✅ ${res.theme_name} -> ${res.note || res.install_dir}`);
        await refreshHealth();
      }
    },
    [buildPayloadFrom, refreshHealth],
  );

  const handleApplyOs = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await cursorApi.apply({ theme_name: themeName, slots: buildPayload() });
      setStatusMsg(`✅ ${res.theme_name} -> ${res.note || res.install_dir}`);
      await refreshHealth();
    } catch (err) {
      setStatusMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [busy, buildPayload, refreshHealth, themeName]);

  const handleSwitch = useCallback(async (name: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await cursorApi.switchTheme(name);
      setStatusMsg(`✅ ${res.theme_name}: ${res.note}`);
      await refreshHealth();
    } catch (err) {
      setStatusMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [busy, refreshHealth]);

  const handleRestore = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await cursorApi.restoreDefault();
      setStatusMsg(`↩️ ${res.theme_name}: ${res.note}`);
      await refreshHealth();
    } catch (err) {
      setStatusMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [busy, refreshHealth]);

  const handleExport = useCallback(async (kind: "windows" | "linux") => {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await cursorApi.exportPack(kind, { theme_name: themeName, slots: buildPayload() });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = kind === "windows" ? `${themeName}_Windows_CursorPack.zip` : `${themeName}_Linux_Xcursor.tar.gz`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setStatusMsg(`📦 Exported ${a.download} (${(blob.size / 1024).toFixed(1)} KB)`);
    } catch (err) {
      setStatusMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [busy, buildPayload, themeName]);

  const handleUpload = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const loaded: HTMLCanvasElement[] = [];
    for (const f of Array.from(files)) {
      const url = URL.createObjectURL(f);
      const img = await new Promise<HTMLImageElement>((res, rej) => {
        const im = new Image();
        im.onload = () => { URL.revokeObjectURL(url); res(im); };
        im.onerror = rej;
        im.src = url;
      });
      const cv = document.createElement("canvas");
      cv.width = 64; cv.height = 64;
      const scale = Math.min(64 / img.width, 64 / img.height);
      const dw = Math.round(img.width * scale), dh = Math.round(img.height * scale);
      cv.getContext("2d")!.drawImage(img, Math.floor((64 - dw) / 2), Math.floor((64 - dh) / 2), dw, dh);
      loaded.push(cv);
    }
    setSlots((prev) => ({
      ...prev,
      [activeRole]: {
        ...prev[activeRole],
        frames: [...prev[activeRole].frames, ...loaded],
        activeFrame: prev[activeRole].frames.length + loaded.length - 1,
      },
    }));
  };

  const commands = useMemo(
    () => [
      { id: "apply", label: t("btn_apply_now"), run: () => void handleApplyOs() },
      { id: "restore", label: t("btn_restore"), run: () => void handleRestore() },
      { id: "demo", label: t("btn_demo"), run: () => { setSelectedThemeId("OrangeCat"); setThemeName("LilycoOrangeCat"); setSlots(buildThemePackById("OrangeCat")); } },
      { id: "win", label: t("btn_export_win"), run: () => void handleExport("windows") },
      { id: "linux", label: t("btn_export_linux"), run: () => void handleExport("linux") },
      { id: "light", label: t("theme_light"), run: () => setThemePref("light") },
      { id: "dark", label: t("theme_dark"), run: () => setThemePref("dark") },
      { id: "auto-th", label: t("theme_auto"), run: () => setThemePref("auto") },
      { id: "zh", label: "🌐 中文 (zh-CN)", run: () => setLangPref("zh-CN") },
      { id: "en", label: "🌐 English (en)", run: () => setLangPref("en") },
    ],
    [handleApplyOs, handleExport, handleRestore, t],
  );

  const filteredCmds = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    return q ? commands.filter((c) => c.label.toLowerCase().includes(q) || c.id.includes(q)) : commands;
  }, [cmdQuery, commands]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.repeat) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.key === "Escape" && cmdOpen) { e.preventDefault(); setCmdOpen(false); return; }
      if (mod && !e.shiftKey && k === "k") { e.preventDefault(); setCmdOpen((o) => !o); setCmdQuery(""); setCmdIdx(0); return; }
      if (mod && e.shiftKey && k === "d") { e.preventDefault(); setThemePref((p) => (p === "auto" ? "light" : p === "light" ? "dark" : "auto")); return; }
      if (mod && e.shiftKey && k === "l") { e.preventDefault(); setLangPref((p) => (p === "auto" ? "zh-CN" : p === "zh-CN" ? "en" : "auto")); return; }
      if (mod && !e.shiftKey && e.key === "Enter" && !cmdOpen) { e.preventDefault(); void handleApplyOs(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cmdOpen, handleApplyOs]);

  const setHotspotFromPointer = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(31, Math.floor(((ev.clientX - rect.left) * 32) / rect.width)));
    const y = Math.max(0, Math.min(31, Math.floor(((ev.clientY - rect.top) * 32) / rect.height)));
    setSlots((prev) => ({ ...prev, [activeRole]: { ...prev[activeRole], hotX: x, hotY: y } }));
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-dot">🐾</div>
          <div>
            <h1>{t("title")}</h1>
            <p>{t("subtitle")}</p>
          </div>
        </div>
        <div className="controls">
          <button className="pill" type="button" onClick={() => { setCmdOpen(true); setCmdQuery(""); setCmdIdx(0); }}>
            {t("cmd_btn")}
          </button>
          <select className="tb-select" aria-label="Language" value={langPref} onChange={(e) => setLangPref(e.target.value as LangPref)}>
            <option value="auto">{t("lang_auto")}</option>
            <option value="zh-CN">{t("lang_zh")}</option>
            <option value="en">{t("lang_en")}</option>
          </select>
          <select className="tb-select" aria-label="Theme" value={themePref} onChange={(e) => setThemePref(e.target.value as ThemePref)}>
            <option value="auto">{t("theme_auto")}</option>
            <option value="light">{t("theme_light")}</option>
            <option value="dark">{t("theme_dark")}</option>
          </select>
        </div>
      </header>

      <section className="card sys-card">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
          <strong>{t("sys_card_title")}</strong>
          <span style={{ fontSize: 12, color: "var(--sub)" }}>
            {t("sys_env")}: <b>{health ? `${health.os.toUpperCase()} · ${health.desktop}` : "..."}</b> | {t("sys_current")}: <b style={{ color: "var(--acc)" }}>{health?.active_theme ?? "..."}</b>
          </span>
        </div>
        <div className="row" style={{ marginBottom: 10 }}>
          <input
            className="txt-input"
            type="text"
            aria-label={t("theme_name_label")}
            value={themeName}
            maxLength={36}
            onChange={(e) => setThemeName(e.target.value)}
            style={{ width: 200, maxWidth: "100%" }}
          />
          <button className="btn btn-acc" type="button" disabled={busy} onClick={() => void handleApplyOs()}>
            {t("btn_apply_now")}
          </button>
          <button className="btn" type="button" disabled={busy} onClick={() => void handleRestore()}>
            {t("btn_restore")}
          </button>
          <button className="btn" type="button" disabled={busy} onClick={() => void refreshHealth()}>
            {t("btn_refresh_themes")}
          </button>
          <button
            className="btn"
            type="button"
            disabled={busy}
            data-testid="install-shortcut-btn"
            onClick={() => void handleInstallShortcut()}
          >
            {shortcutInstalled
              ? effLang === "en"
                ? "✅ Shortcut Registered"
                : "✅ 已注册桌面/菜单快捷方式"
              : effLang === "en"
                ? "📌 Add Desktop & Menu Shortcut"
                : "📌 一键注册桌面与菜单快捷方式"}
          </button>
        </div>
        <div style={{ fontSize: 12, color: "var(--sub)", marginBottom: 6 }}>{t("installed_themes")}:</div>
        <div className="row">
          {(health?.installed_themes ?? []).map((th) => (
            <button
              key={th}
              type="button"
              className={`pill ${health?.active_theme === th ? "active" : ""}`}
              disabled={busy}
              onClick={() => void handleSwitch(th)}
            >
              {th}
            </button>
          ))}
        </div>
        {statusMsg && <div className="status-bar">{statusMsg}</div>}
      </section>

      <CloudMarket
        effLang={effLang}
        currentThemeName={themeName}
        currentSlots={slots}
        onApplyDownloaded={handleApplyCloudTheme}
        onNotify={(m) => setStatusMsg(m)}
      />

      <section className="card">
        <div className="row" style={{ marginBottom: 10, justifyContent: "space-between" }}>
          <strong style={{ fontSize: 13.5 }}>{effLang === "en" ? "🛍️ 10 Built-in Original Themes (incl. Google AI 96px HD Pets · Click to load -> Apply)" : "🛍️ 鼠标主题商店 · 10 套原创动态皮肤（含 Google AI 96px 超清萌宠 · 点卡片加载 → 点上方「一键安装并切换本机鼠标」）"}</strong>
          <a className="pill" href="https://lilyco42.top/tools/?tool=cursor" target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>
            {effLang === "en" ? "🌐 Online Store & Guide ↗" : "🌐 网页版商店 & 完整教程 ↗"}
          </a>
        </div>
        <div className="slots-grid" style={{ marginTop: 0, marginBottom: 12 }}>
          {DESKTOP_THEMES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`slot-btn ${selectedThemeId === item.id ? "active" : ""}`}
              onClick={() => {
                setSelectedThemeId(item.id);
                setThemeName(item.id.startsWith("Nano") ? item.id : `Lilyco${item.id}`);
                void loadThemePackAsync(item.id).then((loaded) => {
                  setSlots(loaded);
                  setStatusMsg(`✅ ${item.icon} ${effLang === "en" ? item.nameEn : item.nameZh} loaded — click Apply to switch OS cursor!`);
                });
              }}
            >
              <div className="slot-thumb" style={{ display: "grid", placeItems: "center", fontSize: 20, overflow: "hidden" }}>
                {item.thumbUrl ? (
                  <img src={item.thumbUrl} alt={item.nameEn} style={{ width: 36, height: 36, objectFit: "contain" }} />
                ) : (
                  item.icon
                )}
              </div>
              <div>
                <b style={{ display: "block", fontSize: 12.5 }}>{effLang === "en" ? item.nameEn : item.nameZh}</b>
                <span style={{ fontSize: 11, color: "var(--sub)" }}>{effLang === "en" ? item.descEn : item.descZh}</span>
              </div>
            </button>
          ))}
        </div>

        <div className="row">
          <button className="btn btn-acc" type="button" onClick={() => { setSelectedThemeId("OrangeCat"); setThemeName("LilycoOrangeCat"); setSlots(buildThemePackById("OrangeCat")); }}>{t("btn_demo")}</button>
          <label className="btn" style={{ cursor: "pointer" }}>
            {t("btn_upload")}
            <input type="file" accept="image/*" multiple hidden onChange={(e) => void handleUpload(e.target.files)} />
          </label>
          <button className="btn" type="button" disabled={busy} onClick={() => void handleExport("windows")}>{t("btn_export_win")}</button>
          <button className="btn" type="button" disabled={busy} onClick={() => void handleExport("linux")}>{t("btn_export_linux")}</button>
          <a className="btn" href={APP_CONFIG.app.ai_draw_url} target="_blank" rel="noreferrer">{t("btn_ai_draw")}</a>
        </div>

        <div className="slots-grid">
          {APP_CONFIG.slots.map((meta) => {
            const st = slots[meta.role];
            return (
              <button
                key={meta.role}
                type="button"
                className={`slot-btn ${activeRole === meta.role ? "active" : ""}`}
                onClick={() => setActiveRole(meta.role)}
              >
                <div className="slot-thumb" style={{ display: "grid", placeItems: "center", fontSize: 16 }}>
                  {st.frames.length > 0 ? (st.frames.length > 1 ? "🎞️" : "🐾") : "＋"}
                </div>
                <div>
                  <b style={{ display: "block", fontSize: 13 }}>{effLang === "en" ? meta.label_en : meta.label_zh}</b>
                  <span style={{ fontSize: 11, color: "var(--sub)" }}>
                    {st.frames.length === 0 ? "—" : `${st.frames.length}f · (${st.hotX},${st.hotY})`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="two-col">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>{t("hotspot_title")}</div>
            <div className="stage-wrap">
              <canvas ref={stageRef} width={256} height={256} onPointerDown={setHotspotFromPointer} />
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <label style={{ fontSize: 12.5 }}>
                {t("bg_tol_label")}: <b>{activeSlot.bgTol}</b>
                <input
                  type="range"
                  min={0}
                  max={90}
                  value={activeSlot.bgTol}
                  onChange={(e) => setSlots((p) => ({ ...p, [activeRole]: { ...p[activeRole], bgTol: Number(e.target.value) } }))}
                  style={{ width: "100%" }}
                />
              </label>
              <label style={{ fontSize: 12.5 }}>
                {t("delay_label")}:
                <input
                  className="txt-input"
                  type="number"
                  min={50}
                  max={2000}
                  step={20}
                  value={activeSlot.delayMs}
                  onChange={(e) => setSlots((p) => ({ ...p, [activeRole]: { ...p[activeRole], delayMs: Number(e.target.value) || 260 } }))}
                  style={{ width: 88, marginLeft: 6 }}
                />
              </label>
            </div>
          </div>

          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>{t("preview_title")}</div>
            <div className="hover-pad" style={{ cursor: hoverCursorCss }}>
              <button className="btn btn-acc" type="button" onClick={() => setClicks((c) => c + 1)}>
                {t("preview_btn")} ({clicks})
              </button>
            </div>
            <div className="status-bar" style={{ marginTop: 12 }}>{t("shortcut_hint")}</div>
            <details style={{ marginTop: 12, padding: "10px 12px", borderRadius: 12, border: "1px solid var(--bd)", background: "var(--muted)", fontSize: 12.5, lineHeight: 1.65 }}>
              <summary style={{ cursor: "pointer", fontWeight: 700 }}>
                {effLang === "en" ? "📖 Quick Install & Revert Guide (Windows MSI / Linux AppImage)" : "📖 一键安装 & 切换教程（Windows MSI / Linux AppImage / 还原默认）"}
              </summary>
              <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                <li><b>Windows 10/11 (MSI)</b>：{effLang === "en" ? "Double-click .msi (SmartScreen -> More info -> Run anyway) -> pick a theme above -> click Apply OS Cursor." : "双击 .msi 安装（如弹 SmartScreen 点「更多信息 → 仍要运行」）→ 上方选主题点「一键安装并切换本机鼠标」即刻生效。"}</li>
                <li><b>Linux (AppImage)</b>：{effLang === "en" ? "chmod +x LilycoCursorStudio-*.AppImage && run -> Apply syncs ~/.local/share/icons & ~/.icons for KDE/GNOME." : "chmod +x 后双击运行 → 点「一键安装并切换」自动写入 ~/.local/share/icons 与 ~/.icons 并同步 KDE/GNOME；KDE 系统设置可将指针大小调成 36/48px 更清晰。"}</li>
                <li><b>{effLang === "en" ? "Revert anytime" : "随时还原默认"}</b>：{effLang === "en" ? "Click Restore Default above or run plasma-apply-cursortheme breeze_cursors." : "点击顶部「恢复系统默认」按钮，或 Linux 终端执行 plasma-apply-cursortheme breeze_cursors。"}</li>
              </ul>
            </details>
          </div>
        </div>
      </section>

      {cmdOpen && (
        <div className="cmd-bg" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setCmdOpen(false); }}>
          <div className="cmd-box">
            <div className="cmd-head">
              <input
                autoFocus
                type="search"
                placeholder={t("cmd_placeholder")}
                value={cmdQuery}
                onChange={(e) => { setCmdQuery(e.target.value); setCmdIdx(0); }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") { e.preventDefault(); setCmdIdx((i) => Math.min(filteredCmds.length - 1, i + 1)); }
                  else if (e.key === "ArrowUp") { e.preventDefault(); setCmdIdx((i) => Math.max(0, i - 1)); }
                  else if (e.key === "Enter" && filteredCmds[cmdIdx]) { e.preventDefault(); setCmdOpen(false); filteredCmds[cmdIdx].run(); }
                }}
              />
              <button className="pill" type="button" onClick={() => setCmdOpen(false)}>Esc</button>
            </div>
            <div className="cmd-list">
              {filteredCmds.length === 0 ? (
                <div style={{ padding: 16, textAlign: "center", color: "var(--sub)" }}>{t("cmd_empty")}</div>
              ) : (
                filteredCmds.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`cmd-item ${idx === cmdIdx ? "active" : ""}`}
                    onClick={() => { setCmdOpen(false); c.run(); }}
                  >
                    {c.label}
                  </button>
                ))
              )}
            </div>
            <div className="cmd-foot">{t("shortcut_hint")}</div>
          </div>
        </div>
      )}
    </div>
  );
}
