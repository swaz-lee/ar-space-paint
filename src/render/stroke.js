// [MODULE] src/render/stroke.js — EMA 스무딩(순수 함수 포함), THREE.Line + THREE.Points 굵기 보완 및 전체 지우기 관리

import * as THREE from "three";
import { SCHEMA_VERSION, DRAW_CONFIG, STROKE_DEFAULTS } from "../config.js";

/**
 * 순수 계산 함수: 지수이동평균(EMA) 스무딩
 * - prevSmoothed가 없으면 rawPoint를 복제해 반환
 * - 그 외에는 prev + alpha * (raw - prev)
 */
export function smoothPointEMA(rawPoint, prevSmoothed, alpha = DRAW_CONFIG.smoothingAlpha) {
  if (!rawPoint) return null;
  const clampedAlpha = Math.max(0.05, Math.min(1.0, alpha));

  if (!prevSmoothed) {
    return rawPoint.clone();
  }

  return new THREE.Vector3(
    prevSmoothed.x + clampedAlpha * (rawPoint.x - prevSmoothed.x),
    prevSmoothed.y + clampedAlpha * (rawPoint.y - prevSmoothed.y),
    prevSmoothed.z + clampedAlpha * (rawPoint.z - prevSmoothed.z)
  );
}

export class StrokeManager {
  constructor(parentGroup, anchorManager, smoothingAlpha = DRAW_CONFIG.smoothingAlpha) {
    this.schemaVersion = SCHEMA_VERSION;
    this.parentGroup = parentGroup;
    this.anchorManager = anchorManager;
    this.smoothingAlpha = smoothingAlpha;

    this.strokes = [];
    this.activeStroke = null;
    this._lastSmoothedPoint = null;
    this._lastAcceptedPoint = null;
  }

  resetSmoothingState() {
    this._lastSmoothedPoint = null;
    this._lastAcceptedPoint = null;
  }

  setSmoothingAlpha(alpha) {
    this.smoothingAlpha = alpha;
  }

  beginStroke(rawWorldPoint, brushOverride = null) {
    if (!rawWorldPoint) return null;

    if (this.activeStroke) {
      this.endStroke();
    }

    // 새 획 시작 시 스무딩 상태 초기화 후 첫 점은 raw 그대로 사용
    this.resetSmoothingState();
    const firstSmoothed = smoothPointEMA(rawWorldPoint, null, this.smoothingAlpha);

    this.anchorManager.ensureOrigin(firstSmoothed, 0);

    const brush = {
      ...STROKE_DEFAULTS.brush,
      ...(brushOverride || {}),
    };

    const strokeGroup = new THREE.Group();
    strokeGroup.frustumCulled = false;

    const geometry = new THREE.BufferGeometry();

    const lineMaterial = new THREE.LineBasicMaterial({
      color: new THREE.Color(brush.color),
      linewidth: Math.max(1, Math.round(brush.width * 200)),
      transparent: brush.opacity < 1.0,
      opacity: brush.opacity,
    });
    const line = new THREE.Line(geometry, lineMaterial);
    line.frustumCulled = false;
    strokeGroup.add(line);

    // 기존 보완 유지: 같은 geometry를 PointsMaterial로 겹쳐 그려 폰에서 선 굵기 체감 강화
    const pointsMaterial = new THREE.PointsMaterial({
      color: new THREE.Color(brush.color),
      size: Math.max(0.014, brush.width * 1.15),
      transparent: brush.opacity < 1.0,
      opacity: brush.opacity,
      sizeAttenuation: true,
    });
    const points = new THREE.Points(geometry, pointsMaterial);
    points.frustumCulled = false;
    strokeGroup.add(points);

    this.parentGroup.add(strokeGroup);

    const localPoint = this.anchorManager.worldToLocal(firstSmoothed);
    this.activeStroke = {
      id: `s_${Date.now()}_${this.strokes.length + 1}`,
      brush,
      localPoints: [localPoint],
      worldPoints: [firstSmoothed.clone()],
      strokeGroup,
      line,
      points,
      geometry,
      lineMaterial,
      pointsMaterial,
    };

    this._lastSmoothedPoint = firstSmoothed.clone();
    this._lastAcceptedPoint = firstSmoothed.clone();
    this._syncGeometry(this.activeStroke);

    return firstSmoothed.clone();
  }

  appendPoint(rawWorldPoint) {
    if (!this.activeStroke || !rawWorldPoint) return false;

    const smoothed = smoothPointEMA(rawWorldPoint, this._lastSmoothedPoint, this.smoothingAlpha);
    this._lastSmoothedPoint = smoothed.clone();

    // 너무 가까운 점 버리기(minPointDistanceMeters)는 스무딩 후 좌표 기준으로 판정
    if (
      this._lastAcceptedPoint &&
      smoothed.distanceTo(this._lastAcceptedPoint) < STROKE_DEFAULTS.minPointDistanceMeters
    ) {
      return false;
    }

    const localPoint = this.anchorManager.worldToLocal(smoothed);
    this.activeStroke.localPoints.push(localPoint);
    this.activeStroke.worldPoints.push(smoothed.clone());
    this._lastAcceptedPoint = smoothed.clone();

    this._syncGeometry(this.activeStroke);
    return true;
  }

  endStroke() {
    this.resetSmoothingState();
    if (!this.activeStroke) return null;

    const finished = this.activeStroke;
    this.activeStroke = null;

    if (finished.worldPoints.length < STROKE_DEFAULTS.minPointsForLine) {
      this._disposeStrokeObject(finished);
      return null;
    }

    this.strokes.push(finished);
    return finished;
  }

  clearAll() {
    this.resetSmoothingState();

    if (this.activeStroke) {
      this._disposeStrokeObject(this.activeStroke);
      this.activeStroke = null;
    }

    for (const stroke of this.strokes) {
      this._disposeStrokeObject(stroke);
    }
    this.strokes = [];
    this.anchorManager.reset();
  }

  getStrokeCount() {
    return this.strokes.length + (this.activeStroke ? 1 : 0);
  }

  _syncGeometry(stroke) {
    const positions = new Float32Array(stroke.worldPoints.length * 3);
    for (let i = 0; i < stroke.worldPoints.length; i += 1) {
      const p = stroke.worldPoints[i];
      positions[i * 3] = p.x;
      positions[i * 3 + 1] = p.y;
      positions[i * 3 + 2] = p.z;
    }
    stroke.geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    stroke.geometry.computeBoundingSphere();
  }

  _disposeStrokeObject(stroke) {
    if (stroke.strokeGroup && stroke.strokeGroup.parent) {
      stroke.strokeGroup.parent.remove(stroke.strokeGroup);
    }
    if (stroke.geometry) {
      stroke.geometry.dispose();
    }
    if (stroke.lineMaterial) {
      stroke.lineMaterial.dispose();
    }
    if (stroke.pointsMaterial) {
      stroke.pointsMaterial.dispose();
    }
  }
}