// [MODULE] src/core/room.js — AR 공간 실측: 방 크기 정규화·프리셋·경계·WebXR 평면 폴리곤 추정 (three 비의존 순수 모듈)
//  0.28.0 — 파일럿 주행 경계(기존 반경 6m)와 미리보기 무대를 실제 방 크기에 맞춘다.
//  - 수동: 사용자가 가로×세로를 입력하거나 프리셋(작은방 3×3 … 강당 12×9)을 고른다.
//  - 자동: WebXR plane-detection 이 준 평면 폴리곤(월드 좌표)에서 방 크기를 추정한다.
//  방 크기는 장면 settings.room 에 저장되고, 저장본에는 스키마 v7 부터 들어간다.

import { ROOM_CONFIG, PILOT_CONFIG, HIT_TEST_CONFIG } from "../config.js";

function clamp(value, low, high) {
  const n = Number(value);
  if (!Number.isFinite(n)) return low;
  return Math.min(high, Math.max(low, n));
}

function round(value, digits = 2) {
  const k = 10 ** digits;
  return Math.round(value * k) / k;
}

export function findRoomPreset(presetId) {
  return ROOM_CONFIG.presets.find((preset) => preset.id === presetId) || null;
}

/** 기본 방 — 기존 파일럿 경계(반경 6m)와 같은 12×12m */
export function defaultRoom() {
  return {
    preset: ROOM_CONFIG.defaultPreset,
    width: ROOM_CONFIG.defaultWidth,
    depth: ROOM_CONFIG.defaultDepth,
    height: ROOM_CONFIG.defaultHeight,
    source: "preset",
    updatedAt: null,
  };
}

/** 방 크기 정규화 — 2~20m 범위로 자르고, 프리셋과 크기가 다르면 custom 으로 바꾼다 */
export function normalizeRoom(raw) {
  if (!raw || typeof raw !== "object") return defaultRoom();
  const width = round(clamp(raw.width ?? ROOM_CONFIG.defaultWidth, ROOM_CONFIG.minSize, ROOM_CONFIG.maxSize), 2);
  const depth = round(clamp(raw.depth ?? ROOM_CONFIG.defaultDepth, ROOM_CONFIG.minSize, ROOM_CONFIG.maxSize), 2);
  const height = round(clamp(raw.height ?? ROOM_CONFIG.defaultHeight, 1.5, 6), 2);
  const source = ["preset", "manual", "xr"].includes(raw.source) ? raw.source : "manual";
  let preset = findRoomPreset(raw.preset) ? raw.preset : "custom";
  const meta = findRoomPreset(preset);
  if (meta && preset !== "custom" && (Math.abs(meta.width - width) > 0.01 || Math.abs(meta.depth - depth) > 0.01)) {
    preset = "custom";
  }
  return {
    preset,
    width,
    depth,
    height,
    source,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
  };
}

/** 프리셋으로 방 설정을 만든다 (custom 은 지금 크기를 유지) */
export function roomFromPreset(presetId, current = null) {
  const meta = findRoomPreset(presetId);
  if (!meta) return normalizeRoom(current);
  if (presetId === "custom") {
    const base = normalizeRoom(current);
    return { ...base, preset: "custom", source: "manual" };
  }
  return {
    preset: meta.id,
    width: meta.width,
    depth: meta.depth,
    height: current && Number.isFinite(Number(current.height)) ? Number(current.height) : ROOM_CONFIG.defaultHeight,
    source: "preset",
    updatedAt: new Date().toISOString(),
  };
}

/** 다음 프리셋으로 순환 (custom 포함) — [방 크기] 칩이 쓴다 */
export function cycleRoomPreset(current, direction = 1) {
  const list = ROOM_CONFIG.presets;
  const normalized = normalizeRoom(current);
  const index = Math.max(0, list.findIndex((preset) => preset.id === normalized.preset));
  const step = direction < 0 ? -1 : 1;
  return roomFromPreset(list[(index + step + list.length) % list.length].id, normalized);
}

