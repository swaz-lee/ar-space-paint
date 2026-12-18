// [MODULE] src/core/pilot.js — 조종사(파일럿) 그리기 리그 (three 비의존 순수 계산)
//  0.23.0 — "내가 조종사가 된 느낌" 피드백에서 출발. 핸들(조향)·페달(스로틀)·고도로 공간을 주행하고,
//  기수 앞 붓끝으로 선을 남긴다. 상태는 실행 중에만 살아 있고 장면에는 저장하지 않는다.
//
//  좌표계: yaw 0 = -Z(화면 정면), yaw 증가 = 왼쪽으로 돈다(three 의 Y축 회전과 같은 방향).
//  heading 은 나침반 각도(0°=정면, 90°=오른쪽)로 HUD 에 보여 준다.

import { PILOT_CONFIG } from "../config.js";

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const approach = (current, target, maxStep) => {
  if (current < target) return Math.min(target, current + maxStep);
  if (current > target) return Math.max(target, current - maxStep);
  return target;
};

export function createPilotState(start = [0, 0, 0], { yaw = 0 } = {}) {
  return {
    position: [Number(start[0]) || 0, Number(start[1]) || 0, Number(start[2]) || 0],
    home: [Number(start[0]) || 0, Number(start[1]) || 0, Number(start[2]) || 0],
    yaw: Number(yaw) || 0,
    pitch: 0,
    speed: 0, // m/s (음수 = 후진)
    throttle: 0, // -1 ~ 1 (사용자 입력)
    steerX: 0, // -1(좌) ~ 1(우)
    steerY: 0, // -1(위) ~ 1(아래)
    steeringX: 0, // 부드럽게 따라가는 실제 조향값
    steeringY: 0,
    brake: false,
    drawing: false,
    distanceTravelled: 0,
    atBoundary: false,
  };
}

/**
 * 0.28.0 — 공간 실측 경계를 리그에 붙인다.
 * bounds: { shape:"rect", halfWidth, halfDepth, center:[x,z], radiusMeters } | null
 *  (null 이면 기존 원형 경계 boundsRadiusMeters)
 */
export function attachPilotBounds(state, bounds = null) {
  if (!state) return state;
  if (!bounds) {
    state.bounds = null;
    return state;
  }
  if (bounds.shape === "rect") {
    const center = Array.isArray(bounds.center) ? bounds.center : [state.home[0], state.home[2]];
    state.bounds = {
      shape: "rect",
      halfWidth: Math.max(0.5, Number(bounds.halfWidth) || 0.5),
      halfDepth: Math.max(0.5, Number(bounds.halfDepth) || 0.5),
      center: [Number(center[0]) || 0, Number(center[1]) || 0],
      radiusMeters: Number(bounds.radiusMeters) || Math.min(Number(bounds.halfWidth) || 0.5, Number(bounds.halfDepth) || 0.5),
    };
  } else {
    state.bounds = null;
  }
  return state;
}

/** 리그 경계 안내에 쓰는 반지름(가장 짧은 변의 절반) */
export function pilotBoundaryRadius(state, config = PILOT_CONFIG) {
  if (state && state.bounds && state.bounds.shape === "rect") return state.bounds.radiusMeters;
  return config.boundsRadiusMeters;
}

/** 속도·방향(도) HUD 한 줄 */
export function describePilot(state) {
  if (!state) return "파일럿 · 꺼짐";
  const speed = Math.abs(state.speed);
  const heading = headingDegrees(state);
  const altitude = state.position[1];
  return `${state.drawing ? "그리는 중" : "대기"} · ${speed.toFixed(2)}m/s · 방위 ${heading.toFixed(0)}° · 고도 ${altitude.toFixed(2)}m${
    state.brake ? " · 브레이크" : ""
  }`;
}

export function headingDegrees(state) {
  const deg = (-((Number(state?.yaw) || 0) * 180) / Math.PI) % 360;
  return (deg + 360) % 360;
}

