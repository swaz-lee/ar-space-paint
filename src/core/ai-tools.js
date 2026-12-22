// [MODULE] src/core/ai-tools.js — AI 명령 인터페이스 (0.35.0) 핵심: Tool Registry(스키마) · 검증(가드레일) · 실행기 · 내장 결정론적 한/영 파서
//
//  하이브리드 AI-네이티브 구조:
//   - 하단 엔진(구역·충돌·권한·이력·렌더링)은 그대로 결정론적으로 둔다.
//   - AI(내장 파서 또는 외부 LLM)는 오직 이 Registry 에 등록된 도구 호출(toolCalls)로만 상태를 바꾼다.
//   - 모든 쓰기 도구는 validate(dry-run: 정규화된 params + warnings/conflicts) → execute(기존 history 로 Undo 가능) 흐름을 탄다.
//  three 비의존(순수 로직 + 주입된 controller) — 헤드리스 테스트 가능.

import {
  AI_COMMAND_CONFIG,
  ZONE_CONFIG,
  ZONE_OBB_CONFIG,
  ENTITY_CONFIG,
  TRIGGER_CONFIG,
  GAZE_CONFIG,
  TEXT_CONFIG,
  TEMPLATE_CONFIG,
  MODEL_CONFIG,
  PLATFORM_CONFIG,
  MOTION_CONFIG,
  COLLISION_CONFIG,
  CHAIN_CONFIG,
  MODEL_EDIT_CONFIG,
} from "../config.js";
import { zoneToObb, obbIntersectInfo, obbPushOut, normalizeAngle } from "./obb.js";
import {
  boxFromCenterSize,
  boxCenter,
  resolvePlacement,
  shrinkBox,
  clampBoxInside,
  boxFitsInside,
  toVec3,
} from "./collision.js";
import { normalizeTextSpec } from "./text-spec.js";
import { setModelTint, normalizeModelStyle, setModelStylePreset } from "./model-edit.js";
import {
  PLATFORM_MODES,
  categoryIds,
  normalizeCategory,
  categoryLabel,
  categoryIcon,
  platformModeLabel,
  viewerSummary,
} from "./platform.js";
import { TEMPLATE_IDS } from "./templates.js";
import { normalizeModel, nextModelId, upsertModel, findModel } from "./models.js";

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_ZONE_PUSH_ATTEMPTS = COLLISION_CONFIG.maxPushAttempts;
const VARIABLE_TYPES = ["banner", "sticker"];

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const fmtVec = (v) => `[${(v || []).map(round2).join(", ")}]`;
const fmtSize = (s) => `${round2(s[0])}×${round2(s[1])}×${round2(s[2])}m`;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

