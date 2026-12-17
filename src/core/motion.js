// [MODULE] src/core/motion.js — 범용 모션 조합 엔진(경로 1개 + 변형 레이어 최대 3개)의 순수 계산
//  0.5.0의 고정 프리셋(왕복/벽면/기둥나선)은 이 엔진의 경로 종류로 흡수됐고, 예전 형태의 motion 객체도 그대로 받는다.
//  평가 순서는 항상 고정: 경로 위치 → 레이어 오프셋 → 회전/스케일 → (구역·충돌 해소는 spatial-solver 담당)

import { MOTION_CONFIG } from "../config.js";
import { toVec3 } from "./collision.js";

const TWO_PI = Math.PI * 2;

export const MOTION_TYPES = MOTION_CONFIG.PATHS;
export const MOTION_LAYERS = MOTION_CONFIG.LAYERS;
export const MOTION_RIG_VERSION = 1;

export const MOTION_LABELS = {
  [MOTION_CONFIG.PATHS.WAYPOINTS]: "경유지 경로",
  [MOTION_CONFIG.PATHS.WALL_FOLLOW]: "벽면 따라가기",
  [MOTION_CONFIG.PATHS.SPIRAL]: "기둥 휘감기",
};

/** 0..1 을 0→1→0 으로 왕복시킨다(주기 2) */
export function pingPong(u) {
  const t = ((Number(u) || 0) % 2 + 2) % 2;
  return t <= 1 ? t : 2 - t;
}

/** 0..1 범위로 감싼다(순환) */
export function wrap01(u) {
  return ((Number(u) || 0) % 1 + 1) % 1;
}

