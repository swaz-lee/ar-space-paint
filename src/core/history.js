// [MODULE] src/core/history.js — 되돌리기/다시 실행용 데이터 이력(0.36.0: 전체 스냅샷 복원 → 개별 항목 델타 패치) — three 비의존
//
//  바뀐 이유: 예전에는 동작마다 장면 전체 스냅샷을 뜨고 되돌릴 때 장면을 통째로 갈아 끼웠다.
//  그래서 다른 개체(특히 스스로 움직이는 개체)의 현재 위치·모션 시간까지 예전 값으로 되감기고,
//  회전·배율 같은 무관한 값도 다시 만들어졌다.
//  이제 이력에는 "이 동작이 바꾼 항목과 필드"만 델타로 남고, 되돌리기/다시 실행은 그 항목·필드만 되돌린다.

import { HISTORY_CONFIG } from "../config.js";

function cloneJson(value) {
  if (value === null || value === undefined) return value;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (_) {
    return null;
  }
}

/** 재생 중인 개체에서 매 프레임 엔진이 바꾸는 필드 — 사용자가 건드리지 않은 값이므로 비교/복원에서 뺀다 */
export const ENTITY_RUNTIME_FIELDS = ["center", "motionTime", "rotationX", "rotationY", "rotationZ", "scaleMul", "billboard"];

/** 항목 비교에서 제외하는 메타 필드 */
const ITEM_META_KEYS = new Set(["id", "runtime", "motionPlaying"]);

function stable(value) {
  if (value === undefined) return "undefined";
  try {
    return JSON.stringify(value);
  } catch (_) {
    return String(value);
  }
}

/**
 * 항목 목록(구역·개체 등)의 델타.
 *  - added:   이번 동작으로 새로 생긴 항목 [{ index, item }]
 *  - removed: 이번 동작으로 사라진 항목 [{ index, item }]
 *  - updated: 같은 id 로 남아 있지만 필드가 바뀐 항목 [{ id, before:{...}, after:{...}, beforeRuntime, afterRuntime }]
 * runtimeFields 는 '그 쪽 스냅샷이 마지막으로 기록될 때 살아 움직이던(runtime) 항목'에서만 비교를 건너뛴다.
 *  - 양쪽 모두 runtime 이면 그 필드는 엔진 소유 → 변화 없음으로 본다(움직이는 개체의 현재 위치가 델타에 끼지 않는다).
 *  - 한쪽만 runtime 이면 살아 있는 쪽 값은 보관하지 않는다(정지 쪽 값만 복원 대상).
 */
export function diffItemList(beforeList = [], afterList = [], { runtimeFields = null } = {}) {
  const before = Array.isArray(beforeList) ? beforeList : [];
  const after = Array.isArray(afterList) ? afterList : [];
  const beforeMap = new Map();
  const afterMap = new Map();
  before.forEach((item, index) => {
    if (item && item.id !== undefined) beforeMap.set(item.id, { item, index });
  });
  after.forEach((item, index) => {
    if (item && item.id !== undefined) afterMap.set(item.id, { item, index });
  });

  const added = [];
  const removed = [];
  const updated = [];

  after.forEach((item, index) => {
    if (item && item.id !== undefined && !beforeMap.has(item.id)) added.push({ index, item });
  });
  before.forEach((item, index) => {
    if (item && item.id !== undefined && !afterMap.has(item.id)) removed.push({ index, item });
  });

  for (const [id, entry] of beforeMap) {
    const next = afterMap.get(id);
    if (!next) continue;
    const beforeRec = entry.item || {};
    const afterRec = next.item || {};
    const beforeRuntime = Boolean(beforeRec.runtime);
    const afterRuntime = Boolean(afterRec.runtime);
    const keys = new Set([...Object.keys(beforeRec), ...Object.keys(afterRec)]);
    const beforeDiff = {};
    const afterDiff = {};
    let changed = false;

    for (const key of keys) {
      if (ITEM_META_KEYS.has(key)) continue;
      const isRuntimeField = Array.isArray(runtimeFields) && runtimeFields.includes(key);
      const bDyn = beforeRuntime && isRuntimeField;
      const aDyn = afterRuntime && isRuntimeField;

      if (key === "motion") {
        // motion 자체는 항상 비교한다 — 재생/정지 여부는 motion 이 바뀔 때만 함께 되돌린다(runtime 플래그 사용)
        if (stable(beforeRec.motion) !== stable(afterRec.motion)) {
          beforeDiff.motion = beforeRec.motion ?? null;
          afterDiff.motion = afterRec.motion ?? null;
          changed = true;
        }
        continue;
      }

      if (bDyn && aDyn) continue; // 둘 다 움직이는 중 → 엔진 소유 값, 비교하지 않음
      if (bDyn && !aDyn) {
        // 되돌리면 움직이는 상태로 돌아가므로 before 값은 남기지 않고, 정지 상태인 after 값만 다시 실행용으로 보관
        if (afterRec[key] !== undefined) {
          afterDiff[key] = afterRec[key];
          changed = true;
        }
        continue;
      }
      if (!bDyn && aDyn) {
        // 다시 실행하면 움직이는 상태가 되므로 before(정지 상태) 값만 되돌리기용으로 보관
        if (beforeRec[key] !== undefined) {
          beforeDiff[key] = beforeRec[key];
          changed = true;
        }
        continue;
      }
      if (stable(beforeRec[key]) !== stable(afterRec[key])) {
        beforeDiff[key] = beforeRec[key] === undefined ? null : beforeRec[key];
        afterDiff[key] = afterRec[key] === undefined ? null : afterRec[key];
        changed = true;
      }
    }

    if (changed) updated.push({ id, before: beforeDiff, after: afterDiff, beforeRuntime, afterRuntime });
  }

  return { added, removed, updated };
}

