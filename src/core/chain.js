// [MODULE] src/core/chain.js — 연쇄 트리거(미니 로직)의 순수 규칙 검증·실행 판정 (three 비의존)
//  0.15.0 — "A 구역에 들어가면 → B 배너가 켜지고 → C 개체가 움직인다"를 장면 데이터 규칙으로 표현한다.
//  실행 상태(마지막 발화·once 여부·구역 안/밖)는 이 모듈이 들고 있고 저장하지 않는다.

import { CHAIN_CONFIG } from "../config.js";
import { obbContainsPoint, zoneToObb } from "./obb.js";

const EVENT_TYPES = Object.values(CHAIN_CONFIG.EVENTS);
const ACTION_KINDS = Object.values(CHAIN_CONFIG.ACTIONS);
const ENTITY_TARGETS = new Set([
  CHAIN_CONFIG.ACTIONS.PLAY,
  CHAIN_CONFIG.ACTIONS.PAUSE,
  CHAIN_CONFIG.ACTIONS.TOGGLE,
  CHAIN_CONFIG.ACTIONS.SHOW,
  CHAIN_CONFIG.ACTIONS.HIDE,
  CHAIN_CONFIG.ACTIONS.HIGHLIGHT,
  CHAIN_CONFIG.ACTIONS.SPEED,
  CHAIN_CONFIG.ACTIONS.EMIT,
]);

function clampNumber(value, low, high, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(high, Math.max(low, n));
}

/** 규칙 하나 검증 — 알 수 없는 이벤트/대상은 버린다(경고는 호출자가 남긴다) */
export function normalizeChainRule(raw, { zoneIds = null, entityIds = null, index = 0 } = {}) {
  if (!raw || typeof raw !== "object") return null;
  const whenRaw = raw.when && typeof raw.when === "object" ? raw.when : null;
  if (!whenRaw || !EVENT_TYPES.includes(whenRaw.type)) return null;

  const isZoneEvent =
    whenRaw.type === CHAIN_CONFIG.EVENTS.ZONE_ENTER || whenRaw.type === CHAIN_CONFIG.EVENTS.ZONE_EXIT;
  const isEntityEvent =
    whenRaw.type === CHAIN_CONFIG.EVENTS.ENTITY_ENTER ||
    whenRaw.type === CHAIN_CONFIG.EVENTS.ENTITY_EXIT ||
    whenRaw.type === CHAIN_CONFIG.EVENTS.TAP ||
    whenRaw.type === CHAIN_CONFIG.EVENTS.GAZE;

  const zoneId = isZoneEvent ? whenRaw.zoneId ?? null : null;
  const entityId = isEntityEvent ? whenRaw.entityId ?? null : null;
  if (isZoneEvent && !zoneId) return null;
  if (isEntityEvent && !entityId) return null;
  if (zoneIds && zoneId && !zoneIds.has(zoneId)) return null;
  if (entityIds && entityId && !entityIds.has(entityId)) return null;

  const actions = [];
  for (const actionRaw of Array.isArray(raw.actions) ? raw.actions : []) {
    if (!actionRaw || typeof actionRaw !== "object") continue;
    if (!ACTION_KINDS.includes(actionRaw.kind)) continue;
    const targetId = actionRaw.targetId ?? actionRaw.id ?? null;
    if (ENTITY_TARGETS.has(actionRaw.kind) && !targetId) continue;
    if (entityIds && targetId && !entityIds.has(targetId)) continue;
    const action = { kind: actionRaw.kind, targetId: targetId || null };
    if (actionRaw.kind === CHAIN_CONFIG.ACTIONS.SPEED) {
      action.value = clampNumber(actionRaw.value, 0.25, 3, 1);
    }
    actions.push(action);
    if (actions.length >= CHAIN_CONFIG.maxActionsPerRule) break;
  }
  if (actions.length === 0) return null;

  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : `c_${index + 1}`,
    enabled: raw.enabled === undefined ? true : Boolean(raw.enabled),
    when: { type: whenRaw.type, zoneId, entityId },
    actions,
    cooldownMs: clampNumber(raw.cooldownMs, 0, 60000, CHAIN_CONFIG.defaultCooldownMs),
    once: Boolean(raw.once),
  };
}

/** 규칙 목록 검증 — 상한을 넘으면 앞에서부터 자른다 */
export function normalizeChains(rawList, context = {}) {
  const rules = [];
  const warnings = [];
  if (!Array.isArray(rawList)) return { rules, warnings };
  if (rawList.length > CHAIN_CONFIG.maxRules) {
    warnings.push(`연쇄 규칙이 너무 많아 앞의 ${CHAIN_CONFIG.maxRules}개만 불러왔습니다.`);
  }
  rawList.slice(0, CHAIN_CONFIG.maxRules).forEach((raw, index) => {
    const rule = normalizeChainRule(raw, { ...context, index });
    if (rule) rules.push(rule);
    else warnings.push(`연쇄 규칙(${index + 1})을 해석하지 못해 건너뛰었습니다.`);
  });
  return { rules, warnings };
}

/** 구역 입장/퇴장 이벤트를 만들 상태기계 — 실행 중 상태는 저장하지 않는다 */
export class ChainEngine {
  constructor(config = CHAIN_CONFIG) {
    this.config = config;
    this.zoneInside = new Set();
    this.entityInside = new Set();
    this.ruleState = new Map(); // ruleId → { lastFiredAt, fired }
    this.lastEvents = [];
  }

  reset() {
    this.zoneInside.clear();
    this.entityInside.clear();
    this.ruleState.clear();
    this.lastEvents = [];
  }

