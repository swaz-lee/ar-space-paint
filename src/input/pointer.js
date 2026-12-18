// [MODULE] src/input/pointer.js — dom-overlay/캔버스 포인터 이벤트를 정규화된 화면 좌표와 이동 델타로 변환
//  0.25.0 — S펜/스타일러스(pointerType "pen") 인식: 필압·기울기·호버(미접촉 이동)·사이드 버튼·팜 리젝션·테스트 시뮬레이션.

import { readPenSample, tiltPointingOffset } from "../core/pen.js";

export class PointerInputManager {
  constructor({
    overlayTarget,
    canvasTarget,
    onDrawStart,
    onDrawMove,
    onDrawEnd,
    onPenSample,
    onPenHover,
    onPenHoverEnd,
    onPenBarrel,
    shouldIgnorePointer,
  }) {
    this.overlayTarget = overlayTarget;
    this.canvasTarget = canvasTarget;
    this.onDrawStart = onDrawStart || (() => {});
    this.onDrawMove = onDrawMove || (() => {});
    this.onDrawEnd = onDrawEnd || (() => {});
    this.onPenSample = onPenSample || (() => {});
    this.onPenHover = onPenHover || (() => {});
    this.onPenHoverEnd = onPenHoverEnd || (() => {});
    this.onPenBarrel = onPenBarrel || (() => false);
    this.shouldIgnorePointer = shouldIgnorePointer || (() => false);

    this.activePointerId = null;
    this._lastClientX = 0;
    this._lastClientY = 0;
    this._barrelHandled = false;

    // 0.25.0 — 데스크톱·헤드리스 테스트용 펜 시뮬레이션(마우스·터치를 S펜처럼)
    this.simulatePen = false;
    this._simPhase = 0;

    // 펜 호버(접촉 없는 pointermove) 상태 — 그리기 상태(active)와 분리한다
    this.hover = { active: false, ndcX: 0, ndcY: 0 };

    this.state = {
      active: false,
      phase: "idle", // 'idle' | 'start' | 'move'
      ndcX: 0,
      ndcY: 0,
      deltaX: 0,
      deltaY: 0,
      strength: 0,
      pointerType: "mouse",
      penLike: false,
      pressure: 1,
      tiltX: 0,
      tiltY: 0,
      barrel: false,
      simulated: false,
    };

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
  }

