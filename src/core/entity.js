// [MODULE] src/core/entity.js — 3D 개체(큐브·구체·기둥·패널) 목록 관리: 배치·선택·이동·크기·삭제와 구역/개체 간섭 차단, 이동 규칙 재생

import { ENTITY_CONFIG, MOTION_CONFIG } from "../config.js";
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
import { evaluateMotion } from "./motion.js";

export class EntityManager {
  constructor({ config = ENTITY_CONFIG } = {}) {
    this.config = config;
    this.entities = [];
    this.selectedId = null;
    this._seq = 0;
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
    }));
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
    };
    this.entities.push(entity);
    this.selectedId = entity.id;
    return { ok: true, entity, box: result.box, clamped: result.clamped, blockedBy: [] };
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
    return { ok: true, entity, box: result.box, blockedBy: [] };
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
    this.entities.splice(index, 1);
    if (this.selectedId === id) this.selectedId = null;
    return true;
  }

  removeAll() {
    this.entities = [];
    this.selectedId = null;
    return true;
  }

  setMotion(id, motion) {
    const entity = this.get(id);
    if (!entity || !motion) return null;
    entity.motion = motion;
    entity.motionTime = 0;
    entity.motionPlaying = true;
    return entity;
  }

  clearMotion(id) {
    const entity = this.get(id);
    if (!entity) return null;
    entity.motion = null;
    entity.motionTime = 0;
    entity.motionPlaying = false;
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

  /**
   * 재생 중인 개체의 위치를 dt초 만큼 진행시킨다.
   * zones: [{ id, box }] — 자기 구역을 벗어나면 가장자리로 제한, 다른 구역에 닿으면 그 프레임은 멈춘다.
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

      let nextBox = boxFromCenterSize(sample.position, entity.size);
      const ownZone = zones.find((z) => z.id === entity.zoneId) || null;
      if (ownZone) {
        if (!boxFitsInside(nextBox, ownZone.box, 1e-6)) {
          nextBox = clampBoxInside(nextBox, ownZone.box);
        }
      }

      let blocked = false;
      if (ownZone) {
        for (const zone of zones) {
          if (zone.id === ownZone.id) continue;
          if (boxesIntersect(nextBox, zone.box, 0.001)) {
            blocked = true;
            break;
          }
        }
      }
      if (blocked) continue;

      const center = boxCenter(nextBox);
      const moved =
        Math.abs(center[0] - entity.center[0]) > 1e-6 ||
        Math.abs(center[1] - entity.center[1]) > 1e-6 ||
        Math.abs(center[2] - entity.center[2]) > 1e-6;
      if (!moved) continue;
      entity.center = center;
      updated.push(entity);
    }
    return updated;
  }
}
