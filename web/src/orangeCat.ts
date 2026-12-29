// 8 Original 100% Copyright-Safe Animated Mouse Cursor Themes (64x64 procedural chibi & pixel art)
// + smart 4-corner flood-fill edge background remover for Lilyco Cursor Studio Desktop.

import type { CursorRole } from "./api";

export interface SlotState {
  frames: HTMLCanvasElement[];
  hotX: number;
  hotY: number;
  bgTol: number;
  delayMs: number;
  activeFrame: number;
}

export interface DesktopThemeMeta {
  id: string;
  icon: string;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
  thumbUrl?: string;
  sprites?: Partial<Record<CursorRole, { urls: string[]; hotX: number; hotY: number; delayMs: number }>>;
}

export const DESKTOP_THEMES: DesktopThemeMeta[] = [
  {
    id: "NanoRagdollCat",
    icon: "✨",
    nameZh: "AI 软萌布偶猫",
    nameEn: "AI Ragdoll Kitten",
    descZh: "Google AI 96px 超清手绘 + 吹泡泡动图",
    descEn: "96px AI-illustrated Ragdoll + bubble",
    thumbUrl: "/cursors/ragdoll_arrow_f0.png",
    sprites: {
      Arrow: { urls: ["/cursors/ragdoll_arrow_f0.png"], hotX: 1, hotY: 1, delayMs: 360 },
      Hand: { urls: ["/cursors/ragdoll_hand_f0.png"], hotX: 1, hotY: 10, delayMs: 360 },
      IBeam: { urls: ["/cursors/ragdoll_ibeam_f0.png"], hotX: 13, hotY: 16, delayMs: 360 },
      Wait: { urls: ["/cursors/ragdoll_wait_f0.png", "/cursors/ragdoll_wait_f1.png"], hotX: 16, hotY: 16, delayMs: 360 },
      AppStarting: { urls: ["/cursors/ragdoll_appstarting_f0.png", "/cursors/ragdoll_appstarting_f1.png"], hotX: 1, hotY: 1, delayMs: 360 },
    },
  },
  {
    id: "NanoCorgiDog",
    icon: "✨",
    nameZh: "AI 奶油柯基犬",
    nameEn: "AI Cream Corgi",
    descZh: "Google AI 96px 超清柯基 + 睡觉泡泡",
    descEn: "96px AI-illustrated Corgi + bubble",
    thumbUrl: "/cursors/corgi_arrow_f0.png",
    sprites: {
      Arrow: { urls: ["/cursors/corgi_arrow_f0.png"], hotX: 1, hotY: 4, delayMs: 360 },
      Hand: { urls: ["/cursors/corgi_hand_f0.png"], hotX: 1, hotY: 8, delayMs: 360 },
      IBeam: { urls: ["/cursors/corgi_ibeam_f0.png"], hotX: 10, hotY: 16, delayMs: 360 },
      Wait: { urls: ["/cursors/corgi_wait_f0.png", "/cursors/corgi_wait_f1.png"], hotX: 16, hotY: 16, delayMs: 360 },
      AppStarting: { urls: ["/cursors/corgi_appstarting_f0.png", "/cursors/corgi_appstarting_f1.png"], hotX: 1, hotY: 3, delayMs: 360 },
    },
  },
  { id: "OrangeCat", icon: "🍊", nameZh: "摸鱼胖橘", nameEn: "Orange Tabby", descZh: "胖橘扒箭头 + 吹泡泡动图", descEn: "Chibi orange cat + sleep bubble" },
  { id: "CalicoCat", icon: "🌸", nameZh: "三花招财猫", nameEn: "Calico Cat", descZh: "橘黑三花 + 红铃铛动图", descEn: "Lucky calico cat + golden bell" },
  { id: "TuxedoCat", icon: "🐮", nameZh: "奶牛小猫咪", nameEn: "Tuxedo Cat", descZh: "黑白奶牛 + 粉嫩肉垫动图", descEn: "Tuxedo cat + pink paws" },
  { id: "ShibaInu", icon: "🐶", nameZh: "微笑柴犬", nameEn: "Happy Shiba", descZh: "元气柴犬 + 摇尾吐舌动图", descEn: "Cheerful Shiba Inu animation" },
  { id: "PixelDino", icon: "🦖", nameZh: "复古像素恐龙", nameEn: "Pixel Dino", descZh: "16-bit 小恐龙 + 奔跑动图", descEn: "16-bit retro running dino" },
  { id: "WorkerGhost", icon: "👻", nameZh: "摸鱼小幽灵", nameEn: "Office Ghost", descZh: "白胖小幽灵 + 冒汗动图", descEn: "Cute ghost + coffee busy" },
  { id: "StrawberryBear", icon: "🍓", nameZh: "草莓布丁熊", nameEn: "Strawberry Bear", descZh: "粉白草莓小熊 + 奶油动图", descEn: "Pastel strawberry bear" },
  { id: "CyberNeon", icon: "🔮", nameZh: "赛博霓虹机甲", nameEn: "Cyber Neon", descZh: "青紫全息箭头 + 脉冲雷达", descEn: "Holographic cyan-violet" },
];

