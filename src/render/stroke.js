// [MODULE] src/render/stroke.js — 3D 점 배열을 THREE.Line으로 생성·갱신 및 전체 지우기/리소스 해제

import * as THREE from "three";
import { SCHEMA_VERSION, STROKE_DEFAULTS } from "../config.js";

export class StrokeManager {
  constructor(parentGroup, anchorManager) {
    this.schemaVersion = SCHEMA_VERSION;
    this.parentGroup = parentGroup;
    this.anchorManager = anchorManager;

    this.strokes = [];
    this.activeStroke = null;
    this._lastWorldPoint = null;
  }

  beginStroke(worldPoint, brushOverride = null) {
    if (!worldPoint) return;

    if (this.activeStroke) {
      this.endStroke();
    }

    this.anchorManager.ensureOrigin(worldPoint, 0);

    const brush = {
      ...STROKE_DEFAULTS.brush,
      ...(brushOverride || {}),
    };

    const geometry = new THREE.BufferGeometry();
    const material = new THREE.LineBasicMaterial({
      color: new THREE.Color(brush.color),
      linewidth: Math.max(1, Math.round(brush.width * 200)),
      transparent: brush.opacity < 1.0,
      opacity: brush.opacity,
    });

    const line = new THREE.Line(geometry, material);
    line.frustumCulled = false;
    this.parentGroup.add(line);

    // WebGL은 LineBasicMaterial의 linewidth를 무시하므로(항상 1px),
    // 같은 geometry를 점(Points)으로도 그려 실제 붓 굵기가 보이게 한다.
    const dotMaterial = new THREE.PointsMaterial({
      color: new THREE.Color(brush.color),
      size: Math.max(brush.width, 0.005),
      sizeAttenuation: true,
      transparent: brush.opacity < 1.0,
      opacity: brush.opacity,
    });
    const dots = new THREE.Points(geometry, dotMaterial);
    dots.frustumCulled = false;
    this.parentGroup.add(dots);

    const localPoint = this.anchorManager.worldToLocal(worldPoint);
    this.activeStroke = {
      id: `s_${Date.now()}_${this.strokes.length + 1}`,
      brush,
      localPoints: [localPoint],
      worldPoints: [worldPoint.clone()],
      line,
      dots,
      geometry,
      material,
      dotMaterial,
    };

    this._lastWorldPoint = worldPoint.clone();
    this._syncLineGeometry(this.activeStroke);
  }

  appendPoint(worldPoint) {
    if (!this.activeStroke || !worldPoint) return false;

    if (
      this._lastWorldPoint &&
      worldPoint.distanceTo(this._lastWorldPoint) < STROKE_DEFAULTS.minPointDistanceMeters
    ) {
      return false;
    }

    const localPoint = this.anchorManager.worldToLocal(worldPoint);
    this.activeStroke.localPoints.push(localPoint);
    this.activeStroke.worldPoints.push(worldPoint.clone());
    this._lastWorldPoint = worldPoint.clone();

    this._syncLineGeometry(this.activeStroke);
    return true;
  }

  endStroke() {
    if (!this.activeStroke) return null;

    const finished = this.activeStroke;
    this.activeStroke = null;
    this._lastWorldPoint = null;

    if (finished.worldPoints.length < STROKE_DEFAULTS.minPointsForLine) {
      this._disposeStrokeObject(finished);
      return null;
    }

    this.strokes.push(finished);
    return finished;
  }

  clearAll() {
    if (this.activeStroke) {
      this._disposeStrokeObject(this.activeStroke);
      this.activeStroke = null;
      this._lastWorldPoint = null;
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

  _syncLineGeometry(stroke) {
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
    if (stroke.line && stroke.line.parent) {
      stroke.line.parent.remove(stroke.line);
    }
    if (stroke.dots && stroke.dots.parent) {
      stroke.dots.parent.remove(stroke.dots);
    }
    if (stroke.geometry) {
      stroke.geometry.dispose();
    }
    if (stroke.material) {
      stroke.material.dispose();
    }
    if (stroke.dotMaterial) {
      stroke.dotMaterial.dispose();
    }
  }
}