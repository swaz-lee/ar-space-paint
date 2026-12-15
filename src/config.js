// [MODULE] src/config.js — 앱/스키마 버전 및 1단계 MVP 기본 상수 정의

export const APP_VERSION = "0.2.1";
export const SCHEMA_VERSION = 1;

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
  reticleFallbackColor: 0xffb703,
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