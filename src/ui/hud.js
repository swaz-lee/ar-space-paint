// [MODULE] src/ui/hud.js — 편집 탭(그리기/구역/개체) 전환, 그리기 모드·거리 칩, 구역·개체·이동 규칙 버튼, 세션 버튼 및 상태 표시 제어

import { APP_VERSION, SCHEMA_VERSION, DRAW_MODES, DRAW_CONFIG, EDIT_MODES, MOTION_CONFIG } from "../config.js";

const NOOP = () => {};

export class HudController {
  constructor({
    onStartAR,
    onStartPreview,
    onSelectDrawMode,
    onSelectAirDistance,
    onClear,
    onStop,
    onSelectEditMode,
    onAddZone,
    onResizeZone,
    onDeleteZone,
    onClearZones,
    onPlaceEntity,
    onDeleteEntity,
    onScaleEntity,
    onStartMotion,
    onToggleMotion,
  } = {}) {
    this.versionEl = document.getElementById("version-label");
    this.modeEl = document.getElementById("mode-label");
    this.statusEl = document.getElementById("status-message");

    this.btnModePhoneBrush = document.getElementById("btn-mode-phone-brush");
    this.btnModeSurface = document.getElementById("btn-mode-surface");
    this.btnModeAir = document.getElementById("btn-mode-air");
    this.airDistanceGroup = document.getElementById("air-distance-group");
    this.distButtons =
      typeof document.querySelectorAll === "function"
        ? Array.from(document.querySelectorAll("[data-air-dist]"))
        : [];

    this.btnStartAr = document.getElementById("btn-start-ar");
    this.btnPreview = document.getElementById("btn-preview");
    this.btnClear = document.getElementById("btn-clear");
    this.btnStop = document.getElementById("btn-stop");

    this.tabPaint = document.getElementById("btn-edit-paint");
    this.tabZone = document.getElementById("btn-edit-zone");
    this.tabEntity = document.getElementById("btn-edit-entity");
    this.groupPaint = document.getElementById("group-paint");
    this.groupZone = document.getElementById("group-zone");
    this.groupEntity = document.getElementById("group-entity");

    this.btnZoneAdd = document.getElementById("btn-zone-add");
    this.btnZoneWider = document.getElementById("btn-zone-wider");
    this.btnZoneNarrower = document.getElementById("btn-zone-narrower");
    this.btnZoneTaller = document.getElementById("btn-zone-taller");
    this.btnZoneLower = document.getElementById("btn-zone-lower");
    this.btnZoneDelete = document.getElementById("btn-zone-delete");
    this.btnZoneClear = document.getElementById("btn-zone-clear");

    this.btnEntityCube = document.getElementById("btn-entity-cube");
    this.btnEntitySphere = document.getElementById("btn-entity-sphere");
    this.btnEntityPillar = document.getElementById("btn-entity-pillar");
    this.btnEntityPanel = document.getElementById("btn-entity-panel");
    this.btnEntityBigger = document.getElementById("btn-entity-bigger");
    this.btnEntitySmaller = document.getElementById("btn-entity-smaller");
    this.btnEntityDelete = document.getElementById("btn-entity-delete");
    this.btnMotionP2P = document.getElementById("btn-motion-p2p");
    this.btnMotionWall = document.getElementById("btn-motion-wall");
    this.btnMotionSpiral = document.getElementById("btn-motion-spiral");
    this.btnMotionToggle = document.getElementById("btn-motion-toggle");

    this._lastMessage = "";
    this._lastMode = "";

    if (this.versionEl) {
      this.versionEl.textContent = `v${APP_VERSION} · schema ${SCHEMA_VERSION}`;
    }

    this._bind(this.btnModePhoneBrush, () => onSelectDrawMode && onSelectDrawMode(DRAW_MODES.PHONE_BRUSH));
    this._bind(this.btnModeSurface, () => onSelectDrawMode && onSelectDrawMode(DRAW_MODES.SURFACE));
    this._bind(this.btnModeAir, () => onSelectDrawMode && onSelectDrawMode(DRAW_MODES.AIR));

    for (const btn of this.distButtons) {
      this._bind(btn, () => {
        const meters = Number(btn.dataset.airDist);
        if (onSelectAirDistance) onSelectAirDistance(meters);
      });
    }

    this._bind(this.btnStartAr, () => onStartAR && onStartAR());
    this._bind(this.btnPreview, () => onStartPreview && onStartPreview());
    this._bind(this.btnClear, () => onClear && onClear());
    this._bind(this.btnStop, () => onStop && onStop());

    this._bind(this.tabPaint, () => onSelectEditMode && onSelectEditMode(EDIT_MODES.PAINT));
    this._bind(this.tabZone, () => onSelectEditMode && onSelectEditMode(EDIT_MODES.ZONE));
    this._bind(this.tabEntity, () => onSelectEditMode && onSelectEditMode(EDIT_MODES.ENTITY));

    this._bind(this.btnZoneAdd, () => onAddZone && onAddZone());
    this._bind(this.btnZoneWider, () => onResizeZone && onResizeZone("width", 1));
    this._bind(this.btnZoneNarrower, () => onResizeZone && onResizeZone("width", -1));
    this._bind(this.btnZoneTaller, () => onResizeZone && onResizeZone("height", 1));
    this._bind(this.btnZoneLower, () => onResizeZone && onResizeZone("height", -1));
    this._bind(this.btnZoneDelete, () => onDeleteZone && onDeleteZone());
    this._bind(this.btnZoneClear, () => onClearZones && onClearZones());

    this._bind(this.btnEntityCube, () => onPlaceEntity && onPlaceEntity("cube"));
    this._bind(this.btnEntitySphere, () => onPlaceEntity && onPlaceEntity("sphere"));
    this._bind(this.btnEntityPillar, () => onPlaceEntity && onPlaceEntity("pillar"));
    this._bind(this.btnEntityPanel, () => onPlaceEntity && onPlaceEntity("panel"));
    this._bind(this.btnEntityBigger, () => onScaleEntity && onScaleEntity(1.25));
    this._bind(this.btnEntitySmaller, () => onScaleEntity && onScaleEntity(0.8));
    this._bind(this.btnEntityDelete, () => onDeleteEntity && onDeleteEntity());
    this._bind(this.btnMotionP2P, () => onStartMotion && onStartMotion(MOTION_CONFIG.TYPES.POINT_TO_POINT));
    this._bind(this.btnMotionWall, () => onStartMotion && onStartMotion(MOTION_CONFIG.TYPES.WALL_FOLLOW));
    this._bind(this.btnMotionSpiral, () => onStartMotion && onStartMotion(MOTION_CONFIG.TYPES.SPIRAL));
    this._bind(this.btnMotionToggle, () => onToggleMotion && onToggleMotion());
  }

