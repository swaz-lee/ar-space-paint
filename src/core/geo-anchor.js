// [MODULE] src/core/geo-anchor.js — GPS(위·경도·고도) + 방위를 '광역 힌트'로만 받아 로컬 기준점과 2중 보정하는 모듈
//  설계 원칙(제미나이 리뷰 반영):
//   - GPS 고도는 정밀 좌표가 아니다(오차 수 m~수십 m, null 가능). altitudeAccuracy 가 나쁘면 높이 보정에 쓰지 않는다.
//   - 1차 정합 기준은 로컬 앵커 원점 + 사용자가 맞춘 구역/오프셋이고, GPS 는 그 위의 보조 보정이다.
//   - 실내/권한 거부/GPS 없음에서는 기존 로컬 좌표를 덮어쓰지 않고 그대로 유지한다(동결).
//  이 파일은 three.js 없이 숫자·배열만 다룬다(테스트·재사용 용이).

import { GEO_CONFIG } from "../config.js";

export const EARTH_RADIUS_M = 6371008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

// ===================== 좌표 변환(순수 함수) =====================

/**
 * 위·경도·고도 → 기준점 기준 동/북/상(ENU) 미터.
 * 좁은 구역(수 km)에서 쓰는 평면 근사라 AR 한 공간 정합에는 충분하고, 계산이 가볍다.
 */
export function latLonAltToEnu(lat, lon, alt, reference) {
  const refLat = isFiniteNumber(reference?.lat) ? reference.lat : 0;
  const refLon = isFiniteNumber(reference?.lon) ? reference.lon : 0;
  const refAlt = isFiniteNumber(reference?.alt) ? reference.alt : 0;
  const north = (lat - refLat) * DEG_TO_RAD * EARTH_RADIUS_M;
  const east = (lon - refLon) * DEG_TO_RAD * EARTH_RADIUS_M * Math.cos(refLat * DEG_TO_RAD);
  const up = isFiniteNumber(alt) ? alt - refAlt : 0;
  return [east, north, up];
}

/** 동/북/상(ENU) 미터 → 위·경도·고도 */
export function enuToLatLonAlt(enu, reference) {
  const [east, north, up] = enu;
  const refLat = isFiniteNumber(reference?.lat) ? reference.lat : 0;
  const refLon = isFiniteNumber(reference?.lon) ? reference.lon : 0;
  const refAlt = isFiniteNumber(reference?.alt) ? reference.alt : 0;
  const lat = refLat + (north / EARTH_RADIUS_M) * RAD_TO_DEG;
  const cosLat = Math.cos(refLat * DEG_TO_RAD);
  const lon = refLon + (east / (EARTH_RADIUS_M * (Math.abs(cosLat) < 1e-6 ? 1e-6 : cosLat))) * RAD_TO_DEG;
  return { lat, lon, alt: refAlt + up };
}

/** 동/북/상 → 로컬 월드 좌표(북쪽 = -Z), yaw 는 로컬 월드의 회전 */
export function enuToWorld(enu, yawRad = 0) {
  const [east, north, up] = enu;
  const lx = east; // 동
  const ly = up; // 상
  const lz = -north; // 북쪽이 -Z
  const cos = Math.cos(yawRad);
  const sin = Math.sin(yawRad);
  return [lx * cos - lz * sin, ly, lx * sin + lz * cos];
}

/** 로컬 월드 좌표 → 동/북/상 */
export function worldToEnu(world, yawRad = 0) {
  const [wx, wy, wz] = world;
  const cos = Math.cos(-yawRad);
  const sin = Math.sin(-yawRad);
  const lx = wx * cos - wz * sin;
  const lz = wx * sin + wz * cos;
  return [lx, -lz, wy];
}

