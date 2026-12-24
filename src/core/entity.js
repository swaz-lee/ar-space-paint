// [MODULE] src/core/entity.js — 3D 개체(큐브·구체·기둥·패널) 목록 관리: 배치·선택·이동·크기·삭제와 구역/개체 간섭 차단, 범용 모션 조합 재생
//  이동 결과의 실제 적용 위치는 spatial-solver 가 확정한다(구역 클램프·간섭 시 그 프레임 정지).

import { ENTITY_CONFIG, MOTION_CONFIG, TRIGGER_CONFIG, GAZE_CONFIG } from "../config.js";
import {
  boxFromCenterSize,
  boxCenter,
  boxSize,
  boxesIntersect,
  boxFitsInside,
  clampBoxInside,
  resolvePlacement,
  toVec3,
} from "./collision.js";
import {
  evaluateMotion,
  normalizeRig,
  toggleLayerInRig,
  setSpeedScale,
  describeMotion,
  createMotionRig,
  withPath,
} from "./motion.js";
import { solveMotionStep } from "./spatial-solver.js";
import { normalizeTextSpec } from "./text-spec.js";
import { normalizeModelStyle, normalizeModelParts, normalizeClip, normalizeModelEdit } from "./model-edit.js";
import { normalizeCategory } from "./platform.js";

const DEFAULT_POSE = { rotationX: 0, rotationY: 0, rotationZ: 0, scaleMul: 1, billboard: false };

/** 저장·복원용 트리거 정규화 — 알 수 없는 값은 null 로 떨어뜨린다 */
export function normalizeTrigger(raw) {
  if (!raw || typeof raw !== "object") return null;
  const kinds = Object.values(TRIGGER_CONFIG.KINDS);
  const actions = Object.values(TRIGGER_CONFIG.ACTIONS);
  if (!kinds.includes(raw.kind) || !actions.includes(raw.action)) return null;
  const radius = Number(raw.radiusMeters);
  const dwell = Number(raw.dwellMs);
  const normalized = {
    kind: raw.kind,
    action: raw.action,
    radiusMeters: Number.isFinite(radius)
      ? Math.min(TRIGGER_CONFIG.maxRadiusMeters, Math.max(TRIGGER_CONFIG.minRadiusMeters, radius))
      : TRIGGER_CONFIG.defaultRadiusMeters,
    once: Boolean(raw.once),
    cooldownMs: Number.isFinite(Number(raw.cooldownMs))
      ? Math.max(0, Math.min(10000, Number(raw.cooldownMs)))
      : TRIGGER_CONFIG.cooldownMs,
  };
  // 시선 반응(0.19.0) — 응시 시간은 시선 트리거에만 의미가 있다
  if (raw.kind === TRIGGER_CONFIG.KINDS.GAZE) {
    normalized.dwellMs = Number.isFinite(dwell)
      ? Math.min(GAZE_CONFIG.maxDwellMs, Math.max(GAZE_CONFIG.minDwellMs, dwell))
      : GAZE_CONFIG.dwellMs;
  }
  return normalized;
}

export class EntityManager {
  constructor({ config = ENTITY_CONFIG } = {}) {
    this.config = config;
    this.entities = [];
    this.selectedId = null;
    this._seq = 0;
    // 0.36.0 — 삭제되는 순간의 살아 있던 값(움직이는 개체의 현재 위치·모션 시간). 되돌리기로 되살릴 때 마지막 상태로 복귀시킨다
    this._removedTail = new Map();
  }

  _nextId() {
    this._seq += 1;
    return `e_${this._seq}`;
  }

  list() {
    return this.entities.map((e) => ({
      id: e.id,
      kind: e.kind,
      center: [e.center[0], e.center[1], e.center[2]],
      size: [e.size[0], e.size[1], e.size[2]],
      zoneId: e.zoneId,
      motion: e.motion,
      motionPlaying: e.motionPlaying,
      motionTime: e.motionTime,
      trigger: e.trigger ? { ...e.trigger } : null,
      rotationY: e.pose ? e.pose.rotationY : 0,
      rotationX: e.pose ? e.pose.rotationX || 0 : 0,
      rotationZ: e.pose ? e.pose.rotationZ || 0 : 0,
      scaleMul: e.pose ? e.pose.scaleMul : 1,
      billboard: Boolean(e.pose && e.pose.billboard),
      text: e.text ? { ...e.text } : null,
      hidden: Boolean(e.hidden),
      category: normalizeCategory(e.category, e.kind),
      motionPolicy: e.motionPolicy || null,
      imageId: e.imageId || null,
      modelId: e.modelId || null,
      modelStyle: normalizeModelStyle(e.modelStyle),
      modelParts: normalizeModelParts(e.modelParts),
      clip: normalizeClip(e.clip),
    }));
  }

