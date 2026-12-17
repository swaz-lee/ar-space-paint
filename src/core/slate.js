// [MODULE] src/core/slate.js — 공간 가상 스케치판(Sketch Slate)의 순수 계산·상태(카메라 자세로 판 세우기, 따라오기/고정, 광선↔판 교점과 경계 판정, 배치 되돌리기) — three 비의존

import { SLATE_CONFIG } from "../config.js";

const EPS = 1e-6;

function isVec3(value) {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((component) => Number.isFinite(component))
  );
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function add3(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub3(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale3(a, k) {
  return [a[0] * k, a[1] * k, a[2] * k];
}

function length3(a) {
  return Math.hypot(a[0], a[1], a[2]);
}

function normalize3(a) {
  const len = length3(a);
  if (!(len > EPS)) return null;
  return [a[0] / len, a[1] / len, a[2] / len];
}

function lerp3(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/**
 * 카메라 자세로 판의 직교 기저를 만든다.
 * - position: 카메라 위치 + 정면 * distance
 * - normal: 카메라를 향하는 법선(-forward) → 판이 카메라를 마주 본다
 * - up: 월드 위쪽을 정면에 직교화 → 폰을 살짝 기울여도 판이 같이 돌아가지 않아 손떨림이 굳지 않는다
 */
export function buildSlateBasis({
  position,
  forward,
  distance = SLATE_CONFIG.defaultDistanceMeters,
  width = SLATE_CONFIG.defaultWidthMeters,
  height = SLATE_CONFIG.defaultHeightMeters,
} = {}) {
  if (!isVec3(position) || !isVec3(forward)) return null;
  const forwardDir = normalize3(forward);
  if (!forwardDir) return null;

  const dist = Number.isFinite(distance) && distance > 0 ? distance : SLATE_CONFIG.defaultDistanceMeters;
  const upReference = Math.abs(forwardDir[1]) > 0.98 ? [0, 0, -1] : [0, 1, 0];
  const right = normalize3(cross3(forwardDir, upReference));
  if (!right) return null;
  const up = normalize3(cross3(right, forwardDir));
  if (!up) return null;
  const normal = normalize3([-forwardDir[0], -forwardDir[1], -forwardDir[2]]);

  return {
    position: add3(position, scale3(forwardDir, dist)),
    right,
    up,
    normal,
    width: Number.isFinite(width) && width > 0 ? width : SLATE_CONFIG.defaultWidthMeters,
    height: Number.isFinite(height) && height > 0 ? height : SLATE_CONFIG.defaultHeightMeters,
    distance: dist,
  };
}

/**
 * 광선(origin + direction)과 판 평면의 교점.
 * 경계를 벗어나면 클램프하지 않고 inside:false 로 돌려준다(테두리를 따라 그어지는 인위적 직선 방지).
 *   - PARALLEL_RAY: 광선이 판과 거의 평행
 *   - BEHIND_OR_FAR: 교점이 카메라 뒤이거나 너무 멀다
 *   - OUT_OF_BOUNDS: 평면은 맞았지만 판 사각형 밖
 */
export function intersectSlatePlane(origin, direction, slate) {
  if (!isVec3(origin) || !isVec3(direction) || !slate || !isVec3(slate.position)) {
    return { inside: false, point: null, u: 0, v: 0, t: 0, reason: "NO_SLATE" };
  }
  const denom = dot3(direction, slate.normal);
  if (Math.abs(denom) < SLATE_CONFIG.parallelEpsilon) {
    return { inside: false, point: null, u: 0, v: 0, t: 0, reason: "PARALLEL_RAY" };
  }
  const t = dot3(sub3(slate.position, origin), slate.normal) / denom;
  if (
    !Number.isFinite(t) ||
    t <= SLATE_CONFIG.minRayDistanceMeters ||
    t > SLATE_CONFIG.maxRayDistanceMeters
  ) {
    return { inside: false, point: null, u: 0, v: 0, t: 0, reason: "BEHIND_OR_FAR" };
  }
  const hit = add3(origin, scale3(direction, t));
  const delta = sub3(hit, slate.position);
  const u = dot3(delta, slate.right);
  const v = dot3(delta, slate.up);
  const halfWidth = slate.width * 0.5;
  const halfHeight = slate.height * 0.5;
  const inside = Math.abs(u) <= halfWidth + EPS && Math.abs(v) <= halfHeight + EPS;
  return {
    inside,
    point: inside ? hit : null,
    u,
    v,
    t,
    reason: inside ? null : "OUT_OF_BOUNDS",
  };
}

/** 판 로컬 (u, v) → 월드 점 */
export function slateLocalPoint(slate, u, v) {
  if (!slate) return null;
  return add3(slate.position, add3(scale3(slate.right, u), scale3(slate.up, v)));
}

/** 판 네 모서리(좌하 → 우하 → 우상 → 좌상) */
export function slateCorners(slate) {
  if (!slate) return [];
  const halfWidth = slate.width * 0.5;
  const halfHeight = slate.height * 0.5;
  return [
    slateLocalPoint(slate, -halfWidth, -halfHeight),
    slateLocalPoint(slate, halfWidth, -halfHeight),
    slateLocalPoint(slate, halfWidth, halfHeight),
    slateLocalPoint(slate, -halfWidth, halfHeight),
  ];
}

/**
 * 판 밖으로 나갔다 다시 들어올 때 같은 획으로 이을지 판정.
 * 벌어진 거리가 gapMeters 보다 크면 획을 끊어(새 선분) 판을 가로지르는 직선이 생기지 않게 한다.
 */
export function shouldSplitSlateStroke(lastPoint, nextPoint, gapMeters = SLATE_CONFIG.strokeSplitGapMeters) {
  if (!isVec3(lastPoint) || !isVec3(nextPoint)) return false;
  const gap = Number.isFinite(gapMeters) ? gapMeters : SLATE_CONFIG.strokeSplitGapMeters;
  return length3(sub3(nextPoint, lastPoint)) > gap;
}

export class SlateManager {
  constructor(config = SLATE_CONFIG) {
    this.config = config;
    this.state = null;
    this.visible = true;
    this.locked = false;
    this.history = [];
    this._frozen = false;
  }

  get isPlaced() {
    return this.state !== null;
  }

  /** 판을 카메라 자세 기준으로 새로 놓는다. 이전 배치는 되돌리기용으로 남긴다 */
  place(cameraPose = {}, { distance = null, keepLock = true } = {}) {
    const basis = buildSlateBasis({
      position: cameraPose.position,
      forward: cameraPose.forward,
      distance:
        Number.isFinite(distance) && distance > 0
          ? distance
          : this.state
            ? this.state.distance
            : this.config.defaultDistanceMeters,
      width: this.state ? this.state.width : this.config.defaultWidthMeters,
      height: this.state ? this.state.height : this.config.defaultHeightMeters,
    });
    if (!basis) return null;

    if (this.state) this._pushHistory();
    this.state = basis;
    this.visible = true;
    if (!keepLock) this.locked = false;
    return this.state;
  }

  _pushHistory() {
    this.history.push({
      position: [...this.state.position],
      right: [...this.state.right],
      up: [...this.state.up],
      normal: [...this.state.normal],
      width: this.state.width,
      height: this.state.height,
      distance: this.state.distance,
      locked: this.locked,
      visible: this.visible,
    });
    if (this.history.length > this.config.maxPlacementHistory) this.history.shift();
  }

  /** 직전 판 배치로 되돌린다(획 되돌리기와 별개) */
  undoPlacement() {
    const previous = this.history.pop();
    if (!previous) return false;
    this.state = {
      position: previous.position,
      right: previous.right,
      up: previous.up,
      normal: previous.normal,
      width: previous.width,
      height: previous.height,
      distance: previous.distance,
    };
    this.locked = previous.locked;
    this.visible = previous.visible;
    return true;
  }

  /** 따라오기 모드: 판이 카메라 정면으로 부드럽게 수렴한다. 고정·일시정지 중에는 움직이지 않는다 */
  follow(cameraPose = {}, dt = 0) {
    if (!this.state || this.locked || this._frozen) return false;
    const target = buildSlateBasis({
      position: cameraPose.position,
      forward: cameraPose.forward,
      distance: this.state.distance,
      width: this.state.width,
      height: this.state.height,
    });
    if (!target) return false;

    const lag = length3(sub3(target.position, this.state.position));
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    const alpha =
      lag > this.config.followMaxLagMeters ? 1 : 1 - Math.exp(-this.config.followRatePerSecond * step);

    if (alpha >= 1 - 1e-6) {
      this.state = target;
      return lag > 1e-6;
    }

    const position = lerp3(this.state.position, target.position, alpha);
    const rightRaw = normalize3(lerp3(this.state.right, target.right, alpha));
    if (!rightRaw) {
      this.state = target;
      return true;
    }
    // 그람-슈미트로 직교 기저를 유지한다(수렴 중 기울어짐 방지)
    const normal = normalize3(lerp3(this.state.normal, target.normal, alpha)) || target.normal;
    const right = normalize3(sub3(rightRaw, scale3(normal, dot3(rightRaw, normal)))) || target.right;
    const up = normalize3(cross3(normal, right)) || target.up;

    this.state = {
      position,
      right,
      up,
      normal,
      width: this.state.width,
      height: this.state.height,
      distance: this.state.distance,
    };
    return true;
  }

  /** 획을 그리는 동안에는 판을 멈춘다 — 그리는 도중 판이 움직이면 선이 휘어 붙는다 */
  freeze() {
    this._frozen = true;
  }

  unfreeze() {
    this._frozen = false;
  }

  get isFrozen() {
    return this._frozen;
  }

  hit(origin, direction) {
    return intersectSlatePlane(origin, direction, this.state);
  }

  setVisible(visible) {
    this.visible = Boolean(visible);
    return this.visible;
  }

  toggleVisible() {
    return this.setVisible(!this.visible);
  }

  setLocked(locked) {
    this.locked = Boolean(locked);
    return this.locked;
  }

  toggleLocked() {
    return this.setLocked(!this.locked);
  }

  /** 판을 카메라 쪽으로(음수) / 반대쪽으로(양수) 옮긴다 — 기저·크기는 그대로 */
  moveDistance(deltaMeters) {
    if (!this.state) return null;
    const next = Math.min(
      this.config.maxDistanceMeters,
      Math.max(this.config.minDistanceMeters, this.state.distance + deltaMeters)
    );
    if (Math.abs(next - this.state.distance) < 1e-6) return this.state;
    const shift = next - this.state.distance;
    this.state = {
      ...this.state,
      position: add3(this.state.position, scale3(this.state.normal, -shift)),
      distance: next,
    };
    return this.state;
  }

  /** 저장용 힌트 — 앵커 원점 기준 로컬 좌표(방향 벡터 포함). 판은 미술품이 아니라 작업대라 장면과 분리해 둔다 */
  toHint({ toLocalPoint, toLocalDirection } = {}) {
    if (!this.state || typeof toLocalPoint !== "function") return null;
    const local = (vec, fn) => (typeof fn === "function" ? fn(vec) : null);
    const position = local(this.state.position, toLocalPoint);
    const right = local(this.state.right, toLocalDirection);
    const up = local(this.state.up, toLocalDirection);
    const normal = local(this.state.normal, toLocalDirection);
    if (!position || !right || !up || !normal) return null;
    return {
      position,
      right,
      up,
      normal,
      width: this.state.width,
      height: this.state.height,
      distance: this.state.distance,
      locked: this.locked,
      visible: this.visible,
    };
  }

  /** 저장해 둔 힌트 복원 — 방향 벡터가 깨졌으면 무시한다 */
  restoreHint(hint, { toWorldPoint, toWorldDirection } = {}) {
    if (!hint || typeof hint !== "object") return false;
    if (typeof toWorldPoint !== "function" || typeof toWorldDirection !== "function") return false;
    if (!isVec3(hint.position) || !isVec3(hint.right) || !isVec3(hint.up) || !isVec3(hint.normal)) {
      return false;
    }
    const position = toWorldPoint(hint.position);
    const right = normalize3(toWorldDirection(hint.right));
    const normal = normalize3(toWorldDirection(hint.normal));
    if (!position || !right || !normal) return false;
    const up = normalize3(cross3(normal, right)) || normalize3(toWorldDirection(hint.up));
    if (!up) return false;

    this.state = {
      position,
      right,
      up,
      normal,
      width: Number.isFinite(hint.width) ? hint.width : this.config.defaultWidthMeters,
      height: Number.isFinite(hint.height) ? hint.height : this.config.defaultHeightMeters,
      distance: Number.isFinite(hint.distance) ? hint.distance : this.config.defaultDistanceMeters,
    };
    this.locked = Boolean(hint.locked);
    this.visible = hint.visible !== false;
    return true;
  }

  /** 이력용 상태 복제(얕은 복사 + 배열 복사) */
  captureState() {
    if (!this.state) return { state: null, locked: this.locked, visible: this.visible };
    return {
      state: {
        position: [...this.state.position],
        right: [...this.state.right],
        up: [...this.state.up],
        normal: [...this.state.normal],
        width: this.state.width,
        height: this.state.height,
        distance: this.state.distance,
      },
      locked: this.locked,
      visible: this.visible,
    };
  }

  /** 이력 되돌리기 — 판 배치/고정/보임을 그대로 되살린다 */
  applyCapturedState(captured) {
    if (!captured) return false;
    if (!captured.state) {
      this.state = null;
      this.locked = Boolean(captured.locked);
      this.visible = captured.visible !== false;
      return true;
    }
    const s = captured.state;
    if (!isVec3(s.position) || !isVec3(s.right) || !isVec3(s.up) || !isVec3(s.normal)) return false;
    this.state = {
      position: [...s.position],
      right: normalize3(s.right) || [...s.right],
      up: normalize3(s.up) || [...s.up],
      normal: normalize3(s.normal) || [...s.normal],
      width: Number.isFinite(s.width) ? s.width : this.config.defaultWidthMeters,
      height: Number.isFinite(s.height) ? s.height : this.config.defaultHeightMeters,
      distance: Number.isFinite(s.distance) ? s.distance : this.config.defaultDistanceMeters,
    };
    this.locked = Boolean(captured.locked);
    this.visible = captured.visible !== false;
    return true;
  }

  /** HUD·테스트가 읽는 요약 */
  snapshot() {
    if (!this.state) {
      return {
        placed: false,
        visible: this.visible,
        locked: this.locked,
        distance: this.config.defaultDistanceMeters,
        width: this.config.defaultWidthMeters,
        height: this.config.defaultHeightMeters,
      };
    }
    return {
      placed: true,
      visible: this.visible,
      locked: this.locked,
      distance: this.state.distance,
      width: this.state.width,
      height: this.state.height,
      position: [...this.state.position],
    };
  }
}