/** 기수 방향 단위벡터 */
export function forwardVector(state) {
  const yaw = Number(state?.yaw) || 0;
  const pitch = Number(state?.pitch) || 0;
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

/** 붓끝 위치 — 기수 앞 distanceMeters(기본 1.0m) */
export function pilotTip(state, distanceMeters = PILOT_CONFIG.brushTipDistanceMeters) {
  if (!state) return null;
  const f = forwardVector(state);
  const d = Math.max(0.05, Number(distanceMeters) || PILOT_CONFIG.brushTipDistanceMeters);
  return [state.position[0] + f[0] * d, state.position[1] + f[1] * d, state.position[2] + f[2] * d];
}

export function setPilotSteer(state, x, y) {
  if (!state) return state;
  state.steerX = clamp(Number(x) || 0, -1, 1);
  state.steerY = clamp(Number(y) || 0, -1, 1);
  return state;
}

export function setPilotThrottle(state, value) {
  if (!state) return state;
  state.throttle = clamp(Number(value) || 0, -1, 1);
  return state;
}

export function setPilotBrake(state, on) {
  if (!state) return state;
  state.brake = Boolean(on);
  return state;
}

export function togglePilotDraw(state) {
  if (!state) return state;
  state.drawing = !state.drawing;
  return state;
}

export function setPilotDraw(state, on) {
  if (!state) return state;
  state.drawing = Boolean(on);
  return state;
}

/** 고도 보조 — 지금 높이를 기준으로 위/아래로 한 걸음 */
export function nudgePilotAltitude(state, direction, stepMeters = PILOT_CONFIG.altitudeStepMeters) {
  if (!state) return state;
  const step = (Number(stepMeters) || PILOT_CONFIG.altitudeStepMeters) * (direction < 0 ? -1 : 1);
  state.position[1] = clamp(state.position[1] + step, PILOT_CONFIG.minAltitudeMeters, PILOT_CONFIG.maxAltitudeMeters);
  return state;
}

export function resetPilot(state, { yaw = null } = {}) {
  if (!state) return state;
  state.position = [...state.home];
  state.speed = 0;
  state.throttle = 0;
  state.steerX = 0;
  state.steerY = 0;
  state.steeringX = 0;
  state.steeringY = 0;
  state.pitch = 0;
  state.brake = false;
  state.distanceTravelled = 0;
  if (yaw !== null && Number.isFinite(yaw)) state.yaw = yaw;
  return state;
}

/**
 * 한 프레임 진행 — 조향·스로틀·감속·충돌(경계)까지 반영한다.
 * 반환: state (같은 객체를 갱신)
 */
export function stepPilot(state, dtSeconds, config = PILOT_CONFIG) {
  if (!state) return state;
  const dt = Math.max(0, Math.min(config.maxFrameStepSeconds, Number(dtSeconds) || 0));
  if (dt <= 0) return state;

  // 1) 조향 — 입력은 부드럽게 따라가고, 손을 떼면 제자리로 돌아온다
  const followRate = config.steerSmoothingPerSecond;
  const returnRate = config.steerReturnPerSecond;
  state.steeringX = approach(
    state.steeringX,
    state.steerX,
    (Math.abs(state.steerX) > 0.02 ? followRate : returnRate) * dt
  );
  state.steeringY = approach(
    state.steeringY,
    state.steerY,
    (Math.abs(state.steerY) > 0.02 ? followRate : returnRate) * dt
  );

  state.yaw += state.steeringX * config.yawRateRadPerSec * dt;
  state.pitch = clamp(
    state.pitch - state.steeringY * config.pitchRateRadPerSec * dt,
    -config.maxPitchRad,
    config.maxPitchRad
  );

  // 2) 속도 — 스로틀 목표로 가속/감속, 브레이크는 더 빠르게 세운다
  const maxForward = config.defaultMaxSpeedMPS;
  const target =
    state.throttle >= 0 ? state.throttle * maxForward : state.throttle * maxForward * config.reverseRatio;
  let rate;
  if (state.brake) rate = config.brakeMPS2;
  else if (Math.abs(target) < 1e-3) rate = config.coastMPS2;
  else rate = config.accelerationMPS2;
  state.speed = approach(state.speed, state.brake ? 0 : target, rate * dt);
  if (Math.abs(state.speed) < 1e-3) state.speed = 0;

  // 3) 위치 — 기수 방향으로 전진/후진. 고도는 조향(피치)에 따라 함께 오르내린다
  const f = forwardVector(state);
  const step = state.speed * dt;
  const next = [
    state.position[0] + f[0] * step,
    state.position[1] + f[1] * step,
    state.position[2] + f[2] * step,
  ];
  next[1] = clamp(next[1], config.minAltitudeMeters, config.maxAltitudeMeters);
  state.atBoundary = false;
  const rect = state.bounds && state.bounds.shape === "rect" ? state.bounds : null;
  if (rect) {
    // 0.28.0 — 공간 실측 사각형 경계: 방 벽을 넘지 않고 각 축에서 멈춘다
    const cx = rect.center[0];
    const cz = rect.center[1];
    if (Math.abs(next[0] - cx) > rect.halfWidth) {
      next[0] = cx + Math.sign(next[0] - cx) * rect.halfWidth;
      state.atBoundary = true;
    }
    if (Math.abs(next[2] - cz) > rect.halfDepth) {
      next[2] = cz + Math.sign(next[2] - cz) * rect.halfDepth;
      state.atBoundary = true;
    }
    if (state.atBoundary) state.speed = 0;
  } else {
    const radius = Math.hypot(next[0] - state.home[0], next[2] - state.home[2]);
    if (radius > config.boundsRadiusMeters) {
      // 경계를 넘으면 수평 이동을 멈춘다(장면 밖으로 날아가 길을 잃지 않게)
      const k = config.boundsRadiusMeters / radius;
      next[0] = state.home[0] + (next[0] - state.home[0]) * k;
      next[2] = state.home[2] + (next[2] - state.home[2]) * k;
      state.speed = 0;
      state.atBoundary = true;
    }
  }
  state.distanceTravelled += Math.hypot(
    next[0] - state.position[0],
    next[1] - state.position[1],
    next[2] - state.position[2]
  );
  state.position = next;
  return state;
}

/** 카메라 자세(미리보기 주행) — 위치와 바라보는 점 */
export function pilotCameraPose(state, config = PILOT_CONFIG) {
  if (!state) return null;
  const f = forwardVector(state);
  const eye = [
    state.position[0],
    state.position[1] + config.eyeLiftMeters,
    state.position[2],
  ];
  return {
    position: eye,
    target: [eye[0] + f[0], eye[1] + f[1], eye[2] + f[2]],
  };
}

export function pilotSnapshot(state) {
  if (!state) return { active: false, drawing: false, speed: 0, heading: 0, altitude: 0, throttle: 0, brake: false, label: "파일럿 · 꺼짐" };
  return {
    active: true,
    drawing: Boolean(state.drawing),
    speed: Math.round(Math.abs(state.speed) * 100) / 100,
    atBoundary: Boolean(state.atBoundary),
    heading: Math.round(headingDegrees(state)),
    altitude: Math.round(state.position[1] * 100) / 100,
    throttle: Math.round(state.throttle * 100) / 100,
    brake: Boolean(state.brake),
    distance: Math.round(state.distanceTravelled * 10) / 10,
    boundaryRadius: Math.round(pilotBoundaryRadius(state) * 100) / 100,
    boundaryShape: state.bounds && state.bounds.shape === "rect" ? "rect" : "circle",
    label: describePilot(state),
  };
}