function parseHex(value) {
  return typeof value === "string" && HEX_RE.test(value) ? value.toLowerCase() : null;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseVec3(value) {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const out = value.map((item) => Number(item));
  if (!out.every((n) => Number.isFinite(n))) return null;
  return out.map(round3);
}

const S = {
  str: (description) => ({ type: "string", description }),
  enum: (values, description) => ({ type: "string", enum: values, description }),
  num: (description) => ({ type: "number", description }),
  bool: (description) => ({ type: "boolean", description }),
  vec3: (description) => ({
    type: "array",
    items: { type: "number" },
    minItems: 3,
    maxItems: 3,
    description,
  }),
};

const TARGET_PARAM = S.str("대상: 'selected'(선택한 것, 기본값) | 'last'(방금 만든 것) | id | 이름/문구");
const ZONE_TARGET_PARAM = S.str("구역 대상: 'selected'(선택한 구역, 기본값) | 'last'(마지막 구역) | id(z_1…) | 구역 이름");

// ===================== 대상 해석·가드 =====================

function resolveZoneTarget(controller, target) {
  const zones = controller.zoneManager.list();
  const t = typeof target === "string" ? target.trim() : "selected";
  if (!t || t === "selected") {
    const sel = controller.zoneManager.get(controller.zoneManager.selectedId);
    return sel
      ? { zone: sel }
      : { error: { code: "not_found", message: "선택된 구역이 없습니다 — 구역을 탭해 선택하거나 구역 이름·id를 말해 주세요." } };
  }
  if (t === "last" || t === "lastCreated") {
    const last = zones[zones.length - 1];
    return last
      ? { zone: controller.zoneManager.get(last.id) }
      : { error: { code: "not_found", message: "장면에 구역이 없습니다 — 먼저 구역을 추가해 주세요." } };
  }
  const direct = controller.zoneManager.get(t);
  if (direct) return { zone: direct };
  const lower = t.toLowerCase();
  const exact = zones.find((z) => z.label.toLowerCase() === lower);
  if (exact) return { zone: controller.zoneManager.get(exact.id) };
  const partial = zones.filter((z) => {
    const label = z.label.toLowerCase();
    return label.includes(lower) || lower.includes(label);
  });
  if (partial.length === 1) return { zone: controller.zoneManager.get(partial[0].id) };
  if (partial.length > 1) {
    return {
      error: {
        code: "ambiguous",
        message: `“${t}”와 일치하는 구역이 여러 개입니다: ${partial.map((z) => z.label).join(", ")} — 더 정확히 말해 주세요.`,
      },
    };
  }
  return { error: { code: "not_found", message: `구역 “${t}”을(를) 찾지 못했습니다.` } };
}

function resolveEntityTarget(controller, target) {
  const list = controller.entityManager.list();
  const t = typeof target === "string" ? target.trim() : "selected";
  if (!t || t === "selected") {
    const sel = controller.entityManager.get(controller.entityManager.selectedId);
    return sel
      ? { entity: sel }
      : {
          error: {
            code: "not_found",
            message: "선택된 개체가 없습니다 — 장면에서 개체를 탭해 선택하거나 '방금 만든 거'라고 말해 주세요.",
          },
        };
  }
  if (t === "last" || t === "lastCreated") {
    const last = list[list.length - 1];
    return last
      ? { entity: controller.entityManager.get(last.id) }
      : { error: { code: "not_found", message: "장면에 개체가 없습니다." } };
  }
  const direct = controller.entityManager.get(t);
  if (direct) return { entity: direct };
  const lower = t.toLowerCase();
  const labelOf = (entity) => String(controller._entityLabel(entity) || "").toLowerCase();
  const exactLabel = list.filter((entity) => labelOf(entity) === lower);
  if (exactLabel.length === 1) return { entity: controller.entityManager.get(exactLabel[0].id) };
  const kindMatch = list.filter(
    (entity) => entity.kind === lower || String(ENTITY_CONFIG.labels[entity.kind] || "").toLowerCase() === lower
  );
  if (kindMatch.length === 1) return { entity: controller.entityManager.get(kindMatch[0].id) };
  if (kindMatch.length > 1) {
    return {
      error: {
        code: "ambiguous",
        message: `“${t}” 개체가 ${kindMatch.length}개입니다 — 하나를 선택하거나 문구·id 로 말해 주세요 (${kindMatch
          .map((e) => `${controller._entityLabel(e)} ${e.id}`)
          .join(", ")}).`,
      },
    };
  }
  const partial = list.filter((entity) => {
    const label = labelOf(entity);
    return label && (label.includes(lower) || lower.includes(label));
  });
  if (partial.length === 1) return { entity: controller.entityManager.get(partial[0].id) };
  if (partial.length > 1) {
    return {
      error: {
        code: "ambiguous",
        message: `“${t}”와 일치하는 개체가 여러 개입니다: ${partial.map((e) => `${controller._entityLabel(e)} ${e.id}`).join(", ")}.`,
      },
    };
  }
  return { error: { code: "not_found", message: `개체 “${t}”을(를) 찾지 못했습니다.` } };
}

function resolveChainTarget(controller, target) {
  const rules = controller.chains || [];
  if (rules.length === 0) return { error: { code: "no_chain", message: "연쇄 규칙이 없습니다 — 먼저 chain.create 로 만들어 주세요." } };
  const t = typeof target === "string" ? target.trim() : "";
  if (!t || t === "last" || t === "lastCreated") return { rule: rules[rules.length - 1] };
  if (/^\d+$/.test(t)) {
    const index = Number(t) - 1;
    return rules[index] ? { rule: rules[index] } : { error: { code: "not_found", message: `연쇄 규칙 번호 ${t} 가 없습니다 (1~${rules.length}).` } };
  }
  const byId = rules.find((rule) => rule.id === t) || rules.find((rule) => rule.id.startsWith(t));
  if (byId) return { rule: byId };
  return { error: { code: "not_found", message: `연쇄 규칙 “${t}”을(를) 찾지 못했습니다 — chain.list 로 id 를 확인해 주세요.` } };
}

function zoneGuard(controller, zone) {
  if (!zone) return { code: "not_found", message: "구역을 찾지 못했습니다." };
  if (controller._isForeignZone(zone)) {
    return {
      code: "foreign_owner",
      message: `“${zone.label}”은(는) ${zone.owner} 님이 만든 구역입니다 — 이 이름(${controller.creatorName})으로는 고칠 수 없습니다.`,
    };
  }
  return null;
}

function entityGuard(controller, entity) {
  if (!entity) return { code: "not_found", message: "개체를 찾지 못했습니다." };
  const zone = entity.zoneId ? controller.zoneManager.get(entity.zoneId) : null;
  if (controller._isForeignZone(zone)) {
    const label = controller._entityLabel(entity);
    return {
      code: "foreign_owner",
      message: `“${label}”은(는) ${zone.owner} 님의 구역 “${zone.label}” 안에 있어 고칠 수 없습니다.`,
    };
  }
  return null;
}

function entityLabelText(controller, entity) {
  return `${ENTITY_CONFIG.labels[entity.kind] || "개체"} “${controller._entityLabel(entity)}” (${entity.id})`;
}

function zoneLabelText(zone) {
  return `구역 “${zone.label}” (${zone.id})`;
}

// ===================== 충돌·배치 예측(순수 계산 — 상태를 바꾸지 않는다) =====================

function predictZoneAdd(controller, { center, size, rotationY = 0, allowPush = true }) {
  const candidate = zoneToObb({ center, size, rotationY });
  const obstacles = controller.zoneManager.obbs();
  const eps = controller.zoneManager.epsilon;
  let pushed = false;
  for (let attempt = 0; attempt < MAX_ZONE_PUSH_ATTEMPTS; attempt += 1) {
    const hit = obstacles.findIndex((obstacle) => obbIntersectInfo(candidate, obstacle, eps).hit);
    if (hit === -1) {
      return { ok: true, pushed, center: [...candidate.center], rotationY: candidate.rotationY };
    }
    if (!allowPush) break;
    const push = obbPushOut(candidate, obstacles[hit], eps);
    if (!push) break;
    candidate.center = [candidate.center[0] + push.delta[0], candidate.center[1], candidate.center[2] + push.delta[2]];
    pushed = true;
  }
  const blocked = obstacles
    .map((obstacle, index) => (obbIntersectInfo(candidate, obstacle, eps).hit ? index : -1))
    .filter((index) => index >= 0);
  return { ok: false, pushed, blocked, center: [...candidate.center] };
}

function zoneOverlapWithOthers(controller, zoneId, candidateZone) {
  const eps = controller.zoneManager.epsilon;
  const candidate = zoneToObb(candidateZone);
  const others = controller.zoneManager
    .list()
    .filter((z) => z.id !== zoneId)
    .map((z) => controller.zoneManager.obb(z.id));
  const blockedBy = [];
  others.forEach((obb, index) => {
    if (obbIntersectInfo(candidate, obb, eps).hit) {
      const other = controller.zoneManager.list().filter((z) => z.id !== zoneId)[index];
      blockedBy.push(other ? other.label : "다른 구역");
    }
  });
  return blockedBy;
}

function predictEntityPlacement(controller, { center, size, zoneId = null, extraObstacles = [] }) {
  const zoneBox = zoneId ? controller.zoneManager.box(zoneId) : null;
  const container = zoneBox ? shrinkBox(zoneBox, ENTITY_CONFIG.zoneMarginMeters) : null;
  const obstacles = controller.entityManager.boxes(null).concat((extraObstacles || []).map((item) => item.box || item));
  const predicted = resolvePlacement({
    box: boxFromCenterSize(center, size),
    obstacles,
    container,
    allowPush: false,
  });
  return { predicted, container };
}

function entityClassName(entity) {
  if (entity.text && entity.text.content) return `${ENTITY_CONFIG.labels[entity.kind] || "개체"} “${entity.text.content}”`;
  return `${ENTITY_CONFIG.labels[entity.kind] || "개체"} ${entity.id}`;
}

// ===================== 도구 정의 =====================

function defineTool(def) {
  return def;
}

const RAW_TOOLS = [
  // ---------- 구역 ----------
  defineTool({
    name: "zone.list",
    title: "구역 목록",
    category: "zone",
    write: false,
    history: false,
    requiresRunning: false,
    description: "현재 공간의 구역(이름·크기·회전·잠금·소유자)을 나열한다.",
    params: {},
    required: [],
    validate() {
      return { params: {}, preview: "구역 목록을 읽습니다." };
    },
    run(controller) {
      const zones = controller.zoneManager.list();
      const lines =
        zones.length === 0
          ? ["구역이 없습니다."]
          : zones.map(
              (z, i) =>
                `${i + 1}) ${z.label} (${z.id}) · ${fmtSize(z.size)} · 회전 ${Math.round(((z.rotationY || 0) * 180) / Math.PI)}°${
                  z.locked ? " · 잠김" : ""
                }${z.owner ? ` · 소유 ${z.owner}` : ""}`
            );
      return { message: `구역 ${zones.length}개 — ${lines.join(" / ")}`, result: { count: zones.length, zones } };
    },
  }),

  defineTool({
    name: "zone.create",
    title: "구역 추가",
    category: "zone",
    write: true,
    history: true,
    requiresRunning: true,
    description: "새 공간 구역을 만든다. 겹치면 충돌 규칙(allowPush)에 따라 옆으로 밀거나 거부한다.",
    params: {
      label: S.str("구역 이름(최대 16자, 생략 시 자동 번호)"),
      size: S.vec3("크기 [너비, 높이, 깊이] m (0.4~4.0, 생략 시 1.2×1.4×1.2)"),
      center: S.vec3("중심 월드 좌표 [x, y, z] m (생략 시 지금 바라보는 바닥 앞)"),
      rotationYDeg: S.num("Y축 회전 도(°), 15° 단위 권장"),
      color: S.str("구역 색 #RRGGBB"),
      allowPush: S.bool("겹칠 때 옆으로 밀어 배치할지(기본 true)"),
    },
    required: [],
    validate(controller, params) {
      const warnings = [];
      const conflicts = [];
      let label = null;
      if (params.label !== undefined) {
        if (typeof params.label !== "string" || !params.label.trim()) {
          return { error: { code: "invalid_params", message: "label 은 한 글자 이상의 문자열이어야 합니다." } };
        }
        label = params.label.trim().slice(0, ZONE_OBB_CONFIG.nameMaxLength);
        if (params.label.trim().length > ZONE_OBB_CONFIG.nameMaxLength) {
          warnings.push(`구역 이름은 ${ZONE_OBB_CONFIG.nameMaxLength}자로 줄였습니다.`);
        }
      }
      let size = [...ZONE_CONFIG.defaultSize];
      if (params.size !== undefined) {
        const parsed = parseVec3(params.size);
        if (!parsed) return { error: { code: "invalid_params", message: "size 는 [너비, 높이, 깊이] 숫자 3개여야 합니다." } };
        const clamped = parsed.map((v) => clamp(v, ZONE_CONFIG.minSize, ZONE_CONFIG.maxSize));
        if (clamped.some((v, i) => Math.abs(v - parsed[i]) > 1e-6)) {
          warnings.push(`구역 크기는 ${ZONE_CONFIG.minSize}~${ZONE_CONFIG.maxSize}m 안으로 맞췄습니다.`);
        }
        size = clamped.map(round3);
      }
      let rotationY = 0;
      let rotationYDeg = 0;
      if (params.rotationYDeg !== undefined) {
        const deg = Number(params.rotationYDeg);
        if (!Number.isFinite(deg)) return { error: { code: "invalid_params", message: "rotationYDeg 는 숫자(도)여야 합니다." } };
        rotationYDeg = round2(deg);
        rotationY = normalizeAngle((deg * Math.PI) / 180);
      }
      let color = null;
      if (params.color !== undefined) {
        color = parseHex(params.color);
        if (!color) return { error: { code: "invalid_params", message: "색은 #RRGGBB 형식(예: #59c3ff)이어야 합니다." } };
      }
      let center = null;
      if (params.center !== undefined) {
        center = parseVec3(params.center);
        if (!center) return { error: { code: "invalid_params", message: "center 는 [x, y, z] 숫자 3개여야 합니다." } };
      } else {
        const point = controller._surfacePoint(controller._pointerNdc);
        if (!point) {
          return { error: { code: "no_point", message: "구역을 놓을 바닥 지점을 찾지 못했습니다 — 평면을 비추거나 center 로 위치를 지정해 주세요." } };
        }
        center = [round3(point.x), round3(point.y + size[1] / 2 + ZONE_CONFIG.floorOffsetMeters), round3(point.z)];
      }
      const allowPush = params.allowPush === undefined ? true : Boolean(params.allowPush);
      const predicted = predictZoneAdd(controller, { center, size, rotationY, allowPush });
      if (!predicted.ok) {
        conflicts.push(
          `기존 구역과 겹칩니다 — 다른 위치(center)를 지정하거나 allowPush: true 로 밀어 배치할 수 있습니다.`
        );
      } else if (predicted.pushed) {
        warnings.push("다른 구역과 겹쳐 옆으로 밀어 배치합니다.");
      }
      const normalized = {
        label,
        size,
        center: predicted.ok ? predicted.center.map(round3) : center,
        rotationY,
        rotationYDeg,
        color,
        allowPush,
      };
      const preview = [
        label ? `구역 “${label}” 생성` : "새 구역 생성",
        `크기 ${fmtSize(size)}`,
        `중심 ${fmtVec(normalized.center)}`,
        rotationYDeg ? `회전 ${rotationYDeg}°` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      return { params: normalized, warnings, conflicts, preview, targetLabel: label ? `구역 “${label}”` : "새 구역" };
    },
    run(controller, params) {
      const result = controller.zoneManager.add({
        center: params.center,
        size: params.size,
        label: params.label,
        allowPush: params.allowPush,
        rotationY: params.rotationY,
        color: params.color,
        owner: controller.creatorName,
      });
      if (!result.ok) {
        return { ok: false, message: "구역을 만들지 못했습니다 — 기존 구역과 겹칩니다." };
      }
      const z = result.zone;
      return {
        ok: true,
        message: `${z.label} 생성 — ${fmtSize(z.size)}${result.pushed ? " (겹쳐서 옆으로 밀어 배치)" : ""}`,
        result: {
          zone: { id: z.id, label: z.label, center: [...z.center], size: [...z.size], rotationY: z.rotationY },
          pushed: Boolean(result.pushed),
        },
      };
    },
  }),

  defineTool({
    name: "zone.update",
    title: "구역 수정",
    category: "zone",
    write: true,
    history: true,
    requiresRunning: false,
    description: "구역의 이름·크기·회전·색·투명도·잠금을 바꾼다. 남의 구역(소유자 다름)·잠긴 구역은 보호된다(잠금 해제는 허용).",
    params: {
      target: ZONE_TARGET_PARAM,
      label: S.str("새 이름(최대 16자)"),
      size: S.vec3("새 크기 [너비, 높이, 깊이] m (0.4~4.0)"),
      rotationYDeg: S.num("새 Y축 회전 도(°, 절대값)"),
      center: S.vec3("새 중심 월드 좌표 [x, y, z] m"),
      color: S.str("구역 색 #RRGGBB"),
      opacity: S.num("투명도 0.15~1"),
      locked: S.bool("잠금 여부(true=잠금, false=잠금 해제)"),
    },
    required: [],
    validate(controller, params) {
      const resolved = resolveZoneTarget(controller, params.target);
      if (resolved.error) return { error: resolved.error };
      const zone = resolved.zone;
      const guard = zoneGuard(controller, zone);
      if (guard) return { error: guard };
      const keys = ["label", "size", "rotationYDeg", "center", "color", "opacity", "locked"].filter(
        (key) => params[key] !== undefined
      );
      if (keys.length === 0) {
        return { error: { code: "invalid_params", message: "바꿀 값을 하나 이상 지정해 주세요(label/size/rotationYDeg/center/color/opacity/locked)." } };
      }
      if (zone.locked) {
        const unlockOnly = keys.length === 1 && keys[0] === "locked" && params.locked === false;
        if (!unlockOnly) {
          return { error: { code: "locked", message: `“${zone.label}”은(는) 잠긴 구역입니다 — 먼저 locked: false 로 잠금을 풀어 주세요.` } };
        }
      }
      const warnings = [];
      const conflicts = [];
      const normalized = { target: zone.id };
      const changes = [];
      const candidate = {
        center: [...zone.center],
        size: [...zone.size],
        rotationY: zone.rotationY || 0,
      };
      if (params.label !== undefined) {
        if (typeof params.label !== "string" || !params.label.trim()) {
          return { error: { code: "invalid_params", message: "label 은 한 글자 이상의 문자열이어야 합니다." } };
        }
        normalized.label = params.label.trim().slice(0, ZONE_OBB_CONFIG.nameMaxLength);
        changes.push(`이름 “${normalized.label}”`);
      }
      if (params.size !== undefined) {
        const parsed = parseVec3(params.size);
        if (!parsed) return { error: { code: "invalid_params", message: "size 는 [너비, 높이, 깊이] 숫자 3개여야 합니다." } };
        const clamped = parsed.map((v) => clamp(v, ZONE_CONFIG.minSize, ZONE_CONFIG.maxSize)).map(round3);
        if (clamped.some((v, i) => Math.abs(v - parsed[i]) > 1e-6)) {
          warnings.push(`구역 크기는 ${ZONE_CONFIG.minSize}~${ZONE_CONFIG.maxSize}m 안으로 맞췄습니다.`);
        }
        normalized.size = clamped;
        candidate.center = [candidate.center[0], candidate.center[1] + (clamped[1] - zone.size[1]) / 2, candidate.center[2]];
        candidate.size = clamped;
        changes.push(`크기 ${fmtSize(clamped)}`);
      }
      if (params.rotationYDeg !== undefined) {
        const deg = Number(params.rotationYDeg);
        if (!Number.isFinite(deg)) return { error: { code: "invalid_params", message: "rotationYDeg 는 숫자(도)여야 합니다." } };
        normalized.rotationYDeg = round2(deg);
        candidate.rotationY = normalizeAngle((deg * Math.PI) / 180);
        changes.push(`회전 ${normalized.rotationYDeg}°`);
      }
      if (params.center !== undefined) {
        const parsed = parseVec3(params.center);
        if (!parsed) return { error: { code: "invalid_params", message: "center 는 [x, y, z] 숫자 3개여야 합니다." } };
        normalized.center = parsed;
        candidate.center = parsed;
        changes.push(`중심 ${fmtVec(parsed)}`);
      }
      if (params.color !== undefined) {
        const color = parseHex(params.color);
        if (!color) return { error: { code: "invalid_params", message: "색은 #RRGGBB 형식이어야 합니다." } };
        normalized.color = color;
        changes.push(`색 ${color}`);
      }
      if (params.opacity !== undefined) {
        const value = Number(params.opacity);
        if (!Number.isFinite(value)) return { error: { code: "invalid_params", message: "opacity 는 0.15~1 숫자여야 합니다." } };
        const clamped = clamp(value, 0.15, 1);
        if (Math.abs(clamped - value) > 1e-6) warnings.push("투명도는 0.15~1 사이로 맞췄습니다.");
        normalized.opacity = round2(clamped);
        changes.push(`투명도 ${Math.round(clamped * 100)}%`);
      }
      if (params.locked !== undefined) {
        if (typeof params.locked !== "boolean") return { error: { code: "invalid_params", message: "locked 는 true/false 여야 합니다." } };
        normalized.locked = params.locked;
        changes.push(params.locked ? "잠금" : "잠금 해제");
      }
      if (keys.some((key) => ["size", "rotationYDeg", "center"].includes(key))) {
        const blockedBy = zoneOverlapWithOthers(controller, zone.id, candidate);
        if (blockedBy.length > 0) {
          conflicts.push(`${blockedBy.map((n) => `“${n}”`).join(", ")} 구역과 겹칩니다 — 크기·회전·위치를 조정해 주세요.`);
        }
      }
      const preview = `${zoneLabelText(zone)} 수정 — ${changes.join(" · ")}`;
      return {
        params: normalized,
        warnings,
        conflicts,
        preview,
        targetLabel: `구역 “${zone.label}” (${zone.id})`,
      };
    },
    run(controller, params) {
      const zone = controller.zoneManager.get(params.target);
      if (!zone) return { ok: false, message: "구역을 찾지 못했습니다." };
      const done = [];
      if (params.size) {
        const delta = [
          params.size[0] - zone.size[0],
          params.size[1] - zone.size[1],
          params.size[2] - zone.size[2],
        ];
        const r = controller.zoneManager.resize(zone.id, delta);
        if (!r.ok) return { ok: false, message: "크기를 바꾸지 못했습니다 — 다른 구역과 겹칩니다." };
        done.push(`크기 ${fmtSize(zone.size)}`);
      }
      if (params.rotationYDeg !== undefined) {
        const targetRad = normalizeAngle((params.rotationYDeg * Math.PI) / 180);
        const r = controller.zoneManager.rotate(zone.id, targetRad - (zone.rotationY || 0));
        if (!r.ok) return { ok: false, message: "회전하지 못했습니다 — 다른 구역과 겹칩니다." };
        done.push(`회전 ${params.rotationYDeg}°`);
      }
      if (params.center) {
        const r = controller.zoneManager.move(zone.id, params.center);
        if (!r.ok) return { ok: false, message: "옮기지 못했습니다 — 다른 구역과 겹칩니다." };
        done.push(`중심 ${fmtVec(params.center)}`);
      }
      if (params.label) {
        controller.zoneManager.setName(zone.id, params.label);
        done.push(`이름 “${zone.label}”`);
      }
      if (params.color !== undefined || params.opacity !== undefined) {
        controller.zoneManager.setStyle(zone.id, {
          color: params.color === undefined ? null : params.color,
          opacity: params.opacity === undefined ? null : params.opacity,
        });
        done.push(params.color ? `색 ${params.color}` : `투명도 ${Math.round(zone.opacity * 100)}%`);
      }
      if (params.locked !== undefined) {
        controller.zoneManager.setLocked(zone.id, params.locked);
        done.push(params.locked ? "잠금" : "잠금 해제");
      }
      return {
        ok: true,
        message: `${zone.label} 수정 — ${done.join(" · ")}`,
        result: { zone: { id: zone.id, label: zone.label, center: [...zone.center], size: [...zone.size], rotationY: zone.rotationY } },
      };
    },
  }),

  defineTool({
    name: "zone.delete",
    title: "구역 삭제",
    category: "zone",
    write: true,
    history: true,
    requiresRunning: false,
    description: "구역을 삭제한다. 남의 구역(소유자 다름)·잠긴 구역은 삭제할 수 없다. 안의 개체는 남고 자유 배치로 풀린다.",
    params: { target: ZONE_TARGET_PARAM },
    required: [],
    validate(controller, params) {
      const resolved = resolveZoneTarget(controller, params.target);
      if (resolved.error) return { error: resolved.error };
      const zone = resolved.zone;
      const guard = zoneGuard(controller, zone);
      if (guard) return { error: guard };
      if (zone.locked) {
        return { error: { code: "locked", message: `“${zone.label}”은(는) 잠긴 구역입니다 — 먼저 locked: false 로 잠금을 풀어 주세요.` } };
      }
      const warnings = [];
      const inside = controller.entityManager.list().filter((entity) => entity.zoneId === zone.id).length;
      if (inside > 0) warnings.push(`구역 안 개체 ${inside}개는 남고 자유 배치로 풀립니다.`);
      return {
        params: { target: zone.id },
        warnings,
        preview: `${zoneLabelText(zone)} 삭제${inside > 0 ? ` · 안의 개체 ${inside}개는 유지` : ""}`,
        targetLabel: `구역 “${zone.label}” (${zone.id})`,
      };
    },
    run(controller, params) {
      const zone = controller.zoneManager.get(params.target);
      if (!zone) return { ok: false, message: "구역을 찾지 못했습니다." };
      const label = zone.label;
      const removed = controller.zoneManager.remove(zone.id);
      for (const entity of controller.entityManager.entities) {
        if (entity.zoneId === zone.id) entity.zoneId = null;
      }
      if (!removed) return { ok: false, message: "삭제할 구역이 없습니다." };
      return { ok: true, message: `${label}을(를) 삭제했습니다.`, result: { deleted: zone.id } };
    },
  }),

  // ---------- 개체/콘텐츠 ----------
  defineTool({
    name: "entity.list",
    title: "개체 목록",
    category: "entity",
    write: false,
    history: false,
    requiresRunning: false,
    description: "개체(광고·안내·위젯·아트) 목록을 카테고리·종류·숨김으로 걸러 나열한다.",
    params: {
      category: S.enum(["ad", "guide", "widget", "art"], "카테고리 필터"),
      kind: S.enum(Object.values(ENTITY_CONFIG.KINDS), "개체 종류 필터"),
      includeHidden: S.bool("숨긴 개체 포함(기본 true)"),
    },
    required: [],
    validate(controller, params) {
      return {
        params: { ...params },
        preview: "개체 목록을 읽습니다.",
      };
    },
    run(controller, params) {
      const includeHidden = params.includeHidden === undefined ? true : Boolean(params.includeHidden);
      const list = controller.entityManager.list().filter((entity) => {
        if (!includeHidden && entity.hidden) return false;
        if (params.category && normalizeCategory(entity.category, entity.kind) !== params.category) return false;
        if (params.kind && entity.kind !== params.kind) return false;
        return true;
      });
      const lines = list.map(
        (entity) =>
          `${controller._entityLabel(entity)} (${entity.id}) · ${ENTITY_CONFIG.labels[entity.kind] || entity.kind} · ${categoryLabel(
            normalizeCategory(entity.category, entity.kind)
          )}${entity.hidden ? " · 숨김" : ""}${entity.trigger ? " · 반응" : ""}`
      );
      const message = list.length === 0 ? "조건에 맞는 개체가 없습니다." : `개체 ${list.length}개 — ${lines.join(" / ")}`;
      return { message, result: { count: list.length, entities: list } };
    },
  }),

  defineTool({
    name: "entity.create",
    title: "개체 추가",
    category: "entity",
    write: true,
    history: true,
    requiresRunning: true,
    description:
      "광고·안내·위젯·아트 개체를 만든다. 종류: cube·sphere·pillar·panel·banner·sticker·image·model. 구역을 지정하면 그 안에(충돌·구역 경계 규칙대로) 놓는다.",
    params: {
      kind: S.enum(Object.values(ENTITY_CONFIG.KINDS), "개체 종류"),
      text: S.str("배너·스티커 문구(배너 40자·스티커 4자)"),
      category: S.enum(["ad", "guide", "widget", "art"], "콘텐츠 카테고리(기본: 종류별 기본 카테고리)"),
      zone: S.str("놓을 구역 id 또는 이름(생략 시 바닥 지점/가장 가까운 구역)"),
      size: S.vec3("크기 [너비, 높이, 깊이] m"),
      position: S.vec3("중심 월드 좌표 [x, y, z] m (생략 시 지금 보이는 바닥 앞)"),
    },
    required: ["kind"],
    validate(controller, params) {
      const kinds = Object.values(ENTITY_CONFIG.KINDS);
      if (!kinds.includes(params.kind)) {
        return { error: { code: "invalid_params", message: `kind 는 ${kinds.join(", ")} 중 하나여야 합니다.` } };
      }
      const kind = params.kind;
      const warnings = [];
      const conflicts = [];
      const baseSize = ENTITY_CONFIG.defaultSizes[kind] || ENTITY_CONFIG.defaultSizes.cube;
      let size = [...baseSize];
      if (params.size !== undefined) {
        const parsed = parseVec3(params.size);
        if (!parsed) return { error: { code: "invalid_params", message: "size 는 [너비, 높이, 깊이] 숫자 3개여야 합니다." } };
        if (parsed.some((v) => v <= 0.01 || v > 8)) {
          return { error: { code: "invalid_params", message: "size 각 값은 0.01m 초과 ~ 8m 이하여야 합니다." } };
        }
        size = parsed;
      }
      let textSpec = null;
      if (VARIABLE_TYPES.includes(kind)) {
        const isSticker = kind === "sticker";
        const maxLength = isSticker ? TEXT_CONFIG.stickerMaxLength : TEXT_CONFIG.maxLength;
        const rawText =
          params.text !== undefined
            ? params.text
            : isSticker
              ? controller.stickerGlyph || TEXT_CONFIG.glyphs[0]
              : controller.bannerText || "WELCOME";
        if (typeof rawText !== "string") {
          return { error: { code: "invalid_params", message: "text 는 문자열이어야 합니다." } };
        }
        if (Array.from(rawText.trim()).length > maxLength) {
          warnings.push(`문구는 ${maxLength}자로 줄였습니다.`);
        }
        textSpec = normalizeTextSpec(rawText, kind);
        if (!textSpec) {
          return { error: { code: "invalid_params", message: `${isSticker ? "스티커" : "배너"} 문구를 비울 수 없습니다 — 한 글자 이상 입력해 주세요.` } };
        }
      } else if (params.text !== undefined) {
        return { error: { code: "invalid_params", message: "text 는 배너·스티커에만 쓸 수 있습니다 — 다른 종류는 문구가 없습니다." } };
      }
      let category = null;
      if (params.category !== undefined) {
        if (!categoryIds().includes(params.category)) {
          return { error: { code: "invalid_params", message: `category 는 ${categoryIds().join(", ")} 중 하나여야 합니다.` } };
        }
        category = params.category;
      }
      category = normalizeCategory(category, kind);

      let zone = null;
      let zoneId = null;
      let container = null;
      let extraObstacles = [];
      if (params.zone !== undefined) {
        if (typeof params.zone !== "string" || !params.zone.trim()) {
          return { error: { code: "invalid_params", message: "zone 은 구역 id 또는 이름이어야 합니다." } };
        }
        const resolvedZone = resolveZoneTarget(controller, params.zone);
        if (resolvedZone.error) return { error: resolvedZone.error };
        zone = resolvedZone.zone;
        const foreign = zoneGuard(controller, zone);
        if (foreign) return { error: foreign };
        zoneId = zone.id;
      }

      const margin = ENTITY_CONFIG.zoneMarginMeters;
      let center = null;
      let explicitPosition = null;
      if (params.position !== undefined) {
        explicitPosition = parseVec3(params.position);
        if (!explicitPosition) return { error: { code: "invalid_params", message: "position 은 [x, y, z] 숫자 3개여야 합니다." } };
      }

      if (zoneId) {
        const zoneBox = controller.zoneManager.box(zoneId);
        const z = controller.zoneManager.get(zoneId);
        let cx;
        let cy;
        let cz;
        if (explicitPosition) {
          [cx, cy, cz] = explicitPosition;
        } else {
          cx = zoneBox ? (zoneBox.min[0] + zoneBox.max[0]) / 2 : z.center[0];
          cy = zoneBox ? zoneBox.min[1] + size[1] / 2 + margin : z.center[1];
          cz = zoneBox ? (zoneBox.min[2] + zoneBox.max[2]) / 2 : z.center[2];
        }
        center = controller.zoneManager.isRotated(zoneId)
          ? controller.zoneManager.clampCenter(zoneId, [cx, cy, cz], size, margin)
          : [cx, cy, cz];
        container = zoneBox ? shrinkBox(zoneBox, margin) : null;
      } else if (explicitPosition) {
        center = explicitPosition;
        extraObstacles = controller.zoneManager
          .list()
          .map((z) => ({ id: z.id, box: boxFromCenterSize(z.center, z.size) }));
      } else {
        const point = controller._surfacePoint(controller._pointerNdc);
        if (!point) {
          return { error: { code: "no_point", message: "개체를 놓을 바닥 지점을 찾지 못했습니다 — position 으로 좌표를 지정해 주세요." } };
        }
        const zoneAt = controller.zoneManager.findAtPoint(
          [point.x, point.y, point.z],
          ZONE_CONFIG.floorOffsetMeters + 0.2
        );
        if (zoneAt) {
          const foreign = zoneGuard(controller, zoneAt);
          if (foreign) return { error: foreign };
          zoneId = zoneAt.id;
          zone = zoneAt;
          const zoneBox = controller.zoneManager.box(zoneId);
          container = zoneBox ? shrinkBox(zoneBox, margin) : null;
          const cy = zoneBox ? zoneBox.min[1] + size[1] / 2 + margin : point.y + size[1] / 2 + ENTITY_CONFIG.placeLiftMeters;
          center = controller.zoneManager.isRotated(zoneId)
            ? controller.zoneManager.clampCenter(zoneId, [point.x, cy, point.z], size, margin)
            : [point.x, cy, point.z];
        } else {
          center = [point.x, point.y + size[1] / 2 + ENTITY_CONFIG.placeLiftMeters, point.z];
          extraObstacles = controller.zoneManager
            .list()
            .map((z) => ({ id: z.id, box: boxFromCenterSize(z.center, z.size) }));
        }
      }
      const { predicted } = predictEntityPlacement(controller, { center, size, zoneId, extraObstacles });
      if (!predicted.ok) {
        conflicts.push(
          predicted.reason === "tooLarge"
            ? "구역보다 개체가 큽니다 — 더 큰 구역을 고르거나 size 를 줄여 주세요."
            : "다른 개체와 겹칩니다 — 다른 위치(position)를 지정해 주세요."
        );
      }
      const finalCenter = predicted.ok ? boxCenter(predicted.box).map(round3) : center.map(round3);
      if (predicted.clamped) warnings.push("구역 경계 안으로 위치를 맞췄습니다.");
      const normalized = {
        kind,
        text: textSpec ? textSpec.content : null,
        category,
        zoneId,
        size,
        center: finalCenter,
      };
      const kindLabel = ENTITY_CONFIG.labels[kind] || kind;
      const targetLabel = `새 ${kindLabel}${textSpec ? ` “${textSpec.content}”` : ""}`;
      const preview = [
        `개체 생성: ${kindLabel}${textSpec ? ` “${textSpec.content}”` : ""}`,
        `카테고리 ${categoryIcon(category)} ${categoryLabel(category)}`,
        `크기 ${fmtSize(size)}`,
        `위치 ${fmtVec(finalCenter)}`,
        zone ? `구역 “${zone.label}”` : "자유 배치",
      ].join(" · ");
      return { params: normalized, warnings, conflicts, preview, targetLabel };
    },
    run(controller, params) {
      let imageId = null;
      let modelId = null;
      if (params.kind === "image") {
        const asset = controller._ensurePresetAsset(controller.selectedAssetPreset);
        if (!asset) return { ok: false, message: "이미지 자산을 준비하지 못했습니다 — 다시 시도해 주세요." };
        imageId = asset.id;
      }
      if (params.kind === "model") {
        const presetId = controller.selectedModelPreset;
        let model = (controller.models || []).find((m) => m.format === "preset" && m.presetId === presetId);
        if (!model) {
          const meta = MODEL_CONFIG.presets.find((preset) => preset.id === presetId) || MODEL_CONFIG.presets[0];
          model = normalizeModel(
            { id: nextModelId(controller.models, `preset_${meta.id}`), name: meta.name, format: "preset", presetId: meta.id },
            { index: (controller.models || []).length }
          );
          if (model) controller.models = upsertModel(controller.models || [], model);
        }
        if (!model) return { ok: false, message: "3D 모델을 준비하지 못했습니다 — [모델 올리기]나 샘플 프리셋을 다시 골라 주세요." };
        modelId = (findModel(controller.models, model.id) || model).id;
      }
      const zoneBox = params.zoneId ? controller.zoneManager.box(params.zoneId) : null;
      const container = zoneBox ? shrinkBox(zoneBox, ENTITY_CONFIG.zoneMarginMeters) : null;
      const extraObstacles = params.zoneId
        ? []
        : controller.zoneManager.list().map((z) => ({ id: z.id, box: boxFromCenterSize(z.center, z.size) }));
      const textSpec = params.text ? normalizeTextSpec({ content: params.text }, params.kind) : null;
      const result = controller.entityManager.place({
        kind: params.kind,
        center: params.center,
        size: params.size,
        zoneId: params.zoneId,
        container,
        extraObstacles,
        text: textSpec,
        rotationY: 0,
        imageId,
        modelId,
        category: params.category,
      });
      if (!result.ok) {
        return { ok: false, message: result.reason === "tooLarge" ? "구역보다 개체가 큽니다." : "다른 개체와 겹쳐 놓지 못했습니다." };
      }
      const entity = result.entity;
      return {
        ok: true,
        message: `${entityClassName(entity)} 배치 — ${categoryLabel(normalizeCategory(entity.category, entity.kind))} · ${fmtSize(entity.size)}`,
        result: { entity: { id: entity.id, kind: entity.kind, category: entity.category, center: [...entity.center], size: [...entity.size] } },
      };
    },
  }),

  defineTool({
    name: "entity.update",
    title: "개체 정보 변경",
    category: "entity",
    write: true,
    history: true,
    requiresRunning: false,
    description: "개체의 문구(배너·스티커)·카테고리·숨김·충돌 정책을 바꾼다. 남의 구역 안 개체는 보호된다.",
    params: {
      target: TARGET_PARAM,
      text: S.str("새 문구(배너·스티커만)"),
      category: S.enum(["ad", "guide", "widget", "art"], "새 카테고리(레이어)"),
      hidden: S.bool("숨김 여부"),
      collisionPolicy: S.enum(Object.values(MOTION_CONFIG.POLICIES), "충돌 정책(hold·reflect·detour·allow)"),
    },
    required: [],
    validate(controller, params) {
      const resolved = resolveEntityTarget(controller, params.target);
      if (resolved.error) return { error: resolved.error };
      const entity = resolved.entity;
      const guard = entityGuard(controller, entity);
      if (guard) return { error: guard };
      const warnings = [];
      const normalized = { target: entity.id };
      const changes = [];
      if (params.text !== undefined) {
        if (!VARIABLE_TYPES.includes(entity.kind)) {
          return { error: { code: "invalid_params", message: "text 는 배너·스티커에만 바꿀 수 있습니다 — 다른 종류는 문구가 없습니다." } };
        }
        if (typeof params.text !== "string" || !params.text.trim()) {
          return { error: { code: "invalid_params", message: "문구를 비울 수 없습니다 — 한 글자 이상 입력해 주세요." } };
        }
        const maxLength = entity.kind === "sticker" ? TEXT_CONFIG.stickerMaxLength : TEXT_CONFIG.maxLength;
        if (Array.from(params.text.trim()).length > maxLength) warnings.push(`문구는 ${maxLength}자로 줄였습니다.`);
        const spec = normalizeTextSpec(params.text, entity.kind);
        if (!spec) return { error: { code: "invalid_params", message: "문구를 바꿀 수 없습니다." } };
        normalized.text = spec.content;
        changes.push(`문구 “${spec.content}”`);
      }
      if (params.category !== undefined) {
        if (!categoryIds().includes(params.category)) {
          return { error: { code: "invalid_params", message: `category 는 ${categoryIds().join(", ")} 중 하나여야 합니다.` } };
        }
        normalized.category = params.category;
        changes.push(`카테고리 ${categoryIcon(params.category)} ${categoryLabel(params.category)}`);
      }
      if (params.hidden !== undefined) {
        if (typeof params.hidden !== "boolean") return { error: { code: "invalid_params", message: "hidden 은 true/false 여야 합니다." } };
        normalized.hidden = params.hidden;
        changes.push(params.hidden ? "숨김" : "보이기");
      }
      if (params.collisionPolicy !== undefined) {
        const policies = Object.values(MOTION_CONFIG.POLICIES);
        if (!policies.includes(params.collisionPolicy)) {
          return { error: { code: "invalid_params", message: `collisionPolicy 는 ${policies.join(", ")} 중 하나여야 합니다.` } };
        }
        normalized.collisionPolicy = params.collisionPolicy;
        changes.push(`충돌 정책 ${MOTION_CONFIG.policyLabels[params.collisionPolicy] || params.collisionPolicy}`);
      }
      if (changes.length === 0) {
        return { error: { code: "invalid_params", message: "바꿀 값을 하나 이상 지정해 주세요(text/category/hidden/collisionPolicy)." } };
      }
      return {
        params: normalized,
        warnings,
        preview: `${entityLabelText(controller, entity)} 수정 — ${changes.join(" · ")}`,
        targetLabel: entityLabelText(controller, entity),
      };
    },
    run(controller, params) {
      const entity = controller.entityManager.get(params.target);
      if (!entity) return { ok: false, message: "개체를 찾지 못했습니다." };
      const done = [];
      if (params.text !== undefined) {
        const spec = controller.entityManager.setText(entity.id, params.text);
        if (!spec) return { ok: false, message: "문구를 바꿀 수 없습니다." };
        if (entity.kind === "banner") controller.bannerText = spec.content;
        else controller.stickerGlyph = spec.content;
        done.push(`문구 “${spec.content}”`);
      }
      if (params.category !== undefined) {
        controller.entityManager.setCategory(entity.id, params.category);
        done.push(`카테고리 ${categoryLabel(params.category)}`);
      }
      if (params.hidden !== undefined) {
        controller.entityManager.setHidden(entity.id, params.hidden);
        done.push(params.hidden ? "숨김" : "보이기");
      }
      if (params.collisionPolicy !== undefined) {
        controller.entityManager.setMotionPolicy(entity.id, params.collisionPolicy);
        done.push(`충돌 정책 ${MOTION_CONFIG.policyLabels[params.collisionPolicy] || params.collisionPolicy}`);
      }
      return { ok: true, message: `${entityClassName(entity)} 수정 — ${done.join(" · ")}`, result: { entityId: entity.id } };
    },
  }),

  defineTool({
    name: "entity.delete",
    title: "개체 삭제",
    category: "entity",
    write: true,
    history: true,
    requiresRunning: false,
    description: "개체를 삭제한다. 남의 구역 안 개체는 삭제할 수 없다. 되돌리기로 복구할 수 있다.",
    params: { target: TARGET_PARAM },
    required: [],
    validate(controller, params) {
      const resolved = resolveEntityTarget(controller, params.target);
      if (resolved.error) return { error: resolved.error };
      const entity = resolved.entity;
      const guard = entityGuard(controller, entity);
      if (guard) return { error: guard };
      return {
        params: { target: entity.id },
        preview: `${entityLabelText(controller, entity)} 삭제`,
        targetLabel: entityLabelText(controller, entity),
      };
    },
    run(controller, params) {
      const entity = controller.entityManager.get(params.target);
      if (!entity) return { ok: false, message: "개체를 찾지 못했습니다." };
      const text = entityClassName(entity);
      const removed = controller.entityManager.remove(entity.id);
      if (!removed) return { ok: false, message: "삭제할 개체가 없습니다." };
      return { ok: true, message: `${text}을(를) 삭제했습니다.`, result: { deleted: entity.id } };
    },
  }),

  defineTool({
    name: "entity.transform",
    title: "개체 이동·크기·회전",
    category: "entity",
    write: true,
    history: true,
    requiresRunning: false,
    description:
      "개체를 옮기고(move 상대 이동 / position 절대 좌표), 크기를 바꾸고(scale 배율 / size 절대 크기), Y축으로 회전한다(rotateDeltaDeg 상대 / rotateYDeg 절대). 구역 경계·다른 개체와의 충돌 검사를 통과해야 한다.",
    params: {
      target: TARGET_PARAM,
      move: S.vec3("상대 이동량 [dx, dy, dz] m (+X 오른쪽, +Y 위, -Z 앞)"),
      position: S.vec3("절대 중심 좌표 [x, y, z] m"),
      scale: S.num("크기 배율(1.25 = 25% 확대, 0.8 = 축소)"),
      size: S.vec3("절대 크기 [너비, 높이, 깊이] m"),
      rotateYDeg: S.num("절대 Y축 회전 도(°)"),
      rotateDeltaDeg: S.num("상대 Y축 회전 도(°), +는 반시계"),
    },
    required: [],
    validate(controller, params) {
      const resolved = resolveEntityTarget(controller, params.target);
      if (resolved.error) return { error: resolved.error };
      const entity = resolved.entity;
      const guard = entityGuard(controller, entity);
      if (guard) return { error: guard };
      const warnings = [];
      const conflicts = [];
      const keys = ["move", "position", "scale", "size", "rotateYDeg", "rotateDeltaDeg"].filter(
        (key) => params[key] !== undefined
      );
      if (keys.length === 0) {
        return { error: { code: "invalid_params", message: "move/position/scale/size/rotateYDeg/rotateDeltaDeg 중 하나 이상 지정해 주세요." } };
      }
      const normalized = { target: entity.id };
      const changes = [];
      let targetCenter = [...entity.center];
      let targetSize = [...entity.size];
      if (params.position !== undefined) {
        const parsed = parseVec3(params.position);
        if (!parsed) return { error: { code: "invalid_params", message: "position 은 [x, y, z] 숫자 3개여야 합니다." } };
        targetCenter = parsed;
        normalized.position = parsed;
      } else if (params.move !== undefined) {
        const delta = parseVec3(params.move);
        if (!delta) return { error: { code: "invalid_params", message: "move 는 [dx, dy, dz] 숫자 3개여야 합니다." } };
        if (delta.every((v) => Math.abs(v) < 1e-9)) {
          return { error: { code: "invalid_params", message: "move 가 0입니다 — 이동량을 지정해 주세요." } };
        }
        targetCenter = [entity.center[0] + delta[0], entity.center[1] + delta[1], entity.center[2] + delta[2]];
        normalized.move = delta;
      }
      if (params.size !== undefined) {
        const parsed = parseVec3(params.size);
        if (!parsed) return { error: { code: "invalid_params", message: "size 는 [너비, 높이, 깊이] 숫자 3개여야 합니다." } };
        if (parsed.some((v) => v <= 0.005 || v > 8)) {
          return { error: { code: "invalid_params", message: "size 각 값은 0.005m 초과 ~ 8m 여하여야 합니다." } };
        }
        targetSize = parsed;
        normalized.size = parsed;
      } else if (params.scale !== undefined) {
        const scale = Number(params.scale);
        if (!Number.isFinite(scale) || scale <= 0) {
          return { error: { code: "invalid_params", message: "scale 은 0보다 큰 숫자(배율)여야 합니다." } };
        }
        const base = ENTITY_CONFIG.defaultSizes[entity.kind] || ENTITY_CONFIG.defaultSizes.cube;
        const raw = [entity.size[0] * scale, entity.size[1] * scale, entity.size[2] * scale];
        targetSize = raw.map((value, axis) =>
          round3(
            Math.min(
              ENTITY_CONFIG.maxScale * base[axis],
              Math.max(ENTITY_CONFIG.minScale * base[axis] * 0.2, value)
            )
          )
        );
        if (targetSize.some((value, axis) => Math.abs(value - raw[axis]) > 1e-4)) {
          warnings.push(`크기는 기본 크기의 ${ENTITY_CONFIG.minScale * 0.2}~${ENTITY_CONFIG.maxScale}배 안으로 맞췄습니다.`);
        }
        normalized.scale = round3(scale);
        normalized.echoSize = targetSize;
      }
      const currentRotationY = entity.pose ? entity.pose.rotationY || 0 : 0;
      if (params.rotateYDeg !== undefined) {
        const deg = Number(params.rotateYDeg);
        if (!Number.isFinite(deg)) return { error: { code: "invalid_params", message: "rotateYDeg 는 숫자(도)여야 합니다." } };
        normalized.rotateRad = normalizeAngle((deg * Math.PI) / 180);
        normalized.rotateYDeg = round2(deg);
      } else if (params.rotateDeltaDeg !== undefined) {
        const deg = Number(params.rotateDeltaDeg);
        if (!Number.isFinite(deg)) return { error: { code: "invalid_params", message: "rotateDeltaDeg 는 숫자(도)여야 합니다." } };
        normalized.rotateRad = normalizeAngle(currentRotationY + (deg * Math.PI) / 180);
        normalized.rotateDeltaDeg = round2(deg);
      }
      const moved = params.position !== undefined || params.move !== undefined;
      const resized = params.size !== undefined || params.scale !== undefined;
      if (moved || resized) {
        const container = controller._zoneContainerFor(entity);
        const extra = controller._extraObstaclesFor(entity);
        const obstacles = controller.entityManager
          .boxes(entity.id)
          .concat(extra.map((item) => item.box || item));
        const predicted = resolvePlacement({
          box: boxFromCenterSize(targetCenter, targetSize),
          obstacles,
          container,
          allowPush: false,
        });
        if (!predicted.ok) {
          conflicts.push(
            predicted.reason === "tooLarge"
              ? "구역을 벗어날 만큼 큽니다 — 구역을 키우거나 크기를 줄여 주세요."
              : "다른 개체와 겹칩니다 — 다른 위치나 크기를 지정해 주세요."
          );
        } else {
          const finalCenter = boxCenter(predicted.box).map(round3);
          if (moved) normalized.position = finalCenter;
          if (predicted.clamped) warnings.push("구역 경계 안으로 위치를 맞췄습니다.");
        }
      }
      // 0.39.0 — 회전(OBB) 충돌 검사: 회전한 바닥 사각형이 이웃 개체·구역과 겹치면 충돌로 막는다
      if (normalized.rotateRad !== undefined) {
        const fitCenter = normalized.position || targetCenter;
        const fitSize = normalized.size || targetSize;
        const fit =
          typeof controller.checkEntityRotationFit === "function"
            ? controller.checkEntityRotationFit(entity, { center: fitCenter, size: fitSize, rotationY: normalized.rotateRad })
            : [];
        for (const item of fit) {
          conflicts.push(
            item.type === "zone"
              ? `구역 “${item.label}” 밖으로 벗어납니다 — 회전을 줄이거나 구역을 키워 주세요.`
              : `“${item.label}” 와(과) 겹칩니다 — 회전을 줄이거나 위치를 옮겨 주세요.`
          );
        }
      }
      if (moved) changes.push(params.position !== undefined && normalized.position ? `위치 ${fmtVec(normalized.position)}` : `이동 ${fmtVec(normalized.move)}`);
      if (resized) changes.push(`크기 ${fmtSize(targetSize)}${params.scale !== undefined ? ` (${params.scale}배)` : ""}`);
      if (params.scale !== undefined) normalized.size = targetSize;
      if (normalized.rotateYDeg !== undefined) changes.push(`회전 ${normalized.rotateYDeg}°`);
      else if (normalized.rotateDeltaDeg !== undefined) changes.push(`회전 ${normalized.rotateDeltaDeg > 0 ? "+" : ""}${normalized.rotateDeltaDeg}°`);
      return {
        params: normalized,
        warnings,
        conflicts,
        preview: `${entityLabelText(controller, entity)} 변형 — ${changes.join(" · ")}`,
        targetLabel: entityLabelText(controller, entity),
      };
    },
    run(controller, params) {
      const entity = controller.entityManager.get(params.target);
      if (!entity) return { ok: false, message: "개체를 찾지 못했습니다." };
      const container = controller._zoneContainerFor(entity);
      const extra = controller._extraObstaclesFor(entity);
      const done = [];
      if (params.position) {
        const r = controller.entityManager.moveTo(entity.id, params.position, { container, extraObstacles: extra });
        if (!r.ok) return { ok: false, message: "옮기지 못했습니다 — 다른 개체와 겹치거나 구역 밖입니다." };
        done.push(`위치 ${fmtVec(entity.center)}`);
      }
      if (params.size) {
        const r = controller.entityManager.resize(entity.id, params.size, { container, extraObstacles: extra });
        if (!r.ok) return { ok: false, message: "크기를 바꾸지 못했습니다 — 다른 개체와 겹치거나 구역보다 큽니다." };
        done.push(`크기 ${fmtSize(entity.size)}`);
      }
      if (params.rotateRad !== undefined) {
        controller.entityManager.setPose(entity.id, { rotationY: params.rotateRad });
        done.push(`회전 ${Math.round((params.rotateRad * 180) / Math.PI)}°`);
      }
      return { ok: true, message: `${entityClassName(entity)} 변형 — ${done.join(" · ")}`, result: { entityId: entity.id } };
    },
  }),

  defineTool({
    name: "entity.style",
    title: "개체 스타일 변경",
    category: "entity",
    write: true,
    history: true,
    requiresRunning: false,
    description:
      "개체의 스타일을 바꾼다. 배너·스티커는 글자 색(textColor/color)·배경색(background), 3D 모델은 틴트(tint/color)·재질 프리셋(preset)·거칠기/금속성/발광(roughness/metalness/emissive)을 지원한다.",
    params: {
      target: TARGET_PARAM,
      color: S.str("색 #RRGGBB (배너·스티커=글자 색, 모델=틴트)"),
      textColor: S.str("글자 색 #RRGGBB (배너·스티커)"),
      background: S.str("글자 배경 색 #RRGGBB (배너·스티커)"),
      tint: S.str("모델 틴트 #RRGGBB (3D 모델)"),
      preset: S.enum(MODEL_EDIT_CONFIG.stylePresets.map((item) => item.id), "3D 모델 재질 프리셋"),
      roughness: S.num("재질 거칠기 0~1 (3D 모델)"),
      metalness: S.num("재질 금속성 0~1 (3D 모델)"),
      emissive: S.num("재질 발광 0~1 (3D 모델)"),
    },
    required: [],
    validate(controller, params) {
      const resolved = resolveEntityTarget(controller, params.target);
      if (resolved.error) return { error: resolved.error };
      const entity = resolved.entity;
      const guard = entityGuard(controller, entity);
      if (guard) return { error: guard };
      const isTextKind = VARIABLE_TYPES.includes(entity.kind);
      const isModel = entity.kind === "model";
      const materialKeys = ["preset", "roughness", "metalness", "emissive"].filter((key) => params[key] !== undefined);
      const hexKeys = ["textColor", "background", "tint", "color"].filter((key) => params[key] !== undefined);
      if (hexKeys.length === 0 && materialKeys.length === 0) {
        return { error: { code: "invalid_params", message: "바꿀 스타일을 지정해 주세요 — color/textColor/background/tint/preset/roughness/metalness/emissive." } };
      }
      const warnings = [];
      const normalized = { target: entity.id };
      const parts = [];
      for (const key of hexKeys) {
        const hex = parseHex(params[key]);
        if (!hex) return { error: { code: "invalid_params", message: `${key} 색은 #RRGGBB 형식(예: #ffd166)이어야 합니다.` } };
        if ((key === "textColor" || key === "background") && !isTextKind) {
          return { error: { code: "invalid_params", message: `${key} 는 배너·스티커에만 쓸 수 있습니다 — 3D 모델은 tint/재질을 쓰세요.` } };
        }
        if ((key === "tint" || key === "color") && !isModel && !(key === "color" && isTextKind)) {
          return {
            error: {
              code: "invalid_params",
              message: "이 개체 종류는 색 설정을 지원하지 않습니다 — 배너·스티커(글자 색)와 3D 모델(틴트)만 바꿀 수 있습니다.",
            },
          };
        }
        if (isTextKind && !entity.text && (key === "textColor" || key === "background" || key === "color")) {
          return { error: { code: "invalid_params", message: "문구가 없는 개체에는 글자 스타일을 적용할 수 없습니다." } };
        }
      }
      if (params.textColor !== undefined) {
        normalized.textColor = parseHex(params.textColor);
        parts.push(`글자 색 ${normalized.textColor}`);
      }
      if (params.background !== undefined) {
        normalized.background = parseHex(params.background);
        parts.push(`배경 ${normalized.background}`);
      }
      if (params.tint !== undefined || (params.color !== undefined && isModel)) {
        normalized.tint = parseHex(params.tint !== undefined ? params.tint : params.color);
        parts.push(`틴트 ${normalized.tint}`);
      }
      if (params.color !== undefined && isTextKind && params.textColor === undefined) {
        normalized.textColor = parseHex(params.color);
        parts.push(`글자 색 ${normalized.textColor}`);
      }
      if (materialKeys.length > 0 && !isModel) {
        return { error: { code: "invalid_params", message: "preset/roughness/metalness/emissive 는 3D 모델에만 쓸 수 있습니다." } };
      }
      const presetIds = MODEL_EDIT_CONFIG.stylePresets.map((item) => item.id);
      if (params.preset !== undefined) {
        if (!presetIds.includes(params.preset)) {
          return { error: { code: "invalid_params", message: `preset 은 ${presetIds.join(", ")} 중 하나여야 합니다.` } };
        }
        normalized.preset = params.preset;
        parts.push(`재질 ${(MODEL_EDIT_CONFIG.stylePresets.find((item) => item.id === params.preset) || {}).label || params.preset}`);
      }
      for (const key of ["roughness", "metalness", "emissive"]) {
        if (params[key] === undefined) continue;
        const value = Number(params[key]);
        if (!Number.isFinite(value)) return { error: { code: "invalid_params", message: `${key} 는 0~1 숫자여야 합니다.` } };
        const clamped = clamp(value, 0, 1);
        if (Math.abs(clamped - value) > 1e-6) warnings.push(`${key} 는 0~1 안으로 맞췄습니다.`);
        normalized[key] = round2(clamped);
        parts.push(`${key} ${round2(clamped)}`);
      }
      return {
        params: normalized,
        warnings,
        preview: `${entityLabelText(controller, entity)} 스타일 — ${parts.join(" · ")}`,
        targetLabel: entityLabelText(controller, entity),
      };
    },
    run(controller, params) {
      const entity = controller.entityManager.get(params.target);
      if (!entity) return { ok: false, message: "개체를 찾지 못했습니다." };
      const done = [];
      if (params.textColor || params.background) {
        const nextText = { ...(entity.text || {}) };
        if (params.textColor) {
          nextText.color = params.textColor;
          done.push(`글자 색 ${params.textColor}`);
        }
        if (params.background) {
          nextText.background = params.background;
          done.push(`배경 ${params.background}`);
        }
        entity.text = nextText;
      }
      const touchesModel =
        params.tint !== undefined ||
        params.preset !== undefined ||
        params.roughness !== undefined ||
        params.metalness !== undefined ||
        params.emissive !== undefined;
      if (touchesModel) {
        let style = normalizeModelStyle(entity.modelStyle || null);
        if (params.preset) style = setModelStylePreset(style, params.preset);
        if (params.tint) style = setModelTint(style, params.tint);
        const patch = {};
        if (params.roughness !== undefined) patch.roughness = params.roughness;
        if (params.metalness !== undefined) patch.metalness = params.metalness;
        if (params.emissive !== undefined) patch.emissive = params.emissive;
        const nextStyle = normalizeModelStyle({ ...style, ...patch });
        controller.entityManager.setModelStyle(entity.id, nextStyle);
        if (params.tint) done.push(`틴트 ${params.tint}`);
        if (params.roughness !== undefined) done.push(`거칠기 ${nextStyle.roughness}`);
        if (params.metalness !== undefined) done.push(`금속성 ${nextStyle.metalness}`);
        if (params.emissive !== undefined) done.push(`발광 ${nextStyle.emissive}`);
      }
      return {
        ok: true,
        message: `${entityClassName(entity)} 스타일 — ${done.join(" · ")}`,
        result: { entityId: entity.id, text: entity.text ? { ...entity.text } : null, modelStyle: entity.modelStyle ? { ...entity.modelStyle } : null },
      };
    },
  }),

  // ---------- 트리거/반응 ----------
  defineTool({
    name: "trigger.set",
    title: "반응(트리거) 설정",
    category: "trigger",
    write: true,
    history: true,
    requiresRunning: true,
    description:
      "개체에 근접(proximity)·탭(tap)·시선(gaze) 반응을 설정한다. 근접은 radiusMeters(0.4~5m), 시선은 dwellMs(300~5000ms)를 쓸 수 있다.",
    params: {
      target: TARGET_PARAM,
      kind: S.enum(["proximity", "tap", "gaze"], "반응 조건"),
      action: S.enum(["play", "pause", "toggle", "highlight"], "반응 시 동작(기본 play)"),
      radiusMeters: S.num("근접 반경 m (0.4~5.0, 기본 1.5)"),
      dwellMs: S.num("시선 응시 시간 ms (300~5000, 기본 1200)"),
      once: S.bool("한 번만 반응할지(기본 false)"),
    },
    required: ["kind"],
    validate(controller, params) {
      const kinds = Object.values(TRIGGER_CONFIG.KINDS);
      if (!kinds.includes(params.kind)) {
        return { error: { code: "invalid_params", message: `kind 는 ${kinds.join(", ")} 중 하나여야 합니다.` } };
      }
      const actions = Object.values(TRIGGER_CONFIG.ACTIONS);
      const action = params.action === undefined ? TRIGGER_CONFIG.ACTIONS.PLAY : params.action;
      if (!actions.includes(action)) {
        return { error: { code: "invalid_params", message: `action 은 ${actions.join(", ")} 중 하나여야 합니다.` } };
      }
      const resolved = resolveEntityTarget(controller, params.target);
      if (resolved.error) return { error: resolved.error };
      const entity = resolved.entity;
      const guard = entityGuard(controller, entity);
      if (guard) return { error: guard };
      const warnings = [];
      let radiusMeters = TRIGGER_CONFIG.defaultRadiusMeters;
      if (params.radiusMeters !== undefined) {
        const value = Number(params.radiusMeters);
        if (!Number.isFinite(value)) return { error: { code: "invalid_params", message: "radiusMeters 는 숫자(m)여야 합니다." } };
        radiusMeters = clamp(value, TRIGGER_CONFIG.minRadiusMeters, TRIGGER_CONFIG.maxRadiusMeters);
        if (Math.abs(radiusMeters - value) > 1e-6) {
          warnings.push(`근접 반경은 ${TRIGGER_CONFIG.minRadiusMeters}~${TRIGGER_CONFIG.maxRadiusMeters}m 안으로 맞췄습니다.`);
        }
        if (params.kind !== TRIGGER_CONFIG.KINDS.PROXIMITY) {
          warnings.push("radiusMeters 는 근접 반응에만 쓰입니다 — 이 반응에서는 무시합니다.");
        }
      }
      let dwellMs = GAZE_CONFIG.dwellMs;
      if (params.dwellMs !== undefined) {
        const value = Number(params.dwellMs);
        if (!Number.isFinite(value)) return { error: { code: "invalid_params", message: "dwellMs 는 숫자(ms)여야 합니다." } };
        dwellMs = clamp(value, GAZE_CONFIG.minDwellMs, GAZE_CONFIG.maxDwellMs);
        if (Math.abs(dwellMs - value) > 1e-6) {
          warnings.push(`시선 응시 시간은 ${GAZE_CONFIG.minDwellMs}~${GAZE_CONFIG.maxDwellMs}ms 안으로 맞췄습니다.`);
        }
        if (params.kind !== TRIGGER_CONFIG.KINDS.GAZE) {
          warnings.push("dwellMs 는 시선 반응에만 쓰입니다 — 이 반응에서는 무시합니다.");
        }
      }
      if (entity.trigger) {
        const prev = TRIGGER_CONFIG.kindLabels[entity.trigger.kind] || entity.trigger.kind;
        const next = TRIGGER_CONFIG.kindLabels[params.kind] || params.kind;
        warnings.push(prev === next ? "기존 반응 설정을 바꿉니다." : `기존 ${prev}을(를) ${next}(으)로 바꿉니다.`);
      }
      const trigger = {
        kind: params.kind,
        action,
        radiusMeters: round2(radiusMeters),
        dwellMs: Math.round(dwellMs),
        cooldownMs: params.kind === TRIGGER_CONFIG.KINDS.GAZE ? GAZE_CONFIG.cooldownMs : TRIGGER_CONFIG.cooldownMs,
        once: Boolean(params.once),
      };
      const kindLabel = TRIGGER_CONFIG.kindLabels[trigger.kind] || trigger.kind;
      const actionLabel = TRIGGER_CONFIG.actionLabels[trigger.action] || trigger.action;
      const detail =
        trigger.kind === TRIGGER_CONFIG.KINDS.PROXIMITY
          ? `반경 ${trigger.radiusMeters}m`
          : trigger.kind === TRIGGER_CONFIG.KINDS.GAZE
            ? `${(trigger.dwellMs / 1000).toFixed(1)}초 응시`
            : "누르면";
      return {
        params: { target: entity.id, trigger },
        warnings,
        preview: `${entityLabelText(controller, entity)}에 ${kindLabel} 설정 — ${detail} · ${actionLabel}${trigger.once ? " · 한 번만" : ""}`,
        targetLabel: entityLabelText(controller, entity),
      };
    },
    run(controller, params) {
      const entity = controller.entityManager.get(params.target);
      if (!entity) return { ok: false, message: "개체를 찾지 못했습니다." };
      const result = controller.entityManager.setTrigger(entity.id, params.trigger);
      if (!result.ok) return { ok: false, message: "반응 설정을 만들지 못했습니다." };
      controller.interactionManager.reset(entity.id);
      controller.gazeTracker.reset(entity.id);
      const kindLabel = TRIGGER_CONFIG.kindLabels[params.trigger.kind] || params.trigger.kind;
      const actionLabel = TRIGGER_CONFIG.actionLabels[params.trigger.action] || params.trigger.action;
      return {
        ok: true,
        message: `${entityClassName(entity)} — ${kindLabel} 설정 (${actionLabel})`,
        result: { entityId: entity.id, trigger: result.trigger },
      };
    },
  }),

  defineTool({
    name: "trigger.clear",
    title: "반응 해제",
    category: "trigger",
    write: true,
    history: true,
    requiresRunning: true,
    description: "개체에 붙은 근접·탭·시선 반응을 뺀다.",
    params: { target: TARGET_PARAM },
    required: [],
    validate(controller, params) {
      const resolved = resolveEntityTarget(controller, params.target);
      if (resolved.error) return { error: resolved.error };
      const entity = resolved.entity;
      const guard = entityGuard(controller, entity);
      if (guard) return { error: guard };
      if (!entity.trigger) {
        return { error: { code: "no_trigger", message: `${entityLabelText(controller, entity)}에는 지울 반응이 없습니다.` } };
      }
      return {
        params: { target: entity.id },
        preview: `${entityLabelText(controller, entity)}의 ${TRIGGER_CONFIG.kindLabels[entity.trigger.kind] || "반응"} 해제`,
        targetLabel: entityLabelText(controller, entity),
      };
    },
    run(controller, params) {
      const entity = controller.entityManager.get(params.target);
      if (!entity) return { ok: false, message: "개체를 찾지 못했습니다." };
      controller.entityManager.setTrigger(entity.id, null);
      controller.interactionManager.reset(entity.id);
      controller.gazeTracker.reset(entity.id);
      return { ok: true, message: `${entityClassName(entity)}의 반응을 해제했습니다.`, result: { entityId: entity.id } };
    },
  }),

  // ---------- 레이어·장면 ----------
  defineTool({
    name: "layer.visibility",
    title: "카테고리·레이어 표시 전환",
    category: "layer",
    write: true,
    history: false,
    requiresRunning: false,
    description:
      "일반 사용자 뷰의 카테고리(광고 ad·안내 guide·위젯 widget·아트 art) 또는 레이어(설치물 objects·그림 strokes·움직임 motion)를 켜거나 끈다. scope 'all' 은 카테고리·레이어 전체를 한 번에 바꾼다.",
    params: {
      scope: S.enum(["category", "layer", "all"], "전환 범위"),
      target: S.str("대상: scope=category 면 ad/guide/widget/art, scope=layer 면 objects/strokes/motion"),
      visible: S.bool("true=표시, false=숨김"),
    },
    required: ["scope", "visible"],
    validate(controller, params) {
      if (!["category", "layer", "all"].includes(params.scope)) {
        return { error: { code: "invalid_params", message: "scope 는 category·layer·all 중 하나여야 합니다." } };
      }
      if (typeof params.visible !== "boolean") {
        return { error: { code: "invalid_params", message: "visible 은 true/false 여야 합니다." } };
      }
      const warnings = [];
      const visible = params.visible;
      if (params.scope === "all") {
        const allSame =
          categoryIds().every((id) => Boolean(controller.viewerCategories[id]) === visible) &&
          PLATFORM_CONFIG.layers.every((layer) => Boolean(controller.viewerLayers[layer.id]) === visible);
        if (allSame) warnings.push(`모든 카테고리·레이어가 이미 ${visible ? "표시" : "숨김"} 상태입니다.`);
        return {
          params: { scope: "all", visible },
          warnings,
          preview: `일반 사용자 뷰 — 모든 카테고리·레이어 ${visible ? "표시" : "숨김"}`,
          targetLabel: "모든 레이어",
        };
      }
      if (params.scope === "category") {
        if (!categoryIds().includes(params.target)) {
          return { error: { code: "invalid_params", message: `category 대상은 ${categoryIds().join(", ")} 중 하나여야 합니다.` } };
        }
        const id = params.target;
        const current = Boolean(controller.viewerCategories[id]);
        if (current === visible) warnings.push(`${categoryLabel(id)} 카테고리는 이미 ${visible ? "표시" : "숨김"} 상태입니다.`);
        const count = controller.entityManager
          .list()
          .filter((entity) => normalizeCategory(entity.category, entity.kind) === id).length;
        if (count === 0) warnings.push(`${categoryIcon(id)} ${categoryLabel(id)} 카테고리에 개체가 0개입니다 — 필터만 바뀝니다.`);
        return {
          params: { scope: "category", target: id, visible },
          warnings,
          preview: `일반 사용자 뷰 카테고리 — ${categoryIcon(id)} ${categoryLabel(id)} ${visible ? "표시" : "숨김"} (개체 ${count}개)`,
          targetLabel: `카테고리 ${categoryIcon(id)} ${categoryLabel(id)}`,
        };
      }
      const layerIds = PLATFORM_CONFIG.layers.map((layer) => layer.id);
      if (!layerIds.includes(params.target)) {
        return { error: { code: "invalid_params", message: `layer 대상은 ${layerIds.join(", ")} 중 하나여야 합니다.` } };
      }
      const id = params.target;
      const meta = PLATFORM_CONFIG.layers.find((layer) => layer.id === id);
      const current = Boolean(controller.viewerLayers[id]);
      if (current === visible) warnings.push(`${meta.label} 레이어는 이미 ${visible ? "표시" : "숨김"} 상태입니다.`);
      return {
        params: { scope: "layer", target: id, visible },
        warnings,
        preview: `일반 사용자 뷰 레이어 — ${meta.icon} ${meta.label} ${visible ? "표시" : "숨김"}`,
        targetLabel: `레이어 ${meta.icon} ${meta.label}`,
      };
    },
    run(controller, params) {
      if (params.scope === "all") {
        for (const id of categoryIds()) controller.viewerCategories = { ...controller.viewerCategories, [id]: params.visible };
        for (const layer of PLATFORM_CONFIG.layers) {
          controller.viewerLayers = { ...controller.viewerLayers, [layer.id]: params.visible };
        }
      } else if (params.scope === "category") {
        controller.viewerCategories = { ...controller.viewerCategories, [params.target]: params.visible };
      } else {
        controller.viewerLayers = { ...controller.viewerLayers, [params.target]: params.visible };
      }
      controller._afterViewerFilterChange();
      const summary = viewerSummary(
        controller.entityManager.list(),
        controller.strokeManager.getStrokeCount(),
        controller._viewerFilter()
      );
      const what =
        params.scope === "all"
          ? "모든 카테고리·레이어"
          : params.scope === "category"
            ? `${categoryIcon(params.target)} ${categoryLabel(params.target)}`
            : (PLATFORM_CONFIG.layers.find((layer) => layer.id === params.target) || {}).label || params.target;
      return {
        ok: true,
        message: `일반 사용자 뷰 — ${what} ${params.visible ? "표시" : "숨김"} (${summary})`,
        result: { scope: params.scope, target: params.target || null, visible: params.visible, summary },
      };
    },
  }),

  defineTool({
    name: "scene.summary",
    title: "장면 요약",
    category: "scene",
    write: false,
    history: false,
    requiresRunning: false,
    description: "현재 장면을 한눈에 요약한다 — 구역·개체(카테고리별)·반응·연쇄·레이어 필터·모드·템플릿.",
    params: {},
    required: [],
    validate() {
      return { params: {}, preview: "현재 장면을 요약합니다." };
    },
    run(controller) {
      const inventory = controller._inventoryInfo();
      const entities = controller.entityManager.list();
      const zones = controller.zoneManager.list();
      const strokes = controller.strokeManager.getStrokeCount();
      const triggers = entities.filter((entity) => entity.trigger).length;
      const motions = entities.filter((entity) => entity.motion).length;
      const chains = (controller.chains || []).length;
      const categories = categoryIds()
        .map((id) => `${categoryLabel(id)} ${controller.viewerCategories[id] ? "켜짐" : "꺼짐"}`)
        .join(" · ");
      const layers = PLATFORM_CONFIG.layers
        .map((layer) => `${layer.label} ${controller.viewerLayers[layer.id] ? "켜짐" : "꺼짐"}`)
        .join(" · ");
      const template = controller.sceneTemplate
        ? (TEMPLATE_CONFIG.list.find((item) => item.id === controller.sceneTemplate) || {}).name || controller.sceneTemplate
        : "없음";
      const text =
        `현재 장면 — 구역 ${zones.length} · 개체 ${entities.length} (${inventory.summary}) · 선 ${strokes} · ` +
        `반응 ${triggers} · 움직임 ${motions} · 연쇄 ${chains} · 카테고리 ${categories} · 레이어 ${layers} · ` +
        `모드 ${platformModeLabel(controller.platformMode)} · 템플릿 ${template}`;
      return {
        message: text,
        result: {
          zoneCount: zones.length,
          entityCount: entities.length,
          inventory: inventory.summary,
          strokeCount: strokes,
          triggerCount: triggers,
          motionCount: motions,
          chainCount: chains,
          categories: { ...controller.viewerCategories },
          layers: { ...controller.viewerLayers },
          mode: controller.platformMode,
          template: controller.sceneTemplate || null,
        },
      };
    },
  }),

  defineTool({
    name: "scene.switchMode",
    title: "모드 전환",
    category: "scene",
    write: true,
    history: false,
    requiresRunning: false,
    description: "일반 사용자 뷰(viewer)와 관리자·설계자·기술자 콘솔(admin) 사이를 전환한다.",
    params: { mode: S.enum(["viewer", "admin"], "전환할 모드") },
    required: ["mode"],
    validate(controller, params) {
      if (![PLATFORM_MODES.VIEWER, PLATFORM_MODES.ADMIN].includes(params.mode)) {
        return { error: { code: "invalid_params", message: "mode 는 viewer 또는 admin 이어야 합니다." } };
      }
      const warnings = [];
      if (controller.platformMode === params.mode) warnings.push("이미 그 모드입니다.");
      const label = platformModeLabel(params.mode);
      return {
        params: { mode: params.mode },
        warnings,
        preview: `모드 전환 — ${label}`,
        targetLabel: label,
      };
    },
    run(controller, params) {
      controller.setPlatformMode(params.mode);
      return { ok: true, message: `모드를 ${platformModeLabel(params.mode)} 모드로 전환했습니다.`, result: { mode: params.mode } };
    },
  }),

  defineTool({
    name: "scene.applyTemplate",
    title: "템플릿 장면 열기",
    category: "scene",
    write: true,
    history: false,
    requiresRunning: false,
    description: "원탭 템플릿(popup 팝업스토어·gallery 갤러리 동선·safety 공사 안전구역·photozone 포토존)으로 장면을 바꾼다. 기존 장면은 대체되며 템플릿을 불러온 시점부터 이력이 새로 시작된다.",
    params: { template: S.enum(TEMPLATE_IDS, "템플릿 id") },
    required: ["template"],
    validate(controller, params) {
      if (!TEMPLATE_IDS.includes(params.template)) {
        return { error: { code: "invalid_params", message: `template 은 ${TEMPLATE_IDS.join(", ")} 중 하나여야 합니다.` } };
      }
      const meta = TEMPLATE_CONFIG.list.find((item) => item.id === params.template) || { name: params.template };
      const warnings = [];
      if (controller._hasSceneContent()) {
        warnings.push(
          `현재 장면(구역 ${controller.zoneManager.count()} · 개체 ${controller.entityManager.count()})을 “${meta.name}” 템플릿으로 대체합니다 — 기존 장면은 남지 않고 이력이 새로 시작됩니다.`
        );
      }
      if (!controller.isRunning) warnings.push("미리보기를 시작한 뒤 템플릿을 엽니다.");
      return {
        params: { template: params.template },
        warnings,
        preview: `템플릿 “${meta.name}” 열기 — ${meta.tagline || ""}`,
        targetLabel: `템플릿 “${meta.name}”`,
      };
    },
    run(controller, params) {
      if (!controller.isRunning) controller.startPreview();
      const result = controller.applyTemplate(params.template, { force: true });
      if (!result.ok) return { ok: false, message: "템플릿을 열지 못했습니다." };
      const meta = TEMPLATE_CONFIG.list.find((item) => item.id === params.template) || { name: params.template };
      return {
        ok: true,
        message: `${meta.name} 템플릿을 열었습니다 — 구역 ${controller.zoneManager.count()} · 개체 ${controller.entityManager.count()}`,
        result: { template: params.template },
      };
    },
  }),

  defineTool({
    name: "scene.undo",
    title: "되돌리기",
    category: "scene",
    write: true,
    history: false,
    requiresRunning: false,
    description: "장면 이력에서 직전 작업을 되돌린다.",
    params: {},
    required: [],
    validate(controller) {
      if (!controller.history || !controller.history.canUndo) {
        return { error: { code: "nothing_to_undo", message: "되돌릴 작업이 없습니다." } };
      }
      const label = controller.history.undoLabel || "직전 작업";
      return { params: {}, preview: `되돌리기 — ${label}`, targetLabel: "이력" };
    },
    run(controller) {
      const label = controller.history.undoLabel || "직전 작업";
      const ok = controller.undoHistory();
      if (!ok) return { ok: false, message: "되돌릴 작업이 없습니다." };
      return { ok: true, message: `되돌렸습니다 — ${label} 취소`, result: { undone: label } };
    },
  }),

  defineTool({
    name: "scene.save",
    title: "장면 저장",
    category: "scene",
    write: true,
    history: false,
    requiresRunning: false,
    description: "현재 장면을 브라우저 로컬 저장소에 지금 바로 저장한다.",
    params: {},
    required: [],
    validate() {
      return { params: {}, preview: "장면을 로컬 저장소에 저장합니다." };
    },
    run(controller) {
      const result = controller.saveScene();
      if (!result || !result.ok) {
        return { ok: false, message: (result && (result.message || result.reason)) || "저장하지 못했습니다." };
      }
      return {
        ok: true,
        message: `장면을 저장했습니다 — 구역 ${controller.zoneManager.count()} · 개체 ${controller.entityManager.count()} · 선 ${controller.strokeManager.getStrokeCount()}`,
        result: { revision: controller._revision },
      };
    },
  }),

  // ---------- 진단 ----------
  defineTool({
    name: "diagnostics.inspect",
    title: "진단 정보",
    category: "diagnostics",
    write: false,
    history: false,
    requiresRunning: false,
    description: "좌표 보정(기준점)·장면 저장·성능·개체 수 등 현장 진단 정보를 읽는다.",
    params: {},
    required: [],
    validate() {
      return { params: {}, preview: "현장 진단 정보를 읽습니다." };
    },
    run(controller) {
      const report = controller.buildDiagnosticsText();
      const anchor = controller.geoManager.snapshot();
      const sceneInfo = controller._sceneInfo();
      const fps = Math.round(controller._fps.value);
      const detail =
        `진단 — ${report} · 기준점 ${anchor.statusLabel || "꺼짐"}` +
        `${anchor.accuracyM ? ` (정확도 ±${anchor.accuracyM}m)` : ""}` +
        ` · 보정 ${fmtVec(anchor.correctionMeters || [0, 0, 0])}m · 저장 ${sceneInfo.saveState || "idle"} r${sceneInfo.revision || 0}` +
        ` · 이력 ${controller.history ? controller.history.depth : 0}단계 · 연쇄 ${(controller.chains || []).length}개 · fps ${fps}`;
      return {
        message: detail,
        result: {
          report,
          anchor: { statusLabel: anchor.statusLabel, accuracyM: anchor.accuracyM, correctionMeters: anchor.correctionMeters },
          scene: sceneInfo,
          fps,
        },
      };
    },
  }),

// 충돌 정책·라벨은 config 의 MOTION_CONFIG 를 그대로 쓴다.

  // ---------- 연쇄 규칙 (0.39.0) ----------
  defineTool({
    name: "chain.list",
    title: "연쇄 규칙 목록",
    category: "chain",
    write: false,
    history: false,
    requiresRunning: false,
    description: "현재 공간의 연쇄 규칙(트리거 → 동작)을 나열한다.",
    params: {},
    required: [],
    validate() {
      return { params: {}, preview: "연쇄 규칙 목록을 읽습니다." };
    },
    run(controller) {
      const rules = controller.chains || [];
      const lines = rules.map((rule, i) => {
        const when = CHAIN_CONFIG.eventLabels[rule.when.type] || rule.when.type;
        const target =
          rule.when.zoneId
            ? `(${(controller.zoneManager.get(rule.when.zoneId) || {}).label || rule.when.zoneId})`
            : rule.when.entityId
              ? `(${entityLabelText(controller, controller.entityManager.get(rule.when.entityId))})`
              : "";
        const acts = (rule.actions || [])
          .map((a) => `${CHAIN_CONFIG.actionLabels[a.kind] || a.kind}${a.targetId ? `(${entityLabelText(controller, controller.entityManager.get(a.targetId))})` : ""}${a.kind === "speed" ? ` ×${a.value}` : ""}`)
          .join(" + ");
        return `${i + 1}) ${rule.id} ${rule.enabled === false ? "[꺼짐]" : "[켜짐]"} ${when}${target} → ${acts}`;
      });
      return {
        message: rules.length === 0 ? "연쇄 규칙이 없습니다." : `연쇄 규칙 ${rules.length}개 — ${lines.join(" / ")}`,
        result: { count: rules.length, rules: rules.map((rule) => JSON.parse(JSON.stringify(rule))) },
      };
    },
  }),

  defineTool({
    name: "chain.create",
    title: "연쇄 규칙 추가",
    category: "chain",
    write: true,
    history: true,
    requiresRunning: false,
    description:
      "트리거(구역 입장/퇴장, 개체 근접/이탈, 탭, 시선)가 일어나면 동작(보이기·숨기기·재생·정지·토글·강조·속도·이어 보내기)을 실행하는 연쇄 규칙을 만든다.",
    params: {
      trigger: S.enum(["zoneEnter", "zoneExit", "entityEnter", "entityExit", "tap", "gaze"], "언제 반응할지"),
      zone: ZONE_TARGET_PARAM,
      entity: TARGET_PARAM,
      actions: {
        type: "array",
        items: { type: "object" },
        description: "동작 목록 [{kind:'show'|'hide'|'play'|'pause'|'toggle'|'highlight'|'speed'|'emit', targetId|target, value?}] (최대 4개)",
      },
      cooldownMs: S.num("재발동 최소 간격 ms (0~60000, 기본 900)"),
      once: S.bool("한 번만 실행할지(기본 false)"),
      enabled: S.bool("만든 뒤 켜 둘지(기본 true)"),
    },
    required: ["trigger", "actions"],
    validate(controller, params) {
      const triggers = ["zoneEnter", "zoneExit", "entityEnter", "entityExit", "tap", "gaze"];
      if (!triggers.includes(params.trigger)) {
        return { error: { code: "invalid_params", message: `trigger 는 ${triggers.join(", ")} 중 하나여야 합니다.` } };
      }
      const rules = controller.chains || [];
      if (rules.length >= CHAIN_CONFIG.maxRules) {
        return { error: { code: "limit", message: `연쇄 규칙은 ${CHAIN_CONFIG.maxRules}개까지입니다 — 먼저 chain.delete 로 정리해 주세요.` } };
      }
      const warnings = [];
      const isZoneTrigger = params.trigger === "zoneEnter" || params.trigger === "zoneExit";
      let zoneId = null;
      let entityId = null;
      let triggerLabel = "";
      if (isZoneTrigger) {
        const resolvedZone = resolveZoneTarget(controller, params.zone === undefined ? "selected" : params.zone);
        if (resolvedZone.error) return { error: resolvedZone.error };
        zoneId = resolvedZone.zone.id;
        triggerLabel = `${CHAIN_CONFIG.eventLabels[params.trigger]}(${resolvedZone.zone.label})`;
      } else {
        const resolvedEntity = resolveEntityTarget(controller, params.entity === undefined ? "selected" : params.entity);
        if (resolvedEntity.error) return { error: resolvedEntity.error };
        entityId = resolvedEntity.entity.id;
        triggerLabel = `${CHAIN_CONFIG.eventLabels[params.trigger]}(${entityLabelText(controller, resolvedEntity.entity)})`;
      }
      if (!Array.isArray(params.actions) || params.actions.length === 0) {
        return { error: { code: "invalid_params", message: "actions 는 최소 1개 이상의 동작 배열이어야 합니다." } };
      }
      if (params.actions.length > CHAIN_CONFIG.maxActionsPerRule) {
        warnings.push(`동작은 한 규칙에 ${CHAIN_CONFIG.maxActionsPerRule}개까지 — 앞의 것만 씁니다.`);
      }
      const allowedActions = Object.values(CHAIN_CONFIG.ACTIONS);
      const actions = [];
      for (const raw of params.actions.slice(0, CHAIN_CONFIG.maxActionsPerRule)) {
        if (!raw || typeof raw !== "object") return { error: { code: "invalid_params", message: "actions 각 항목은 {kind, targetId} 객체여야 합니다." } };
        const kind = raw.kind;
        if (!allowedActions.includes(kind)) {
          return { error: { code: "invalid_params", message: `동작 kind 는 ${allowedActions.join(", ")} 중 하나여야 합니다.` } };
        }
        const targetRef = raw.targetId !== undefined ? raw.targetId : raw.target !== undefined ? raw.target : "selected";
        const resolvedTarget = resolveEntityTarget(controller, targetRef);
        if (resolvedTarget.error) return { error: resolvedTarget.error };
        const guard = entityGuard(controller, resolvedTarget.entity);
        if (guard) return { error: guard };
        const action = { kind, targetId: resolvedTarget.entity.id };
        if (kind === "speed") {
          const value = raw.value === undefined ? 1 : Number(raw.value);
          if (!Number.isFinite(value)) return { error: { code: "invalid_params", message: "speed 동작의 value 는 숫자(0.25~3)여야 합니다." } };
          action.value = round2(clamp(value, 0.25, 3));
        }
        actions.push(action);
      }
      let cooldownMs = CHAIN_CONFIG.defaultCooldownMs;
      if (params.cooldownMs !== undefined) {
        const value = Number(params.cooldownMs);
        if (!Number.isFinite(value)) return { error: { code: "invalid_params", message: "cooldownMs 는 숫자(ms)여야 합니다." } };
        cooldownMs = Math.round(clamp(value, 0, 60000));
      }
      const actionText = actions
        .map((a) => `${CHAIN_CONFIG.actionLabels[a.kind] || a.kind}(${entityLabelText(controller, controller.entityManager.get(a.targetId))})${a.kind === "speed" ? ` ×${a.value}` : ""}`)
        .join(" + ");
      const duplicate = rules.some(
        (rule) =>
          rule.when &&
          rule.when.type === params.trigger &&
          (rule.when.zoneId || null) === zoneId &&
          (rule.when.entityId || null) === entityId &&
          JSON.stringify(rule.actions) === JSON.stringify(actions)
      );
      if (duplicate) warnings.push("같은 연쇄 규칙이 이미 있습니다 — 중복된 규칙이 하나 더 생깁니다.");
      return {
        params: {
          trigger: params.trigger,
          zoneId,
          entityId,
          actions,
          cooldownMs,
          once: Boolean(params.once),
          enabled: params.enabled === undefined ? true : Boolean(params.enabled),
        },
        warnings,
        preview: `연쇄 규칙 생성 — ${triggerLabel} → ${actionText}${params.once ? " · 1회" : ""}`,
        targetLabel: triggerLabel,
      };
    },
    run(controller, params) {
      const result = controller.addChainRule(params, { record: false });
      if (!result.ok) return { ok: false, message: result.message || "연쇄 규칙을 만들지 못했습니다." };
      const rule = result.rule;
      const actionText = rule.actions.map((a) => CHAIN_CONFIG.actionLabels[a.kind] || a.kind).join(" · ");
      return {
        ok: true,
        message: `연쇄 규칙 ${rule.id} 생성 — ${CHAIN_CONFIG.eventLabels[rule.when.type] || rule.when.type} → ${actionText}`,
        result: { rule: JSON.parse(JSON.stringify(rule)) },
      };
    },
  }),

  defineTool({
    name: "chain.toggle",
    title: "연쇄 규칙 켜기/끄기",
    category: "chain",
    write: true,
    history: true,
    requiresRunning: false,
    description: "연쇄 규칙 하나를 켜거나 끈다. enabled 를 생략하면 현재 상태를 반전한다.",
    params: {
      target: S.str("연쇄 규칙 대상: 'last'(기본, 마지막 규칙) | 번호(1부터) | id(c_…)"),
      enabled: S.bool("켤지(true)/끌지(false) — 생략하면 반전"),
    },
    required: [],
    validate(controller, params) {
      const resolved = resolveChainTarget(controller, params.target);
      if (resolved.error) return { error: resolved.error };
      const rule = resolved.rule;
      const next = params.enabled === undefined ? rule.enabled === false : Boolean(params.enabled);
      return {
        params: { target: rule.id, enabled: next },
        preview: `연쇄 규칙 ${rule.id} ${next ? "켜기" : "끄기"} (${CHAIN_CONFIG.eventLabels[rule.when.type] || rule.when.type})`,
        targetLabel: rule.id,
      };
    },
    run(controller, params) {
      const result = controller.setChainEnabled(params.target, params.enabled, { record: false });
      if (!result.ok) return { ok: false, message: result.message || "연쇄 규칙을 바꾸지 못했습니다." };
      return { ok: true, message: `연쇄 규칙 ${params.target} ${params.enabled ? "켬" : "끔"}`, result: { rule: result.rule } };
    },
  }),

  defineTool({
    name: "chain.delete",
    title: "연쇄 규칙 삭제",
    category: "chain",
    write: true,
    history: true,
    requiresRunning: false,
    description: "연쇄 규칙 하나를 지우거나, target 'all' 로 모든 규칙을 지운다.",
    params: {
      target: S.str("연쇄 규칙 대상: 'last'(기본) | 번호(1부터) | id(c_…) | 'all'(모두 삭제)"),
    },
    required: [],
    validate(controller, params) {
      const rules = controller.chains || [];
      if (rules.length === 0) {
        return { error: { code: "no_chain", message: "지울 연쇄 규칙이 없습니다." } };
      }
      const raw = typeof params.target === "string" ? params.target.trim().toLowerCase() : "last";
      if (raw === "all" || raw === "모두" || raw === "전체") {
        return { params: { target: "all" }, preview: `연쇄 규칙 ${rules.length}개 모두 삭제`, targetLabel: "모든 연쇄 규칙" };
      }
      const resolved = resolveChainTarget(controller, params.target);
      if (resolved.error) return { error: resolved.error };
      return {
        params: { target: resolved.rule.id },
        preview: `연쇄 규칙 ${resolved.rule.id} 삭제 (${CHAIN_CONFIG.eventLabels[resolved.rule.when.type] || resolved.rule.when.type})`,
        targetLabel: resolved.rule.id,
      };
    },
    run(controller, params) {
      if (params.target === "all") {
        const count = (controller.chains || []).length;
        for (const rule of [...(controller.chains || [])]) controller.removeChainRule(rule.id, { record: false });
        return { ok: true, message: `연쇄 규칙 ${count}개를 모두 삭제했습니다.`, result: { removed: count } };
      }
      const result = controller.removeChainRule(params.target, { record: false });
      if (!result.ok) return { ok: false, message: result.message || "연쇄 규칙을 삭제하지 못했습니다." };
      return { ok: true, message: `연쇄 규칙 ${params.target} 삭제`, result: { removed: 1 } };
    },
  }),
];

const TOOL_BY_NAME = new Map(RAW_TOOLS.map((tool) => [tool.name, tool]));

// ===================== Registry 공개 API =====================

/** 등록된 도구 목록(복사본) — 스키마 포함 */
export function listTools() {
  return RAW_TOOLS.map((tool) => ({
    name: tool.name,
    title: tool.title,
    category: tool.category,
    write: Boolean(tool.write),
    history: Boolean(tool.history),
    requiresRunning: Boolean(tool.requiresRunning),
    description: tool.description,
    params: tool.params,
    required: tool.required || [],
  }));
}

export function getTool(name) {
  return TOOL_BY_NAME.get(name) || null;
}

export function toolNames() {
  return RAW_TOOLS.map((tool) => tool.name);
}

/** JSON Schema 형태의 도구 정의 — 외부 LLM 시스템 프롬프트·문서용 */
export function toolSchema(tool) {
  const def = typeof tool === "string" ? getTool(tool) : tool;
  if (!def) return null;
  return {
    name: def.name,
    description: def.description,
    parameters: {
      type: "object",
      properties: def.params,
      required: def.required || [],
      additionalProperties: false,
    },
  };
}

export function buildToolSchemaPrompt() {
  const tools = RAW_TOOLS.map((tool) => toolSchema(tool));
  return JSON.stringify({ tools });
}

// ===================== 검증 (dry-run) =====================

function checkParamsShape(def, params) {
  if (params === undefined || params === null) {
    if ((def.required || []).length > 0) {
      return `필수 매개변수 “${def.required[0]}”가 없습니다.`;
    }
    return null;
  }
  if (!isPlainObject(params)) return "params 는 JSON 객체여야 합니다.";
  for (const key of Object.keys(params)) {
    if (!Object.prototype.hasOwnProperty.call(def.params, key)) {
      return `알 수 없는 매개변수 “${key}” — ${def.name} 도구는 이 매개변수를 받지 않습니다.`;
    }
  }
  for (const key of def.required || []) {
    if (params[key] === undefined || params[key] === null || params[key] === "") {
      return `필수 매개변수 “${key}”가 없습니다.`;
    }
  }
  return null;
}

/**
 * 단일 도구 호출 검증(dry-run).
 * 반환: { ok, tool, title, category, write, history, params(정규화), targetLabel, preview, warnings[], conflicts[], error{code,message}|null }
 */
export function validateToolCall(controller, call) {
  const toolName = call && typeof call === "object" ? call.tool : undefined;
  const def = getTool(toolName);
  const base = {
    ok: false,
    tool: typeof toolName === "string" ? toolName : String(toolName ?? ""),
    title: "알 수 없는 도구",
    category: "unknown",
    write: false,
    history: false,
    params: {},
    targetLabel: "",
    preview: "",
    warnings: [],
    conflicts: [],
    error: null,
  };
  if (!def) {
    return {
      ...base,
      error: {
        code: "unknown_tool",
        message: `허용되지 않은 도구입니다: “${String(toolName)}” — Tool Registry에 등록된 도구만 실행할 수 있습니다.`,
      },
    };
  }
  const meta = {
    ok: false,
    tool: def.name,
    title: def.title,
    category: def.category,
    write: Boolean(def.write),
    history: Boolean(def.history),
    params: {},
    targetLabel: "",
    preview: "",
    warnings: [],
    conflicts: [],
    error: null,
  };
  const rawParams = call && typeof call === "object" ? call.params : undefined;
  if (call && typeof call === "object" && call.params !== undefined && call.params !== null && !isPlainObject(call.params)) {
    return { ...meta, error: { code: "invalid_params", message: "params 는 JSON 객체여야 합니다." } };
  }
  // 0.37.0 거버넌스 — 잠긴 콘솔·권한 없는 역할은 AI 쓰기 도구를 실행할 수 없다
  if (def.write && typeof controller.canAction === "function") {
    const verdict = controller.canAction("aiWrite");
    if (!verdict.allowed) {
      return {
        ...meta,
        error: {
          code: verdict.code === "console_locked" ? "console_locked" : "forbidden",
          message: verdict.message || "이 역할로는 AI 명령을 실행할 수 없습니다.",
        },
      };
    }
  }
  if (def.write && controller.platformMode === PLATFORM_MODES.VIEWER && def.name !== "scene.switchMode") {
    return {
      ...meta,
      error: {
        code: "viewer_mode",
        message: "일반 사용자 뷰에서는 관리 도구를 실행할 수 없습니다 — 먼저 관리자·설계자·기술자 모드로 전환해 주세요.",
      },
    };
  }
  if (def.requiresRunning && !controller.isRunning) {
    return {
      ...meta,
      error: { code: "not_running", message: "먼저 [미리보기]나 [AR 시작]으로 공간을 연 뒤 실행해 주세요." },
    };
  }
  const shapeError = checkParamsShape(def, rawParams);
  if (shapeError) {
    return { ...meta, error: { code: "invalid_params", message: shapeError } };
  }
  let out;
  try {
    out = def.validate(controller, rawParams || {}) || {};
  } catch (err) {
    return {
      ...meta,
      error: { code: "internal_error", message: `도구 검증 중 오류: ${err && err.message ? err.message : "알 수 없는 오류"}` },
    };
  }
  const result = {
    ...meta,
    params: out.params || {},
    targetLabel: out.targetLabel || "",
    preview: out.preview || "",
    warnings: Array.isArray(out.warnings) ? out.warnings : [],
    conflicts: Array.isArray(out.conflicts) ? out.conflicts : [],
    error: out.error || null,
  };
  if (!result.error && result.conflicts.length > 0) {
    result.error = { code: "conflict", message: result.conflicts[0] };
  }
  result.ok = !result.error;
  return result;
}

/** 계획(toolCalls 묶음)을 미리 검증해 Preview Card 정보를 만든다 */
export function previewPlan(controller, plan) {
  const calls = Array.isArray(plan && plan.toolCalls) ? plan.toolCalls : [];
  const source = plan && plan.source ? plan.source : "builtin";
  const input = plan && plan.input ? plan.input : "";
  if (!plan || !plan.ok) {
    return {
      ok: false,
      source,
      input,
      title: (plan && plan.title) || "명령 해석",
      summary: (plan && plan.summary) || "",
      readOnly: false,
      canExecute: false,
      steps: [],
      warnings: [],
      conflicts: [],
      errors: plan && Array.isArray(plan.errors) ? plan.errors : plan && plan.clarify ? [{ code: "clarify", message: plan.clarify }] : [],
    };
  }
  if (calls.length === 0) {
    return {
      ok: false,
      source,
      input,
      title: plan.title || "명령 해석",
      summary: plan.summary || "",
      readOnly: false,
      canExecute: false,
      steps: [],
      warnings: [],
      conflicts: [],
      errors: [{ code: "empty_plan", message: "도구 호출이 없습니다." }],
    };
  }
  const steps = calls.map((call) => validateToolCall(controller, call));
  const readOnly = steps.every((step) => !step.write);
  const warnings = [];
  const conflicts = [];
  for (const step of steps) {
    for (const w of step.warnings) warnings.push(w);
    for (const c of step.conflicts) conflicts.push(c);
  }
  const ok = steps.every((step) => step.ok);
  return {
    ok,
    source,
    input,
    title: plan.title || "",
    summary: plan.summary || "",
    readOnly,
    canExecute: ok,
    steps,
    warnings,
    conflicts,
    errors: ok ? [] : steps.filter((step) => step.error).map((step) => step.error),
    toolCalls: calls,
  };
}

// ===================== 실행 =====================

/** 단일 도구 실행 — 먼저 다시 검증한다(상태가 바뀌었을 수 있으므로) */
export function executeToolCall(controller, call, { recordHistory = true, finalize = true } = {}) {
  const validation = validateToolCall(controller, call);
  if (!validation.ok) {
    return { ok: false, validation, message: validation.error ? validation.error.message : "실행할 수 없습니다." };
  }
  const def = getTool(validation.tool);
  let out;
  try {
    out = def.run(controller, validation.params, validation);
  } catch (err) {
    out = { ok: false, message: `도구 실행 중 오류: ${err && err.message ? err.message : "알 수 없는 오류"}` };
  }
  if (!out || out.ok === false) {
    if (finalize) {
      controller._syncObjects();
      controller._emitState();
    }
    return { ok: false, validation, message: (out && out.message) || "실행하지 못했습니다." };
  }
  if (finalize) {
    if (validation.write) controller._pruneChains();
    controller._syncObjects();
    if (validation.write) controller._touchScene();
    if (recordHistory && def.history) controller._recordHistory(`AI 명령: ${def.title}`);
    controller._emitState();
    controller._status(`AI 명령 — ${out.message}`);
  }
  return { ok: true, validation, message: out.message, result: out.result || null };
}

/**
 * 계획 실행 — 모든 호출을 먼저 재검증한 뒤 순서대로 실행하고,
 * 쓰기 도구가 하나 이상 성공하면 이력에 한 번만 기록한다(명령 하나 = 되돌리기 한 단계).
 */
export function executePlan(controller, plan, { preview = null } = {}) {
  const calls = Array.isArray(plan && plan.toolCalls) ? plan.toolCalls : [];
  if (!plan || !plan.ok || calls.length === 0) {
    return {
      ok: false,
      results: [],
      message: (plan && plan.clarify) || "실행할 도구 호출이 없습니다.",
      readOnly: false,
      undoRecorded: false,
    };
  }
  if (calls.length > AI_COMMAND_CONFIG.maxPlanTools) {
    return {
      ok: false,
      results: [],
      message: `한 번에 ${AI_COMMAND_CONFIG.maxPlanTools}개까지만 실행할 수 있습니다.`,
      readOnly: false,
      undoRecorded: false,
    };
  }
  const validations = calls.map((call) => validateToolCall(controller, call));
  const invalid = validations.find((step) => !step.ok);
  if (invalid) {
    return {
      ok: false,
      results: [],
      validations,
      message: invalid.error ? invalid.error.message : "검증에 실패해 실행하지 않았습니다.",
      error: invalid.error,
      readOnly: validations.every((step) => !step.write),
      undoRecorded: false,
    };
  }
  const results = [];
  let anyWrite = false;
  let anyHistory = false;
  for (let i = 0; i < calls.length; i += 1) {
    const validation = validations[i];
    const def = getTool(validation.tool);
    let out;
    try {
      out = def.run(controller, validation.params, validation);
    } catch (err) {
      out = { ok: false, message: `도구 실행 중 오류: ${err && err.message ? err.message : "알 수 없는 오류"}` };
    }
    if (!out || out.ok === false) {
      const message = (out && out.message) || "실행하지 못했습니다.";
      if (anyWrite) {
        controller._pruneChains();
        controller._syncObjects();
        controller._touchScene();
        if (anyHistory) controller._recordHistory(planLabel(plan));
        controller._emitState();
      }
      results.push({ tool: validation.tool, title: validation.title, ok: false, message });
      return { ok: false, results, validations, message, readOnly: false, undoRecorded: anyHistory };
    }
    if (validation.write) anyWrite = true;
    if (def.history) anyHistory = true;
    results.push({ tool: validation.tool, title: validation.title, ok: true, message: out.message, result: out.result || null });
  }
  if (anyWrite) {
    controller._pruneChains();
    controller._syncObjects();
    controller._touchScene();
    if (anyHistory) controller._recordHistory(planLabel(plan));
  }
  controller._emitState();
  const message = results.map((item) => item.message).join(" → ");
  controller._status(message);
  return {
    ok: true,
    results,
    validations,
    message,
    readOnly: !anyWrite,
    undoRecorded: anyHistory,
  };
}

function planLabel(plan) {
  const title = plan && plan.title ? plan.title : plan && plan.input ? plan.input : "명령";
  return `AI 명령: ${title}`;
}

// ===================== 내장 결정론적 파서 (한국어·영어) =====================

const STOP_WORDS = new Set([
  "이", "그", "저", "새", "새로운", "모든", "전체", "선택", "선택한", "선택된", "방금", "마지막", "최근", "지금", "현재",
  "the", "a", "an", "this", "that", "new", "all", "selected", "last", "my", "please",
]);

const EXAMPLE_SUGGESTIONS = [
  ...AI_COMMAND_CONFIG.exampleChips.map((chip) => ({ label: chip.label, command: chip.command })),
  { label: "구역 추가", command: "구역 추가해줘" },
  { label: "근접 반응 설정", command: "가까워지면 반응하게 설정해줘" },
  { label: "선택 개체 삭제", command: "선택한 개체 지워줘" },
  { label: "개체 오른쪽으로 0.5m", command: "선택한 개체 오른쪽으로 0.5m 옮겨줘" },
];

const COLOR_WORDS = [
  [/(빨강|빨간|빨갛|레드|\bred\b)/i, "#ff5a5f"],
  [/(주황|오렌지|\borange\b)/i, "#ff8a5c"],
  [/(노랑|노란|노랗|옐로|\byellow\b)/i, "#ffd166"],
  [/(초록|녹색|그린|\bgreen\b)/i, "#7cf29c"],
  [/(파랑|파란|파랗|블루|\bblue\b)/i, "#38bdf8"],
  [/(보라|퍼플|\bpurple\b)/i, "#c084fc"],
  [/(분홍|핑크|\bpink\b)/i, "#ff7ab6"],
  [/(하양|하얀|흰|화이트|\bwhite\b)/i, "#ffffff"],
];

const CATEGORY_WORDS = [
  [/(광고|\bad\b|advert)/i, "ad"],
  [/(안내|가이드|\bguide\b)/i, "guide"],
  [/(위젯|\bwidget\b)/i, "widget"],
  [/(아트|작품|\bart\b)/i, "art"],
];

const LAYER_WORDS = [
  [/(설치물|개체\s*레이어|\bobjects?\b)/i, "objects"],
  [/(그림|획|선\s*레이어|\bstrokes?\b)/i, "strokes"],
  [/(움직임|모션|\bmotion\b)/i, "motion"],
];

const TEMPLATE_WORDS = [
  [/(팝업\s*스토어|팝업|\bpopup\b)/i, "popup"],
  [/(갤러리|전시\s*동선|\bgallery\b)/i, "gallery"],
  [/(안전\s*구역|공사\s*안전|\bsafety\b)/i, "safety"],
  [/(포토\s*존|사진\s*존|\bphotozone\b)/i, "photozone"],
];

function normalizeCommand(raw) {
  let text = String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const max = AI_COMMAND_CONFIG.maxCommandLength;
  if (text.length > max) text = text.slice(0, max);
  return text;
}

function makePlan(base, { ok = true, title, summary, toolCalls = [], confidence = 0.85, clarify = null, suggestions = [], ambiguous = false, errors = [] }) {
  const readOnly =
    ok &&
    toolCalls.length > 0 &&
    toolCalls.every((call) => {
      const def = getTool(call.tool);
      return def && !def.write;
    });
  return {
    ...base,
    ok,
    title: title || base.title || "",
    summary: summary || "",
    toolCalls,
    readOnly,
    confidence,
    clarify,
    suggestions,
    ambiguous,
    errors,
  };
}

function ambiguousPlan(base, clarify, suggestions = EXAMPLE_SUGGESTIONS) {
  return makePlan(base, {
    ok: false,
    title: "확인 필요",
    summary: clarify,
    clarify,
    suggestions,
    ambiguous: true,
    errors: [{ code: "ambiguous", message: clarify }],
  });
}

function pickTarget(low, input) {
  if (/(방금|아까|마지막|최근|last|just)/.test(low)) return "last";
  const quoted = /["'“”‘’]([^"'“”‘’]+)["'“”‘’]/.exec(input);
  return null;
}

function extractQuoted(input) {
  const m = /["'“”‘’]([^"'“”‘’]+)["'“”‘’]/.exec(input);
  return m ? m[1].trim() : null;
}

function parseDistanceMeters(low) {
  const mCm = /(\d+(?:\.\d+)?)\s*(?:cm|센티|센치)/i.exec(low);
  if (mCm) return Number(mCm[1]) / 100;
  const mM = /(\d+(?:\.\d+)?)\s*(?:m|미터|메터|meters?)\b/i.exec(low) || /(\d+(?:\.\d+)?)\s*(?:m|미터|메터)(?:\s|$|로|만큼)/.exec(low);
  if (mM) return Number(mM[1]);
  return null;
}

function parseSizeTriplet(low) {
  const three = /(\d+(?:\.\d+)?)\s*(?:m|미터)?\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(?:m|미터)?\s*[x×*]\s*(\d+(?:\.\d+)?)/i.exec(low);
  if (three) return [Number(three[1]), Number(three[2]), Number(three[3])];
  const two = /(\d+(?:\.\d+)?)\s*(?:m|미터)?\s*[x×*]\s*(\d+(?:\.\d+)?)/i.exec(low);
  if (two) return [Number(two[1]), ZONE_CONFIG.defaultSize[1], Number(two[2])];
  return null;
}

function detectCategory(low) {
  for (const [re, id] of CATEGORY_WORDS) if (re.test(low)) return id;
  return null;
}

function detectLayer(low) {
  for (const [re, id] of LAYER_WORDS) if (re.test(low)) return id;
  return null;
}

function detectColor(low) {
  for (const [re, hex] of COLOR_WORDS) if (re.test(low)) return hex;
  return null;
}

function detectTemplate(low) {
  for (const [re, id] of TEMPLATE_WORDS) if (re.test(low)) return id;
  return null;
}

function detectVisibilityVerb(low) {
  const hide = /(숨겨|숨기|숨김|꺼줘|꺼\s|꺼$|끄|비활성|꺼라|꺼놔|\boff\b|hide|disable|turn\s+off)/i.test(low);
  const show = /(보여|보이게|보이|보임|켜줘|켜\s|켜$|켜라|활성|\bon\b|show|enable|turn\s+on|표시)/i.test(low);
  if (hide && !show) return false;
  if (show && !hide) return true;
  return null;
}

function detectEntityTarget(low, input) {
  if (/(방금|아까|마지막|최근|last|just)/.test(low)) return "last";
  const quoted = extractQuoted(input);
  if (quoted) return quoted;
  const named = /([가-힣A-Za-z0-9]+)\s*(?:배너|위젯|스티커|포스터|큐브|구체|기둥|모델|개체|오브젝트|것|거)\s*(?:을|를)?\s*(?:삭제|지워|지우|제거|없애|숨겨|숨기|보여|보이|옮겨|옮기|키워|줄여|돌려|회전|바꿔|변경)/.exec(input);
  if (named) {
    const word = named[1];
    const lower = word.toLowerCase();
    if (!STOP_WORDS.has(word) && !STOP_WORDS.has(lower) && !/^(모든|전체|이런|그런)$/.test(word)) return word;
  }
  return "selected";
}

/**
 * 내장 결정론적 한/영 파서 — API 키 없이 오프라인으로 동작.
 * 반환: { ok, source:"builtin", input, title, summary, toolCalls:[{tool, params}], readOnly, clarify, suggestions, ambiguous, errors }
 */
export function parseBuiltinCommand(controller, rawText) {
  const input = normalizeCommand(rawText);
  const base = { source: "builtin", input };
  if (!input) {
    return ambiguousPlan(base, "명령을 입력해 주세요 — 예: 안내 위젯 추가해줘");
  }
  const low = input.toLowerCase();
  const has = (re) => re.test(low);

  // ---------- 읽기: 진단 ----------
  if (has(/진단|diagnos|현장\s*점검|점검\s*정보|상태\s*보고|기술\s*정보/)) {
    return makePlan(base, {
      title: "진단 정보",
      summary: "현장 진단 정보를 읽어 보여 줍니다.",
      toolCalls: [{ tool: "diagnostics.inspect", params: {} }],
      confidence: 0.95,
    });
  }

  // ---------- 읽기: 장면 요약 ----------
  if (has(/(장면|scene|공간).*(요약|summ)|요약해|요약해줘|^요약$|summari[sz]e|scene summary|what'?s in the scene/)) {
    return makePlan(base, {
      title: "장면 요약",
      summary: "현재 장면을 한눈에 요약합니다.",
      toolCalls: [{ tool: "scene.summary", params: {} }],
      confidence: 0.95,
    });
  }

  // ---------- 읽기: 목록 ----------
  if (has(/(구역|zone|존).*(목록|리스트|뭐|무엇|어떤|현황|list|show)|(목록|리스트|list).*(구역|zone|존)/)) {
    return makePlan(base, {
      title: "구역 목록",
      summary: "구역 목록을 읽어 보여 줍니다.",
      toolCalls: [{ tool: "zone.list", params: {} }],
      confidence: 0.9,
    });
  }
  if (has(/(개체|오브젝트|object|entity|콘텐츠).*(목록|리스트|뭐|무엇|어떤|현황|list|show)|(목록|리스트|list).*(개체|오브젝트|object|entity)/)) {
    const category = detectCategory(low);
    return makePlan(base, {
      title: "개체 목록",
      summary: "개체 목록을 읽어 보여 줍니다.",
      toolCalls: [{ tool: "entity.list", params: category ? { category } : {} }],
      confidence: 0.9,
    });
  }

  // ---------- 읽기: 연쇄 규칙 목록 (0.39.0) ----------
  if (has(/연쇄|체인|chain/) && has(/목록|리스트|현황|보여|뭐|무엇|list|show/)) {
    return makePlan(base, {
      title: "연쇄 규칙 목록",
      summary: "연쇄 규칙을 읽어 보여 줍니다.",
      toolCalls: [{ tool: "chain.list", params: {} }],
      confidence: 0.9,
    });
  }
  if (has(/연쇄|체인|chain/) && has(/지워|지우|삭제|초기화|clear|delete|remove/)) {
    return makePlan(base, {
      title: "연쇄 규칙 모두 삭제",
      summary: "모든 연쇄 규칙을 지웁니다.",
      toolCalls: [{ tool: "chain.delete", params: { target: "all" } }],
      confidence: 0.85,
    });
  }

  // ---------- 되돌리기 ----------
  if (/(^|\s)(되돌려|되돌리|되돌림|undo|rollback|롤백)/.test(low) || /(방금|직전|아까).*(무르|취소|되돌)/.test(low)) {
    return makePlan(base, {
      title: "되돌리기",
      summary: "직전 작업을 되돌립니다.",
      toolCalls: [{ tool: "scene.undo", params: {} }],
      confidence: 0.9,
    });
  }

  // ---------- 저장 ----------
  if (/^(지금\s*)?(장면\s*)?저장|save(\s+the)?\s+scene|^save$|^저장해/.test(low.trim())) {
    return makePlan(base, {
      title: "장면 저장",
      summary: "현재 장면을 로컬 저장소에 저장합니다.",
      toolCalls: [{ tool: "scene.save", params: {} }],
      confidence: 0.9,
    });
  }

  // ---------- 모드 전환 ----------
  if (has(/(일반\s*사용자|뷰어|viewer|생활형).*(모드|로\s*전환|전환|보기)|viewer\s*mode|switch\s+to\s+viewer/)) {
    return makePlan(base, {
      title: "일반 사용자 모드 전환",
      summary: "일반 사용자 뷰로 전환합니다.",
      toolCalls: [{ tool: "scene.switchMode", params: { mode: "viewer" } }],
      confidence: 0.9,
    });
  }
  if (has(/(관리자|어드민|admin|설계자|기술자|콘솔).*(모드|로\s*전환|전환)|admin\s*mode|switch\s+to\s+admin/)) {
    return makePlan(base, {
      title: "관리자 콘솔 전환",
      summary: "관리자·설계자·기술자 콘솔로 전환합니다.",
      toolCalls: [{ tool: "scene.switchMode", params: { mode: "admin" } }],
      confidence: 0.9,
    });
  }

  // ---------- 템플릿 ----------
  if (has(/템플릿|template|팝업\s*스토어|팝업|갤러리|안전\s*구역|포토\s*존/)) {
    const template = detectTemplate(low);
    if (!template) {
      return ambiguousPlan(
        base,
        "어떤 템플릿을 열까요? 팝업스토어 / 갤러리 동선 / 공사 안전구역 / 포토존 중에서 말해 주세요.",
        TEMPLATE_CONFIG.list.map((item) => ({ label: item.name, command: `${item.name} 템플릿 열어줘` }))
      );
    }
    const meta = TEMPLATE_CONFIG.list.find((item) => item.id === template) || { name: template };
    return makePlan(base, {
      title: `템플릿 · ${meta.name}`,
      summary: `${meta.name} 템플릿 장면을 엽니다.`,
      toolCalls: [{ tool: "scene.applyTemplate", params: { template } }],
      confidence: 0.9,
    });
  }

  // ---------- 트리거 해제(설정보다 먼저) ----------
  if (
    has(/반응.*(지워|지우|빼|제거|없애|해제|꺼|오프|clear|remove|reset)|(지워|제거|해제|없애|clear|remove|reset).*(반응|트리거)|(remove|clear|reset).*(trigger|reaction)/)
  ) {
    return makePlan(base, {
      title: "반응 해제",
      summary: "개체의 반응(트리거)을 뺍니다.",
      toolCalls: [{ tool: "trigger.clear", params: { target: detectEntityTarget(low, input) } }],
      confidence: 0.9,
    });
  }

  // ---------- 트리거 설정 ----------
  {
    const proximity = has(/(근접|가까워|가까이|가까우면|다가가|다가오|안에\s*(?:들어|들오|오면)|근처|주변|proximity|\bnear\b|approach)/);
    const tap = has(/(탭|누르면|눌렀|터치|\btap\b|\bclick\b)/);
    const gaze = has(/(시선|바라보|응시|쳐다|\bgaze\b|\blook\b)/);
    const triggerWord = has(/(반응|트리거|reaction|trigger)/);
    const settingVerb = has(/(설정|하게|되게|해줘|set|할래|만들)/);
    const kinds = [proximity ? "proximity" : null, tap ? "tap" : null, gaze ? "gaze" : null].filter(Boolean);
    if ((triggerWord || settingVerb) && kinds.length > 0 && !has(/구역|zone/)) {
      if (kinds.length > 1) {
        return ambiguousPlan(base, "반응 조건이 여러 개 있습니다 — 근접 / 탭 / 시선 중 하나만 말해 주세요.", [
          { label: "근접 반응", command: "가까워지면 반응하게 설정해줘" },
          { label: "탭 반응", command: "탭하면 반응하게 설정해줘" },
          { label: "시선 반응", command: "바라보면 반응하게 설정해줘" },
        ]);
      }
      const kind = kinds[0];
      const params = { target: detectEntityTarget(low, input), kind };
      if (has(/(정지|멈춰|멈춤|pause|stop)/)) params.action = "pause";
      else if (has(/(전환|토글|toggle)/)) params.action = "toggle";
      else if (has(/(강조|하이라이트|highlight)/)) params.action = "highlight";
      if (kind === "proximity") {
        const radius = parseDistanceMeters(low);
        if (radius !== null) params.radiusMeters = radius;
      }
      if (kind === "gaze") {
        const sec = /(\d+(?:\.\d+)?)\s*(?:초|sec|s\b)/.exec(low);
        if (sec) params.dwellMs = Math.round(Number(sec[1]) * 1000);
      }
      if (has(/한\s*번만|한번만|\bonce\b/)) params.once = true;
      const kindLabel = TRIGGER_CONFIG.kindLabels[kind];
      return makePlan(base, {
        title: `${kindLabel} 설정`,
        summary: `개체에 ${kindLabel}을(를) 설정합니다.`,
        toolCalls: [{ tool: "trigger.set", params }],
        confidence: 0.85,
      });
    }
    if (triggerWord && settingVerb && kinds.length === 0 && has(/(설정|해줘|set)/) && !has(/숨겨|숨기|보여|보이|추가|삭제|지워/)) {
      return ambiguousPlan(base, "어떤 조건에 반응할까요? 근접 / 탭 / 시선 중 하나를 말해 주세요.", [
        { label: "근접 반응", command: "가까워지면 반응하게 설정해줘" },
        { label: "탭 반응", command: "탭하면 반응하게 설정해줘" },
        { label: "시선 반응", command: "바라보면 반응하게 설정해줘" },
      ]);
    }
  }

  // ---------- 레이어/카테고리 표시 전환 ----------
  {
    const vis = detectVisibilityVerb(low);
    const hasLayerWord = has(/(레이어|카테고리|\blayer\b|\bcategory\b)/);
    const allLayers =
      has(/(모든|전체|all)\s*(레이어|카테고리|layer|category)/) ||
      has(/(레이어|카테고리|layer|category).*(모두|전부|다\s*(켜|꺼|숨|보)|all)/) ||
      has(/all\s+layers/);
    const catWord = has(/(광고|\bad\b|advert|안내|가이드|\bguide\b|위젯|\bwidget\b|아트|\bart\b)/);
    const layerWordHit = has(/(설치물|개체\s*레이어|\bobjects?\b|그림|획|선\s*레이어|\bstrokes?\b|움직임|모션|\bmotion\b)/);
    const entityWord = has(/(개체|오브젝트|배너|스티커|포스터|큐브|구체|기둥|모델|\bobject\b|\bentity\b|\bbanner\b|\bsticker\b|\bposter\b|\bmodel\b)/);
    const zoneWord = has(/구역|\bzone\b/);
    const layerIntent =
      vis !== null &&
      (allLayers || (hasLayerWord && (catWord || layerWordHit)) || (catWord && !entityWord && !hasLayerWord && !zoneWord));
    if (layerIntent) {
      if (allLayers) {
        return makePlan(base, {
          title: "모든 레이어 전환",
          summary: `일반 사용자 뷰의 모든 카테고리·레이어를 ${vis ? "표시" : "숨김"}합니다.`,
          toolCalls: [{ tool: "layer.visibility", params: { scope: "all", visible: vis } }],
          confidence: 0.9,
        });
      }
      if (hasLayerWord && layerWordHit && !catWord) {
        const layerId = detectLayer(low);
        const meta = PLATFORM_CONFIG.layers.find((layer) => layer.id === layerId);
        return makePlan(base, {
          title: `${meta ? meta.label : "레이어"} ${vis ? "표시" : "숨김"}`,
          summary: `일반 사용자 뷰의 ${meta ? meta.label : "레이어"} 레이어를 ${vis ? "표시" : "숨김"}합니다.`,
          toolCalls: [{ tool: "layer.visibility", params: { scope: "layer", target: layerId, visible: vis } }],
          confidence: 0.88,
        });
      }
      const category = detectCategory(low);
      if (category) {
        return makePlan(base, {
          title: `${categoryLabel(category)} 레이어 ${vis ? "표시" : "숨김"}`,
          summary: `일반 사용자 뷰의 ${categoryIcon(category)} ${categoryLabel(category)} 레이어를 ${vis ? "표시" : "숨김"}합니다.`,
          toolCalls: [{ tool: "layer.visibility", params: { scope: "category", target: category, visible: vis } }],
          confidence: 0.92,
        });
      }
    }
  }

  // ---------- 구역 삭제 ----------
  if (has(/(구역|zone|존).*(삭제|지워|지우|제거|없애|remove|delete)|(삭제|지워|지우|제거|없애|remove|delete).*(구역|zone|존)/)) {
    let target = "selected";
    if (has(/선택/)) target = "selected";
    else if (has(/(방금|아까|마지막|최근)/)) target = "last";
    else {
      const quoted = extractQuoted(input);
      const named = /([가-힣A-Za-z0-9]+)\s*구역\s*(?:을|를)?\s*(?:삭제|지워|지우|제거|없애)/.exec(input);
      if (quoted) target = quoted;
      else if (named && !STOP_WORDS.has(named[1])) target = named[1];
    }
    return makePlan(base, {
      title: "구역 삭제",
      summary: "구역을 삭제합니다.",
      toolCalls: [{ tool: "zone.delete", params: { target } }],
      confidence: 0.9,
    });
  }

  // ---------- 구역 추가 ----------
  if (
    has(/(구역|zone|존).*(추가|만들|만드|생성|놓아|놓|add|create|place)|(추가|만들|만드|생성|add|create).*(구역|zone|존)|new\s+zone/)
  ) {
    const params = {};
    if (/이름은|이름|name/i.test(input)) {
      const named = /(?:이름은|이름|name)\s*["'“”‘’]?([^\s"'“”‘’]+)["'“”‘’]?/i.exec(input);
      if (named && named[1]) params.label = named[1];
    }
    if (!params.label) {
      const quoted = extractQuoted(input);
      if (quoted) params.label = quoted;
    }
    if (!params.label) {
      const before = /([가-힣A-Za-z0-9]+)\s*구역\s*(?:추가|만들|만드|생성|놓아|놓|add|create)/.exec(input);
      if (before && !STOP_WORDS.has(before[1]) && !/^(추가|만들|만드|생성|새|새로운)$/.test(before[1])) params.label = before[1];
    }
    const size = has(/넓게|크게|wide|big/) ? [1.8, 1.4, 1.8] : has(/높게|tall/) ? [1.2, 2.0, 1.2] : has(/작게|좁게|small/) ? [0.8, 1.0, 0.8] : null;
    const parsedSize = parseSizeTriplet(low);
    if (parsedSize) params.size = parsedSize;
    else if (size) params.size = size;
    const rot = /(\d+)\s*(?:도|deg|°)/.exec(low);
    if (rot) params.rotationYDeg = Number(rot[1]);
    return makePlan(base, {
      title: params.label ? `구역 추가 · ${params.label}` : "구역 추가",
      summary: "새 공간 구역을 만듭니다.",
      toolCalls: [{ tool: "zone.create", params }],
      confidence: 0.9,
    });
  }

  // ---------- 개체 삭제 ----------
  if (
    has(/(삭제|지워|지우|제거|없애|없에|remove|delete)/) &&
    has(/(개체|오브젝트|것|거|배너|위젯|스티커|포스터|큐브|구체|기둥|모델|object|entity|banner|widget|sticker|poster|cube|sphere|pillar|model)/) &&
    !has(/구역|zone/)
  ) {
    if (has(/모든|전체|all/)) {
      return ambiguousPlan(base, "모든 개체 삭제는 한 번에 실행하지 않습니다 — 선택한 개체만 지우거나 [개체·레이어] 탭의 [전체 숨기기]를 써 주세요.", [
        { label: "선택 개체 삭제", command: "선택한 개체 지워줘" },
        { label: "방금 만든 거 삭제", command: "방금 만든 거 삭제해줘" },
      ]);
    }
    return makePlan(base, {
      title: "개체 삭제",
      summary: "개체를 삭제합니다.",
      toolCalls: [{ tool: "entity.delete", params: { target: detectEntityTarget(low, input) } }],
      confidence: 0.9,
    });
  }

  // ---------- 개체 숨기기/보이기 ----------
  if (
    has(/(개체|오브젝트|배너|위젯|스티커|포스터|큐브|구체|기둥|모델|object|entity|banner|widget|sticker)\s*(을|를)?\s*(숨겨|숨기|hide)|(숨겨|숨기|hide)\s*(개체|오브젝트|배너|위젯|스티커|포스터|object|entity|banner)|hide\s+(the\s+)?(selected\s+)?(object|entity|banner|widget|sticker|poster)/)
  ) {
    if (has(/모든|전체|all/)) {
      return ambiguousPlan(base, "모든 개체를 숨기려면 [개체·레이어] 탭의 [전체 숨기기]나 '모든 레이어 숨겨줘'를 써 주세요.", [
        { label: "모든 레이어 숨김", command: "모든 레이어 숨겨줘" },
        { label: "선택 개체 숨김", command: "선택한 개체 숨겨줘" },
      ]);
    }
    return makePlan(base, {
      title: "개체 숨김",
      summary: "개체를 숨깁니다(삭제 아님).",
      toolCalls: [{ tool: "entity.update", params: { target: detectEntityTarget(low, input), hidden: true } }],
      confidence: 0.9,
    });
  }
  if (
    has(/(개체|오브젝트|배너|위젯|스티커|포스터|큐브|구체|기둥|모델|object|entity|banner|widget|sticker)\s*(을|를)?\s*(다시\s*)?(보여|보이게|보이|show|숨김\s*풀|숨김\s*해제)|show\s+(the\s+)?(selected\s+)?(object|entity|banner|widget|sticker|poster)/)
  ) {
    return makePlan(base, {
      title: "개체 보이기",
      summary: "개체를 다시 보이게 합니다.",
      toolCalls: [{ tool: "entity.update", params: { target: detectEntityTarget(low, input), hidden: false } }],
      confidence: 0.88,
    });
  }

  // ---------- 개체 색 ----------
  {
    const color = detectColor(low);
    if (color && has(/(색|색깔|컬러|color|바꿔|칠해|바꾸)/)) {
      return makePlan(base, {
        title: "개체 색 변경",
        summary: `개체 색을 ${color} 로 바꿉니다.`,
        toolCalls: [{ tool: "entity.style", params: { target: detectEntityTarget(low, input), color } }],
        confidence: 0.85,
      });
    }
  }

  // ---------- 카테고리 이동 ----------
  if (has(/(광고|안내|위젯|아트)\s*(레이어|카테고리)?\s*(로|으로)\s*(옮겨|바꿔|변경|이동)|(move|change).*(category)/)) {
    const category = detectCategory(low) || "art";
    return makePlan(base, {
      title: "개체 카테고리 변경",
      summary: `개체를 ${categoryLabel(category)} 카테고리로 옮깁니다.`,
      toolCalls: [{ tool: "entity.update", params: { target: detectEntityTarget(low, input), category } }],
      confidence: 0.85,
    });
  }

  // ---------- 문구 변경 ----------
  {
    const quoted = extractQuoted(input);
    if (quoted && has(/(문구|텍스트|글자)/) && has(/(바꿔|변경|수정|로\s*해|으로\s*해)/)) {
      return makePlan(base, {
        title: "문구 변경",
        summary: `개체 문구를 “${quoted}”(으)로 바꿉니다.`,
        toolCalls: [{ tool: "entity.update", params: { target: detectEntityTarget(low, input), text: quoted } }],
        confidence: 0.85,
      });
    }
  }

  // ---------- 개체 변형(이동·크기·회전) ----------
  {
    const params = { target: detectEntityTarget(low, input) };
    let any = false;
    const moveVerb = has(/(옮겨|옮기|이동|move|밀어|민다)/);
    const distance = parseDistanceMeters(low);
    const dirs = [
      [/(오른쪽|오른편|우측|\bright\b)/, [1, 0, 0]],
      [/(왼쪽|왼편|좌측|\bleft\b)/, [-1, 0, 0]],
      [/(위로|위쪽|올려|올리|\bup\b)/, [0, 1, 0]],
      [/(아래로|아래쪽|내려|내리|\bdown\b)/, [0, -1, 0]],
      [/(앞으로|앞쪽|forward|\bforward\b)/, [0, 0, -1]],
      [/(뒤로|뒷쪽|뒤쪽|\bback\b|\bbackward\b)/, [0, 0, 1]],
    ];
    let dirVec = null;
    for (const [re, vec] of dirs) if (re.test(low)) { dirVec = vec; break; }
    if (dirVec && (moveVerb || distance !== null)) {
      const meters = distance === null ? 0.3 : distance;
      params.move = [round3(dirVec[0] * meters), round3(dirVec[1] * meters), round3(dirVec[2] * meters)];
      any = true;
    }
    let scale = null;
    const nTimes = /(\d+(?:\.\d+)?)\s*배/.exec(low);
    const scaleX = /scale\s*(?:up|to|by)?\s*(\d+(?:\.\d+)?)\s*x?/i.exec(low);
    if (nTimes) scale = Number(nTimes[1]);
    else if (scaleX) scale = Number(scaleX[1]);
    else if (has(/(키워|키우|확대|enlarge|scale\s+up)/)) scale = 1.25;
    else if (has(/(줄여|줄이|축소|작게|shrink|scale\s+down)/)) scale = 0.8;
    if (scale !== null) {
      if (has(/줄여|줄이|축소|작게|shrink|down/) && !nTimes && !scaleX) scale = 0.8;
      if (nTimes && has(/줄여|줄이|축소|작게|shrink|down/)) scale = 1 / Number(nTimes[1]);
      if (scaleX && has(/줄여|줄이|축소|작게|shrink|down/)) scale = 1 / Number(scaleX[1]);
      params.scale = round3(scale);
      any = true;
    }
    const rotateDeg = /(\d+(?:\.\d+)?)\s*(?:도|deg|degrees?|°)/.exec(low);
    const rotateVerb = has(/(돌려|돌리|회전|틀어|틀|rotate|spin)/);
    if (rotateVerb && rotateDeg) {
      const deg = Number(rotateDeg[1]);
      params.rotateDeltaDeg = has(/(왼쪽|반시계|좌측|left|counter)/) ? -deg : deg;
      any = true;
    }
    if (any) {
      return makePlan(base, {
        title: "개체 변형",
        summary: "개체를 옮기거나 크기·회전을 바꿉니다.",
        toolCalls: [{ tool: "entity.transform", params }],
        confidence: 0.85,
      });
    }
    if ((moveVerb || (distance !== null && has(/개체|오브젝트|배너|위젯|모델/))) && !dirVec && !params.move) {
      return ambiguousPlan(base, "어느 방향으로 옮길까요? 예: 오른쪽으로 0.5m 옮겨줘 / 위로 0.3m 옮겨줘", [
        { label: "오른쪽 0.5m", command: "선택한 개체 오른쪽으로 0.5m 옮겨줘" },
        { label: "위로 0.3m", command: "선택한 개체 위로 0.3m 옮겨줘" },
      ]);
    }
  }

  // ---------- 개체 추가 ----------
  if (has(/(추가|만들|만드|생성|놓아|놓|배치|넣어|add|create|place|spawn)/) && !has(/구역|zone/)) {
    const category = detectCategory(low);
    let kind = null;
    let title = "";
    let text = null;
    if (has(/위젯|widget/)) {
      kind = "panel";
      title = has(/안내|가이드/) ? "안내 위젯 추가" : "위젯 추가";
    } else if (has(/배너|banner/)) {
      kind = "banner";
      title = "배너 추가";
    } else if (has(/스티커|sticker/)) {
      kind = "sticker";
      title = "스티커 추가";
    } else if (has(/포스터|이미지|사진|광고물|poster|image/)) {
      kind = "image";
      title = "포스터 추가";
    } else if (has(/3d\s*모델|모델|\bmodel\b/)) {
      kind = "model";
      title = "3D 모델 추가";
    } else if (has(/큐브|상자|박스|\bcube\b|\bbox\b/)) {
      kind = "cube";
      title = "큐브 추가";
    } else if (has(/구체|공\b|스피어|\bsphere\b|\bball\b/)) {
      kind = "sphere";
      title = "구체 추가";
    } else if (has(/기둥|\bpillar\b|\bcolumn\b/)) {
      kind = "pillar";
      title = "기둥 추가";
    } else if (has(/패널|판넬|\bpanel\b/)) {
      kind = "panel";
      title = "패널 추가";
    } else if (has(/광고|\bad\b|advert/)) {
      kind = "image";
      title = "광고 추가";
    } else if (has(/안내|가이드|\bguide\b/)) {
      kind = "banner";
      title = "안내 배너 추가";
    } else if (has(/개체|오브젝트|object|entity|콘텐츠/)) {
      kind = "cube";
      title = "개체 추가";
    }
    if (kind) {
      const params = { kind };
      if (kind === "panel" && has(/위젯|widget/)) params.category = "widget";
      else if (kind === "banner") params.category = category || "guide";
      else if (kind === "sticker") params.category = category && category !== "ad" ? category : "guide";
      else if (kind === "image") params.category = category && category !== "widget" ? category : "ad";
      else if (kind === "model") params.category = category || "art";
      else if (category) params.category = category;
      if (kind === "banner" || kind === "sticker") {
        const quoted = extractQuoted(input);
        if (quoted) text = quoted;
        else if (kind === "banner") {
          const before = /([가-힣A-Za-z0-9!?♥★]+)\s*배너/.exec(input);
          const word = before ? before[1] : null;
          if (word && !STOP_WORDS.has(word) && !/^(추가|만들|만드|생성|안내|가이드|광고|아트|새)$/.test(word)) text = word;
          else if (category === "ad") text = "광고";
          else if (category === "art") text = "아트";
          else if (params.category === "guide" || has(/안내/)) text = "안내";
        } else {
          const before = /([가-힣A-Za-z0-9!?♥★→↑ⓘ☕🎨✓]+)\s*스티커/.exec(input);
          if (before && !STOP_WORDS.has(before[1]) && !/^(추가|만들|만드|생성)$/.test(before[1])) text = before[1];
        }
        if (text) params.text = text;
      }
      const zoneBefore =
        /(?:["'“”‘’]([^"'“”‘’]+)["'“”‘’]|([가-힣A-Za-z0-9]+))\s*구역\s*(?:안에|안|에)/.exec(input);
      if (zoneBefore) {
        const label = zoneBefore[1] || zoneBefore[2];
        if (label && !STOP_WORDS.has(label) && !/^(이|그|저|새|모든|전체)$/.test(label)) params.zone = label;
      }
      if (has(/크게|big/)) params.size = kind === "banner" ? [1.4, 0.4, 0.02] : [0.5, 0.5, 0.5];
      return makePlan(base, {
        title,
        summary: "새 개체를 만들어 공간에 놓습니다.",
        toolCalls: [{ tool: "entity.create", params }],
        confidence: 0.88,
      });
    }
  }

  // ---------- 모호한 입력 — 도움말 제안 ----------
  if (has(/^(추가|만들|만드|생성|add|create)/) || has(/(추가해|만들어|생성해).*(줘|봐)/)) {
    return ambiguousPlan(base, "무엇을 추가할까요? 예: 안내 위젯 추가 / 구역 추가 / 배너 추가");
  }
  if (has(/^(숨겨|숨기|가려|hide)/) || has(/숨겨줘|숨기|가려줘/)) {
    return ambiguousPlan(base, "무엇을 숨길까요? 예: 광고 레이어 숨겨줘 / 선택한 개체 숨겨줘");
  }
  if (has(/^(지워|삭제|제거|없애|delete|remove)/) || has(/지워줘|삭제해|제거해/)) {
    return ambiguousPlan(base, "무엇을 지울까요? 예: 선택한 개체 지워줘 / 방금 만든 거 삭제해줘");
  }
  if (has(/^(보여|보이|켜|show)/) || has(/보여줘|켜줘/)) {
    return ambiguousPlan(base, "무엇을 보여 줄까요? 예: 모든 레이어 보여줘 / 선택한 개체 보여줘");
  }
  return ambiguousPlan(base, "명령을 이해하지 못했습니다 — 아래 예시처럼 말해 보세요.");
}

// ===================== 요약·문서용 =====================

export function describeToolCatalog() {
  return RAW_TOOLS.map((tool) => `${tool.write ? "쓰기" : "읽기"} ${tool.name} — ${tool.title}`).join("\n");
}