  _bind(element, handler) {
    if (!element || typeof element.addEventListener !== "function") return;
    element.addEventListener("click", handler);
  }

  _setDisabled(element, disabled) {
    if (!element) return;
    element.disabled = Boolean(disabled);
  }

  _setActive(element, active) {
    if (!element || !element.classList) return;
    element.classList.toggle("active", Boolean(active));
  }

  _setHidden(element, hidden) {
    if (!element) return;
    element.hidden = Boolean(hidden);
    if (element.classList) {
      element.classList.toggle("is-hidden", Boolean(hidden));
    }
  }

  setStatus(message, modeText) {
    if (message && message !== this._lastMessage && this.statusEl) {
      this.statusEl.textContent = message;
      this._lastMessage = message;
    }
    if (modeText && modeText !== this._lastMode && this.modeEl) {
      this.modeEl.textContent = modeText;
      this._lastMode = modeText;
    }
  }

  setEditMode(editMode) {
    const isPaint = editMode === EDIT_MODES.PAINT;
    const isZone = editMode === EDIT_MODES.ZONE;
    const isEntity = editMode === EDIT_MODES.ENTITY;

    this._setActive(this.tabPaint, isPaint);
    this._setActive(this.tabZone, isZone);
    this._setActive(this.tabEntity, isEntity);

    this._setHidden(this.groupPaint, !isPaint);
    this._setHidden(this.groupZone, !isZone);
    this._setHidden(this.groupEntity, !isEntity);
  }