/** 획 목록 델타 — 획 레코드는 불변이라 추가/삭제(id)만 본다 */
export function diffStrokeList(beforeList = [], afterList = []) {
  const before = Array.isArray(beforeList) ? beforeList : [];
  const after = Array.isArray(afterList) ? afterList : [];
  const beforeIds = new Set(before.map((s) => s && s.id));
  const afterIds = new Set(after.map((s) => s && s.id));
  const added = [];
  const removed = [];
  after.forEach((item, index) => {
    if (item && !beforeIds.has(item.id)) added.push({ index, item });
  });
  before.forEach((item, index) => {
    if (item && !afterIds.has(item.id)) removed.push({ index, item });
  });
  return { added, removed };
}

/** 판(스케치판) 델타 — 통째로 비교해 다를 때만 before/after 를 둔다 */
export function diffSlate(before, after) {
  if (stable(before) === stable(after)) return null;
  return { before: before || null, after: after || null };
}

/** 두 장면 스냅샷의 델타(되돌리기/다시 실행이 실제로 건드릴 항목만) */
export function diffSceneSnapshots(before, after) {
  const b = before || { strokes: [], zones: [], entities: [], chains: [], markers: [], slate: null };
  const a = after || { strokes: [], zones: [], entities: [], chains: [], markers: [], slate: null };
  return {
    strokes: diffStrokeList(b.strokes || [], a.strokes || []),
    zones: diffItemList(b.zones || [], a.zones || []),
    entities: diffItemList(b.entities || [], a.entities || [], { runtimeFields: ENTITY_RUNTIME_FIELDS }),
    // 0.39.0 — 연쇄 규칙도 델타에 포함한다(추가·삭제·토글/수정). 규칙은 평범한 데이터라 런타임 필드가 없다
    chains: diffItemList(b.chains || [], a.chains || []),
    // 0.44.0 — QR·마커 현장 고정 앵커도 델타에 포함한다(등록·수정·삭제 되돌리기)
    markers: diffItemList(b.markers || [], a.markers || []),
    slate: diffSlate(b.slate ?? null, a.slate ?? null),
  };
}

/** 델타에 실제 변경이 있는지 */
export function patchHasChanges(patch) {
  if (!patch) return false;
  const s = patch.strokes || {};
  const z = patch.zones || {};
  const e = patch.entities || {};
  const c = patch.chains || {};
  const m = patch.markers || {};
  return Boolean(
    (s.added && s.added.length) ||
      (s.removed && s.removed.length) ||
      (z.added && z.added.length) ||
      (z.removed && z.removed.length) ||
      (z.updated && z.updated.length) ||
      (e.added && e.added.length) ||
      (e.removed && e.removed.length) ||
      (e.updated && e.updated.length) ||
      (c.added && c.added.length) ||
      (c.removed && c.removed.length) ||
      (c.updated && c.updated.length) ||
      (m.added && m.added.length) ||
      (m.removed && m.removed.length) ||
      (m.updated && m.updated.length) ||
      patch.slate
  );
}

function countStrokePoints(entry) {
  const item = entry && entry.item ? entry.item : entry;
  return item && Array.isArray(item.points) ? item.points.length : 0;
}

/** 그 단계가 보관하는 획 점 수(메모리 상한용) */
function countPatchPoints(patch) {
  if (!patch || !patch.strokes) return 0;
  let total = 0;
  for (const entry of patch.strokes.added || []) total += countStrokePoints(entry);
  for (const entry of patch.strokes.removed || []) total += countStrokePoints(entry);
  return total;
}

/**
 * 장면 이력.
 * 각 단계는 { label, patch, state } — patch 는 직전 단계에서 이 단계로 가는 델타,
 * state 는 다음 델타를 계산하기 위한 기준 스냅샷(획은 구조 공유)이다.
 * 되돌리기/다시 실행은 patch 만 돌려주고, 실제 반영은 컨트롤러가 "그 항목에만" 한다.
 */