  attach() {
    if (this.overlayTarget) {
      this.overlayTarget.addEventListener("pointerdown", this._onPointerDown);
    }
    if (this.canvasTarget) {
      this.canvasTarget.addEventListener("pointerdown", this._onPointerDown);
    }
    window.addEventListener("pointermove", this._onPointerMove, { passive: false });
    window.addEventListener("pointerup", this._onPointerUp);
    window.addEventListener("pointercancel", this._onPointerUp);
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("pointerleave", () => {
        if (this.hover.active) {
          this.hover.active = false;
          this.onPenHoverEnd();
        }
      });
    }
  }

  detach() {
    if (this.overlayTarget) {
      this.overlayTarget.removeEventListener("pointerdown", this._onPointerDown);
    }
    if (this.canvasTarget) {
      this.canvasTarget.removeEventListener("pointerdown", this._onPointerDown);
    }
    window.removeEventListener("pointermove", this._onPointerMove);
    window.removeEventListener("pointerup", this._onPointerUp);
    window.removeEventListener("pointercancel", this._onPointerUp);
    this.reset();
  }

  /** 펜 테스트 시뮬레이션 켜기/끄기 — 마우스·터치 이벤트를 S펜처럼 필압·기울기와 함께 보낸다 */
  setSimulatePen(on) {
    this.simulatePen = Boolean(on);
    if (!this.simulatePen && this.hover.active) {
      this.hover.active = false;
      this.onPenHoverEnd();
    }
    return this.simulatePen;
  }

  reset() {
    this.activePointerId = null;
    this._lastClientX = 0;
    this._lastClientY = 0;
    this._barrelHandled = false;
    this.state.active = false;
    this.state.phase = "idle";
    this.state.deltaX = 0;
    this.state.deltaY = 0;
    this.state.strength = 0;
    this.state.penLike = false;
    this.state.barrel = false;
  }

  getLatestPointer() {
    return this.state.active ? { ...this.state } : null;
  }

  _isInteractiveUI(target) {
    if (!target || typeof target.closest !== "function") return false;
    return Boolean(target.closest("button, input, select, textarea, a, [data-ui-control='true']"));
  }

  /** 0.25.0 — 시뮬레이션 중이면 마우스·터치 이벤트를 합성 S펜 샘플로 바꾼다 */
  _sampleFromEvent(event) {
    const base = readPenSample(event);
    const wantsSim = this.simulatePen && !base.isPen;
    if (!wantsSim) return { ...base, simulated: false };
    const now = typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
    this._simPhase = now;
    // 누르고 있는 시간에 따라 필압이 완만하게 오가는 합성 값 — 굵기 변화가 눈에 보인다
    const pressure = Math.max(0.15, Math.min(1, 0.72 + 0.22 * Math.sin(now / 380)));
    return {
      ...base,
      pointerType: "pen",
      isPen: false,
      simulated: true,
      pressure,
      tiltX: 14,
      tiltY: -10,
      isBarrel: false,
    };
  }

  _updateNDC(clientX, clientY, sample = null) {
    const width = Math.max(window.innerWidth, 1);
    const height = Math.max(window.innerHeight, 1);
    let ndcX = (clientX / width) * 2 - 1;
    let ndcY = -(clientY / height) * 2 + 1;
    // 기울기 반영(정교한 포인팅) — 펜을 기울인 방향으로 붓끝 목표를 살짝 옮긴다
    if (sample && (sample.isPen || sample.simulated)) {
      const [dx, dy] = tiltPointingOffset(sample);
      ndcX = Math.max(-1, Math.min(1, ndcX + dx));
      ndcY = Math.max(-1, Math.min(1, ndcY + dy));
    }
    this.state.ndcX = ndcX;
    this.state.ndcY = ndcY;
  }

  _applySampleToState(sample) {
    const penLike = Boolean(sample && (sample.isPen || sample.simulated));
    this.state.pointerType = (sample && sample.pointerType) || "mouse";
    this.state.penLike = penLike;
    this.state.pressure = sample ? sample.pressure : 1;
    this.state.tiltX = sample ? sample.tiltX : 0;
    this.state.tiltY = sample ? sample.tiltY : 0;
    this.state.barrel = Boolean(sample && sample.isBarrel);
    this.state.simulated = Boolean(sample && sample.simulated);
    this.state.strength = penLike ? sample.pressure : sample && sample.pressure > 0 ? sample.pressure : 1.0;
  }

  _onPointerDown(event) {
    if (this._isInteractiveUI(event.target)) return;
    // 팜 리젝션 — 펜이 활동 중이면 손바닥 터치를 무시한다
    if (this.shouldIgnorePointer(event)) return;

    const sample = this._sampleFromEvent(event);
    const penLike = sample.isPen || sample.simulated;
    if (sample.isPen || sample.simulated) this.onPenSample(sample, event);

    // S펜 사이드 버튼(배럴): buttons & 32 또는 button === 5 — 그리지 않고 지정 동작을 실행한다
    if (penLike && sample.isBarrel) {
      this._updateNDC(event.clientX, event.clientY, sample);
      const handled = this.onPenBarrel({
        ...this.state,
        ...sample,
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
      });
      if (handled) {
        this._barrelHandled = true;
        if (event.cancelable && typeof event.preventDefault === "function") event.preventDefault();
        return;
      }
    }

    // 마우스 오른쪽/가운데 버튼과 보조 손가락(멀티터치 두 번째 손가락)은 무시 — 첫 손가락만 추적한다
    if (typeof event.button === "number" && event.button > 0) return;
    if (event.isPrimary === false) return;
    if (this.activePointerId !== null) return;

    this.activePointerId = event.pointerId;
    this._lastClientX = event.clientX;
    this._lastClientY = event.clientY;
    this._updateNDC(event.clientX, event.clientY, sample);

    this.state.active = true;
    this.state.phase = "start";
    this.state.deltaX = 0;
    this.state.deltaY = 0;
    this._applySampleToState(sample);

    this.onDrawStart({ ...this.state });
  }

  _onPointerMove(event) {
    if (this.activePointerId === event.pointerId && this.state.active) {
      if (event.cancelable) {
        event.preventDefault();
      }
      const sample = this._sampleFromEvent(event);
      const penLike = sample.isPen || sample.simulated;
      if (sample.isPen || sample.simulated) this.onPenSample(sample, event);

      // 접촉 중 사이드 버튼을 처음 누르는 경우에도 한 번만 동작
      if (penLike && sample.isBarrel && !this._barrelHandled) {
        this._updateNDC(event.clientX, event.clientY, sample);
        const handled = this.onPenBarrel({
          ...this.state,
          ...sample,
          pointerId: event.pointerId,
          clientX: event.clientX,
          clientY: event.clientY,
        });
        if (handled) this._barrelHandled = true;
      }

      const width = Math.max(window.innerWidth, 1);
      const height = Math.max(window.innerHeight, 1);
      this.state.deltaX = (event.clientX - this._lastClientX) / width;
      this.state.deltaY = (event.clientY - this._lastClientY) / height;
      this._lastClientX = event.clientX;
      this._lastClientY = event.clientY;

      this._updateNDC(event.clientX, event.clientY, sample);
      this.state.phase = "move";
      this._applySampleToState(sample);

      this.onDrawMove({ ...this.state });
      return;
    }

    // 접촉 없이 움직이는 펜 = 호버. 붓끝·표면 타겟 미리보기 링을 띄운다
    const hoverSample = this._sampleFromEvent(event);
    if (hoverSample.isPen || hoverSample.simulated) {
      if (hoverSample.isPen || hoverSample.simulated) this.onPenSample(hoverSample, event);
      const width = Math.max(window.innerWidth, 1);
      const height = Math.max(window.innerHeight, 1);
      let ndcX = (event.clientX / width) * 2 - 1;
      let ndcY = -(event.clientY / height) * 2 + 1;
      const [dx, dy] = tiltPointingOffset(hoverSample);
      ndcX = Math.max(-1, Math.min(1, ndcX + dx));
      ndcY = Math.max(-1, Math.min(1, ndcY + dy));
      this.hover.active = true;
      this.hover.ndcX = ndcX;
      this.hover.ndcY = ndcY;
      this.onPenHover({
        ndcX,
        ndcY,
        pointerType: hoverSample.pointerType,
        pressure: hoverSample.pressure,
        tiltX: hoverSample.tiltX,
        tiltY: hoverSample.tiltY,
        barrel: Boolean(hoverSample.isBarrel),
        simulated: Boolean(hoverSample.simulated),
      });
      return;
    }

    // 펜이 아닌 입력이 움직이면 호버 표시를 내린다(시뮬레이션이 꺼진 경우)
    if (!this.simulatePen && this.hover.active) {
      this.hover.active = false;
      this.onPenHoverEnd();
    }
  }

  _onPointerUp(event) {
    if (this._barrelHandled && (!this.activePointerId || this.activePointerId === event.pointerId)) {
      this._barrelHandled = false;
    }
    if (this.activePointerId !== event.pointerId) return;

    const ended = this.state.active;
    this.reset();
    if (ended) {
      this.onDrawEnd();
    }
  }
}
