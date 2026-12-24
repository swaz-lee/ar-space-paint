// [MODULE] src/core/markerAnchor.js — QR·마커 기반 현장 고정(Anchor) (0.44.0) — three·DOM 비의존 순수 모듈
//
//  · 현장(바닥·벽·입구)에 붙인 QR 마커를 '장면 로컬 좌표계의 어느 자리·어느 방향'으로 등록해 두고,
//    마커가 인식되면 그 기준으로 장면 원점(anchor origin)을 다시 계산한다.
//  · 마커 레코드(앵커): { id, label, zoneId, worldOffset:{x,y,z}, yawDeg, physicalSizeM, codePayload, createdAt }
//      - worldOffset : 마커 중심의 장면 로컬 좌표(m). 장면 원점을 기준으로 어디에 붙어 있는가.
//      - yawDeg      : 마커 정면이 향하는 장면 로컬 방향(도, 0° = 장면 +Z 쪽 — 장면을 마주 보는 사람 쪽).
//      - physicalSizeM: 실제 인쇄한 QR 한 변의 길이(m) — 겉보기 크기로 거리를 근사할 때 쓴다.
//      - codePayload : QR 에 담기는 결정론적 문자열(장면·구역·마커 식별자). 오프셋을 고쳐도 QR 은 그대로.
//  · 좌표 규약은 scene-store.js / anchor.js 와 같다:
//      local→world : wx = ox + (lx·cosθ − lz·sinθ), wy = oy + ly, wz = oz + (lx·sinθ + lz·cosθ)
//  · 정직한 범위: BarcodeDetector 는 3D 자세를 주지 않는다. 카메라 인식의 자세는 화면상 위치·겉보기
//    크기로 구한 '근사'이며(정밀 SLAM·ARCore 앵커 아님), 테스트 인식은 시뮬레이션임을 값에 남긴다.

import { MARKER_CONFIG } from "../config.js";
import { encodeQr, qrToSvg } from "./qr.js";

const DEG = Math.PI / 180;
const SCENE_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const ZONE_ID_RE = /^[A-Za-z0-9_-]{1,48}$/;
const ANCHOR_ID_RE = /^[A-Za-z0-9_-]{1,48}$/;
const PAYLOAD_KEYS = ["v", "scene", "zone", "id", "label"];

function toFinite(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function round(value, digits = 4) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/** 라디안 정규화 (−π, π] */
export function normalizeAngleRad(rad) {
  const value = toFinite(rad);
  if (value === null) return 0;
  let angle = value % (Math.PI * 2);
  if (angle <= -Math.PI) angle += Math.PI * 2;
  if (angle > Math.PI) angle -= Math.PI * 2;
  return angle;
}

/** 도 정규화 (−180, 180] */
export function normalizeAngleDeg(deg) {
  const value = toFinite(deg);
  if (value === null) return 0;
  let angle = value % 360;
  if (angle <= -180) angle += 360;
  if (angle > 180) angle -= 360;
  return Math.round(angle * 1000) / 1000 + 0;
}

function sanitizeLabel(value, fallback = "") {
  if (typeof value !== "string") return fallback;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, MARKER_CONFIG.labelMaxLength);
}

function sanitizeSceneId(value) {
  return typeof value === "string" && SCENE_ID_RE.test(value) ? value : "";
}

function sanitizeZoneId(value) {
  if (value === null || value === undefined || value === "") return null;
  return typeof value === "string" && ZONE_ID_RE.test(value) ? value : null;
}

function sanitizeAnchorId(value) {
  return typeof value === "string" && ANCHOR_ID_RE.test(value) ? value : "";
}

function normalizeSize(value, fallback = MARKER_CONFIG.defaultPhysicalSizeM) {
  const n = toFinite(value);
  const base = n === null ? fallback : n;
  return round(clamp(base, MARKER_CONFIG.minPhysicalSizeM, MARKER_CONFIG.maxPhysicalSizeM), 3);
}

/** worldOffset({x,y,z} 또는 [x,y,z]) → 유한한 {x,y,z}. 각 축은 범위로 자르고, 숫자가 아닌 축은 0. 객체 자체가 잘못되면 fallback */
export function normalizeWorldOffset(value, fallback = { x: 0, y: 0, z: 0 }) {
  if (!value) return { x: fallback.x, y: fallback.y, z: fallback.z };
  const raw = Array.isArray(value) ? value : typeof value === "object" ? [value.x, value.y, value.z] : null;
  if (!raw) return { x: fallback.x, y: fallback.y, z: fallback.z };
  const max = MARKER_CONFIG.maxOffsetAbsM;
  const axis = (v) => {
    const n = toFinite(v);
    return n === null ? 0 : round(clamp(n, -max, max));
  };
  return { x: axis(raw[0]), y: axis(raw[1]), z: axis(raw[2]) };
}

function cloneAnchor(anchor) {
  return anchor ? { ...anchor, worldOffset: { ...anchor.worldOffset } } : null;
}

// ===================== 페이로드 인코딩·디코딩 =====================

/**
 * 마커 페이로드 인코딩 — 결정론적(같은 입력 → 같은 문자열, 파라미터 순서 고정 v·scene·zone·id·label).
 * 반환: { ok:true, payload } | { ok:false, code, message }
 */
