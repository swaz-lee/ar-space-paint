// [MODULE] src/render/text-texture.js — 캔버스 텍스처로 3D 배너·스티커의 글자를 그린다 (three 의존, 캔버스 없으면 null)
//  0.14.0 — 폰트/캔버스를 못 쓰는 환경(헤드리스·구형 브라우저)에서는 호출자가 색판으로 대체한다.

import * as THREE from "three";
import { TEXT_CONFIG } from "../config.js";

function canUseCanvas() {
  return (
    typeof document !== "undefined" &&
    typeof document.createElement === "function" &&
    typeof THREE.CanvasTexture === "function"
  );
}

/** 글자 크기를 상자에 맞춰 줄인다 */
function fitFontSize(ctx, text, maxWidth, maxHeight, startSize, weight, family) {
  let size = startSize;
  for (let i = 0; i < 24 && size > 8; i += 1) {
    ctx.font = `${weight} ${size}px ${family}`;
    const metrics = ctx.measureText(text);
    const width = metrics.width;
    const height = size * 1.18;
    if (width <= maxWidth && height <= maxHeight) break;
    size = Math.floor(size * 0.9);
  }
  return size;
}

/**
 * 문구 → 텍스처.
 * 반환: { texture, key } 또는 null(캔버스 없음)
 */
export function createLabelTexture(text, options = {}) {
  const spec = typeof text === "string" ? { content: text } : text || {};
  const content = String(spec.content || "").slice(0, TEXT_CONFIG.maxLength);
  if (!content) return null;
  const kind = options.kind === "sticker" ? "sticker" : "banner";
  const key = `${kind}|${content}|${spec.color || ""}|${spec.background || ""}`;
  if (!canUseCanvas()) return null;

  const width = kind === "sticker" ? TEXT_CONFIG.stickerTextureSize : TEXT_CONFIG.textureWidth;
  const height = kind === "sticker" ? TEXT_CONFIG.stickerTextureSize : TEXT_CONFIG.textureHeight;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
  if (!ctx) return null;

  const color = spec.color || TEXT_CONFIG.defaultColor;
  const background = spec.background || TEXT_CONFIG.background;

  ctx.clearRect(0, 0, width, height);
  if (kind === "banner") {
    const radius = Math.round(height * 0.22);
    ctx.fillStyle = background;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(0, 0, width, height, radius);
    else ctx.rect(0, 0, width, height);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, Math.round(height * 0.03));
    ctx.stroke();
  }

  const padding = Math.round(width * (kind === "sticker" ? 0.12 : 0.07));
  const size = kind === "sticker" ? Math.round(height * 0.62) : Math.round(height * 0.52);
  const fontSize = fitFontSize(ctx, content, width - padding * 2, height - padding * 2, size, TEXT_CONFIG.fontWeight, TEXT_CONFIG.fontFamily);
  ctx.font = `${TEXT_CONFIG.fontWeight} ${fontSize}px ${TEXT_CONFIG.fontFamily}`;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(content, width / 2, height / 2 + Math.round(height * 0.01));

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, key };
}

/** 문구가 바뀌었는지 비교하기 위한 키 */
export function labelTextureKey(text, kind = "banner") {
  if (!text || !text.content) return `${kind}|`;
  return `${kind}|${text.content}|${text.color || ""}|${text.background || ""}`;
}
