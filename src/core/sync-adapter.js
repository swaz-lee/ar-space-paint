// [MODULE] src/core/sync-adapter.js — 동기화 어댑터 계약 + 변경분(Patch) 교환 (0.38.0)
//
//  1. 어댑터 계층 — 저장/불러오기를 localStorage 에서 떼어내는 계약.
//     · LocalSceneAdapter  : 기본. 브라우저 localStorage(scene-store)를 그대로 쓴다.
//     · RemoteSceneAdapter : 원격 서버(HTTP/WebSocket/Supabase 등)용 계약 구현. 서버는 아직 미연동 —
//                            endpoint 가 없으면 모든 호출이 not_connected 로 정직하게 실패한다(가짜 성공 없음).
//     어댑터 인터페이스: { id, label, kind, connect(), getStatus(), load(), save(scene), describe() }
//
//  2. 변경분(Patch) — 장면 전체가 아니라 기준 리비전 대비 달라진 항목·필드만 주고받는다.
//     patch.ops = { zones, entities, chains, strokes, assets, models, settings }
//       · added   : 새 항목 전체
//       · removed : { id, label }
//       · updated : { id, label, fields:[...], before:{field:value}, after:{field:value} }   ← 3-way 미니 기준 포함
//     받는 쪽은 before 와 현재 값을 비교해 "상대가 바꾸지 않은 필드"만 자동 적용하고,
//     양쪽이 같은 필드를 다르게 바꿨으면 충돌(conflict)로 남겨 사용자가 로컬 유지 / 들어오는 값 적용 을 고른다.
//     · 프레즌스/실시간 다중 사용자 동시 편집은 아직 아니다 — 리비전 기반 비동기 교환(내보내기→가져오기→병합) 계약이다.

export const PATCH_FORMAT = "ar-space-patch";
export const PATCH_VERSION = 1;
export const SYNC_CONTRACT_VERSION = 1;

// ===================== 유틸 =====================

