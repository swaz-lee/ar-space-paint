// [MODULE] src/ui/hud.js — 상·하단 HUD 버튼 상태, 버전 배지 및 상태 안내 메시지 제어

import { APP_VERSION, SCHEMA_VERSION } from "../config.js";

export class HudController {
  constructor({ onStartAR, onStartPreview, onClear, onStop }) {
    this.versionEl = document.getElementById("version-label");
    this.modeEl = document.getElementById("mode-label");
    this.statusEl = document.getElementById("status-message");

    this.btnStartAr = document.getElementById("btn-start-ar");
    this.btnPreview = document.getElementById("btn-preview");
    this.btnClear = document.getElementById("btn-clear");
    this.btnStop = document.getElementById("btn-stop");

    this._lastMessage = "";
    this._lastMode = "";

    this.versionEl.textContent = `v${APP_VERSION} · schema ${SCHEMA_VERSION}`;

    this.btnStartAr.addEventListener("click", () => {
      if (onStartAR) onStartAR();
    });

    this.btnPreview.addEventListener("click", () => {
      if (onStartPreview) onStartPreview();
    });

    this.btnClear.addEventListener("click", () => {
      if (onClear) onClear();
    });

    this.btnStop.addEventListener("click", () => {
      if (onStop) onStop();
    });
  }

  setStatus(message, modeText) {
    if (message && message !== this._lastMessage) {
      this.statusEl.textContent = message;
      this._lastMessage = message;
    }
    if (modeText && modeText !== this._lastMode) {
      this.modeEl.textContent = modeText;
      this._lastMode = modeText;
    }
  }

  setSessionState({ running, strokeCount = 0 }) {
    this.btnStartAr.disabled = running;
    this.btnPreview.disabled = running;
    this.btnStop.disabled = !running;
    this.btnClear.disabled = strokeCount === 0;
  }
}