  _historyRecord(e) {
    return {
      id: e.id,
      kind: e.kind,
      center: [e.center[0], e.center[1], e.center[2]],
      size: [e.size[0], e.size[1], e.size[2]],
      zoneId: e.zoneId,
      motion: e.motion,
      motionPlaying: Boolean(e.motionPlaying),
      motionTime: e.motionTime,
      trigger: e.trigger ? { ...e.trigger } : null,
      rotationY: e.pose ? e.pose.rotationY : 0,
      rotationX: e.pose ? e.pose.rotationX || 0 : 0,
      rotationZ: e.pose ? e.pose.rotationZ || 0 : 0,
      scaleMul: e.pose ? e.pose.scaleMul : 1,
      billboard: Boolean(e.pose && e.pose.billboard),
      text: e.text ? { ...e.text } : null,
      hidden: Boolean(e.hidden),
      category: normalizeCategory(e.category, e.kind),
      motionPolicy: e.motionPolicy || null,
      imageId: e.imageId || null,
      modelId: e.modelId || null,
      modelStyle: normalizeModelStyle(e.modelStyle),
      modelParts: normalizeModelParts(e.modelParts),
      clip: normalizeClip(e.clip),
      runtime: Boolean(e.motion && e.motionPlaying),
    };
  }

  /**
   * 0.36.0 — 이력용 레코드. list() 와 같은 모양에 `runtime`(지금 모션 재생 중이라 매 프레임 값이 바뀌는 개체)
   * 표시를 더한다. 되돌리기 델타가 움직이는 개체의 현재 위치·모션 시간을 건드리지 않도록 구분하는 데 쓴다.
   */
  listForHistory() {
    return this.entities.map((e) => this._historyRecord(e));
  }

  count() {
    return this.entities.length;
  }

  get(id) {
    return this.entities.find((e) => e.id === id) || null;
  }

  select(id) {
    if (id !== null && !this.get(id)) return null;
    this.selectedId = id;
    return this.get(id);
  }

  box(id) {
    const entity = this.get(id);
    return entity ? boxFromCenterSize(entity.center, entity.size) : null;
  }

  boxes(excludeId = null) {
    return this.entities.filter((e) => e.id !== excludeId).map((e) => boxFromCenterSize(e.center, e.size));
  }

  _obstacles(excludeId, extraObstacles) {
    const own = this.entities.filter((e) => e.id !== excludeId);
    const boxes = own.map((e) => boxFromCenterSize(e.center, e.size));
    const ids = own.map((e) => e.id);
    for (const extra of extraObstacles || []) {
      boxes.push(extra.box || extra);
      ids.push(extra.id || null);
    }
    return { boxes, ids };
  }

  /** 새 개체 배치 — container(구역 안쪽)가 있으면 가장자리로 제한, 다른 개체와 겹치면 차단 */
  place({
    kind = this.config.KINDS.CUBE,
    center,
    size = null,
    zoneId = null,
    container = null,
    extraObstacles = [],
    allowPush = false,
    text = null,
    rotationY = 0,
    imageId = null,
    modelId = null,
    category = null,
  } = {}) {
    const baseSize = this.config.defaultSizes[kind] || this.config.defaultSizes.cube;
    const entitySize = size ? toVec3(size) : [...baseSize];
    const desired = boxFromCenterSize(center, entitySize);
    const { boxes, ids } = this._obstacles(null, extraObstacles);

    const result = resolvePlacement({
      box: desired,
      obstacles: boxes,
      container,
      allowPush,
    });

    if (!result.ok) {
      return {
        ok: false,
        reason: result.reason || "overlap",
        blockedBy: result.blockedBy.map((i) => ids[i]).filter(Boolean),
        box: desired,
        entity: null,
      };
    }

    const entity = {
      id: this._nextId(),
      kind,
      center: boxCenter(result.box),
      size: boxSize(result.box),
      zoneId,
      motion: null,
      motionPlaying: false,
      motionTime: 0,
      motionBase: null,
      trigger: null,
      pose: { ...DEFAULT_POSE, rotationY: Number.isFinite(rotationY) ? rotationY : 0 },
      text: normalizeTextSpec(text, kind),
      hidden: false,
      category: normalizeCategory(category, kind),
      motionPolicy: null,
      imageId: kind === this.config.KINDS.IMAGE && typeof imageId === "string" && imageId ? imageId : null,
      modelId: kind === this.config.KINDS.MODEL && typeof modelId === "string" && modelId ? modelId : null,
      modelStyle: normalizeModelStyle(null),
      modelParts: normalizeModelParts(null),
      clip: normalizeClip(null),
    };
    this.entities.push(entity);
    this.selectedId = entity.id;
    return { ok: true, entity, box: result.box, clamped: result.clamped, blockedBy: [] };
  }