export function encodeMarkerPayload(input = {}) {
  if (!input || typeof input !== "object") {
    return { ok: false, code: "invalid_input", message: "마커 정보가 올바르지 않습니다." };
  }
  const scene = typeof input.scene === "string" ? input.scene : "";
  if (!SCENE_ID_RE.test(scene)) {
    return { ok: false, code: "invalid_scene", message: "장면 식별자가 올바르지 않습니다." };
  }
  const id = typeof input.id === "string" ? input.id : "";
  if (!ANCHOR_ID_RE.test(id)) {
    return { ok: false, code: "invalid_id", message: "마커 식별자가 올바르지 않습니다." };
  }
  const zoneRaw = input.zone === null || input.zone === undefined ? "" : String(input.zone);
  if (zoneRaw !== "" && !ZONE_ID_RE.test(zoneRaw)) {
    return { ok: false, code: "invalid_zone", message: "구역 식별자가 올바르지 않습니다." };
  }
  const label = sanitizeLabel(input.label);
  const params = [
    `v=${MARKER_CONFIG.payloadVersion}`,
    `scene=${encodeURIComponent(scene)}`,
    `zone=${encodeURIComponent(zoneRaw)}`,
    `id=${encodeURIComponent(id)}`,
  ];
  if (label) params.push(`label=${encodeURIComponent(label)}`);
  const payload = `${MARKER_CONFIG.payloadScheme}?${params.join("&")}`;
  if (payload.length > MARKER_CONFIG.payloadMaxLength) {
    return { ok: false, code: "too_long", message: "마커 코드가 너무 깁니다." };
  }
  return { ok: true, payload };
}

function extractQuery(text) {
  const trimmed = String(text).trim();
  if (!trimmed) return null;
  if (trimmed.startsWith(`${MARKER_CONFIG.payloadScheme}?`)) return trimmed.slice(MARKER_CONFIG.payloadScheme.length + 1);
  if (trimmed.startsWith(`${MARKER_CONFIG.payloadScheme}`)) return null; // 쿼리 없는 스킴
  if (/^https?:\/\//i.test(trimmed)) {
    const q = trimmed.indexOf("?");
    if (q < 0) return null;
    return trimmed.slice(q + 1).split("#")[0];
  }
  if (trimmed.startsWith("?")) return trimmed.slice(1).split("#")[0];
  if (trimmed.includes("=")) return trimmed.split("#")[0];
  return null;
}

/**
 * 마커 페이로드 파싱 — `arspace://anchor?v=1&scene=…&zone=…&id=…[&label=…]`,
 * URL 쿼리(`?v=1&…` 또는 `v=1&…`)를 받는다. 모르는 파라미터·중복·버전 불일치는 거부.
 * 반환: { ok:true, payload:{ v, scene, zone, id, label } } | { ok:false, code, message }
 */
export function decodeMarkerPayload(text) {
  if (typeof text !== "string" || text.trim() === "") {
    return { ok: false, code: "empty", message: "마커 코드가 비어 있습니다." };
  }
  if (text.length > MARKER_CONFIG.payloadMaxLength * 2) {
    return { ok: false, code: "too_long", message: "마커 코드가 너무 깁니다." };
  }
  if (/[\u0000-\u001f\u007f]/.test(text)) {
    return { ok: false, code: "malformed", message: "마커 코드에 허용되지 않는 문자가 있습니다." };
  }
  const query = extractQuery(text);
  if (query === null || query === "") {
    return { ok: false, code: "malformed", message: "마커 코드 형식이 아닙니다 — arspace://anchor?v=1&… 형식으로 입력해 주세요." };
  }
  const params = {};
  for (const part of query.split("&")) {
    if (!part) return { ok: false, code: "malformed", message: "마커 코드 형식이 아닙니다." };
    const eq = part.indexOf("=");
    if (eq <= 0) return { ok: false, code: "malformed", message: "마커 코드 형식이 아닙니다." };
    const key = part.slice(0, eq);
    const rawValue = part.slice(eq + 1);
    if (!PAYLOAD_KEYS.includes(key)) {
      return { ok: false, code: "unknown_param", message: "마커 코드에 알 수 없는 항목이 있습니다." };
    }
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      return { ok: false, code: "duplicate_param", message: "마커 코드에 같은 항목이 두 번 있습니다." };
    }
    let value;
    try {
      value = decodeURIComponent(rawValue);
    } catch (_) {
      return { ok: false, code: "bad_encoding", message: "마커 코드의 인코딩이 깨져 있습니다." };
    }
    params[key] = value;
  }
  if (params.v !== String(MARKER_CONFIG.payloadVersion)) {
    return { ok: false, code: "unsupported_version", message: "지원하지 않는 마커 코드 버전입니다 — 앱을 최신 버전으로 올려 주세요." };
  }
  const scene = params.scene || "";
  const id = params.id || "";
  const zone = params.zone || "";
  if (!SCENE_ID_RE.test(scene)) {
    return { ok: false, code: "invalid_scene", message: "마커 코드의 장면 식별자가 올바르지 않습니다." };
  }
  if (!ANCHOR_ID_RE.test(id)) {
    return { ok: false, code: "invalid_id", message: "마커 코드의 마커 식별자가 올바르지 않습니다." };
  }
  if (zone !== "" && !ZONE_ID_RE.test(zone)) {
    return { ok: false, code: "invalid_zone", message: "마커 코드의 구역 식별자가 올바르지 않습니다." };
  }
  const labelRaw = params.label || "";
  if (labelRaw.length > MARKER_CONFIG.labelMaxLength * 4) {
    return { ok: false, code: "invalid_label", message: "마커 코드의 이름이 너무 깁니다." };
  }
  const label = sanitizeLabel(labelRaw);
  return {
    ok: true,
    payload: { v: MARKER_CONFIG.payloadVersion, scene, zone, id, label },
  };
}

// ===================== 레지스트리 (순수) =====================

