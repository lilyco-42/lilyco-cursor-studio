// Built-in 100% original procedural pixel/chibi Orange Cat 4-pose starter + edge flood-fill cleaner.

import type { CursorRole } from "./api";

export interface SlotState {
  frames: HTMLCanvasElement[];
  hotX: number;
  hotY: number;
  bgTol: number;
  delayMs: number;
  activeFrame: number;
}

function makeCanvas(draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = 64;
  cv.height = 64;
  const ctx = cv.getContext("2d");
  if (ctx) draw(ctx);
  return cv;
}

function drawCatHead(ctx: CanvasRenderingContext2D, cx: number, cy: number, sleeping: boolean) {
  ctx.fillStyle = "#3b2416";
  ctx.beginPath(); ctx.moveTo(cx - 12, cy - 4); ctx.lineTo(cx - 14, cy - 18); ctx.lineTo(cx - 3, cy - 12); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(cx + 12, cy - 4); ctx.lineTo(cx + 14, cy - 18); ctx.lineTo(cx + 3, cy - 12); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#f59e0b";
  ctx.beginPath(); ctx.moveTo(cx - 10, cy - 6); ctx.lineTo(cx - 11, cy - 15); ctx.lineTo(cx - 4, cy - 11); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(cx + 10, cy - 6); ctx.lineTo(cx + 11, cy - 15); ctx.lineTo(cx + 4, cy - 11); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#3b2416";
  ctx.beginPath(); ctx.ellipse(cx, cy, 16, 14, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fbbf24";
  ctx.beginPath(); ctx.ellipse(cx, cy, 13.5, 11.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#d97706";
  ctx.fillRect(cx - 1.5, cy - 11, 3, 5);
  ctx.fillRect(cx - 6, cy - 10, 2.5, 4);
  ctx.fillRect(cx + 3.5, cy - 10, 2.5, 4);
  ctx.fillStyle = "#fda4af";
  ctx.beginPath(); ctx.arc(cx - 7.5, cy + 3, 2.4, 0, Math.PI * 2); ctx.arc(cx + 7.5, cy + 3, 2.4, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#29150b";
  ctx.fillStyle = "#29150b";
  ctx.lineWidth = 2;
  if (sleeping) {
    ctx.beginPath(); ctx.moveTo(cx - 8, cy); ctx.quadraticCurveTo(cx - 5, cy + 3, cx - 2, cy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + 2, cy); ctx.quadraticCurveTo(cx + 5, cy + 3, cx + 8, cy); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(cx - 5.5, cy - 1, 2.3, 0, Math.PI * 2); ctx.arc(cx + 5.5, cy - 1, 2.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(cx - 6.2, cy - 1.8, 0.9, 0, Math.PI * 2); ctx.arc(cx + 4.8, cy - 1.8, 0.9, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = "#fb7185";
  ctx.beginPath(); ctx.arc(cx, cy + 2, 1.5, 0, Math.PI * 2); ctx.fill();
}

export function buildOrangeCatDemo(): Record<CursorRole, SlotState> {
  const arrow = makeCanvas((ctx) => {
    drawCatHead(ctx, 41, 38, false);
    ctx.lineJoin = "round";
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(5, 5); ctx.lineTo(5, 45); ctx.lineTo(16, 35); ctx.lineTo(25, 51);
    ctx.lineTo(32, 47); ctx.lineTo(23, 32); ctx.lineTo(37, 30);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#fef3c7"; ctx.strokeStyle = "#3b2416"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(27, 34, 4.5, 3.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(31, 44, 4.5, 3.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  });

  const hand = makeCanvas((ctx) => {
    drawCatHead(ctx, 36, 40, false);
    ctx.fillStyle = "#fef3c7"; ctx.strokeStyle = "#3b2416"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(14, 5, 11, 28, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#fb7185";
    ctx.beginPath(); ctx.arc(19.5, 11, 2.8, 0, Math.PI * 2); ctx.fill();
  });

  const ibeam = makeCanvas((ctx) => {
    drawCatHead(ctx, 43, 33, false);
    ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(20, 8); ctx.lineTo(44, 8); ctx.lineTo(44, 15); ctx.lineTo(35, 15);
    ctx.lineTo(35, 49); ctx.lineTo(44, 49); ctx.lineTo(44, 56); ctx.lineTo(20, 56);
    ctx.lineTo(20, 49); ctx.lineTo(29, 49); ctx.lineTo(29, 15); ctx.lineTo(20, 15);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  });

  const busy1 = makeCanvas((ctx) => {
    ctx.fillStyle = "#3b2416"; ctx.beginPath(); ctx.ellipse(32, 42, 22, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#f59e0b"; ctx.beginPath(); ctx.ellipse(32, 42, 19, 11, 0, 0, Math.PI * 2); ctx.fill();
    drawCatHead(ctx, 26, 34, true);
    ctx.fillStyle = "rgba(125,211,252,0.75)"; ctx.strokeStyle = "#0284c7"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(16, 37, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  });

  const busy2 = makeCanvas((ctx) => {
    ctx.fillStyle = "#3b2416"; ctx.beginPath(); ctx.ellipse(32, 42, 22, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#f59e0b"; ctx.beginPath(); ctx.ellipse(32, 42, 19, 11, 0, 0, Math.PI * 2); ctx.fill();
    drawCatHead(ctx, 26, 34, true);
    ctx.fillStyle = "rgba(125,211,252,0.85)"; ctx.strokeStyle = "#0284c7"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(13, 35, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath(); ctx.arc(10, 32, 2.5, 0, Math.PI * 2); ctx.fill();
  });

  return {
    Arrow: { frames: [arrow], hotX: 2, hotY: 2, bgTol: 0, delayMs: 260, activeFrame: 0 },
    Hand: { frames: [hand], hotX: 9, hotY: 3, bgTol: 0, delayMs: 260, activeFrame: 0 },
    IBeam: { frames: [ibeam], hotX: 16, hotY: 16, bgTol: 0, delayMs: 260, activeFrame: 0 },
    Wait: { frames: [busy1, busy2], hotX: 16, hotY: 16, bgTol: 0, delayMs: 360, activeFrame: 0 },
    AppStarting: { frames: [], hotX: 2, hotY: 2, bgTol: 0, delayMs: 260, activeFrame: 0 },
    Unavailable: { frames: [], hotX: 16, hotY: 16, bgTol: 0, delayMs: 260, activeFrame: 0 },
  };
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
