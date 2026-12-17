// [MODULE] src/core/gaze.js — 시선(Gaze / Look-at) 트리거 판정과 응시 누적기 (three 비의존 순수 모듈)
//  0.19.0 — 폰·AR 글래스를 개체/간판에 dwellMs 이상 향하면 반응한다. "다가가서"가 아니라 "바라봐서" 반응.
//  - 각도 판정: 카메라 정면 벡터와 개체 중심 방향 사이의 각 ≤ (개체가 차지하는 각 + 여유).
//  - 상태(dwell 누적·발화 래치)는 실행 중에만 있고 장면에 저장하지 않는다.

import { GAZE_CONFIG } from "../config.js";

const DEG = 180 / Math.PI;

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** 단위 벡터로 정규화 — 길이가 0 이면 null */
export function normalizeDirection(v) {
  if (!v) return null;
  const x = num(Array.isArray(v) ? v[0] : v.x);
  const y = num(Array.isArray(v) ? v[1] : v.y);
  const z = num(Array.isArray(v) ? v[2] : v.z);
  const len = Math.hypot(x, y, z);
  if (len < 1e-9) return null;
  return [x / len, y / len, z / len];
}

/** 두 방향 벡터 사이의 각(도) */
export function angleBetweenDegrees(a, b) {
  const na = normalizeDirection(a);
  const nb = normalizeDirection(b);
  if (!na || !nb) return 180;
  const dot = na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2];
  return Math.acos(Math.max(-1, Math.min(1, dot))) * DEG;
}

/** 개체 하나가 화면에서 차지하는 시선 허용 반각(도) — 개체가 클수록 조금 더 넓게 인정한다 */
export function gazeAngleLimitDegrees(entity, distanceMeters, config = GAZE_CONFIG) {
  const size = entity && Array.isArray(entity.size) ? entity.size : [0.3, 0.3, 0.3];
  const span = Math.max(num(size[0], 0.3), num(size[1], 0.3));
  const halfAngle = Math.atan2(span / 2, Math.max(0.05, num(distanceMeters, 1))) * DEG;
  const limit = Math.max(config.baseAngleDeg, halfAngle + config.marginDeg);
  return Math.min(config.maxAngleDeg, limit);
}

/**
 * 카메라(origin, forward)가 지금 이 개체를 바라보고 있는지 판정한다.
 * 반환: { hit, angleDeg, limitDeg, distanceMeters } | null(숨김이거나 거리 밖·뒤쪽)
 */
export function evaluateGazeHit(entity, origin, forward, config = GAZE_CONFIG) {
  if (!entity || !Array.isArray(entity.center) || entity.hidden) return null;
  const o = Array.isArray(origin) ? origin : origin ? [origin.x, origin.y, origin.z] : null;
  const f = normalizeDirection(forward);
  if (!o || !f) return null;
  const dx = num(entity.center[0]) - num(o[0]);
  const dy = num(entity.center[1]) - num(o[1]);
  const dz = num(entity.center[2]) - num(o[2]);
  const distance = Math.hypot(dx, dy, dz);
  if (distance < 1e-4 || distance > config.maxDistanceMeters) return null;
  const toEntity = [dx / distance, dy / distance, dz / distance];
  const dot = toEntity[0] * f[0] + toEntity[1] * f[1] + toEntity[2] * f[2];
  if (dot <= 0) return null; // 등 뒤는 보지 않는다
  const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * DEG;
  const limitDeg = gazeAngleLimitDegrees(entity, distance, config);
  return { hit: angleDeg <= limitDeg, angleDeg, limitDeg, distanceMeters: distance };
}

/**
 * 응시 누적기 — 개체별로 "바라본 시간"을 쌓아 dwellMs 를 넘으면 한 번 발화한다.
 * 한 번 발화하면 래치(satisfied)가 걸려 계속 바라보고 있어도 다시 쏘지 않는다(시선을 떼야 재장전).
 */
export class GazeTracker {
  constructor(config = GAZE_CONFIG) {
    this.config = config;
    this.state = new Map(); // entityId → { dwellMs, engaged, satisfied, lastFiredAt }
    this.active = []; // 지금 응시 중(진행률 > 0) 목록
  }

