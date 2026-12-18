// [MODULE] src/core/long-press.js — 꾹 누르기(길게 누르기) 판정 상태기계 (DOM 비의존 순수 모듈)
//  0.23.0 — 화면을 450ms 누르고 있으면 '객체 인식'을 시작한다. 손가락이 조금이라도 움직이면 취소한다.
//  시각(now)을 인자로 받아 테스트에서 시간을 마음대로 흘릴 수 있다.

import { LONG_PRESS_CONFIG } from "../config.js";

export const LONG_PRESS_PHASE = {
  IDLE: "idle",
  PENDING: "pending",
  FIRED: "fired",
  CANCELLED: "cancelled",
};

export class LongPressTracker {
  constructor({ holdMs = LONG_PRESS_CONFIG.holdMs, moveToleranceNdc = LONG_PRESS_CONFIG.moveToleranceNdc } = {}) {
    this.holdMs = Math.max(80, Number(holdMs) || LONG_PRESS_CONFIG.holdMs);
    this.moveToleranceNdc = Math.max(0.001, Number(moveToleranceNdc) || LONG_PRESS_CONFIG.moveToleranceNdc);
    this.phase = LONG_PRESS_PHASE.IDLE;
    this.startedAt = 0;
    this.origin = null;
    this.last = null;
    this._firedHandled = false;
  }

  /** 누르기 시작 — origin 은 { ndcX, ndcY } */
  start(now, origin = null) {
    this.phase = LONG_PRESS_PHASE.PENDING;
    this.startedAt = Number(now) || 0;
    this.origin = origin ? { ndcX: Number(origin.ndcX) || 0, ndcY: Number(origin.ndcY) || 0 } : { ndcX: 0, ndcY: 0 };
    this.last = { ...this.origin };
    this._firedHandled = false;
    return this;
  }

  /** 이동 — 허용치를 넘으면 취소. 반환: 현재 phase */
  move(ndc = null) {
    if (this.phase !== LONG_PRESS_PHASE.PENDING) return this.phase;
    if (!ndc) return this.phase;
    this.last = { ndcX: Number(ndc.ndcX) || 0, ndcY: Number(ndc.ndcY) || 0 };
    const moved = Math.hypot(this.last.ndcX - this.origin.ndcX, this.last.ndcY - this.origin.ndcY);
    if (moved > this.moveToleranceNdc) this.phase = LONG_PRESS_PHASE.CANCELLED;
    return this.phase;
  }

  /** 시간 경과 확인 — 다 차면 'fired' 로 한 번만 바뀐다 */
  tick(now) {
    if (this.phase !== LONG_PRESS_PHASE.PENDING) return this.phase;
    const elapsed = (Number(now) || 0) - this.startedAt;
    if (elapsed >= this.holdMs) {
      this.phase = LONG_PRESS_PHASE.FIRED;
      return this.phase;
    }
    return this.phase;
  }

  /** 진행률 0~1 (링 표시용) */
  progress(now) {
    if (this.phase === LONG_PRESS_PHASE.FIRED) return 1;
    if (this.phase !== LONG_PRESS_PHASE.PENDING) return 0;
    const elapsed = (Number(now) || 0) - this.startedAt;
    return Math.max(0, Math.min(1, elapsed / this.holdMs));
  }

  /** 손을 뗐다 — 반환: 방금 인식이 완료되었는지 */
  end() {
    const fired = this.phase === LONG_PRESS_PHASE.FIRED && !this._firedHandled;
    if (fired) this._firedHandled = true;
    const wasPending = this.phase === LONG_PRESS_PHASE.PENDING;
    this.phase = LONG_PRESS_PHASE.IDLE;
    return { fired, wasPending };
  }

  /** 인식 완료를 한 번만 돌려주는 소비 함수 — 프레임 틱과 포인터 이벤트가 겹쳐도 두 번 열리지 않는다 */
  consumeFired() {
    if (this.phase !== LONG_PRESS_PHASE.FIRED || this._firedHandled) return false;
    this._firedHandled = true;
    return true;
  }

  cancel() {
    if (this.phase === LONG_PRESS_PHASE.PENDING) this.phase = LONG_PRESS_PHASE.CANCELLED;
    return this.phase;
  }

  reset() {
    this.phase = LONG_PRESS_PHASE.IDLE;
    this.startedAt = 0;
    this.origin = null;
    this.last = null;
    this._firedHandled = false;
    return this;
  }

  get isPending() {
    return this.phase === LONG_PRESS_PHASE.PENDING;
  }

  get isFired() {
    return this.phase === LONG_PRESS_PHASE.FIRED;
  }
}
