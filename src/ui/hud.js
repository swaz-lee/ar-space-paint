// [MODULE] src/ui/hud.js — 편집 탭(그리기/구역/개체/기준점/장면), 그리기 모드·거리 칩, 구역·개체·모션 조합·기준점·장면 저장 버튼, 상태 표시 제어

import { APP_VERSION, SCHEMA_VERSION, DRAW_MODES, DRAW_CONFIG, EDIT_MODES, MOTION_CONFIG, UX_CONFIG } from "../config.js";

const LAYER_ORDER = [
  MOTION_CONFIG.LAYERS.SPIN,
  MOTION_CONFIG.LAYERS.ORBIT,
  MOTION_CONFIG.LAYERS.BOB,
  MOTION_CONFIG.LAYERS.PULSE,
  MOTION_CONFIG.LAYERS.BILLBOARD,
];

export class HudController {
  constructor({
    onStartAR,
    onStartPreview,
    onSelectDrawMode,
    onSelectAirDistance,
    onToggleZoneSnap,
    onSlatePlace,
    onSlateToggleLock,
    onSlateToggleVisible,
    onSlateDistance,
    onUndoStroke,
    onRedoStroke,
    onToggleEraser,
    onSelectBrushColor,
    onSelectBrushWidth,
    onSelectBrushStyle,
    onAssetPreset,
    onImageFile,
    onClaimZone,
    onRenameCreator,
    onPlaceRegister,
    onPlaceDemo,
    onPlaceWalk,
    onCycleTheme,
    onSetEntityTrigger,
    onClearEntityTrigger,
    onSceneShare,
    onSceneOpenShare,
    onClear,
    onStop,
    onSelectEditMode,
    onAddZone,
    onResizeZone,
    onDeleteZone,
    onClearZones,
    onRotateZone,
    onCycleZoneColor,
    onCycleZoneOpacity,
    onToggleZoneLock,
    onRenameZone,
    onPlaceEntity,
    onPlaceSticker,
    onSetEntityText,
    onCycleTextColor,
    onToggleEntityHidden,
    onChainAdd,
    onChainClear,
    onTemplate,
    onGridSnap,
    onDuplicateEntity,
    onAlignEntity,
    onOutlinerSelect,
    onSceneQr,
    onToggleCollab,
    onToggleWalkthrough,
    onWalkInput,
    onHubTemplate,
    onHubPreview,
    onHubClose,
    onDeleteEntity,
    onScaleEntity,
    onStartMotion,
    onStartRoute,
    onFinishRoute,
    onToggleLoopMode,
    onToggleCurveMode,
    onChangeMotionSpeed,
    onClearMotion,
    onToggleMotionLayer,
    onToggleMotion,
    onGeoStart,
    onGeoStop,
    onGeoLock,
    onGeoRecalibrate,
    onGeoToggleSimulation,
    onGeoNudge,
    onGeoResetManual,
    onSceneSave,
    onSceneExport,
    onSceneImportFile,
    onScenePlace,
  } = {}) {
    this.versionEl = document.getElementById("version-label");
    this.modeEl = document.getElementById("mode-label");
    this.statusEl = document.getElementById("status-message");
    this.anchorEl = document.getElementById("anchor-status");
    this.motionEl = document.getElementById("motion-summary");

    this.btnModePhoneBrush = document.getElementById("btn-mode-phone-brush");
    this.btnModeSurface = document.getElementById("btn-mode-surface");
    this.btnModeAir = document.getElementById("btn-mode-air");
    this.btnModeSlate = document.getElementById("btn-mode-slate");
    this.btnModeZoneSnap = document.getElementById("btn-mode-zone-snap");
    this.slateControls = document.getElementById("slate-controls");
    this.btnSlatePlace = document.getElementById("btn-slate-place");
    this.btnSlateLock = document.getElementById("btn-slate-lock");
    this.btnSlateHide = document.getElementById("btn-slate-hide");
    this.btnUndoStroke = document.getElementById("btn-undo-stroke");
    this.btnRedoStroke = document.getElementById("btn-redo-stroke");
    this.btnSlateNear = document.getElementById("btn-slate-near");
    this.btnSlateFar = document.getElementById("btn-slate-far");
    this.btnEraser = document.getElementById("btn-eraser");
    this.btnBrushNeon = document.getElementById("btn-brush-neon");
    this.btnTriggerNear = document.getElementById("btn-trigger-near");
    this.btnTriggerTap = document.getElementById("btn-trigger-tap");
    this.btnTriggerGaze = document.getElementById("btn-trigger-gaze");
    this.btnTriggerClear = document.getElementById("btn-trigger-clear");
    this.triggerSummaryEl = document.getElementById("trigger-summary");
    this.btnUiCollapse = document.getElementById("btn-ui-collapse");
    this.colorButtons =
      typeof document.querySelectorAll === "function"
        ? Array.from(document.querySelectorAll("[data-brush-color]"))
        : [];
    this.widthButtons =
      typeof document.querySelectorAll === "function"
        ? Array.from(document.querySelectorAll("[data-brush-width]"))
        : [];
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
    this.tabAnchor = document.getElementById("btn-edit-anchor");
    this.groupPaint = document.getElementById("group-paint");
    this.groupZone = document.getElementById("group-zone");
    this.groupEntity = document.getElementById("group-entity");
    this.groupAnchor = document.getElementById("group-anchor");
    this.tabScene = document.getElementById("btn-edit-scene");
    this.groupScene = document.getElementById("group-scene");
    this.btnSceneSave = document.getElementById("btn-scene-save");
    this.btnSceneExport = document.getElementById("btn-scene-export");
    this.btnSceneImport = document.getElementById("btn-scene-import");
    this.btnScenePlace = document.getElementById("btn-scene-place");
    this.btnSceneShare = document.getElementById("btn-scene-share");
    this.btnSceneOpenShare = document.getElementById("btn-scene-open-share");
    this.shareStatusEl = document.getElementById("share-status");
    this.sceneImportFile = document.getElementById("scene-import-file");
    this.sceneStatusEl = document.getElementById("scene-status");

    this.btnZoneAdd = document.getElementById("btn-zone-add");
    this.btnZoneWider = document.getElementById("btn-zone-wider");
    this.btnZoneNarrower = document.getElementById("btn-zone-narrower");
    this.btnZoneTaller = document.getElementById("btn-zone-taller");
    this.btnZoneLower = document.getElementById("btn-zone-lower");
    this.btnZoneDelete = document.getElementById("btn-zone-delete");
    this.btnZoneClear = document.getElementById("btn-zone-clear");
    this.btnZoneRotateLeft = document.getElementById("btn-zone-rotate-left");
    this.btnZoneRotateRight = document.getElementById("btn-zone-rotate-right");
    this.btnZoneRotateFine = document.getElementById("btn-zone-rotate-fine");
    this.btnZoneColor = document.getElementById("btn-zone-color");
    this.btnZoneOpacity = document.getElementById("btn-zone-opacity");
    this.btnZoneLock = document.getElementById("btn-zone-lock");
    this.btnZoneSnap = document.getElementById("btn-zone-snap");
    this.btnZoneOwner = document.getElementById("btn-zone-owner");
    this.zoneNameInput = document.getElementById("zone-name-input");
    this.zoneSummaryEl = document.getElementById("zone-summary");
    this._lastZoneText = "";

    this.btnEntityCube = document.getElementById("btn-entity-cube");
    this.btnEntitySphere = document.getElementById("btn-entity-sphere");
    this.btnEntityPillar = document.getElementById("btn-entity-pillar");
    this.btnEntityPanel = document.getElementById("btn-entity-panel");
    this.btnEntityBanner = document.getElementById("btn-entity-banner");
    this.btnEntitySticker = document.getElementById("btn-entity-sticker");
    this.btnEntityImage = document.getElementById("btn-entity-image");
    this.btnImageUpload = document.getElementById("btn-image-upload");
    this.entityImageFile = document.getElementById("entity-image-file");
    this.assetSummaryEl = document.getElementById("asset-summary");
    this.assetPresetButtons =
      typeof document.querySelectorAll === "function"
        ? Array.from(document.querySelectorAll("[data-asset-preset]"))
        : [];
    this._lastAssetSummary = "";
    this._brushStyle = "solid";
    this.creatorNameInput = document.getElementById("creator-name-input");
    this.creatorSummaryEl = document.getElementById("creator-summary");
    this.btnPlaceRegister = document.getElementById("btn-place-register");
    this.btnPlaceDemo = document.getElementById("btn-place-demo");
    this.btnPlaceWalk = document.getElementById("btn-place-walk");
    this.placeSummaryEl = document.getElementById("place-summary");
    this.btnStageTheme = document.getElementById("btn-stage-theme");
    this._lastCreatorText = "";
    this._lastPlaceText = "";
    this.entityTextInput = document.getElementById("entity-text-input");
    this.btnTextColor = document.getElementById("btn-text-color");
    this.btnEntityHide = document.getElementById("btn-entity-hide");
    this.textSummaryEl = document.getElementById("text-summary");
    this.glyphButtons =
      typeof document.querySelectorAll === "function"
        ? Array.from(document.querySelectorAll("[data-glyph]"))
        : [];
    this._lastTextSummary = "";
    this.btnChainAdd = document.getElementById("btn-chain-add");
    this.btnChainAddEntity = document.getElementById("btn-chain-add-entity");
    this.btnChainClear = document.getElementById("btn-chain-clear");
    this.chainSummaryEl = document.getElementById("chain-summary");
    this.chainSummaryEntityEl = document.getElementById("chain-summary-entity");
    this._lastChainText = "";
    this.btnGridSnap = document.getElementById("btn-grid-snap");
    this.outlinerEl = document.getElementById("outliner");
    this.btnEntityDuplicate = document.getElementById("btn-entity-duplicate");
    this.btnAlignCenter = document.getElementById("btn-align-center");
    this.btnAlignX = document.getElementById("btn-align-x");
    this.btnAlignZ = document.getElementById("btn-align-z");
    this.templateButtons =
      typeof document.querySelectorAll === "function"
        ? Array.from(document.querySelectorAll("[data-template]"))
        : [];
    this._lastOutlinerSig = "";
    this.btnSceneQr = document.getElementById("btn-scene-qr");
    this.btnCollab = document.getElementById("btn-collab");
    this.collabStatusEl = document.getElementById("collab-status");
    this.btnWalkthrough = document.getElementById("btn-walkthrough");
    this.qrCaptionEl = document.getElementById("qr-caption");
    this.walkPad = document.getElementById("walk-pad");
    this.walkButtons = {
      "btn-walk-forward": "forward",
      "btn-walk-back": "back",
      "btn-walk-left": "left",
      "btn-walk-right": "right",
    };
    this._lastCollabText = "";
    this._lastQrSig = "";
    this.startHub = document.getElementById("start-hub");
    this.btnHubPreview = document.getElementById("btn-hub-preview");
    this.btnHubAr = document.getElementById("btn-hub-ar");
    this.btnHubClose = document.getElementById("btn-hub-close");
    this.hubTemplateButtons =
      typeof document.querySelectorAll === "function"
        ? Array.from(document.querySelectorAll("[data-hub-template]"))
        : [];
    this.btnEntityBigger = document.getElementById("btn-entity-bigger");
    this.btnEntitySmaller = document.getElementById("btn-entity-smaller");
    this.btnEntityDelete = document.getElementById("btn-entity-delete");
    this.btnMotionP2P = document.getElementById("btn-motion-p2p");
    this.btnMotionRoute = document.getElementById("btn-motion-route");
    this.btnMotionFinish = document.getElementById("btn-motion-finish");
    this.btnMotionWall = document.getElementById("btn-motion-wall");
    this.btnMotionSpiral = document.getElementById("btn-motion-spiral");
    this.btnMotionLoop = document.getElementById("btn-motion-loop");
    this.btnMotionCurve = document.getElementById("btn-motion-curve");
    this.btnMotionSpeedDown = document.getElementById("btn-motion-speed-down");
    this.btnMotionSpeedUp = document.getElementById("btn-motion-speed-up");
    this.btnMotionClear = document.getElementById("btn-motion-clear");
    this.btnMotionToggle = document.getElementById("btn-motion-toggle");
    this.layerButtons = {
      [MOTION_CONFIG.LAYERS.SPIN]: document.getElementById("btn-layer-spin"),
      [MOTION_CONFIG.LAYERS.ORBIT]: document.getElementById("btn-layer-orbit"),
      [MOTION_CONFIG.LAYERS.BOB]: document.getElementById("btn-layer-bob"),
      [MOTION_CONFIG.LAYERS.PULSE]: document.getElementById("btn-layer-pulse"),
      [MOTION_CONFIG.LAYERS.BILLBOARD]: document.getElementById("btn-layer-billboard"),
    };

    this.btnGeoStart = document.getElementById("btn-geo-start");
    this.btnGeoStop = document.getElementById("btn-geo-stop");
    this.btnGeoLock = document.getElementById("btn-geo-lock");
    this.btnGeoRecal = document.getElementById("btn-geo-recal");
    this.btnGeoSim = document.getElementById("btn-geo-sim");
    this.btnGeoReset = document.getElementById("btn-geo-reset");
    this.geoNudgeButtons = {
      "x-": document.getElementById("btn-geo-x-minus"),
      "x+": document.getElementById("btn-geo-x-plus"),
      "y-": document.getElementById("btn-geo-y-minus"),
      "y+": document.getElementById("btn-geo-y-plus"),
      "z-": document.getElementById("btn-geo-z-minus"),
      "z+": document.getElementById("btn-geo-z-plus"),
    };

    this._collapsed = false;
    this._editMode = EDIT_MODES.PAINT;
    this._lastMessage = "";
    this._lastMode = "";
    this._lastAnchorText = "";
    this._lastMotionText = "";
    this._lastSceneText = "";
    this._lastTriggerText = "";
    this._lastShareText = "";

    if (this.versionEl) {
      this.versionEl.textContent = `v${APP_VERSION} · schema ${SCHEMA_VERSION}`;
    }

    this._bind(this.btnModePhoneBrush, () => onSelectDrawMode && onSelectDrawMode(DRAW_MODES.PHONE_BRUSH));
    this._bind(this.btnModeSurface, () => onSelectDrawMode && onSelectDrawMode(DRAW_MODES.SURFACE));
    this._bind(this.btnModeAir, () => onSelectDrawMode && onSelectDrawMode(DRAW_MODES.AIR));
    this._bind(this.btnModeSlate, () => onSelectDrawMode && onSelectDrawMode(DRAW_MODES.SLATE));
    this._bind(this.btnModeZoneSnap, () => onSelectDrawMode && onSelectDrawMode(DRAW_MODES.ZONE_SNAP));
    this._bind(this.btnSlatePlace, () => onSlatePlace && onSlatePlace());
    this._bind(this.btnSlateLock, () => onSlateToggleLock && onSlateToggleLock());
    this._bind(this.btnSlateHide, () => onSlateToggleVisible && onSlateToggleVisible());
    this._bind(this.btnUndoStroke, () => onUndoStroke && onUndoStroke());
    this._bind(this.btnRedoStroke, () => onRedoStroke && onRedoStroke());
    this._bind(this.btnEraser, () => onToggleEraser && onToggleEraser());
    this._bind(this.btnBrushNeon, () => onSelectBrushStyle && onSelectBrushStyle(this._brushStyle === "neon" ? "solid" : "neon"));
    this._bind(this.btnEntityImage, () => onPlaceEntity && onPlaceEntity("image"));
    for (const btn of this.assetPresetButtons) {
      this._bind(btn, () => onAssetPreset && onAssetPreset(btn.dataset.assetPreset));
    }
    this._bind(this.btnImageUpload, () => {
      if (this.entityImageFile && typeof this.entityImageFile.click === "function") this.entityImageFile.click();
    });
    if (this.entityImageFile && typeof this.entityImageFile.addEventListener === "function") {
      this.entityImageFile.addEventListener("change", (event) => {
        const input = event && event.target ? event.target : this.entityImageFile;
        const file = input && input.files && input.files[0] ? input.files[0] : null;
        if (file && onImageFile) onImageFile(file);
        try {
          input.value = "";
        } catch (_) {}
      });
    }
    this._bind(this.btnTriggerNear, () => onSetEntityTrigger && onSetEntityTrigger("proximity"));
    this._bind(this.btnTriggerTap, () => onSetEntityTrigger && onSetEntityTrigger("tap"));
    this._bind(this.btnTriggerGaze, () => onSetEntityTrigger && onSetEntityTrigger("gaze"));
    this._bind(this.btnTriggerClear, () => onClearEntityTrigger && onClearEntityTrigger());
    for (const btn of this.colorButtons) {
      this._bind(btn, () => onSelectBrushColor && onSelectBrushColor(btn.dataset.brushColor));
    }
    for (const btn of this.widthButtons) {
      this._bind(btn, () => {
        const meters = Number(btn.dataset.brushWidth);
        if (onSelectBrushWidth) onSelectBrushWidth(meters);
      });
    }
    this._bind(this.btnUiCollapse, () => this.togglePanelCollapsed());
    this._bind(this.btnSlateNear, () => onSlateDistance && onSlateDistance(-1));
    this._bind(this.btnSlateFar, () => onSlateDistance && onSlateDistance(1));

    for (const btn of this.distButtons) {
      this._bind(btn, () => {
        const meters = Number(btn.dataset.airDist);
        if (onSelectAirDistance) onSelectAirDistance(meters);
      });
    }

    this._bind(this.btnStartAr, () => onStartAR && onStartAR());
    this._bind(this.btnPreview, () => onStartPreview && onStartPreview());
    this._onClear = () => onClear && onClear();
    this._onOutlinerSelect = onOutlinerSelect || null;
    this._clearArmedUntil = 0;
    this._clearTimer = null;
    this._bind(this.btnClear, () => this._handleClearClick());
    this._bind(this.btnStop, () => onStop && onStop());

    this._bind(this.tabPaint, () => onSelectEditMode && onSelectEditMode(EDIT_MODES.PAINT));
    this._bind(this.tabZone, () => onSelectEditMode && onSelectEditMode(EDIT_MODES.ZONE));
    this._bind(this.tabEntity, () => onSelectEditMode && onSelectEditMode(EDIT_MODES.ENTITY));
    this._bind(this.tabAnchor, () => onSelectEditMode && onSelectEditMode(EDIT_MODES.ANCHOR));
    this._bind(this.tabScene, () => onSelectEditMode && onSelectEditMode(EDIT_MODES.SCENE));

    this._bind(this.btnSceneSave, () => onSceneSave && onSceneSave());
    this._bind(this.btnSceneExport, () => onSceneExport && onSceneExport());
    this._bind(this.btnSceneImport, () => {
      if (this.sceneImportFile && typeof this.sceneImportFile.click === "function") {
        this.sceneImportFile.click();
      }
    });
    this._bind(this.btnScenePlace, () => onScenePlace && onScenePlace());
    this._bind(this.btnSceneShare, () => onSceneShare && onSceneShare());
    this._bind(this.btnSceneOpenShare, () => onSceneOpenShare && onSceneOpenShare());
    if (this.sceneImportFile && typeof this.sceneImportFile.addEventListener === "function") {
      this.sceneImportFile.addEventListener("change", (event) => {
        const input = event && event.target ? event.target : this.sceneImportFile;
        const file = input && input.files && input.files[0] ? input.files[0] : null;
        if (file && onSceneImportFile) onSceneImportFile(file);
        try {
          input.value = "";
        } catch (_) {}
      });
    }

    this._bind(this.btnZoneAdd, () => onAddZone && onAddZone());
    this._bind(this.btnZoneWider, () => onResizeZone && onResizeZone("width", 1));
    this._bind(this.btnZoneNarrower, () => onResizeZone && onResizeZone("width", -1));
    this._bind(this.btnZoneTaller, () => onResizeZone && onResizeZone("height", 1));
    this._bind(this.btnZoneLower, () => onResizeZone && onResizeZone("height", -1));
    this._bind(this.btnZoneDelete, () => onDeleteZone && onDeleteZone());
    this._bind(this.btnZoneClear, () => onClearZones && onClearZones());
    this._bind(this.btnZoneRotateLeft, () => onRotateZone && onRotateZone(-1));
    this._bind(this.btnZoneRotateRight, () => onRotateZone && onRotateZone(1));
    this._bind(this.btnZoneRotateFine, () => onRotateZone && onRotateZone(1, true));
    this._bind(this.btnZoneColor, () => onCycleZoneColor && onCycleZoneColor());
    this._bind(this.btnZoneOpacity, () => onCycleZoneOpacity && onCycleZoneOpacity());
    this._bind(this.btnZoneLock, () => onToggleZoneLock && onToggleZoneLock());
    this._bind(this.btnZoneSnap, () => onToggleZoneSnap && onToggleZoneSnap());
    this._bind(this.btnZoneOwner, () => onClaimZone && onClaimZone());
    if (this.creatorNameInput && typeof this.creatorNameInput.addEventListener === "function") {
      this.creatorNameInput.addEventListener("change", (event) => {
        const input = event && event.target ? event.target : this.creatorNameInput;
        if (onRenameCreator) onRenameCreator(input.value);
      });
    }
    this._bind(this.btnPlaceRegister, () => onPlaceRegister && onPlaceRegister());
    this._bind(this.btnPlaceDemo, () => onPlaceDemo && onPlaceDemo());
    this._bind(this.btnPlaceWalk, () => onPlaceWalk && onPlaceWalk());
    this._bind(this.btnStageTheme, () => onCycleTheme && onCycleTheme());
    if (this.zoneNameInput && typeof this.zoneNameInput.addEventListener === "function") {
      this.zoneNameInput.addEventListener("change", (event) => {
        const input = event && event.target ? event.target : this.zoneNameInput;
        if (onRenameZone) onRenameZone(input.value);
      });
    }

    this._bind(this.btnEntityCube, () => onPlaceEntity && onPlaceEntity("cube"));
    this._bind(this.btnEntitySphere, () => onPlaceEntity && onPlaceEntity("sphere"));
    this._bind(this.btnEntityPillar, () => onPlaceEntity && onPlaceEntity("pillar"));
    this._bind(this.btnEntityPanel, () => onPlaceEntity && onPlaceEntity("panel"));
    this._bind(this.btnEntityBanner, () => onPlaceEntity && onPlaceEntity("banner"));
    this._bind(this.btnEntitySticker, () => onPlaceEntity && onPlaceEntity("sticker"));
    this._bind(this.btnTextColor, () => onCycleTextColor && onCycleTextColor());
    this._bind(this.btnEntityHide, () => onToggleEntityHidden && onToggleEntityHidden());
    this._bind(this.btnChainAdd, () => onChainAdd && onChainAdd());
    this._bind(this.btnChainAddEntity, () => onChainAdd && onChainAdd());
    this._bind(this.btnChainClear, () => onChainClear && onChainClear());
    this._bind(this.btnGridSnap, () => onGridSnap && onGridSnap());
    this._bind(this.btnSceneQr, () => onSceneQr && onSceneQr());
    this._bind(this.btnHubPreview, () => {
      if (onHubPreview) onHubPreview();
      this.hideHub();
    });
    this._bind(this.btnHubAr, () => {
      if (onHubPreview) onHubPreview(true);
      this.hideHub();
    });
    this._bind(this.btnHubClose, () => this.hideHub());
    for (const btn of this.hubTemplateButtons) {
      this._bind(btn, () => {
        if (onHubTemplate) onHubTemplate(btn.dataset.hubTemplate);
        this.hideHub();
      });
    }
    this._bind(this.btnCollab, () => onToggleCollab && onToggleCollab());
    this._bind(this.btnWalkthrough, () => onToggleWalkthrough && onToggleWalkthrough());
    for (const [id, part] of Object.entries(this.walkButtons)) {
      const btn = document.getElementById(id);
      if (!btn || typeof btn.addEventListener !== "function") continue;
      const value = part === "back" || part === "left" ? -1 : 1;
      const key = part === "forward" || part === "back" ? "forward" : "strafe";
      const press = (event) => {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        if (onWalkInput) onWalkInput(key, value, true);
      };
      const release = () => {
        if (onWalkInput) onWalkInput(key, 0, false);
      };
      btn.addEventListener("pointerdown", press);
      btn.addEventListener("pointerup", release);
      btn.addEventListener("pointercancel", release);
      btn.addEventListener("pointerleave", release);
    }
    this._bind(this.btnEntityDuplicate, () => onDuplicateEntity && onDuplicateEntity());
    this._bind(this.btnAlignCenter, () => onAlignEntity && onAlignEntity("center"));
    this._bind(this.btnAlignX, () => onAlignEntity && onAlignEntity("x"));
    this._bind(this.btnAlignZ, () => onAlignEntity && onAlignEntity("z"));
    for (const btn of this.templateButtons) {
      this._bind(btn, () => onTemplate && onTemplate(btn.dataset.template));
    }
    for (const btn of this.glyphButtons) {
      this._bind(btn, () => onPlaceSticker && onPlaceSticker(btn.dataset.glyph));
    }
    if (this.entityTextInput && typeof this.entityTextInput.addEventListener === "function") {
      this.entityTextInput.addEventListener("change", (event) => {
        const input = event && event.target ? event.target : this.entityTextInput;
        if (onSetEntityText) onSetEntityText(input.value);
      });
    }
    this._bind(this.btnEntityBigger, () => onScaleEntity && onScaleEntity(1.25));
    this._bind(this.btnEntitySmaller, () => onScaleEntity && onScaleEntity(0.8));
    this._bind(this.btnEntityDelete, () => onDeleteEntity && onDeleteEntity());

    this._bind(this.btnMotionP2P, () => onStartMotion && onStartMotion(MOTION_CONFIG.PATHS.WAYPOINTS));
    this._bind(this.btnMotionRoute, () => onStartRoute && onStartRoute());
    this._bind(this.btnMotionFinish, () => onFinishRoute && onFinishRoute());
    this._bind(this.btnMotionWall, () => onStartMotion && onStartMotion(MOTION_CONFIG.PATHS.WALL_FOLLOW));
    this._bind(this.btnMotionSpiral, () => onStartMotion && onStartMotion(MOTION_CONFIG.PATHS.SPIRAL));
    this._bind(this.btnMotionLoop, () => onToggleLoopMode && onToggleLoopMode());
    this._bind(this.btnMotionCurve, () => onToggleCurveMode && onToggleCurveMode());
    this._bind(this.btnMotionSpeedDown, () => onChangeMotionSpeed && onChangeMotionSpeed(-1));
    this._bind(this.btnMotionSpeedUp, () => onChangeMotionSpeed && onChangeMotionSpeed(1));
    this._bind(this.btnMotionClear, () => onClearMotion && onClearMotion());
    this._bind(this.btnMotionToggle, () => onToggleMotion && onToggleMotion());
    for (const [kind, btn] of Object.entries(this.layerButtons)) {
      this._bind(btn, () => onToggleMotionLayer && onToggleMotionLayer(kind));
    }

    this._bind(this.btnGeoStart, () => onGeoStart && onGeoStart());
    this._bind(this.btnGeoStop, () => onGeoStop && onGeoStop());
    this._bind(this.btnGeoLock, () => onGeoLock && onGeoLock());
    this._bind(this.btnGeoRecal, () => onGeoRecalibrate && onGeoRecalibrate());
    this._bind(this.btnGeoSim, () => onGeoToggleSimulation && onGeoToggleSimulation());
    this._bind(this.btnGeoReset, () => onGeoResetManual && onGeoResetManual());
    for (const [key, btn] of Object.entries(this.geoNudgeButtons)) {
      const axis = key[0];
      const sign = key[1] === "+" ? 1 : -1;
      this._bind(btn, () => onGeoNudge && onGeoNudge(axis, sign));
    }
  }

