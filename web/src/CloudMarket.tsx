import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  ApiHttpError,
  cloudApi,
  type CloudSessionResponse,
  type CloudSlotPayload,
  type CursorRole,
  type DownloadThemeResponse,
  type MarketThemeCard,
} from "./api";
import type { SlotState } from "./orangeCat";

const ROLES: CursorRole[] = ["Arrow", "Hand", "IBeam", "Wait", "AppStarting", "Unavailable"];

const PAY_TIERS = [
  { cny: 1, fen: 100, pts: 10, label: "¥1 · 10积分" },
  { cny: 5, fen: 500, pts: 50, label: "¥5 · 50积分" },
  { cny: 10, fen: 1000, pts: 100, label: "¥10 · 100积分" },
  { cny: 20, fen: 2000, pts: 200, label: "¥20 · 200积分" },
  { cny: 50, fen: 5000, pts: 500, label: "¥50 · 500积分" },
];

const SERIES_FILTERS = [
  { key: "", label: "全部系列" },
  { key: "明日方舟", label: "♟️ 明日方舟 (Top 100 干员)" },
  { key: "王者荣耀", label: "⚔️ 王者荣耀 (全141英雄)" },
  { key: "热度榜Top100", label: "🔥 热度榜 Top 100" },
  { key: "HappySugarLife", label: "🍬 Happy Sugar Life" },
  { key: "原创萌宠", label: "🐾 原创萌宠" },
  { key: "顶流二次元", label: "✨ 顶流二次元" },
];

function toImgDataSrc(src: string): string {
  const s = (src || "").trim();
  if (!s) return "";
  return s.startsWith("data:") || s.startsWith("http://") || s.startsWith("https://")
    ? s
    : `data:image/png;base64,${s}`;
}

async function decodeDataUrlToCanvas(src: string): Promise<HTMLCanvasElement> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error("failed to decode cursor sprite"));
    im.src = toImgDataSrc(src);
  });
  const sz = Math.max(64, Math.min(96, Math.max(img.naturalWidth || 96, img.naturalHeight || 96)));
  const cv = document.createElement("canvas");
  cv.width = sz;
  cv.height = sz;
  const ctx = cv.getContext("2d")!;
  const scale = Math.min(sz / img.naturalWidth, sz / img.naturalHeight);
  const dw = Math.max(1, Math.round(img.naturalWidth * scale));
  const dh = Math.max(1, Math.round(img.naturalHeight * scale));
  ctx.drawImage(img, Math.floor((sz - dw) / 2), Math.floor((sz - dh) / 2), dw, dh);
  return cv;
}

export async function decodeCloudSlots(
  rawSlots: Record<string, CloudSlotPayload>,
): Promise<Record<CursorRole, SlotState>> {
  const out: Record<CursorRole, SlotState> = {
    Arrow: { frames: [], hotX: 2, hotY: 2, bgTol: 0, delayMs: 260, activeFrame: 0 },
    Hand: { frames: [], hotX: 9, hotY: 2, bgTol: 0, delayMs: 260, activeFrame: 0 },
    IBeam: { frames: [], hotX: 16, hotY: 16, bgTol: 0, delayMs: 260, activeFrame: 0 },
    Wait: { frames: [], hotX: 16, hotY: 16, bgTol: 0, delayMs: 260, activeFrame: 0 },
    AppStarting: { frames: [], hotX: 2, hotY: 2, bgTol: 0, delayMs: 260, activeFrame: 0 },
    Unavailable: { frames: [], hotX: 16, hotY: 16, bgTol: 0, delayMs: 260, activeFrame: 0 },
  };
  for (const role of ROLES) {
    const item = rawSlots[role];
    const rawFrames =
      item && Array.isArray(item.frames_b64) && item.frames_b64.length > 0
        ? item.frames_b64
        : item && Array.isArray(item.frames) && item.frames.length > 0
          ? item.frames
          : [];
    if (!item || rawFrames.length === 0) continue;
    const frames = await Promise.all(rawFrames.map(decodeDataUrlToCanvas));
    out[role] = {
      frames,
      hotX: Math.max(0, Math.min(31, Number(item.hotX ?? item.hot_x ?? out[role].hotX))),
      hotY: Math.max(0, Math.min(31, Number(item.hotY ?? item.hot_y ?? out[role].hotY))),
      bgTol: 0,
      delayMs: Math.max(60, Math.min(2000, Number(item.delayMs ?? item.delay_ms ?? 260))),
      activeFrame: 0,
    };
  }
  return out;
}

function makeSafeThemeId(title: string, fallbackId: string): string {
  const idPart = fallbackId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 28);
  if (idPart.length >= 4) return `Lilyco_${idPart}`.slice(0, 36);
  const ascii = title.replace(/[^A-Za-z0-9_-]/g, "");
  if (ascii.length >= 4) return ascii.slice(0, 32);
  return `Lilyco_${idPart || "Skin"}`;
}

