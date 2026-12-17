// [MODULE] src/core/history.js — 되돌리기/다시 실행용 데이터 이력(스냅샷 + 구조 공유, 단계·점 수 상한) — three 비의존

import { HISTORY_CONFIG } from "../config.js";

function cloneJson(value) {
  if (value === null || value === undefined) return value;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (_) {
    return null;
  }
}

function countPoints(entry) {
  let total = 0;
  for (const stroke of entry.strokes || []) {
    total += Array.isArray(stroke.points) ? stroke.points.length : 0;
  }
  return total;
}

/**
 * 장면 '데이터'만 담는 이력.
 * - 획 레코드는 StrokeManager 가 객체 동일성으로 재사용해 주므로(구조 공유) 단계를 쌓아도 점 배열이 복제되지 않는다.
 * - 구역·개체는 작아서 매 단계 복제한다(되돌릴 때 그대로 되살리기 위해).
 * - 각 항목은 "그 상태로 만든 동작 이름"을 함께 가져 상태줄에 보여 줄 수 있다.
 */
export class HistoryManager {
  constructor({ limit = HISTORY_CONFIG.maxSteps, maxPoints = HISTORY_CONFIG.maxTotalPoints } = {}) {
    this.limit = Math.max(1, Math.floor(limit));
    this.maxPoints = Math.max(10, Math.floor(maxPoints));
    this.entries = [{ label: HISTORY_CONFIG.initialLabel, state: null }];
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
    this.entries = [{ label, state }];
    this.index = 0;
  }

  /**
   * 바뀐 뒤의 상태를 이력에 쌓는다.
   * label 은 "획 추가", "구역 삭제"처럼 사용자가 읽을 동작 이름.
   * 되돌린 뒤 새 동작을 하면 다시 실행 가지는 버린다(일반적인 편집기 동작).
   */
  push(state, label = "변경") {
    if (!state) return false;
    if (this.index < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.index + 1);
    }
    this.entries.push({ label, state });
    this.index = this.entries.length - 1;

    // 단계 상한
    while (this.entries.length - 1 > this.limit && this.entries.length > 2) {
      this.entries.splice(1, 1);
      this.index = Math.max(1, this.index - 1);
    }
    // 점 수 상한 — 초기 상태(0번)는 지우지 않는다
    let total = 0;
    for (const entry of this.entries) total += countPoints(entry.state || {});
    while (total > this.maxPoints && this.entries.length > 2) {
      total -= countPoints(this.entries[1].state || {});
      this.entries.splice(1, 1);
      this.index = Math.max(1, this.index - 1);
    }
    return true;
  }

  /** 되돌리기 — 되돌릴 상태를 돌려준다(없으면 null) */
  undo() {
    if (!this.canUndo) return null;
    this.index -= 1;
    return { state: this.entries[this.index].state, label: this.entries[this.index + 1].label };
  }

  /** 다시 실행 */
  redo() {
    if (!this.canRedo) return null;
    this.index += 1;
    return { state: this.entries[this.index].state, label: this.entries[this.index].label };
  }

  /** 현재 상태(가장 최근에 쌓인 것) */
  current() {
    return this.entries[this.index] ? this.entries[this.index].state : null;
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
export function createSceneSnapshot({ strokes = [], zones = [], entities = [], slate = null } = {}) {
  return {
    strokes,
    zones: cloneJson(zones) || [],
    entities: cloneJson(entities) || [],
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
  return JSON.stringify(a.entities || []) === JSON.stringify(b.entities || []);
}
