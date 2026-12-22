// [MODULE] src/core/zone.js — 공간 구역(존) 목록 관리: 생성·크기·이동·회전·스타일·삭제와 회전 구역(OBB)끼리의 겹침 차단
//  0.13.0 — 현실 벽·테이블은 축에 나란하지 않으므로 구역을 Y축으로 돌린다. 겹침은 SAT(OBB)로 판정한다.

import { ZONE_CONFIG, ZONE_OBB_CONFIG, COLLISION_CONFIG } from "../config.js";
import { boxFromCenterSize, toVec3 } from "./collision.js";
import {
  zoneToObb,
  normalizeAngle,
  obbIntersectInfo,
  obbPushOut,
  obbContainsPoint,
  obbAabb,
  obbLocalBox,
  clampCenterIntoObb,
  sameObbShape,
} from "./obb.js";

function clampSize(size, config) {
  const s = toVec3(size);
  const min = config.minSize;
  const max = config.maxSize;
  return [
    Math.min(max, Math.max(min, s[0])),
    Math.min(max, Math.max(min, s[1])),
    Math.min(max, Math.max(min, s[2])),
  ];
}

function defaultColor() {
  return ZONE_OBB_CONFIG.palette[0];
}

export class ZoneManager {
  constructor({ config = ZONE_CONFIG, epsilon = COLLISION_CONFIG.epsilon, obbConfig = ZONE_OBB_CONFIG } = {}) {
    this.config = config;
    this.epsilon = epsilon;
    this.obbConfig = obbConfig;
    this.zones = [];
    this.selectedId = null;
    this._seq = 0;
  }

  _nextId() {
    this._seq += 1;
    return `z_${this._seq}`;
  }

  list() {
    return this.zones.map((z) => ({
      id: z.id,
      label: z.label,
      center: [z.center[0], z.center[1], z.center[2]],
      size: [z.size[0], z.size[1], z.size[2]],
      rotationY: Number.isFinite(z.rotationY) ? z.rotationY : 0,
      color: z.color || defaultColor(),
      opacity: Number.isFinite(z.opacity) ? z.opacity : 1,
      locked: Boolean(z.locked),
      owner: typeof z.owner === "string" ? z.owner : "",
    }));
  }

  count() {
    return this.zones.length;
  }

  get(id) {
    return this.zones.find((z) => z.id === id) || null;
  }

  select(id) {
    if (id !== null && !this.get(id)) return null;
    this.selectedId = id;
    return this.get(id);
  }

  /** 회전까지 반영한 구역 기하 */
  obb(id) {
    const zone = this.get(id);
    return zone ? zoneToObb(zone) : null;
  }

  /** 다른 시스템(개체 배치 등)과 맞추기 위한 축정렬 박스 */
  box(id) {
    const obb = this.obb(id);
    return obb ? obbAabb(obb) : null;
  }

  boxes(excludeId = null) {
    return this.zones.filter((z) => z.id !== excludeId).map((z) => obbAabb(zoneToObb(z)));
  }

  obbs(excludeId = null) {
    return this.zones.filter((z) => z.id !== excludeId).map((z) => zoneToObb(z));
  }

  _others(id) {
    return this.zones.filter((z) => z.id !== id);
  }

  _blockedBy(candidate, others) {
    const ids = [];
    for (const other of others) {
      if (obbIntersectInfo(candidate, zoneToObb(other), this.epsilon).hit) ids.push(other.id);
    }
    return ids;
  }