/** fix 를 받아도 되는지 — 정확도·고도 신뢰도 판정 */
export function fixQuality(fix, config = GEO_CONFIG) {
  if (!fix || !isFiniteNumber(fix.lat) || !isFiniteNumber(fix.lon)) {
    return { level: "none", weight: 0, horizontalErrorM: Infinity, verticalErrorM: Infinity, altitudeUsable: false };
  }
  const accuracy = isFiniteNumber(fix.accuracy) ? Math.max(0, fix.accuracy) : Infinity;
  let level = "none";
  let weight = config.weightUnusable;
  if (accuracy <= config.accuracyGoodM) {
    level = "good";
    weight = config.weightGood;
  } else if (accuracy <= config.accuracyFairM) {
    level = "fair";
    weight = config.weightFair;
  } else if (accuracy <= config.accuracyPoorM) {
    level = "poor";
    weight = config.weightPoor;
  }
  const verticalErrorM = isFiniteNumber(fix.altitudeAccuracy) ? fix.altitudeAccuracy : Infinity;
  const altitude = isFiniteNumber(fix.alt) ? fix.alt : fix.altitude;
  const altitudeUsable =
    isFiniteNumber(altitude) && isFiniteNumber(fix.altitudeAccuracy) && fix.altitudeAccuracy <= config.maxUsableAltitudeAccuracyM;
  return { level, weight, horizontalErrorM: accuracy, verticalErrorM, altitudeUsable, altitude: isFiniteNumber(altitude) ? altitude : null };
}

/**
 * 보정 벡터를 목표 쪽으로 부드럽게 옮긴다(EMA + 한 번에 움직이는 양 제한 + 누적 반경 제한).
 * 급격한 순간이동을 막는 것이 목적이다.
 */
export function blendCorrection(previous, target, weight, config = GEO_CONFIG) {
  const prev = Array.isArray(previous) ? previous : [0, 0, 0];
  const tgt = Array.isArray(target) ? target : [0, 0, 0];
  const w = clamp(Number(weight) || 0, 0, 1);
  if (w <= 0) return [prev[0] || 0, prev[1] || 0, prev[2] || 0];

  const smoothing = clamp(config.correctionSmoothing, 0.01, 1);
  const delta = [tgt[0] - prev[0], tgt[1] - prev[1], tgt[2] - prev[2]];
  const distance = Math.hypot(delta[0], delta[1], delta[2]);
  const maxStep = Math.max(0, config.maxCorrectionStepMeters);
  const factor = distance < 1e-9 ? 0 : Math.min(1, (maxStep * w) / distance) * smoothing;
  const next = [prev[0] + delta[0] * factor, prev[1] + delta[1] * factor, prev[2] + delta[2] * factor];

  const nextLength = Math.hypot(next[0], next[1], next[2]);
  const maxRadius = Math.max(0, config.maxCorrectionRadiusMeters);
  if (nextLength > maxRadius && nextLength > 1e-9) {
    const k = maxRadius / nextLength;
    return [next[0] * k, next[1] * k, next[2] * k];
  }
  return next;
}

export function snapshotLabel(status) {
  switch (status) {
    case "requesting":
      return "위치 권한 확인 중";
    case "active":
      return "GPS 보정 중";
    case "degraded":
      return "실내/신호 약함 · 로컬 유지";
    case "denied":
      return "권한 거부 · 수동 보정";
    case "unavailable":
      return "GPS 없음 · 수동 보정";
    case "simulated":
      return "시뮬레이션";
    default:
      return "꺼짐";
  }
}

/** HUD 에 그대로 쓰는 한 줄 요약 */
export function describeFix(fix, quality) {
  if (!fix || !isFiniteNumber(fix.lat)) return "위치 정보 없음";
  const lat = fix.lat.toFixed(6);
  const lon = fix.lon.toFixed(6);
  const acc = isFiniteNumber(fix.accuracy) ? `±${fix.accuracy.toFixed(1)}m` : "정확도 ?";
  const alt = quality && quality.altitudeUsable ? ` · 고도 ${(isFiniteNumber(fix.alt) ? fix.alt : fix.altitude).toFixed(1)}m(±${fix.altitudeAccuracy.toFixed(1)})` : " · 고도 미신뢰";
  return `${lat}, ${lon} ${acc}${alt}`;
}

// ===================== 상태 관리(센서 연결) =====================

export class GeoAnchorManager {
  constructor({ config = GEO_CONFIG, geolocation = null, now = () => Date.now() } = {}) {
    this.config = config;
    this.now = now;
    this.status = "off";
    this.simulated = false;
    this.fix = null;
    this.lastError = null;
    this.reference = null; // { lat, lon, alt, yawRad, arOrigin:[x,y,z] }
    this.manualOffset = [0, 0, 0];
    this.correction = [0, 0, 0];
    this.headingDeg = null;
    this._watchId = null;
    this._geolocation =
      geolocation ||
      (typeof navigator !== "undefined" && navigator.geolocation ? navigator.geolocation : null);
    this._onFix = () => {};
  }

  onFix(callback) {
    this._onFix = typeof callback === "function" ? callback : () => {};
  }

