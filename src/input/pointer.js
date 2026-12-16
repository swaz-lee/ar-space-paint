// [MODULE] src/input/pointer.js — dom-overlay/캔버스 포인터 이벤트를 정규화된 화면 좌표와 이동 델타로 변환

export class PointerInputManager {
  constructor({ overlayTarget, canvasTarget, onDrawStart, onDrawMove, onDrawEnd }) {
    this.overlayTarget = overlayTarget;
    this.canvasTarget = canvasTarget;
    this.onDrawStart = onDrawStart || (() => {});
    this.onDrawMove = onDrawMove || (() => {});
    this.onDrawEnd = onDrawEnd || (() => {});

    this.activePointerId = null;
    this._lastClientX = 0;
    this._lastClientY = 0;

    this.state = {
      active: false,
      phase: "idle", // 'idle' | 'start' | 'move'
      ndcX: 0,
      ndcY: 0,
      deltaX: 0,
      deltaY: 0,
      strength: 0,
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

  reset() {
    this.activePointerId = null;
    this._lastClientX = 0;
    this._lastClientY = 0;
    this.state.active = false;
    this.state.phase = "idle";
    this.state.deltaX = 0;
    this.state.deltaY = 0;
    this.state.strength = 0;
  }

  getLatestPointer() {
    return this.state.active ? { ...this.state } : null;
  }

  _isInteractiveUI(target) {
    if (!target || typeof target.closest !== "function") return false;
    return Boolean(target.closest("button, input, select, textarea, a, [data-ui-control='true']"));
  }

  _updateNDC(clientX, clientY) {
    const width = Math.max(window.innerWidth, 1);
    const height = Math.max(window.innerHeight, 1);
    this.state.ndcX = (clientX / width) * 2 - 1;
    this.state.ndcY = -(clientY / height) * 2 + 1;
  }

  _onPointerDown(event) {
    if (this._isInteractiveUI(event.target)) return;
    // 마우스 오른쪽/가운데 버튼과 보조 손가락(멀티터치 두 번째 손가락)은 무시 — 첫 손가락만 추적한다
    if (typeof event.button === "number" && event.button > 0) return;
    if (event.isPrimary === false) return;
    if (this.activePointerId !== null) return;

    this.activePointerId = event.pointerId;
    this._lastClientX = event.clientX;
    this._lastClientY = event.clientY;
    this._updateNDC(event.clientX, event.clientY);

    this.state.active = true;
    this.state.phase = "start";
    this.state.deltaX = 0;
    this.state.deltaY = 0;
    this.state.strength =
      typeof event.pressure === "number" && event.pressure > 0 ? event.pressure : 1.0;

    this.onDrawStart({ ...this.state });
  }

  _onPointerMove(event) {
    if (this.activePointerId !== event.pointerId || !this.state.active) return;
    if (event.cancelable) {
      event.preventDefault();
    }

    const width = Math.max(window.innerWidth, 1);
    const height = Math.max(window.innerHeight, 1);
    this.state.deltaX = (event.clientX - this._lastClientX) / width;
    this.state.deltaY = (event.clientY - this._lastClientY) / height;
    this._lastClientX = event.clientX;
    this._lastClientY = event.clientY;

    this._updateNDC(event.clientX, event.clientY);
    this.state.phase = "move";
    this.state.strength =
      typeof event.pressure === "number" && event.pressure > 0 ? event.pressure : 1.0;

    this.onDrawMove({ ...this.state });
  }

  _onPointerUp(event) {
    if (this.activePointerId !== event.pointerId) return;

    const ended = this.state.active;
    this.reset();
    if (ended) {
      this.onDrawEnd();
    }
  }
}