function normalize(v, fallback = [0, 0, 1]) {
  const a = toVec3(v);
  const length = Math.hypot(a[0], a[1], a[2]);
  if (length < 1e-6) return [...fallback];
  return [a[0] / length, a[1] / length, a[2] / length];
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function projectOnPlane(vector, normal) {
  const d = dot(vector, normal);
  return [vector[0] - normal[0] * d, vector[1] - normal[1] * d, vector[2] - normal[2] * d];
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

// ===================== 경유지 경로 (자유 다중 경유지) =====================

/** Catmull-Rom 스플라인 한 점 */
function catmullRomPoint(p0, p1, p2, p3, u) {
  const u2 = u * u;
  const u3 = u2 * u;
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i += 1) {
    out[i] =
      0.5 *
      (2 * p1[i] +
        (-p0[i] + p2[i]) * u +
        (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * u2 +
        (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * u3);
  }
  return out;
}

/** 경유지 배열을 곡선(스플라인)으로 촘촘히 샘플링한다 */
export function sampleSpline(points, samplesPerSegment = MOTION_CONFIG.splineSamplesPerSegment) {
  const pts = points.map((p) => toVec3(p));
  if (pts.length < 3) return pts;
  const perSegment = Math.max(2, Math.round(samplesPerSegment) || MOTION_CONFIG.splineSamplesPerSegment);
  const out = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < perSegment; s += 1) {
      out.push(catmullRomPoint(p0, p1, p2, p3, s / perSegment));
    }
  }
  out.push([...pts[pts.length - 1]]);
  return out;
}

function cumulativeLengths(points) {
  const lengths = [0];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  return lengths;
}

/** 누적 길이 기준 u(0..1) 위치의 좌표 — 속도가 일정하게 보이게 한다 */
export function pointAtFraction(points, lengths, u) {
  if (!points || points.length === 0) return [0, 0, 0];
  if (points.length === 1) return [...points[0]];
  const total = lengths[lengths.length - 1];
  if (total < 1e-9) return [...points[0]];
  const target = clamp(u, 0, 1) * total;
  let index = 1;
  while (index < lengths.length - 1 && lengths[index] < target) index += 1;
  const segmentLength = lengths[index] - lengths[index - 1];
  const local = segmentLength < 1e-9 ? 0 : (target - lengths[index - 1]) / segmentLength;
  const a = points[index - 1];
  const b = points[index];
  return [a[0] + (b[0] - a[0]) * local, a[1] + (b[1] - a[1]) * local, a[2] + (b[2] - a[2]) * local];
}

/**
 * 자유 경유지 경로 — 직선/곡선, 왕복/순환/편도.
 * points 는 2개 이상이어야 하고, mode 에 따라 시간 t가 경로 위를 오간다.
 */
export function createWaypointPath({
  points = [],
  mode = MOTION_CONFIG.MODES.PINGPONG,
  curve = MOTION_CONFIG.CURVES.LINEAR,
  speed = MOTION_CONFIG.pointSpeedMPS,
} = {}) {
  const pts = (points || []).map((p) => toVec3(p)).slice(0, MOTION_CONFIG.maxWaypoints);
  if (pts.length === 0) return null;
  const sampled = curve === MOTION_CONFIG.CURVES.SPLINE ? sampleSpline(pts) : pts;
  const lengths = cumulativeLengths(sampled);
  const totalLength = lengths[lengths.length - 1];
  const safeSpeed = Math.max(1e-3, Number(speed) || MOTION_CONFIG.pointSpeedMPS);
  const duration = Math.max(MOTION_CONFIG.minDurationSeconds, totalLength / safeSpeed);
  const safeMode = [MOTION_CONFIG.MODES.PINGPONG, MOTION_CONFIG.MODES.LOOP, MOTION_CONFIG.MODES.ONCE].includes(mode)
    ? mode
    : MOTION_CONFIG.MODES.PINGPONG;
  return {
    kind: MOTION_CONFIG.PATHS.WAYPOINTS,
    points: pts,
    samples: sampled,
    lengths,
    totalLength,
    mode: safeMode,
    curve: curve === MOTION_CONFIG.CURVES.SPLINE ? MOTION_CONFIG.CURVES.SPLINE : MOTION_CONFIG.CURVES.LINEAR,
    speed: safeSpeed,
    duration,
  };
}

/** 예전 이름 유지 — 지점 A↔B 왕복은 경유지 2개 경로와 같다 */
export function createPointToPointMotion({ a, b, speed = MOTION_CONFIG.pointSpeedMPS } = {}) {
  return createWaypointPath({ points: [a, b], mode: MOTION_CONFIG.MODES.PINGPONG, curve: MOTION_CONFIG.CURVES.LINEAR, speed });
}

// ===================== 벽면 따라가기 / 기둥 나선 (0.5.0 경로 유지) =====================

export function createWallFollowMotion({
  anchor,
  normal = [0, 0, 1],
  tangent = [1, 0, 0],
  span = MOTION_CONFIG.wallSpanMeters,
  bob = MOTION_CONFIG.wallBobMeters,
  hz = MOTION_CONFIG.wallSpeedHz,
  distance = MOTION_CONFIG.wallOffsetMeters,
} = {}) {
  const n = normalize(normal, [0, 0, 1]);
  const t = normalize(projectOnPlane(toVec3(tangent), n), [1, 0, 0]);
  const up = normalize(cross(n, t), [0, 1, 0]);
  const safeHz = Math.max(1e-3, Number(hz) || MOTION_CONFIG.wallSpeedHz);
  return {
    kind: MOTION_CONFIG.PATHS.WALL_FOLLOW,
    anchor: toVec3(anchor),
    normal: n,
    tangent: t,
    up,
    span: Math.max(0.05, Number(span) || MOTION_CONFIG.wallSpanMeters),
    bob: Math.max(0, Number(bob) || 0),
    hz: safeHz,
    distance: Number(distance) || 0,
    duration: 1 / safeHz,
  };
}

export function createSpiralMotion({
  axis,
  radius = MOTION_CONFIG.spiralDefaultRadius,
  baseY = 0,
  rise = MOTION_CONFIG.spiralRiseMeters,
  turns = MOTION_CONFIG.spiralTurns,
  duration = MOTION_CONFIG.spiralDurationSeconds,
  phase = 0,
} = {}) {
  const a = toVec3(axis);
  return {
    kind: MOTION_CONFIG.PATHS.SPIRAL,
    axis: [a[0], a[2]],
    radius: Math.max(0.05, Number(radius) || MOTION_CONFIG.spiralDefaultRadius),
    baseY: Number(baseY) || 0,
    rise: Math.max(0.05, Number(rise) || MOTION_CONFIG.spiralRiseMeters),
    turns: Math.max(0.25, Number(turns) || MOTION_CONFIG.spiralTurns),
    duration: Math.max(1, Number(duration) || MOTION_CONFIG.spiralDurationSeconds),
    phase: Number(phase) || 0,
  };
}

// ===================== 조합(rig) =====================

export function createMotionRig({ path = null, layers = [], speedScale = 1 } = {}) {
  return {
    rigVersion: MOTION_RIG_VERSION,
    path: path || null,
    layers: sanitizeLayers(layers),
    speedScale: clamp(Number(speedScale) || 1, MOTION_CONFIG.minSpeedScale, MOTION_CONFIG.maxSpeedScale),
  };
}

function sanitizeLayers(layers) {
  const out = [];
  for (const layer of layers || []) {
    const kind = layer && layer.kind;
    if (!Object.values(MOTION_CONFIG.LAYERS).includes(kind)) continue;
    if (out.some((existing) => existing.kind === kind)) continue; // 같은 레이어는 한 번만
    if (out.length >= MOTION_CONFIG.maxLayers) break;
    out.push({ kind, params: { ...(MOTION_CONFIG.layerDefaults[kind] || {}), ...(layer.params || {}) } });
  }
  return out;
}

/**
 * 어떤 형태의 motion(0.5.0 프리셋 포함)이든 rig 로 정규화한다.
 * 이미 rig 이면 그대로(얕은 복사) 돌려준다.
 */
export function normalizeRig(motion) {
  if (!motion) return null;
  if (motion.rigVersion === MOTION_RIG_VERSION) return motion;

  // 0.5.0 형태: { type: 'pointToPoint' | 'wallFollow' | 'spiral' }
  if (motion.type === "pointToPoint") {
    return createMotionRig({ path: createPointToPointMotion({ a: motion.a, b: motion.b, speed: motion.speed }) });
  }
  if (motion.type === "wallFollow" || motion.kind === MOTION_CONFIG.PATHS.WALL_FOLLOW) {
    return createMotionRig({
      path:
        motion.type === "wallFollow"
          ? { ...motion, kind: MOTION_CONFIG.PATHS.WALL_FOLLOW }
          : motion,
    });
  }
  if (motion.type === "spiral" || motion.kind === MOTION_CONFIG.PATHS.SPIRAL) {
    return createMotionRig({
      path: motion.type === "spiral" ? { ...motion, kind: MOTION_CONFIG.PATHS.SPIRAL } : motion,
    });
  }
  if (motion.kind === MOTION_CONFIG.PATHS.WAYPOINTS) {
    return createMotionRig({ path: motion });
  }
  return null;
}

export function withPath(motion, path) {
  const rig = normalizeRig(motion) || createMotionRig({});
  return createMotionRig({ path, layers: rig.layers, speedScale: rig.speedScale });
}

export function addLayerToRig(motion, kind, params = null) {
  const rig = normalizeRig(motion) || createMotionRig({});
  if (!Object.values(MOTION_CONFIG.LAYERS).includes(kind)) return rig;
  if (rig.layers.some((layer) => layer.kind === kind)) return rig;
  const layers = [...rig.layers, { kind, params: { ...(MOTION_CONFIG.layerDefaults[kind] || {}), ...(params || {}) } }];
  return createMotionRig({ path: rig.path, layers, speedScale: rig.speedScale });
}

export function removeLayerFromRig(motion, kind) {
  const rig = normalizeRig(motion);
  if (!rig) return null;
  return createMotionRig({
    path: rig.path,
    layers: rig.layers.filter((layer) => layer.kind !== kind),
    speedScale: rig.speedScale,
  });
}

/** 레이어가 있으면 빼고 없으면 더한다(칩 토글) */
export function toggleLayerInRig(motion, kind) {
  const rig = normalizeRig(motion);
  if (rig && rig.layers.some((layer) => layer.kind === kind)) return removeLayerFromRig(rig, kind);
  return addLayerToRig(rig, kind);
}

export function setSpeedScale(motion, factor) {
  const rig = normalizeRig(motion);
  if (!rig) return null;
  return createMotionRig({
    path: rig.path,
    layers: rig.layers,
    speedScale: clamp(Number(factor) || 1, MOTION_CONFIG.minSpeedScale, MOTION_CONFIG.maxSpeedScale),
  });
}

export function hasLayer(motion, kind) {
  const rig = normalizeRig(motion);
  return Boolean(rig && rig.layers.some((layer) => layer.kind === kind));
}

// ===================== 평가 =====================

/** 시간 t(초)에서 경로 위의 기준 위치 */
export function evaluatePath(path, timeSeconds) {
  if (!path) return null;
  const t = Math.max(0, Number(timeSeconds) || 0);

  if (path.kind === MOTION_CONFIG.PATHS.WAYPOINTS) {
    const duration = Math.max(1e-6, path.duration || 0);
    const phase = t / duration;
    let u;
    if (path.mode === MOTION_CONFIG.MODES.LOOP) u = wrap01(phase);
    else if (path.mode === MOTION_CONFIG.MODES.ONCE) u = clamp(phase, 0, 1);
    else u = pingPong(phase);
    return pointAtFraction(path.samples || path.points, path.lengths, u);
  }

  if (path.kind === MOTION_CONFIG.PATHS.WALL_FOLLOW) {
    const angle = TWO_PI * path.hz * t;
    const lateral = Math.sin(angle) * (path.span / 2);
    const vertical = Math.sin(angle * 2) * path.bob;
    const anchor = path.anchor;
    return [
      anchor[0] + path.normal[0] * path.distance + path.tangent[0] * lateral + path.up[0] * vertical,
      anchor[1] + path.normal[1] * path.distance + path.tangent[1] * lateral + path.up[1] * vertical,
      anchor[2] + path.normal[2] * path.distance + path.tangent[2] * lateral + path.up[2] * vertical,
    ];
  }

  if (path.kind === MOTION_CONFIG.PATHS.SPIRAL) {
    const u = pingPong(t / Math.max(1e-6, path.duration));
    const angle = path.phase + TWO_PI * path.turns * u;
    return [
      path.axis[0] + Math.cos(angle) * path.radius,
      path.baseY + path.rise * u,
      path.axis[1] + Math.sin(angle) * path.radius,
    ];
  }

  return null;
}

/**
 * 변형 레이어를 기준 위치에 합성한다. 순서는 배열 순서로 고정(결과가 예측 가능하도록).
 * position 오프셋, 회전(rad), 스케일 배율, 빌보드 여부를 돌려준다.
 */
export function evaluateLayers(layers, timeSeconds) {
  const t = Math.max(0, Number(timeSeconds) || 0);
  let dx = 0;
  let dy = 0;
  let dz = 0;
  let rotationY = 0;
  let scaleMul = 1;
  let billboard = false;

  for (const layer of layers || []) {
    const p = layer.params || {};
    if (layer.kind === MOTION_CONFIG.LAYERS.SPIN) {
      const rate = Number(p.rateHz) || 0;
      const dir = Number(p.direction) < 0 ? -1 : 1;
      rotationY += TWO_PI * rate * t * dir;
    } else if (layer.kind === MOTION_CONFIG.LAYERS.ORBIT) {
      const radius = Math.max(0, Number(p.radius) || 0);
      const angle = TWO_PI * (Number(p.hz) || 0) * t + (Number(p.phase) || 0);
      dx += Math.cos(angle) * radius;
      dz += Math.sin(angle) * radius;
    } else if (layer.kind === MOTION_CONFIG.LAYERS.BOB) {
      const amp = Number(p.amplitude) || 0;
      dy += Math.sin(TWO_PI * (Number(p.hz) || 0) * t + (Number(p.phase) || 0)) * amp;
    } else if (layer.kind === MOTION_CONFIG.LAYERS.BOUNCE) {
      const amp = Math.max(0, Number(p.amplitude) || 0);
      const wave = Math.abs(Math.sin(TWO_PI * (Number(p.hz) || 0) * t + (Number(p.phase) || 0)));
      dy += wave * amp - amp / 2; // 기준 높이를 중심으로 위로 튄다
    } else if (layer.kind === MOTION_CONFIG.LAYERS.SWAY) {
      const amp = Number(p.amplitude) || 0;
      dx += Math.sin(TWO_PI * (Number(p.hz) || 0) * t + (Number(p.phase) || 0)) * amp;
    } else if (layer.kind === MOTION_CONFIG.LAYERS.PULSE) {
      const amp = Number(p.amplitude) || 0;
      scaleMul *= 1 + Math.sin(TWO_PI * (Number(p.hz) || 0) * t + (Number(p.phase) || 0)) * amp;
    } else if (layer.kind === MOTION_CONFIG.LAYERS.BILLBOARD) {
      billboard = true;
    }
  }

  return {
    offset: [dx, dy, dz],
    rotationY,
    scaleMul: clamp(scaleMul, 0.2, 3.0),
    billboard,
  };
}

/**
 * 시간 t(초)에서 개체의 자세. 어떤 형태의 motion 이든 항상 같은 모양을 돌려준다.
 *  { position:[x,y,z], rotationY, scaleMul, billboard }
 * 경로가 없고 레이어만 있으면 오프셋만 적용된 위치를 준다(기준 위치는 호출자가 더한다).
 */
export function evaluateMotion(motion, timeSeconds) {
  const rig = normalizeRig(motion);
  if (!rig) return null;

  const t = Math.max(0, Number(timeSeconds) || 0) * rig.speedScale;
  const base = evaluatePath(rig.path, t);
  const layers = evaluateLayers(rig.layers, t);
  const position = base
    ? [base[0] + layers.offset[0], base[1] + layers.offset[1], base[2] + layers.offset[2]]
    : null;

  return {
    position,
    offset: layers.offset,
    rotationY: layers.rotationY,
    scaleMul: layers.scaleMul,
    billboard: layers.billboard,
  };
}

export function motionDuration(motion) {
  const rig = normalizeRig(motion);
  if (!rig || !rig.path) return 0;
  const path = rig.path;
  const scale = rig.speedScale || 1;
  if (path.kind === MOTION_CONFIG.PATHS.WAYPOINTS) {
    return (path.duration || 0) * (path.mode === MOTION_CONFIG.MODES.PINGPONG ? 2 : 1) / scale;
  }
  if (path.kind === MOTION_CONFIG.PATHS.SPIRAL) return ((path.duration || 0) * 2) / scale;
  if (path.kind === MOTION_CONFIG.PATHS.WALL_FOLLOW) return (path.duration || 0) / scale;
  return 0;
}

/**
 * 경로 위 점들을 고르게 뽑는다 — 이동 경로 고스트(미리보기 선)에 쓴다(0.15.0).
 * 반환: [[x,y,z], ...] (경로가 없으면 빈 배열)
 */
export function samplePathPoints(path, count = 48) {
  if (!path) return [];
  const n = Math.max(2, Math.min(160, Math.floor(Number(count) || 48)));
  const duration = Math.max(1, Number(path.duration) || 4);
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const t = (i / (n - 1)) * duration;
    const sample = evaluatePath(path, t);
    if (sample && sample.every(Number.isFinite)) points.push(sample);
  }
  return points;
}

export function describePath(path) {
  if (!path) return "경로 없음";
  if (path.kind === MOTION_CONFIG.PATHS.WAYPOINTS) {
    const count = (path.points || []).length;
    const modeLabel =
      path.mode === MOTION_CONFIG.MODES.LOOP ? "순환" : path.mode === MOTION_CONFIG.MODES.ONCE ? "편도" : "왕복";
    const curveLabel = path.curve === MOTION_CONFIG.CURVES.SPLINE ? "곡선" : "직선";
    return `경유지 ${count} · ${curveLabel} · ${modeLabel}`;
  }
  return MOTION_LABELS[path.kind] || "이동";
}

export function describeMotion(motion) {
  const rig = normalizeRig(motion);
  if (!rig) return "이동 없음";
  const parts = [];
  if (rig.path) parts.push(describePath(rig.path));
  for (const layer of rig.layers) {
    parts.push(MOTION_CONFIG.layerLabels[layer.kind] || layer.kind);
  }
  if (rig.speedScale !== 1) parts.push(`속도 ×${rig.speedScale.toFixed(2)}`);
  return parts.length > 0 ? parts.join(" + ") : "이동 없음";
}