  /** 위치 권한을 요청하고 추적을 시작한다. 권한 거부/미지원이어도 앱은 계속 동작한다. */
  start() {
    if (this.status === "active" || this.status === "requesting") return this.status;
    if (!this._geolocation || typeof this._geolocation.watchPosition !== "function") {
      this.status = "unavailable";
      return this.status;
    }
    this.status = "requesting";
    try {
      this._watchId = this._geolocation.watchPosition(
        (position) => this.handlePosition(position),
        (error) => this.handleError(error),
        {
          enableHighAccuracy: true,
          maximumAge: this.config.watchMaximumAgeMs,
          timeout: this.config.watchTimeoutMs,
        }
      );
    } catch (err) {
      this.lastError = err?.message || "watchPosition failed";
      this.status = "unavailable";
    }
    return this.status;
  }

  stop() {
    if (this._watchId !== null && this._geolocation && typeof this._geolocation.clearWatch === "function") {
      try {
        this._geolocation.clearWatch(this._watchId);
      } catch (_) {}
    }
    this._watchId = null;
    this.simulated = false;
    this.status = "off";
    return this.status;
  }

  /** 브라우저 GeolocationPosition 을 우리 fix 모양으로 정리한다 */
  handlePosition(position) {
    const coords = position && position.coords ? position.coords : position;
    if (!coords) return null;
    const fix = {
      lat: Number(coords.latitude),
      lon: Number(coords.longitude),
      alt: isFiniteNumber(coords.altitude) ? coords.altitude : null,
      altitude: isFiniteNumber(coords.altitude) ? coords.altitude : null,
      accuracy: isFiniteNumber(coords.accuracy) ? coords.accuracy : null,
      altitudeAccuracy: isFiniteNumber(coords.altitudeAccuracy) ? coords.altitudeAccuracy : null,
      heading: isFiniteNumber(coords.heading) ? coords.heading : null,
      timestamp: isFiniteNumber(position?.timestamp) ? position.timestamp : this.now(),
    };
    if (!isFiniteNumber(fix.lat) || !isFiniteNumber(fix.lon)) return null;
    this.applyFix(fix);
    return fix;
  }

  handleError(error) {
    const code = error && error.code;
    this.lastError = (error && error.message) || "geolocation error";
    if (code === 1) this.status = "denied";
    else if (code === 2) this.status = "degraded";
    else if (code === 3) this.status = "degraded";
    else this.status = "unavailable";
    return this.status;
  }

  /** fix 를 저장하고 상태를 갱신한다(보정 계산은 reconcile 에서) */
  applyFix(fix) {
    this.fix = fix;
    const quality = fixQuality(fix, this.config);
    if (this.status === "requesting") this.status = "active";
    if (this.status === "active" || this.status === "simulated") {
      if (quality.weight <= 0) this.status = "degraded";
    }
    this._onFix(this.snapshot());
    return this.snapshot();
  }

  /**
   * 시뮬레이션 fix — 권한이 없거나 데스크톱/미리보기일 때도 2중 보정 흐름을 확인할 수 있게 한다.
   * 실제 GPS 가 아니므로 status 는 'simulated' 로 표시한다.
   */
  startSimulation({ reference = { lat: 37.55, lon: 127.1948, alt: 40 }, timeSeconds = 0 } = {}) {
    this.simulated = true;
    this.status = "simulated";
    const drift = this.config.simulatedDriftMeters;
    const phase = 2 * Math.PI * this.config.simulatedDriftHz * Math.max(0, Number(timeSeconds) || 0);
    const east = Math.sin(phase) * drift;
    const north = Math.cos(phase * 0.7) * drift;
    const base = latLonAltToEnu(reference.lat, reference.lon, reference.alt, reference);
    const moved = enuToLatLonAlt([base[0] + east, base[1] + north, base[2]], reference);
    this.handlePosition({
      coords: {
        latitude: moved.lat,
        longitude: moved.lon,
        altitude: moved.alt,
        accuracy: this.config.simulatedAccuracyM,
        altitudeAccuracy: this.config.simulatedAltitudeAccuracyM,
        heading: null,
      },
      timestamp: this.now(),
    });
    return this.fix;
  }