/** 수동 직접 입력 — 크기가 바뀌면 source "manual", preset "custom" */
export function setRoomSize(current, { width = null, depth = null, height = null } = {}) {
  const base = normalizeRoom(current);
  const nextWidth = width === null ? base.width : round(clamp(width, ROOM_CONFIG.minSize, ROOM_CONFIG.maxSize), 2);
  const nextDepth = depth === null ? base.depth : round(clamp(depth, ROOM_CONFIG.minSize, ROOM_CONFIG.maxSize), 2);
  const nextHeight = height === null ? base.height : round(clamp(height, 1.5, 6), 2);
  // 입력한 크기와 같은 프리셋이 있으면 그 프리셋으로 되돌린다(없으면 custom)
  const matching =
    ROOM_CONFIG.presets.find(
      (preset) => preset.id !== "custom" && Math.abs(preset.width - nextWidth) < 0.01 && Math.abs(preset.depth - nextDepth) < 0.01
    ) || null;
  const preset = matching ? matching.id : "custom";
  return {
    preset,
    width: nextWidth,
    depth: nextDepth,
    height: nextHeight,
    source: matching ? "preset" : "manual",
    updatedAt: new Date().toISOString(),
  };
}

/** 파일럿 경계 — 홈(출발점) 기준 사각형 반경. 여유(padding)를 빼서 벽에 붙지 않게 한다 */
export function pilotBoundsFromRoom(room, home = [0, 0, 0]) {
  const normalized = normalizeRoom(room);
  const pad = ROOM_CONFIG.pilotBoundaryPaddingMeters;
  const halfWidth = Math.max(0.5, normalized.width / 2 - pad);
  const halfDepth = Math.max(0.5, normalized.depth / 2 - pad);
  const origin = Array.isArray(home) ? [Number(home[0]) || 0, Number(home[2]) || 0] : [0, 0];
  return {
    shape: "rect",
    halfWidth: round(halfWidth, 2),
    halfDepth: round(halfDepth, 2),
    center: origin,
    minX: round(origin[0] - halfWidth, 2),
    maxX: round(origin[0] + halfWidth, 2),
    minZ: round(origin[1] - halfDepth, 2),
    maxZ: round(origin[1] + halfDepth, 2),
    // 파일럿 HUD 안내에 쓰는 "경계 6m" 식 반지름 표현(가장 짧은 변의 절반)
    radiusMeters: round(Math.min(halfWidth, halfDepth), 2),
  };
}

/** 점이 방 경계 안인지 */
export function roomContainsPoint(room, point, home = [0, 0, 0]) {
  const bounds = pilotBoundsFromRoom(room, home);
  const x = Number(point && point[0]) || 0;
  const z = Number(point && point[2]) || 0;
  return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
}

/** 미리보기 무대·격자 크기 — 방의 가장 긴 변 + 여유, 최소 10m */
export function previewStageExtent(room) {
  const normalized = normalizeRoom(room);
  const longest = Math.max(normalized.width, normalized.depth);
  return round(Math.max(ROOM_CONFIG.minPreviewGridSizeMeters, longest + ROOM_CONFIG.previewGridMarginMeters), 1);
}

/**
 * WebXR 평면 폴리곤(월드 좌표 [x,y,z] 배열의 배열)에서 방 바닥 크기를 추정한다.
 * - 수직으로 넓게 퍼진 다각형(벽)은 제외하고, y 범위가 작은 수평면(바닥·천장)만 쓴다.
 * - 폴리곤이 하나도 없거나 너무 작으면 ok:false(기존 방 크기를 유지하라는 뜻).
 * 반환: { ok, width, depth, center:[x,z], planeCount, pointCount, reason }
 */