/** 다음 마커 id 생성 — 기존 id 와 겹치지 않게 */
export function nextMarkerAnchorId(existing = [], { now = () => Date.now(), random = Math.random } = {}) {
  const used = new Set((Array.isArray(existing) ? existing : []).map((a) => a && a.id));
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const t = Math.floor(now() % 0xfffffff).toString(36);
    const r = Math.floor(clamp(Number(random()) || 0, 0, 0.999999) * 0x1248).toString(36).padStart(3, "0");
    const id = `m_${t}${r}`.slice(0, 32);
    if (!used.has(id)) return id;
  }
  let n = used.size + 1;
  while (used.has(`m_${n}`)) n += 1;
  return `m_${n}`;
}

function payloadFor(anchor, sceneId) {
  const scene = sanitizeSceneId(sceneId) || "local";
  const encoded = encodeMarkerPayload({ scene, zone: anchor.zoneId || "", id: anchor.id, label: anchor.label });
  if (encoded.ok) return encoded.payload;
  return encodeMarkerPayload({ scene: "local", zone: "", id: anchor.id }).payload || "";
}

/**
 * 마커 레코드 정규화 — 잘못된 항목은 null(버리지 않고 호출자가 경고로 셀 수 있게 null 반환).
 * codePayload 가 이 마커와 맞으면 그대로 두고(인쇄된 QR 유지), 아니면 장면·id 기준으로 다시 만든다.
 */
export function normalizeMarkerAnchor(raw, { sceneId = "" } = {}) {
  if (!raw || typeof raw !== "object") return null;
  const id = sanitizeAnchorId(raw.id);
  if (!id) return null;
  const label = sanitizeLabel(raw.label, `마커 ${id.slice(-4)}`);
  const zoneId = sanitizeZoneId(raw.zoneId ?? raw.zone ?? null);
  const worldOffset = normalizeWorldOffset(raw.worldOffset ?? raw.offset);
  const yawDeg = normalizeAngleDeg(toFinite(raw.yawDeg) ?? (toFinite(raw.yawRad) !== null ? raw.yawRad / DEG : 0));
  const physicalSizeM = normalizeSize(raw.physicalSizeM);
  const createdAt = toFinite(raw.createdAt) ?? 0;
  const anchor = { id, label, zoneId, worldOffset, yawDeg, physicalSizeM, codePayload: "", createdAt };
  const decoded = typeof raw.codePayload === "string" ? decodeMarkerPayload(raw.codePayload) : { ok: false };
  if (
    decoded.ok &&
    decoded.payload.id === id &&
    decoded.payload.zone === (zoneId || "") &&
    decoded.payload.label === label &&
    sanitizeSceneId(sceneId) &&
    decoded.payload.scene === sceneId
  ) {
    anchor.codePayload = raw.codePayload;
  } else if (decoded.ok && !sanitizeSceneId(sceneId) && decoded.payload.id === id && decoded.payload.zone === (zoneId || "") && decoded.payload.label === label) {
    anchor.codePayload = raw.codePayload;
  } else {
    anchor.codePayload = payloadFor(anchor, sceneId);
  }
  return anchor;
}

/** 마커 목록 정규화 — 유효 항목만, id 중복 제거, 상한(maxAnchors) */
export function normalizeMarkerAnchors(list, { sceneId = "", max = MARKER_CONFIG.maxAnchors } = {}) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const anchor = normalizeMarkerAnchor(raw, { sceneId });
    if (!anchor || seen.has(anchor.id)) continue;
    seen.add(anchor.id);
    out.push(anchor);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * 새 마커 앵커 만들기.
 * 반환: { ok:true, anchor } | { ok:false, code, message }
 */
export function createMarkerAnchor(input = {}, { sceneId = "local", existing = [], now = () => Date.now(), random = Math.random } = {}) {
  const anchors = Array.isArray(existing) ? existing : [];
  if (anchors.length >= MARKER_CONFIG.maxAnchors) {
    return { ok: false, code: "limit", message: `마커 앵커는 최대 ${MARKER_CONFIG.maxAnchors}개까지 등록할 수 있습니다.` };
  }
  const requestedId = sanitizeAnchorId(input.id);
  const id = requestedId && !anchors.some((a) => a && a.id === requestedId) ? requestedId : nextMarkerAnchorId(anchors, { now, random });
  const label = sanitizeLabel(input.label, `마커 ${anchors.length + 1}`);
  const zoneId = sanitizeZoneId(input.zoneId);
  const worldOffset = normalizeWorldOffset(input.worldOffset);
  const yawDeg = normalizeAngleDeg(toFinite(input.yawDeg) ?? 0);
  const physicalSizeM = normalizeSize(toFinite(input.physicalSizeM) ?? MARKER_CONFIG.defaultPhysicalSizeM);
  const createdAt = toFinite(input.createdAt) ?? now();
  const anchor = { id, label, zoneId, worldOffset, yawDeg, physicalSizeM, codePayload: "", createdAt };
  anchor.codePayload = payloadFor(anchor, sceneId);
  if (!anchor.codePayload) {
    return { ok: false, code: "encode_failed", message: "마커 코드를 만들지 못했습니다." };
  }
  return { ok: true, anchor };
}

/**
 * 마커 앵커 수정 — 절대값(label·zoneId·yawDeg·physicalSizeM·worldOffset) 또는 증분(yawDeltaDeg·sizeDeltaM·offsetDelta·nudge)을 받는다.
 * 반환: { ok:true, anchor, before, changed } | { ok:false, code, message }
 */