function isObj(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function stableStringify(value) {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}

function valuesEqual(a, b) {
  return stableStringify(a) === stableStringify(b);
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function truncateLabel(text, max = 40) {
  const value = String(text ?? "");
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

// ===================== 필드 규칙 =====================

const ZONE_FIELDS = ["label", "center", "size", "rotationY", "color", "opacity", "locked", "owner"];
const ENTITY_FIELDS = [
  "kind",
  "center",
  "size",
  "zoneId",
  "trigger",
  "motion",
  "motionPlaying",
  "motionTime",
  "pose",
  "text",
  "hidden",
  "category",
  "motionPolicy",
  "imageId",
  "modelId",
  "modelStyle",
  "modelParts",
  "clip",
];
// 스스로 움직이는 개체(재생 중 모션 있음)의 엔진 소유 런타임 필드 — 0.36.0 되돌리기와 같은 규칙으로 패치 비교에서 뺀다
const ENTITY_RUNTIME_FIELDS = new Set(["center", "motionTime", "pose"]);
const CHAIN_FIELDS = ["enabled", "when", "actions", "cooldownMs", "once"];

function entityLabel(entity) {
  if (!entity) return "";
  if (entity.text && entity.text.content) return truncateLabel(entity.text.content);
  return truncateLabel(`${entity.kind || "개체"} ${entity.id || ""}`.trim());
}

function zoneLabel(zone) {
  return truncateLabel(zone && zone.label ? zone.label : zone && zone.id ? zone.id : "");
}

function chainLabel(rule) {
  if (!rule) return "";
  const when = rule.when || {};
  return truncateLabel(`${rule.id || "chain"} · ${when.type || ""}${when.entityId ? ` ${when.entityId}` : ""}${when.zoneId ? ` ${when.zoneId}` : ""}`);
}

function isRuntimeEntity(entity) {
  return Boolean(entity && entity.motion && entity.motionPlaying);
}

function diffItemList(type, baseList, targetList, fields, labelOf, { runtimeAware = false } = {}) {
  const baseById = new Map((baseList || []).map((item) => [item.id, item]));
  const targetById = new Map((targetList || []).map((item) => [item.id, item]));
  const added = [];
  const removed = [];
  const updated = [];
  for (const [id, target] of targetById) {
    const base = baseById.get(id);
    if (!base) {
      added.push(clone(target));
      continue;
    }
    const skip = runtimeAware && isRuntimeEntity(base) && isRuntimeEntity(target) ? ENTITY_RUNTIME_FIELDS : null;
    const before = {};
    const after = {};
    const changed = [];
    for (const field of fields) {
      if (skip && skip.has(field)) continue;
      const a = base[field];
      const b = target[field];
      if (!valuesEqual(a, b)) {
        before[field] = clone(a === undefined ? null : a);
        after[field] = clone(b === undefined ? null : b);
        changed.push(field);
      }
    }
    if (changed.length > 0) {
      updated.push({ id, label: labelOf(target), fields: changed, before, after });
    }
  }
  for (const [id, base] of baseById) {
    if (!targetById.has(id)) removed.push({ id, label: labelOf(base) });
  }
  return { added, removed, updated };
}

function diffStrokeList(baseList, targetList) {
  const baseById = new Map((baseList || []).map((s) => [s.id, s]));
  const targetById = new Map((targetList || []).map((s) => [s.id, s]));
  const added = [];
  const removed = [];
  for (const [id, target] of targetById) {
    if (!baseById.has(id)) added.push(clone(target));
    else if (!valuesEqual(baseById.get(id), target)) {
      // 획은 불변(그리면 새 획) — 같은 id 내용이 다르면 교체로 본다
      removed.push({ id, label: `획 ${id}` });
      added.push(clone(target));
    }
  }
  for (const [id] of baseById) if (!targetById.has(id)) removed.push({ id, label: `획 ${id}` });
  return { added, removed, updated: [] };
}

function diffAssetList(baseList, targetList, labelOf) {
  const baseById = new Map((baseList || []).map((item) => [item.id, item]));
  const targetById = new Map((targetList || []).map((item) => [item.id, item]));
  const added = [];
  const removed = [];
  for (const [id, target] of targetById) {
    if (!baseById.has(id)) added.push(clone(target));
    else if (!valuesEqual(baseById.get(id), target)) added.push(clone(target)); // 참조 자산 교체는 추가로 실어 보낸다
  }
  for (const [id, base] of baseById) if (!targetById.has(id)) removed.push({ id, label: labelOf(base) });
  return { added, removed, updated: [] };
}

function emptyOps() {
  return {
    zones: { added: [], removed: [], updated: [] },
    entities: { added: [], removed: [], updated: [] },
    chains: { added: [], removed: [], updated: [] },
    strokes: { added: [], removed: [], updated: [] },
    assets: { added: [], removed: [], updated: [] },
    models: { added: [], removed: [], updated: [] },
    settings: null,
  };
}

function opsSummary(ops) {
  const count = (part) => ({
    added: part.added.length,
    removed: part.removed.length,
    updated: part.updated.length,
    total: part.added.length + part.removed.length + part.updated.length,
  });
  const zones = count(ops.zones);
  const entities = count(ops.entities);
  const chains = count(ops.chains);
  const strokes = count(ops.strokes);
  const assets = count(ops.assets);
  const models = count(ops.models);
  const settings = ops.settings ? 1 : 0;
  return {
    zones,
    entities,
    chains,
    strokes,
    assets,
    models,
    settings,
    total: zones.total + entities.total + chains.total + strokes.total + assets.total + models.total + settings,
  };
}

export function patchHasChanges(patch) {
  if (!patch || !patch.ops) return false;
  return opsSummary(patch.ops).total > 0;
}

/**
 * 기준 장면(baseScene) → 대상 장면(targetScene) 변경분 패치를 만든다.
 * 두 장면 모두 scene-store 의 저장용(로컬 좌표) 장면 객체여야 한다.
 */
export function createScenePatch(baseScene, targetScene, { note = "", now = Date.now() } = {}) {
  const base = baseScene || {};
  const target = targetScene || {};
  const ops = emptyOps();
  ops.zones = diffItemList("zone", base.zones || [], target.zones || [], ZONE_FIELDS, zoneLabel);
  ops.entities = diffItemList("entity", base.entities || [], target.entities || [], ENTITY_FIELDS, entityLabel, { runtimeAware: true });
  ops.chains = diffItemList("chain", base.chains || [], target.chains || [], CHAIN_FIELDS, chainLabel);
  ops.strokes = diffStrokeList(base.strokes || [], target.strokes || []);
  ops.assets = diffAssetList(base.assets || [], target.assets || [], (item) => truncateLabel(item && item.name ? item.name : "자산"));
  ops.models = diffAssetList(base.models || [], target.models || [], (item) => truncateLabel(item && item.name ? item.name : "모델"));
  const baseSettings = base.settings || null;
  const targetSettings = target.settings || null;
  if (!valuesEqual(baseSettings, targetSettings)) {
    ops.settings = { before: clone(baseSettings), after: clone(targetSettings) };
  }
  const summary = opsSummary(ops);
  return {
    format: PATCH_FORMAT,
    version: PATCH_VERSION,
    projectId: target.projectId || base.projectId || null,
    baseRevision: Number.isFinite(base.revision) ? base.revision : null,
    targetRevision: Number.isFinite(target.revision) ? target.revision : null,
    baseAppVersion: base.appVersion || null,
    targetAppVersion: target.appVersion || null,
    createdAt: new Date(now).toISOString(),
    note: typeof note === "string" ? note.slice(0, 80) : "",
    summary,
    ops,
  };
}

export function parseScenePatch(raw) {
  let data = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch (err) {
      return { ok: false, error: `패치 JSON 을 읽지 못했습니다 (${err && err.message ? err.message : "형식 오류"}).` };
    }
  }
  if (!isObj(data)) return { ok: false, error: "패치 파일이 JSON 객체가 아닙니다." };
  if (data.format !== PATCH_FORMAT) return { ok: false, error: "AR 공간 플랫폼 변경분(Patch) 파일이 아닙니다 (format 불일치)." };
  if (data.version !== PATCH_VERSION) return { ok: false, error: `지원하지 않는 패치 버전입니다 (v${data.version}).` };
  if (!isObj(data.ops)) return { ok: false, error: "패치에 ops 가 없습니다." };
  const ops = emptyOps();
  for (const key of ["zones", "entities", "chains", "strokes", "assets", "models"]) {
    const part = data.ops[key] || {};
    ops[key] = {
      added: Array.isArray(part.added) ? part.added.filter(isObj) : [],
      removed: Array.isArray(part.removed) ? part.removed.filter((item) => isObj(item) && typeof item.id === "string") : [],
      updated: Array.isArray(part.updated) ? part.updated.filter((item) => isObj(item) && typeof item.id === "string" && isObj(item.before) && isObj(item.after)) : [],
    };
  }
  ops.settings = isObj(data.ops.settings) ? data.ops.settings : null;
  const patch = {
    format: PATCH_FORMAT,
    version: PATCH_VERSION,
    projectId: typeof data.projectId === "string" ? data.projectId : null,
    baseRevision: Number.isFinite(data.baseRevision) ? data.baseRevision : null,
    targetRevision: Number.isFinite(data.targetRevision) ? data.targetRevision : null,
    baseAppVersion: typeof data.baseAppVersion === "string" ? data.baseAppVersion : null,
    targetAppVersion: typeof data.targetAppVersion === "string" ? data.targetAppVersion : null,
    createdAt: typeof data.createdAt === "string" ? data.createdAt : new Date(0).toISOString(),
    note: typeof data.note === "string" ? data.note.slice(0, 80) : "",
    summary: opsSummary(ops),
    ops,
  };
  return { ok: true, patch };
}

function previewPart(type, currentList, part, labelOf) {
  const list = Array.isArray(currentList) ? currentList : [];
  const currentById = new Map(list.map((item) => [item.id, item]));
  const changes = [];
  const conflicts = [];
  for (const item of part.added) {
    const existing = currentById.get(item.id);
    if (!existing) {
      changes.push({ type, op: "add", id: item.id, label: labelOf(item), fields: [] });
    } else if (!valuesEqual(existing, item)) {
      conflicts.push({ type, op: "add", id: item.id, label: labelOf(item), field: "(항목 전체)", base: null, local: existing, incoming: item, reason: "같은 id 의 다른 항목이 이미 있습니다" });
    }
  }
  for (const item of part.removed) {
    const existing = currentById.get(item.id);
    if (existing) changes.push({ type, op: "remove", id: item.id, label: labelOf(existing) || item.label || item.id, fields: [] });
  }
  for (const update of part.updated) {
    const existing = currentById.get(update.id);
    if (!existing) {
      conflicts.push({ type, op: "update", id: update.id, label: update.label || labelOf({ id: update.id }), field: "(항목 없음)", base: null, local: null, incoming: update.after, reason: "로컬에 없는 항목을 수정하려고 합니다" });
      continue;
    }
    const cleanFields = [];
    for (const field of update.fields) {
      const before = update.before[field];
      const after = update.after[field];
      const local = existing[field] === undefined ? null : existing[field];
      if (valuesEqual(local, after)) continue; // 이미 같은 값 — 건너뜀
      if (valuesEqual(local, before)) {
        cleanFields.push(field);
      } else {
        conflicts.push({ type, op: "update", id: update.id, label: update.label || labelOf(existing), field, base: before, local, incoming: after, reason: "로컬과 들어오는 변경이 서로 다르게 바꿨습니다" });
      }
    }
    if (cleanFields.length > 0) changes.push({ type, op: "update", id: update.id, label: update.label || labelOf(existing), fields: cleanFields });
  }
  return { changes, conflicts };
}

const TYPE_LABELS = { zone: "구역", entity: "개체", chain: "연쇄 규칙", stroke: "그린 선", asset: "이미지 자산", model: "3D 모델" };

/**
 * 받는 쪽 장면에 패치를 적용하면 무엇이 바뀌고 무엇이 충돌하는지 미리 계산한다(상태는 바꾸지 않는다).
 */
export function previewPatchMerge(currentScene, patch) {
  const ops = patch && patch.ops ? patch.ops : emptyOps();
  const parts = [
    ["zone", currentScene && currentScene.zones, ops.zones, zoneLabel],
    ["entity", currentScene && currentScene.entities, ops.entities, entityLabel],
    ["chain", currentScene && currentScene.chains, ops.chains, chainLabel],
    ["stroke", currentScene && currentScene.strokes, ops.strokes, () => ""],
    ["asset", currentScene && currentScene.assets, ops.assets, (item) => (item && item.name) || "자산"],
    ["model", currentScene && currentScene.models, ops.models, (item) => (item && item.name) || "모델"],
  ];
  const changes = [];
  const conflicts = [];
  for (const [type, list, part, labelOf] of parts) {
    const out = previewPart(type, list, part, labelOf);
    for (const c of out.changes) changes.push({ ...c, typeLabel: TYPE_LABELS[type] || type });
    for (const c of out.conflicts) conflicts.push({ ...c, typeLabel: TYPE_LABELS[type] || type });
  }
  if (ops.settings) {
    const local = currentScene && currentScene.settings !== undefined ? currentScene.settings : null;
    if (!valuesEqual(local, ops.settings.after)) {
      if (valuesEqual(local, ops.settings.before)) {
        changes.push({ type: "settings", op: "update", id: "settings", label: "장면 설정", fields: Object.keys(ops.settings.after || {}), typeLabel: "장면 설정" });
      } else {
        conflicts.push({ type: "settings", op: "update", id: "settings", label: "장면 설정", field: "(전체)", base: ops.settings.before, local, incoming: ops.settings.after, reason: "로컬과 들어오는 변경이 서로 다르게 바꿨습니다", typeLabel: "장면 설정" });
      }
    }
  }
  const counts = {
    add: changes.filter((c) => c.op === "add").length,
    remove: changes.filter((c) => c.op === "remove").length,
    update: changes.filter((c) => c.op === "update").length,
    conflicts: conflicts.length,
    changes: changes.length,
  };
  return {
    ok: true,
    patchFormat: patch && patch.format,
    patchVersion: patch && patch.version,
    projectId: patch && patch.projectId,
    baseRevision: patch && patch.baseRevision,
    targetRevision: patch && patch.targetRevision,
    createdAt: patch && patch.createdAt,
    note: patch && patch.note,
    currentRevision: currentScene && currentScene.revision !== undefined ? currentScene.revision : null,
    sameProject: Boolean(patch && patch.projectId && currentScene && currentScene.projectId && patch.projectId === currentScene.projectId),
    changes,
    conflicts,
    counts,
    canApply: true,
  };
}

/**
 * 패치를 받는 쪽 장면에 3-way 병합한다. 원본은 바꾸지 않고 새 장면 객체를 돌려준다.
 *  - conflictPolicy "local"    : 충돌 필드는 로컬 값 유지 (기본)
 *  - conflictPolicy "incoming" : 충돌 필드도 들어오는 값으로 덮어씀
 */
export function mergePatchIntoScene(currentScene, patch, { conflictPolicy = "local" } = {}) {
  const preview = previewPatchMerge(currentScene, patch);
  const ops = patch && patch.ops ? patch.ops : emptyOps();
  const merged = clone(currentScene || {});
  for (const key of ["zones", "entities", "chains", "strokes", "assets", "models"]) {
    if (!Array.isArray(merged[key])) merged[key] = [];
  }
  const opsByType = {
    zone: ["zones", ops.zones],
    entity: ["entities", ops.entities],
    chain: ["chains", ops.chains],
    stroke: ["strokes", ops.strokes],
    asset: ["assets", ops.assets],
    model: ["models", ops.models],
  };
  const takeIncoming = conflictPolicy === "incoming";

  for (const [type, [key, part]] of Object.entries(opsByType)) {
    const list = merged[key];
    // 1) 추가 — 같은 id 가 없을 때만
    for (const item of part.added) {
      const existing = list.find((x) => x.id === item.id);
      if (!existing) list.push(clone(item));
      else if (takeIncoming && !valuesEqual(existing, item)) {
        const idx = list.indexOf(existing);
        list[idx] = clone(item);
      }
    }
    // 2) 삭제
    for (const item of part.removed) {
      const idx = list.findIndex((x) => x.id === item.id);
      if (idx >= 0) list.splice(idx, 1);
    }
    // 3) 필드 수정 — before 와 같거나(깨끗) 충돌인데 incoming 정책이면 적용
    for (const update of part.updated) {
      const existing = list.find((x) => x.id === update.id);
      if (!existing) continue;
      for (const field of update.fields) {
        const localVal = existing[field] === undefined ? null : existing[field];
        const before = update.before[field];
        const after = update.after[field];
        if (valuesEqual(localVal, after)) continue;
        if (valuesEqual(localVal, before) || takeIncoming) {
          existing[field] = clone(after);
        }
      }
    }
  }
  if (ops.settings) {
    const local = merged.settings === undefined ? null : merged.settings;
    if (!valuesEqual(local, ops.settings.after) && (valuesEqual(local, ops.settings.before) || takeIncoming)) {
      merged.settings = clone(ops.settings.after);
    }
  }
  return {
    scene: merged,
    preview,
    conflictPolicy: takeIncoming ? "incoming" : "local",
    applied: preview.changes,
    conflicts: preview.conflicts,
    keptLocal: takeIncoming ? [] : preview.conflicts,
    overwritten: takeIncoming ? preview.conflicts : [],
  };
}

// ===================== 저장/동기화 어댑터 계약 =====================

export const ADAPTER_INTERFACE = [
  "id: 어댑터 식별자",
  "label: 표시 이름",
  "kind: 'local' | 'remote'",
  "connect(): Promise<{ok, connected, message}>",
  "getStatus(): {id, label, kind, connected, mode, message, capabilities}",
  "load(projectId?): Promise<{status, ok, scene?, warnings?, message?}>",
  "save(scene): Promise<{ok, message?, reason?}>",
  "describe(): 계약 설명(리뷰용)",
];

export function syncAdapterContract() {
  return {
    version: SYNC_CONTRACT_VERSION,
    interface: [...ADAPTER_INTERFACE],
    local: {
      id: "local",
      storageKey: "ar_space_paint:v2:autosave",
      capabilities: { remote: false, realtime: false, revisions: true, auth: false, conflictResolution: "revision-patch-3way" },
    },
    remote: {
      id: "remote",
      note: "계약만 구현 — 실제 서버 미연동. endpoint 를 넣으면 load/save 가 실제 HTTP 요청을 보낸다(인증·충돌 해소는 서버 몫).",
      expected: {
        load: "GET {endpoint}/scenes/{projectId} → 200 { scene } | 404",
        save: "PUT {endpoint}/scenes/{projectId} (If-Match: revision) → 200 { ok, revision } | 409 { conflict, scene }",
        auth: "Authorization: Bearer <OAuth 토큰> — 서버 인증(RBAC)이 역할을 내려주면 SecurityManager.setRole 에 넣는다",
      },
      capabilities: { remote: true, realtime: false, revisions: true, auth: "bearer (예정)", conflictResolution: "revision-patch-3way" },
    },
  };
}

export class LocalSceneAdapter {
  constructor(storage, { saveImpl = null, loadImpl = null } = {}) {
    this.id = "local";
    this.label = "브라우저 로컬 저장소";
    this.kind = "local";
    this.storage = storage;
    this._saveImpl = saveImpl;
    this._loadImpl = loadImpl;
  }

  async connect() {
    return { ok: Boolean(this.storage), connected: Boolean(this.storage), message: this.storage ? "로컬 저장소 연결됨" : "이 브라우저에서는 localStorage 를 쓸 수 없습니다." };
  }

  getStatus() {
    const connected = Boolean(this.storage);
    return {
      id: this.id,
      label: this.label,
      kind: this.kind,
      connected,
      mode: connected ? "local-only" : "no-storage",
      message: connected
        ? "이 기기의 브라우저 저장소에 자동 저장합니다 — 다른 기기·다른 사람과는 변경분(Patch)을 내보내/가져와 맞춥니다."
        : "로컬 저장소를 쓸 수 없습니다 — JSON/Patch 내보내기로만 보존할 수 있습니다.",
      capabilities: { remote: false, realtime: false, revisions: true, auth: false },
    };
  }

  async load() {
    if (!this._loadImpl) return { status: "no-storage", ok: false, message: "로컬 저장소가 없습니다." };
    if (!this.storage) return { status: "no-storage", ok: false, message: "로컬 저장소가 없습니다." };
    try {
      return this._loadImpl(this.storage);
    } catch (err) {
      return { status: "error", ok: false, message: String(err && err.message ? err.message : err) };
    }
  }

  async save(scene) {
    if (!this._saveImpl) return { ok: false, reason: "no-impl" };
    if (!this.storage) return { ok: false, reason: "no-storage", message: "로컬 저장소가 없습니다." };
    try {
      return this._saveImpl(this.storage, scene);
    } catch (err) {
      return { ok: false, reason: "error", message: String(err && err.message ? err.message : err) };
    }
  }

  describe() {
    return {
      ...this.getStatus(),
      contractVersion: SYNC_CONTRACT_VERSION,
      interface: [...ADAPTER_INTERFACE],
    };
  }
}

/**
 * 원격 동기화 어댑터 계약 구현 — 서버는 아직 없다.
 * endpoint 를 주지 않으면 load/save 는 항상 { ok:false, status:"not_connected" } 를 돌려준다(가짜 성공 금지).
 * endpoint 를 주면 실제 fetch 를 시도하고, 네트워크 오류·비 2xx 는 그대로 실패로 보고한다.
 */
export class RemoteSceneAdapter {
  constructor({ endpoint = null, token = null, fetchImpl = null, projectId = null } = {}) {
    this.id = "remote";
    this.label = "원격 동기화 서버 (계약 · 미연동)";
    this.kind = "remote";
    this.endpoint = typeof endpoint === "string" && endpoint.trim() ? endpoint.trim().replace(/\/+$/, "") : null;
    this.token = token || null;
    this.fetchImpl = fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    this.projectId = projectId;
    this._connected = false;
  }

  async connect() {
    if (!this.endpoint) {
      return { ok: false, connected: false, code: "not_connected", message: "원격 동기화 서버가 아직 연동되지 않았습니다 — 어댑터 계약만 준비되어 있고, 기본은 로컬 저장소로 동작합니다." };
    }
    if (!this.fetchImpl) return { ok: false, connected: false, code: "no_fetch", message: "이 환경에서는 네트워크 요청(fetch)을 쓸 수 없습니다." };
    try {
      const res = await this.fetchImpl(`${this.endpoint}/health`, { headers: this._headers() });
      this._connected = Boolean(res && res.ok);
      return { ok: this._connected, connected: this._connected, code: this._connected ? "ok" : "http_error", message: this._connected ? "원격 서버에 연결됨" : `원격 서버 응답 ${res ? res.status : "없음"}` };
    } catch (err) {
      this._connected = false;
      return { ok: false, connected: false, code: "network_error", message: `원격 서버에 연결하지 못했습니다 (${err && err.message ? err.message : "네트워크 오류"}).` };
    }
  }

  _headers() {
    const headers = { "Content-Type": "application/json" };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    return headers;
  }

  getStatus() {
    return {
      id: this.id,
      label: this.label,
      kind: this.kind,
      connected: this._connected,
      mode: this.endpoint ? "remote-configured" : "not_connected",
      message: this.endpoint
        ? "원격 엔드포인트가 설정되어 있습니다 — 연결(connect)과 인증·권한은 서버 계약을 따릅니다."
        : "원격 동기화 서버 미연동 — 어댑터 계약만 준비됨. 로컬 저장소 + 변경분(Patch) 교환으로 동작합니다.",
      capabilities: { remote: true, realtime: false, revisions: true, auth: "bearer" },
    };
  }

  async load(projectId = null) {
    const pid = projectId || this.projectId;
    if (!this.endpoint) return { status: "not_connected", ok: false, message: "원격 동기화 서버가 아직 연동되지 않았습니다." };
    if (!this.fetchImpl) return { status: "no_fetch", ok: false, message: "네트워크 요청을 쓸 수 없습니다." };
    if (!pid) return { status: "invalid", ok: false, message: "불러올 projectId 가 없습니다." };
    try {
      const res = await this.fetchImpl(`${this.endpoint}/scenes/${encodeURIComponent(pid)}`, { headers: this._headers() });
      if (res.status === 404) return { status: "not_found", ok: false, message: "원격에 저장된 장면이 없습니다." };
      if (!res.ok) return { status: "http_error", ok: false, message: `원격 서버 응답 ${res.status}` };
      const data = await res.json();
      return { status: "loaded", ok: true, scene: data && data.scene ? data.scene : data };
    } catch (err) {
      return { status: "network_error", ok: false, message: `원격 서버에 연결하지 못했습니다 (${err && err.message ? err.message : "네트워크 오류"}).` };
    }
  }

  async save(scene) {
    if (!this.endpoint) return { ok: false, reason: "not_connected", message: "원격 동기화 서버가 아직 연동되지 않았습니다." };
    if (!this.fetchImpl) return { ok: false, reason: "no_fetch", message: "네트워크 요청을 쓸 수 없습니다." };
    const pid = (scene && scene.projectId) || this.projectId;
    if (!pid) return { ok: false, reason: "invalid", message: "저장할 projectId 가 없습니다." };
    try {
      const res = await this.fetchImpl(`${this.endpoint}/scenes/${encodeURIComponent(pid)}`, {
        method: "PUT",
        headers: { ...this._headers(), ...(scene && scene.revision ? { "If-Match": String(scene.revision) } : {}) },
        body: JSON.stringify({ scene }),
      });
      if (res.status === 409) {
        const data = await res.json().catch(() => ({}));
        return { ok: false, reason: "conflict", message: "원격 리비전이 더 최신입니다 — 변경분(Patch)으로 병합하세요.", remote: data };
      }
      if (!res.ok) return { ok: false, reason: "http_error", message: `원격 서버 응답 ${res.status}` };
      const data = await res.json().catch(() => ({}));
      return { ok: true, revision: data && data.revision ? data.revision : (scene && scene.revision) || null };
    } catch (err) {
      return { ok: false, reason: "network_error", message: `원격 서버에 연결하지 못했습니다 (${err && err.message ? err.message : "네트워크 오류"}).` };
    }
  }

  describe() {
    return {
      ...this.getStatus(),
      contractVersion: SYNC_CONTRACT_VERSION,
      interface: [...ADAPTER_INTERFACE],
    };
  }
}

export function listSyncAdapters() {
  return [new LocalSceneAdapter(null).getStatus(), new RemoteSceneAdapter({}).getStatus()].map((item) => ({
    ...item,
    available: item.id === "local",
  }));
}
