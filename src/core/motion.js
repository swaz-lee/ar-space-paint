// [MODULE] src/core/motion.js — 개체 이동 규칙(지점→지점 왕복 / 벽면 따라가기 / 기둥 나선) 생성과 시간에 따른 위치 계산 순수 함수

import { MOTION_CONFIG } from "../config.js";
import { toVec3 } from "./collision.js";

const TWO_PI = Math.PI * 2;

export const MOTION_TYPES = MOTION_CONFIG.TYPES;

export const MOTION_LABELS = {
  [MOTION_CONFIG.TYPES.POINT_TO_POINT]: "지점→지점 왕복",
  [MOTION_CONFIG.TYPES.WALL_FOLLOW]: "벽면 따라가기",
  [MOTION_CONFIG.TYPES.SPIRAL]: "기둥 휘감기",
};

/** 0..1 을 0→1→0 으로 왕복시킨다(주기 2) */
export function pingPong(u) {
  const t = ((Number(u) || 0) % 2 + 2) % 2;
  return t <= 1 ? t : 2 - t;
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

/** 기준 벡터에서 법선 성분을 제거해 평면 위 방향으로 만든다 */
function projectOnPlane(vector, normal) {
  const d = dot(vector, normal);
  return [vector[0] - normal[0] * d, vector[1] - normal[1] * d, vector[2] - normal[2] * d];
}

/** 지점 A ↔ B 왕복 (편도 거리 / 속도 = 걸리는 시간) */
export function createPointToPointMotion({ a, b, speed = MOTION_CONFIG.pointSpeedMPS } = {}) {
  const A = toVec3(a);
  const B = toVec3(b);
  const distance = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]);
  const safeSpeed = Math.max(1e-3, Number(speed) || MOTION_CONFIG.pointSpeedMPS);
  const duration = Math.max(MOTION_CONFIG.minDurationSeconds, distance / safeSpeed);
  return {
    type: MOTION_TYPES.POINT_TO_POINT,
    a: A,
    b: B,
    speed: safeSpeed,
    distance,
    duration,
  };
}

/**
 * 벽면 따라가기 — 수직 벽면(법선 normal) 앞 distance 만큼 떨어져서
 * 벽과 나란한 방향(tangent)으로 span 폭을 왕복하고, 위아래로 bob 만큼 함께 흔들린다.
 */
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
    type: MOTION_TYPES.WALL_FOLLOW,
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

/** 기둥 나선 — 중심축(axis의 x,z)을 반경 radius로 돌면서 baseY ↔ baseY+rise 를 오르내린다 */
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
    type: MOTION_TYPES.SPIRAL,
    axis: [a[0], a[2]],
    radius: Math.max(0.05, Number(radius) || MOTION_CONFIG.spiralDefaultRadius),
    baseY: Number(baseY) || 0,
    rise: Math.max(0.05, Number(rise) || MOTION_CONFIG.spiralRiseMeters),
    turns: Math.max(0.25, Number(turns) || MOTION_CONFIG.spiralTurns),
    duration: Math.max(1, Number(duration) || MOTION_CONFIG.spiralDurationSeconds),
    phase: Number(phase) || 0,
  };
}

export function motionDuration(motion) {
  if (!motion) return 0;
  if (motion.type === MOTION_TYPES.POINT_TO_POINT) return motion.duration * 2;
  if (motion.type === MOTION_TYPES.SPIRAL) return motion.duration * 2;
  if (motion.type === MOTION_TYPES.WALL_FOLLOW) return motion.duration;
  return 0;
}

export function describeMotion(motion) {
  if (!motion) return "이동 없음";
  return MOTION_LABELS[motion.type] || "이동";
}

/**
 * 시간 t(초)에서의 개체 중심 좌표. 어떤 규칙이든 { position:[x,y,z] } 를 돌려준다.
 */
export function evaluateMotion(motion, timeSeconds) {
  if (!motion) return null;
  const t = Math.max(0, Number(timeSeconds) || 0);

  if (motion.type === MOTION_TYPES.POINT_TO_POINT) {
    const duration = Math.max(1e-6, motion.duration || 0);
    const u = pingPong(t / duration);
    const a = motion.a;
    const b = motion.b;
    return {
      position: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u],
    };
  }

  if (motion.type === MOTION_TYPES.WALL_FOLLOW) {
    const phase = TWO_PI * motion.hz * t;
    const lateral = Math.sin(phase) * (motion.span / 2);
    const vertical = Math.sin(phase * 2) * motion.bob;
    const anchor = motion.anchor;
    return {
      position: [
        anchor[0] + motion.normal[0] * motion.distance + motion.tangent[0] * lateral + motion.up[0] * vertical,
        anchor[1] + motion.normal[1] * motion.distance + motion.tangent[1] * lateral + motion.up[1] * vertical,
        anchor[2] + motion.normal[2] * motion.distance + motion.tangent[2] * lateral + motion.up[2] * vertical,
      ],
    };
  }

  if (motion.type === MOTION_TYPES.SPIRAL) {
    const u = pingPong(t / Math.max(1e-6, motion.duration));
    const angle = motion.phase + TWO_PI * motion.turns * u;
    return {
      position: [
        motion.axis[0] + Math.cos(angle) * motion.radius,
        motion.baseY + motion.rise * u,
        motion.axis[1] + Math.sin(angle) * motion.radius,
      ],
    };
  }

  return null;
}
