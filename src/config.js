// [MODULE] src/config.js — 앱/스키마 버전, 그리기 모드(폰 붓/표면/공중)·거리·스무딩·붓 상수 정의

export const APP_VERSION = "0.4.0";
export const SCHEMA_VERSION = 1;

export const DRAW_MODES = {
  PHONE_BRUSH: "phoneBrush",
  SURFACE: "surface",
  AIR: "air",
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