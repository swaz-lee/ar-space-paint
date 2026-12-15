// [MODULE] src/ui/hud.js — 모드 토글([폰 붓]/[표면]/[공중]), 공중 거리([1.0m][1.5m][2.0m]), 액션 버튼 및 상태 표시 제어

import { APP_VERSION, SCHEMA_VERSION, DRAW_MODES, DRAW_CONFIG } from "../config.js";

export class HudController {
  constructor({
    onStartAR,
    onStartPreview,
    onSelectDrawMode,
    onSelectAirDistance,
    onClear,
    onStop,
  }) {
    this.versionEl = document.getElementById("version-label");
    this.modeEl = document.getElementById("mode-label");
    this.statusEl = document.getElementById("status-message");

    this.btnModePhoneBrush = document.getElementById("btn-mode-phone-brush");
    this.btnModeSurface = document.getElementById("btn-mode-surface");
    this.btnModeAir = document.getElementById("btn-mode-air");
    this.airDistanceGroup = document.getElementById("air-distance-group");
    this.distButtons = Array.from(document.querySelectorAll("[data-air-dist]"));

    this.btnStartAr = document.getElementById("btn-start-ar");
    this.btnPreview = document.getElementById("btn-preview");
    this.btnClear = document.getElementById("btn-clear");
    this.btnStop = document.getElementById("btn-stop");

    this._lastMessage = "";
    this._lastMode = "";

    this.versionEl.textContent = `v${APP_VERSION} · schema ${SCHEMA_VERSION}`;

    this.btnModePhoneBrush.addEventListener("click", () => {
      if (onSelectDrawMode) onSelectDrawMode(DRAW_MODES.PHONE_BRUSH);
    });

    this.btnModeSurface.addEventListener("click", () => {
      if (onSelectDrawMode) onSelectDrawMode(DRAW_MODES.SURFACE);
    });

    this.btnModeAir.addEventListener("click", () => {
      if (onSelectDrawMode) onSelectDrawMode(DRAW_MODES.AIR);
    });

    for (const btn of this.distButtons) {
      btn.addEventListener("click", () => {
        const meters = Number(btn.dataset.airDist);
        if (onSelectAirDistance) onSelectAirDistance(meters);
      });
    }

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

  setSessionState({
    running = false,
    strokeCount = 0,
    drawMode = DRAW_MODES.PHONE_BRUSH,
    airDistanceMeters = DRAW_CONFIG.defaultAirDistanceMeters,
  }) {
    this.btnStartAr.disabled = running;
    this.btnPreview.disabled = running;
    this.btnStop.disabled = !running;
    this.btnClear.disabled = strokeCount === 0;

    const isPhoneBrush = drawMode === DRAW_MODES.PHONE_BRUSH;
    const isSurface = drawMode === DRAW_MODES.SURFACE;
    const isAir = drawMode === DRAW_MODES.AIR;

    this.btnModePhoneBrush.classList.toggle("active", isPhoneBrush);
    this.btnModeSurface.classList.toggle("active", isSurface);
    this.btnModeAir.classList.toggle("active", isAir);

    for (const btn of this.distButtons) {
      const btnDist = Number(btn.dataset.airDist);
      const isSelected = Math.abs(btnDist - Number(airDistanceMeters)) < 0.001;
      btn.classList.toggle("active", isSelected);
      btn.disabled = !isAir;
    }
  }
}