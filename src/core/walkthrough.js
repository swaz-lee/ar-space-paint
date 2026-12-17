// [MODULE] src/core/walkthrough.js — 1인칭 워크스루 시뮬레이터 (0.17.0): WebXR 없이 걸어 다니며 구역·반응을 체험
//  순수 계산 — 카메라 자세(위치·yaw·pitch)만 다룬다. 실제 카메라 적용은 컨트롤러가 한다.

import { WALK_CONFIG } from "../config.js";

export function createWalkState({ position = [0, WALK_CONFIG.eyeHeightMeters, 0], yaw = 0, pitch = 0 } = {}) {
  return {
    position: [Number(position[0]) || 0, Number(position[1]) || WALK_CONFIG.eyeHeightMeters, Number(position[2]) || 0],
    yaw: Number(yaw) || 0,
    pitch: Math.max(-WALK_CONFIG.maxPitchRad, Math.min(WALK_CONFIG.maxPitchRad, Number(pitch) || 0)),
    bobPhase: 0,
    distanceWalked: 0,
  };
}

/**
 * 한 프레임 걷기.
 * input: { forward, strafe, run, turn, lookDeltaX, lookDeltaY }
 * 반환: { position, yaw, pitch, bob, moved }
 */
export function stepWalk(state, input = {}, dt = 0, { bounds = WALK_CONFIG.boundsMeters } = {}) {
  const step = Math.max(0, Math.min(0.1, Number(dt) || 0));
  const forward = Math.max(-1, Math.min(1, Number(input.forward) || 0));
  const strafe = Math.max(-1, Math.min(1, Number(input.strafe) || 0));
  const turn = Math.max(-1, Math.min(1, Number(input.turn) || 0));
  const run = Boolean(input.run);
  const speed = run ? WALK_CONFIG.runSpeedMPS : WALK_CONFIG.walkSpeedMPS;

  let yaw = state.yaw - turn * WALK_CONFIG.turnSpeedRadPerSec * step;
  if (Number.isFinite(input.lookDeltaX)) yaw -= input.lookDeltaX * WALK_CONFIG.lookSensitivity;
  let pitch = state.pitch - (Number.isFinite(input.lookDeltaY) ? input.lookDeltaY * WALK_CONFIG.lookSensitivity : 0);
  pitch = Math.max(-WALK_CONFIG.maxPitchRad, Math.min(WALK_CONFIG.maxPitchRad, pitch));

  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // three.js 카메라 정면은 -z. yaw=0 이면 -z 로 걷는다.
  const dirX = -sin * forward + cos * strafe;
  const dirZ = -cos * forward - sin * strafe;
  const length = Math.hypot(dirX, dirZ);

  const position = [...state.position];
  let moved = 0;
  if (length > 1e-6) {
    const nx = dirX / Math.max(1, length);
    const nz = dirZ / Math.max(1, length);
    const distance = speed * step * Math.min(1, length);
    position[0] = Math.max(-bounds, Math.min(bounds, position[0] + nx * distance));
    position[2] = Math.max(-bounds, Math.min(bounds, position[2] + nz * distance));
    moved = Math.hypot(position[0] - state.position[0], position[2] - state.position[2]);
  }
  position[1] = WALK_CONFIG.eyeHeightMeters;

  const bobPhase = state.bobPhase + moved * (run ? 9 : 6);
  const bob = Math.sin(bobPhase) * WALK_CONFIG.headBobMeters * (moved > 1e-4 ? 1 : 0);

  return {
    position,
    yaw,
    pitch,
    bobPhase,
    bob,
    moved,
    distanceWalked: state.distanceWalked + moved,
  };
}

/** 카메라에 적용할 위치(눈높이 + 걸음 흔들림) */
export function walkCameraPosition(state) {
  return [state.position[0], WALK_CONFIG.eyeHeightMeters + (state.bob || 0), state.position[2]];
}

/** WASD·방향키 → 입력 상태 (키 이벤트의 code 문자열 기준) */
export function keysToWalkInput(keys = new Set()) {
  const has = (code) => keys.has(code);
  return {
    forward: (has("KeyW") || has("ArrowUp") ? 1 : 0) - (has("KeyS") || has("ArrowDown") ? 1 : 0),
    strafe: (has("KeyD") || has("ArrowRight") ? 1 : 0) - (has("KeyA") || has("ArrowLeft") ? 1 : 0),
    run: has("ShiftLeft") || has("ShiftRight"),
    turn: 0,
  };
}