function makeCanvas(draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = 64;
  cv.height = 64;
  const ctx = cv.getContext("2d");
  if (ctx) draw(ctx);
  return cv;
}

function drawBaseArrow(ctx: CanvasRenderingContext2D, fill: string, stroke: string) {
  ctx.lineJoin = "round";
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(5, 5); ctx.lineTo(5, 45); ctx.lineTo(16, 35); ctx.lineTo(25, 51);
  ctx.lineTo(32, 47); ctx.lineTo(23, 32); ctx.lineTo(37, 30);
  ctx.closePath(); ctx.fill(); ctx.stroke();
}

function drawBaseIBeam(ctx: CanvasRenderingContext2D, fill: string, stroke: string) {
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(19, 8); ctx.lineTo(43, 8); ctx.lineTo(43, 15); ctx.lineTo(34, 15);
  ctx.lineTo(34, 49); ctx.lineTo(43, 49); ctx.lineTo(43, 56); ctx.lineTo(19, 56);
  ctx.lineTo(19, 49); ctx.lineTo(28, 49); ctx.lineTo(28, 15); ctx.lineTo(19, 15);
  ctx.closePath(); ctx.fill(); ctx.stroke();
}

function drawCrossBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.fillStyle = "#ef4444"; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.45, cy - r * 0.45); ctx.lineTo(cx + r * 0.45, cy + r * 0.45);
  ctx.moveTo(cx + r * 0.45, cy - r * 0.45); ctx.lineTo(cx - r * 0.45, cy + r * 0.45);
  ctx.stroke();
}

function drawSpinner(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, phase: number, color: string) {
  ctx.strokeStyle = color; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy, r, phase, phase + Math.PI * 1.3); ctx.stroke();
}

interface PetSpec {
  variant: "orange" | "calico" | "tuxedo" | "shiba" | "bear";
  fur: string;
  bodyFill: string;
  earIn: string;
  outline: string;
  arrowFill: string;
  pawFill: string;
  accent: string;
  accentStroke: string;
}