export function updateMarkerAnchor(list = [], id, patch = {}, { sceneId = "local" } = {}) {
  const anchors = Array.isArray(list) ? list : [];
  const index = anchors.findIndex((a) => a && a.id === id);
  if (index < 0) return { ok: false, code: "not_found", message: "마커 앵커를 찾을 수 없습니다." };
  const prev = cloneAnchor(anchors[index]);
  const next = cloneAnchor(prev);
  const p = patch && typeof patch === "object" ? patch : {};
  const touched = {};

  if (p.label !== undefined) {
    const label = sanitizeLabel(p.label, "");
    if (!label) return { ok: false, code: "invalid_label", message: "마커 이름을 1~24자로 입력해 주세요." };
    if (label !== prev.label) {
      next.label = label;
      touched.label = true;
    }
  }
  if (p.zoneId !== undefined) {
    const zoneId = sanitizeZoneId(p.zoneId);
    if ((p.zoneId !== null && p.zoneId !== "" && zoneId === null) || typeof p.zoneId === "number" || typeof p.zoneId === "boolean") {
      return { ok: false, code: "invalid_zone", message: "구역 식별자가 올바르지 않습니다." };
    }
    if (zoneId !== prev.zoneId) {
      next.zoneId = zoneId;
      touched.zoneId = true;
    }
  }
  if (p.yawDeg !== undefined) {
    const raw = toFinite(p.yawDeg);
    if (raw === null) return { ok: false, code: "invalid_yaw", message: "방향(도) 값이 올바르지 않습니다." };
    const yawDeg = normalizeAngleDeg(raw);
    if (yawDeg !== prev.yawDeg) {
      next.yawDeg = yawDeg;
      touched.yawDeg = true;
    }
  } else if (p.yawDeltaDeg !== undefined) {
    const raw = toFinite(p.yawDeltaDeg);
    if (raw === null) return { ok: false, code: "invalid_yaw", message: "방향(도) 값이 올바르지 않습니다." };
    next.yawDeg = normalizeAngleDeg(prev.yawDeg + raw);
    if (next.yawDeg !== prev.yawDeg) touched.yawDeg = true;
  }
  if (p.physicalSizeM !== undefined) {
    const raw = toFinite(p.physicalSizeM);
    if (raw === null) return { ok: false, code: "invalid_size", message: "크기(m) 값이 올바르지 않습니다." };
    next.physicalSizeM = normalizeSize(raw);
    if (next.physicalSizeM !== prev.physicalSizeM) touched.physicalSizeM = true;
  } else if (p.sizeDeltaM !== undefined) {
    const raw = toFinite(p.sizeDeltaM);
    if (raw === null) return { ok: false, code: "invalid_size", message: "크기(m) 값이 올바르지 않습니다." };
    next.physicalSizeM = normalizeSize(prev.physicalSizeM + raw);
    if (next.physicalSizeM !== prev.physicalSizeM) touched.physicalSizeM = true;
  }
  if (p.worldOffset !== undefined) {
    next.worldOffset = normalizeWorldOffset(p.worldOffset, prev.worldOffset);
    if (
      next.worldOffset.x !== prev.worldOffset.x ||
      next.worldOffset.y !== prev.worldOffset.y ||
      next.worldOffset.z !== prev.worldOffset.z
    ) {
      touched.worldOffset = true;
    }
  } else if (p.offsetDelta !== undefined) {
    const d = normalizeWorldOffset(p.offsetDelta, { x: 0, y: 0, z: 0 });
    next.worldOffset = normalizeWorldOffset({
      x: prev.worldOffset.x + d.x,
      y: prev.worldOffset.y + d.y,
      z: prev.worldOffset.z + d.z,
    });
    if (
      next.worldOffset.x !== prev.worldOffset.x ||
      next.worldOffset.y !== prev.worldOffset.y ||
      next.worldOffset.z !== prev.worldOffset.z
    ) {
      touched.worldOffset = true;
    }
  } else if (p.nudge !== undefined && p.nudge && typeof p.nudge === "object") {
    const axis = p.nudge.axis === "x" ? "x" : p.nudge.axis === "y" ? "y" : p.nudge.axis === "z" ? "z" : null;
    const delta = toFinite(p.nudge.deltaM);
    if (!axis || delta === null) return { ok: false, code: "invalid_offset", message: "위치 보정 값이 올바르지 않습니다." };
    next.worldOffset = normalizeWorldOffset({ ...prev.worldOffset, [axis]: prev.worldOffset[axis] + delta });
    if (next.worldOffset[axis] !== prev.worldOffset[axis]) touched.worldOffset = true;
  }

  const changed = Object.keys(touched).length > 0;
  if (changed) {
    // 순수 함수 — 입력 목록을 바꾸지 않고 새 레코드를 돌려준다(호출자가 목록에 반영)
    next.codePayload = payloadFor(next, sceneId);
  }
  return { ok: true, anchor: next, before: prev, changed, touched };
}

/** 마커 앵커 삭제 — 반환: { ok:true, removed, list } | { ok:false, code, message } */
export function removeMarkerAnchor(list = [], id) {
  const anchors = Array.isArray(list) ? list : [];
  const index = anchors.findIndex((a) => a && a.id === id);
  if (index < 0) return { ok: false, code: "not_found", message: "삭제할 마커 앵커를 찾을 수 없습니다." };
  const removed = cloneAnchor(anchors[index]);
  const next = anchors.filter((_, i) => i !== index);
  return { ok: true, removed, list: next };
}

export function findMarkerAnchor(list = [], id) {
  if (!id) return null;
  return (Array.isArray(list) ? list : []).find((a) => a && a.id === id) || null;
}

/**
 * 코드 문자열(페이로드 또는 마커 id)로 마커 찾기.
 * 반환: { ok:true, payload|null, anchor } | { ok:false, code, message, payload? }
 */