  /** 포스터·로고 이미지 참조 변경(0.20.0) — imageId 는 장면 assets[] 의 id */
  setImage(id, imageId) {
    const entity = this.get(id);
    if (!entity) return null;
    entity.imageId = typeof imageId === "string" && imageId ? imageId : null;
    return entity.imageId;
  }

  /** 3D 모델 참조 변경(0.23.0) — modelId 는 장면 models[] 의 id */
  setModel(id, modelId) {
    const entity = this.get(id);
    if (!entity) return null;
    entity.modelId = typeof modelId === "string" && modelId ? modelId : null;
    return entity.modelId;
  }

  /** 모델 재질·색 틴트 (0.24.0) — 프리셋/틴트 값은 model-edit.js 가 정규화한다 */
  setModelStyle(id, style) {
    const entity = this.get(id);
    if (!entity) return null;
    entity.modelStyle = normalizeModelStyle(style);
    return entity.modelStyle;
  }

  /** 모델 하위 파츠 선택·숨김·분리 (0.24.0) */
  setModelParts(id, parts) {
    const entity = this.get(id);
    if (!entity) return null;
    entity.modelParts = normalizeModelParts(parts);
    return entity.modelParts;
  }

  /** 모델 클리핑 컷 (0.24.0) */
  setClip(id, clip) {
    const entity = this.get(id);
    if (!entity) return null;
    entity.clip = normalizeClip(clip);
    return entity.clip;
  }

  /** 자세(회전·배율·빌보드) 직접 설정 — 기즈모·원점 리셋이 쓴다 */
  setPose(id, pose = {}) {
    const entity = this.get(id);
    if (!entity) return null;
    const current = entity.pose || { ...DEFAULT_POSE };
    entity.pose = {
      rotationX: Number.isFinite(pose.rotationX) ? pose.rotationX : current.rotationX || 0,
      rotationY: Number.isFinite(pose.rotationY) ? pose.rotationY : current.rotationY || 0,
      rotationZ: Number.isFinite(pose.rotationZ) ? pose.rotationZ : current.rotationZ || 0,
      scaleMul: Number.isFinite(pose.scaleMul) ? pose.scaleMul : current.scaleMul || 1,
      billboard: pose.billboard === undefined ? Boolean(current.billboard) : Boolean(pose.billboard),
    };
    return entity.pose;
  }

  /** 축별 크기 직접 설정(0.23.0 기즈모) — 충돌·구역 제한은 scale() 과 같은 규칙 */
  resize(id, size, { container = null, extraObstacles = [] } = {}) {
    const entity = this.get(id);
    if (!entity) return { ok: false, reason: "missing", blockedBy: [], entity: null };
    const next = [0, 1, 2].map((axis) =>
      Math.min(
        this.config.maxScale * (this.config.defaultSizes[entity.kind] || [1, 1, 1])[axis],
        Math.max(
          this.config.minScale * (this.config.defaultSizes[entity.kind] || [1, 1, 1])[axis] * 0.2,
          Number(size[axis]) || entity.size[axis]
        )
      )
    );
    let center = [...entity.center];
    let desired = boxFromCenterSize(center, next);
    if (container) {
      const clamped = clampBoxInside(desired, container);
      center = boxCenter(clamped);
      desired = clamped;
      if (!boxFitsInside(desired, container, 1e-6)) {
        return { ok: false, reason: "tooLarge", blockedBy: [], entity, box: desired };
      }
    }
    const { boxes, ids } = this._obstacles(id, extraObstacles);
    const result = resolvePlacement({ box: desired, obstacles: boxes, container, allowPush: false });
    if (!result.ok) {
      return {
        ok: false,
        reason: result.reason || "overlap",
        blockedBy: result.blockedBy.map((i) => ids[i]).filter(Boolean),
        box: desired,
        entity,
      };
    }
    entity.size = next;
    entity.center = boxCenter(result.box);
    return { ok: true, entity, box: result.box, blockedBy: [] };
  }

