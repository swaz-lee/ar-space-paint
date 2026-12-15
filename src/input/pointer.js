// [MODULE] src/input/pointer.js — dom-overlay/캔버스 포인터 이벤트를 정규화된 화면 좌표와 드래그 상태로 변환

export class PointerInputManager {
  constructor({ overlayTarget, canvasTarget, onDrawStart, onDrawMove, onDrawEnd }) {
    this.overlayTarget = overlayTarget;
    this.canvasTarget = canvasTarget;
    this.onDrawStart = onDrawStart || (() => {});
    this.onDrawMove = onDrawMove || (() => {});
    this.onDrawEnd = onDrawEnd || (() => {});

    this.activePointerId = null;
    this.state = {
      active: false,
      phase: "idle", // 'idle' | 'start' | 'move'
      ndcX: 0,
      ndcY: 0,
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
    this.state.active = false;
    this.state.phase = "idle";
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
    if (this.activePointerId !== null) return;

    this.activePointerId = event.pointerId;
    this._updateNDC(event.clientX, event.clientY);
    this.state.active = true;
    this.state.phase = "start";
    this.state.strength =
      typeof event.pressure === "number" && event.pressure > 0 ? event.pressure : 1.0;

    this.onDrawStart({ ...this.state });
  }

  _onPointerMove(event) {
    if (this.activePointerId !== event.pointerId || !this.state.active) return;
    if (event.cancelable) {
      event.preventDefault();
    }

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