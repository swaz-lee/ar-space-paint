// [MODULE] src/render/stroke.js — EMA 스무딩(순수 함수 포함), THREE.Line + THREE.Points 굵기 보완 및 전체 지우기 관리

import * as THREE from "three";
import { SCHEMA_VERSION, DRAW_CONFIG, STROKE_DEFAULTS, BRUSH_CONFIG } from "../config.js";

// 점(Points)이 사각형으로 보이지 않도록 둥근 스프라이트 텍스처를 한 번만 만들어 공유한다.
// 브라우저에 canvas가 없는 헤드리스 환경에서는 false를 돌려주고 스프라이트 없이 진행한다.
let _roundSpriteTexture = null;
function getRoundSpriteTexture() {
  if (_roundSpriteTexture !== null) return _roundSpriteTexture;
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    _roundSpriteTexture = false;
    return _roundSpriteTexture;
  }
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
  if (!ctx || typeof ctx.createRadialGradient !== "function") {
    _roundSpriteTexture = false;
    return _roundSpriteTexture;
  }
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.72, "rgba(255,255,255,1)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  _roundSpriteTexture = texture;
  return _roundSpriteTexture;
}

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
    // 되돌리기 이력용 레코드 캐시 — 같은 획 객체는 같은 레코드를 재사용해 점 배열 복사를 막는다
    this._recordCache = new WeakMap();
  }

  resetSmoothingState() {
    this._lastSmoothedPoint = null;
    this._lastAcceptedPoint = null;
  }

  setSmoothingAlpha(alpha) {
    this.smoothingAlpha = alpha;
  }

  /** 선 하나를 그리는 Three.js 객체 묶음 생성(획 시작·장면 복원 공용) */
  _createStrokeScene(brush) {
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
    // 0.4.0: 둥근 스프라이트를 씌워 폰 붓(0.45m 근거리)에서도 점이 사각형으로 보이지 않게 함
    const sprite = getRoundSpriteTexture();
    const pointsMaterial = new THREE.PointsMaterial({
      color: new THREE.Color(brush.color),
      size: Math.max(0.014, brush.width * 1.15),
      transparent: true,
      opacity: brush.opacity,
      sizeAttenuation: true,
      map: sprite || null,
      alphaTest: sprite ? 0.03 : 0,
      depthWrite: false,
    });
    const points = new THREE.Points(geometry, pointsMaterial);
    points.frustumCulled = false;
    strokeGroup.add(points);

    // 네온(발광) 획 (0.20.0) — 같은 궤적에 넓고 흐린 가산 혼합 층을 겹쳐 빛나는 선을 만든다
    let haloLine = null;
    let haloLineMaterial = null;
    let haloPoints = null;
    let haloPointsMaterial = null;
    if (brush.style === "neon") {
      const neon = BRUSH_CONFIG.neon;
      haloLineMaterial = new THREE.LineBasicMaterial({
        color: new THREE.Color(brush.color),
        transparent: true,
        opacity: Math.min(1, brush.opacity * 0.55),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      haloLine = new THREE.Line(geometry, haloLineMaterial);
      haloLine.frustumCulled = false;
      strokeGroup.add(haloLine);
      haloPointsMaterial = new THREE.PointsMaterial({
        color: new THREE.Color(brush.color),
        size: Math.max(0.03, brush.width * neon.haloPointsScale),
        transparent: true,
        opacity: neon.haloOpacity,
        sizeAttenuation: true,
        map: sprite || null,
        alphaTest: sprite ? 0.03 : 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      haloPoints = new THREE.Points(geometry, haloPointsMaterial);
      haloPoints.frustumCulled = false;
      strokeGroup.add(haloPoints);
      // 가운데 심지는 밝게 — 빛의 코어
      lineMaterial.color = new THREE.Color(0xffffff).lerp(new THREE.Color(brush.color), 0.35);
      pointsMaterial.color = new THREE.Color(0xffffff).lerp(new THREE.Color(brush.color), 0.35);
    }

    return { strokeGroup, geometry, line, lineMaterial, points, pointsMaterial, haloLine, haloLineMaterial, haloPoints, haloPointsMaterial };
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

    const objects = this._createStrokeScene(brush);
    this.parentGroup.add(objects.strokeGroup);

    const localPoint = this.anchorManager.worldToLocal(firstSmoothed);
    this.activeStroke = {
      id: `s_${Date.now()}_${this.strokes.length + 1}`,
      brush,
      localPoints: [localPoint],
      worldPoints: [firstSmoothed.clone()],
      ...objects,
    };

    this._lastSmoothedPoint = firstSmoothed.clone();
    this._lastAcceptedPoint = firstSmoothed.clone();
    this.activeStroke.strokeGroup.userData.strokeId = this.activeStroke.id;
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

    // 빠른 카메라 이동으로 한 프레임에 크게 건너뛰면 점을 사이에 채워 선이 점선처럼 끊기지 않게 한다
    this._fillGapToPoint(smoothed);

    const localPoint = this.anchorManager.worldToLocal(smoothed);
    this.activeStroke.localPoints.push(localPoint);
    this.activeStroke.worldPoints.push(smoothed.clone());
    this._lastAcceptedPoint = smoothed.clone();

    this._syncGeometry(this.activeStroke);
    return true;
  }

  /**
   * 이전 점과 새 점 사이가 최소 간격보다 크게 벌어졌을 때 중간 점을 채운다.
   * (프레임 간 이동이 큰 빠른 획에서 끊긴 점선으로 보이지 않도록 하는 보간)
   */
  _fillGapToPoint(target) {
    const step = STROKE_DEFAULTS.minPointDistanceMeters;
    const gap = this._lastAcceptedPoint.distanceTo(target);
    if (gap <= step * 1.5) return;

    const segments = Math.min(32, Math.floor(gap / step));
    for (let i = 1; i < segments; i += 1) {
      const between = this._lastAcceptedPoint.clone().lerp(target, i / segments);
      this.activeStroke.localPoints.push(this.anchorManager.worldToLocal(between));
      this.activeStroke.worldPoints.push(between);
    }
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

  /** [되돌리기] — 마지막으로 완성된 획 1개를 지운다(그리는 중인 획은 먼저 끊는다) */
  removeLast() {
    this.resetSmoothingState();
    if (this.activeStroke) {
      this._disposeStrokeObject(this.activeStroke);
      this.activeStroke = null;
    }
    const last = this.strokes.pop();
    if (!last) return null;
    this._disposeStrokeObject(last);
    return last;
  }

  /** 지우개 — id 로 획 하나를 지운다 */
  removeById(id) {
    const index = this.strokes.findIndex((stroke) => stroke.id === id);
    if (index < 0) return null;
    const [removed] = this.strokes.splice(index, 1);
    this._disposeStrokeObject(removed);
    return removed;
  }

  /** raycast 결과(교차 객체)에서 획 id 찾기 */
  findStrokeGroup(object) {
    let node = object;
    let guard = 0;
    while (node && guard < 12) {
      if (node.userData && node.userData.strokeId) return { id: node.userData.strokeId, group: node };
      node = node.parent;
      guard += 1;
    }
    return null;
  }

  /**
   * 이력용 레코드 — 같은 획 객체는 한 번만 만들어 재사용한다(구조 공유).
   * 반환한 배열과 레코드 객체는 읽기 전용으로 다룬다.
   */
  exportStrokesCached() {
    return this.strokes.map((stroke) => {
      const cached = this._recordCache.get(stroke);
      if (cached) return cached;
      const record = {
        id: stroke.id,
        brush: { ...stroke.brush },
        points: stroke.localPoints.map((pt) =>
          Array.isArray(pt) ? [pt[0], pt[1], pt[2]] : [pt.x, pt.y, pt.z]
        ),
      };
      this._recordCache.set(stroke, record);
      return record;
    });
  }

  /** 저장용 — 완료된 선들의 로컬 좌표(localPoints)와 브러시만 돌려준다(Three 객체 제외) */
  exportStrokes() {
    return this.strokes.map((s) => ({
      id: s.id,
      brush: { ...s.brush },
      points: s.localPoints.map((pt) =>
        Array.isArray(pt) ? [pt[0], pt[1], pt[2]] : [pt.x, pt.y, pt.z]
      ),
    }));
  }

  /**
   * 장면 복원 — 현재 앵커 원점 기준 로컬 좌표 목록으로 선 객체를 다시 만든다(앵커는 건드리지 않음).
   * 반환값: 복원한 선 개수
   */
  restoreStrokes(list = []) {
    this.resetSmoothingState();
    if (this.activeStroke) {
      this._disposeStrokeObject(this.activeStroke);
      this.activeStroke = null;
    }
    for (const stroke of this.strokes) {
      this._disposeStrokeObject(stroke);
    }
    this.strokes = [];

    let restored = 0;
    for (const item of list || []) {
      const localPoints = (item.points || [])
        .filter((pt) => pt && (Array.isArray(pt) || typeof pt === "object"))
        .map((pt) => (Array.isArray(pt) ? [pt[0], pt[1], pt[2]] : [pt.x, pt.y, pt.z]))
        .filter((pt) => pt.every((v) => Number.isFinite(v)));
      if (localPoints.length < STROKE_DEFAULTS.minPointsForLine) continue;

      const brush = { ...STROKE_DEFAULTS.brush, ...(item.brush || {}) };
      const objects = this._createStrokeScene(brush);
      this.parentGroup.add(objects.strokeGroup);
      const worldPoints = localPoints.map((pt) => this.anchorManager.localToWorld(pt));
      const stroke = {
        id: item.id || `s_restored_${restored + 1}`,
        brush,
        localPoints,
        worldPoints,
        ...objects,
      };
      objects.strokeGroup.userData.strokeId = stroke.id;
      this._syncGeometry(stroke);
      this.strokes.push(stroke);
      restored += 1;
    }
    return restored;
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
    if (stroke.haloLineMaterial) {
      stroke.haloLineMaterial.dispose();
    }
    if (stroke.haloPointsMaterial) {
      stroke.haloPointsMaterial.dispose();
    }
  }
}