  /** 문구(배너·스티커) 설정 — 빈 문구는 null 로 두어 렌더가 색판으로 대체한다 */
  setText(id, text) {
    const entity = this.get(id);
    if (!entity) return null;
    entity.text = normalizeTextSpec(text, entity.kind);
    return entity.text;
  }

  /** 보이기/숨기기 — 연쇄 규칙의 show/hide 대상 */
  setHidden(id, hidden) {
    const entity = this.get(id);
    if (!entity) return null;
    entity.hidden = Boolean(hidden);
    return entity.hidden;
  }

  /** 카테고리(광고·안내·위젯·아트) — 일반 사용자 뷰의 카테고리 필터 축 (0.29.0) */
  setCategory(id, category) {
    const entity = this.get(id);
    if (!entity) return null;
    entity.category = normalizeCategory(category, entity.kind);
    return entity.category;
  }

  toggleHidden(id) {
    const entity = this.get(id);
    if (!entity) return null;
    entity.hidden = !entity.hidden;
    return entity.hidden;
  }

  /** 이동 중 간섭 정책 — null 이면 기본(정지) */
  setMotionPolicy(id, policy) {
    const entity = this.get(id);
    if (!entity) return null;
    const valid = Object.values(MOTION_CONFIG.POLICIES);
    entity.motionPolicy = policy && valid.includes(policy) ? policy : null;
    return entity.motionPolicy;
  }

  /** 반응(트리거) 설정 — null 이면 반응 없음 */
  setTrigger(id, trigger) {
    const entity = this.get(id);
    if (!entity) return { ok: false, reason: "missing" };
    if (trigger === null) {
      entity.trigger = null;
      return { ok: true, trigger: null };
    }
    const normalized = normalizeTrigger(trigger);
    if (!normalized) return { ok: false, reason: "invalid" };
    entity.trigger = normalized;
    return { ok: true, trigger: normalized };
  }

  /** 개체를 다른 지점으로 옮긴다(편집 이동) */
  moveTo(id, center, { container = null, extraObstacles = [] } = {}) {
    const entity = this.get(id);
    if (!entity) return { ok: false, reason: "missing", blockedBy: [], entity: null };

    const desired = boxFromCenterSize(center, entity.size);
    const { boxes, ids } = this._obstacles(id, extraObstacles);
    const result = resolvePlacement({ box: desired, obstacles: boxes, container, allowPush: false });

    if (!result.ok) {
      return {
        ok: false,
        reason: result.reason || "overlap",
        blockedBy: result.blockedBy.map((i) => ids[i]).filter(Boolean),
        box: desired,
        entity,
      };
    }

    entity.center = boxCenter(result.box);
    if (entity.motion && !entity.motion.path) entity.motionBase = [...entity.center];
    return { ok: true, entity, box: result.box, blockedBy: [] };
  }

  /**
   * 0.43.0 — 드래그 중 미리보기 이동. 다른 개체와 겹쳐 지나가는 것은 허용하고(손가락이 자유롭게 가로지름),
   * 구역 컨테이너(있으면) 안쪽으로만 박스를 접는다. 진짜 충돌 판정은 놓을 때 checkMove 로 한다.
   */
  previewMoveTo(id, center, { container = null } = {}) {
    const entity = this.get(id);
    if (!entity) return { ok: false, reason: "missing", entity: null };
    let next = [Number(center[0]) || 0, Number(center[1]) || 0, Number(center[2]) || 0];
    let clampedToContainer = false;
    if (container) {
      const clampedBox = clampBoxInside(boxFromCenterSize(next, entity.size), container);
      const clampedCenter = boxCenter(clampedBox);
      clampedToContainer =
        Math.abs(clampedCenter[0] - next[0]) > 1e-9 ||
        Math.abs(clampedCenter[2] - next[2]) > 1e-9;
      next = clampedCenter;
    }
    entity.center = next;
    if (entity.motion && !entity.motion.path) entity.motionBase = [...next];
    return { ok: true, entity, clamped: clampedToContainer };
  }

