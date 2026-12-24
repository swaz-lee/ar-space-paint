// [MODULE] src/core/nudge.js — 선택 개체 정밀 이동(방향키 D-pad) 순수 계산 (three·DOM 비의존)
//  0.43.0 — 사용자가 직관적으로 느끼는 '카메라 기준' 수평 이동(앞·뒤·좌·우)과 높이(Y) 위·아래를
//  보폭(step)만큼 옮기는 오프셋만 계산한다. 실제 이동·충돌·이력 기록은 컨트롤러(xr-session)가 맡는다.

import { NUDGE_CONFIG, GRID_CONFIG, SCENE_CONFIG } from "../config.js";

export const NUDGE_DIRECTIONS = {
  FORWARD: "forward",
  BACK: "back",
  LEFT: "left",
  RIGHT: "right",
  UP: "up",
  DOWN: "down",
};

export const NUDGE_DIRECTION_LIST = [
  NUDGE_DIRECTIONS.FORWARD,
  NUDGE_DIRECTIONS.BACK,
  NUDGE_DIRECTIONS.LEFT,
  NUDGE_DIRECTIONS.RIGHT,
  NUDGE_DIRECTIONS.UP,
  NUDGE_DIRECTIONS.DOWN,
];

export const NUDGE_DIRECTION_LABELS = {
  forward: "앞으로",
  back: "뒤로",
  left: "왼쪽",
  right: "오른쪽",
  up: "위로",
  down: "아래로",
};

export function isNudgeDirection(direction) {
  return NUDGE_DIRECTION_LIST.includes(direction);
}

export function nudgeDirectionLabel(direction) {
  return NUDGE_DIRECTION_LABELS[direction] || direction || "";
}

/** 보폭을 허용 목록(0.05·0.15·0.5m) 안으로 정규화 — 허용되지 않은 값은 기본 보폭으로 */
export function normalizeNudgeStep(meters = null) {
  const value = Number(meters);
  const found = NUDGE_CONFIG.steps.find((step) => Math.abs(step.meters - value) < 1e-9);
  return found ? found.meters : NUDGE_CONFIG.defaultStepMeters;
}

export function nudgeStepLabel(meters = null) {
  const value = normalizeNudgeStep(meters);
  const found = NUDGE_CONFIG.steps.find((step) => Math.abs(step.meters - value) < 1e-9);
  return found ? found.label : `${value}m`;
}

/**
 * 카메라 시선의 수평 성분 → 단위 전방·오른쪽 벡터.
 * 입력: {x, z} / {x, y, z} / [x, y, z] / null. 위·아래만 보거나 값이 없으면 기본 전방(-Z).
 * 오른쪽 = forward × up  →  forward (0,0,-1) 일 때 right (1,0,0)
 */
export function cameraHeadingBasis(forward = null) {
  const source = forward || {};
  const rawX = Array.isArray(source) ? source[0] : source.x;
  const rawZ = Array.isArray(source) ? source[2] : source.z;
  let fx = rawX === undefined || rawX === null ? 0 : Number(rawX);
  let fz = rawZ === undefined || rawZ === null ? -1 : Number(rawZ);
  if (!Number.isFinite(fx)) fx = 0;
  if (!Number.isFinite(fz)) fz = -1;
  const length = Math.hypot(fx, fz);
  if (!(length > 1e-6)) {
    fx = 0;
    fz = -1;
  } else {
    fx /= length;
    fz /= length;
  }
  return {
    forward: { x: fx, z: fz },
    right: { x: -fz, z: fx },
  };
}

/**
 * 방향키 하나 → [dx, dy, dz] 오프셋.
 * basis 는 cameraHeadingBasis() 결과({forward,right}) 또는 카메라 시선 벡터 — 후자면 여기서 계산한다.
 */
export function nudgeDelta(direction, basis = null, stepMeters = NUDGE_CONFIG.defaultStepMeters) {
  if (!isNudgeDirection(direction)) return null;
  const step = normalizeNudgeStep(stepMeters);
  const b = basis && basis.forward && basis.right ? basis : cameraHeadingBasis(basis);
  switch (direction) {
    case NUDGE_DIRECTIONS.FORWARD:
      return [b.forward.x * step, 0, b.forward.z * step];
    case NUDGE_DIRECTIONS.BACK:
      return [-b.forward.x * step, 0, -b.forward.z * step];
    case NUDGE_DIRECTIONS.RIGHT:
      return [b.right.x * step, 0, b.right.z * step];
    case NUDGE_DIRECTIONS.LEFT:
      return [-b.right.x * step, 0, -b.right.z * step];
    case NUDGE_DIRECTIONS.UP:
      return [0, step, 0];
    case NUDGE_DIRECTIONS.DOWN:
      return [0, -step, 0];
    default:
      return null;
  }
}

const clampNumber = (value, min, max) => Math.max(min, Math.min(max, value));

/** 중심 좌표에 델타 적용 — X/Z 는 장면 좌표 상한, Y 는 격자 높이 범위 안으로 제한한다 */
export function applyNudgeDelta(center, delta) {
  const c = Array.isArray(center) ? center : [0, 0, 0];
  const d = Array.isArray(delta) ? delta : [0, 0, 0];
  const limit = SCENE_CONFIG.maxCoordinateAbs;
  return [
    clampNumber((Number(c[0]) || 0) + (Number(d[0]) || 0), -limit, limit),
    clampNumber((Number(c[1]) || 0) + (Number(d[1]) || 0), GRID_CONFIG.minY, GRID_CONFIG.maxY),
    clampNumber((Number(c[2]) || 0) + (Number(d[2]) || 0), -limit, limit),
  ];
}
