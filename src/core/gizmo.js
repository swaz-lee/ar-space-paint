// [MODULE] src/core/gizmo.js — 3축 이동·회전·스케일 기즈모 계산 (three 비의존 순수 모듈)
//  0.23.0 — 손가락 드래그를 '축 위의 이동량/회전각/배율'로 바꾼다. 렌더(모양)와 입력(판정)이 같은 값을 쓴다.
//  화면 광선(origin/direction 배열)과 핸들 축의 최근접점으로 계산하므로 터치에서도 예측 가능하다.

import { GIZMO_CONFIG, ENTITY_CONFIG } from "../config.js";

const EPS = 1e-9;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a) => Math.sqrt(dot(a, a));
const normalize = (a) => {
  const l = length(a);
  return l > EPS ? mul(a, 1 / l) : [0, 0, 1];
};

export const AXIS_VECTORS = {
  x: [1, 0, 0],
  y: [0, 1, 0],
  z: [0, 0, 1],
};

export function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

export function normalizeAngle(angle) {
  let a = Number(angle) || 0;
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function snapValue(value, step) {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return value;
  return Math.round(value / step) * step;
}

/** 기즈모 핸들 길이 — 개체가 클수록 길게, 작아도 만질 수 있게 최소치를 둔다 */
export function gizmoLengthFor(size = [0.25, 0.25, 0.25], config = GIZMO_CONFIG) {
  const longest = Math.max(
    Math.abs(Number(size[0]) || 0),
    Math.abs(Number(size[1]) || 0),
    Math.abs(Number(size[2]) || 0)
  );
  return Math.max(config.minLengthMeters, longest * config.lengthFactor + 0.1);
}

/**
 * 광선과 축 직선의 최근접점.
 * 반환: { axisParam, rayParam, distance, point } — 평행하면 axisParam=0 으로 두고 거리만 계산한다.
 */
export function closestOnAxisToRay(rayOrigin, rayDirection, axisOrigin, axisDirection) {
  const ro = rayOrigin;
  const rd = normalize(rayDirection);
  const ao = axisOrigin;
  const ad = normalize(axisDirection);
  const w0 = sub(ro, ao);
  const a = 1; // rd 정규화
  const b = dot(rd, ad);
  const c = 1; // ad 정규화
  const d = dot(rd, w0);
  const e = dot(ad, w0);
  const denom = a * c - b * b;
  if (Math.abs(denom) < 1e-6) {
    const point = ao;
    const distance = length(cross(sub(ro, point), rd));
    return { axisParam: 0, rayParam: 0, distance, point };
  }
  const axisParam = (a * e - b * d) / denom;
  const rayParam = (b * e - c * d) / denom;
  const point = add(ao, mul(ad, axisParam));
  const onRay = add(ro, mul(rd, rayParam));
  return { axisParam, rayParam, distance: length(sub(point, onRay)), point };
}

/** 광선과 점 사이 거리 (중심 핸들 판정) */
export function distancePointToRay(point, rayOrigin, rayDirection) {
  const rd = normalize(rayDirection);
  return length(cross(sub(point, rayOrigin), rd));
}

/** 회전 링: 광선이 축 평면과 만나는 점의 각도(라디안, 기준축 +X) */
export function angleOnRing(origin, axis, rayOrigin, rayDirection) {
  const n = normalize(AXIS_VECTORS[axis] || AXIS_VECTORS.y);
  const rd = normalize(rayDirection);
  const denom = dot(n, rd);
  if (Math.abs(denom) < 1e-6) return null;
  const t = dot(n, sub(origin, rayOrigin)) / denom;
  if (t <= 0) return null;
  const hit = add(rayOrigin, mul(rd, t));
  const radial = sub(hit, origin);
  radial[0] -= n[0] * dot(radial, n);
  radial[1] -= n[1] * dot(radial, n);
  radial[2] -= n[2] * dot(radial, n);
  const u = axis === "x" ? [0, 0, 1] : [1, 0, 0];
  const v = axis === "y" ? [0, 0, 1] : [0, 1, 0];
  return Math.atan2(dot(radial, v), dot(radial, u));
}

/**
 * 기즈모 핸들 판정 — 화면 광선 아래의 핸들을 고른다.
 * 반환: { mode, axis: 'x'|'y'|'z'|'uniform', axisParam, angle, length } | null
 */
export function pickGizmoHandle({ origin, mode = "move", ray, size = [0.25, 0.25, 0.25], config = GIZMO_CONFIG } = {}) {
  if (!origin || !ray || !Array.isArray(ray.origin) || !Array.isArray(ray.direction)) return null;
  const handleLength = gizmoLengthFor(size, config);
  const tolerance = config.pickTolerance * (1 + handleLength);
  const ringRadius = handleLength * config.ringRadiusFactor;

  if (mode === config.MODES?.ROTATE || mode === "rotate") {
    let best = null;
    for (const axis of ["x", "y", "z"]) {
      const angle = angleOnRing(origin, axis, ray.origin, ray.direction);
      if (angle === null) continue;
      const n = AXIS_VECTORS[axis];
      const denom = dot(n, normalize(ray.direction));
      const t = dot(n, sub(origin, ray.origin)) / denom;
      const hit = add(ray.origin, mul(normalize(ray.direction), t));
      const radius = length(sub(hit, origin));
      const miss = Math.abs(radius - ringRadius);
      if (miss > tolerance) continue;
      if (!best || miss < best.miss) best = { axis, angle, miss };
    }
    if (!best) return null;
    return { mode: "rotate", axis: best.axis, angle: best.angle, length: handleLength, ringRadius };
  }

  let best = null;
  for (const axis of ["x", "y", "z"]) {
    const result = closestOnAxisToRay(ray.origin, ray.direction, origin, AXIS_VECTORS[axis]);
    if (!Number.isFinite(result.axisParam)) continue;
    // 중심(개체 몸통)은 비워 둔다 — 개체를 탭해 반응시키려는 손짓이 핸들에 먹히지 않게
    if (result.axisParam < handleLength * 0.2 || result.axisParam > handleLength * 1.1) continue;
    if (result.distance > tolerance) continue;
    if (!best || result.distance < best.distance) best = { axis, distance: result.distance, axisParam: result.axisParam };
  }

  // 스케일 모드의 가운데 핸들 — 모든 축을 함께 키우고 줄인다
  if ((mode === config.MODES?.SCALE || mode === "scale") && origin) {
    const centerDistance = distancePointToRay(origin, ray.origin, ray.direction);
    if (centerDistance < tolerance * 1.35 && (!best || centerDistance < best.distance)) {
      return { mode: "scale", axis: "uniform", axisParam: 0, length: handleLength };
    }
  }

  if (!best) return null;
  return { mode: mode === config.MODES?.SCALE || mode === "scale" ? "scale" : "move", axis: best.axis, axisParam: best.axisParam, length: handleLength };
}

/**
 * 드래그 결과를 개체 변형으로 바꾼다.
 * start: { center, size, pose, length, axisParam, angle }
 * 반환: { center?, size?, pose?, deltaMeters?, deltaDegrees?, factor? } | null
 */
export function applyGizmoDrag({ mode, axis, start, ray, snap = false, config = GIZMO_CONFIG } = {}) {
  if (!start || !ray || !axis) return null;
  const pose = { ...(start.pose || {}) };

  if (mode === "move") {
    const result = closestOnAxisToRay(ray.origin, ray.direction, start.center, AXIS_VECTORS[axis]);
    if (!Number.isFinite(result.axisParam)) return null;
    const delta = result.axisParam - (Number(start.axisParam) || 0);
    const next = [
      start.center[0] + (axis === "x" ? delta : 0),
      start.center[1] + (axis === "y" ? delta : 0),
      start.center[2] + (axis === "z" ? delta : 0),
    ];
    if (snap) {
      const index = axis === "x" ? 0 : axis === "y" ? 1 : 2;
      next[index] = snapValue(next[index], config.snapMeters);
    }
    return { center: next, pose, deltaMeters: delta };
  }

  if (mode === "scale") {
    const result = closestOnAxisToRay(ray.origin, ray.direction, start.center, AXIS_VECTORS[axis] || AXIS_VECTORS.y);
    if (!Number.isFinite(result.axisParam)) return null;
    const base = Number(start.length) || gizmoLengthFor(start.size, config);
    const factor = clamp(1 + (result.axisParam - (Number(start.axisParam) || 0)) / Math.max(base, 0.05), 0.08, 4);
    const minSize = 0.02; // SCENE_CONFIG.minEntitySize 와 같은 값(저장 검증과 일치)
    const maxSize = 8.0; // SCENE_CONFIG.maxEntitySize
    const next = [start.size[0], start.size[1], start.size[2]];
    const axes = axis === "uniform" ? [0, 1, 2] : [axis === "x" ? 0 : axis === "y" ? 1 : 2];
    for (const index of axes) next[index] = clamp(start.size[index] * factor, minSize, maxSize);
    return { size: next, pose, factor };
  }

  if (mode === "rotate") {
    const angleNow = angleOnRing(start.center, axis, ray.origin, ray.direction);
    if (angleNow === null) return null;
    let delta = normalizeAngle(angleNow - (Number(start.angle) || 0));
    if (snap) {
      const step = (config.snapDegrees * Math.PI) / 180;
      delta = normalizeAngle(snapValue(delta, step));
    }
    const key = axis === "x" ? "rotationX" : axis === "z" ? "rotationZ" : "rotationY";
    const current = Number(pose[key]) || 0;
    const upper = Math.max(SCENE_ENTITY_MAX_ROTATION, GIZMO_CONFIG.maxRotationRad);    pose[key] = clamp(current + delta, -upper, upper);
    return { pose, deltaRadians: delta, deltaDegrees: (delta * 180) / Math.PI };
  }

  return null;
}

const SCENE_ENTITY_MAX_ROTATION = GIZMO_CONFIG.maxRotationRad;

/** 바닥 정렬 — 개체 상자를 바닥(floorY) 위에 딱 붙인다 */
export function dropToFloor(center, size, floorY) {
  return [center[0], floorY + Math.abs(size[1]) / 2, center[2]];
}

/** 원점(피벗) 리셋 — 회전·배율을 기본으로 되돌린다. 위치는 그대로 둔다 */
export function resetPose() {
  return { rotationX: 0, rotationY: 0, rotationZ: 0, scaleMul: 1, billboard: false };
}

export { dot, cross, length, normalize, add, sub, mul };
