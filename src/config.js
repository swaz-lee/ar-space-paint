// [MODULE] src/config.js — 앱/스키마 버전, 그리기 모드(폰 붓/표면/공중), 편집 탭(그리기/구역/개체), 구역·개체·이동·충돌 상수 정의

export const APP_VERSION = "0.5.0";
export const SCHEMA_VERSION = 1;

export const DRAW_MODES = {
  PHONE_BRUSH: "phoneBrush",
  SURFACE: "surface",
  AIR: "air",
};

// 상단 HUD 편집 탭 — 그리기(0.4.0 기능 유지) / 공간 구역 / 개체 제어
export const EDIT_MODES = {
  PAINT: "paint",
  ZONE: "zone",
  ENTITY: "entity",
};

export const AIR_DISTANCE_OPTIONS = [1.0, 1.5, 2.0];

export const DRAW_CONFIG = {
  defaultMode: DRAW_MODES.PHONE_BRUSH,
  defaultAirDistanceMeters: 1.5,
  phoneBrushDistanceMeters: 0.45,
  phoneBrushStrokeWidth: 0.01, // 폰 붓은 눈앞 0.45m라 기본(0.02m)보다 얇은 펜 굵기
  smoothingAlpha: 0.42, // 0.35 ~ 0.5 사이 지수이동평균(EMA) 계수
  maxSurfaceRayDistanceMeters: 8.0,
  previewYawSpeed: 2.2,
  previewPitchSpeed: 1.8,
  previewMaxPitch: 1.25,
};

export const XR_CONFIG = {
  sessionMode: "immersive-ar",
  requiredFeatures: ["hit-test"],
  optionalFeatures: ["dom-overlay"],
  referenceSpaceType: "local",
  viewerSpaceType: "viewer",
};

export const HIT_TEST_CONFIG = {
  reticleInnerRadius: 0.055,
  reticleOuterRadius: 0.08,
  reticleColor: 0x5ce1e6,
  reticleAirColor: 0xffb703,
  brushTipSphereRadius: 0.012,
  brushTipRingInnerRadius: 0.018,
  brushTipRingOuterRadius: 0.025,
  brushTipColor: 0x7cf29c,
  fallbackDistanceMeters: 1.5,
  fallbackFloorHeightMeters: -1.1,
};

export const STROKE_DEFAULTS = {
  minPointDistanceMeters: 0.01,
  minPointsForLine: 2,
  maxUndoSteps: 20,
  brush: {
    type: "solid",
    color: "#ff5a5f",
    width: 0.02,
    opacity: 1.0,
  },
};

// 간섭(충돌) 판정 공통 — 접촉면만 닿은 것은 겹침으로 보지 않는다
export const COLLISION_CONFIG = {
  epsilon: 0.002,
  maxPushAttempts: 8,
};

// 공간 구역(Zone) — 바닥에 세워 두는 반투명 바운딩 박스
export const ZONE_CONFIG = {
  defaultSize: [1.2, 1.4, 1.2], // [너비, 높이, 깊이] m — 기본 기둥(1.0m)이 여유 있게 들어가는 높이
  minSize: 0.4,
  maxSize: 4.0,
  resizeStepMeters: 0.2,
  floorOffsetMeters: 0.02, // 구역 바닥이 감지 평면에 살짝 떠 보이게
  placeDistanceMeters: 1.4, // 평면이 없을 때 카메라 정면 거리
  color: 0x59c3ff,
  selectedColor: 0x5ce1e6,
  warningColor: 0xff4d5e,
  fillOpacity: 0.1,
  selectedFillOpacity: 0.2,
  edgeOpacity: 0.85,
  labelPrefix: "구역",
};

// 개체(Entity) — 구역 안/공간에 배치하는 기본 3D 도형
export const ENTITY_CONFIG = {
  KINDS: {
    CUBE: "cube",
    SPHERE: "sphere",
    PILLAR: "pillar",
    PANEL: "panel",
  },
  labels: {
    cube: "큐브",
    sphere: "구체",
    pillar: "기둥",
    panel: "패널",
  },
  defaultSizes: {
    cube: [0.25, 0.25, 0.25],
    sphere: [0.25, 0.25, 0.25],
    pillar: [0.2, 1.0, 0.2],
    panel: [0.6, 0.4, 0.03],
  },
  colors: {
    cube: 0x6ea8ff,
    sphere: 0xffb703,
    pillar: 0xb07cff,
    panel: 0x7cf29c,
  },
  placeDistanceMeters: 1.2,
  placeLiftMeters: 0.02,
  zoneMarginMeters: 0.03, // 개체가 구역 벽에 닿지 않게 두는 여유
  scaleStep: 1.25,
  minScale: 0.25,
  maxScale: 4.0,
  selectedColor: 0x5ce1e6,
  warningColor: 0xff4d5e,
};

// 이동 규칙 — 개체에 지정하는 경로(왕복 / 벽면 / 기둥 나선)
export const MOTION_CONFIG = {
  TYPES: {
    POINT_TO_POINT: "pointToPoint",
    WALL_FOLLOW: "wallFollow",
    SPIRAL: "spiral",
  },
  pointSpeedMPS: 0.3,
  wallSpeedHz: 0.18, // 벽면 좌우 왕복 주기(초당)
  wallSpanMeters: 1.2,
  wallBobMeters: 0.18,
  wallOffsetMeters: 0.08, // 벽면에서 띄우는 거리
  spiralTurns: 2,
  spiralDurationSeconds: 14,
  spiralDefaultRadius: 0.45,
  spiralRiseMeters: 0.9,
  minDurationSeconds: 0.6,
  maxFrameStepSeconds: 0.1, // 프레임이 튈 때 이동이 순간이동하지 않게
};