export function estimateRoomFromPolygons(polygons) {
  const list = Array.isArray(polygons) ? polygons : [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let pointCount = 0;
  let planeCount = 0;
  let ySum = 0;
  let yCount = 0;
  for (const polygon of list) {
    const points = (Array.isArray(polygon) ? polygon : [])
      .map((pt) => (Array.isArray(pt) ? pt : [pt?.x, pt?.y, pt?.z]))
      .filter((pt) => pt.length >= 3 && pt.every((v) => Number.isFinite(v)));
    if (points.length < 3) continue;
    let pMinY = Infinity;
    let pMaxY = -Infinity;
    for (const pt of points) {
      pMinY = Math.min(pMinY, pt[1]);
      pMaxY = Math.max(pMaxY, pt[1]);
    }
    const spreadX = Math.max(...points.map((p) => p[0])) - Math.min(...points.map((p) => p[0]));
    const spreadZ = Math.max(...points.map((p) => p[2])) - Math.min(...points.map((p) => p[2]));
    const horizontalSpread = Math.max(spreadX, spreadZ);
    // 수평면 판정: y 폭이 수평 폭의 12% 를 넘으면 벽으로 본다
    if (pMaxY - pMinY > Math.max(0.15, horizontalSpread * 0.12)) continue;
    planeCount += 1;
    for (const pt of points) {
      minX = Math.min(minX, pt[0]);
      maxX = Math.max(maxX, pt[0]);
      minZ = Math.min(minZ, pt[2]);
      maxZ = Math.max(maxZ, pt[2]);
      ySum += pt[1];
      yCount += 1;
      pointCount += 1;
    }
  }
  if (planeCount === 0 || pointCount < 3) {
    return { ok: false, reason: "noPlanes", message: "감지된 수평 평면이 없습니다", width: 0, depth: 0, center: [0, 0], planeCount: 0, pointCount };
  }
  const width = round(clamp(maxX - minX, ROOM_CONFIG.minSize, ROOM_CONFIG.maxSize), 2);
  const depth = round(clamp(maxZ - minZ, ROOM_CONFIG.minSize, ROOM_CONFIG.maxSize), 2);
  if (maxX - minX < 0.5 || maxZ - minZ < 0.5) {
    return { ok: false, reason: "tooSmall", message: "평면이 너무 좁아 방 크기로 보기 어렵습니다", width, depth, center: [round((minX + maxX) / 2, 2), round((minZ + maxZ) / 2, 2)], planeCount, pointCount };
  }
  return {
    ok: true,
    reason: "",
    message: "",
    width,
    depth,
    center: [round((minX + maxX) / 2, 2), round((minZ + maxZ) / 2, 2)],
    averageY: round(ySum / Math.max(1, yCount), 2),
    planeCount,
    pointCount,
  };
}

/** 평면 추정 결과를 방 설정으로 — source "xr" */
export function roomFromEstimate(current, estimate) {
  if (!estimate || !estimate.ok) return normalizeRoom(current);
  const base = normalizeRoom(current);
  return normalizeRoom({
    preset: "custom",
    width: estimate.width,
    depth: estimate.depth,
    height: base.height,
    source: "xr",
    updatedAt: new Date().toISOString(),
  });
}

/** 방 크기 한 줄 요약 */
export function describeRoom(room, bounds = null) {
  const normalized = normalizeRoom(room);
  const sourceLabel = ROOM_CONFIG.sourceLabels[normalized.source] || "수동";
  const size = `${normalized.width.toFixed(1)}×${normalized.depth.toFixed(1)}m`;
  const boundary = bounds ? ` · 주행 경계 ±${bounds.halfWidth.toFixed(1)}×±${bounds.halfDepth.toFixed(1)}m` : "";
  return `작업 공간 ${size} · ${sourceLabel}${boundary}`;
}

/** 기본값으로 되돌리기 */
export function resetRoom() {
  return defaultRoom();
}

export { PILOT_CONFIG, HIT_TEST_CONFIG };