  /** 0.43.0 — 상태를 바꾸지 않고 '여기 놓아도 되는지'만 검사한다(드래그 드롭 판정용) */
  checkMove(id, center, { container = null, extraObstacles = [] } = {}) {
    const entity = this.get(id);
    if (!entity) return { ok: false, reason: "missing", blockedBy: [] };
    const desired = boxFromCenterSize(center, entity.size);
    const { boxes, ids } = this._obstacles(id, extraObstacles);
    const result = resolvePlacement({ box: desired, obstacles: boxes, container, allowPush: false });
    return {
      ok: result.ok,
      reason: result.ok ? null : result.reason || "overlap",
      blockedBy: result.blockedBy.map((i) => ids[i]).filter(Boolean),
    };
  }

  /** 크기 조절 — 구역을 벗어나거나 다른 개체와 겹치면 차단 */
  scale(id, factor, { container = null, extraObstacles = [] } = {}) {
    const entity = this.get(id);
    if (!entity) return { ok: false, reason: "missing", blockedBy: [], entity: null };

    const base = this.config.defaultSizes[entity.kind] || entity.size;
    const f = Number(factor) || 1;
    const size = [
      Math.min(base[0] * this.config.maxScale, Math.max(base[0] * this.config.minScale, entity.size[0] * f)),
      Math.min(base[1] * this.config.maxScale, Math.max(base[1] * this.config.minScale, entity.size[1] * f)),
      Math.min(base[2] * this.config.maxScale, Math.max(base[2] * this.config.minScale, entity.size[2] * f)),
    ];

    let center = [...entity.center];
    let desired = boxFromCenterSize(center, size);

    if (container) {
      const clamped = clampBoxInside(desired, container);
      center = boxCenter(clamped);
      desired = clamped;
      if (!boxFitsInside(desired, container, 1e-6)) {
        return { ok: false, reason: "tooLarge", blockedBy: [], entity, box: desired };
      }
    }

    const { boxes, ids } = this._obstacles(id, extraObstacles);
    const result = resolvePlacement({ box: desired, obstacles: boxes, container, allowPush: false });
    if (!result.ok) {
      return {
        ok: false,
        reason: result.reason || "overlap",
        blockedBy: result.blockedBy.map((i) => ids[i]).filter(Boolean),
        box: desired,
        entity,
      };
    }

    entity.size = size;
    entity.center = boxCenter(result.box);
    return { ok: true, entity, box: result.box, blockedBy: [] };
  }

  remove(id) {
    const index = this.entities.findIndex((e) => e.id === id);
    if (index === -1) return false;
    const [removed] = this.entities.splice(index, 1);
    this._removedTail.set(id, this._historyRecord(removed));
    if (this.selectedId === id) this.selectedId = null;
    return true;
  }

  removeAll() {
    for (const entity of this.entities) this._removedTail.set(entity.id, this._historyRecord(entity));
    this.entities = [];
    this.selectedId = null;
    return true;
  }

  /** 저장 레코드 하나 → 내부 개체 객체. pose 는 중첩(e.pose)과 평면(list() 형태의 rotationY 등)을 모두 받는다 */
  _fromRecord(e) {
    const motion = e.motion ? normalizeRig(e.motion) : null;
    const pose = e.pose && typeof e.pose === "object" ? e.pose : {};
    const pickPose = (key, fallback, validator = Number.isFinite) => {
      if (validator(pose[key])) return pose[key];
      if (validator(e[key])) return e[key];
      return fallback;
    };
    return {
      id: e.id,
      kind: e.kind,
      center: [e.center[0], e.center[1], e.center[2]],
      size: [e.size[0], e.size[1], e.size[2]],
      zoneId: e.zoneId ?? null,
      motion,
      motionPlaying: Boolean(e.motionPlaying),
      motionTime: Number.isFinite(e.motionTime) ? e.motionTime : 0,
      motionBase: motion && !motion.path ? [e.center[0], e.center[1], e.center[2]] : null,
      trigger: normalizeTrigger(e.trigger),
      pose: {
        rotationX: pickPose("rotationX", 0),
        rotationY: pickPose("rotationY", 0),
        rotationZ: pickPose("rotationZ", 0),
        scaleMul: pickPose("scaleMul", 1),
        billboard: Boolean(pose.billboard ?? e.billboard),
      },
      text: normalizeTextSpec(e.text, e.kind),
      hidden: Boolean(e.hidden),
      category: normalizeCategory(e.category, e.kind),
      motionPolicy: Object.values(MOTION_CONFIG.POLICIES).includes(e.motionPolicy) ? e.motionPolicy : null,
      imageId: e.kind === this.config.KINDS.IMAGE && typeof e.imageId === "string" && e.imageId ? e.imageId : null,
      modelId: e.kind === this.config.KINDS.MODEL && typeof e.modelId === "string" && e.modelId ? e.modelId : null,
      ...normalizeModelEdit(e),
    };
  }