function drawPetFace(ctx: CanvasRenderingContext2D, spec: PetSpec, cx: number, cy: number, sleeping: boolean) {
  ctx.fillStyle = spec.outline;
  if (spec.variant === "bear") {
    ctx.beginPath(); ctx.arc(cx - 11, cy - 11, 6.5, 0, Math.PI * 2); ctx.arc(cx + 11, cy - 11, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = spec.fur;
    ctx.beginPath(); ctx.arc(cx - 11, cy - 11, 4.5, 0, Math.PI * 2); ctx.arc(cx + 11, cy - 11, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = spec.earIn;
    ctx.beginPath(); ctx.arc(cx - 11, cy - 11, 2.4, 0, Math.PI * 2); ctx.arc(cx + 11, cy - 11, 2.4, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.beginPath(); ctx.moveTo(cx - 12, cy - 4); ctx.lineTo(cx - 14, cy - 18); ctx.lineTo(cx - 3, cy - 12); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx + 12, cy - 4); ctx.lineTo(cx + 14, cy - 18); ctx.lineTo(cx + 3, cy - 12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = spec.earIn;
    ctx.beginPath(); ctx.moveTo(cx - 10, cy - 6); ctx.lineTo(cx - 11, cy - 15); ctx.lineTo(cx - 4, cy - 11); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx + 10, cy - 6); ctx.lineTo(cx + 11, cy - 15); ctx.lineTo(cx + 4, cy - 11); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = spec.outline; ctx.beginPath(); ctx.ellipse(cx, cy, 16, 14, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = spec.fur; ctx.beginPath(); ctx.ellipse(cx, cy, 13.5, 11.5, 0, 0, Math.PI * 2); ctx.fill();

  if (spec.variant === "orange") {
    ctx.fillStyle = "#d97706";
    ctx.fillRect(cx - 1.5, cy - 11, 3, 5); ctx.fillRect(cx - 6, cy - 10, 2.5, 4); ctx.fillRect(cx + 3.5, cy - 10, 2.5, 4);
  } else if (spec.variant === "calico") {
    ctx.fillStyle = "#f97316"; ctx.beginPath(); ctx.arc(cx - 8, cy - 6, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#1f2937"; ctx.beginPath(); ctx.arc(cx + 8, cy - 6, 6, 0, Math.PI * 2); ctx.fill();
  } else if (spec.variant === "tuxedo") {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.ellipse(cx, cy + 5, 9, 6.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx, cy - 4); ctx.lineTo(cx - 6, cy + 4); ctx.lineTo(cx + 6, cy + 4); ctx.closePath(); ctx.fill();
  } else if (spec.variant === "shiba") {
    ctx.fillStyle = "#fef3c7";
    ctx.beginPath(); ctx.ellipse(cx, cy + 4.5, 11, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx - 5.5, cy - 4.5, 1.8, 0, Math.PI * 2); ctx.arc(cx + 5.5, cy - 4.5, 1.8, 0, Math.PI * 2); ctx.fill();
  } else if (spec.variant === "bear") {
    ctx.fillStyle = "#fff1f2"; ctx.beginPath(); ctx.ellipse(cx, cy + 3.5, 6.5, 4.8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#22c55e"; ctx.beginPath(); ctx.arc(cx, cy - 12, 3, 0, Math.PI * 2); ctx.fill();
  }

  ctx.fillStyle = "#fda4af";
  ctx.beginPath(); ctx.arc(cx - 7.5, cy + 3, 2.3, 0, Math.PI * 2); ctx.arc(cx + 7.5, cy + 3, 2.3, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#1e1b18"; ctx.fillStyle = "#1e1b18"; ctx.lineWidth = 2;
  if (sleeping) {
    ctx.beginPath(); ctx.moveTo(cx - 8, cy); ctx.quadraticCurveTo(cx - 5, cy + 3, cx - 2, cy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + 2, cy); ctx.quadraticCurveTo(cx + 5, cy + 3, cx + 8, cy); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(cx - 5.5, cy - 1, 2.3, 0, Math.PI * 2); ctx.arc(cx + 5.5, cy - 1, 2.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(cx - 6.2, cy - 1.8, 0.9, 0, Math.PI * 2); ctx.arc(cx + 4.8, cy - 1.8, 0.9, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = spec.variant === "shiba" ? "#29150b" : "#fb7185";
  ctx.beginPath(); ctx.arc(cx, cy + 2, 1.6, 0, Math.PI * 2); ctx.fill();
}

function buildPetTheme(spec: PetSpec): Record<CursorRole, SlotState> {
  const arrow = makeCanvas((ctx) => {
    drawPetFace(ctx, spec, 41, 38, false);
    drawBaseArrow(ctx, spec.arrowFill, spec.outline);
    ctx.fillStyle = spec.pawFill; ctx.strokeStyle = spec.outline; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(27, 34, 4.5, 3.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(31, 44, 4.5, 3.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  });
  const hand = makeCanvas((ctx) => {
    drawPetFace(ctx, spec, 36, 40, false);
    ctx.fillStyle = spec.pawFill; ctx.strokeStyle = spec.outline; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(14, 5, 11, 28, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#fb7185"; ctx.beginPath(); ctx.arc(19.5, 11, 2.8, 0, Math.PI * 2); ctx.fill();
  });
  const ibeam = makeCanvas((ctx) => {
    drawPetFace(ctx, spec, 43, 33, false);
    drawBaseIBeam(ctx, spec.arrowFill, spec.outline);
  });
  const busy1 = makeCanvas((ctx) => {
    ctx.fillStyle = spec.outline; ctx.beginPath(); ctx.ellipse(32, 42, 22, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = spec.bodyFill; ctx.beginPath(); ctx.ellipse(32, 42, 19, 11, 0, 0, Math.PI * 2); ctx.fill();
    drawPetFace(ctx, spec, 26, 34, true);
    ctx.fillStyle = spec.accent; ctx.strokeStyle = spec.outline; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(15, 37, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  });
  const busy2 = makeCanvas((ctx) => {
    ctx.fillStyle = spec.outline; ctx.beginPath(); ctx.ellipse(32, 42, 22, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = spec.bodyFill; ctx.beginPath(); ctx.ellipse(32, 42, 19, 11, 0, 0, Math.PI * 2); ctx.fill();
    drawPetFace(ctx, spec, 26, 34, spec.variant !== "tuxedo");
    ctx.fillStyle = spec.accent; ctx.strokeStyle = spec.outline; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(13, 35, 9.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.beginPath(); ctx.arc(10, 32, 2.5, 0, Math.PI * 2); ctx.fill();
  });
  const app1 = makeCanvas((ctx) => {
    drawPetFace(ctx, spec, 43, 40, false);
    drawBaseArrow(ctx, spec.arrowFill, spec.outline);
    drawSpinner(ctx, 46, 16, 9, 0, spec.accentStroke);
  });
  const app2 = makeCanvas((ctx) => {
    drawPetFace(ctx, spec, 43, 40, false);
    drawBaseArrow(ctx, spec.arrowFill, spec.outline);
    drawSpinner(ctx, 46, 16, 9, Math.PI, spec.accentStroke);
  });
  const unavail = makeCanvas((ctx) => {
    drawPetFace(ctx, spec, 32, 34, true);
    drawCrossBadge(ctx, 46, 18, 11);
  });
  return {
    Arrow: { frames: [arrow], hotX: 2, hotY: 2, bgTol: 0, delayMs: 260, activeFrame: 0 },
    Hand: { frames: [hand], hotX: 9, hotY: 3, bgTol: 0, delayMs: 260, activeFrame: 0 },
    IBeam: { frames: [ibeam], hotX: 16, hotY: 16, bgTol: 0, delayMs: 260, activeFrame: 0 },
    Wait: { frames: [busy1, busy2], hotX: 16, hotY: 16, bgTol: 0, delayMs: 340, activeFrame: 0 },
    AppStarting: { frames: [app1, app2], hotX: 2, hotY: 2, bgTol: 0, delayMs: 260, activeFrame: 0 },
    Unavailable: { frames: [unavail], hotX: 16, hotY: 16, bgTol: 0, delayMs: 260, activeFrame: 0 },
  };
}

function drawDino(ctx: CanvasRenderingContext2D, ox: number, oy: number, step: number) {
  const px = (x: number, y: number, w: number, h: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(ox + x * 3, oy + y * 3, w * 3, h * 3); };
  px(3, 0, 6, 5, "#22c55e"); px(2, 1, 1, 3, "#14532d"); px(9, 1, 1, 3, "#14532d"); px(4, 1, 1, 1, "#fff"); px(5, 1, 1, 1, "#0f172a");
  px(2, 5, 6, 5, "#22c55e"); px(1, 6, 1, 3, "#14532d"); px(0, 7, 2, 2, "#22c55e"); px(4, 6, 3, 3, "#bbf7d0");
  if (step === 0) { px(2, 10, 2, 3, "#14532d"); px(6, 10, 2, 2, "#22c55e"); }
  else { px(2, 10, 2, 2, "#22c55e"); px(6, 10, 2, 3, "#14532d"); }
}

function buildDinoTheme(): Record<CursorRole, SlotState> {
  const arrow = makeCanvas((ctx) => { drawDino(ctx, 26, 20, 0); drawBaseArrow(ctx, "#ecfdf5", "#14532d"); });
  const hand = makeCanvas((ctx) => {
    drawDino(ctx, 22, 22, 1);
    ctx.fillStyle = "#4ade80"; ctx.strokeStyle = "#14532d"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(14, 5, 10, 26, 4); ctx.fill(); ctx.stroke();
  });
  const ibeam = makeCanvas((ctx) => { drawDino(ctx, 30, 18, 0); drawBaseIBeam(ctx, "#ecfdf5", "#14532d"); });
  const w1 = makeCanvas((ctx) => { drawDino(ctx, 16, 14, 0); });
  const w2 = makeCanvas((ctx) => { drawDino(ctx, 16, 11, 1); });
  const a1 = makeCanvas((ctx) => { drawDino(ctx, 28, 22, 0); drawBaseArrow(ctx, "#ecfdf5", "#14532d"); drawSpinner(ctx, 46, 15, 8, 0, "#16a34a"); });
  const a2 = makeCanvas((ctx) => { drawDino(ctx, 28, 22, 1); drawBaseArrow(ctx, "#ecfdf5", "#14532d"); drawSpinner(ctx, 46, 15, 8, Math.PI, "#16a34a"); });
  const un = makeCanvas((ctx) => { drawDino(ctx, 14, 18, 0); drawCrossBadge(ctx, 46, 18, 11); });
  return {
    Arrow: { frames: [arrow], hotX: 2, hotY: 2, bgTol: 0, delayMs: 220, activeFrame: 0 },
    Hand: { frames: [hand], hotX: 9, hotY: 3, bgTol: 0, delayMs: 220, activeFrame: 0 },
    IBeam: { frames: [ibeam], hotX: 16, hotY: 16, bgTol: 0, delayMs: 220, activeFrame: 0 },
    Wait: { frames: [w1, w2], hotX: 16, hotY: 16, bgTol: 0, delayMs: 220, activeFrame: 0 },
    AppStarting: { frames: [a1, a2], hotX: 2, hotY: 2, bgTol: 0, delayMs: 240, activeFrame: 0 },
    Unavailable: { frames: [un], hotX: 16, hotY: 16, bgTol: 0, delayMs: 220, activeFrame: 0 },
  };
}

function drawGhost(ctx: CanvasRenderingContext2D, cx: number, cy: number, sweat: boolean) {
  ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "#334155"; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy - 4, 15, Math.PI, 0);
  ctx.lineTo(cx + 15, cy + 14); ctx.lineTo(cx + 9, cy + 10); ctx.lineTo(cx + 3, cy + 15);
  ctx.lineTo(cx - 3, cy + 10); ctx.lineTo(cx - 9, cy + 15); ctx.lineTo(cx - 15, cy + 11);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#0f172a"; ctx.beginPath(); ctx.arc(cx - 5, cy - 4, 2.4, 0, Math.PI * 2); ctx.arc(cx + 5, cy - 4, 2.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fda4af"; ctx.beginPath(); ctx.arc(cx - 9, cy + 1, 2.2, 0, Math.PI * 2); ctx.arc(cx + 9, cy + 1, 2.2, 0, Math.PI * 2); ctx.fill();
  if (sweat) { ctx.fillStyle = "#38bdf8"; ctx.beginPath(); ctx.arc(cx + 12, cy - 11, 3.5, 0, Math.PI * 2); ctx.fill(); }
}

function buildGhostTheme(): Record<CursorRole, SlotState> {
  const arrow = makeCanvas((ctx) => { drawGhost(ctx, 41, 38, false); drawBaseArrow(ctx, "#ffffff", "#334155"); });
  const hand = makeCanvas((ctx) => {
    drawGhost(ctx, 37, 38, false);
    ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "#334155"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(14, 5, 11, 26, 6); ctx.fill(); ctx.stroke();
  });
  const ibeam = makeCanvas((ctx) => { drawGhost(ctx, 43, 34, false); drawBaseIBeam(ctx, "#ffffff", "#334155"); });
  const w1 = makeCanvas((ctx) => { drawGhost(ctx, 32, 34, false); });
  const w2 = makeCanvas((ctx) => { drawGhost(ctx, 32, 30, true); });
  const a1 = makeCanvas((ctx) => { drawGhost(ctx, 42, 40, false); drawBaseArrow(ctx, "#ffffff", "#334155"); drawSpinner(ctx, 46, 15, 8, 0, "#6366f1"); });
  const a2 = makeCanvas((ctx) => { drawGhost(ctx, 42, 38, true); drawBaseArrow(ctx, "#ffffff", "#334155"); drawSpinner(ctx, 46, 15, 8, Math.PI, "#6366f1"); });
  const un = makeCanvas((ctx) => { drawGhost(ctx, 30, 36, true); drawCrossBadge(ctx, 46, 18, 11); });
  return {
    Arrow: { frames: [arrow], hotX: 2, hotY: 2, bgTol: 0, delayMs: 280, activeFrame: 0 },
    Hand: { frames: [hand], hotX: 9, hotY: 3, bgTol: 0, delayMs: 280, activeFrame: 0 },
    IBeam: { frames: [ibeam], hotX: 16, hotY: 16, bgTol: 0, delayMs: 280, activeFrame: 0 },
    Wait: { frames: [w1, w2], hotX: 16, hotY: 16, bgTol: 0, delayMs: 320, activeFrame: 0 },
    AppStarting: { frames: [a1, a2], hotX: 2, hotY: 2, bgTol: 0, delayMs: 280, activeFrame: 0 },
    Unavailable: { frames: [un], hotX: 16, hotY: 16, bgTol: 0, delayMs: 280, activeFrame: 0 },
  };
}

function buildCyberTheme(): Record<CursorRole, SlotState> {
  const holo = (ctx: CanvasRenderingContext2D) => {
    ctx.lineJoin = "miter";
    ctx.fillStyle = "#0f172a"; ctx.strokeStyle = "#22d3ee"; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(4, 4); ctx.lineTo(4, 48); ctx.lineTo(17, 36); ctx.lineTo(27, 54);
    ctx.lineTo(34, 50); ctx.lineTo(24, 33); ctx.lineTo(40, 31); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#a855f7"; ctx.beginPath(); ctx.moveTo(10, 14); ctx.lineTo(10, 33); ctx.lineTo(22, 27); ctx.closePath(); ctx.fill();
  };
  const arrow = makeCanvas(holo);
  const hand = makeCanvas((ctx) => {
    ctx.fillStyle = "#0f172a"; ctx.strokeStyle = "#22d3ee"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(15, 4, 12, 34, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#a855f7"; ctx.beginPath(); ctx.roundRect(10, 26, 36, 26, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#22d3ee"; ctx.fillRect(19, 9, 4, 10);
  });
  const ibeam = makeCanvas((ctx) => { drawBaseIBeam(ctx, "#0f172a", "#22d3ee"); });
  const radar = (phase: number) => makeCanvas((ctx) => {
    ctx.strokeStyle = "#22d3ee"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(32, 32, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "#a855f7"; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(32, 32, 14, phase, phase + Math.PI * 1.2); ctx.stroke();
    ctx.fillStyle = "#22d3ee"; ctx.beginPath(); ctx.arc(32, 32, 5, 0, Math.PI * 2); ctx.fill();
  });
  const a1 = makeCanvas((ctx) => { holo(ctx); drawSpinner(ctx, 46, 16, 9, 0, "#a855f7"); });
  const a2 = makeCanvas((ctx) => { holo(ctx); drawSpinner(ctx, 46, 16, 9, Math.PI, "#22d3ee"); });
  const un = makeCanvas((ctx) => {
    ctx.fillStyle = "#0f172a"; ctx.strokeStyle = "#f43f5e"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(32, 32, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(18, 18); ctx.lineTo(46, 46); ctx.moveTo(46, 18); ctx.lineTo(18, 46); ctx.stroke();
  });
  return {
    Arrow: { frames: [arrow], hotX: 2, hotY: 2, bgTol: 0, delayMs: 200, activeFrame: 0 },
    Hand: { frames: [hand], hotX: 10, hotY: 2, bgTol: 0, delayMs: 200, activeFrame: 0 },
    IBeam: { frames: [ibeam], hotX: 16, hotY: 16, bgTol: 0, delayMs: 200, activeFrame: 0 },
    Wait: { frames: [radar(0), radar(Math.PI)], hotX: 16, hotY: 16, bgTol: 0, delayMs: 220, activeFrame: 0 },
    AppStarting: { frames: [a1, a2], hotX: 2, hotY: 2, bgTol: 0, delayMs: 220, activeFrame: 0 },
    Unavailable: { frames: [un], hotX: 16, hotY: 16, bgTol: 0, delayMs: 200, activeFrame: 0 },
  };
}

export function buildThemePackById(id: string): Record<CursorRole, SlotState> {
  if (id === "PixelDino") return buildDinoTheme();
  if (id === "WorkerGhost") return buildGhostTheme();
  if (id === "CyberNeon") return buildCyberTheme();
  if (id === "CalicoCat") return buildPetTheme({ variant: "calico", fur: "#fffbeb", bodyFill: "#fff7ed", earIn: "#f97316", outline: "#292524", arrowFill: "#ffffff", pawFill: "#fff7ed", accent: "#facc15", accentStroke: "#ef4444" });
  if (id === "TuxedoCat") return buildPetTheme({ variant: "tuxedo", fur: "#1f2937", bodyFill: "#111827", earIn: "#fda4af", outline: "#09090b", arrowFill: "#ffffff", pawFill: "#ffffff", accent: "#f472b6", accentStroke: "#ec4899" });
  if (id === "ShibaInu") return buildPetTheme({ variant: "shiba", fur: "#f59e0b", bodyFill: "#ea580c", earIn: "#fef3c7", outline: "#451a03", arrowFill: "#fffbeb", pawFill: "#fef3c7", accent: "#fb7185", accentStroke: "#f59e0b" });
  if (id === "StrawberryBear") return buildPetTheme({ variant: "bear", fur: "#fbcfe8", bodyFill: "#f472b6", earIn: "#f43f5e", outline: "#831843", arrowFill: "#fff1f2", pawFill: "#fff1f2", accent: "#fb7185", accentStroke: "#ec4899" });
  return buildPetTheme({ variant: "orange", fur: "#fbbf24", bodyFill: "#f59e0b", earIn: "#f59e0b", outline: "#3b2416", arrowFill: "#ffffff", pawFill: "#fef3c7", accent: "rgba(125,211,252,0.85)", accentStroke: "#0284c7" });
}

export function buildOrangeCatDemo(): Record<CursorRole, SlotState> {
  return buildThemePackById("OrangeCat");
}

function loadUrlToCanvas(url: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const cv = document.createElement("canvas");
      cv.width = img.naturalWidth || 96;
      cv.height = img.naturalHeight || 96;
      cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
      resolve(cv);
    };
    img.onerror = () => reject(new Error(`failed to load ${url}`));
    img.src = url;
  });
}

export async function loadThemePackAsync(id: string): Promise<Record<CursorRole, SlotState>> {
  const meta = DESKTOP_THEMES.find((t) => t.id === id);
  if (!meta?.sprites) return buildThemePackById(id);
  const empty: Record<CursorRole, SlotState> = {
    Arrow: { frames: [], hotX: 2, hotY: 2, bgTol: 0, delayMs: 320, activeFrame: 0 },
    Hand: { frames: [], hotX: 9, hotY: 2, bgTol: 0, delayMs: 320, activeFrame: 0 },
    IBeam: { frames: [], hotX: 16, hotY: 16, bgTol: 0, delayMs: 320, activeFrame: 0 },
    Wait: { frames: [], hotX: 16, hotY: 16, bgTol: 0, delayMs: 360, activeFrame: 0 },
    AppStarting: { frames: [], hotX: 2, hotY: 2, bgTol: 0, delayMs: 360, activeFrame: 0 },
    Unavailable: { frames: [], hotX: 16, hotY: 16, bgTol: 0, delayMs: 320, activeFrame: 0 },
  };
  try {
    for (const [role, spec] of Object.entries(meta.sprites) as Array<[CursorRole, { urls: string[]; hotX: number; hotY: number; delayMs: number }]>) {
      const frames = await Promise.all(spec.urls.map(loadUrlToCanvas));
      empty[role] = { frames, hotX: spec.hotX, hotY: spec.hotY, bgTol: 0, delayMs: spec.delayMs, activeFrame: 0 };
    }
    return empty;
  } catch {
    return buildThemePackById(id);
  }
}

export function renderFrameRgba(src: HTMLCanvasElement, size: number, tol: number): Uint8ClampedArray {
  const cv = document.createElement("canvas");
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext("2d")!;
  const scale = Math.min(size / src.width, size / src.height);
  const dw = Math.max(1, Math.round(src.width * scale));
  const dh = Math.max(1, Math.round(src.height * scale));
  ctx.imageSmoothingEnabled = size >= 48;
  ctx.drawImage(src, Math.floor((size - dw) / 2), Math.floor((size - dh) / 2), dw, dh);
  const img = ctx.getImageData(0, 0, size, size);
  if (tol > 0) stripEdgeBackdrop(img.data, size, tol);
  return img.data;
}

function stripEdgeBackdrop(data: Uint8ClampedArray, size: number, tol: number) {
  const tolSq = tol * tol * 3;
  const corners = [0, size - 1, (size - 1) * size, size * size - 1];
  for (const start of corners) {
    const bo = start * 4;
    if (data[bo + 3] < 20) continue;
    const br = data[bo], bg = data[bo + 1], bb = data[bo + 2];
    const visited = new Uint8Array(size * size);
    const q = new Int32Array(size * size);
    let h = 0, t = 0;
    q[t++] = start;
    visited[start] = 1;
    while (h < t) {
      const idx = q[h++];
      const o = idx * 4;
      const dr = data[o] - br, dg = data[o + 1] - bg, db = data[o + 2] - bb;
      if (data[o + 3] >= 10 && dr * dr + dg * dg + db * db > tolSq) continue;
      data[o + 3] = 0;
      const x = idx % size, y = (idx - x) / size;
      const nb = [x > 0 ? idx - 1 : -1, x + 1 < size ? idx + 1 : -1, y > 0 ? idx - size : -1, y + 1 < size ? idx + size : -1];
      for (const n of nb) {
        if (n >= 0 && !visited[n]) { visited[n] = 1; q[t++] = n; }
      }
    }
  }
}

export function bytesToBase64(bytes: Uint8ClampedArray): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
