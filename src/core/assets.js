// [MODULE] src/core/assets.js — 이미지 자산(포스터·로고) 정규화·검증·조회 (three 비의존 순수 모듈)
//  0.20.0 — 파일 업로드/프리셋 SVG 데이터를 장면 assets[] 에 안전하게 담는다.
//  - data:image/* 만 허용, 길이 상한, SVG 스크립트 거부. 렌더는 data URL 을 그대로 텍스처로 읽는다.

import { ASSET_CONFIG } from "../config.js";

const DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml)(;[a-zA-Z0-9=_.-]+)*,/i;
const MIME_FROM_PREFIX = {
  png: "image/png",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  "svg+xml": "image/svg+xml",
};

function clampNumber(value, low, high, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(high, Math.max(low, n));
}

/** data URL 접두에서 MIME 을 읽는다 */
export function mimeFromDataUrl(dataUrl) {
  const match = DATA_URL_RE.exec(String(dataUrl || ""));
  if (!match) return null;
  return MIME_FROM_PREFIX[match[1].toLowerCase()] || null;
}

/**
 * 이미지 자산 하나 검증 — 잘못된 값은 null(버린다).
 * 반환: { id, name, mime, dataUrl, width, height, kind }
 */
export function normalizeAsset(raw, { index = 0 } = {}) {
  if (!raw || typeof raw !== "object") return null;
  const dataUrl = typeof raw.dataUrl === "string" ? raw.dataUrl.trim() : "";
  if (!dataUrl || dataUrl.length > ASSET_CONFIG.maxDataUrlLength) return null;
  const mime = mimeFromDataUrl(dataUrl);
  if (!mime || !ASSET_CONFIG.allowedMime.includes(mime)) return null;
  // SVG 안의 스크립트·이벤트 핸들러·외부 참조는 거부한다(업로드 이미지는 능동 콘텐츠가 아니어야 한다)
  if (mime === "image/svg+xml" && /<script|\son\w+\s*=|javascript:|<foreignObject/i.test(decodeURIComponentSafe(dataUrl))) {
    return null;
  }
  let id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 32) : `a_${index + 1}`;
  id = id.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!id) id = `a_${index + 1}`;
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, ASSET_CONFIG.nameMaxLength) : `이미지 ${index + 1}`;
  const width = Math.round(clampNumber(raw.width, 1, ASSET_CONFIG.maxDimension, ASSET_CONFIG.defaultWidth));
  const height = Math.round(clampNumber(raw.height, 1, ASSET_CONFIG.maxDimension, ASSET_CONFIG.defaultHeight));
  const kind = typeof raw.kind === "string" && raw.kind ? raw.kind.slice(0, 12) : mime === "image/svg+xml" ? "svg" : "image";
  return { id, name, mime, dataUrl, width, height, kind };
}

function decodeURIComponentSafe(text) {
  try {
    return decodeURIComponent(text);
  } catch (_) {
    return text;
  }
}

/** 자산 목록 검증 — 상한을 넘으면 자르고, 잘못된 항목은 경고를 남기고 버린다 */
export function normalizeAssets(rawList, warnings = null) {
  const assets = [];
  if (!Array.isArray(rawList)) return assets;
  if (rawList.length > ASSET_CONFIG.maxAssets && warnings) {
    warnings.push(`이미지가 너무 많아 앞의 ${ASSET_CONFIG.maxAssets}장만 불러왔습니다.`);
  }
  const seen = new Set();
  rawList.slice(0, ASSET_CONFIG.maxAssets).forEach((raw, index) => {
    const asset = normalizeAsset(raw, { index });
    if (!asset) {
      if (warnings) warnings.push(`이미지(${index + 1})를 해석하지 못해 건너뛰었습니다.`);
      return;
    }
    let id = asset.id;
    let suffix = 1;
    while (seen.has(id)) {
      suffix += 1;
      id = `${asset.id}_${suffix}`;
    }
    seen.add(id);
    assets.push({ ...asset, id });
  });
  return assets;
}

export function findAsset(assets, id) {
  if (!Array.isArray(assets) || !id) return null;
  return assets.find((asset) => asset && asset.id === id) || null;
}

/** 같은 id 가 있으면 교체, 없으면 뒤에 붙인다 — 상한 초과 시 가장 오래된 것부터 밀어낸다 */
export function upsertAsset(assets, asset) {
  const list = Array.isArray(assets) ? [...assets] : [];
  const normalized = normalizeAsset(asset, { index: list.length });
  if (!normalized) return list;
  const existing = list.findIndex((item) => item && item.id === normalized.id);
  if (existing >= 0) {
    list[existing] = normalized;
    return list;
  }
  list.push(normalized);
  while (list.length > ASSET_CONFIG.maxAssets) list.shift();
  return list;
}

/** 새 자산 id — 기존 id 와 겹치지 않게 */
export function nextAssetId(assets, prefix = "a") {
  const used = new Set((assets || []).map((asset) => asset && asset.id));
  let n = 1;
  while (used.has(`${prefix}_${n}`)) n += 1;
  return `${prefix}_${n}`;
}

/** HUD 한 줄 요약 */
export function describeAssets(assets) {
  const list = Array.isArray(assets) ? assets.filter(Boolean) : [];
  if (list.length === 0) return "이미지 0장 — [포스터]나 프리셋·업로드로 광고물·로고를 세워 보세요";
  const names = list.slice(0, 3).map((asset) => asset.name).join(", ");
  return `이미지 ${list.length}장 · ${names}${list.length > 3 ? " …" : ""}`;
}
