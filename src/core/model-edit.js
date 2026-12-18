// [MODULE] src/core/model-edit.js — 배치된 3D 모델의 재질·색 틴트, 파츠 분리/숨김, 클리핑 컷 (three 비의존 순수 모듈)
//  0.24.0 — 승주 님 "모델 편집 심화" 요청. 편집값은 개체(entity)에 붙어 장면과 함께 저장된다(스키마 v7).
//  - modelStyle: { preset, tint, roughness, metalness, emissive }
//  - modelParts: { selected, hidden: [index...], offsets: { index: [dx,dy,dz] } } (단위 상자 기준)
//  - clip: { enabled, axis: "x"|"y"|"z", offset: -0.5..0.5, flip: boolean }
//  렌더(scene.js)와 입력·저장(xr-session/scene-store)이 같은 정규화 함수를 쓴다.

import { MODEL_EDIT_CONFIG } from "../config.js";

const HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function clamp(value, low, high) {
  const n = Number(value);
  if (!Number.isFinite(n)) return low;
  return Math.min(high, Math.max(low, n));
}

function normalizeHex(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!HEX_RE.test(text)) return null;
  if (text.length === 4) {
    return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`.toLowerCase();
  }
  return text.toLowerCase();
}

export function findStylePreset(presetId) {
  return MODEL_EDIT_CONFIG.stylePresets.find((preset) => preset.id === presetId) || null;
}

/** 재질 스타일 정규화 — 알 수 없는 값은 기본값(원본)으로 되돌린다 */
export function normalizeModelStyle(raw) {
  const base = { ...MODEL_EDIT_CONFIG.defaultStyle };
  if (!raw || typeof raw !== "object") return base;
  const preset = findStylePreset(raw.preset) ? raw.preset : base.preset;
  const tint = normalizeHex(raw.tint);
  const roughness = raw.roughness === null || raw.roughness === undefined ? null : clamp(raw.roughness, 0, 1);
  const metalness = raw.metalness === null || raw.metalness === undefined ? null : clamp(raw.metalness, 0, 1);
  const emissive = raw.emissive === undefined || raw.emissive === null ? 0 : clamp(raw.emissive, 0, 1);
  return {
    preset,
    tint: tint === "#ffffff" ? null : tint, // 흰색 틴트 = 원색(틴트 없음)
    roughness,
    metalness,
    emissive,
  };
}

/** 프리셋 → 실제 렌더에 적용할 재질 값 (null 은 파일 원본 재질 유지) */
export function resolveModelStyle(style) {
  const normalized = normalizeModelStyle(style);
  const preset = findStylePreset(normalized.preset) || MODEL_EDIT_CONFIG.stylePresets[0];
  return {
    preset: preset.id,
    label: preset.label,
    tint: normalized.tint,
    roughness: normalized.roughness !== null ? normalized.roughness : preset.roughness,
    metalness: normalized.metalness !== null ? normalized.metalness : preset.metalness,
    emissive: Math.max(preset.emissive || 0, normalized.emissive || 0),
  };
}

export function setModelStylePreset(style, presetId) {
  if (!findStylePreset(presetId)) return normalizeModelStyle(style);
  const current = normalizeModelStyle(style);
  return normalizeModelStyle({
    ...current,
    preset: presetId,
    roughness: null,
    metalness: null,
    emissive: 0,
  });
}

export function cycleModelStylePreset(style, direction = 1) {
  const presets = MODEL_EDIT_CONFIG.stylePresets;
  const current = normalizeModelStyle(style);
  const index = Math.max(0, presets.findIndex((preset) => preset.id === current.preset));
  const step = direction < 0 ? -1 : 1;
  const next = presets[(index + step + presets.length) % presets.length];
  return setModelStylePreset(current, next.id);
}

export function setModelTint(style, tint) {
  const current = normalizeModelStyle(style);
  return normalizeModelStyle({ ...current, tint: normalizeHex(tint) });
}

/** 색 틴트 순환 — 흰색(원색) → 빨강 → 주황 … */
export function cycleModelTint(style, direction = 1) {
  const tints = MODEL_EDIT_CONFIG.tints;
  const current = normalizeModelStyle(style);
  const currentHex = (current.tint || "#ffffff").toLowerCase();
  let index = tints.findIndex((tint) => tint.hex.toLowerCase() === currentHex);
  if (index < 0) index = 0;
  const step = direction < 0 ? -1 : 1;
  const next = tints[(index + step + tints.length) % tints.length];
  return setModelTint(current, next.hex === "#ffffff" ? null : next.hex);
}

/** 스타일 사람이 읽는 한 줄 요약 */
export function describeModelStyle(style) {
  const resolved = resolveModelStyle(style);
  const tint = resolved.tint ? ` · 색 ${resolved.tint}` : " · 원색";
  return `재질 ${resolved.label}${tint}`;
}

// ===================== 파츠 =====================

function normalizeIndex(value, count) {
  if (!Number.isInteger(value) || value < 0) return null;
  if (count !== null && count !== undefined && value >= count) return null;
  return value;
}

/** 파츠 편집 상태 정규화 — 숨김 인덱스와 이동 오프셋 */
export function normalizeModelParts(raw) {
  const base = { selected: 0, hidden: [], offsets: {} };
  if (!raw || typeof raw !== "object") return base;
  const max = MODEL_EDIT_CONFIG.maxParts;
  const hiddenSet = new Set();
  for (const value of Array.isArray(raw.hidden) ? raw.hidden : []) {
    const index = normalizeIndex(value, max);
    if (index !== null) hiddenSet.add(index);
  }
  const hidden = [...hiddenSet].sort((a, b) => a - b);
  const offsets = {};
  const rawOffsets = raw.offsets && typeof raw.offsets === "object" ? raw.offsets : {};
  for (const key of Object.keys(rawOffsets).slice(0, max)) {
    const index = normalizeIndex(Number(key), max);
    if (index === null) continue;
    const value = rawOffsets[key];
    if (!Array.isArray(value) || value.length < 3) continue;
    const vec = [0, 1, 2].map((axis) => clamp(value[axis], -MODEL_EDIT_CONFIG.maxPartOffset, MODEL_EDIT_CONFIG.maxPartOffset));
    if (Math.abs(vec[0]) + Math.abs(vec[1]) + Math.abs(vec[2]) < 1e-4) continue;
    offsets[String(index)] = vec;
  }
  const selected =
    Number.isInteger(raw.selected) && raw.selected >= 0 ? Math.min(max - 1, raw.selected) : 0;
  return { selected, hidden, offsets };
}

/** 파츠 개수 기준으로 선택을 맞춘다(모델이 바뀌면 범위 밖 선택을 되돌림) */
export function clampModelParts(parts, partCount) {
  const normalized = normalizeModelParts(parts);
  const count = Math.max(1, Math.floor(Number(partCount) || 0) || 1);
  const hidden = normalized.hidden.filter((index) => index < count);
  const offsets = {};
  for (const [key, value] of Object.entries(normalized.offsets)) {
    if (Number(key) < count) offsets[key] = value;
  }
  return {
    selected: Math.min(normalized.selected, count - 1),
    hidden,
    offsets,
  };
}

export function selectModelPart(parts, index, partCount = null) {
  const normalized = normalizeModelParts(parts);
  const max = partCount && partCount > 0 ? partCount - 1 : MODEL_EDIT_CONFIG.maxParts - 1;
  const next = normalizeIndex(index, null);
  return { ...normalized, selected: Math.max(0, Math.min(max, next === null ? 0 : next)) };
}

export function stepModelPart(parts, direction = 1, partCount = 1) {
  const normalized = normalizeModelParts(parts);
  const count = Math.max(1, Math.floor(Number(partCount) || 1));
  const step = direction < 0 ? -1 : 1;
  return { ...normalized, selected: (normalized.selected + step + count) % count };
}

export function isPartHidden(parts, index) {
  const normalized = normalizeModelParts(parts);
  return normalized.hidden.includes(index);
}

/** 파츠를 모델 안으로 넣는다(숨김 해제) — offsets 는 유지 */
export function showModelPart(parts, index) {
  const normalized = normalizeModelParts(parts);
  return { ...normalized, hidden: normalized.hidden.filter((item) => item !== index) };
}

export function toggleModelPartHidden(parts, index) {
  const normalized = normalizeModelParts(parts);
  const hidden = normalized.hidden.includes(index)
    ? normalized.hidden.filter((item) => item !== index)
    : [...normalized.hidden, index].sort((a, b) => a - b);
  return { ...normalized, hidden };
}

function directionFromCenter(center, index) {
  let dir = center && Array.isArray(center) ? [Number(center[0]) || 0, Number(center[1]) || 0, Number(center[2]) || 0] : null;
  if (!dir || Math.hypot(dir[0], dir[1], dir[2]) < 1e-4) {
    const angle = (Number(index) || 0) * 1.1;
    dir = [Math.cos(angle), 0.15, Math.sin(angle)];
  }
  const length = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  return [dir[0] / length, dir[1] / length, dir[2] / length];
}

/**
 * 파츠를 모델 중심에서 바깥쪽으로 밀어 분리한다.
 * center: 파츠의 단위 상자 기준 중심(렌더가 알려 준다). 없으면 인덱스 기반 방향.
 * 반환: { parts, offset, direction }
 */
export function detachModelPart(parts, index, center = null, step = MODEL_EDIT_CONFIG.explodeStep) {
  const normalized = normalizeModelParts(parts);
  const dir = directionFromCenter(center, index);
  const key = String(index);
  const current = normalized.offsets[key] || [0, 0, 0];
  const next = [0, 1, 2].map((axis) =>
    clamp(current[axis] + dir[axis] * step, -MODEL_EDIT_CONFIG.maxPartOffset, MODEL_EDIT_CONFIG.maxPartOffset)
  );
  return {
    parts: { ...normalized, offsets: { ...normalized.offsets, [key]: next } },
    offset: next,
    direction: dir,
  };
}

/** 파츠를 제자리로 — 오프셋만 지운다(숨김은 유지) */
export function resetModelPartOffsets(parts) {
  const normalized = normalizeModelParts(parts);
  return { ...normalized, offsets: {} };
}

/** 파츠 편집 전체 초기화 */
export function resetModelParts() {
  return { ...MODEL_EDIT_CONFIG.defaultParts, hidden: [], offsets: {} };
}

export function describeModelParts(parts, partCount = 0) {
  const normalized = normalizeModelParts(parts);
  const count = Math.max(0, Math.floor(Number(partCount) || 0));
  if (count <= 1) return "파츠 1개(분리할 하위 메시 없음)";
  const selected = Math.min(normalized.selected, count - 1) + 1;
  const hidden = normalized.hidden.length;
  const detached = Object.keys(normalized.offsets).length;
  return `파츠 ${selected}/${count}${hidden ? ` · 숨김 ${hidden}` : ""}${detached ? ` · 분리 ${detached}` : ""}`;
}

// ===================== 클리핑 컷 =====================

export function normalizeClip(raw) {
  const base = { ...MODEL_EDIT_CONFIG.defaultClip };
  if (!raw || typeof raw !== "object") return base;
  const axis = MODEL_EDIT_CONFIG.clipAxes.includes(raw.axis) ? raw.axis : base.axis;
  const offset = raw.offset === undefined || raw.offset === null ? 0 : clamp(raw.offset, MODEL_EDIT_CONFIG.clipMin, MODEL_EDIT_CONFIG.clipMax);
  return { enabled: Boolean(raw.enabled), axis, offset, flip: Boolean(raw.flip) };
}

export function toggleClip(clip) {
  const normalized = normalizeClip(clip);
  return { ...normalized, enabled: !normalized.enabled };
}

export function cycleClipAxis(clip, direction = 1) {
  const normalized = normalizeClip(clip);
  const axes = MODEL_EDIT_CONFIG.clipAxes;
  const index = Math.max(0, axes.indexOf(normalized.axis));
  const step = direction < 0 ? -1 : 1;
  return { ...normalized, axis: axes[(index + step + axes.length) % axes.length] };
}

export function nudgeClipOffset(clip, direction = 1) {
  const normalized = normalizeClip(clip);
  const next = clamp(
    normalized.offset + (direction < 0 ? -1 : 1) * MODEL_EDIT_CONFIG.clipStep,
    MODEL_EDIT_CONFIG.clipMin,
    MODEL_EDIT_CONFIG.clipMax
  );
  return { ...normalized, offset: Math.round(next * 1000) / 1000 };
}

export function flipClip(clip) {
  const normalized = normalizeClip(clip);
  return { ...normalized, flip: !normalized.flip };
}

export function describeClip(clip) {
  const normalized = normalizeClip(clip);
  if (!normalized.enabled) return "컷 꺼짐";
  return `컷 ${normalized.axis.toUpperCase()}축 ${Math.round(normalized.offset * 100)}%${normalized.flip ? " 반대쪽" : ""}`;
}

/** 오일러 각(도 단위 아님, 라디안)으로 벡터를 회전 — three 의 XYZ 순서와 같은 방식(내재적 X→Y→Z) */
export function rotateVectorByEuler(vec, pose = {}) {
  const x = Number(pose.rotationX) || 0;
  const y = Number(pose.rotationY) || 0;
  const z = Number(pose.rotationZ) || 0;
  let [vx, vy, vz] = vec;
  // X
  let c = Math.cos(x);
  let s = Math.sin(x);
  let ty = vy * c - vz * s;
  let tz = vy * s + vz * c;
  vy = ty;
  vz = tz;
  // Y
  c = Math.cos(y);
  s = Math.sin(y);
  let tx = vx * c + vz * s;
  tz = -vx * s + vz * c;
  vx = tx;
  vz = tz;
  // Z
  c = Math.cos(z);
  s = Math.sin(z);
  tx = vx * c - vy * s;
  ty = vx * s + vy * c;
  vx = tx;
  vy = ty;
  return [vx, vy, vz];
}

/**
 * 월드 좌표 클리핑 평면 — three 의 material.clippingPlanes 형식 { normal:[x,y,z], constant }.
 * three 는 dot(normal, point) + constant > 0 인 점을 남긴다. 기본(flip=false)은 offset 보다 +
 * 축 방향 쪽을 남기고 그 반대쪽을 잘라낸다(offset 0 이면 정확히 반쪽).
 * 반환: null(꺼짐) 또는 { normal:[x,y,z], constant }
 */
export function buildClipPlane(center, size, clip, pose = {}) {
  const normalized = normalizeClip(clip);
  if (!normalized.enabled) return null;
  const axisIndex = normalized.axis === "x" ? 0 : normalized.axis === "y" ? 1 : 2;
  const localAxis = [0, 0, 0];
  localAxis[axisIndex] = 1;
  const turned = rotateVectorByEuler(localAxis, pose);
  const sign = normalized.flip ? -1 : 1;
  const normal = [turned[0] * sign, turned[1] * sign, turned[2] * sign];
  // 클리핑 평면 위의 점: 개체 중심 + 회전된(축 × offset × 크기)
  const localPoint = [0, 0, 0];
  localPoint[axisIndex] = normalized.offset * Math.abs(Number(size[axisIndex]) || 0);
  if (pose && pose.scaleMul && Number.isFinite(pose.scaleMul)) {
    for (let i = 0; i < 3; i += 1) localPoint[i] *= pose.scaleMul;
  }
  const turnedPoint = rotateVectorByEuler(localPoint, pose);
  const point = [center[0] + turnedPoint[0], center[1] + turnedPoint[1], center[2] + turnedPoint[2]];
  const constant = -(normal[0] * point[0] + normal[1] * point[1] + normal[2] * point[2]);
  return { normal, constant };
}

/** 개체 하나의 모델 편집 전체 정규화 — entity.modelStyle/modelParts/clip 기본값 채우기 */
export function normalizeModelEdit(entity) {
  if (!entity || typeof entity !== "object") return null;
  return {
    modelStyle: normalizeModelStyle(entity.modelStyle),
    modelParts: normalizeModelParts(entity.modelParts),
    clip: normalizeClip(entity.clip),
  };
}

/** 모델 편집 상태 한 줄 요약 (HUD 컨텍스트 패널) */
export function describeModelEdit(entity) {
  if (!entity) return "";
  const style = resolveModelStyle(entity.modelStyle);
  const clip = normalizeClip(entity.clip);
  const parts = normalizeModelParts(entity.modelParts);
  const bits = [`재질 ${style.label}`];
  if (style.tint) bits.push("색 틴트");
  if (parts.hidden.length > 0) bits.push(`파츠 숨김 ${parts.hidden.length}`);
  if (Object.keys(parts.offsets).length > 0) bits.push(`파츠 분리 ${Object.keys(parts.offsets).length}`);
  bits.push(clip.enabled ? `컷 ${clip.axis.toUpperCase()}` : "컷 없음");
  return bits.join(" · ");
}