  /**
   * 구역 생성. 회전 구역끼리 겹치면 allowPush일 때 가장 얇은 축으로 밀어 자리를 찾고,
   * 그래도 안 되면 blockedBy(겹친 구역 id)와 함께 실패를 돌려준다.
   */
  add({ center, size = this.config.defaultSize, label = null, allowPush = true, rotationY = 0, color = null, opacity = 1, owner = "" } = {}) {
    const safeSize = clampSize(size, this.config);
    const candidate = zoneToObb({ center, size: safeSize, rotationY });
    const obstacles = this.obbs();
    let pushed = false;

    for (let attempt = 0; attempt < COLLISION_CONFIG.maxPushAttempts; attempt += 1) {
      const hitIndex = obstacles.findIndex((obstacle) => obbIntersectInfo(candidate, obstacle, this.epsilon).hit);
      if (hitIndex === -1) {
        const zone = {
          id: this._nextId(),
          label: label || `${this.config.labelPrefix} ${this._seq}`,
          center: [candidate.center[0], candidate.center[1], candidate.center[2]],
          size: [...safeSize],
          rotationY: normalizeAngle(rotationY),
          color: color || defaultColor(),
          opacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0.15, opacity)) : 1,
          locked: false,
          owner: typeof owner === "string" ? owner.slice(0, 16) : "",
        };
        this.zones.push(zone);
        this.selectedId = zone.id;
        return { ok: true, zone, box: obbAabb(zoneToObb(zone)), clamped: false, pushed, blockedBy: [] };
      }
      if (!allowPush) break;
      const push = obbPushOut(candidate, obstacles[hitIndex], this.epsilon);
      if (!push) break;
      candidate.center = [candidate.center[0] + push.delta[0], candidate.center[1], candidate.center[2] + push.delta[2]];
      pushed = true;
    }

    const blockedBy = this._blockedBy(candidate, this._others(null));
    this.zones.forEach((z) => {
      z.warning = false;
    });
    return {
      ok: false,
      reason: "overlap",
      blockedBy,
      box: obbAabb(candidate),
      zone: null,
    };
  }

  /** 크기 조절 — 바닥 높이는 고정하고 위로만 자란다(바닥/벽 기준으로 쓰기 쉽게) */
  resize(id, delta) {
    const zone = this.get(id);
    if (!zone) return { ok: false, reason: "missing", blockedBy: [], zone: null };

    const d = toVec3(delta);
    const size = clampSize([zone.size[0] + d[0], zone.size[1] + d[1], zone.size[2] + d[2]], this.config);
    const center = [zone.center[0], zone.center[1] + (size[1] - zone.size[1]) / 2, zone.center[2]];
    const candidate = zoneToObb({ center, size, rotationY: zone.rotationY });
    const others = this._others(id);
    const blockedBy = this._blockedBy(candidate, others);
    if (blockedBy.length > 0) {
      return { ok: false, reason: "overlap", blockedBy, box: obbAabb(candidate), zone };
    }

    zone.center = center;
    zone.size = size;
    return { ok: true, zone, box: obbAabb(candidate), blockedBy: [] };
  }

  move(id, center) {
    const zone = this.get(id);
    if (!zone) return { ok: false, reason: "missing", blockedBy: [], zone: null };

    const next = toVec3(center);
    const candidate = zoneToObb({ center: next, size: zone.size, rotationY: zone.rotationY });
    const others = this._others(id);
    const blockedBy = this._blockedBy(candidate, others);
    if (blockedBy.length > 0) {
      return { ok: false, reason: "overlap", blockedBy, box: obbAabb(candidate), zone };
    }

    zone.center = next;
    return { ok: true, zone, box: obbAabb(candidate), blockedBy: [] };
  }

  /** 회전(라디안 누적). 돌린 뒤 다른 구역과 겹치면 되돌린다 */
  rotate(id, deltaRad) {
    const zone = this.get(id);
    if (!zone) return { ok: false, reason: "missing", blockedBy: [], zone: null };
    const nextRotation = normalizeAngle((zone.rotationY || 0) + (Number(deltaRad) || 0));
    const candidate = zoneToObb({ center: zone.center, size: zone.size, rotationY: nextRotation });
    const others = this._others(id);
    const blockedBy = this._blockedBy(candidate, others);
    if (blockedBy.length > 0) {
      return { ok: false, reason: "overlap", blockedBy, zone, rotationY: zone.rotationY || 0 };
    }
    zone.rotationY = nextRotation;
    return { ok: true, zone, rotationY: nextRotation, blockedBy: [] };
  }

  setName(id, name) {
    const zone = this.get(id);
    if (!zone) return null;
    const text = String(name || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, this.obbConfig.nameMaxLength);
    if (!text) return null;
    zone.label = text;
    return text;
  }

  /** 색·투명도 — 잘못된 값은 무시 */
  setStyle(id, { color = null, opacity = null } = {}) {
    const zone = this.get(id);
    if (!zone) return null;
    if (typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color)) zone.color = color.toLowerCase();
    if (Number.isFinite(opacity)) zone.opacity = Math.min(1, Math.max(0.15, opacity));
    return { color: zone.color, opacity: zone.opacity };
  }

  cycleColor(id) {
    const zone = this.get(id);
    if (!zone) return null;
    const palette = this.obbConfig.palette;
    const index = Math.max(0, palette.indexOf(zone.color));
    zone.color = palette[(index + 1) % palette.length];
    return zone.color;
  }

  cycleOpacity(id) {
    const zone = this.get(id);
    if (!zone) return null;
    const steps = this.obbConfig.opacities;
    const current = Number.isFinite(zone.opacity) ? zone.opacity : 1;
    const index = steps.findIndex((value) => Math.abs(value - current) < 1e-6);
    zone.opacity = steps[(index + 1) % steps.length];
    return zone.opacity;
  }

  /** 구역 소유자(작성자 태그) 설정 — 빈 문자열이면 공용. 다중 제작자 질서(0.21.0) */
  setOwner(id, owner) {
    const zone = this.get(id);
    if (!zone) return null;
    zone.owner = typeof owner === "string" ? owner.trim().slice(0, 16) : "";
    return zone.owner;
  }

  setLocked(id, locked) {
    const zone = this.get(id);
    if (!zone) return null;
    zone.locked = Boolean(locked);
    return zone.locked;
  }

  toggleLock(id) {
    const zone = this.get(id);
    if (!zone) return null;
    zone.locked = !zone.locked;
    return zone.locked;
  }

  remove(id) {
    const index = this.zones.findIndex((z) => z.id === id);
    if (index === -1) return false;
    this.zones.splice(index, 1);
    if (this.selectedId === id) this.selectedId = null;
    return true;
  }

  removeAll() {
    this.zones = [];
    this.selectedId = null;
    return true;
  }

  /** 저장 레코드 하나 → 내부 구역 객체(값 검증 포함) */
  _fromRecord(z, index = 0) {
    return {
      id: z.id,
      label: z.label || `${this.config.labelPrefix} ${index + 1}`,
      center: [z.center[0], z.center[1], z.center[2]],
      size: [z.size[0], z.size[1], z.size[2]],
      rotationY: normalizeAngle(Number.isFinite(z.rotationY) ? z.rotationY : 0),
      color: typeof z.color === "string" && /^#[0-9a-fA-F]{6}$/.test(z.color) ? z.color.toLowerCase() : defaultColor(),
      opacity: Number.isFinite(z.opacity) ? Math.min(1, Math.max(0.15, z.opacity)) : 1,
      locked: Boolean(z.locked),
      owner: typeof z.owner === "string" ? z.owner.slice(0, 16) : "",
    };
  }

  _bumpSeq() {
    let maxSeq = 0;
    for (const zone of this.zones) {
      const m = /^z_(\d+)$/.exec(zone.id);
      if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
    }
    this._seq = Math.max(this._seq, maxSeq);
  }

  /** 장면 복원 — 이미 검증된 구역 목록으로 통째로 교체하고 id 번호(_seq)를 이어 간다 */
  restore(zones = []) {
    this.zones = (zones || []).map((z, index) => this._fromRecord(z, index));
    this.selectedId = null;
    this._bumpSeq();
    return this.zones.length;
  }

  /** 0.36.0 — 되돌리기: 삭제됐던 구역 하나만 원래 순서 자리에 되살린다 */
  restoreOne(record, index = null) {
    if (!record || !record.id) return null;
    if (this.get(record.id)) return this.get(record.id);
    const zone = this._fromRecord(record, this.zones.length);
    if (Number.isInteger(index) && index >= 0 && index < this.zones.length) this.zones.splice(index, 0, zone);
    else this.zones.push(zone);
    this._bumpSeq();
    return zone;
  }

  /** 0.36.0 — 되돌리기/다시 실행: 살아 있는 구역의 바뀐 필드만 덮어쓴다 */
  applyHistoryPatch(id, fields = {}) {
    const zone = this.get(id);
    if (!zone) return null;
    const f = fields || {};
    if ("label" in f) {
      const text = String(f.label || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, this.obbConfig.nameMaxLength);
      if (text) zone.label = text;
    }
    if ("center" in f && Array.isArray(f.center)) zone.center = [f.center[0], f.center[1], f.center[2]];
    if ("size" in f && Array.isArray(f.size)) zone.size = [Number(f.size[0]) || zone.size[0], Number(f.size[1]) || zone.size[1], Number(f.size[2]) || zone.size[2]];
    if ("rotationY" in f && Number.isFinite(f.rotationY)) zone.rotationY = normalizeAngle(f.rotationY);
    if ("color" in f && typeof f.color === "string" && /^#[0-9a-fA-F]{6}$/.test(f.color)) zone.color = f.color.toLowerCase();
    if ("opacity" in f && Number.isFinite(f.opacity)) zone.opacity = Math.min(1, Math.max(0.15, f.opacity));
    if ("locked" in f) zone.locked = Boolean(f.locked);
    if ("owner" in f) zone.owner = typeof f.owner === "string" ? f.owner.slice(0, 16) : "";
    return zone;
  }

  /**
   * world 좌표가 들어 있는 구역(여럿이면 가장 작은 구역). 회전 반영.
   * tolerance: 바닥에 놓인 구역은 밑면이 감지 평면보다 살짝 떠 있으므로 바닥 지점도 그 구역 안으로 본다.
   */
  findAtPoint(point, tolerance = 0) {
    const margin = Math.max(this.epsilon, Number(tolerance) || 0);
    const hits = this.zones.filter((z) => obbContainsPoint(zoneToObb(z), point, margin));
    if (hits.length === 0) return null;
    hits.sort((a, b) => a.size[0] * a.size[1] * a.size[2] - b.size[0] * b.size[1] * b.size[2]);
    return hits[0];
  }

  containsPoint(id, point, tolerance = 0) {
    const zone = this.get(id);
    if (!zone) return false;
    return obbContainsPoint(zoneToObb(zone), point, Math.max(this.epsilon, Number(tolerance) || 0));
  }

  containsBox(id, box) {
    const zone = this.get(id);
    if (!zone) return false;
    const obb = zoneToObb(zone);
    const corners = [
      [box.min[0], box.min[1], box.min[2]],
      [box.max[0], box.min[1], box.min[2]],
      [box.min[0], box.min[1], box.max[2]],
      [box.max[0], box.min[1], box.max[2]],
      [box.min[0], box.max[1], box.min[2]],
      [box.max[0], box.max[1], box.max[2]],
    ];
    return corners.every((corner) => obbContainsPoint(obb, corner, this.epsilon));
  }

  /** 개체 배치에 쓰는 안쪽 여유 박스(축정렬) */
  innerBox(id, margin = 0) {
    const zone = this.get(id);
    if (!zone) return null;
    const aabb = obbAabb(zoneToObb(zone));
    const m = Math.max(0, Number(margin) || 0);
    return {
      min: [aabb.min[0] + m, aabb.min[1] + m, aabb.min[2] + m],
      max: [Math.max(aabb.min[0] + m, aabb.max[0] - m), Math.max(aabb.min[1] + m, aabb.max[1] - m), Math.max(aabb.min[2] + m, aabb.max[2] - m)],
    };
  }

  /** 회전 구역 로컬 프레임의 안쪽 박스 — 개체를 구역 안에 가둘 때 */
  localBox(id, margin = 0) {
    const obb = this.obb(id);
    return obb ? obbLocalBox(obb, margin) : null;
  }

  /** 개체 중심을 회전 구역 안으로 접은 월드 좌표 */
  clampCenter(id, center, size, margin = 0) {
    const obb = this.obb(id);
    if (!obb) return toVec3(center);
    return clampCenterIntoObb(obb, center, size, margin);
  }

  /** 구역이 회전했는지(축정렬이 아닌지) */
  isRotated(id) {
    const zone = this.get(id);
    return Boolean(zone) && Math.abs(normalizeAngle(zone.rotationY || 0)) > 1e-6;
  }

  /** 두 구역의 모양이 같은지(되돌리기·비교용) */
  sameShape(aId, bId) {
    const a = this.get(aId);
    const b = this.get(bId);
    if (!a || !b) return false;
    return sameObbShape(zoneToObb(a), zoneToObb(b));
  }
}