  /** 되돌릴 수 없는 [전체 지우기] — 3초 안에 두 번째 탭이 와야 실행한다 */
  _handleClearClick() {
    const now = Date.now();
    if (this._clearArmedUntil && now < this._clearArmedUntil) {
      this._disarmClear();
      if (this._onClear) this._onClear();
      return true;
    }
    this._clearArmedUntil = now + UX_CONFIG.clearConfirmMs;
    this._setClearLabel(true);
    this.setStatus(`전체 지우기 — ${Math.round(UX_CONFIG.clearConfirmMs / 1000)}초 안에 한 번 더 누르면 모두 지워집니다.`, null);
    if (this._clearTimer !== null && typeof clearTimeout === "function") clearTimeout(this._clearTimer);
    this._clearTimer = setTimeout(() => {
      this._clearTimer = null;
      this._disarmClear();
    }, UX_CONFIG.clearConfirmMs);
    return false;
  }

  _disarmClear() {
    this._clearArmedUntil = 0;
    this._setClearLabel(false);
    if (this._clearTimer !== null && typeof clearTimeout === "function") {
      clearTimeout(this._clearTimer);
      this._clearTimer = null;
    }
  }

  _setClearLabel(armed) {
    if (!this.btnClear) return;
    this.btnClear.textContent = armed ? UX_CONFIG.clearArmLabel : "전체 지우기";
    if (this.btnClear.classList) this.btnClear.classList.toggle("armed", Boolean(armed));
  }