  _ruleEntry(ruleId) {
    if (!this.ruleState.has(ruleId)) this.ruleState.set(ruleId, { lastFiredAt: -Infinity, fired: false });
    return this.ruleState.get(ruleId);
  }

  /** 카메라(기기) 위치로 구역 안/밖을 판정한다. 구역 모양은 회전 반영 */
  evaluateZonePresence(zones = [], position = null, nowMs = 0) {
    const events = [];
    if (!Array.isArray(zones) || !Array.isArray(position)) return events;
    const alive = new Set();
    for (const zone of zones) {
      if (!zone || !zone.id) continue;
      alive.add(zone.id);
      // 사람의 '발'이 구역 안에 있는지 본다 — 눈높이(1.55m)는 구역 높이(1.5m)를 넘어설 수 있으므로
      // 수평 포함만 따지고 세로는 구역 중심 높이로 맞춘다(걸어 들어오면 반드시 반응해야 한다).
      const feet = [position[0], zone.center[1], position[2]];
      const inside = obbContainsPoint(zoneToObb(zone), feet, this.config.zoneHysteresisMeters);
      const was = this.zoneInside.has(zone.id);
      if (inside && !was) {
        this.zoneInside.add(zone.id);
        events.push({ type: CHAIN_CONFIG.EVENTS.ZONE_ENTER, zoneId: zone.id, phase: "enter", nowMs });
      } else if (!inside && was) {
        this.zoneInside.delete(zone.id);
        events.push({ type: CHAIN_CONFIG.EVENTS.ZONE_EXIT, zoneId: zone.id, phase: "exit", nowMs });
      }
    }
    for (const id of [...this.zoneInside]) {
      if (!alive.has(id)) this.zoneInside.delete(id);
    }
    this.lastEvents = events;
    return events;
  }

  /** 개체 근접/이탈 — radius 는 개체 트리거 반경이 있으면 그것을, 없으면 기본값을 쓴다 */
  evaluateEntityPresence(entities = [], position = null, nowMs = 0, defaultRadius = 1.2) {
    const events = [];
    if (!Array.isArray(entities) || !Array.isArray(position)) return events;
    const alive = new Set();
    for (const entity of entities) {
      if (!entity || !entity.id) continue;
      alive.add(entity.id);
      const radius = Number(entity.trigger && entity.trigger.radiusMeters) || defaultRadius;
      const dx = entity.center[0] - position[0];
      const dz = entity.center[2] - position[2];
      const inside = Math.hypot(dx, dz) <= radius;
      const was = this.entityInside.has(entity.id);
      if (inside && !was) {
        this.entityInside.add(entity.id);
        events.push({ type: CHAIN_CONFIG.EVENTS.ENTITY_ENTER, entityId: entity.id, phase: "enter", nowMs });
      } else if (!inside && was) {
        this.entityInside.delete(entity.id);
        events.push({ type: CHAIN_CONFIG.EVENTS.ENTITY_EXIT, entityId: entity.id, phase: "exit", nowMs });
      }
    }
    for (const id of [...this.entityInside]) {
      if (!alive.has(id)) this.entityInside.delete(id);
    }
    return events;
  }

  /**
   * 이벤트에 걸린 규칙의 행동 목록을 돌려준다.
   * 반환: [{ ruleId, kind, targetId, value, event }]
   */
  evaluate(event, rules = [], nowMs = 0) {
    const out = [];
    if (!event || !Array.isArray(rules)) return out;
    for (const rule of rules) {
      if (!rule || !rule.enabled) continue;
      if (rule.when.type !== event.type) continue;
      if (rule.when.zoneId && rule.when.zoneId !== event.zoneId) continue;
      if (rule.when.entityId && rule.when.entityId !== event.entityId) continue;

      const entry = this._ruleEntry(rule.id);
      if (rule.once && entry.fired) continue;
      const cooldown = Number.isFinite(rule.cooldownMs) ? rule.cooldownMs : this.config.defaultCooldownMs;
      if (nowMs - entry.lastFiredAt < cooldown) continue;

      entry.lastFiredAt = nowMs;
      entry.fired = true;
      for (const action of rule.actions) {
        out.push({ ruleId: rule.id, kind: action.kind, targetId: action.targetId, value: action.value, event });
      }
    }
    return out;
  }

  /** 규칙 상태를 장면에서 사라진 것만 정리 */
  pruneTo(rules = []) {
    const known = new Set((rules || []).map((rule) => rule.id));
    for (const id of [...this.ruleState.keys()]) {
      if (!known.has(id)) this.ruleState.delete(id);
    }
  }
}

/** HUD 한 줄 — 규칙 수·이벤트 요약 */
export function describeChains(rules = [], entityNameOf = null) {
  const list = (rules || []).filter((rule) => rule && rule.enabled);
  if (list.length === 0) return "연쇄 없음 — 구역/개체를 골라 [연쇄]로 자동 반응을 만들어 보세요";
  const zoneRules = list.filter(
    (rule) => rule.when.type === CHAIN_CONFIG.EVENTS.ZONE_ENTER || rule.when.type === CHAIN_CONFIG.EVENTS.ZONE_EXIT
  ).length;
  const parts = [`연쇄 ${list.length}개`];
  if (zoneRules) parts.push(`구역 ${zoneRules}`);
  if (list.length > zoneRules) parts.push(`개체 ${list.length - zoneRules}`);
  const first = list[0];
  const target = entityNameOf ? entityNameOf(first.actions[0]?.targetId) : null;
  if (target) parts.push(`${CHAIN_CONFIG.eventLabels[first.when.type] || first.when.type} → ${target}`);
  return parts.join(" · ");
}