export function findMarkerAnchorByCode(list = [], text) {
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (!trimmed) return { ok: false, code: "empty", message: "마커 코드를 입력해 주세요." };
  if (!trimmed.includes("=") && /^m_[A-Za-z0-9_-]{1,47}$/.test(trimmed)) {
    const anchor = findMarkerAnchor(list, trimmed);
    if (!anchor) return { ok: false, code: "not_found", message: "이 장면에 등록되지 않은 마커입니다 — 코드를 확인해 주세요." };
    return { ok: true, payload: null, anchor, byId: true };
  }
  const decoded = decodeMarkerPayload(trimmed);
  if (!decoded.ok) return decoded;
  const anchor = findMarkerAnchor(list, decoded.payload.id);
  if (!anchor) {
    return { ok: false, code: "not_found", message: "이 장면에 등록되지 않은 마커입니다 — 다른 장면의 마커이거나 삭제된 마커입니다.", payload: decoded.payload };
  }
  return { ok: true, payload: decoded.payload, anchor, byId: false };
}

// ===================== 좌표 변환 =====================

function rotateLocalToWorld(local, rotationY) {
  const cos = Math.cos(rotationY);
  const sin = Math.sin(rotationY);
  return [local.x * cos - local.z * sin, local.y, local.x * sin + local.z * cos];
}

function readVec3(value) {
  if (!value) return null;
  const raw = Array.isArray(value) ? value : typeof value === "object" ? [value.x, value.y, value.z] : null;
  if (!raw) return null;
  const nums = raw.map((v) => toFinite(v));
  if (nums.some((v) => v === null)) return null;
  return nums;
}

/**
 * 마커 인식 결과 → 장면 원점 보정 변환(순수 함수).
 *   scene origin.rotationY = markerYawWorld − yawDeg
 *   scene origin.position  = markerPosWorld  − R(origin.rotationY) · worldOffset
 * input: { anchor, detection:{ position:[x,y,z]|{x,y,z}, yawRad | yawDeg, simulated? }, previousOrigin? }
 * 반환: { ok:true, origin:{position:[x,y,z], rotationY}, rotationY, rotationYDeg, shiftM, rotationDeltaDeg, markerWorld, ... }
 */
export function resolveAnchorTransform({ anchor, detection, previousOrigin = null } = {}) {
  if (!anchor || typeof anchor !== "object") {
    return { ok: false, code: "invalid_anchor", message: "마커 앵커가 없습니다." };
  }
  const offset = normalizeWorldOffset(anchor.worldOffset);
  const yawDeg = normalizeAngleDeg(toFinite(anchor.yawDeg) ?? 0);
  if (!detection || typeof detection !== "object") {
    return { ok: false, code: "invalid_detection", message: "마커 인식 결과가 없습니다." };
  }
  const pos = readVec3(detection.position);
  const limit = MARKER_CONFIG.maxDetectionAbsM;
  if (!pos || pos.some((v) => Math.abs(v) > limit)) {
    return { ok: false, code: "invalid_detection", message: "마커 인식 위치가 올바르지 않습니다." };
  }
  let yawRad = null;
  if (toFinite(detection.yawRad) !== null) yawRad = toFinite(detection.yawRad);
  else if (toFinite(detection.yawDeg) !== null) yawRad = toFinite(detection.yawDeg) * DEG;
  if (yawRad === null) {
    return { ok: false, code: "invalid_detection", message: "마커 인식 방향이 올바르지 않습니다." };
  }
  yawRad = normalizeAngleRad(yawRad);

  const rotationY = normalizeAngleRad(yawRad - yawDeg * DEG);
  const rotated = rotateLocalToWorld(offset, rotationY);
  const origin = {
    position: [round(pos[0] - rotated[0]), round(pos[1] - rotated[1]), round(pos[2] - rotated[2])],
    rotationY: round(rotationY, 6),
  };

  let shiftM = 0;
  let rotationDeltaDeg = 0;
  const prev = previousOrigin ? readVec3(previousOrigin.position) : null;
  if (prev) {
    shiftM = round(Math.hypot(origin.position[0] - prev[0], origin.position[1] - prev[1], origin.position[2] - prev[2]), 3);
    const prevRot = normalizeAngleRad(toFinite(previousOrigin.rotationY) ?? 0);
    rotationDeltaDeg = round(normalizeAngleDeg((rotationY - prevRot) / DEG), 2);
  }

  return {
    ok: true,
    origin,
    rotationY: origin.rotationY,
    rotationYDeg: round(origin.rotationY / DEG, 2),
    yawDeg,
    worldOffset: offset,
    markerWorld: [round(pos[0]), round(pos[1]), round(pos[2])],
    markerYawDeg: round(yawRad / DEG, 2),
    shiftM,
    rotationDeltaDeg,
    simulated: Boolean(detection.simulated),
    source: typeof detection.source === "string" ? detection.source : "unknown",
  };
}

/**
 * [테스트 마커 인식] 용 시뮬레이션 감지 — 등록된 마커가 현재 원점 기준 자리에서
 * 기본 오차(drift·yawDrift)만큼 어긋나 보인다고 가정한다. 실제 카메라 측정이 아니다(simulated:true).
 */
export function simulateMarkerDetection({ anchor, origin, driftMeters = null, yawDriftDeg = null } = {}) {
  if (!anchor || typeof anchor !== "object") return null;
  const o = origin && typeof origin === "object" ? origin : { position: [0, 0, 0], rotationY: 0 };
  const originPos = readVec3(o.position) || [0, 0, 0];
  const originRot = normalizeAngleRad(toFinite(o.rotationY) ?? 0);
  const offset = normalizeWorldOffset(anchor.worldOffset);
  const yawDeg = normalizeAngleDeg(toFinite(anchor.yawDeg) ?? 0);
  const rotated = rotateLocalToWorld(offset, originRot);
  const driftSource = driftMeters === null || driftMeters === undefined ? MARKER_CONFIG.simulateDriftM : driftMeters;
  const drift = normalizeWorldOffset(driftSource, { x: 0, y: 0, z: 0 });
  const yawDrift = yawDriftDeg === null || yawDriftDeg === undefined ? MARKER_CONFIG.simulateYawDriftDeg : toFinite(yawDriftDeg) ?? 0;
  return {
    position: [
      round(originPos[0] + rotated[0] + drift.x),
      round(originPos[1] + rotated[1] + drift.y),
      round(originPos[2] + rotated[2] + drift.z),
    ],
    yawRad: normalizeAngleRad(originRot + yawDeg * DEG + yawDrift * DEG),
    simulated: true,
    source: "simulate",
    drift: { ...drift },
    yawDriftDeg: yawDrift,
  };
}