function make32CursorUrl(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => {
      const cv = document.createElement("canvas");
      cv.width = 32;
      cv.height = 32;
      const ctx = cv.getContext("2d")!;
      const scale = Math.min(32 / im.naturalWidth, 32 / im.naturalHeight);
      const dw = Math.max(1, Math.round(im.naturalWidth * scale));
      const dh = Math.max(1, Math.round(im.naturalHeight * scale));
      ctx.drawImage(im, Math.floor((32 - dw) / 2), Math.floor((32 - dh) / 2), dw, dh);
      resolve(`url("${cv.toDataURL("image/png")}") 2 2, auto`);
    };
    im.onerror = () => resolve("pointer");
    im.src = toImgDataSrc(dataUrl);
  });
}

interface CloudMarketProps {
  effLang: "zh-CN" | "en";
  currentThemeName: string;
  currentSlots: Record<CursorRole, SlotState>;
  onApplyDownloaded: (
    safeName: string,
    decoded: Record<CursorRole, SlotState>,
    applyNow: boolean,
    meta: DownloadThemeResponse,
  ) => Promise<void>;
  onNotify: (msg: string) => void;
}

export function CloudMarket({
  effLang,
  currentThemeName,
  currentSlots,
  onApplyDownloaded,
  onNotify,
}: CloudMarketProps) {
  const isEn = effLang === "en";
  const [session, setSession] = useState<CloudSessionResponse | null>(null);
  const [themes, setThemes] = useState<MarketThemeCard[]>([]);
  const [creatorStats, setCreatorStats] = useState<{
    published_count: number;
    total_downloads: number;
    total_royalty_earned: number;
  } | null>(null);
  const [sort, setSort] = useState<"hot" | "new" | "free" | "mine">("hot");
  const [series, setSeries] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState("");

  // Preview modal state
  const [previewItem, setPreviewItem] = useState<MarketThemeCard | null>(null);
  const [previewCursorCss, setPreviewCursorCss] = useState("auto");
  const [previewClicks, setPreviewClicks] = useState(0);

  // Login modal state
  const [loginOpen, setLoginOpen] = useState(false);
  const [loginTab, setLoginTab] = useState<"oauth" | "email" | "token">("oauth");
  const [oauthUrl, setOauthUrl] = useState("");
  const [oauthWaiting, setOauthWaiting] = useState(false);
  const oauthPollRef = useRef<number | null>(null);
  const [emailInput, setEmailInput] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [otpInput, setOtpInput] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [loginMsg, setLoginMsg] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);

  // Payment modal state
  const [payOpen, setPayOpen] = useState(false);
  const [payMsg, setPayMsg] = useState("");
  const [payTierIdx, setPayTierIdx] = useState(1);
  const [wxOrderNo, setWxOrderNo] = useState("");
  const [wxCodeUrl, setWxCodeUrl] = useState("");
  const [apOrderNo, setApOrderNo] = useState("");
  const [apPayUrl, setApPayUrl] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);
  const pollTimerRef = useRef<number | null>(null);

  // Publish modal state
  const [pubOpen, setPubOpen] = useState(false);
  const [pubTitle, setPubTitle] = useState("");
  const [pubDesc, setPubDesc] = useState("");
  const [pubTags, setPubTags] = useState("原创,萌宠,动态光标");
  const [pubPrice, setPubPrice] = useState(20);
  const [pubAttest, setPubAttest] = useState(false);
  const [pubMsg, setPubMsg] = useState("");
  const [pubBusy, setPubBusy] = useState(false);

  // Pending action after login or top-up completes
  const pendingActionRef = useRef<{ item: MarketThemeCard; applyNow: boolean } | null>(null);

  const stopOAuthPolling = useCallback(() => {
    if (oauthPollRef.current !== null) {
      window.clearInterval(oauthPollRef.current);
      oauthPollRef.current = null;
    }
    setOauthWaiting(false);
  }, []);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => {
    stopPolling();
    stopOAuthPolling();
  }, [stopOAuthPolling, stopPolling]);

  const refreshSession = useCallback(async () => {
    try {
      const s = await cloudApi.session();
      setSession(s);
      return s;
    } catch {
      return null;
    }
  }, []);

  const refreshMarket = useCallback(
    async (nextSort = sort, nextQuery = query) => {
      setLoading(true);
      try {
        const res = await cloudApi.listMarket(nextSort, nextQuery);
        setThemes(res.themes || []);
        setCreatorStats(res.creator_summary ?? null);
        setBanner("");
      } catch (err) {
        setBanner(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [query, sort],
  );

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    void refreshMarket(sort, query);
  }, [sort, refreshMarket]);

  // Build hover cursor when Preview Modal opens
  useEffect(() => {
    if (!previewItem) return;
    setPreviewClicks(0);
    setPreviewCursorCss("auto");
    void make32CursorUrl(previewItem.preview_arrow_b64).then(setPreviewCursorCss);
  }, [previewItem]);

  // Draw WeChat QR onto canvas whenever wxCodeUrl updates
  useEffect(() => {
    if (!wxCodeUrl || !qrCanvasRef.current) return;
    void QRCode.toCanvas(qrCanvasRef.current, wxCodeUrl, {
      width: 184,
      margin: 2,
      color: { dark: "#111827", light: "#ffffff" },
    });
  }, [wxCodeUrl]);

  const executeDownloadAndApply = useCallback(
    async (item: MarketThemeCard, applyNow: boolean) => {
      setBusyId(item.id);
      try {
        const res = await cloudApi.downloadTheme(item.id);
        const decoded = await decodeCloudSlots(res.slots);
        const safeName = makeSafeThemeId(res.title || item.title, item.id);
        await onApplyDownloaded(safeName, decoded, applyNow, res);
        setPreviewItem(null);
        await Promise.all([refreshSession(), refreshMarket(sort, query)]);
        const royaltyNote =
          res.royalty_paid > 0
            ? `（扣 ${res.price_paid} 积分，原作者已实时获 ${res.royalty_paid} 积分 5% 分成，余额 ${res.remaining_points}）`
            : res.already_owned
              ? "（已拥有，本次免费重下）"
              : "（免费社区皮肤）";
        const doneText = applyNow
          ? `✅ 已一键应用《${item.title}》为本机系统鼠标${royaltyNote}`
          : `✅ 已载入《${item.title}》到下方编辑器${royaltyNote}`;
        setBanner(doneText);
        onNotify(doneText);
      } catch (err) {
        if (err instanceof ApiHttpError && err.status === 401) {
          pendingActionRef.current = { item, applyNow };
          setLoginMsg(
            isEn
              ? "Sign in to your Lilyco account to download, pay with points, and sync owned skins."
              : `请先登录 Lilyco 账号，即可${item.price_points > 0 ? "使用积分购买并" : ""}一键应用《${item.title}》！`,
          );
          setLoginOpen(true);
          return;
        }
        if (err instanceof ApiHttpError && err.status === 402) {
          pendingActionRef.current = { item, applyNow };
          const need = Math.max(1, (err.required ?? item.price_points) - (err.available ?? 0));
          const bestIdx = Math.max(
            0,
            PAY_TIERS.findIndex((t) => t.pts >= need),
          );
          setPayTierIdx(bestIdx === -1 ? PAY_TIERS.length - 1 : bestIdx);
          setWxOrderNo("");
          setWxCodeUrl("");
          setApOrderNo("");
          setApPayUrl("");
          setPayMsg(
            `购买《${item.title}》需要 ${err.required ?? item.price_points} 积分（当前可用 ${err.available ?? 0} 积分，还差 ${need} 积分）。扫码充值后自动扣分并一键切换本机鼠标！`,
          );
          setPayOpen(true);
          return;
        }
        const msg = `❌ ${err instanceof Error ? err.message : String(err)}`;
        setBanner(msg);
        onNotify(msg);
      } finally {
        setBusyId(null);
      }
    },
    [isEn, onApplyDownloaded, onNotify, query, refreshMarket, refreshSession, sort],
  );

  const resumePendingIfAny = useCallback(async () => {
    const pending = pendingActionRef.current;
    if (!pending) return;
    pendingActionRef.current = null;
    await executeDownloadAndApply(pending.item, pending.applyNow);
  }, [executeDownloadAndApply]);

  const handleStartOAuth = useCallback(async () => {
    stopOAuthPolling();
    setLoginBusy(true);
    setLoginMsg("正在向 lilyco42.top 发起 OAuth PKCE 授权请求…");
    try {
      const res = await cloudApi.startOAuth();
      setOauthUrl(res.authorize_url);
      setOauthWaiting(true);
      setLoginMsg(
        res.browser_opened
          ? "⏳ 已打开系统浏览器跳转至 lilyco42.top 授权页（若浏览器已登录将自动秒级跳回客户端）…"
          : "⏳ 请点击下方按钮在浏览器打开 lilyco42.top 完成 OAuth 登录授权…",
      );
      oauthPollRef.current = window.setInterval(() => {
        void cloudApi.oauthStatus().then(async (st) => {
          if (st.error) {
            stopOAuthPolling();
            setLoginMsg(`❌ ${st.error}`);
            return;
          }
          if (st.signed_in) {
            stopOAuthPolling();
            const s = await refreshSession();
            setLoginOpen(false);
            await refreshMarket(sort, query);
            onNotify(`✅ lilyco42.top OAuth 授权登录成功！当前可用积分：${s?.paid_points ?? 0}`);
            await resumePendingIfAny();
          }
        }).catch(() => {});
      }, 1200);
    } catch (err) {
      setLoginMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoginBusy(false);
    }
  }, [onNotify, query, refreshMarket, refreshSession, resumePendingIfAny, sort, stopOAuthPolling]);

  const handleSendCode = async () => {
    if (!emailInput.trim()) return;
    setLoginBusy(true);
    setLoginMsg("");
    try {
      const res = await cloudApi.sendEmailCode(emailInput.trim());
      setChallengeId(res.challenge_id);
      setLoginMsg(`✅ 6 位验证码已发送至 ${emailInput.trim()}（${res.expires_in}s 内有效）`);
    } catch (err) {
      setLoginMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoginBusy(false);
    }
  };

  const handleVerifyEmail = async () => {
    if (!challengeId || !otpInput.trim()) return;
    setLoginBusy(true);
    setLoginMsg("");
    try {
      const s = await cloudApi.verifyEmailCode(emailInput.trim(), challengeId, otpInput.trim());
      setSession(s);
      setLoginOpen(false);
      await refreshMarket(sort, query);
      onNotify(`✅ 登录成功！当前可用积分：${s.paid_points}`);
      await resumePendingIfAny();
    } catch (err) {
      setLoginMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoginBusy(false);
    }
  };

  const handleTokenLogin = async () => {
    if (!tokenInput.trim()) return;
    setLoginBusy(true);
    setLoginMsg("");
    try {
      const s = await cloudApi.loginWithToken(tokenInput.trim());
      setSession(s);
      setTokenInput("");
      setLoginOpen(false);
      await refreshMarket(sort, query);
      onNotify(`✅ 令牌登录成功！当前可用积分：${s.paid_points}`);
      await resumePendingIfAny();
    } catch (err) {
      setLoginMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    await cloudApi.logout();
    await refreshSession();
    await refreshMarket(sort, query);
    onNotify("👋 已退出云端账号");
  };

  const handleWechatPay = async () => {
    const tier = PAY_TIERS[payTierIdx];
    setPayBusy(true);
    setPayMsg("正在创建微信原生收款码…");
    stopPolling();
    try {
      const res = await cloudApi.createWechatOrder(tier.fen);
      setWxOrderNo(res.order_no);
      setWxCodeUrl(res.code_url);
      setPayMsg(`✅ 订单 ${res.order_no} 已创建：请微信扫码支付 ¥${tier.cny}（到账 ${tier.pts} 积分），每 3 秒自动检测…`);
      pollTimerRef.current = window.setInterval(() => {
        void cloudApi.checkWechatOrder(res.order_no).then(async (chk) => {
          if (chk.status === "paid") {
            stopPolling();
            setPayMsg("🎉 微信支付成功！积分已到账，正在自动完成购买与一键切换鼠标…");
            await refreshSession();
            setTimeout(() => {
              setPayOpen(false);
              void resumePendingIfAny();
            }, 900);
          }
        }).catch(() => {});
      }, 3000);
    } catch (err) {
      setPayMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPayBusy(false);
    }
  };

  const handleAlipayPay = async () => {
    const tier = PAY_TIERS[payTierIdx];
    setPayBusy(true);
    setPayMsg("正在创建支付宝收银台…");
    try {
      const res = await cloudApi.createAlipayOrder(tier.cny);
      setApOrderNo(res.order_no);
      setApPayUrl(res.payment_url);
      window.open(res.payment_url, "_blank", "noopener,noreferrer");
      setPayMsg(`✅ 已打开支付宝收银台（订单 ${res.order_no}，¥${tier.cny} → ${tier.pts} 积分）。付款后点击下方「检查到账并继续」！`);
    } catch (err) {
      setPayMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPayBusy(false);
    }
  };

  const handleManualCheckAndResume = async () => {
    setPayBusy(true);
    try {
      if (wxOrderNo) {
        const chk = await cloudApi.checkWechatOrder(wxOrderNo);
        if (chk.status === "paid") {
          stopPolling();
          setPayMsg("🎉 微信已到账！正在自动完成购买与切换…");
          await refreshSession();
          setPayOpen(false);
          await resumePendingIfAny();
          return;
        }
      }
      if (apOrderNo) {
        const chk = await cloudApi.checkAlipayOrder(apOrderNo);
        if (chk.status === "paid") {
          setPayMsg("🎉 支付宝已到账！正在自动完成购买与切换…");
          await refreshSession();
          setPayOpen(false);
          await resumePendingIfAny();
          return;
        }
      }
      const s = await refreshSession();
      const pending = pendingActionRef.current;
      if (s && pending && s.paid_points >= pending.item.price_points) {
        setPayOpen(false);
        await resumePendingIfAny();
        return;
      }
      setPayMsg(`当前可用积分 ${s?.paid_points ?? 0}，尚未检测到新到账，请完成扫码后稍等几秒再试。`);
    } catch (err) {
      setPayMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPayBusy(false);
    }
  };

  const handleOpenPublish = () => {
    if (!session?.signed_in) {
      setLoginMsg("请先登录 Lilyco 账号，再发布作品到社区市场赚取 5% 永久积分分成！");
      setLoginOpen(true);
      return;
    }
    setPubTitle(currentThemeName || "MyCustomCursor");
    setPubDesc("由 Lilyco Cursor Studio 桌面工坊制作的多动作动态光标，支持 Windows & Linux 双端一键应用！");
    setPubAttest(false);
    setPubMsg("");
    setPubOpen(true);
  };

  const handlePublishSubmit = async () => {
    if (!pubTitle.trim()) {
      setPubMsg("请填写皮肤名称");
      return;
    }
    if (!pubAttest) {
      setPubMsg("请先勾选原创/合法授权声明");
      return;
    }
    const arrowFrames = currentSlots.Arrow?.frames ?? [];
    if (arrowFrames.length === 0) {
      setPubMsg("当前编辑器缺少「正常选择」箭头图，请先加载或上传图片");
      return;
    }
    setPubBusy(true);
    setPubMsg("正在打包并发布到云端市场…");
    try {
      const slotsOut: Record<string, { frames: string[]; hotX: number; hotY: number; delayMs: number }> = {};
      for (const role of ROLES) {
        const st = currentSlots[role];
        if (!st || !st.frames.length) continue;
        slotsOut[role] = {
          frames: st.frames.map((cv) => cv.toDataURL("image/png")),
          hotX: st.hotX,
          hotY: st.hotY,
          delayMs: st.delayMs,
        };
      }
      const res = await cloudApi.publishTheme({
        title: pubTitle.trim(),
        description: pubDesc.trim() || "原创动态鼠标皮肤",
        tags: pubTags
          .split(/[,，\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 6),
        price_points: pubPrice,
        preview_arrow_b64: arrowFrames[0].toDataURL("image/png"),
        slots: slotsOut,
        attest_original: true,
      });
      setPubOpen(false);
      await refreshMarket("new", "");
      setSort("new");
      const okMsg = `🎉 ${res.message || "发布成功！"}（ID: ${res.theme_id}，每次付费下载你将自动获得 5% 积分分成）`;
      setBanner(okMsg);
      onNotify(okMsg);
    } catch (err) {
      setPubMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPubBusy(false);
    }
  };

  return (
    <section className="card cloud-card" data-testid="cloud-market-section">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
        <div>
          <strong style={{ fontSize: 15 }}>
            {isEn
              ? "🌐 Lilyco Cloud Community Market · Preview, Pay & 1-Click OS Apply"
              : "🌐 Lilyco 云端社区皮肤市场 · 试滑预览 / 积分付款 / 一键切换本机鼠标"}
          </strong>
          <div style={{ fontSize: 12, color: "var(--sub)", marginTop: 2 }}>
            {isEn
              ? `Connected: ${session?.cloud_url || "https://lilyco42.top"} · Creators earn ${session?.royalty_percent ?? 5}% permanent points royalty`
              : `云端同步：${session?.cloud_url || "https://lilyco42.top"} · SSH 引擎 ${session?.ssh_pool_online ?? 0} 台在线 · GCloud ${session?.gcloud_overflow_ready ? "就绪" : "待命"} · 创作者永久分成 ${session?.royalty_percent ?? 5}%`}
          </div>
        </div>
        <div className="row">
          {session?.signed_in ? (
            <>
              <span className="pill active" data-testid="cloud-account-badge">
                👤 {session.display_name || session.token_masked} · 🪙 {session.paid_points} 积分
                {session.is_vip ? " · ⚡VIP" : ""}
              </span>
              <button
                className="pill"
                type="button"
                onClick={() => {
                  pendingActionRef.current = null;
                  setWxOrderNo("");
                  setWxCodeUrl("");
                  setApOrderNo("");
                  setApPayUrl("");
                  setPayMsg("选择充值档位后微信扫码或支付宝支付，积分秒到账（可用于购买社区皮肤或 AI 生成）！");
                  setPayOpen(true);
                }}
              >
                💳 充值积分
              </button>
              <button className="pill" type="button" onClick={handleOpenPublish}>
                ☁️ 发布当前作品赚 5%
              </button>
              <button className="pill" type="button" onClick={() => void handleLogout()}>
                退出
              </button>
            </>
          ) : (
            <button
              className="btn btn-acc"
              type="button"
              data-testid="cloud-login-open-btn"
              onClick={() => {
                setLoginTab("oauth");
                setLoginMsg("");
                setLoginOpen(true);
              }}
            >
              🚀 {isEn ? "Sign In via lilyco42.top OAuth" : "lilyco42.top OAuth 一键登录"}
            </button>
          )}
        </div>
      </div>

      <div className="row" style={{ marginBottom: 10 }}>
        <input
          className="txt-input"
          type="search"
          placeholder={isEn ? "Search community skins, authors, tags..." : "搜索社区皮肤 / 作者 / 标签…"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void refreshMarket(sort, query);
          }}
          style={{ flex: "1 1 200px", minWidth: 160 }}
        />
        <button className="pill" type="button" disabled={loading} onClick={() => void refreshMarket(sort, query)}>
          🔄 {loading ? "加载中…" : "刷新广场"}
        </button>
        {(
          [
            ["hot", "🔥 热门下载"],
            ["new", "🆕 最新发布"],
            ["free", "🆓 免费分享"],
            ["mine", "👤 我的发布 & 5% 收益"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={`pill ${sort === k ? "active" : ""}`}
            onClick={() => setSort(k)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="row" style={{ marginBottom: 10 }}>
        {SERIES_FILTERS.map((sf) => (
          <button
            key={sf.key || "all"}
            type="button"
            className={`pill ${series === sf.key ? "active" : ""}`}
            data-testid={`series-filter-${sf.key || "all"}`}
            onClick={() => setSeries(sf.key)}
          >
            {sf.label}
          </button>
        ))}
      </div>

      {creatorStats && creatorStats.published_count > 0 && (
        <div className="status-bar" style={{ marginTop: 0, marginBottom: 10 }}>
          🎨 我的创作者收益：已发布 <b>{creatorStats.published_count}</b> 套 · 总下载{" "}
          <b>{creatorStats.total_downloads}</b> 次 · 累计 5% 积分分成{" "}
          <b style={{ color: "var(--acc)" }}>+{creatorStats.total_royalty_earned} 积分</b>
        </div>
      )}

      {banner && (
        <div className="status-bar" style={{ marginTop: 0, marginBottom: 10 }} data-testid="cloud-market-banner">
          {banner}
        </div>
      )}

      {(() => {
        const visibleThemes = series
          ? themes.filter((t) => (t.tags || []).some((tg) => tg.includes(series)) || t.title.includes(series))
          : themes;
        return visibleThemes.length === 0 ? (
        <div className="status-bar" style={{ textAlign: "center", padding: 18 }}>
          {loading
            ? "⏳ 正在拉取云端社区皮肤…"
            : "暂无匹配的社区皮肤（你可以点击右上角「☁️ 发布当前作品赚 5%」成为首位创作者！）"}
        </div>
      ) : (
        <div className="market-grid" data-testid="cloud-market-grid">
          {visibleThemes.map((item) => {
            const isFreeOrOwned = item.price_points === 0 || item.already_owned || item.is_mine;
            return (
              <div className="market-card" key={item.id} data-testid={`market-card-${item.id}`}>
                <div className="market-head">
                  <div className="market-thumb">
                    <img src={toImgDataSrc(item.preview_arrow_b64)} alt={item.title} loading="lazy" />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="market-title" title={item.title}>
                      {item.title}
                    </div>
                    <div className="market-meta">
                      @{item.author_name} · ⬇️ {item.downloads_count}
                    </div>
                    <div className="market-price-pill">
                      {item.price_points === 0
                        ? "🆓 免费共享"
                        : item.already_owned || item.is_mine
                          ? "✅ 已拥有 · 免费重下"
                          : `🪙 ${item.price_points} 积分 · 作者得 ${item.royalty_points} 积分 (5%)`}
                    </div>
                  </div>
                </div>
                <p className="market-desc">{item.description}</p>
                {item.tags.length > 0 && (
                  <div className="row" style={{ gap: 4, marginBottom: 8 }}>
                    {item.tags.slice(0, 4).map((tg) => (
                      <span key={tg} className="tag-chip">
                        #{tg}
                      </span>
                    ))}
                  </div>
                )}
                <div className="row" style={{ marginTop: "auto" }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ flex: "0 0 auto" }}
                    data-testid={`preview-btn-${item.id}`}
                    onClick={() => setPreviewItem(item)}
                  >
                    👀 试滑预览
                  </button>
                  <button
                    type="button"
                    className="btn btn-acc"
                    style={{ flex: 1 }}
                    disabled={busyId === item.id}
                    data-testid={`buy-apply-btn-${item.id}`}
                    onClick={() => void executeDownloadAndApply(item, true)}
                  >
                    {busyId === item.id
                      ? "⏳ 处理中…"
                      : isFreeOrOwned
                        ? "⚡ 一键应用到本机"
                        : `🪙 ${item.price_points} 积分买并用`}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      );
      })()}

      {/* Preview Modal */}
      {previewItem && (
        <div
          className="cmd-bg"
          role="dialog"
          aria-modal="true"
          data-testid="cloud-preview-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewItem(null);
          }}
        >
          <div className="cmd-box modal-wide">
            <div className="modal-head">
              <strong>👀 免费试滑预览 · {previewItem.title}</strong>
              <button className="pill" type="button" onClick={() => setPreviewItem(null)}>
                关闭
              </button>
            </div>
            <div className="modal-body">
              <div className="two-col" style={{ alignItems: "center" }}>
                <div style={{ textAlign: "center" }}>
                  <div className="preview-checker-lg">
                    <img src={toImgDataSrc(previewItem.preview_arrow_b64)} alt={previewItem.title} />
                  </div>
                  <div style={{ fontSize: 12, color: "var(--sub)", marginTop: 6 }}>
                    @{previewItem.author_name} · ⬇️ {previewItem.downloads_count} 次下载
                  </div>
                  <div className="market-price-pill" style={{ marginTop: 6 }}>
                    {previewItem.price_points === 0
                      ? "🆓 免费共享"
                      : previewItem.already_owned || previewItem.is_mine
                        ? "✅ 已拥有 · 随时免费下载"
                        : `🪙 ${previewItem.price_points} 积分 · 原作者得 ${previewItem.royalty_points} 积分 (5%)`}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
                    移入下方黑白双背景区，实时感受光标手感：
                  </div>
                  <div
                    className="hover-pad"
                    data-testid="cloud-preview-hover-pad"
                    style={{ cursor: previewCursorCss, minHeight: 168 }}
                  >
                    <button
                      type="button"
                      className="btn btn-acc"
                      style={{ cursor: previewCursorCss }}
                      onClick={() => setPreviewClicks((c) => c + 1)}
                    >
                      🎯 点我测试热区准度 ({previewClicks})
                    </button>
                    <span style={{ fontSize: 11.5, background: "rgba(0,0,0,0.65)", color: "#fff", padding: "3px 8px", borderRadius: 999 }}>
                      下载后含全部多动作 & 2 帧动图槽位
                    </span>
                  </div>
                  <p style={{ fontSize: 12.5, color: "var(--sub)", margin: "10px 0 0" }}>
                    {previewItem.description}
                  </p>
                </div>
              </div>
              <div className="row" style={{ marginTop: 14, justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="btn"
                  disabled={busyId === previewItem.id}
                  onClick={() => void executeDownloadAndApply(previewItem, false)}
                >
                  📥 仅下载到工作台微调
                </button>
                <button
                  type="button"
                  className="btn btn-acc"
                  disabled={busyId === previewItem.id}
                  data-testid="preview-modal-apply-btn"
                  onClick={() => void executeDownloadAndApply(previewItem, true)}
                >
                  {busyId === previewItem.id
                    ? "⏳ 正在购买并安装…"
                    : previewItem.price_points === 0 || previewItem.already_owned || previewItem.is_mine
                      ? "⚡ 立即一键应用到本机鼠标"
                      : `🪙 支付 ${previewItem.price_points} 积分并一键切换鼠标`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Login Modal */}
      {loginOpen && (
        <div
          className="cmd-bg"
          role="dialog"
          aria-modal="true"
          data-testid="cloud-login-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              stopOAuthPolling();
              setLoginOpen(false);
            }
          }}
        >
          <div className="cmd-box">
            <div className="modal-head">
              <strong>🚀 登录 Lilyco 账号（lilyco42.top OAuth）</strong>
              <button
                className="pill"
                type="button"
                onClick={() => {
                  stopOAuthPolling();
                  setLoginOpen(false);
                }}
              >
                关闭
              </button>
            </div>
            <div className="modal-body">
              <div className="row" style={{ marginBottom: 12 }}>
                <button
                  type="button"
                  className={`pill ${loginTab === "oauth" ? "active" : ""}`}
                  data-testid="login-tab-oauth"
                  onClick={() => setLoginTab("oauth")}
                >
                  🚀 官网 OAuth（推荐）
                </button>
                <button
                  type="button"
                  className={`pill ${loginTab === "email" ? "active" : ""}`}
                  onClick={() => setLoginTab("email")}
                >
                  📧 邮箱验证码
                </button>
                <button
                  type="button"
                  className={`pill ${loginTab === "token" ? "active" : ""}`}
                  data-testid="login-tab-token"
                  onClick={() => setLoginTab("token")}
                >
                  🔑 令牌登录
                </button>
              </div>
              {loginTab === "oauth" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ fontSize: 12.5, color: "var(--sub)", lineHeight: 1.55 }}>
                    采用标准 <b>OAuth 2.0 + PKCE (S256)</b> 安全回调：点击后将在默认浏览器打开 <b>lilyco42.top</b> 账号中心，若你已在网站登录将秒级自动回传授权并同步积分与已购皮肤，无需手动复制令牌。
                  </div>
                  <button
                    type="button"
                    className="btn btn-acc"
                    data-testid="oauth-start-btn"
                    disabled={loginBusy}
                    onClick={() => void handleStartOAuth()}
                    style={{ width: "100%", padding: "11px 14px", fontSize: 14 }}
                  >
                    {oauthWaiting
                      ? "⏳ 等待 lilyco42.top 浏览器授权回调中…"
                      : "🚀 前往 lilyco42.top 浏览器一键 OAuth 登录"}
                  </button>
                  {oauthUrl && (
                    <div className="row" style={{ justifyContent: "space-between", fontSize: 12 }}>
                      <a
                        href={oauthUrl}
                        target="_blank"
                        rel="noreferrer"
                        data-testid="oauth-fallback-link"
                        style={{ color: "var(--acc)", fontWeight: 700 }}
                      >
                        浏览器未自动弹出？点此手动打开授权页 ↗
                      </a>
                      <button
                        type="button"
                        className="pill"
                        onClick={() => void handleStartOAuth()}
                      >
                        重新发起
                      </button>
                    </div>
                  )}
                </div>
              ) : loginTab === "email" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div className="row">
                    <input
                      className="txt-input"
                      type="email"
                      placeholder="输入你的邮箱（新邮箱自动注册）"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="btn"
                      disabled={loginBusy}
                      onClick={() => void handleSendCode()}
                    >
                      发送验证码
                    </button>
                  </div>
                  <div className="row">
                    <input
                      className="txt-input"
                      type="text"
                      placeholder="输入 6 位邮箱验证码"
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="btn btn-acc"
                      disabled={loginBusy || !challengeId}
                      onClick={() => void handleVerifyEmail()}
                    >
                      验证并登录
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <input
                    className="txt-input"
                    type="password"
                    data-testid="cloud-token-input"
                    placeholder="粘贴 Lilyco 订阅 / 账号令牌 (sub_token)"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-acc"
                    data-testid="cloud-token-submit"
                    disabled={loginBusy}
                    onClick={() => void handleTokenLogin()}
                  >
                    {loginBusy ? "验证中…" : "验证令牌并保存登录态"}
                  </button>
                </div>
              )}
              {loginMsg && <div className="status-bar">{loginMsg}</div>}
            </div>
          </div>
        </div>
      )}

      {/* 1-Click Payment / Recharge Modal */}
      {payOpen && (
        <div
          className="cmd-bg"
          role="dialog"
          aria-modal="true"
          data-testid="cloud-pay-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              stopPolling();
              setPayOpen(false);
            }
          }}
        >
          <div className="cmd-box modal-wide">
            <div className="modal-head">
              <strong>💳 一键扫码充值积分 · 到账自动扣分并切换鼠标</strong>
              <button
                className="pill"
                type="button"
                onClick={() => {
                  stopPolling();
                  setPayOpen(false);
                }}
              >
                关闭
              </button>
            </div>
            <div className="modal-body">
              <div className="status-bar" style={{ marginTop: 0, marginBottom: 12 }} data-testid="cloud-pay-msg">
                {payMsg}
              </div>
              <div className="row" style={{ marginBottom: 12 }}>
                {PAY_TIERS.map((tier, idx) => (
                  <button
                    key={tier.fen}
                    type="button"
                    className={`pill ${payTierIdx === idx ? "active" : ""}`}
                    onClick={() => setPayTierIdx(idx)}
                  >
                    {tier.label}
                  </button>
                ))}
              </div>
              <div className="row" style={{ marginBottom: 12 }}>
                <button
                  type="button"
                  className="btn btn-wx"
                  disabled={payBusy}
                  data-testid="pay-wechat-btn"
                  onClick={() => void handleWechatPay()}
                >
                  💚 微信原生扫码支付 (¥{PAY_TIERS[payTierIdx].cny})
                </button>
                <button
                  type="button"
                  className="btn btn-ali"
                  disabled={payBusy}
                  data-testid="pay-alipay-btn"
                  onClick={() => void handleAlipayPay()}
                >
                  💙 支付宝网页收银台 (¥{PAY_TIERS[payTierIdx].cny})
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={payBusy}
                  data-testid="pay-check-resume-btn"
                  onClick={() => void handleManualCheckAndResume()}
                >
                  🔄 刷新余额并立即应用
                </button>
              </div>
              {wxCodeUrl && (
                <div style={{ textAlign: "center", padding: 12, background: "var(--muted)", borderRadius: 12 }}>
                  <canvas ref={qrCanvasRef} width={184} height={184} style={{ borderRadius: 8, background: "#fff" }} />
                  <div style={{ fontSize: 12.5, marginTop: 6, fontWeight: 700 }}>
                    请打开微信扫一扫支付 ¥{PAY_TIERS[payTierIdx].cny}（订单 {wxOrderNo}）
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--sub)" }}>
                    支付成功后 3 秒内自动入账并立即完成鼠标切换
                  </div>
                </div>
              )}
              {apPayUrl && (
                <div className="status-bar">
                  支付宝收银台链接已生成（订单 {apOrderNo}）：
                  <a href={apPayUrl} target="_blank" rel="noreferrer" style={{ color: "var(--acc)", fontWeight: 700 }}>
                    点此重新打开支付宝 ↗
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Publish Current Work Modal */}
      {pubOpen && (
        <div
          className="cmd-bg"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPubOpen(false);
          }}
        >
          <div className="cmd-box">
            <div className="modal-head">
              <strong>☁️ 发布皮肤到社区市场 · 赚 5% 永久积分</strong>
              <button className="pill" type="button" onClick={() => setPubOpen(false)}>
                关闭
              </button>
            </div>
            <div className="modal-body" style={{ display: "flex", flexDirection: "column", gap: 9 }}>
              <input
                className="txt-input"
                type="text"
                maxLength={40}
                placeholder="皮肤标题（如：奶油三花猫动态光标）"
                value={pubTitle}
                onChange={(e) => setPubTitle(e.target.value)}
              />
              <input
                className="txt-input"
                type="text"
                maxLength={240}
                placeholder="一句话亮点描述"
                value={pubDesc}
                onChange={(e) => setPubDesc(e.target.value)}
              />
              <div className="row">
                <input
                  className="txt-input"
                  type="text"
                  placeholder="标签（逗号分隔）"
                  value={pubTags}
                  onChange={(e) => setPubTags(e.target.value)}
                  style={{ flex: 1 }}
                />
                <select
                  className="tb-select"
                  value={pubPrice}
                  onChange={(e) => setPubPrice(Number(e.target.value))}
                >
                  <option value={0}>0 积分（免费引流）</option>
                  <option value={5}>5 积分（每次得 1 积分）</option>
                  <option value={10}>10 积分（每次得 1 积分）</option>
                  <option value={20}>20 积分（每次得 1 积分）</option>
                  <option value={50}>50 积分（每次得 2 积分）</option>
                  <option value={100}>100 积分（每次得 5 积分）</option>
                </select>
              </div>
              <label style={{ fontSize: 12.5, display: "flex", alignItems: "center", gap: 6 }}>
                <input
                  type="checkbox"
                  checked={pubAttest}
                  onChange={(e) => setPubAttest(e.target.checked)}
                />
                我确认该作品为原创或拥有合法授权，不含第三方侵权素材
              </label>
              <button
                type="button"
                className="btn btn-acc"
                disabled={pubBusy}
                onClick={() => void handlePublishSubmit()}
              >
                {pubBusy ? "发布中…" : "🚀 立即上架社区市场（每次下载自动享 5% 积分分成）"}
              </button>
              {pubMsg && <div className="status-bar">{pubMsg}</div>}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