  _bumpSeq() {
    let maxSeq = 0;
    for (const entity of this.entities) {
      const m = /^e_(\d+)$/.exec(entity.id);
      if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
    }
    this._seq = Math.max(this._seq, maxSeq);
  }

  /** 장면 복원 — 검증·월드 변환이 끝난 개체 목록으로 통째로 교체한다 */
  restore(entities = []) {
    // 통째로 바뀌기 직전 살아 있던 값은 되돌리기 복구용으로 남겨 둔다
    for (const entity of this.entities) this._removedTail.set(entity.id, this._historyRecord(entity));
    this.entities = (entities || []).map((e) => this._fromRecord(e));
    this.selectedId = null;
    this._bumpSeq();
    return this.entities.length;
  }

  /** 0.36.0 — 되돌리기: 삭제됐던 개체 하나만 원래 순서 자리에 되살린다(다른 개체는 그대로) */
  restoreOne(record, index = null) {
    if (!record || !record.id) return null;
    if (this.get(record.id)) return this.get(record.id);
    // 삭제 직전에 살아 있던 값(움직이는 개체의 현재 위치·모션 시간·재생 여부)이 있으면 그것으로 되살린다
    const tail = this._removedTail.get(record.id);
    const merged = tail
      ? {
          ...record,
          center: tail.center,
          motionTime: tail.motionTime,
          motionPlaying: record.motion ? tail.motionPlaying : false,
          rotationX: tail.rotationX,
          rotationY: tail.rotationY,
          rotationZ: tail.rotationZ,
          scaleMul: tail.scaleMul,
          billboard: tail.billboard,
          hidden: tail.hidden,
        }
      : record;
    this._removedTail.delete(record.id);
    const entity = this._fromRecord(merged);
    if (Number.isInteger(index) && index >= 0 && index < this.entities.length) this.entities.splice(index, 0, entity);
    else this.entities.push(entity);
    this._bumpSeq();
    return entity;
  }

