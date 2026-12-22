// [MODULE] src/render/stroke.js — EMA 스무딩(순수 함수 포함), THREE.Line + THREE.Points 굵기 보완 및 전체 지우기 관리
//  0.25.0 — S펜 필압 프로필(brush.pressureProfile)이 있는 획은 점마다 크기가 다른 셰이더 점으로 그려
//  누르는 세기에 따라 선 굵기·네온 광채가 실시간으로 변한다.

import * as THREE from "three";
import { SCHEMA_VERSION, DRAW_CONFIG, STROKE_DEFAULTS, BRUSH_CONFIG, PEN_CONFIG } from "../config.js";
import { pressureWidthScale } from "../core/pen.js";

const clamp01 = (value) => Math.max(0, Math.min(1, Number.isFinite(Number(value)) ? Number(value) : 0.5));

/** 필압 점 셰이더 재질 — aSize(미터) 를 원근 크기로 바꾸고 둥근 점을 그린다 */
function createPressurePointsMaterial({ color, opacity, halo = false }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uScale: { value: halo ? 760 : 480 },
      uHalo: { value: halo ? 1 : 0 },
    },
    vertexShader: `
      attribute float aSize;
      uniform float uScale;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = max(1.0, aSize * uScale / max(0.05, -mv.z));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uHalo;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float edge = mix(0.28, 0.0, step(0.5, uHalo));
        float a = smoothstep(0.5, edge, d);
        gl_FragColor = vec4(uColor, uOpacity * a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: halo ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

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
        const usesPressure = brush.pen === true || Array.isArray(brush.pressureProfile);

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
    let points = null;
    let pointsMaterial = null;
    let pressurePointsMaterial = null;
    let pressurePoints = null;
    if (usesPressure) {
      // 0.25.0 — S펜 필압: 점마다 크기가 다른 셰이더 점이 선 굵기를 만든다
      pressurePointsMaterial = createPressurePointsMaterial({ color: brush.color, opacity: brush.opacity });
      pressurePoints = new THREE.Points(geometry, pressurePointsMaterial);
      pressurePoints.frustumCulled = false;
      strokeGroup.add(pressurePoints);
    } else {
      pointsMaterial = new THREE.PointsMaterial({
        color: new THREE.Color(brush.color),
        size: Math.max(0.014, brush.width * 1.15),
        transparent: true,
        opacity: brush.opacity,
        sizeAttenuation: true,
        map: sprite || null,
        alphaTest: sprite ? 0.03 : 0,
        depthWrite: false,
      });
      const pointsMesh = new THREE.Points(geometry, pointsMaterial);
      pointsMesh.frustumCulled = false;
      strokeGroup.add(pointsMesh);
      points = pointsMesh;
    }

    // 네온(발광) 획 (0.20.0) — 같은 궤적에 넓고 흐린 가산 혼합 층을 겹쳐 빛나는 선을 만든다
    let haloLine = null;
    let haloLineMaterial = null;
    let haloPoints = null;
    let haloPointsMaterial = null;
    let pressureHaloMaterial = null;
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
      if (usesPressure) {
        // S펜 네온: 누르는 세기에 따라 광채 크기와 밝기가 변한다
        pressureHaloMaterial = createPressurePointsMaterial({ color: brush.color, opacity: Math.min(1, neon.haloOpacity + 0.25), halo: true });
        haloPoints = new THREE.Points(geometry, pressureHaloMaterial);
        haloPoints.frustumCulled = false;
        strokeGroup.add(haloPoints);
      } else {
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
      }
      // 가운데 심지는 밝게 — 빛의 코어
      lineMaterial.color = new THREE.Color(0xffffff).lerp(new THREE.Color(brush.color), 0.35);
      if (pointsMaterial) pointsMaterial.color = new THREE.Color(0xffffff).lerp(new THREE.Color(brush.color), 0.35);
      if (pressurePointsMaterial && pressurePointsMaterial.uniforms && pressurePointsMaterial.uniforms.uColor) {
        pressurePointsMaterial.uniforms.uColor.value = new THREE.Color(0xffffff).lerp(new THREE.Color(brush.color), 0.35);
      }
    }

    return {
      strokeGroup,
      geometry,
      line,
      lineMaterial,
      points,
      pointsMaterial,
      pressurePoints,
      pressurePointsMaterial,
      pressureHaloMaterial,
      haloLine,
      haloLineMaterial,
      haloPoints,
      haloPointsMaterial,
      usesPressure,
    };
  }

  beginStroke(rawWorldPoint, brushOverride = null, strength = null) {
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
    // 0.25.0 — S펜 획: 점마다 필압(0~1)을 brush.pressureProfile 에 쌓는다(저장·복원 포함)
    const usesPressure = brush.pen === true || Array.isArray(brush.pressureProfile);
    if (usesPressure) {
      brush.pen = true;
      const first = clamp01(strength !== null && strength !== undefined ? strength : 0.5);
      brush.pressureProfile = [first];
    }

    const objects = this._createStrokeScene(brush);
    this.parentGroup.add(objects.strokeGroup);

    const localPoint = this.anchorManager.worldToLocal(firstSmoothed);
    this.activeStroke = {
      id: `s_${Date.now()}_${this.strokes.length + 1}`,
      brush,
      localPoints: [localPoint],
      worldPoints: [firstSmoothed.clone()],
      pressures: usesPressure ? [clamp01(brush.pressureProfile[0])] : null,
      ...objects,
    };

    this._lastSmoothedPoint = firstSmoothed.clone();
    this._lastAcceptedPoint = firstSmoothed.clone();
    this.activeStroke.strokeGroup.userData.strokeId = this.activeStroke.id;
    this._syncGeometry(this.activeStroke);

    return firstSmoothed.clone();
  }

  appendPoint(rawWorldPoint, strength = null) {
    if (!this.activeStroke || !rawWorldPoint) return false;

    const smoothed = smoothPointEMA(rawWorldPoint, this._lastSmoothedPoint, this.smoothingAlpha);
    this._lastSmoothedPoint = smoothed.clone();

    // 너무 가까운 점 버리기(minPointDistanceMeters)는 스무딩 후 좌표 기준으로 판정
    if (
      this._lastAcceptedPoint &&
      smoothed.distanceTo(this._lastAcceptedPoint) < STROKE_DEFAULTS.minPointDistanceMeters
    ) {
      // 버려지는 점의 필압은 마지막 점 필압에 남겨 둔다(굵기 변화가 끊기지 않게)
      if (this.activeStroke.pressures && strength !== null && strength !== undefined) {
        this._pendingStrength = clamp01(strength);
      }
      return false;
    }

    // 빠른 카메라 이동으로 한 프레임에 크게 건너뛰면 점을 사이에 채워 선이 점선처럼 끊기지 않게 한다
    this._fillGapToPoint(smoothed, strength);

    const localPoint = this.anchorManager.worldToLocal(smoothed);
    this.activeStroke.localPoints.push(localPoint);
    this.activeStroke.worldPoints.push(smoothed.clone());
    if (this.activeStroke.pressures) {
      const last = this.activeStroke.pressures[this.activeStroke.pressures.length - 1] ?? 0.5;
      const value = clamp01(strength !== null && strength !== undefined ? strength : last);
      this.activeStroke.pressures.push(value);
      if (Array.isArray(this.activeStroke.brush.pressureProfile)) {
        this.activeStroke.brush.pressureProfile.push(value);
      }
    }
    this._lastAcceptedPoint = smoothed.clone();

    this._syncGeometry(this.activeStroke);
    return true;
  }

  /**
   * 이전 점과 새 점 사이가 최소 간격보다 크게 벌어졌을 때 중간 점을 채운다.
   * (프레임 간 이동이 큰 빠른 획에서 끊긴 점선으로 보이지 않도록 하는 보간)
   */
  _fillGapToPoint(target, strength = null) {
    const step = STROKE_DEFAULTS.minPointDistanceMeters;
    const gap = this._lastAcceptedPoint.distanceTo(target);
    if (gap <= step * 1.5) return;

    const segments = Math.min(32, Math.floor(gap / step));
    for (let i = 1; i < segments; i += 1) {
      const between = this._lastAcceptedPoint.clone().lerp(target, i / segments);
      this.activeStroke.localPoints.push(this.anchorManager.worldToLocal(between));
      this.activeStroke.worldPoints.push(between);
      if (this.activeStroke.pressures) {
        const last = this.activeStroke.pressures[this.activeStroke.pressures.length - 1] ?? 0.5;
        const value = clamp01(strength !== null && strength !== undefined ? strength : last);
        this.activeStroke.pressures.push(value);
        if (Array.isArray(this.activeStroke.brush.pressureProfile)) this.activeStroke.brush.pressureProfile.push(value);
      }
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
        brush: {
          ...stroke.brush,
          ...(Array.isArray(stroke.brush.pressureProfile) ? { pressureProfile: [...stroke.brush.pressureProfile] } : {}),
        },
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
      brush: {
        ...s.brush,
        ...(Array.isArray(s.brush.pressureProfile) ? { pressureProfile: [...s.brush.pressureProfile] } : {}),
      },
      points: s.localPoints.map((pt) =>
        Array.isArray(pt) ? [pt[0], pt[1], pt[2]] : [pt.x, pt.y, pt.z]
      ),
    }));
  }

  /**
   * 저장 레코드 하나로 획 하나를 만들어 목록의 index 자리에 끼워 넣는다(0.36.0).
   * 장면 복원·되돌리기·다시 실행이 모두 이 하나의 경로를 쓴다.
   */
  _addStrokeFromRecord(item, index = null) {
    const localPoints = (item.points || [])
      .filter((pt) => pt && (Array.isArray(pt) || typeof pt === "object"))
      .map((pt) => (Array.isArray(pt) ? [pt[0], pt[1], pt[2]] : [pt.x, pt.y, pt.z]))
      .filter((pt) => pt.every((v) => Number.isFinite(v)));
    if (localPoints.length < STROKE_DEFAULTS.minPointsForLine) return null;

    const brush = { ...STROKE_DEFAULTS.brush, ...(item.brush || {}) };
    if (Array.isArray(brush.pressureProfile)) brush.pressureProfile = brush.pressureProfile.map(clamp01);
    const objects = this._createStrokeScene(brush);
    this.parentGroup.add(objects.strokeGroup);
    const worldPoints = localPoints.map((pt) => this.anchorManager.localToWorld(pt));
    const pressures = objects.usesPressure
      ? localPoints.map((_, i) => {
          const profile = brush.pressureProfile || [];
          if (i < profile.length) return clamp01(profile[i]);
          return profile.length ? clamp01(profile[profile.length - 1]) : 0.5;
        })
      : null;
    const stroke = {
      id: item.id || `s_restored_${this.strokes.length + 1}`,
      brush,
      localPoints,
      worldPoints,
      pressures,
      ...objects,
    };
    objects.strokeGroup.userData.strokeId = stroke.id;
    this._syncGeometry(stroke);
    if (Number.isInteger(index) && index >= 0 && index < this.strokes.length) this.strokes.splice(index, 0, stroke);
    else this.strokes.push(stroke);
    return stroke;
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
      if (this._addStrokeFromRecord(item)) restored += 1;
    }
    return restored;
  }

  /** 0.36.0 — 이력 되돌리기/다시 실행: 완성된 획 하나만 되살린다(다른 획·화면은 건드리지 않음) */
  addRecord(item, index = null) {
    if (!item) return null;
    if (this.strokes.some((stroke) => stroke.id === item.id)) return null;
    return this._addStrokeFromRecord(item, index);
  }

  _syncGeometry(stroke) {
    const count = stroke.worldPoints.length;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const p = stroke.worldPoints[i];
      positions[i * 3] = p.x;
      positions[i * 3 + 1] = p.y;
      positions[i * 3 + 2] = p.z;
    }
    stroke.geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    // 0.25.0 — 필압 점 크기(미터): 점마다 pressureWidthScale 로 굵기를 바꾼다
    if (stroke.usesPressure) {
      const sizes = new Float32Array(count);
      const baseWidth = Math.max(0.004, Number(stroke.brush.width) || STROKE_DEFAULTS.brush.width);
      const pressures = stroke.pressures || [];
      const last = pressures.length ? pressures[pressures.length - 1] : 0.5;
      const neonFactor = stroke.brush.style === "neon" ? 0.92 : 1.15;
      for (let i = 0; i < count; i += 1) {
        const value = i < pressures.length ? pressures[i] : last;
        sizes[i] = baseWidth * neonFactor * pressureWidthScale(value, PEN_CONFIG);
      }
      stroke.geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    }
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
    if (stroke.pressurePointsMaterial) {
      stroke.pressurePointsMaterial.dispose();
    }
    if (stroke.pressureHaloMaterial) {
      stroke.pressureHaloMaterial.dispose();
    }
    if (stroke.haloLineMaterial) {
      stroke.haloLineMaterial.dispose();
    }
    if (stroke.haloPointsMaterial) {
      stroke.haloPointsMaterial.dispose();
    }
  }
}