  /** 방위(나침반) 구독 — 있으면 기준 요를 자동으로 잡는다 */
  startHeading() {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return false;
    const handler = (event) => {
      const heading = isFiniteNumber(event.webkitCompassHeading)
        ? event.webkitCompassHeading
        : isFiniteNumber(event.alpha)
          ? 360 - event.alpha
          : null;
      if (isFiniteNumber(heading)) this.headingDeg = heading;
    };
    window.addEventListener("deviceorientationabsolute", handler);
    window.addEventListener("deviceorientation", handler);
    this._headingHandler = handler;
    return true;
  }

  stopHeading() {
    if (this._headingHandler && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("deviceorientationabsolute", this._headingHandler);
      window.removeEventListener("deviceorientation", this._headingHandler);
    }
    this._headingHandler = null;
  }

  /**
   * 기준점 잠금 — 지금의 GPS fix 를 절대 기준으로 삼고, 그 순간의 AR 월드 위치를 함께 기록한다.
   * AR 월드와 GPS 를 잇는 연결고리이므로, 기준점이 없으면 GPS 보정은 아무 일도 하지 않는다.
   */
  lockAnchor({ arPosition = [0, 0, 0], markerPosition = null, yawRad = null } = {}) {
    if (!this.fix) return null;
    const quality = fixQuality(this.fix, this.config);
    const useAlt = quality.altitudeUsable;
    const yaw = isFiniteNumber(yawRad)
      ? yawRad
      : this.headingDeg !== null
        ? -this.headingDeg * DEG_TO_RAD
        : this.reference?.yawRad || 0;
    const marker = markerPosition || arPosition;
    this.reference = {
      lat: this.fix.lat,
      lon: this.fix.lon,
      alt: useAlt ? this.fix.alt : this.reference?.alt ?? 0,
      yawRad: yaw,
      // arOrigin 은 '잠글 때의 기기(카메라) AR 위치' — GPS 이동량을 그대로 대응시키는 기준점
      arOrigin: [arPosition[0] || 0, arPosition[1] || 0, arPosition[2] || 0],
      // marker 는 화면에 그리는 기준점 표시 위치(보통 사용자가 짚은 바닥 지점)
      marker: [marker[0] || 0, marker[1] || 0, marker[2] || 0],
      altitudeUsed: useAlt,
      lockedAt: this.now(),
    };
    this.correction = [0, 0, 0];
    return this.reference;
  }

  /** 재보정 — 최신 fix 로 기준점을 다시 잡고 누적 보정을 비운다 */
  recalibrate(arPosition = null) {
    const origin = arPosition || this.reference?.arOrigin || [0, 0, 0];
    return this.lockAnchor({ arPosition: origin });
  }

  nudge(axis, deltaMeters) {
    const delta = Number(deltaMeters) || 0;
    const index = axis === "x" ? 0 : axis === "y" ? 1 : axis === "z" ? 2 : -1;
    if (index < 0) return this.manualOffset;
    const max = this.config.maxManualOffsetMeters;
    this.manualOffset = this.manualOffset.map((value, i) =>
      i === index ? clamp(value + delta, -max, max) : value
    );
    return this.manualOffset;
  }

  resetManual() {
    this.manualOffset = [0, 0, 0];
    return this.manualOffset;
  }

  /** 장면 복원 — 저장해 둔 GPS 기준점 힌트(월드 좌표로 되돌린 arOrigin/marker)와 수동 오프셋을 되살린다.
   *  실제 위치 fix 는 다시 들어오기 전까지는 비어 있으므로 상태는 꺼짐으로 둔다. */
  restoreHint({ reference = null, manualOffset = [0, 0, 0] } = {}) {
    this.correction = [0, 0, 0];
    this.manualOffset = (Array.isArray(manualOffset) ? manualOffset : [0, 0, 0]).map((v) =>
      isFiniteNumber(v) ? clamp(v, -this.config.maxManualOffsetMeters, this.config.maxManualOffsetMeters) : 0
    );
    if (reference && isFiniteNumber(reference.lat) && isFiniteNumber(reference.lon)) {
      const arOrigin = Array.isArray(reference.arOrigin) ? reference.arOrigin : [0, 0, 0];
      const marker = Array.isArray(reference.marker) ? reference.marker : arOrigin;
      this.reference = {
        lat: reference.lat,
        lon: reference.lon,
        alt: isFiniteNumber(reference.alt) ? reference.alt : 0,
        yawRad: isFiniteNumber(reference.yawRad) ? reference.yawRad : 0,
        arOrigin: [arOrigin[0], arOrigin[1], arOrigin[2]],
        marker: [marker[0], marker[1], marker[2]],
        altitudeUsed: Boolean(reference.altitudeUsed),
        lockedAt: this.now(),
      };
    } else {
      this.reference = null;
    }
    return this.reference;
  }