  /**
   * 0.36.0 — 되돌리기/다시 실행: 살아 있는 개체를 다시 만들지 않고 바뀐 필드만 덮어쓴다.
   * motion 이 바뀌면 그 쪽 상태가 '재생 중(runtime)'이었는지에 맞춰 재생 여부를 맞춘다.
   */
  applyHistoryPatch(id, fields = {}, { runtime = null } = {}) {
    const entity = this.get(id);
    if (!entity) return null;
    const poseKeys = ["rotationX", "rotationY", "rotationZ", "scaleMul", "billboard"];
    const runtimeKeys = ["center", "motionTime", ...poseKeys];
    // 지금 이 개체가 움직이는 중이라면, motion 자체를 바꾸는 패치가 아닌 한
    // 엔진이 소유한 현재 위치·시간·자세에는 손대지 않는다(일시정지 시점에 기록된 값이 나중 재실행으로 튀어 들어오는 것 방지).
    const movingNow = Boolean(entity.motion && entity.motionPlaying);
    const motionChanging = "motion" in (fields || {});
    const f = {};
    for (const [key, value] of Object.entries(fields || {})) {
      if (movingNow && !motionChanging && runtimeKeys.includes(key)) continue;
      f[key] = value;
    }

    if ("kind" in f && f.kind) entity.kind = f.kind;
    if ("center" in f && Array.isArray(f.center)) entity.center = [f.center[0], f.center[1], f.center[2]];
    if ("size" in f && Array.isArray(f.size)) entity.size = [f.size[0], f.size[1], f.size[2]];
    if ("zoneId" in f) entity.zoneId = f.zoneId ?? null;
    if ("trigger" in f) entity.trigger = normalizeTrigger(f.trigger);
    if ("text" in f) entity.text = normalizeTextSpec(f.text, entity.kind);
    if ("hidden" in f) entity.hidden = Boolean(f.hidden);
    if ("category" in f) entity.category = normalizeCategory(f.category, entity.kind);
    if ("motionPolicy" in f) {
      entity.motionPolicy = Object.values(MOTION_CONFIG.POLICIES).includes(f.motionPolicy) ? f.motionPolicy : null;
    }
    if ("imageId" in f) entity.imageId = entity.kind === this.config.KINDS.IMAGE && typeof f.imageId === "string" && f.imageId ? f.imageId : null;
    if ("modelId" in f) entity.modelId = entity.kind === this.config.KINDS.MODEL && typeof f.modelId === "string" && f.modelId ? f.modelId : null;
    if ("modelStyle" in f) entity.modelStyle = normalizeModelStyle(f.modelStyle);
    if ("modelParts" in f) entity.modelParts = normalizeModelParts(f.modelParts);
    if ("clip" in f) entity.clip = normalizeClip(f.clip);
    if ("motionTime" in f && Number.isFinite(f.motionTime)) entity.motionTime = f.motionTime;

    if ("motion" in f) {
      const rig = f.motion ? normalizeRig(f.motion) : null;
      if (!rig) {
        entity.motion = null;
        entity.motionBase = null;
        entity.motionTime = 0;
        entity.motionPlaying = false;
      } else {
        const hadMotion = Boolean(entity.motion);
        entity.motion = rig;
        if (hadMotion) {
          entity.motionBase = rig.path ? null : entity.motionBase || [...entity.center];
        } else {
          entity.motionBase = rig.path ? null : [...entity.center];
          entity.motionTime = 0;
        }
        entity.motionPlaying = runtime === null ? true : Boolean(runtime);
      }
    }

    if (poseKeys.some((key) => key in f)) {
      const current = entity.pose || { ...DEFAULT_POSE };
      entity.pose = {
        rotationX: Number.isFinite(f.rotationX) ? f.rotationX : current.rotationX || 0,
        rotationY: Number.isFinite(f.rotationY) ? f.rotationY : current.rotationY || 0,
        rotationZ: Number.isFinite(f.rotationZ) ? f.rotationZ : current.rotationZ || 0,
        scaleMul: Number.isFinite(f.scaleMul) ? f.scaleMul : current.scaleMul || 1,
        billboard: f.billboard === undefined ? Boolean(current.billboard) : Boolean(f.billboard),
      };
    }
    return entity;
  }

  /** 모션(경로+레이어 조합) 붙이기 — 예전 단일 프리셋 객체도 rig 로 정규화해 받는다 */
  setMotion(id, motion) {
    const entity = this.get(id);
    if (!entity) return null;
    const rig = normalizeRig(motion);
    if (!rig) return null;
    entity.motion = rig;
    entity.motionBase = rig.path ? null : [...entity.center];
    entity.motionTime = 0;
    entity.motionPlaying = true;
    entity.pose = { ...DEFAULT_POSE };
    return entity;
  }

  /** 경로만 교체(레이어·속도 유지) */
  setMotionPath(id, path) {
    const entity = this.get(id);
    if (!entity) return null;
    const rig = entity.motion ? withPath(entity.motion, path) : createMotionRig({ path });
    return this.setMotion(id, rig);
  }

  /** 레이어 하나를 켜고/끈다 */
  toggleMotionLayer(id, kind) {
    const entity = this.get(id);
    if (!entity) return null;
    const rig = entity.motion ? toggleLayerInRig(entity.motion, kind) : toggleLayerInRig(createMotionRig({}), kind);
    if (!rig) return null;
    const wasPlaying = entity.motionPlaying;
    const nextTime = entity.motionTime;
    entity.motion = rig;
    entity.motionBase = rig.path ? null : entity.motionBase || [...entity.center];
    entity.motionTime = nextTime;
    entity.motionPlaying = entity.motion ? wasPlaying || !entity.motion.path : wasPlaying;
    if (!entity.motionPlaying && rig.layers.length > 0) entity.motionPlaying = true;
    if (rig.layers.length === 0 && !rig.path) {
      entity.motion = null;
      entity.motionPlaying = false;
      entity.pose = { ...DEFAULT_POSE };
    }
    return entity;
  }

  setMotionSpeedScale(id, factor) {
    const entity = this.get(id);
    if (!entity || !entity.motion) return null;
    const rig = setSpeedScale(entity.motion, factor);
    if (!rig) return null;
    entity.motion = rig;
    return entity;
  }

