// [MODULE] src/core/zone.js — 공간 구역(존) 목록 관리: 생성·크기 조절·이동·삭제와 구역끼리의 겹침 차단

import { ZONE_CONFIG, COLLISION_CONFIG } from "../config.js";
import {
  boxFromCenterSize,
  boxCenter,
  boxSize,
  boxContainsPoint,
  boxFitsInside,
  clampBoxInside,
  resolvePlacement,
  toVec3,
} from "./collision.js";

// 구역은 바닥에 서 있으므로 위아래(y)로 밀지 않고 옆(x·z)으로만 비켜 놓는다
const PUSH_AXES = [0, 2];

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

export class ZoneManager {
  constructor({ config = ZONE_CONFIG, epsilon = COLLISION_CONFIG.epsilon } = {}) {
    this.config = config;
    this.epsilon = epsilon;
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

  box(id) {
    const zone = this.get(id);
    return zone ? boxFromCenterSize(zone.center, zone.size) : null;
  }

  boxes(excludeId = null) {
    return this.zones.filter((z) => z.id !== excludeId).map((z) => boxFromCenterSize(z.center, z.size));
  }

  _others(id) {
    return this.zones.filter((z) => z.id !== id);
  }

  /**
   * 구역 생성. 겹치면 allowPush일 때 옆으로 밀어서라도 자리를 찾고,
   * 그래도 안 되면 blockedBy(겹친 구역 id)와 함께 실패를 돌려준다.
   */
  add({ center, size = this.config.defaultSize, label = null, allowPush = true } = {}) {
    const safeSize = clampSize(size, this.config);
    const desired = boxFromCenterSize(center, safeSize);
    const obstacles = this.boxes();
    const result = resolvePlacement({
      box: desired,
      obstacles,
      container: null,
      epsilon: this.epsilon,
      allowPush,
      pushAxes: PUSH_AXES,
    });

    if (!result.ok) {
      this.zones.forEach((z) => {
        z.warning = false;
      });
      return {
        ok: false,
        reason: result.reason || "overlap",
        blockedBy: result.blockedBy.map((i) => this.zones[i].id),
        box: desired,
        zone: null,
      };
    }

    const zone = {
      id: this._nextId(),
      label: label || `${this.config.labelPrefix} ${this._seq}`,
      center: boxCenter(result.box),
      size: boxSize(result.box),
    };
    this.zones.push(zone);
    this.selectedId = zone.id;
    return { ok: true, zone, box: result.box, clamped: result.clamped, pushed: result.pushed, blockedBy: [] };
  }

  /** 크기 조절 — 바닥 높이는 고정하고 위로만 자란다(바닥/벽 기준으로 쓰기 쉽게) */
  resize(id, delta) {
    const zone = this.get(id);
    if (!zone) return { ok: false, reason: "missing", blockedBy: [], zone: null };

    const d = toVec3(delta);
    const size = clampSize([zone.size[0] + d[0], zone.size[1] + d[1], zone.size[2] + d[2]], this.config);
    const center = [zone.center[0], zone.center[1] + (size[1] - zone.size[1]) / 2, zone.center[2]];
    const box = boxFromCenterSize(center, size);

    const others = this._others(id);
    const result = resolvePlacement({
      box,
      obstacles: others.map((z) => boxFromCenterSize(z.center, z.size)),
      container: null,
      epsilon: this.epsilon,
      allowPush: false,
    });

    if (!result.ok) {
      return {
        ok: false,
        reason: result.reason || "overlap",
        blockedBy: result.blockedBy.map((i) => others[i].id),
        box,
        zone,
      };
    }

    zone.center = center;
    zone.size = size;
    return { ok: true, zone, box, blockedBy: [] };
  }

  move(id, center) {
    const zone = this.get(id);
    if (!zone) return { ok: false, reason: "missing", blockedBy: [], zone: null };

    const box = boxFromCenterSize(center, zone.size);
    const others = this._others(id);
    const result = resolvePlacement({
      box,
      obstacles: others.map((z) => boxFromCenterSize(z.center, z.size)),
      container: null,
      epsilon: this.epsilon,
      allowPush: false,
    });

    if (!result.ok) {
      return {
        ok: false,
        reason: result.reason || "overlap",
        blockedBy: result.blockedBy.map((i) => others[i].id),
        box,
        zone,
      };
    }

    zone.center = toVec3(center);
    return { ok: true, zone, box, blockedBy: [] };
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

  /** 장면 복원 — 이미 검증된 구역 목록으로 통째로 교체하고 id 번호(_seq)를 이어 간다 */
  restore(zones = []) {
    this.zones = (zones || []).map((z, index) => ({
      id: z.id,
      label: z.label || `${this.config.labelPrefix} ${index + 1}`,
      center: [z.center[0], z.center[1], z.center[2]],
      size: [z.size[0], z.size[1], z.size[2]],
    }));
    this.selectedId = null;
    let maxSeq = 0;
    for (const zone of this.zones) {
      const m = /^z_(\d+)$/.exec(zone.id);
      if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
    }
    this._seq = Math.max(this._seq, maxSeq);
    return this.zones.length;
  }

  /**
   * world 좌표가 들어 있는 구역(여럿이면 가장 작은 구역).
   * tolerance: 바닥에 놓인 구역은 밑면이 감지 평면보다 살짝 떠 있으므로,
   * 바닥을 찍은 지점도 그 구역 안으로 보도록 여유를 준다.
   */
  findAtPoint(point, tolerance = 0) {
    const eps = Math.max(this.epsilon, Number(tolerance) || 0);
    const hits = this.zones.filter((z) => boxContainsPoint(boxFromCenterSize(z.center, z.size), point, eps));
    if (hits.length === 0) return null;
    hits.sort((a, b) => a.size[0] * a.size[1] * a.size[2] - b.size[0] * b.size[1] * b.size[2]);
    return hits[0];
  }

  containsBox(id, box) {
    const zone = this.get(id);
    if (!zone) return false;
    return boxFitsInside(box, boxFromCenterSize(zone.center, zone.size), this.epsilon);
  }

  /** 개체 배치에 쓰는 안쪽 여유 박스 */
  innerBox(id, margin = 0) {
    const zone = this.get(id);
    if (!zone) return null;
    const box = boxFromCenterSize(zone.center, zone.size);
    return clampBoxInside(
      {
        min: [box.min[0] + margin, box.min[1] + margin, box.min[2] + margin],
        max: [box.max[0] - margin, box.max[1] - margin, box.max[2] - margin],
      },
      box
    );
  }
}
