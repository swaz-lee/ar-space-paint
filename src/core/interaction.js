// [MODULE] src/core/interaction.js — 개체 반응(근접·탭) 판정의 순수 상태기계: 히스테리시스·쿨다운·동시 반응 상한 — three 비의존

import { TRIGGER_CONFIG } from "../config.js";

function horizontalDistanceMeters(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return Number.POSITIVE_INFINITY;
  const dx = (Number(a[0]) || 0) - (Number(b[0]) || 0);
  const dz = (Number(a[2]) || 0) - (Number(b[2]) || 0);
  return Math.hypot(dx, dz);
}

/**
 * 개체별 반응 상태를 들고 있는 순수 계산기.
 * - 근접: 수평 거리 ≤ radius 진입 시 1회 발화, radius + hysteresis 를 넘어서면 해제(경계 떨림 방지)
 * - 탭: 사용자가 개체를 탭했을 때만 발화(상태 유지 없음)
 * - 쿨다운: 같은 개체가 cooldownMs 안에 다시 발화하지 않는다
 * - 동시 반응 상한: 한 번의 평가에서 maxActivePerFrame 개까지만 새로 발화한다(모션·연출 폭주 방지)
 */
export class InteractionManager {
  constructor(config = TRIGGER_CONFIG) {
    this.config = config;
    this.state = new Map(); // entityId → { inside, lastFiredAt }
    this.activeIds = new Set(); // 지금 반응 중(근접 안)인 개체
  }

  reset(entityId = null) {
    if (entityId === null) {
      this.state.clear();
      this.activeIds.clear();
      return;
    }
    this.state.delete(entityId);
    this.activeIds.delete(entityId);
  }

  _entry(entityId) {
    if (!this.state.has(entityId)) {
      this.state.set(entityId, { inside: false, lastFiredAt: -Infinity });
    }
    return this.state.get(entityId);
  }

  /**
   * 근접 반응 판정 — 프레임마다 부르지 말고 evaluateIntervalSeconds 간격으로 부른다.
   * 반환: [{ entityId, action, kind, phase: "enter"|"exit" }]
   */
  evaluateProximity({ entities = [], position = null, nowMs = 0 } = {}) {
    const events = [];
    if (!Array.isArray(entities) || !Array.isArray(position)) return events;

    let firedThisPass = 0;
    for (const entity of entities) {
      const trigger = entity?.trigger;
      const entry = this._entry(entity.id);
      if (!trigger || trigger.kind !== this.config.KINDS.PROXIMITY) {
        if (entry.inside) {
          entry.inside = false;
          this.activeIds.delete(entity.id);
        }
        continue;
      }
      const radius = Number.isFinite(trigger.radiusMeters) ? trigger.radiusMeters : this.config.defaultRadiusMeters;
      const distance = horizontalDistanceMeters(entity.center, position);

      if (!entry.inside) {
        if (distance <= radius) {
          entry.inside = true;
          this.activeIds.add(entity.id);
          const cooldown = Number.isFinite(trigger.cooldownMs) ? trigger.cooldownMs : this.config.cooldownMs;
          const canFire = nowMs - entry.lastFiredAt >= cooldown && firedThisPass < this.config.maxActivePerFrame;
          if (canFire) {
            entry.lastFiredAt = nowMs;
            firedThisPass += 1;
            events.push({ entityId: entity.id, action: trigger.action, kind: trigger.kind, phase: "enter" });
          }
        }
      } else if (distance > radius + this.config.hysteresisMeters) {
        entry.inside = false;
        this.activeIds.delete(entity.id);
        // 재생으로 시작한 반응은 나가면 스스로 멈춘다(계속 움직이면 사용자가 이유를 알 수 없다)
        if (trigger.action === this.config.ACTIONS.PLAY) {
          events.push({ entityId: entity.id, action: this.config.ACTIONS.PAUSE, kind: trigger.kind, phase: "exit" });
        } else {
          events.push({ entityId: entity.id, action: null, kind: trigger.kind, phase: "exit" });
        }
      }
    }
    return events;
  }

  /** 탭 반응 — 탭한 개체가 탭 트리거를 가지고 있으면 1회 발화 */
  evaluateTap(entity, nowMs = 0) {
    const trigger = entity?.trigger;
    if (!trigger || trigger.kind !== this.config.KINDS.TAP) return null;
    const entry = this._entry(entity.id);
    const cooldown = Number.isFinite(trigger.cooldownMs) ? trigger.cooldownMs : this.config.cooldownMs;
    if (nowMs - entry.lastFiredAt < cooldown) return null;
    entry.lastFiredAt = nowMs;
    return { entityId: entity.id, action: trigger.action, kind: trigger.kind, phase: "tap" };
  }

  isActive(entityId) {
    return this.activeIds.has(entityId);
  }

  activeCount() {
    return this.activeIds.size;
  }

  /** 저장·복원 뒤 센서 상태가 엉뚱하게 남지 않도록 정리 */
  pruneTo(entities = []) {
    const known = new Set((entities || []).map((e) => e.id));
    for (const id of [...this.state.keys()]) {
      if (!known.has(id)) {
        this.state.delete(id);
        this.activeIds.delete(id);
      }
    }
  }
}

/** HUD 한 줄 요약 — 반응 중 개체 수와 설정 요약 */
export function describeTriggers(entities = [], activeIds = new Set()) {
  const list = (entities || []).filter((entity) => entity && entity.trigger);
  if (list.length === 0) return "반응 없음 — 개체를 골라 [근접 반응]/[탭 반응]을 붙여 보세요";
  const proximity = list.filter((e) => e.trigger.kind === TRIGGER_CONFIG.KINDS.PROXIMITY).length;
  const tap = list.filter((e) => e.trigger.kind === TRIGGER_CONFIG.KINDS.TAP).length;
  const gaze = list.filter((e) => e.trigger.kind === TRIGGER_CONFIG.KINDS.GAZE).length;
  const active = [...activeIds].filter((id) => list.some((e) => e.id === id)).length;
  const parts = [`반응 ${list.length}개`];
  if (proximity) parts.push(`근접 ${proximity}`);
  if (tap) parts.push(`탭 ${tap}`);
  if (gaze) parts.push(`시선 ${gaze}`);
  if (active) parts.push(`지금 반응 중 ${active}`);
  return parts.join(" · ");
}