function unit(vec) {
  const len = Math.hypot(vec[0], vec[1], vec[2]);
  if (len < 1e-9) return null;
  return [vec[0] / len, vec[1] / len, vec[2] / len];
}

/**
 * 카메라 QR 감지 상자(BarcodeDetector 의 boundingBox·cornerPoints)로 마커의 월드 자세를 '근사' 추정한다.
 * BarcodeDetector 는 3D 자세를 주지 않으므로: 화면 중심에서의 방향 → 좌우·상하 각도,
 * 겉보기 폭(px) → physicalSizeM 과 가정 화각(fovDeg)으로 거리. 마커 방향은 카메라를 바라보는 쪽으로 둔다.
 * input: { boundingBox:{x,y,width,height} | corners:[{x,y}×4], frameWidth, frameHeight, physicalSizeM,
 *          cameraPose:{ position:[x,y,z], forward:[x,y,z], right:[x,y,z], up:[x,y,z] }, fovDeg }
 * 반환: { ok:true, position:[x,y,z], yawRad, distanceM, approximate:true, confidence } | { ok:false, code, message }
 */
export function estimateMarkerDetection(input = {}) {
  const frameWidth = toFinite(input.frameWidth);
  const frameHeight = toFinite(input.frameHeight);
  if (!frameWidth || !frameHeight || frameWidth <= 0 || frameHeight <= 0) {
    return { ok: false, code: "invalid_frame", message: "카메라 화면 크기를 알 수 없습니다." };
  }
  const pose = input.cameraPose && typeof input.cameraPose === "object" ? input.cameraPose : null;
  const camPos = pose ? readVec3(pose.position) : null;
  const forward = pose ? unit(readVec3(pose.forward) || [0, 0, 0]) : null;
  const right = pose ? unit(readVec3(pose.right) || [0, 0, 0]) : null;
  const up = pose ? unit(readVec3(pose.up) || [0, 0, 0]) : null;
  if (!camPos || !forward || !right || !up) {
    return { ok: false, code: "invalid_camera", message: "카메라 자세를 알 수 없습니다 — 미리보기나 AR을 시작한 뒤 다시 시도해 주세요." };
  }
  let box = null;
  if (input.boundingBox && typeof input.boundingBox === "object") {
    const x = toFinite(input.boundingBox.x);
    const y = toFinite(input.boundingBox.y);
    const w = toFinite(input.boundingBox.width);
    const h = toFinite(input.boundingBox.height);
    if (x !== null && y !== null && w !== null && h !== null && w > 0 && h > 0) box = { x, y, width: w, height: h };
  }
  if (!box && Array.isArray(input.corners)) {
    const pts = input.corners.map((pt) => (pt ? [toFinite(pt.x), toFinite(pt.y)] : null)).filter((pt) => pt && pt[0] !== null && pt[1] !== null);
    if (pts.length >= 3) {
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      box = { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
    }
  }
  if (!box || box.width <= 0 || box.height <= 0) {
    return { ok: false, code: "invalid_detection", message: "QR 위치를 읽지 못했습니다." };
  }
  const physicalSizeM = normalizeSize(input.physicalSizeM);
  const fovDeg = clamp(toFinite(input.fovDeg) ?? MARKER_CONFIG.defaultFovDeg, 20, 120);
  const halfTan = Math.tan((fovDeg * DEG) / 2);
  const viewWidthAt1m = 2 * halfTan;
  const apparentFraction = box.width / frameWidth;
  const rawDistance = physicalSizeM / Math.max(apparentFraction * viewWidthAt1m, 1e-6);
  const distanceM = round(clamp(rawDistance, 0.15, MARKER_CONFIG.maxDetectionDistanceM), 3);

  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const vHalfTan = halfTan * (frameHeight / frameWidth);
  const lateral = ((cx - frameWidth / 2) / frameWidth) * 2 * distanceM * halfTan;
  const vertical = -((cy - frameHeight / 2) / frameHeight) * 2 * distanceM * vHalfTan;

  const position = [
    round(camPos[0] + forward[0] * distanceM + right[0] * lateral + up[0] * vertical),
    round(camPos[1] + forward[1] * distanceM + right[1] * lateral + up[1] * vertical),
    round(camPos[2] + forward[2] * distanceM + right[2] * lateral + up[2] * vertical),
  ];
  const horiz = Math.hypot(forward[0], forward[2]);
  const yawRad = horiz > 1e-6 ? normalizeAngleRad(Math.atan2(-forward[0], -forward[2])) : 0;
  return {
    ok: true,
    position,
    yawRad,
    yawDeg: round(yawRad / DEG, 2),
    distanceM,
    approximate: true,
    confidence: 0.5,
    simulated: false,
    source: "camera",
  };
}

// ===================== 신뢰도(anchorHealth) =====================

/**
 * 마커 앵커 신뢰도 평가 — 코드 유효성·장면 일치·구역 연결·QR 크기·보정량·시뮬레이션 여부·경과로 0~100 점 추정.
 * input: { anchor, sceneId, zoneIds:[], applied:boolean, transform:{shiftM, rotationDeltaDeg}|null,
 *          simulated:boolean, source:"camera"|"code"|"simulate", appliedAt, nowMs }
 */
export function evaluateMarkerAnchorHealth(input = {}) {
  const anchor = input.anchor && typeof input.anchor === "object" ? input.anchor : null;
  const nowMs = toFinite(input.nowMs) ?? Date.now();
  if (!anchor) {
    return {
      available: false,
      score: null,
      level: "unknown",
      label: "등록된 마커 없음",
      viewerBrief: "",
      advice: [],
      codeOk: false,
      zoneOk: true,
      sizeOk: true,
      detail: "마커 앵커 신뢰도 — 등록된 마커가 없습니다. [＋ 마커 앵커 추가]로 현장 마커를 등록하세요.",
    };
  }
  const config = MARKER_CONFIG.health;
  const advice = [];
  let score = 100;

  const decoded = typeof anchor.codePayload === "string" ? decodeMarkerPayload(anchor.codePayload) : { ok: false };
  const codeOk = Boolean(decoded.ok && decoded.payload.id === anchor.id);
  if (!codeOk) {
    score -= 40;
    advice.push("마커 코드가 손상되었습니다 — QR을 다시 만들어 인쇄하세요.");
  } else {
    const sceneId = sanitizeSceneId(input.sceneId);
    if (sceneId && decoded.payload.scene !== sceneId) {
      score -= 15;
      advice.push("이 마커 코드는 다른 장면용입니다 — 이 장면에서 QR을 다시 만들어 인쇄하세요.");
    }
    if ((decoded.payload.zone || "") !== (anchor.zoneId || "")) {
      score -= 5;
      advice.push("마커 코드의 구역과 등록 구역이 다릅니다 — QR을 다시 만들어 인쇄하세요.");
    }
  }
  let zoneOk = true;
  if (anchor.zoneId) {
    const zoneIds = Array.isArray(input.zoneIds) ? input.zoneIds : null;
    if (zoneIds && !zoneIds.includes(anchor.zoneId)) {
      zoneOk = false;
      score -= 25;
      advice.push("연결된 구역이 없습니다 — 구역을 다시 연결하거나 '구역 연결 없음'으로 두세요.");
    }
  }
  const sizeCm = Math.round((toFinite(anchor.physicalSizeM) ?? MARKER_CONFIG.defaultPhysicalSizeM) * 100);
  const sizeOk = anchor.physicalSizeM >= 0.08 && anchor.physicalSizeM <= 0.5;
  if (!sizeOk) {
    score -= 15;
    advice.push(`QR 크기가 ${sizeCm}cm 입니다 — 10~30cm 인쇄를 권장합니다.`);
  }

  const applied = Boolean(input.applied);
  if (!applied) {
    return {
      available: false,
      score: null,
      level: "unknown",
      label: "아직 인식 전",
      viewerBrief: "",
      advice,
      codeOk,
      zoneOk,
      sizeOk,
      detail: `마커 앵커 신뢰도 — '${anchor.label}' 아직 인식·적용하지 않았습니다${advice.length ? ` · 안내: ${advice.join(" ")}` : ""}`,
    };
  }

  const transform = input.transform && typeof input.transform === "object" ? input.transform : {};
  const shiftM = Math.abs(toFinite(transform.shiftM) ?? 0);
  const rotationDeltaDeg = Math.abs(toFinite(transform.rotationDeltaDeg) ?? 0);
  const simulated = Boolean(input.simulated);
  const appliedAt = toFinite(input.appliedAt);
  const ageMs = appliedAt !== null ? Math.max(0, nowMs - appliedAt) : null;

  if (shiftM > 2.0) {
    score -= 30;
    advice.push(`보정량이 ${shiftM.toFixed(2)}m 로 큽니다 — 마커 위치와 실제 인쇄 크기를 확인하세요.`);
  } else if (shiftM > 0.8) {
    score -= 15;
    advice.push(`보정량이 ${shiftM.toFixed(2)}m 입니다 — 마커 위치·실제 인쇄 크기를 확인하세요.`);
  } else if (shiftM > 0.3) {
    score -= 5;
  }
  if (rotationDeltaDeg > 45) {
    score -= 20;
    advice.push(`방향 보정이 ${rotationDeltaDeg.toFixed(0)}° 로 큽니다 — 마커 방향 설정을 확인하세요.`);
  } else if (rotationDeltaDeg > 15) {
    score -= 10;
  }
  if (simulated) {
    score -= 25;
    advice.push("테스트(시뮬레이션) 인식입니다 — 실기기 카메라(QR 스캔)로 확인하세요.");
  }
  if (ageMs !== null && ageMs > MARKER_CONFIG.staleMs) {
    score -= 15;
    advice.push(`마지막 인식 후 ${Math.round(ageMs / 60000)}분이 지났습니다 — 마커를 다시 비춰 주세요.`);
  }
  score = Math.round(clamp(score, 0, 100));
  let level = score >= config.goodScore ? "good" : score >= config.fairScore ? "fair" : "poor";
  if (simulated && level === "good") level = "fair"; // 시뮬레이션은 실측 양호로 올려 말하지 않는다
  const label = level === "good" ? "양호" : level === "fair" ? "보통" : "주의";
  const viewerBrief = simulated
    ? "📍 마커 기준(테스트)"
    : level === "good"
      ? "📍 마커 기준 맞춤"
      : level === "fair"
        ? "📍 마커 기준 보통"
        : "📍 마커 기준 주의";
  const sourceLabel = simulated ? "테스트(시뮬레이션) 인식" : input.source === "camera" ? "카메라 QR 인식" : "코드 입력";
  const detail =
    `마커 앵커 신뢰도 ${score}/100 · ${label} · '${anchor.label}' · ${sourceLabel} · 보정 ${shiftM.toFixed(2)}m / ${rotationDeltaDeg.toFixed(1)}°` +
    (advice.length ? ` · 안내: ${advice.join(" ")}` : "");
  return {
    available: true,
    score,
    level,
    label,
    viewerBrief,
    advice,
    codeOk,
    zoneOk,
    sizeOk,
    shiftM: round(shiftM, 3),
    rotationDeltaDeg: round(rotationDeltaDeg, 2),
    simulated,
    source: simulated ? "simulate" : input.source || "unknown",
    ageMs,
    detail,
  };
}

// ===================== 표시·QR·이력 도우미 =====================

export function formatMarkerSizeCm(physicalSizeM) {
  const cm = Math.round((toFinite(physicalSizeM) ?? MARKER_CONFIG.defaultPhysicalSizeM) * 100);
  return `${cm}cm`;
}

export function describeMarkerOrigin(origin) {
  if (!origin || !Array.isArray(origin.position)) return "";
  const [x, y, z] = origin.position;
  return `위치 (${Number(x).toFixed(2)}, ${Number(y).toFixed(2)}, ${Number(z).toFixed(2)})m · 방향 ${normalizeAngleDeg(((toFinite(origin.rotationY) ?? 0) / DEG)).toFixed(0)}°`;
}

export function describeMarkerTransform(transform) {
  if (!transform || !transform.origin) return "마커 보정 상태 — 아직 적용 전";
  const shift = toFinite(transform.shiftM) ?? 0;
  const rot = toFinite(transform.rotationDeltaDeg) ?? 0;
  return `마커 보정 상태 — 원점 ${describeMarkerOrigin(transform.origin)} · 보정 ${shift.toFixed(2)}m / ${rot >= 0 ? "+" : ""}${rot.toFixed(1)}°${transform.simulated ? " · 테스트(시뮬레이션)" : ""}`;
}

export function describeMarkerAnchors(anchors = [], activeId = null, selectedId = null, zones = null) {
  const list = Array.isArray(anchors) ? anchors : [];
  if (list.length === 0) return "마커 앵커 0개 — [＋ 마커 앵커 추가]로 구역·현장 기준점을 고정할 마커를 등록하세요";
  const zoneLabel = (zoneId) => {
    if (!zoneId) return "구역 없음";
    if (Array.isArray(zones)) {
      const z = zones.find((item) => item && item.id === zoneId);
      if (z) return z.label || z.id;
    }
    return zoneId;
  };
  const rows = list.slice(0, 4).map((a) => {
    const mark = a.id === activeId ? "●" : a.id === selectedId ? "▸" : "○";
    return `${mark} ${a.label}(${zoneLabel(a.zoneId)} · ${formatMarkerSizeCm(a.physicalSizeM)} · ${normalizeAngleDeg(a.yawDeg)}°)`;
  });
  const more = list.length > 4 ? ` 외 ${list.length - 4}개` : "";
  return `마커 앵커 ${list.length}개 — ${rows.join(" · ")}${more}${activeId ? " · ● 적용 중" : ""}`;
}

/**
 * 마커 QR 생성 (표준 QR — qr.js 바이트 모드 ECC L, 외부 의존 없음).
 * 반환: { ok:true, payload, version, byteLength, size, modules, mask, svg } | { ok:false, code, message }
 */
export function buildMarkerAnchorQr(anchor, { pixelSize = MARKER_CONFIG.qrPixelSize, maxVersion = MARKER_CONFIG.qrMaxVersion, quietZone = MARKER_CONFIG.qrQuietZoneModules } = {}) {
  const payload = anchor && typeof anchor.codePayload === "string" ? anchor.codePayload : "";
  if (!payload) return { ok: false, code: "invalid_anchor", message: "마커 코드가 없습니다." };
  const qr = encodeQr(payload, { maxVersion });
  if (!qr.ok) {
    return { ok: false, code: qr.reason || "qr_failed", message: "마커 코드가 길어 QR로 만들지 못했습니다." };
  }
  const svg = qrToSvg(qr, { pixelSize, quietZone });
  return {
    ok: true,
    payload,
    version: qr.version,
    byteLength: qr.byteLength,
    size: qr.size,
    modules: qr.modules,
    mask: qr.mask,
    quietZone,
    pixelSize,
    svg,
  };
}

/**
 * 이력 델타(마커 목록) 적용 — 되돌리기/다시 실행. 목록을 새 배열로 돌려준다(원본 불변).
 */
export function applyMarkerListPatch(list = [], patch = null, undo = true) {
  let out = (Array.isArray(list) ? list : []).map((a) => cloneAnchor(a)).filter(Boolean);
  if (!patch) return out;
  const adds = undo ? patch.removed || [] : patch.added || [];
  const removes = undo ? patch.added || [] : patch.removed || [];
  const removeIds = new Set(removes.map((entry) => entry && entry.item && entry.item.id));
  out = out.filter((a) => !removeIds.has(a.id));
  for (const entry of [...adds].sort((a, b) => a.index - b.index)) {
    if (!entry || !entry.item || out.some((a) => a.id === entry.item.id)) continue;
    const at = Math.min(Math.max(0, entry.index), out.length);
    const item = cloneAnchor(entry.item);
    if (item) out.splice(at, 0, item);
  }
  for (const update of patch.updated || []) {
    const rec = out.find((a) => a.id === update.id);
    if (!rec) continue;
    const fields = undo ? update.before : update.after;
    for (const key of Object.keys(fields || {})) {
      const value = fields[key];
      rec[key] = value && typeof value === "object" ? JSON.parse(JSON.stringify(value)) : value;
    }
  }
  return out;
}