  setSessionState({
    running = false,
    strokeCount = 0,
    drawMode = DRAW_MODES.PHONE_BRUSH,
    airDistanceMeters = DRAW_CONFIG.defaultAirDistanceMeters,
    editMode = EDIT_MODES.PAINT,
    zoneCount = 0,
    entityCount = 0,
    selectedZoneId = null,
    selectedEntityId = null,
    selectedEntityHasMotion = false,
    motionPlaying = false,
    pendingPick = null,
  } = {}) {
    this._setDisabled(this.btnStartAr, running);
    this._setDisabled(this.btnPreview, running);
    this._setDisabled(this.btnStop, !running);
    this._setDisabled(this.btnClear, strokeCount === 0);

    const isPhoneBrush = drawMode === DRAW_MODES.PHONE_BRUSH;
    const isSurface = drawMode === DRAW_MODES.SURFACE;
    const isAir = drawMode === DRAW_MODES.AIR;

    this._setActive(this.btnModePhoneBrush, isPhoneBrush);
    this._setActive(this.btnModeSurface, isSurface);
    this._setActive(this.btnModeAir, isAir);

    for (const btn of this.distButtons) {
      const btnDist = Number(btn.dataset.airDist);
      const isSelected = Math.abs(btnDist - Number(airDistanceMeters)) < 0.001;
      this._setActive(btn, isSelected);
      this._setDisabled(btn, !isAir);
    }

    this.setEditMode(editMode);

    const hasZoneSelection = Boolean(selectedZoneId);
    const hasEntitySelection = Boolean(selectedEntityId);

    this._setDisabled(this.btnZoneAdd, !running);
    this._setDisabled(this.btnZoneWider, !running || !hasZoneSelection);
    this._setDisabled(this.btnZoneNarrower, !running || !hasZoneSelection);
    this._setDisabled(this.btnZoneTaller, !running || !hasZoneSelection);
    this._setDisabled(this.btnZoneLower, !running || !hasZoneSelection);
    this._setDisabled(this.btnZoneDelete, !running || !hasZoneSelection);
    this._setDisabled(this.btnZoneClear, !running || (zoneCount === 0 && entityCount === 0));

    this._setDisabled(this.btnEntityCube, !running);
    this._setDisabled(this.btnEntitySphere, !running);
    this._setDisabled(this.btnEntityPillar, !running);
    this._setDisabled(this.btnEntityPanel, !running);
    this._setDisabled(this.btnEntityBigger, !running || !hasEntitySelection);
    this._setDisabled(this.btnEntitySmaller, !running || !hasEntitySelection);
    this._setDisabled(this.btnEntityDelete, !running || !hasEntitySelection);
    this._setDisabled(this.btnMotionP2P, !running || !hasEntitySelection);
    this._setDisabled(this.btnMotionWall, !running || !hasEntitySelection);
    this._setDisabled(this.btnMotionSpiral, !running || !hasEntitySelection);
    this._setDisabled(this.btnMotionToggle, !running || !hasEntitySelection || !selectedEntityHasMotion);

    this._setActive(this.btnMotionP2P, pendingPick === "motionA" || pendingPick === "motionB");
    this._setActive(this.btnMotionWall, pendingPick === "wall");
    this._setActive(this.btnMotionSpiral, pendingPick === "spiral");

    if (this.btnMotionToggle) {
      const label = selectedEntityHasMotion && motionPlaying ? "일시정지" : "재생";
      this.btnMotionToggle.textContent = label;
      this._setActive(this.btnMotionToggle, Boolean(selectedEntityHasMotion && motionPlaying));
    }
  }
}