  reset(entityId = null) {
    if (entityId === null) {
      this.state.clear();
      this.active = [];
      return;
    }
    this.state.delete(entityId);
    this.active = this.active.filter((entry) => entry.entityId !== entityId);
  }

  _entry(entityId) {
    if (!this.state.has(entityId)) {
      this.state.set(entityId, { dwellMs: 0, engaged: false, satisfied: false, lastFiredAt: -Infinity });
    }
    return this.state.get(entityId);
  }

  _requiredMs(entity) {
    const raw = entity && entity.trigger ? Number(entity.trigger.dwellMs) : NaN;
    const fallback = this.config.dwellMs;
    const value = Number.isFinite(raw) ? raw : fallback;
    return Math.min(this.config.maxDwellMs, Math.max(this.config.minDwellMs, value));
  }

  /**
   * 응시 판정 한 걸음. 프레임마다 부르지 말고 evaluateIntervalSeconds 주기로 부른다.
   * 반환: [{ entityId, phase: "gaze", action, progress, dwellMs, requiredMs }] (발화한 개체만)
   */
  update({ entities = [], origin = null, forward = null, dtMs = 0, nowMs = 0 } = {}) {
    const events = [];
    const active = [];
    const step = Math.max(0, num(dtMs));
    const alive = new Set();
    const list = Array.isArray(entities) ? entities : [];

    for (const entity of list) {
      if (!entity || !entity.id) continue;
      const trigger = entity.trigger;
      const isGaze = Boolean(trigger && trigger.kind === "gaze" && !entity.hidden);
      if (!isGaze) {
        this.state.delete(entity.id);
        continue;
      }
      alive.add(entity.id);
      const entry = this._entry(entity.id);
      const requiredMs = this._requiredMs(entity);
      const cooldown = Number.isFinite(Number(trigger.cooldownMs)) ? Number(trigger.cooldownMs) : this.config.cooldownMs;
      const hit = evaluateGazeHit(entity, origin, forward, this.config);

      if (hit && hit.hit) {
        if (!entry.engaged) {
          entry.engaged = true;
          entry.dwellMs = 0;
        }
        entry.dwellMs = Math.min(requiredMs, entry.dwellMs + step);
        const progress = requiredMs > 0 ? Math.min(1, entry.dwellMs / requiredMs) : 1;
        active.push({ entityId: entity.id, progress, dwellMs: entry.dwellMs, requiredMs });
        if (progress >= 1 && !entry.satisfied && nowMs - entry.lastFiredAt >= cooldown) {
          entry.satisfied = true;
          entry.lastFiredAt = nowMs;
          events.push({
            entityId: entity.id,
            kind: "gaze",
            action: trigger.action,
            phase: "gaze",
            progress: 1,
            dwellMs: entry.dwellMs,
            requiredMs,
          });
        }
      } else {
        // 시선을 벗어나면 누적을 빠르게 깎고, 다 비면 래치를 풀어 다시 바라볼 수 있게 한다
        entry.engaged = false;
        entry.satisfied = false;
        entry.dwellMs = Math.max(0, entry.dwellMs - step * this.config.decayFactor);
        if (entry.dwellMs > 0) {
          active.push({ entityId: entity.id, progress: entry.dwellMs / requiredMs, dwellMs: entry.dwellMs, requiredMs });
        }
      }
    }

    for (const id of [...this.state.keys()]) {
      if (!alive.has(id)) this.state.delete(id);
    }
    this.active = active;
    return events;
  }

  progressOf(entityId) {
    const found = this.active.find((entry) => entry.entityId === entityId);
    return found ? found.progress : 0;
  }

  activeTarget() {
    if (this.active.length === 0) return null;
    let best = this.active[0];
    for (const entry of this.active) if (entry.progress > best.progress) best = entry;
    return best;
  }

  pruneTo(entities = []) {
    const known = new Set((entities || []).map((e) => e.id));
    for (const id of [...this.state.keys()]) {
      if (!known.has(id)) this.state.delete(id);
    }
  }
}