  get isClearArmed() {
    return Boolean(this._clearArmedUntil && Date.now() < this._clearArmedUntil);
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

  /** 기준점 상태 한 줄 — GPS/시뮬레이션/권한 거부와 보정량을 늘 보이게 */
  setAnchorStatus(snapshot) {
    if (!this.anchorEl) return;
    if (!snapshot) {
      this.anchorEl.textContent = "기준점 · 꺼짐";
      this._lastAnchorText = this.anchorEl.textContent;
      return;
    }
    const parts = [`기준점 · ${snapshot.statusLabel || "꺼짐"}`];
    if (Number.isFinite(snapshot.latitude)) {
      parts.push(`${snapshot.latitude.toFixed(5)}, ${snapshot.longitude.toFixed(5)}`);
      if (Number.isFinite(snapshot.accuracyM)) parts.push(`±${snapshot.accuracyM.toFixed(1)}m`);
      if (snapshot.altitudeUsable && Number.isFinite(snapshot.altitude)) {
        parts.push(`고도 ${snapshot.altitude.toFixed(1)}m`);
      } else {
        parts.push("고도 미신뢰");
      }
    }
    const correction = Number.isFinite(snapshot.correctionMeters) ? snapshot.correctionMeters : 0;
    parts.push(`보정 ${correction.toFixed(2)}m`);
    const manual = snapshot.manualOffset || [0, 0, 0];
    const manualLength = Math.hypot(manual[0], manual[1], manual[2]);
    if (manualLength > 1e-6) parts.push(`수동 ${manualLength.toFixed(2)}m`);
    const text = parts.join(" · ");
    if (text !== this._lastAnchorText) {
      this.anchorEl.textContent = text;
      this._lastAnchorText = text;
    }
  }

  /** 한 손 UI — 칩 줄만 접어 화면을 비운다(탭 줄·실행 버튼은 남긴다) */
  togglePanelCollapsed(force = undefined) {
    this._collapsed = force === undefined ? !this._collapsed : Boolean(force);
    this._applyPanelVisibility();
    if (this.btnUiCollapse) {
      this.btnUiCollapse.textContent = this._collapsed ? "펼치기" : "접기";
      if (this.btnUiCollapse.classList) this.btnUiCollapse.classList.toggle("active", this._collapsed);
    }
    return this._collapsed;
  }

  get isPanelCollapsed() {
    return this._collapsed;
  }

  _applyPanelVisibility() {
    const mode = this._editMode || EDIT_MODES.PAINT;
    const panels = {
      [EDIT_MODES.PAINT]: this.groupPaint,
      [EDIT_MODES.ZONE]: this.groupZone,
      [EDIT_MODES.ENTITY]: this.groupEntity,
      [EDIT_MODES.ANCHOR]: this.groupAnchor,
      [EDIT_MODES.SCENE]: this.groupScene,
    };
    for (const [key, panel] of Object.entries(panels)) {
      this._setHidden(panel, this._collapsed || key !== mode);
    }
  }

  setEditMode(editMode) {
    const isPaint = editMode === EDIT_MODES.PAINT;
    const isZone = editMode === EDIT_MODES.ZONE;
    const isEntity = editMode === EDIT_MODES.ENTITY;
    const isAnchor = editMode === EDIT_MODES.ANCHOR;
    const isScene = editMode === EDIT_MODES.SCENE;

    this._setActive(this.tabPaint, isPaint);
    this._setActive(this.tabZone, isZone);
    this._setActive(this.tabEntity, isEntity);
    this._setActive(this.tabAnchor, isAnchor);
    this._setActive(this.tabScene, isScene);

    this._editMode = editMode;
    this._applyPanelVisibility();
  }

  /** 장면 탭 상태줄 — 저장 시각·개수·경고(용량 초과 등)를 한 줄로 */
  setSceneInfo(info) {
    if (!this.sceneStatusEl || !info) return;
    let text;
    const state = info.saveState || "idle";
    if (state === "quota" || state === "no-storage" || state === "error" || state === "corrupt" || state === "invalid") {
      text = `장면 · ${info.message || "저장에 문제가 있습니다."}`;
    } else {
      const parts = ["장면"];
      const hasSaved = state === "saved" || state === "restored" || (Number(info.revision) > 0 && Boolean(info.savedAt));
      if (hasSaved) {
        let timeLabel = "";
        if (info.savedAt) {
          try {
            const d = new Date(info.savedAt);
            timeLabel = ` ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
          } catch (_) {}
        }
        parts.push(`저장됨${timeLabel}${info.revision ? ` r${info.revision}` : ""}`);
      } else {
        parts.push("아직 저장 없음");
      }
      parts.push(`구역 ${info.zoneCount || 0}`);
      parts.push(`개체 ${info.entityCount || 0}`);
      parts.push(`선 ${info.strokeCount || 0}`);
      if (state === "restored") parts.push("불러옴");
      text = parts.join(" · ");
      if (info.message) text += ` · ${info.message}`;
    }
    if (text !== this._lastSceneText) {
      this.sceneStatusEl.textContent = text;
      this._lastSceneText = text;
    }
  }

  /** 시작 허브 — 템플릿 카드 화면 */
  showHub() {
    if (this.startHub) this.startHub.hidden = false;
    this._hubVisible = true;
  }

  hideHub() {
    if (this.startHub) this.startHub.hidden = true;
    this._hubVisible = false;
  }

  get isHubVisible() {
    return Boolean(this._hubVisible);
  }

  /** QR 패널 — SVG 를 그대로 넣어 스캔할 수 있게 한다 */
  renderQr(qr) {
    const panel = document.getElementById("qr-panel");
    if (!panel) return;
    const signature = qr ? `${qr.ready}|${qr.url}|${qr.tooLong}|${qr.message}` : "none";
    if (signature === this._lastQrSig) return;
    this._lastQrSig = signature;
    if (!qr) {
      panel.hidden = true;
      if (this.qrCaptionEl) this.qrCaptionEl.textContent = "QR · 장면 구조를 한 장에 담습니다";
      return;
    }
    panel.hidden = !qr.ready;
    if (this.qrCaptionEl) this.qrCaptionEl.textContent = qr.message || "QR · 장면 구조를 한 장에 담습니다";
  }

  /** 아웃라이너(목록) — 구역·개체를 눌러 바로 선택한다 */
  renderOutliner(info) {
    if (!this.outlinerEl || !info) return;
    if (typeof document === "undefined" || typeof document.createElement !== "function") return;
    const signature = JSON.stringify(info);
    if (signature === this._lastOutlinerSig) return;
    this._lastOutlinerSig = signature;
    const container = this.outlinerEl;
    while (container.firstChild && typeof container.removeChild === "function") {
      container.removeChild(container.firstChild);
    }
    const addRow = (text, kind, id, extraClass = "") => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = `outline-row ${extraClass}`.trim();
      row.dataset.outlineKind = kind;
      row.dataset.outlineId = id;
      row.textContent = text;
      if (typeof row.addEventListener === "function") {
        row.addEventListener("click", () => this._onOutlinerSelect && this._onOutlinerSelect(kind, id));
      }
      container.appendChild(row);
    };
    for (const zone of info.zones || []) {
      addRow(`▭ ${zone.label}${zone.locked ? "🔒" : ""} · ${zone.rotationDeg}°`, "zone", zone.id, zone.selected ? "active" : "");
    }
    for (const entity of info.entities || []) {
      const icon = entity.hidden ? "◌" : entity.hasMotion ? "↗" : "◆";
      addRow(`${icon} ${entity.label}`, "entity", entity.id, entity.selected ? "active" : "");
    }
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
    motionSummary = "",
    activeLayers = [],
    motionLoop = false,
    motionCurve = false,
    anchor = null,
    placingScene = false,
    sceneInfo = null,
    slate = null,
    history = null,
    brush = null,
    eraser = false,
    triggerSummary = "",
    selectedEntityTrigger = null,
    sharedScene = null,
    selectedZone = null,
    snapFaceLabel = null,
    zoneSnapMode = false,
    chains = null,
    selectedEntityText = null,
    gridSnap = false,
    outliner = null,
    template = null,
    qr = null,
    collab = null,
    walk = null,
    bannerText = "",
    stickerGlyph = null,
    assets = null,
    creator = null,
    places = null,
    theme = null,
    themeLabel = null,
  } = {}) {
    this._setDisabled(this.btnStartAr, running);
    this._setDisabled(this.btnPreview, running);
    this._setDisabled(this.btnStop, !running);
    // 세로 화면에서 실행 버튼이 3줄로 늘어나지 않게, 지금 쓸 수 없는 버튼은 숨긴다(0.12.0)
    this._setHidden(this.btnStartAr, running);
    this._setHidden(this.btnPreview, running);
    this._setHidden(this.btnStop, !running);
    this._setDisabled(this.btnClear, strokeCount === 0);

    const isPhoneBrush = drawMode === DRAW_MODES.PHONE_BRUSH;
    const isSurface = drawMode === DRAW_MODES.SURFACE;
    const isAir = drawMode === DRAW_MODES.AIR;
    const isSlate = drawMode === DRAW_MODES.SLATE;
    const isZoneSnap = drawMode === DRAW_MODES.ZONE_SNAP;

    this._setActive(this.btnModePhoneBrush, isPhoneBrush);
    this._setActive(this.btnModeSurface, isSurface);
    this._setActive(this.btnModeAir, isAir);
    this._setActive(this.btnModeSlate, isSlate);
    this._setActive(this.btnModeZoneSnap, isZoneSnap);
    this._setHidden(this.slateControls, !isSlate);

    const slateState = slate || null;
    this._setDisabled(this.btnSlatePlace, !running);
    this._setDisabled(this.btnSlateLock, !running);
    this._setDisabled(this.btnSlateHide, !running || !(slateState && slateState.placed));
    this._setDisabled(this.btnSlateNear, !running || !(slateState && slateState.placed));
    this._setDisabled(this.btnSlateFar, !running || !(slateState && slateState.placed));
    this._setDisabled(this.btnUndoStroke, !(history && history.canUndo));
    this._setDisabled(this.btnRedoStroke, !(history && history.canRedo));
    if (this.btnUndoStroke) {
      this.btnUndoStroke.title = history && history.undoLabel ? `되돌리기: ${history.undoLabel}` : "되돌리기";
    }
    if (this.btnRedoStroke) {
      this.btnRedoStroke.title = history && history.redoLabel ? `다시 실행: ${history.redoLabel}` : "다시 실행";
    }

    // 지우개·색·굵기 — 새 획부터 적용된다는 것을 칩 강조로 보여 준다
    this._setActive(this.btnEraser, Boolean(eraser));
    const activeColor = brush && brush.color ? String(brush.color).toLowerCase() : null;
    for (const btn of this.colorButtons) {
      const color = String(btn.dataset.brushColor || "").toLowerCase();
      this._setActive(btn, Boolean(activeColor) && color === activeColor);
    }
    const activeWidth = brush && Number.isFinite(brush.widthMeters) ? brush.widthMeters : null;
    for (const btn of this.widthButtons) {
      const meters = Number(btn.dataset.brushWidth);
      this._setActive(btn, activeWidth !== null && Math.abs(meters - activeWidth) < 1e-6);
    }
    // 붓 스타일(0.20.0) — 네온 발광 획
    this._brushStyle = brush && brush.style ? brush.style : "solid";
    this._setDisabled(this.btnBrushNeon, !running);
    this._setActive(this.btnBrushNeon, this._brushStyle === "neon");
    this._setActive(this.btnSlateLock, Boolean(slateState && slateState.locked));
    this._setActive(this.btnSlateHide, Boolean(slateState && !slateState.visible));
    if (this.btnSlateLock) {
      this.btnSlateLock.textContent = slateState && slateState.locked ? "따라오기" : "고정";
    }
    if (this.btnSlateHide) {
      this.btnSlateHide.textContent = slateState && !slateState.visible ? "판 보이기" : "판 숨김";
    }

    for (const btn of this.distButtons) {
      const btnDist = Number(btn.dataset.airDist);
      const isSelected = Math.abs(btnDist - Number(airDistanceMeters)) < 0.001;
      this._setActive(btn, isSelected);
      this._setDisabled(btn, !isAir);
    }

    this.setEditMode(editMode);

    const hasZoneSelection = Boolean(selectedZoneId);
    const hasEntitySelection = Boolean(selectedEntityId);

    // 개체 반응 — 선택한 개체의 반응 종류를 칩으로 보여 주고, 요약 한 줄을 갱신한다
    const triggerKind = selectedEntityTrigger ? selectedEntityTrigger.kind : null;
    this._setDisabled(this.btnTriggerNear, !running || !hasEntitySelection);
    this._setDisabled(this.btnTriggerTap, !running || !hasEntitySelection);
    this._setDisabled(this.btnTriggerGaze, !running || !hasEntitySelection);
    this._setDisabled(this.btnTriggerClear, !running || !hasEntitySelection || !selectedEntityTrigger);
    this._setActive(this.btnTriggerNear, triggerKind === "proximity");
    this._setActive(this.btnTriggerTap, triggerKind === "tap");
    this._setActive(this.btnTriggerGaze, triggerKind === "gaze");
    if (this.triggerSummaryEl && triggerSummary) {
      if (triggerSummary !== this._lastTriggerText) {
        this.triggerSummaryEl.textContent = triggerSummary;
        this._lastTriggerText = triggerSummary;
      }
    }


    const zoneInfoForButtons = selectedZone || null;
    const zoneLockedForButtons = Boolean(zoneInfoForButtons && zoneInfoForButtons.locked);
    this._setDisabled(this.btnZoneAdd, !running);
    this._setDisabled(this.btnZoneWider, !running || !hasZoneSelection || zoneLockedForButtons);
    this._setDisabled(this.btnZoneNarrower, !running || !hasZoneSelection || zoneLockedForButtons);
    this._setDisabled(this.btnZoneTaller, !running || !hasZoneSelection || zoneLockedForButtons);
    this._setDisabled(this.btnZoneLower, !running || !hasZoneSelection || zoneLockedForButtons);
    this._setDisabled(this.btnZoneDelete, !running || !hasZoneSelection || zoneLockedForButtons);
    this._setDisabled(this.btnZoneClear, !running || (zoneCount === 0 && entityCount === 0));

    // 구역 회전·스타일 — 선택한 구역이 있을 때만, 잠긴 구역·남의 구역은 보기만 된다(0.21.0)
    const zoneInfo = selectedZone || null;
    const zoneLocked = Boolean(zoneInfo && zoneInfo.locked);
    const zoneForeign = Boolean(zoneInfo && zoneInfo.foreign);
    const zoneEditable = !zoneLocked && !zoneForeign;
    this._setDisabled(this.btnZoneRotateLeft, !running || !hasZoneSelection || !zoneEditable);
    this._setDisabled(this.btnZoneRotateRight, !running || !hasZoneSelection || !zoneEditable);
    this._setDisabled(this.btnZoneRotateFine, !running || !hasZoneSelection || !zoneEditable);
    this._setDisabled(this.btnZoneColor, !running || !hasZoneSelection || !zoneEditable);
    this._setDisabled(this.btnZoneOpacity, !running || !hasZoneSelection || !zoneEditable);
    this._setDisabled(this.btnZoneLock, !running || !hasZoneSelection || zoneForeign);
    this._setDisabled(this.btnZoneOwner, !running || !hasZoneSelection || zoneForeign);
    this._setActive(this.btnZoneOwner, Boolean(zoneInfo && zoneInfo.owner && !zoneInfo.foreign));
    if (this.btnZoneOwner) this.btnZoneOwner.textContent = zoneInfo && zoneInfo.owner && !zoneInfo.foreign ? "공용으로" : "내 구역";
    this._setDisabled(this.btnZoneSnap, !running || zoneCount === 0);
    this._setActive(this.btnZoneSnap, Boolean(isZoneSnap));
    this._setActive(this.btnZoneLock, zoneLocked);
    if (this.btnZoneLock) this.btnZoneLock.textContent = zoneLocked ? "잠금 해제" : "잠금";
    if (this.zoneNameInput && zoneInfo) {
      const focused = typeof document !== "undefined" && document.activeElement === this.zoneNameInput;
      if (!focused && this.zoneNameInput.value !== zoneInfo.label) this.zoneNameInput.value = zoneInfo.label;
    }
    if (this.zoneSummaryEl) {
      const ownerLabel = zoneInfo && zoneInfo.owner ? ` · ${zoneInfo.foreign ? "🔒 " : "👤 "}${zoneInfo.owner}` : "";
      const text = zoneInfo
        ? `${zoneInfo.label}${ownerLabel} · ${zoneInfo.rotationDeg}° · ${Math.round((zoneInfo.opacity || 1) * 100)}%${zoneInfo.locked ? " · 잠김" : ""}${
            zoneForeign ? " · 다른 작성자(읽기 전용)" : ""
          }${isZoneSnap && snapFaceLabel ? ` · ${snapFaceLabel}` : ""}`
        : zoneCount > 0
          ? `구역 ${zoneCount}개 — 탭해서 선택하면 회전·색·투명도·잠금을 바꿀 수 있습니다`
          : "구역을 먼저 추가하세요";
      if (text !== this._lastZoneText) {
        this.zoneSummaryEl.textContent = text;
        this._lastZoneText = text;
      }
    }

    this._setDisabled(this.btnEntityCube, !running);
    this._setDisabled(this.btnEntitySphere, !running);
    this._setDisabled(this.btnEntityPillar, !running);
    this._setDisabled(this.btnEntityPanel, !running);
    this._setDisabled(this.btnEntityBanner, !running);
    this._setDisabled(this.btnEntitySticker, !running);
    this._setDisabled(this.btnEntityImage, !running);
    for (const btn of this.assetPresetButtons) {
      this._setActive(btn, Boolean(assets && assets.selectedPreset === btn.dataset.assetPreset));
    }
    if (this.assetSummaryEl && assets) {
      const assetText = assets.summary || "이미지 0장";
      if (assetText !== this._lastAssetSummary) {
        this.assetSummaryEl.textContent = assetText;
        this._lastAssetSummary = assetText;
      }
    }
    this._setDisabled(this.btnEntityBigger, !running || !hasEntitySelection);
    this._setDisabled(this.btnEntitySmaller, !running || !hasEntitySelection);
    this._setDisabled(this.btnEntityDelete, !running || !hasEntitySelection);
    this._setDisabled(this.btnEntityDuplicate, !running || !hasEntitySelection);
    this._setDisabled(this.btnAlignCenter, !running || !hasEntitySelection);
    this._setDisabled(this.btnAlignX, !running || !hasEntitySelection);
    this._setDisabled(this.btnAlignZ, !running || !hasEntitySelection);


    // 문구 배너·스티커 (0.14.0) — 선택이 없으면 다음 배너 문구를 입력하는 초안으로 쓴다
    const hasText = Boolean(selectedEntityText && selectedEntityText.content);
    this._setDisabled(this.btnTextColor, !running || !hasText);
    this._setDisabled(this.btnEntityHide, !running || !hasEntitySelection);
    if (this.btnEntityHide) this.btnEntityHide.textContent = hasEntitySelection && hasText ? "숨기기/보이기" : "보이기/숨기기";
    if (this.entityTextInput) {
      const focused = typeof document !== "undefined" && document.activeElement === this.entityTextInput;
      const nextValue = hasText ? selectedEntityText.content : bannerText || "";
      if (!focused && nextValue && this.entityTextInput.value !== nextValue) this.entityTextInput.value = nextValue;
    }
    const chainText = chains && chains.summary ? chains.summary : "연쇄 없음";
    this._setDisabled(this.btnChainAdd, !running);
    this._setDisabled(this.btnChainAddEntity, !running);
    this._setDisabled(this.btnChainClear, !(chains && chains.count));
    for (const el of [this.chainSummaryEl, this.chainSummaryEntityEl]) {
      if (el && chainText !== this._lastChainText) {
        el.textContent = chainText;
      }
    }
    if (chainText !== this._lastChainText) this._lastChainText = chainText;

    if (this.textSummaryEl && hasEntitySelection) {
      const summary = hasText
        ? `문구 “${selectedEntityText.content}” · 글자색 ${selectedEntityText.color}`
        : stickerGlyph
          ? `스티커 글자 ${stickerGlyph} · [스티커]를 누르면 바로 붙습니다`
          : "문구가 없는 개체 — 배너/스티커를 놓고 문구를 입력하세요";
      if (summary !== this._lastTextSummary) {
        this.textSummaryEl.textContent = summary;
        this._lastTextSummary = summary;
      }
    }

    const pickingRoute = pendingPick === "route";
    this._setDisabled(this.btnMotionP2P, !running || !hasEntitySelection);
    this._setDisabled(this.btnMotionRoute, !running || !hasEntitySelection || pickingRoute);
    this._setDisabled(this.btnMotionFinish, !running || !pickingRoute);
    this._setDisabled(this.btnMotionWall, !running || !hasEntitySelection);
    this._setDisabled(this.btnMotionSpiral, !running || !hasEntitySelection);
    this._setDisabled(this.btnMotionLoop, !running || !hasEntitySelection);
    this._setDisabled(this.btnMotionCurve, !running || !hasEntitySelection);
    this._setDisabled(this.btnMotionSpeedDown, !running || !hasEntitySelection || !selectedEntityHasMotion);
    this._setDisabled(this.btnMotionSpeedUp, !running || !hasEntitySelection || !selectedEntityHasMotion);
    this._setDisabled(this.btnMotionClear, !running || !hasEntitySelection || !selectedEntityHasMotion);
    this._setDisabled(this.btnMotionToggle, !running || !hasEntitySelection || !selectedEntityHasMotion);

    this._setActive(this.btnMotionP2P, pendingPick === "motionA" || pendingPick === "motionB");
    this._setActive(this.btnMotionRoute, pickingRoute);
    this._setActive(this.btnMotionWall, pendingPick === "wall");
    this._setActive(this.btnMotionSpiral, pendingPick === "spiral");
    this._setActive(this.btnMotionLoop, Boolean(motionLoop));
    this._setActive(this.btnMotionCurve, Boolean(motionCurve));

    for (const kind of LAYER_ORDER) {
      const btn = this.layerButtons[kind];
      if (!btn) continue;
      this._setDisabled(btn, !running || !hasEntitySelection);
      this._setActive(btn, (activeLayers || []).includes(kind));
    }

    if (this.btnMotionToggle) {
      const label = selectedEntityHasMotion && motionPlaying ? "일시정지" : "재생";
      this.btnMotionToggle.textContent = label;
      this._setActive(this.btnMotionToggle, Boolean(selectedEntityHasMotion && motionPlaying));
    }

    if (this.motionEl) {
      const text = motionSummary || (hasEntitySelection ? "이동 없음" : "개체를 고르면 조합을 붙일 수 있습니다");
      if (text !== this._lastMotionText) {
        this.motionEl.textContent = text;
        this._lastMotionText = text;
      }
    }

    // 기준점 탭 버튼 — 세션 실행 여부와 GPS 상태에 따라 활성/비활성
    const anchorStatus = anchor ? anchor.status : "off";
    const geoBusy = anchorStatus === "active" || anchorStatus === "simulated" || anchorStatus === "requesting";
    this._setDisabled(this.btnGeoStart, !running || geoBusy);
    this._setDisabled(this.btnGeoStop, !running || (!geoBusy && !anchor));
    this._setDisabled(this.btnGeoSim, !running || anchorStatus === "active" || anchorStatus === "requesting");
    this._setDisabled(this.btnGeoLock, !running || !anchor || !Number.isFinite(anchor.latitude));
    this._setDisabled(this.btnGeoRecal, !running || !anchor || !Number.isFinite(anchor.latitude));
    this._setDisabled(this.btnGeoReset, !running);
    for (const btn of Object.values(this.geoNudgeButtons)) {
      this._setDisabled(btn, !running);
    }
    this._setActive(this.btnGeoSim, anchorStatus === "simulated");

    // 템플릿·격자·목록 (0.16.0)
    this._setActive(this.btnGridSnap, Boolean(gridSnap));
    for (const btn of this.templateButtons) {
      this._setActive(btn, template && btn.dataset.template === template);
      this._setDisabled(btn, !running);
    }
    this.renderOutliner(outliner);
    this._setActive(this.btnCollab, Boolean(collab && collab.active));
    this._setDisabled(this.btnCollab, !running);
    this._setActive(this.btnWalkthrough, Boolean(walk && walk.active));
    this._setHidden(this.walkPad, !(walk && walk.active));
    if (this.btnWalkthrough) this.btnWalkthrough.textContent = walk && walk.active ? "워크스루 끝" : "워크스루";
    if (this.collabStatusEl && collab) {
      const text = !collab.supported
        ? "함께 보기 · 이 브라우저는 지원하지 않음"
        : collab.active
          ? `함께 보기 · 방 ${collab.roomId} · 참여 ${collab.peers} — 같은 주소를 탭에서 하나 더 열어 보세요`
          : "함께 보기 · 서버 없이 탭끼리 장면을 맞춥니다";
      if (text !== this._lastCollabText) {
        this.collabStatusEl.textContent = text;
        this._lastCollabText = text;
      }
    }
    this.renderQr(qr);

    // 공유 링크 — 만들기는 대기 중에도, 받은 장면 열기는 대기 중에도 가능
    this._setDisabled(this.btnSceneShare, false);
    this._setDisabled(this.btnSceneOpenShare, !(sharedScene && (sharedScene.available || sharedScene.state === "invalid")));
    if (this.shareStatusEl && sharedScene) {
      const text =
        sharedScene.state === "created"
          ? `공유 · ${sharedScene.message || "링크를 만들었습니다"}`
          : sharedScene.state === "applied"
            ? `공유 · ${sharedScene.message || "공유 장면을 열었습니다"}`
            : sharedScene.state === "invalid"
              ? `공유 · ${sharedScene.message || "링크를 읽지 못했습니다"}`
              : sharedScene.available
                ? `공유 · 받은 장면 ${sharedScene.zoneCount}구역 ${sharedScene.entityCount}개체 — [공유 장면 열기]`
                : "공유 · 링크를 만들면 서버 없이 장면을 그대로 보낼 수 있습니다";
      if (text !== this._lastShareText) {
        this.shareStatusEl.textContent = text;
        this._lastShareText = text;
      }
    }

    // 작성자·장소 레이어 (0.21.0)
    if (creator) {
      if (this.creatorNameInput) {
        const focused = typeof document !== "undefined" && document.activeElement === this.creatorNameInput;
        if (!focused && this.creatorNameInput.value !== creator.name) this.creatorNameInput.value = creator.name;
      }
      if (this.creatorSummaryEl) {
        const text = `작성자 “${creator.name}” — 다른 이름의 구역은 잠겨 읽기만 됩니다`;
        if (text !== this._lastCreatorText) {
          this.creatorSummaryEl.textContent = text;
          this._lastCreatorText = text;
        }
      }
    }
    this._setDisabled(this.btnPlaceRegister, false);
    this._setDisabled(this.btnPlaceWalk, false);
    this._setDisabled(this.btnPlaceDemo, false);
    if (this.btnStageTheme) {
      const label = themeLabel || "미드나잇";
      const text = `무대 · ${label}`;
      if (this.btnStageTheme.textContent !== text) this.btnStageTheme.textContent = text;
    }
    if (this.placeSummaryEl && places) {
      const text = places.summary || "장소 0곳";
      if (text !== this._lastPlaceText) {
        this.placeSummaryEl.textContent = text;
        this._lastPlaceText = text;
      }
    }

    // 장면 탭 — 저장·내보내기·가져오기는 대기 중에도 쓰고, 기준점 놓기는 세션 실행 중에만
    this._setDisabled(this.btnScenePlace, !running);
    this._setActive(this.btnScenePlace, Boolean(placingScene));
    this.setSceneInfo(sceneInfo);

    this.setAnchorStatus(anchor);
  }
}