  clearMotion(id) {
    const entity = this.get(id);
    if (!entity) return null;
    entity.motion = null;
    entity.motionBase = null;
    entity.motionTime = 0;
    entity.motionPlaying = false;
    entity.pose = { ...DEFAULT_POSE };
    return entity;
  }

  setMotionPlaying(id, playing) {
    const entity = this.get(id);
    if (!entity) return null;
    entity.motionPlaying = Boolean(playing);
    return entity;
  }

  toggleMotion(id) {
    const entity = this.get(id);
    if (!entity || !entity.motion) return null;
    entity.motionPlaying = !entity.motionPlaying;
    return entity;
  }

  isMotionPlaying(id) {
    const entity = this.get(id);
    return Boolean(entity && entity.motion && entity.motionPlaying);
  }

  describeMotionOf(id) {
    const entity = this.get(id);
    if (!entity || !entity.motion) return "이동 없음";
    return describeMotion(entity.motion);
  }

  /**
   * 재생 중인 개체의 위치·자세를 dt초 만큼 진행시킨다.
   * zones: [{ id, box }] — 자기 구역을 벗어나면 가장자리로 제한, 다른 구역/개체에 닿으면 그 프레임은 멈춘다.
   */
  advance(dt, { zones = [] } = {}) {
    const step = Math.max(0, Number(dt) || 0);
    if (step <= 0) return [];

    const updated = [];
    for (const entity of this.entities) {
      if (!entity.motion || !entity.motionPlaying) continue;

      entity.motionTime += step;
      const sample = evaluateMotion(entity.motion, entity.motionTime);
      if (!sample) continue;

      // 경로가 없으면(레이어만) 붙일 때의 위치를 기준으로 오프셋만 적용한다
      const baseCenter = sample.position || entity.motionBase || entity.center;
      const desired = sample.position
        ? sample.position
        : [
            baseCenter[0] + (sample.offset ? sample.offset[0] : 0),
            baseCenter[1] + (sample.offset ? sample.offset[1] : 0),
            baseCenter[2] + (sample.offset ? sample.offset[2] : 0),
          ];

      // 비정상 수치(NaN/Infinity)가 섞이면 이번 프레임은 건너뛴다 — 메시가 사라지는 일 방지
      if (!desired.every((v) => Number.isFinite(v)) || !Number.isFinite(sample.rotationY || 0) || !Number.isFinite(sample.scaleMul || 1)) {
        continue;
      }

      const ownZone = zones.find((z) => z.id === entity.zoneId) || null;
      const otherZones = ownZone
        ? zones.filter((z) => z.id !== ownZone.id).map((z) => z.box)
        : [];
      const otherEntities = this.entities
        .filter((other) => other.id !== entity.id)
        .map((other) => boxFromCenterSize(other.center, other.size));

      const solved = solveMotionStep({
        previousCenter: entity.center,
        desiredCenter: desired,
        size: entity.size,
        ownZoneBox: ownZone ? ownZone.box : null,
        otherZoneBoxes: otherZones,
        otherEntityBoxes: otherEntities,
        policy: entity.motionPolicy || MOTION_CONFIG.conflictPolicy,
      });

      // 반사 정책: 부딪힌 프레임은 시간을 되감아 경로를 거슬러 올라간다(되튕김)
      if (solved.bounced) {
        entity.motionTime = Math.max(0, entity.motionTime - step * 2);
        updated.push(entity);
        continue;
      }

      const pose = {
        rotationX: 0,
        rotationY: sample.rotationY || 0,
        rotationZ: 0,
        scaleMul: sample.scaleMul || 1,
        billboard: Boolean(sample.billboard),
      };

      const moved =
        Math.abs(solved.center[0] - entity.center[0]) > 1e-6 ||
        Math.abs(solved.center[1] - entity.center[1]) > 1e-6 ||
        Math.abs(solved.center[2] - entity.center[2]) > 1e-6;
      const poseChanged =
        Math.abs(pose.rotationY - entity.pose.rotationY) > 1e-6 ||
        Math.abs(pose.rotationX - (entity.pose.rotationX || 0)) > 1e-6 ||
        Math.abs(pose.rotationZ - (entity.pose.rotationZ || 0)) > 1e-6 ||
        Math.abs(pose.scaleMul - entity.pose.scaleMul) > 1e-6 ||
        pose.billboard !== entity.pose.billboard;

      if (!moved && !poseChanged) continue;
      entity.center = solved.center;
      entity.pose = pose;
      updated.push(entity);
    }
    return updated;
  }
}