export class HistoryManager {
  constructor({ limit = HISTORY_CONFIG.maxSteps, maxPoints = HISTORY_CONFIG.maxTotalPoints } = {}) {
    this.limit = Math.max(1, Math.floor(limit));
    this.maxPoints = Math.max(10, Math.floor(maxPoints));
    this.entries = [{ label: HISTORY_CONFIG.initialLabel, patch: null, state: null, points: 0 }];
    this.index = 0;
  }

  get canUndo() {
    return this.index > 0;
  }

  get canRedo() {
    return this.index < this.entries.length - 1;
  }

  get undoLabel() {
    return this.canUndo ? this.entries[this.index].label : "";
  }

  get redoLabel() {
    return this.canRedo ? this.entries[this.index + 1].label : "";
  }

  get depth() {
    return this.entries.length - 1;
  }

  /** 초기 상태(세션 시작·장면 불러오기 직후)로 되돌린다 */
  reset(state = null, label = HISTORY_CONFIG.initialLabel) {
    this.entries = [{ label, patch: null, state, points: 0 }];
    this.index = 0;
  }

  /**
   * 바뀐 뒤의 상태를 이력에 쌓는다.
   * 직전 기준 스냅샷과 비교해 바뀐 항목·필드만 델타로 남긴다.
   */
  push(state, label = "변경") {
    if (!state) return false;
    const prevEntry = this.entries[this.index];
    const patch = diffSceneSnapshots(prevEntry ? prevEntry.state : null, state);
    if (this.index < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.index + 1);
    }
    this.entries.push({ label, patch, state, points: countPatchPoints(patch) });
    this.index = this.entries.length - 1;

    // 단계 상한
    while (this.entries.length - 1 > this.limit && this.entries.length > 2) {
      this.entries.splice(1, 1);
      this.index = Math.max(1, this.index - 1);
    }
    // 점 수 상한 — 기준 단계(0번)는 지우지 않는다. 델타는 서로 독립이라 오래된 단계를 잘라도 복원에 문제없다.
    let total = 0;
    for (let i = 1; i < this.entries.length; i += 1) total += this.entries[i].points || 0;
    while (total > this.maxPoints && this.entries.length > 2) {
      total -= this.entries[1].points || 0;
      this.entries.splice(1, 1);
      this.index = Math.max(1, this.index - 1);
    }
    return true;
  }

  /** 되돌리기 — 방금 단계의 델타(역방향 적용용)를 돌려준다 */
  undo() {
    if (!this.canUndo) return null;
    const entry = this.entries[this.index];
    this.index -= 1;
    return {
      state: this.entries[this.index].state,
      patch: entry.patch,
      label: entry.label,
      direction: "undo",
    };
  }

  /** 다시 실행 — 다음 단계의 델타(정방향 적용용)를 돌려준다 */
  redo() {
    if (!this.canRedo) return null;
    this.index += 1;
    const entry = this.entries[this.index];
    return {
      state: entry.state,
      patch: entry.patch,
      label: entry.label,
      direction: "redo",
    };
  }

  /** 현재 상태(가장 최근에 쌓인 것) */
  current() {
    return this.entries[this.index] ? this.entries[this.index].state : null;
  }

  /** 현재 단계의 델타 */
  currentPatch() {
    return this.entries[this.index] ? this.entries[this.index].patch : null;
  }

  summary() {
    return {
      canUndo: this.canUndo,
      canRedo: this.canRedo,
      undoLabel: this.undoLabel,
      redoLabel: this.redoLabel,
      depth: this.depth,
      index: this.index,
    };
  }
}

/**
 * 스냅샷을 만드는 도우미 — 획 레코드는 캐시(객체 동일성)로 재사용하고 구역·개체는 복제한다.
 * captureStrokes 는 StrokeManager.exportStrokesCached 를 그대로 넘기면 된다.
 */
export function createSceneSnapshot({ strokes = [], zones = [], entities = [], chains = [], markers = [], slate = null } = {}) {
  return {
    strokes,
    zones: cloneJson(zones) || [],
    entities: cloneJson(entities) || [],
    chains: cloneJson(chains) || [],
    markers: cloneJson(markers) || [],
    slate,
  };
}

/** 두 스냅샷이 같은 내용인지(불필요한 이력 단계 방지) */
export function snapshotsEqual(a, b) {
  if (!a || !b) return false;
  if ((a.strokes || []).length !== (b.strokes || []).length) return false;
  for (let i = 0; i < a.strokes.length; i += 1) {
    if (a.strokes[i] !== b.strokes[i] && a.strokes[i].id !== b.strokes[i].id) return false;
  }
  const zonesA = JSON.stringify(a.zones || []);
  const zonesB = JSON.stringify(b.zones || []);
  if (zonesA !== zonesB) return false;
  if (JSON.stringify(a.markers || []) !== JSON.stringify(b.markers || [])) return false;
  return JSON.stringify(a.entities || []) === JSON.stringify(b.entities || []);
}