  clearRestored() {
    this.reference = null;
    this.correction = [0, 0, 0];
    this.manualOffset = [0, 0, 0];
    this.fix = null;
    this.simulated = false;
    this.status = "off";
  }

  /**
   * AR 추적 위치와 GPS 힌트를 비교해 '콘텐츠에 적용할 보정 벡터'를 부드럽게 갱신한다.
   *  delta  = gpsWorld - arPosition      (기기 기준점이 어긋난 양)
   *  target = -delta                      (그만큼 콘텐츠를 반대로 옮겨 맞춘다)
   *  correction = blend(correction → target)  (가중치=정확도, 한 번에 maxCorrectionStepMeters)
   * 정확도가 나쁘거나 실내면 가중치 0 → 보정을 '동결'하고 기존 로컬 좌표를 지킨다.
   */
  reconcile({ arPosition = [0, 0, 0] } = {}) {
    const result = {
      correction: [...this.correction],
      delta: [0, 0, 0],
      quality: fixQuality(this.fix, this.config),
      applied: false,
      status: this.status,
    };
    if (!this.reference || !this.fix) return result;

    const quality = result.quality;
    if (quality.weight <= 0) {
      this.status = "degraded";
      result.status = this.status;
      return result;
    }

    const enu = latLonAltToEnu(
      this.fix.lat,
      this.fix.lon,
      quality.altitudeUsable ? this.fix.alt : this.reference.alt,
      this.reference
    );
    if (!quality.altitudeUsable) enu[2] = 0; // 고도를 믿을 수 없으면 높이는 건드리지 않는다
    const gpsWorldOffset = enuToWorld(enu, this.reference.yawRad);
    const gpsWorld = [
      this.reference.arOrigin[0] + gpsWorldOffset[0],
      this.reference.arOrigin[1] + gpsWorldOffset[1],
      this.reference.arOrigin[2] + gpsWorldOffset[2],
    ];
    const delta = [gpsWorld[0] - arPosition[0], gpsWorld[1] - arPosition[1], gpsWorld[2] - arPosition[2]];
    const target = [-delta[0], -delta[1], -delta[2]];

    this.correction = blendCorrection(this.correction, target, quality.weight, this.config);
    if (this.status !== "simulated") this.status = "active";

    result.correction = [...this.correction];
    result.delta = delta;
    result.applied = true;
    result.status = this.status;
    return result;
  }

  /** 최종적으로 콘텐츠에 적용하는 오프셋 = GPS 보정 + 사용자가 맞춘 수동 오프셋 */
  effectiveOffset() {
    return [
      this.correction[0] + this.manualOffset[0],
      this.correction[1] + this.manualOffset[1],
      this.correction[2] + this.manualOffset[2],
    ];
  }

  snapshot() {
    const quality = fixQuality(this.fix, this.config);
    return {
      status: this.status,
      statusLabel: snapshotLabel(this.status),
      simulated: this.simulated,
      latitude: this.fix ? this.fix.lat : null,
      longitude: this.fix ? this.fix.lon : null,
      altitude: this.fix && isFiniteNumber(this.fix.alt) ? this.fix.alt : null,
      accuracyM: isFiniteNumber(this.fix?.accuracy) ? this.fix.accuracy : null,
      altitudeAccuracyM: isFiniteNumber(this.fix?.altitudeAccuracy) ? this.fix.altitudeAccuracy : null,
      qualityLevel: quality.level,
      altitudeUsable: quality.altitudeUsable,
      errorRadiusM: isFiniteNumber(quality.horizontalErrorM)
        ? Math.max(this.config.errorRingMinRadiusM, quality.horizontalErrorM)
        : null,
      correction: [...this.correction],
      correctionMeters: Math.hypot(this.correction[0], this.correction[1], this.correction[2]),
      manualOffset: [...this.manualOffset],
      hasReference: Boolean(this.reference),
      reference: this.reference
        ? {
            lat: this.reference.lat,
            lon: this.reference.lon,
            alt: this.reference.alt,
            yawRad: this.reference.yawRad,
            marker: [...(this.reference.marker || this.reference.arOrigin || [0, 0, 0])],
          }
        : null,
      headingDeg: this.headingDeg,
      error: this.lastError,
    };
  }
}
