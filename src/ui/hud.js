// [MODULE] src/ui/hud.js — AR 공간 플랫폼 2축 구조(일반 사용자 뷰/관리자·설계자·기술자 콘솔), 허브 모드 선택, 편집 탭(공간·구역/개체·레이어/좌표 보정/제작 도구/장면·공유/AI 명령), 그리기 모드·거리 칩, 구역·개체·모션 조합·기준점·장면 저장 버튼, 상태 표시 제어

import { APP_VERSION, SCHEMA_VERSION, DRAW_MODES, DRAW_CONFIG, EDIT_MODES, MOTION_CONFIG, UX_CONFIG, AI_COMMAND_CONFIG, GOVERNANCE_CONFIG, NUDGE_CONFIG, TELEMETRY_CONFIG, SETUP_WIZARD_CONFIG } from "../config.js";
import { PLATFORM_MODES, categoryChipLabel, categoryLabel, categoryIcon, describeAnchorDetail, adminConsoleSummaryLine, describeViewerReaction } from "../core/platform.js";
import { buildMarkerAnchorQr, formatMarkerSizeCm } from "../core/markerAnchor.js";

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
    onGizmoMode,
    onToggleGizmoSnap,
    onDropToFloor,
    onResetPivot,
    onSetPositionAxis,
    onSetSizeAxis,
    onRenameSelection,
    onDeleteSelection,
    onModelPreset,
    onModelFile,
    onPilotSteer,
    onPilotThrottle,
    onPilotBrake,
    onPilotAltitude,
    onPilotDraw,
    onPilotReset,
    onModelStyle,
    onModelTint,
    onPartStep,
    onPartHide,
    onPartDetach,
    onPartReset,
    onClipToggle,
    onClipAxis,
    onClipNudge,
    onClipFlip,
    onPenSimulation,
    onPenPalm,
    onPenBarrelCycle,
    onToggleFavorite,
    onMoveFavorite,
    onResetFavorites,
    onFavoriteAction,
    onRoomCycle,
    onRoomXr,
    onRoomApply,
    onSelectPlatformMode,
    onToggleViewerCategory,
    onResetViewerCategories,
    onToggleViewerLayer,
    onViewerCloseInfo,
    onSetEntityCategory,
    onCycleCollisionPolicy,
    onViewerSample,
    onToggleAllEntitiesHidden,
    onToggleCategoryHidden,
    onCopyDiagnostics,
    onViewerSelect,
    onToggleGizmoFineSnap,
    onToggleGeoFineStep,
    onToggleSafeMode,
    onTrimStrokes,
    onNudgeStart,
    onNudgeRepeat,
    onNudgeEnd,
    onNudgeStep,
    // 0.44.0 — QR·마커 현장 고정(마커 앵커)
    onMarkerAdd,
    onMarkerDelete,
    onMarkerSelect,
    onMarkerSize,
    onMarkerYaw,
    onMarkerOffset,
    onMarkerOffsetReset,
    onMarkerZoneLink,
    onMarkerSimulate,
    onMarkerScan,
    onMarkerCodeApply,
    onMarkerClearApply,
  } = {}) {
    this._onSelectPlatformMode = onSelectPlatformMode || null;
    this._onViewerSelect = onViewerSelect || null;
    this.appEl = document.getElementById("app");
    this.hudRoot = document.getElementById("hud");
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
    this.btnModePilot = document.getElementById("btn-mode-pilot");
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
    // 0.35.0 — AI 명령 탭(도크에서 열리는 패널, 엔진 EDIT_MODES 와 분리된 HUD 전용 모드)
    this.tabAI = document.getElementById("btn-edit-ai");
    this.groupAI = document.getElementById("group-ai");
    // 0.37.0 — 권한·잠금·감사 로그 탭(도크 전용 모드)
    this.tabSecurity = document.getElementById("btn-edit-security");
    this.groupSecurity = document.getElementById("group-security");
    // 0.45.0 — 체험 리포트 탭 · 현장 5분 셋업 마법사 탭(도크 전용 모드)
    this.tabTelemetry = document.getElementById("btn-edit-telemetry");
    this.groupTelemetry = document.getElementById("group-telemetry");
    this.tabSetup = document.getElementById("btn-edit-setup");
    this.groupSetup = document.getElementById("group-setup");
    this.btnViewerUnlock = document.getElementById("btn-viewer-unlock");
    this._aiTabActive = false;
    this._customTabActive = false;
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
    this.btnEntityHideAll = document.getElementById("btn-entity-hide-all");
    this.btnEntityPolicy = document.getElementById("btn-entity-policy");
    this.inventoryOutlinerEl = document.getElementById("inventory-outliner");
    this.btnGeoFine = document.getElementById("btn-geo-fine");
    // 0.40.0 — 현장 안정성: 앵커 신뢰도·성능 예산·세이프 모드
    this.anchorConfidenceEl = document.getElementById("anchor-confidence");
    this.perfBudgetEl = document.getElementById("perf-budget");
    this.btnSafeMode = document.getElementById("btn-safe-mode");
    this.btnTrimStrokes = document.getElementById("btn-trim-strokes");
    this.viewerAnchorChip = document.getElementById("viewer-anchor-chip");
    this._lastInventoryOutlinerSig = "";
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
    // ===== 0.29.0 AR 공간 플랫폼 2축 구조 — 허브 모드 선택 · 관리 콘솔 · 일반 사용자 뷰 =====
    const queryAll = (selector) =>
      typeof document !== "undefined" && typeof document.querySelectorAll === "function"
        ? Array.from(document.querySelectorAll(selector))
        : [];
    this._hubMode = null;
    this._lastHubNote = "";
    this.hubTemplates = document.getElementById("hub-templates");
    this.hubNote = document.getElementById("hub-note");
    this.btnHubModeViewer = document.getElementById("btn-hub-mode-viewer");
    this.btnHubModeAdmin = document.getElementById("btn-hub-mode-admin");
    // 관리 콘솔 재정비: 제작 도구 하위 바 + 개체 카테고리(레이어)·충돌 정책
    this.btnPlatformSwitch = document.getElementById("btn-platform-switch");
    this.btnConsoleCreate = document.getElementById("btn-console-create");
    this.createTools = document.getElementById("create-tools");
    this.btnCreateModel = document.getElementById("btn-create-model");
    this.btnCreateText = document.getElementById("btn-create-text");
    this.entityCategoryButtons = queryAll("[data-entity-category]");
    this.categorySummaryEl = document.getElementById("category-summary");
    this.inventorySummaryEl = document.getElementById("inventory-summary");
    this.btnPolicyCollision = document.getElementById("btn-policy-collision");
    this._createToolsOpen = false;
    this._createScope = "all";
    // 일반 사용자 모드(생활형 AR 뷰) — 관리·제작 UI 없이 카테고리·레이어 필터와 반응 보기
    this._platformMode = PLATFORM_MODES.ADMIN;
    this.viewerRoot = document.getElementById("viewer-hud");
    this.viewerStatusEl = document.getElementById("viewer-status");
    this.viewerModeLabel = document.getElementById("viewer-mode-label");
    this.viewerSummaryEl = document.getElementById("viewer-summary");
    this.viewerInfo = document.getElementById("viewer-info");
    this.viewerInfoTitle = document.getElementById("viewer-info-title");
    this.viewerInfoMeta = document.getElementById("viewer-info-meta");
    this.viewerInfoReaction = document.getElementById("viewer-info-reaction");
    this.viewerFilters = document.getElementById("viewer-filters");
    this.btnViewerFilterToggle = document.getElementById("btn-viewer-filter-toggle");
    this.btnViewerList = document.getElementById("btn-viewer-list");
    this.viewerList = document.getElementById("viewer-list");
    this.viewerListItems = document.getElementById("viewer-list-items");
    this.viewerListCount = document.getElementById("viewer-list-count");
    this.btnPeekViewer = document.getElementById("btn-peek-viewer");
    this._viewerListOpen = false;
    this._lastViewerListSig = "";
    this.entityHideCategoryButtons = queryAll("[data-entity-hide-category]");
    this.btnCopyDiagnostics = document.getElementById("btn-copy-diagnostics");
    this.diagnosticsSummaryEl = document.getElementById("diagnostics-summary");
    this._viewerFiltersCollapsed = false;
    this._lastDiagnosticsText = "";
    this.btnViewerInfoClose = document.getElementById("btn-viewer-info-close");
    this.btnViewerAll = document.getElementById("btn-viewer-all");
    this.btnViewerSwitch = document.getElementById("btn-viewer-switch");
    this.btnViewerStartAr = document.getElementById("btn-viewer-start-ar");
    this.btnViewerPreview = document.getElementById("btn-viewer-preview");
    this.btnViewerStop = document.getElementById("btn-viewer-stop");
    // 0.30.0 — 빈 일반 사용자 뷰 안내 + 예시 장면으로 둘러보기 · 관리 상단 요약·기준점 진단
    this.viewerEmpty = document.getElementById("viewer-empty");
    this.btnViewerSample = document.getElementById("btn-viewer-sample");
    this.consoleSummaryEl = document.getElementById("console-summary");
    this.anchorDetailEl = document.getElementById("anchor-detail");
    this._lastConsoleSummary = "";
    this._lastAnchorDetail = "";
    this.viewerCategoryButtons = queryAll("[data-viewer-category]");
    this.viewerLayerButtons = queryAll("[data-viewer-layer]");
    this._lastViewerSummary = "";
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
    this._lastMessage = "";    this._lastMode = "";

    // ===== 0.23.0 도구함(도크) + 꾹 누르기 + 3D 모델 + 기즈모 + 파일럿 =====
    this.toolDrawer = document.getElementById("tool-drawer");
    this.drawerBody = document.getElementById("drawer-body");
    this.drawerTitle = document.getElementById("drawer-title");
    this.btnDrawerClose = document.getElementById("btn-drawer-close");
    this._drawerEnabled = Boolean(this.toolDrawer);
    // 도구함 UI는 접힌 채로 시작한다 — 처음엔 도크 5개만 보이고, 눌러서 연다 (0.23.0)
    if (this._drawerEnabled) this._collapsed = true;
    const dockOrder = [
      { el: this.tabPaint, label: "그리기" },
      { el: this.tabEntity, label: "3D모델" },
      { el: this.tabZone, label: "구역·동작" },
      { el: this.tabScene, label: "장면·공유" },
      { el: this.tabAnchor, label: "설정" },
    ];
    for (const entry of dockOrder) {
      if (entry.el && entry.el.dataset) entry.el.dataset.dockLabel = entry.label;
    }

    this.longPressRing = document.getElementById("long-press-ring");
    this.longPressFill = document.getElementById("long-press-fill");

    this.btnGizmoMove = document.getElementById("btn-gizmo-move");
    this.btnGizmoRotate = document.getElementById("btn-gizmo-rotate");
    this.btnGizmoScale = document.getElementById("btn-gizmo-scale");
    this.btnGizmoSnap = document.getElementById("btn-gizmo-snap");
    this.btnGizmoSnapFine = document.getElementById("btn-gizmo-snap-fine");
    this.btnDropFloor = document.getElementById("btn-drop-floor");
    this.btnResetPivot = document.getElementById("btn-reset-pivot");
    this.btnDeleteStroke = document.getElementById("btn-delete-stroke");
    this.contextPanel = document.getElementById("context-panel");
    this.contextTitle = document.getElementById("context-title");
    this.contextMeta = document.getElementById("context-meta");
    this.contextNameInput = document.getElementById("context-name-input");
    this.contextPosInputs = {
      x: document.getElementById("ctx-pos-x"),
      y: document.getElementById("ctx-pos-y"),
      z: document.getElementById("ctx-pos-z"),
    };
    this.contextSizeInputs = {
      x: document.getElementById("ctx-size-x"),
      y: document.getElementById("ctx-size-y"),
      z: document.getElementById("ctx-size-z"),
    };
    this.btnContextDuplicate = document.getElementById("btn-context-duplicate");
    this.btnContextDelete = document.getElementById("btn-context-delete");
    this.btnContextClose = document.getElementById("btn-context-close");

    // 0.43.0 — 선택 개체 정밀 이동 방향키(D-pad): 카메라 기준 앞·뒤·좌·우 + 높이(Y) + 보폭 칩
    this.nudgePad = document.getElementById("nudge-pad");
    this.nudgeSummary = document.getElementById("nudge-summary");
    this.nudgeNote = document.getElementById("nudge-note");
    this.nudgeButtons = [
      { el: document.getElementById("btn-nudge-forward"), direction: "forward" },
      { el: document.getElementById("btn-nudge-back"), direction: "back" },
      { el: document.getElementById("btn-nudge-left"), direction: "left" },
      { el: document.getElementById("btn-nudge-right"), direction: "right" },
      { el: document.getElementById("btn-nudge-y-up"), direction: "up" },
      { el: document.getElementById("btn-nudge-y-down"), direction: "down" },
    ].filter((entry) => Boolean(entry.el));
    this.nudgeStepButtons = NUDGE_CONFIG.steps
      .map((step) => ({ el: document.getElementById(`btn-nudge-step-${step.id}`), meters: step.meters }))
      .filter((entry) => Boolean(entry.el));
    this._nudgeHold = null;
    this._lastNudge = null;

    // 0.44.0 — QR·마커 현장 고정: 관리 콘솔 [좌표 보정] 탭의 마커 앵커 영역 + 일반 사용자 [QR 스캔으로 위치 맞추기] 시트
    this._initMarkerControls({
      onMarkerAdd,
      onMarkerDelete,
      onMarkerSelect,
      onMarkerSize,
      onMarkerYaw,
      onMarkerOffset,
      onMarkerOffsetReset,
      onMarkerZoneLink,
      onMarkerSimulate,
      onMarkerScan,
      onMarkerCodeApply,
      onMarkerClearApply,
    });

    // 0.24.0 — 모델 편집 심화(재질·색 틴트·파츠·컷) 컨텍스트 패널 그룹
    this.contextModelEdit = document.getElementById("context-model-edit");
    this.btnModelStyle = document.getElementById("btn-model-style");
    this.modelTintButtons =
      typeof document.querySelectorAll === "function"
        ? Array.from(document.querySelectorAll("[data-model-tint]"))
        : [];
    this.btnPartPrev = document.getElementById("btn-part-prev");
    this.btnPartNext = document.getElementById("btn-part-next");
    this.btnPartHide = document.getElementById("btn-part-hide");
    this.btnPartDetach = document.getElementById("btn-part-detach");
    this.btnPartReset = document.getElementById("btn-part-reset");
    this.contextPartLabel = document.getElementById("context-part-label");
    this.btnModelClip = document.getElementById("btn-model-clip");
    this.btnClipAxis = document.getElementById("btn-clip-axis");
    this.btnClipMinus = document.getElementById("btn-clip-minus");
    this.btnClipPlus = document.getElementById("btn-clip-plus");
    this.btnClipFlip = document.getElementById("btn-clip-flip");
    this._bind(this.btnModelStyle, () => onModelStyle && onModelStyle());
    for (const btn of this.modelTintButtons) {
      this._bind(btn, () => onModelTint && onModelTint(btn.dataset.modelTint));
    }
    this._bind(this.btnPartPrev, () => onPartStep && onPartStep(-1));
    this._bind(this.btnPartNext, () => onPartStep && onPartStep(1));
    this._bind(this.btnPartHide, () => onPartHide && onPartHide());
    this._bind(this.btnPartDetach, () => onPartDetach && onPartDetach());
    this._bind(this.btnPartReset, () => onPartReset && onPartReset());
    this._bind(this.btnModelClip, () => onClipToggle && onClipToggle());
    this._bind(this.btnClipAxis, () => onClipAxis && onClipAxis());
    this._bind(this.btnClipMinus, () => onClipNudge && onClipNudge(-1));
    this._bind(this.btnClipPlus, () => onClipNudge && onClipNudge(1));
    this._bind(this.btnClipFlip, () => onClipFlip && onClipFlip());
    this.penBadge = document.getElementById("pen-badge");
    this.penSummaryEl = document.getElementById("pen-summary");
    this.btnPenSim = document.getElementById("btn-pen-sim");
    this.btnPenPalm = document.getElementById("btn-pen-palm");
    this.btnPenBarrel = document.getElementById("btn-pen-barrel");
    this._lastPenLabel = "";
    this._lastPenSummary = "";
    this._bind(this.btnPenSim, () => onPenSimulation && onPenSimulation());
    this._bind(this.btnPenPalm, () => onPenPalm && onPenPalm());
    this._bind(this.btnPenBarrel, () => onPenBarrelCycle && onPenBarrelCycle());

    // 0.26.0 — 도크 즐겨찾기(툴바 사용자화)
    this.dockFavorites = document.getElementById("dock-favorites");
    this.favPicker = document.getElementById("fav-picker");
    this.favSummaryEl = document.getElementById("fav-summary");
    this.btnFavReset = document.getElementById("btn-fav-reset");
    this._onToggleFavorite = onToggleFavorite || null;
    this._onMoveFavorite = onMoveFavorite || null;
    this._onFavoriteAction = onFavoriteAction || null;
    this._lastFavSig = "";
    this._bind(this.btnFavReset, () => onResetFavorites && onResetFavorites());

    // 0.28.0 — 공간 실측(방 크기) 설정
    this.btnRoomCycle = document.getElementById("btn-room-cycle");
    this.btnRoomXr = document.getElementById("btn-room-xr");
    this.btnRoomApply = document.getElementById("btn-room-apply");
    this.roomWidthInput = document.getElementById("room-width-input");
    this.roomDepthInput = document.getElementById("room-depth-input");
    this.roomSummaryEl = document.getElementById("room-summary");
    this._lastRoomText = "";
    this._bind(this.btnRoomCycle, () => onRoomCycle && onRoomCycle());
    this._bind(this.btnRoomXr, () => onRoomXr && onRoomXr());
    this._bind(this.btnRoomApply, () => {
      const width = Number(this.roomWidthInput && this.roomWidthInput.value);
      const depth = Number(this.roomDepthInput && this.roomDepthInput.value);
      if (onRoomApply && Number.isFinite(width) && Number.isFinite(depth)) onRoomApply(width, depth);
    });

    this.btnEntityModel = document.getElementById("btn-entity-model");
    this.btnModelUpload = document.getElementById("btn-model-upload");
    this.modelFile = document.getElementById("model-file");
    this.modelSummaryEl = document.getElementById("model-summary");
    this.modelOptimizeReportEl = document.getElementById("model-optimize-report");
    this._lastModelOptimizeText = "";
    this.modelPresetButtons =
      typeof document.querySelectorAll === "function"
        ? Array.from(document.querySelectorAll("[data-model-preset]"))
        : [];
    this._lastModelSummary = "";

    this.pilotPad = document.getElementById("pilot-pad");
    this.pilotHud = document.getElementById("pilot-hud");
    this.pilotStick = document.getElementById("pilot-stick");
    this.pilotKnob = document.getElementById("pilot-knob");
    this.pilotThrottle = document.getElementById("pilot-throttle");
    this.pilotThrottleKnob = document.getElementById("pilot-throttle-knob");
    this.btnPilotBrake = document.getElementById("btn-pilot-brake");
    this.btnPilotDraw = document.getElementById("btn-pilot-draw");
    this.btnPilotUp = document.getElementById("btn-pilot-up");
    this.btnPilotDown = document.getElementById("btn-pilot-down");
    this.btnPilotReset = document.getElementById("btn-pilot-reset");
    this._lastPilotText = "";

    this._bind(this.btnModePilot, () => onSelectDrawMode && onSelectDrawMode(DRAW_MODES.PILOT));
    this._bind(this.btnDrawerClose, () => this.closeDrawer());
    this._bind(this.btnGizmoMove, () => onGizmoMode && onGizmoMode("move"));
    this._bind(this.btnGizmoRotate, () => onGizmoMode && onGizmoMode("rotate"));
    this._bind(this.btnGizmoScale, () => onGizmoMode && onGizmoMode("scale"));
    this._bind(this.btnGizmoSnap, () => onToggleGizmoSnap && onToggleGizmoSnap());
    this._bind(this.btnDropFloor, () => onDropToFloor && onDropToFloor());
    this._bind(this.btnResetPivot, () => onResetPivot && onResetPivot());
    this._bind(this.btnDeleteStroke, () => onDeleteSelection && onDeleteSelection());
    this._bind(this.btnContextDuplicate, () => onDuplicateEntity && onDuplicateEntity());
    this._bind(this.btnContextDelete, () => onDeleteEntity && onDeleteEntity());
    this._bind(this.btnContextClose, () => this.renderSelection(null));
    this._bind(this.btnEntityModel, () => onPlaceEntity && onPlaceEntity("model"));
    this._bind(this.btnModelUpload, () => {
      if (this.modelFile && typeof this.modelFile.click === "function") this.modelFile.click();
    });
    for (const btn of this.modelPresetButtons) {
      this._bind(btn, () => onModelPreset && onModelPreset(btn.dataset.modelPreset));
    }
    if (this.modelFile && typeof this.modelFile.addEventListener === "function") {
      this.modelFile.addEventListener("change", (event) => {
        const input = event && event.target ? event.target : this.modelFile;
        const file = input && input.files && input.files[0] ? input.files[0] : null;
        if (file && onModelFile) onModelFile(file);
        try {
          input.value = "";
        } catch (_) {}
      });
    }

    const bindNumber = (element, handler) => {
      if (!element || typeof element.addEventListener !== "function") return;
      element.addEventListener("change", (event) => {
        const input = event && event.target ? event.target : element;
        const value = Number(input.value);
        if (Number.isFinite(value) && handler) handler(value);
      });
    };
    for (const [axis, element] of Object.entries(this.contextPosInputs)) {
      bindNumber(element, (value) => onSetPositionAxis && onSetPositionAxis(axis, value));
    }
    for (const [axis, element] of Object.entries(this.contextSizeInputs)) {
      bindNumber(element, (value) => onSetSizeAxis && onSetSizeAxis(axis, value));
    }
    if (this.contextNameInput && typeof this.contextNameInput.addEventListener === "function") {
      this.contextNameInput.addEventListener("change", (event) => {
        const input = event && event.target ? event.target : this.contextNameInput;
        if (onRenameSelection) onRenameSelection(input.value);
      });
    }

    this._bindPilotControls({ onPilotSteer, onPilotThrottle, onPilotBrake, onPilotAltitude, onPilotDraw, onPilotReset });
    this._bindNudgeControls({ onNudgeStart, onNudgeRepeat, onNudgeEnd, onNudgeStep });

    this._applyPanelVisibility();

    // 도구함 자동 접기 — [data-collapse="true"] 인 버튼을 누르면 캔버스를 넓게 보이게 접는다
    if (this.toolDrawer && typeof this.toolDrawer.addEventListener === "function") {
      this.toolDrawer.addEventListener("click", (event) => {
        const target = event && event.target;
        if (!target || typeof target.closest !== "function") return;
        const trigger = target.closest("[data-collapse='true']");
        if (trigger) this.closeDrawer();
      });
    }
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

    this._bind(this.tabPaint, () => {
      this._createToolsOpen = true;
      this._createScope = "all";
      this._handleDockClick(EDIT_MODES.PAINT, onSelectEditMode);
    });
    this._bind(this.tabZone, () => {
      this._createToolsOpen = false;
      this._createScope = "all";
      this._handleDockClick(EDIT_MODES.ZONE, onSelectEditMode);
    });
    this._bind(this.tabEntity, () => {
      this._createToolsOpen = false;
      this._createScope = "all";
      this._handleDockClick(EDIT_MODES.ENTITY, onSelectEditMode);
    });
    this._bind(this.tabAnchor, () => {
      this._createToolsOpen = false;
      this._createScope = "all";
      this._handleDockClick(EDIT_MODES.ANCHOR, onSelectEditMode);
    });
    this._bind(this.tabScene, () => {
      this._createToolsOpen = false;
      this._createScope = "all";
      this._handleDockClick(EDIT_MODES.SCENE, onSelectEditMode);
    });
    // 0.37.0 — 권한·감사 탭: 엔진 편집 모드는 그대로 두고 도크 패널만 연다
    this._bind(this.tabSecurity, () => {
      this._createToolsOpen = false;
      this._createScope = "all";
      const mode = GOVERNANCE_CONFIG.tabMode;
      if (this._drawerEnabled) {
        const alreadyOpen = this._editMode === mode && !this._collapsed;
        if (alreadyOpen) {
          this.closeDrawer();
          return;
        }
        this.setEditMode(mode);
        this.openDrawer(mode);
      } else {
        this.setEditMode(mode);
      }
    });
    // 0.35.0 — AI 명령 탭: 엔진 편집 모드는 그대로 두고 콘솔 도크에서 AI 패널만 연다
    this._bind(this.tabAI, () => {
      this._createToolsOpen = false;
      this._createScope = "all";
      const mode = AI_COMMAND_CONFIG.tabMode;
      if (this._drawerEnabled) {
        const alreadyOpen = this._editMode === mode && !this._collapsed;
        if (alreadyOpen) {
          this.closeDrawer();
          return;
        }
        this.setEditMode(mode);
        this.openDrawer(mode);
      } else {
        this.setEditMode(mode);
      }
    });
    // 0.45.0 — 체험 리포트 탭: 엔진 편집 모드는 그대로 두고 콘솔 도크에서 리포트 패널만 연다
    this._bind(this.tabTelemetry, () => {
      this._createToolsOpen = false;
      this._createScope = "all";
      const mode = TELEMETRY_CONFIG.tabMode;
      if (this._drawerEnabled) {
        const alreadyOpen = this._editMode === mode && !this._collapsed;
        if (alreadyOpen) {
          this.closeDrawer();
          return;
        }
        this.setEditMode(mode);
        this.openDrawer(mode);
      } else {
        this.setEditMode(mode);
      }
    });
    // 0.45.0 — 현장 5분 셋업 마법사 탭: 엔진 편집 모드는 그대로 두고 콘솔 도크에서 셋업 패널만 연다
    this._bind(this.tabSetup, () => {
      this._createToolsOpen = false;
      this._createScope = "all";
      const mode = SETUP_WIZARD_CONFIG.tabMode;
      if (this._drawerEnabled) {
        const alreadyOpen = this._editMode === mode && !this._collapsed;
        if (alreadyOpen) {
          this.closeDrawer();
          return;
        }
        this.setEditMode(mode);
        this.openDrawer(mode);
      } else {
        this.setEditMode(mode);
      }
    });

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
    this._bind(this.btnEntityHideAll, () => onToggleAllEntitiesHidden && onToggleAllEntitiesHidden());
    this._bind(this.btnEntityPolicy, () => onCycleCollisionPolicy && onCycleCollisionPolicy());
    this._bind(this.btnGeoFine, () => onToggleGeoFineStep && onToggleGeoFineStep());
    this._bind(this.btnSafeMode, () => onToggleSafeMode && onToggleSafeMode());
    this._bind(this.btnTrimStrokes, () => onTrimStrokes && onTrimStrokes());
    this._bind(this.btnChainAdd, () => onChainAdd && onChainAdd());
    this._bind(this.btnChainAddEntity, () => onChainAdd && onChainAdd());
    this._bind(this.btnChainClear, () => onChainClear && onChainClear());
    this._bind(this.btnGridSnap, () => onGridSnap && onGridSnap());
    this._bind(this.btnSceneQr, () => onSceneQr && onSceneQr());
    this._bind(this.btnHubModeViewer, () => this._selectHubMode(PLATFORM_MODES.VIEWER));
    this._bind(this.btnHubModeAdmin, () => this._selectHubMode(PLATFORM_MODES.ADMIN));
    this._bind(this.btnHubPreview, () => {
      if (onHubPreview) onHubPreview(false, this._hubMode);
      this.hideHub();
    });
    this._bind(this.btnHubAr, () => {
      if (onHubPreview) onHubPreview(true, this._hubMode);
      this.hideHub();
    });
    this._bind(this.btnHubClose, () => this.hideHub());
    for (const btn of this.hubTemplateButtons) {
      this._bind(btn, () => {
        // 템플릿은 관리자·설계자·기술자 모드(공간 관리 콘솔)의 제작 도구다
        if (this._hubMode !== PLATFORM_MODES.ADMIN) {
          this._hubMode = PLATFORM_MODES.ADMIN;
          this._applyHubMode();
          if (this._onSelectPlatformMode) this._onSelectPlatformMode(PLATFORM_MODES.ADMIN);
        }
        if (onHubTemplate) onHubTemplate(btn.dataset.hubTemplate);
        this.hideHub();
      });
    }
    // 0.29.0 — 일반 사용자 뷰 / 관리 콘솔 전환·필터 바인딩
    this._bind(this.btnPlatformSwitch, () => this.showHub(this._platformMode));
    this._bind(this.btnViewerSwitch, () => this.showHub(this._platformMode));
    this._bind(this.btnViewerAll, () => onResetViewerCategories && onResetViewerCategories());
    for (const btn of this.viewerCategoryButtons) {
      this._bind(btn, () => onToggleViewerCategory && onToggleViewerCategory(btn.dataset.viewerCategory));
    }
    for (const btn of this.viewerLayerButtons) {
      this._bind(btn, () => onToggleViewerLayer && onToggleViewerLayer(btn.dataset.viewerLayer));
    }
    this._bind(this.btnViewerInfoClose, () => onViewerCloseInfo && onViewerCloseInfo());
    this._bind(this.btnViewerSample, () => onViewerSample && onViewerSample());
    this._bind(this.btnViewerFilterToggle, () => this._toggleViewerFilters());
    this._bind(this.btnViewerList, () => this._toggleViewerList());
    this._bind(this.btnPeekViewer, () => onSelectPlatformMode && onSelectPlatformMode(PLATFORM_MODES.VIEWER));
    this._bind(this.btnGizmoSnapFine, () => onToggleGizmoFineSnap && onToggleGizmoFineSnap());
    for (const btn of this.entityHideCategoryButtons) {
      this._bind(btn, () => onToggleCategoryHidden && onToggleCategoryHidden(btn.dataset.entityHideCategory));
    }
    this._bind(this.btnCopyDiagnostics, () => onCopyDiagnostics && onCopyDiagnostics());
    this._bind(this.btnViewerStartAr, () => onStartAR && onStartAR());
    this._bind(this.btnViewerPreview, () => onStartPreview && onStartPreview());
    this._bind(this.btnViewerStop, () => onStop && onStop());
    // 관리 콘솔 — 제작 하위 도구 · 개체 카테고리 레이어 · 충돌 정책
    this._bind(this.btnConsoleCreate, () => this._toggleCreateTools());
    this._bind(this.btnCreateModel, () => this._openCreateTool("model", onSelectEditMode));
    this._bind(this.btnCreateText, () => this._openCreateTool("text", onSelectEditMode));
    for (const btn of this.entityCategoryButtons) {
      this._bind(btn, () => onSetEntityCategory && onSetEntityCategory(btn.dataset.entityCategory));
    }
    this._bind(this.btnPolicyCollision, () => onCycleCollisionPolicy && onCycleCollisionPolicy());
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
    // 0.29.0 — 일반 사용자 뷰 상태줄은 자기 문구를 따로 기억한다
    if (this.viewerStatusEl && message && this.viewerStatusEl.textContent !== message) {
      this.viewerStatusEl.textContent = message;
    }
    if (this.viewerModeLabel && modeText) {
      const text = `👀 일반 사용자 · ${modeText}`;
      if (this.viewerModeLabel.textContent !== text) this.viewerModeLabel.textContent = text;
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

  /** 0.31.0 — 일반 사용자 뷰: 카테고리·레이어 필터 줄을 접어 화면을 넓게 (한 손 조작) */
  _toggleViewerFilters(force = undefined) {
    this._viewerFiltersCollapsed = force === undefined ? !this._viewerFiltersCollapsed : Boolean(force);
    this._applyViewerFiltersCollapse();
    return this._viewerFiltersCollapsed;
  }

  _applyViewerFiltersCollapse() {
    const collapsed = Boolean(this._viewerFiltersCollapsed);
    this._setHidden(this.viewerFilters, collapsed);
    if (this.btnViewerFilterToggle) {
      const text = collapsed ? "⌄ 필터 펼치기" : "⌃ 필터 접기";
      if (this.btnViewerFilterToggle.textContent !== text) this.btnViewerFilterToggle.textContent = text;
      if (this.btnViewerFilterToggle.classList) this.btnViewerFilterToggle.classList.toggle("active", collapsed);
      if (this.btnViewerFilterToggle.setAttribute) {
        this.btnViewerFilterToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
      }
    }
  }

  /** 0.32.0 — 뷰어 콘텐츠 목록 펼치기/접기 */
  _toggleViewerList(force = undefined) {
    this._viewerListOpen = force === undefined ? !this._viewerListOpen : Boolean(force);
    this._applyViewerListVisibility();
    return this._viewerListOpen;
  }

  _applyViewerListVisibility() {
    const open = Boolean(this._viewerListOpen);
    this._setHidden(this.viewerList, !open);
    if (this.btnViewerList) {
      const text = open ? "☰ 목록 닫기" : "☰ 목록";
      if (this.btnViewerList.textContent !== text) this.btnViewerList.textContent = text;
      if (this.btnViewerList.classList) this.btnViewerList.classList.toggle("active", open);
      if (this.btnViewerList.setAttribute) {
        this.btnViewerList.setAttribute("aria-expanded", open ? "true" : "false");
      }
    }
  }

  /** 뷰어 콘텐츠 목록 — 지금 보이는 개체를 한 줄씩, 누르면 그 콘텐츠를 연다 */
  renderViewerList(list = []) {
    const items = Array.isArray(list) ? list : [];
    if (this.viewerListCount) {
      const text = `${items.length}개`;
      if (this.viewerListCount.textContent !== text) this.viewerListCount.textContent = text;
    }
    const signature = JSON.stringify(items.map((item) => `${item.id}:${item.label}:${item.focused ? 1 : 0}`));
    if (signature === this._lastViewerListSig) return;
    this._lastViewerListSig = signature;
    if (!this.viewerListItems) return;
    if (typeof document === "undefined" || typeof document.createElement !== "function") return;
    if (Array.isArray(this.viewerListItems.children)) {
      while (this.viewerListItems.children.length > 0 && typeof this.viewerListItems.removeChild === "function") {
        this.viewerListItems.removeChild(this.viewerListItems.children[0]);
      }
    } else {
      while (this.viewerListItems.firstChild && typeof this.viewerListItems.removeChild === "function") {
        this.viewerListItems.removeChild(this.viewerListItems.firstChild);
      }
    }
    for (const item of items) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = `outline-row viewer-list-row${item.focused ? " active" : ""}`;
      row.dataset.viewerListId = item.id;
      row.textContent = `${item.categoryIcon || "🎨"} ${item.label || item.id}${item.hasTrigger ? " ⚡" : ""}`;
      row.title = `${item.categoryLabel || "아트"} · ${item.label || item.id}${item.hasTrigger ? " · 반응하는 콘텐츠" : ""}`;
      if (typeof row.addEventListener === "function") {
        row.addEventListener("click", () => this._onViewerSelect && this._onViewerSelect(item.id));
      }
      this.viewerListItems.appendChild(row);
    }
  }

  // ===================== 도구함(Drawer) 0.23.0 =====================

  static DRAWER_TITLES = {
    [EDIT_MODES.PAINT]: "그리기 도구",
    [EDIT_MODES.ENTITY]: "3D 모델·배치 · 기즈모",
    [EDIT_MODES.ZONE]: "구역·동작",
    [EDIT_MODES.SCENE]: "장면·공유",
    [EDIT_MODES.ANCHOR]: "설정·기준점",
    [AI_COMMAND_CONFIG.tabMode]: "AI 명령",
    [GOVERNANCE_CONFIG.tabMode]: "권한·감사",
    [TELEMETRY_CONFIG.tabMode]: "체험 리포트",
    [SETUP_WIZARD_CONFIG.tabMode]: "현장 5분 셋업",
  };

  /** 도구함을 연다 — 같은 탭을 다시 누르면 접힌다(도크 버튼이 호출) */
  openDrawer(mode = null) {
    const target = mode || this._editMode || EDIT_MODES.PAINT;
    this._drawerMode = target;
    this._collapsed = false;
    // 0.28.0 보완 — 도구함을 열면 선택 패널을 잠시 감춰 둘이 겹치지 않게 한다(닫으면 다시 보여 준다)
    if (this.contextPanel) this._setHidden(this.contextPanel, true);
    this._applyPanelVisibility();
    if (this.btnUiCollapse) {
      this.btnUiCollapse.textContent = "접기";
      if (this.btnUiCollapse.classList) this.btnUiCollapse.classList.remove("active");
    }
    if (this.drawerTitle) {
      this.drawerTitle.textContent = HudController.DRAWER_TITLES[target] || "도구";
    }
    // 0.45.0 — 패널을 새로 열 때 이전 패널의 스크롤 위치가 남아 첫 줄이 가려지지 않게 맨 위로 돌린다
    if (this.drawerBody) this.drawerBody.scrollTop = 0;
    return true;
  }

  closeDrawer() {
    this._collapsed = true;
    this._applyPanelVisibility();
    if (this.btnUiCollapse) {
      this.btnUiCollapse.textContent = "펼치기";
      if (this.btnUiCollapse.classList) this.btnUiCollapse.classList.add("active");
    }
    // 도구함을 접으면 마지막 선택 패널을 다시 보여 준다(아직 선택이 살아 있으면)
    if (this.contextPanel && this._lastSelection && this._lastSelection.kind && this._editMode !== EDIT_MODES.PAINT) {
      this.renderSelection(this._lastSelection, this._lastNudge);
    }
    return true;
  }

  /** 도크 버튼 — 열려 있으면 접고, 아니면 그 탭의 도구함을 연다 */
  _handleDockClick(mode, onSelectEditMode) {
    if (this._drawerEnabled) {
      const alreadyOpen = this._editMode === mode && !this._collapsed;
      if (alreadyOpen) {
        this.closeDrawer();
        return;
      }
      this.setEditMode(mode);
      this.openDrawer(mode);
    }
    if (onSelectEditMode) onSelectEditMode(mode);
  }

  /** 꾹 누르기 진행 링 — 누르는 지점에 원형으로 채워진다 */
  showLongPressRing({ visible = false, progress = 0, x = 0, y = 0, recognized = false } = {}) {
    if (recognized) {
      // 꾹 눌러 인식했으면 도구함을 접어 캔버스와 수정 패널만 남긴다
      if (this._drawerEnabled) this.closeDrawer();
      return;
    }
    if (!this.longPressRing) return;
    this.longPressRing.hidden = !visible;
    if (!visible) return;
    if (this.longPressRing.style) {
      this.longPressRing.style.left = `${Math.round(x)}px`;
      this.longPressRing.style.top = `${Math.round(y)}px`;
    }
    if (this.longPressFill && this.longPressFill.style) {
      const deg = Math.max(0, Math.min(1, progress)) * 360;
      this.longPressFill.style.background = `conic-gradient(#5ce1e6 ${deg}deg, rgba(255,255,255,0.16) ${deg}deg)`;
    }
  }

  /** 컨텍스트 패널 — 꾹 눌러 인식한 대상의 이름·위치·크기·동작 (0.43.0: 방향키 패드 포함) */
  renderSelection(selection = null, nudge = undefined) {
    const panel = this.contextPanel;
    if (nudge !== undefined) this._lastNudge = nudge;
    if (!panel) return;
    this._lastSelection = selection && selection.kind ? { ...selection } : null;
    const has = Boolean(selection && selection.kind);
    // 그리기(도구함) 모드에서는 캔버스를 넓게 쓰도록 선택 패널을 감춘다 — 단, 인식한 '선'은 예외
    const showInPaint = Boolean(selection && selection.kind === "stroke");
    const visible = has && (this._editMode !== EDIT_MODES.PAINT || showInPaint);
    // 한 번에 하나만 — 도구함이 열려 있는 동안에는 선택 패널을 잠시 감춰 둘 뿐,
    // 상태가 갱신될 때마다 도구함을 닫지 않는다(0.29.0 — 선택 개체의 카테고리·정책을 도구함에서 다룰 수 있게)
    if (visible && this._drawerEnabled && !this._collapsed) {
      panel.hidden = true;
      return;
    }
    panel.hidden = !visible;
    if (!visible) return;
    const isEntity = selection.kind === "entity";
    const isZone = selection.kind === "zone";
    const isStroke = selection.kind === "stroke";
    if (this.contextTitle) {
      this.contextTitle.textContent = `${selection.kindLabel || "선택"} · ${selection.label || ""}`;
    }
    if (this.contextMeta) {
      const parts = [];
      parts.push(`회전 X${selection.rotation?.x || 0}° Y${selection.rotation?.y || 0}° Z${selection.rotation?.z || 0}°`);
      if (isEntity) {
        if (selection.motion) parts.push(selection.motion);
        if (selection.trigger) parts.push(selection.trigger);
        if (selection.hidden) parts.push("숨김");
        if (selection.modelName) parts.push(`모델 ${selection.modelName}`);
        if (selection.modelEditSummary) parts.push(selection.modelEditSummary);
      }
      if (isZone) parts.push(selection.zoneLocked ? "잠김/읽기 전용" : "편집 가능");
      if (isStroke) parts.push("선택한 선 — 지우기만 가능합니다");
      this.contextMeta.textContent = parts.join(" · ");
    }
    if (this.contextNameInput) {
      const focused = typeof document !== "undefined" && document.activeElement === this.contextNameInput;
      const canRename = isZone || (isEntity && selection.kindLabel && (selection.kindLabel === "배너" || selection.kindLabel === "스티커"));
      this.contextNameInput.disabled = !canRename;
      if (!focused) this.contextNameInput.value = selection.label || "";
    }
    for (const axis of ["x", "y", "z"]) {
      const index = axis === "x" ? 0 : axis === "y" ? 1 : 2;
      const posInput = this.contextPosInputs[axis];
      if (posInput) {
        posInput.disabled = !selection.editable;
        const focused = typeof document !== "undefined" && document.activeElement === posInput;
        if (!focused && Number.isFinite(selection.position?.[index])) {
          posInput.value = selection.position[index].toFixed(2);
        }
      }
      const sizeInput = this.contextSizeInputs[axis];
      if (sizeInput) {
        sizeInput.disabled = !isEntity || !selection.editable;
        const focused = typeof document !== "undefined" && document.activeElement === sizeInput;
        if (!focused && Number.isFinite(selection.size?.[index])) {
          sizeInput.value = selection.size[index].toFixed(2);
        }
      }
    }
    for (const el of [this.btnGizmoMove, this.btnGizmoRotate, this.btnGizmoScale, this.btnGizmoSnap, this.btnDropFloor, this.btnResetPivot]) {
      this._setHidden(el, !isEntity);
    }
    // 0.43.0 — 선택 개체가 있을 때만 방향키 패드(권한·소유권으로 막히면 비활성 + 까닭)
    this._renderNudgePad(selection, isEntity, this._lastNudge);
    this._setHidden(this.btnContextDuplicate, !isEntity);
    this._setHidden(this.btnContextDelete, !isEntity && !isZone);
    this._setHidden(this.btnDeleteStroke, !isStroke);
    // 0.24.0 — 선택한 대상이 3D 모델일 때만 재질·파츠·컷 그룹을 보인다
    const modelSelected = Boolean(isEntity && selection.isModel);
    this._setHidden(this.contextModelEdit, !modelSelected);
    if (modelSelected) {
      if (this.btnModelStyle) this.btnModelStyle.textContent = `재질: ${selection.modelStyle || "원본"}`;
      for (const btn of this.modelTintButtons) {
        if (btn.classList) btn.classList.toggle("active", Boolean(selection.tint && btn.dataset.modelTint === selection.tint));
      }
      if (this.contextPartLabel) this.contextPartLabel.textContent = selection.modelPartsSummary || "파츠 1/1";
      if (this.btnPartHide) this.btnPartHide.textContent = selection.partHidden ? "파츠 보이기" : "파츠 숨김";
      if (this.btnPartHide) this.btnPartHide.disabled = !selection.partCount || selection.partCount <= 1;
      if (this.btnPartDetach) this.btnPartDetach.disabled = !selection.partCount || selection.partCount <= 1;
      if (this.btnModelClip) this.btnModelClip.textContent = selection.clipEnabled ? "컷 끄기" : "컷 켜기";
      if (this.btnModelClip && this.btnModelClip.classList) this.btnModelClip.classList.toggle("active", Boolean(selection.clipEnabled));
      if (this.btnClipAxis) this.btnClipAxis.textContent = `축 ${(selection.clipAxis || "y").toUpperCase()}`;
      if (this.btnClipFlip && this.btnClipFlip.classList) this.btnClipFlip.classList.toggle("active", Boolean(selection.clipFlip));
    }
  }

  /** 파일럿 조종 UI — 스틱(방향)·스로틀(속도) 미세 드래그 */
  _bindPilotControls({ onPilotSteer, onPilotThrottle, onPilotBrake, onPilotAltitude, onPilotDraw, onPilotReset } = {}) {
    const stick = this.pilotStick;
    if (stick && typeof stick.addEventListener === "function") {
      const applyFromEvent = (event) => {
        const rect = typeof stick.getBoundingClientRect === "function" ? stick.getBoundingClientRect() : null;
        if (!rect || !rect.width || !rect.height) return;
        const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const y = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
        const cx = Math.max(-1, Math.min(1, x));
        const cy = Math.max(-1, Math.min(1, y));
        if (this.pilotKnob && this.pilotKnob.style) {
          this.pilotKnob.style.transform = `translate(${cx * 32}px, ${-cy * 32}px)`;
        }
        if (onPilotSteer) onPilotSteer(cx, cy);
      };
      stick.addEventListener("pointerdown", (event) => {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        applyFromEvent(event);
        this._pilotStickActive = true;
      });
      if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
        window.addEventListener("pointermove", (event) => {
          if (!this._pilotStickActive) return;
          applyFromEvent(event);
        });
        const release = () => {
          if (!this._pilotStickActive) return;
          this._pilotStickActive = false;
          if (this.pilotKnob && this.pilotKnob.style) this.pilotKnob.style.transform = "translate(0px, 0px)";
          if (onPilotSteer) onPilotSteer(0, 0);
        };
        window.addEventListener("pointerup", release);
        window.addEventListener("pointercancel", release);
      }
    }

    const throttle = this.pilotThrottle;
    if (throttle && typeof throttle.addEventListener === "function") {
      const applyThrottle = (event) => {
        const rect = typeof throttle.getBoundingClientRect === "function" ? throttle.getBoundingClientRect() : null;
        if (!rect || !rect.height) return;
        const ratio = 1 - (event.clientY - rect.top) / rect.height;
        const value = Math.max(0, Math.min(1, ratio * 1.15 - 0.075));
        if (this.pilotThrottleKnob && this.pilotThrottleKnob.style) {
          this.pilotThrottleKnob.style.bottom = `${Math.round(value * 100)}%`;
        }
        if (onPilotThrottle) onPilotThrottle(value);
      };
      throttle.addEventListener("pointerdown", (event) => {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        this._pilotThrottleActive = true;
        applyThrottle(event);
      });
      if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
        window.addEventListener("pointermove", (event) => {
          if (!this._pilotThrottleActive) return;
          applyThrottle(event);
        });
        const releaseThrottle = () => {
          this._pilotThrottleActive = false;
        };
        window.addEventListener("pointerup", releaseThrottle);
        window.addEventListener("pointercancel", releaseThrottle);
      }
    }

    if (this.btnPilotBrake && typeof this.btnPilotBrake.addEventListener === "function") {
      this.btnPilotBrake.addEventListener("pointerdown", (event) => {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        if (onPilotBrake) onPilotBrake(true);
      });
      const release = () => onPilotBrake && onPilotBrake(false);
      this.btnPilotBrake.addEventListener("pointerup", release);
      this.btnPilotBrake.addEventListener("pointerleave", release);
      this.btnPilotBrake.addEventListener("pointercancel", release);
    }
    this._bind(this.btnPilotDraw, () => onPilotDraw && onPilotDraw());
    this._bind(this.btnPilotUp, () => onPilotAltitude && onPilotAltitude(1));
    this._bind(this.btnPilotDown, () => onPilotAltitude && onPilotAltitude(-1));
    this._bind(this.btnPilotReset, () => onPilotReset && onPilotReset());
  }

  /**
   * 0.43.0 — 방향키(D-pad) 배선: 누르면 한 번(또는 꾹 누르면 연속) 이동, 손을 떼거나 취소하면 즉시 정지.
   * 한 번의 누름(pointerdown~pointerup)을 컨트롤러의 버스트(begin/end)로 묶어 이력은 한 단계만 남는다.
   */
  _bindNudgeControls({ onNudgeStart, onNudgeRepeat, onNudgeEnd, onNudgeStep } = {}) {
    const release = () => {
      const hold = this._nudgeHold;
      if (!hold) return;
      this._nudgeHold = null;
      if (hold.delayTimer !== null) clearTimeout(hold.delayTimer);
      if (hold.repeatTimer !== null) clearInterval(hold.repeatTimer);
      if (onNudgeEnd) onNudgeEnd();
    };
    this._releaseNudgeHold = release;
    for (const { el, direction } of this.nudgeButtons || []) {
      if (!el || typeof el.addEventListener !== "function") continue;
      el.addEventListener("pointerdown", (event) => {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        if (el.disabled) return;
        release();
        if (onNudgeStart) onNudgeStart(direction);
        const hold = { direction, pointerId: event ? event.pointerId : null, delayTimer: null, repeatTimer: null };
        this._nudgeHold = hold;
        if (typeof setTimeout === "function") {
          hold.delayTimer = setTimeout(() => {
            if (this._nudgeHold !== hold) return;
            hold.delayTimer = null;
            if (onNudgeRepeat) onNudgeRepeat(direction);
            if (typeof setInterval === "function") {
              hold.repeatTimer = setInterval(() => {
                if (this._nudgeHold !== hold) return;
                if (onNudgeRepeat) onNudgeRepeat(direction);
              }, NUDGE_CONFIG.repeatIntervalMs);
            }
          }, NUDGE_CONFIG.repeatDelayMs);
        }
      });
    }
    for (const { el, meters } of this.nudgeStepButtons || []) {
      this._bind(el, () => onNudgeStep && onNudgeStep(meters));
    }
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("pointerup", release);
      window.addEventListener("pointercancel", release);
      window.addEventListener("blur", release);
    }
  }

  /** 방향키 패드 상태 — 선택 개체가 있을 때만 보이고, 권한·소유권으로 막히면 비활성 + 까닭을 적는다 */
  _renderNudgePad(selection, isEntity, nudge = null) {
    const pad = this.nudgePad;
    if (!pad) return;
    const show = Boolean(isEntity);
    this._setHidden(pad, !show);
    if (!show) return;
    const info = nudge || {
      step: NUDGE_CONFIG.defaultStepMeters,
      enabled: Boolean(selection && selection.editable),
      reason: "",
    };
    const allowed = Boolean(info.enabled) && !(selection && selection.editable === false);
    const step = Number(info.step) > 0 ? Number(info.step) : NUDGE_CONFIG.defaultStepMeters;
    for (const { el } of this.nudgeButtons || []) this._setDisabled(el, !allowed);
    for (const { el, meters } of this.nudgeStepButtons || []) {
      this._setActive(el, Math.abs(meters - step) < 1e-6);
    }
    if (this.nudgeSummary) {
      const label = (NUDGE_CONFIG.steps.find((item) => Math.abs(item.meters - step) < 1e-6) || {}).label || `${step}m`;
      const text = `카메라 기준 · 보폭 ${step}m (${label.replace(`${step}m`, "").trim() || label})`;
      if (this.nudgeSummary.textContent !== text) this.nudgeSummary.textContent = text;
    }
    if (this.nudgeNote) {
      const reason = allowed ? "" : info.reason || "이 개체는 지금 방향키로 옮길 수 없습니다.";
      this._setHidden(this.nudgeNote, !reason);
      if (reason && this.nudgeNote.textContent !== reason) this.nudgeNote.textContent = reason;
    }
  }

  _applyPanelVisibility() {
    const mode = this._editMode || EDIT_MODES.PAINT;
    const panels = {
      [EDIT_MODES.PAINT]: this.groupPaint,
      [EDIT_MODES.ZONE]: this.groupZone,
      [EDIT_MODES.ENTITY]: this.groupEntity,
      [EDIT_MODES.ANCHOR]: this.groupAnchor,
      [EDIT_MODES.SCENE]: this.groupScene,
      [AI_COMMAND_CONFIG.tabMode]: this.groupAI,
      [GOVERNANCE_CONFIG.tabMode]: this.groupSecurity,
      [TELEMETRY_CONFIG.tabMode]: this.groupTelemetry,
      [SETUP_WIZARD_CONFIG.tabMode]: this.groupSetup,
    };
    for (const [key, panel] of Object.entries(panels)) {
      this._setHidden(panel, this._collapsed || key !== mode);
    }
    if (this.toolDrawer) this._setHidden(this.toolDrawer, this._collapsed);
    this._applyCreateTools();
  }

  setEditMode(editMode, { fromState = false } = {}) {
    // 0.35.0 — AI 명령 탭을 보는 중에는 상태 갱신이 활성 탭을 빼앗지 않는다(엔진 editMode 만 기억)
    if (fromState && this._customTabActive) return;
    const isPaint = editMode === EDIT_MODES.PAINT;
    const isZone = editMode === EDIT_MODES.ZONE;
    const isEntity = editMode === EDIT_MODES.ENTITY;
    const isAnchor = editMode === EDIT_MODES.ANCHOR;
    const isScene = editMode === EDIT_MODES.SCENE;
    const isAI = editMode === AI_COMMAND_CONFIG.tabMode;
    const isSecurity = editMode === GOVERNANCE_CONFIG.tabMode;
    const isTelemetry = editMode === TELEMETRY_CONFIG.tabMode;
    const isSetup = editMode === SETUP_WIZARD_CONFIG.tabMode;
    this._aiTabActive = isAI;
    this._customTabActive = isAI || isSecurity || isTelemetry || isSetup;

    this._setActive(this.tabPaint, isPaint);
    this._setActive(this.tabZone, isZone);
    this._setActive(this.tabEntity, isEntity);
    this._setActive(this.tabAnchor, isAnchor);
    this._setActive(this.tabScene, isScene);
    this._setActive(this.tabAI, isAI);
    this._setActive(this.tabSecurity, isSecurity);
    this._setActive(this.tabTelemetry, isTelemetry);
    this._setActive(this.tabSetup, isSetup);

    const changed = this._editMode !== editMode;
    this._editMode = editMode;
    this._applyPanelVisibility();
    if (changed && this.drawerBody) this.drawerBody.scrollTop = 0;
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

  /** 시작 허브 — 역할(일반 사용자/관리자·설계자) 선택 카드 화면 (0.29.0) */
  showHub(mode = null) {
    this._hubMode = mode === PLATFORM_MODES.VIEWER || mode === PLATFORM_MODES.ADMIN ? mode : null;
    if (this.startHub) this.startHub.hidden = false;
    this._hubVisible = true;
    this._applyHubMode();
  }

  hideHub() {
    if (this.startHub) this.startHub.hidden = true;
    this._hubVisible = false;
  }

  get isHubVisible() {
    return Boolean(this._hubVisible);
  }

  get hubMode() {
    return this._hubMode;
  }

  /** 허브에서 역할 카드 선택 — 관리자·설계자·기술자 카드를 고르면 템플릿이 보인다 */
  _selectHubMode(mode) {
    const next = mode === PLATFORM_MODES.VIEWER ? PLATFORM_MODES.VIEWER : PLATFORM_MODES.ADMIN;
    this._hubMode = next;
    this._applyHubMode();
    if (this._onSelectPlatformMode) this._onSelectPlatformMode(next);
    return next;
  }

  _applyHubMode() {
    const mode = this._hubMode;
    if (this.startHub && this.startHub.classList) {
      this.startHub.classList.toggle("mode-viewer", mode === PLATFORM_MODES.VIEWER);
      this.startHub.classList.toggle("mode-admin", mode === PLATFORM_MODES.ADMIN);
    }
    this._setActive(this.btnHubModeViewer, mode === PLATFORM_MODES.VIEWER);
    this._setActive(this.btnHubModeAdmin, mode === PLATFORM_MODES.ADMIN);
    this._setHidden(this.hubTemplates, mode !== PLATFORM_MODES.ADMIN);
    if (this.hubNote) {
      const text =
        mode === PLATFORM_MODES.VIEWER
          ? "일반 사용자 모드 — 배치된 광고·안내·위젯·아트를 카테고리·레이어로 켜고 끄며 보고, 탭·시선·근접 반응을 느낄 수 있습니다."
          : mode === PLATFORM_MODES.ADMIN
            ? "관리자·설계자·기술자 모드 — 공간 관리 콘솔로 열립니다. 템플릿을 누르면 미리보기가 바로 열리고, 폰에서는 [AR로 시작]으로 현실 공간에 놓습니다."
            : "역할을 고르면 그 모드로 열립니다. 고르지 않고 시작하면 관리자·설계자·기술자 모드(공간 관리 콘솔)로 엽니다. 현장에서는 [🔐 권한·감사] 탭에서 역할(편집자 / 관리자 / 현장 기술자)을 고르고 PIN 잠금을 걸 수 있습니다.";
      if (text !== this._lastHubNote) {
        this.hubNote.textContent = text;
        this._lastHubNote = text;
      }
    }
  }

  // ===================== 관리 콘솔 — 제작 도구 하위 바 (0.29.0) =====================

  _toggleCreateTools() {
    this._createToolsOpen = !this._createToolsOpen;
    if (this._createToolsOpen && this._collapsed) {
      const target = this._editMode === EDIT_MODES.ENTITY ? EDIT_MODES.ENTITY : EDIT_MODES.PAINT;
      this.openDrawer(target);
    }
    this._applyCreateTools();
    return this._createToolsOpen;
  }

  /** 제작 하위 도구 — 페인팅·스케치(paint) / 3D 모델 편집(model) / 텍스트·포스터·위젯(text) */
  _openCreateTool(tool, onSelectEditMode) {
    this._createToolsOpen = true;
    if (tool === "paint") {
      this._createScope = "all";
      this.setEditMode(EDIT_MODES.PAINT);
      this.openDrawer(EDIT_MODES.PAINT);
      if (onSelectEditMode) onSelectEditMode(EDIT_MODES.PAINT);
    } else {
      this._createScope = tool === "model" ? "model" : "text";
      this.setEditMode(EDIT_MODES.ENTITY);
      this.openDrawer(EDIT_MODES.ENTITY);
      if (onSelectEditMode) onSelectEditMode(EDIT_MODES.ENTITY);
    }
    this._applyCreateTools();
    return this._createScope;
  }

  _applyCreateTools() {
    const show = Boolean(this.createTools && this._createToolsOpen && !this._collapsed);
    this._setHidden(this.createTools, !show);
    const creating =
      this._editMode === EDIT_MODES.PAINT ||
      (this._editMode === EDIT_MODES.ENTITY && (this._createScope === "model" || this._createScope === "text"));
    this._setActive(this.btnConsoleCreate, Boolean(creating || this._createToolsOpen));
    this._setActive(this.btnEditPaint, this._editMode === EDIT_MODES.PAINT);
    this._setActive(this.btnCreateModel, this._editMode === EDIT_MODES.ENTITY && this._createScope === "model");
    this._setActive(this.btnCreateText, this._editMode === EDIT_MODES.ENTITY && this._createScope === "text");
    if (this.toolDrawer && this.toolDrawer.dataset) {
      this.toolDrawer.dataset.createScope = this._editMode === EDIT_MODES.ENTITY ? this._createScope || "all" : "all";
    }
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

  // ===================== 0.44.0 — QR·마커 현장 고정(마커 앵커) UI =====================

  _initMarkerControls(callbacks = {}) {
    this.markerSummaryEl = document.getElementById("marker-summary");
    this.markerLabelInput = document.getElementById("marker-label-input");
    this.markerZoneSelect = document.getElementById("marker-zone-select");
    this.markerListEl = document.getElementById("marker-list");
    this.btnMarkerAdd = document.getElementById("btn-marker-add");
    this.btnMarkerDelete = document.getElementById("btn-marker-delete");
    this.markerSizeLabel = document.getElementById("marker-size-label");
    this.markerYawLabel = document.getElementById("marker-yaw-label");
    this.btnMarkerSizeMinus = document.getElementById("btn-marker-size-minus");
    this.btnMarkerSizePlus = document.getElementById("btn-marker-size-plus");
    this.btnMarkerYawMinus = document.getElementById("btn-marker-yaw-minus");
    this.btnMarkerYawPlus = document.getElementById("btn-marker-yaw-plus");
    this.markerOffsetButtons = [
      { el: document.getElementById("btn-marker-x-minus"), axis: "x", sign: -1 },
      { el: document.getElementById("btn-marker-x-plus"), axis: "x", sign: 1 },
      { el: document.getElementById("btn-marker-y-minus"), axis: "y", sign: -1 },
      { el: document.getElementById("btn-marker-y-plus"), axis: "y", sign: 1 },
      { el: document.getElementById("btn-marker-z-minus"), axis: "z", sign: -1 },
      { el: document.getElementById("btn-marker-z-plus"), axis: "z", sign: 1 },
    ].filter((entry) => Boolean(entry.el));
    this.btnMarkerOffsetReset = document.getElementById("btn-marker-offset-reset");
    this.markerCodeInput = document.getElementById("marker-code-input");
    this.btnMarkerCodeApply = document.getElementById("btn-marker-code-apply");
    this.btnMarkerSimulate = document.getElementById("btn-marker-simulate");
    this.btnMarkerScan = document.getElementById("btn-marker-scan");
    this.btnMarkerClearApply = document.getElementById("btn-marker-clear-apply");
    this.markerHealthEl = document.getElementById("marker-health");
    this.markerTransformEl = document.getElementById("marker-transform");
    this.markerQrTitleEl = document.getElementById("marker-qr-title");
    this.markerQrMetaEl = document.getElementById("marker-qr-meta");
    this.markerQrBox = document.getElementById("marker-qr-box");
    this.markerQrImage = document.getElementById("marker-qr-image");
    this.btnMarkerQrPng = document.getElementById("btn-marker-qr-png");
    this.btnMarkerQrSvg = document.getElementById("btn-marker-qr-svg");
    this.markerScanBox = document.getElementById("marker-scan-box");
    this.markerScanVideo = document.getElementById("marker-scan-video");
    this.btnMarkerScanStop = document.getElementById("btn-marker-scan-stop");
    this.btnViewerMarker = document.getElementById("btn-viewer-marker");
    this.markerSheet = document.getElementById("marker-sheet");
    this.markerSheetCurrent = document.getElementById("marker-sheet-current");
    this.markerSheetList = document.getElementById("marker-sheet-list");
    this.btnSheetMarkerScan = document.getElementById("btn-sheet-marker-scan");
    this.sheetMarkerCodeInput = document.getElementById("sheet-marker-code-input");
    this.btnSheetMarkerCodeApply = document.getElementById("btn-sheet-marker-code-apply");
    this.btnSheetMarkerClear = document.getElementById("btn-sheet-marker-clear");
    this.btnSheetMarkerClose = document.getElementById("btn-sheet-marker-close");
    this._onMarkerSelect = callbacks.onMarkerSelect || null;
    this._onMarkerSimulate = callbacks.onMarkerSimulate || null;
    this._markerQrCache = { key: "", qr: null };
    this._lastMarkerSelectedAnchor = null;
    this._lastMarkerSig = "";
    this._lastMarkerSelectedId = undefined;
    this._lastMarkerSheetSig = "";
    this._markerSheetOpen = false;

    this._bind(this.btnMarkerAdd, () => {
      const label = this.markerLabelInput ? String(this.markerLabelInput.value || "").trim() : "";
      const zoneId = this.markerZoneSelect ? String(this.markerZoneSelect.value || "") : "";
      if (callbacks.onMarkerAdd) callbacks.onMarkerAdd({ label, zoneId: zoneId || null });
      if (this.markerLabelInput) this.markerLabelInput.value = "";
    });
    this._bind(this.btnMarkerDelete, () => callbacks.onMarkerDelete && callbacks.onMarkerDelete());
    this._bind(this.btnMarkerSizeMinus, () => callbacks.onMarkerSize && callbacks.onMarkerSize(-1));
    this._bind(this.btnMarkerSizePlus, () => callbacks.onMarkerSize && callbacks.onMarkerSize(1));
    this._bind(this.btnMarkerYawMinus, () => callbacks.onMarkerYaw && callbacks.onMarkerYaw(-1));
    this._bind(this.btnMarkerYawPlus, () => callbacks.onMarkerYaw && callbacks.onMarkerYaw(1));
    for (const entry of this.markerOffsetButtons) {
      this._bind(entry.el, () => callbacks.onMarkerOffset && callbacks.onMarkerOffset(entry.axis, entry.sign));
    }
    this._bind(this.btnMarkerOffsetReset, () => callbacks.onMarkerOffsetReset && callbacks.onMarkerOffsetReset());
    if (this.markerZoneSelect && typeof this.markerZoneSelect.addEventListener === "function") {
      this.markerZoneSelect.addEventListener("change", () => {
        if (!callbacks.onMarkerZoneLink) return;
        const zoneId = this.markerZoneSelect ? String(this.markerZoneSelect.value || "") : "";
        callbacks.onMarkerZoneLink(zoneId || null);
      });
    }
    this._bind(this.btnMarkerCodeApply, () => {
      const text = this.markerCodeInput ? String(this.markerCodeInput.value || "") : "";
      if (callbacks.onMarkerCodeApply) callbacks.onMarkerCodeApply(text);
    });
    this._bind(this.btnMarkerSimulate, () => callbacks.onMarkerSimulate && callbacks.onMarkerSimulate());
    this._bind(this.btnMarkerScan, () => callbacks.onMarkerScan && callbacks.onMarkerScan());
    this._bind(this.btnMarkerScanStop, () => callbacks.onMarkerScan && callbacks.onMarkerScan());
    this._bind(this.btnMarkerClearApply, () => callbacks.onMarkerClearApply && callbacks.onMarkerClearApply());
    this._bind(this.btnMarkerQrSvg, () => this._saveMarkerQr("svg"));
    this._bind(this.btnMarkerQrPng, () => this._saveMarkerQr("png"));
    this._bind(this.btnViewerMarker, () => this._openMarkerSheet());
    this._bind(this.btnSheetMarkerClose, () => this._closeMarkerSheet());
    this._bind(this.btnSheetMarkerScan, () => callbacks.onMarkerScan && callbacks.onMarkerScan());
    this._bind(this.btnSheetMarkerClear, () => callbacks.onMarkerClearApply && callbacks.onMarkerClearApply());
    this._bind(this.btnSheetMarkerCodeApply, () => {
      const text = this.sheetMarkerCodeInput ? String(this.sheetMarkerCodeInput.value || "") : "";
      if (callbacks.onMarkerCodeApply) callbacks.onMarkerCodeApply(text);
    });
  }

  _openMarkerSheet() {
    this._markerSheetOpen = true;
    this._lastMarkerSheetSig = "";
    if (this.markerSheet) this._setHidden(this.markerSheet, false);
  }

  _closeMarkerSheet() {
    this._markerSheetOpen = false;
    if (this.markerSheet) this._setHidden(this.markerSheet, true);
  }

  /** 0.44.0 — 마커 앵커 영역 렌더: 요약·목록·조정 버튼·신뢰도·보정 상태·테스트용 QR 카드 + 뷰어 시트 */
  _renderMarkerSection(marker, isViewer = false) {
    if (!this.markerSummaryEl) return;
    if (this.markerScanBox) this._setHidden(this.markerScanBox, !(marker && marker.scanning));
    if (!marker) return;
    const anchors = Array.isArray(marker.anchors) ? marker.anchors : [];
    const sig = JSON.stringify([
      marker.count,
      marker.selectedId,
      marker.activeId,
      marker.canEdit,
      anchors.map((a) => [a.id, a.label, a.zoneId, a.physicalSizeM, a.yawDeg, a.worldOffset.x, a.worldOffset.y, a.worldOffset.z]),
      marker.zones,
      marker.healthList,
    ]);
    if (sig !== this._lastMarkerSig) {
      this._lastMarkerSig = sig;
      this.markerSummaryEl.textContent = marker.summary || "";
      this._renderMarkerZoneOptions(marker);
      this._renderMarkerList(marker);
    }
    const selected = marker.selectedAnchor || null;
    this._lastMarkerSelectedAnchor = selected;
    const canEdit = Boolean(marker.canEdit);
    const hasSelected = Boolean(selected);
    const hasActive = Boolean(marker.activeId);
    if (this._lastMarkerSelectedId !== marker.selectedId) {
      this._lastMarkerSelectedId = marker.selectedId;
      if (this.markerZoneSelect && typeof document !== "undefined" && document.activeElement !== this.markerZoneSelect) {
        this.markerZoneSelect.value = selected ? selected.zoneId || "" : "";
      }
    }
    this._setDisabled(this.btnMarkerAdd, !canEdit);
    this._setDisabled(this.btnMarkerDelete, !canEdit || !hasSelected);
    for (const btn of [this.btnMarkerSizeMinus, this.btnMarkerSizePlus, this.btnMarkerYawMinus, this.btnMarkerYawPlus, this.btnMarkerOffsetReset]) {
      this._setDisabled(btn, !canEdit || !hasSelected);
    }
    for (const entry of this.markerOffsetButtons || []) this._setDisabled(entry.el, !canEdit || !hasSelected);
    this._setDisabled(this.btnMarkerSimulate, !hasSelected || (!isViewer && !canEdit));
    this._setDisabled(this.btnMarkerClearApply, !hasActive);
    if (this.btnMarkerScan) {
      this._setDisabled(this.btnMarkerScan, !marker.scanSupported);
      this.btnMarkerScan.title = marker.scanSupported
        ? "카메라로 현장 QR 마커를 비춰 인식합니다"
        : "이 브라우저는 카메라 QR 인식(BarcodeDetector)을 지원하지 않습니다 — [테스트 마커 인식]이나 코드 직접 입력을 쓰세요";
      this.btnMarkerScan.textContent = marker.scanning ? "스캔 멈추기" : "QR 카메라 스캔";
    }
    if (this.markerSizeLabel) this.markerSizeLabel.textContent = selected ? `크기 ${formatMarkerSizeCm(selected.physicalSizeM)}` : "크기 —";
    if (this.markerYawLabel) this.markerYawLabel.textContent = selected ? `방향 ${selected.yawDeg}°` : "방향 —";
    if (this.markerHealthEl) {
      this.markerHealthEl.textContent = marker.healthDetail || "";
      if (this.markerHealthEl.classList) {
        this.markerHealthEl.classList.toggle("poor", marker.healthLevel === "poor");
        this.markerHealthEl.classList.toggle("good", marker.healthLevel === "good");
      }
    }
    if (this.markerTransformEl) this.markerTransformEl.textContent = marker.transformSummary || "마커 보정 상태 — 아직 적용 전";
    this._renderMarkerQrCard(marker);
    this._renderMarkerViewer(marker);
  }

  _renderMarkerZoneOptions(marker) {
    const select = this.markerZoneSelect;
    if (!select || typeof document === "undefined" || typeof document.createElement !== "function") return;
    // 자식 option 을 모두 비운 뒤 새로 만든다(FakeEl 배열·실제 DOM HTMLCollection 둘 다)
    while (select.children && select.children.length > 0 && typeof select.removeChild === "function") select.removeChild(select.children[0]);
    const current = this._lastMarkerSelectedAnchor ? this._lastMarkerSelectedAnchor.zoneId || "" : "";
    const addOption = (value, label) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      select.appendChild(option);
    };
    addOption("", "구역 연결 없음");
    for (const zone of marker.zones || []) addOption(zone.id, zone.label || zone.id);
    select.value = current;
  }

  _renderMarkerList(marker) {
    const container = this.markerListEl;
    if (!container || typeof document === "undefined" || typeof document.createElement !== "function") return;
    // 목록을 비우고 다시 그린다(FakeEl 배열·실제 DOM HTMLCollection 둘 다)
    while (container.children && container.children.length > 0 && typeof container.removeChild === "function") container.removeChild(container.children[0]);
    const list = marker.anchors || [];
    if (list.length === 0) {
      const empty = document.createElement("div");
      empty.className = "marker-empty";
      empty.textContent = "등록된 마커가 없습니다 — [＋ 마커 앵커 추가]로 현장 QR 마커를 등록하세요";
      container.appendChild(empty);
      return;
    }
    const zoneName = (zoneId) => {
      if (!zoneId) return "구역 없음";
      const zone = (marker.zones || []).find((z) => z.id === zoneId);
      return zone ? zone.label : zoneId;
    };
    for (const anchor of list) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = `marker-row${anchor.id === marker.selectedId ? " active" : ""}${anchor.id === marker.activeId ? " is-applied" : ""}`;
      row.dataset.markerId = anchor.id;
      const health = marker.healthList && marker.healthList[anchor.id];
      const status = anchor.id === marker.activeId ? "● 적용 중" : health && health.available ? `· ${health.label} ${health.score}점` : "";
      row.textContent = `${anchor.label} · ${zoneName(anchor.zoneId)} · ${formatMarkerSizeCm(anchor.physicalSizeM)} · ${anchor.yawDeg}° ${status}`.trim();
      if (typeof row.addEventListener === "function") {
        row.addEventListener("click", () => this._onMarkerSelect && this._onMarkerSelect(anchor.id));
      }
      container.appendChild(row);
    }
  }

  _renderMarkerQrCard(marker) {
    const selected = marker.selectedAnchor || null;
    if (!selected) {
      if (this.markerQrBox) this._setHidden(this.markerQrBox, true);
      if (this.markerQrTitleEl) this.markerQrTitleEl.textContent = "테스트용 QR 카드";
      if (this.markerQrMetaEl) this.markerQrMetaEl.textContent = "마커를 등록하면 QR이 만들어집니다";
      this._setDisabled(this.btnMarkerQrPng, true);
      this._setDisabled(this.btnMarkerQrSvg, true);
      this._markerQrCache = { key: "", qr: null };
      return;
    }
    const key = selected.codePayload || "";
    if (this._markerQrCache.key !== key) {
      const qr = buildMarkerAnchorQr(selected);
      this._markerQrCache = { key, qr: qr.ok ? qr : null };
      if (qr.ok && this.markerQrImage) {
        this.markerQrImage.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.svg)}`;
        this.markerQrImage.alt = `마커 QR — ${selected.label}`;
      }
    }
    const qr = this._markerQrCache.qr;
    const ready = Boolean(qr);
    if (this.markerQrBox) this._setHidden(this.markerQrBox, !ready);
    if (this.markerQrTitleEl) this.markerQrTitleEl.textContent = `테스트용 QR 카드 — ${selected.label}`;
    if (this.markerQrMetaEl) {
      this.markerQrMetaEl.textContent = ready
        ? `${formatMarkerSizeCm(selected.physicalSizeM)} 정사각형으로 인쇄 · QR v${qr.version} · ${qr.byteLength}바이트`
        : "QR을 만들지 못했습니다";
    }
    this._setDisabled(this.btnMarkerQrPng, !ready);
    this._setDisabled(this.btnMarkerQrSvg, !ready);
  }

  _renderMarkerViewer(marker) {
    if (this.btnViewerMarker) {
      this.btnViewerMarker.textContent = marker.applied && marker.sessionOnly ? "📍 위치 맞춤됨" : "📍 QR 스캔으로 위치 맞추기";
    }
    if (!this.markerSheet) return;
    const sig = JSON.stringify([
      marker.count,
      marker.selectedId,
      marker.activeId,
      marker.applied,
      marker.sessionOnly,
      marker.simulated,
      marker.scanning,
      marker.scanSupported,
      marker.summary,
      (marker.activeAnchor && marker.activeAnchor.label) || "",
    ]);
    if (sig === this._lastMarkerSheetSig) return;
    this._lastMarkerSheetSig = sig;
    if (this.markerSheetCurrent) {
      if (marker.applied && marker.activeAnchor) {
        const source = marker.simulated ? "테스트 인식" : marker.source === "camera" ? "카메라 QR 인식" : "코드 입력";
        this.markerSheetCurrent.textContent = `적용 중 — ${marker.activeAnchor.label} (${source})${marker.sessionOnly ? " · 이 세션에서만" : ""}`;
      } else {
        this.markerSheetCurrent.textContent = "적용 중인 마커 없음";
      }
    }
    if (this.btnSheetMarkerScan) {
      this._setDisabled(this.btnSheetMarkerScan, !marker.scanSupported);
      this.btnSheetMarkerScan.textContent = marker.scanning ? "스캔 멈추기" : "📷 QR 카메라 스캔";
      this.btnSheetMarkerScan.title = marker.scanSupported
        ? "카메라로 현장 QR을 비춰 주세요"
        : "이 브라우저는 카메라 QR 인식(BarcodeDetector)을 지원하지 않습니다 — 아래 마커 목록·코드 입력을 쓰세요";
    }
    if (this.btnSheetMarkerClear) this._setHidden(this.btnSheetMarkerClear, !marker.applied);
    const container = this.markerSheetList;
    if (container && typeof document !== "undefined" && typeof document.createElement === "function") {
      while (container.children && container.children.length > 0 && typeof container.removeChild === "function") container.removeChild(container.children[0]);
      const list = marker.anchors || [];
      if (list.length === 0) {
        const note = document.createElement("div");
        note.className = "hud-note";
        note.textContent = "이 공간에는 아직 등록된 QR 마커가 없습니다 — 관리자 모드의 [좌표 보정]에서 [＋ 마커 앵커 추가]로 등록하세요.";
        container.appendChild(note);
      } else {
        const title = document.createElement("div");
        title.className = "hud-note";
        title.textContent = "이 공간의 마커 — 카메라 인식이 안 될 때 눌러서 테스트 인식(시뮬레이션):";
        container.appendChild(title);
        for (const anchor of list) {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = `chip-btn marker-sheet-chip${anchor.id === marker.activeId ? " active" : ""}`;
          chip.dataset.markerId = anchor.id;
          chip.textContent = `${anchor.id === marker.activeId ? "●" : "○"} ${anchor.label}`;
          if (typeof chip.addEventListener === "function") {
            chip.addEventListener("click", () => this._onMarkerSimulate && this._onMarkerSimulate(anchor.id));
          }
          container.appendChild(chip);
        }
      }
    }
  }

  _downloadBlob(blob, filename) {
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function" || typeof document.createElement !== "function") return false;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    if (typeof link.click === "function") link.click();
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch (_) {}
    }, 1000);
    return true;
  }

  /** 테스트용 QR 카드 저장 — SVG(인쇄소·문서용) 또는 PNG(모듈 격자 + 이름·크기 캡션) */
  _saveMarkerQr(kind = "png") {
    const qr = this._markerQrCache && this._markerQrCache.qr;
    const anchor = this._lastMarkerSelectedAnchor;
    if (!qr || !anchor) return false;
    try {
      if (kind === "svg") {
        if (typeof Blob === "undefined") return false;
        const saved = this._downloadBlob(new Blob([qr.svg], { type: "image/svg+xml" }), `marker-${anchor.id}.svg`);
        if (saved && this.markerQrMetaEl) this.markerQrMetaEl.textContent = "QR SVG를 저장했습니다 — 문서·인쇄소에 넘겨 인쇄하세요";
        return saved;
      }
      if (typeof document === "undefined" || typeof document.createElement !== "function" || typeof Blob === "undefined") return false;
      const canvas = document.createElement("canvas");
      if (!canvas || typeof canvas.getContext !== "function") return false;
      const ctx = canvas.getContext("2d");
      if (!ctx) return false;
      const scale = 12;
      const quiet = qr.quietZone || 4;
      const modules = qr.size + quiet * 2;
      const captionH = 64;
      canvas.width = modules * scale;
      canvas.height = modules * scale + captionH;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#0b1220";
      for (let row = 0; row < qr.size; row += 1) {
        for (let col = 0; col < qr.size; col += 1) {
          if (qr.modules[row * qr.size + col]) ctx.fillRect((col + quiet) * scale, (row + quiet) * scale, scale, scale);
        }
      }
      ctx.textAlign = "center";
      ctx.font = "bold 20px sans-serif";
      ctx.fillText(anchor.label, canvas.width / 2, modules * scale + 26);
      ctx.font = "14px sans-serif";
      ctx.fillText(`${formatMarkerSizeCm(anchor.physicalSizeM)} · ${anchor.id}`, canvas.width / 2, modules * scale + 48);
      if (typeof canvas.toBlob === "function") {
        canvas.toBlob((blob) => {
          if (blob) this._downloadBlob(blob, `marker-${anchor.id}.png`);
        }, "image/png");
      } else if (typeof canvas.toDataURL === "function") {
        const link = document.createElement("a");
        link.href = canvas.toDataURL("image/png");
        link.download = `marker-${anchor.id}.png`;
        if (typeof link.click === "function") link.click();
      }
      if (this.markerQrMetaEl) this.markerQrMetaEl.textContent = "QR PNG를 저장했습니다 — 실제 크기로 인쇄하세요";
      return true;
    } catch (_) {
      return false;
    }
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

  /** 0.33.0 — 개체·레이어 탭의 인벤토리 목록: 카테고리 아이콘·숨김 표시와 함께 눌러서 선택 */
  renderInventoryOutliner(info) {
    if (!this.inventoryOutlinerEl || !info) return;
    if (typeof document === "undefined" || typeof document.createElement !== "function") return;
    const entities = info.entities || [];
    const signature = JSON.stringify(entities.map((e) => `${e.id}:${e.label}:${e.hidden ? 1 : 0}:${e.selected ? 1 : 0}:${e.category || ""}`));
    if (signature === this._lastInventoryOutlinerSig) return;
    this._lastInventoryOutlinerSig = signature;
    const container = this.inventoryOutlinerEl;
    if (Array.isArray(container.children)) {
      while (container.children.length > 0 && typeof container.removeChild === "function") {
        container.removeChild(container.children[0]);
      }
    } else {
      while (container.firstChild && typeof container.removeChild === "function") {
        container.removeChild(container.firstChild);
      }
    }
    for (const entity of entities) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = `outline-row inventory-row${entity.hidden ? " is-hidden-row" : ""}${entity.selected ? " active" : ""}`.trim();
      row.dataset.outlineKind = "entity";
      row.dataset.outlineId = entity.id;
      row.textContent = `${entity.hidden ? "◌" : categoryIcon(entity.category)} ${entity.label}${entity.hidden ? " (숨김)" : ""}`;
      if (typeof row.addEventListener === "function") {
        row.addEventListener("click", () => this._onOutlinerSelect && this._onOutlinerSelect("entity", entity.id));
      }
      container.appendChild(row);
    }
    if (entities.length === 0) {
      const empty = document.createElement("span");
      empty.className = "outline-row";
      empty.textContent = "개체 0개 — [큐브]·[배너] 등으로 배치하세요";
      container.appendChild(empty);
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
    models = null,
    gizmo = null,
    selection = null,
    nudge = null,
    pilot = null,
    pilotMode = false,
    themeLabel = null,
    pen = null,
    favorites = null,
    modelOptimize = null,
    room = null,
    platformMode = PLATFORM_MODES.ADMIN,
    viewer = null,
    inventory = null,
    selectedEntityCategory = null,
    collisionPolicyLabel = null,
    consoleSummary = "",
    diagnostics = null,
    clearZonesArmed = false,
    geoFineStep = false,
    security = null,
    field = null,
    marker = null,
  } = {}) {
    // ===== 0.29.0 — 플랫폼 2축: 일반 사용자 뷰 / 관리자·설계자·기술자 콘솔 =====
    const isViewer = platformMode === PLATFORM_MODES.VIEWER;
    this._platformMode = platformMode;
    if (this.appEl && this.appEl.classList) this.appEl.classList.toggle("platform-viewer", isViewer);
    if (this.hudRoot && this.hudRoot.classList) this.hudRoot.classList.toggle("viewer-input-layer", isViewer);
    if (this.viewerRoot) this._setHidden(this.viewerRoot, !isViewer);
    this._setDisabled(this.btnViewerStartAr, running);
    this._setDisabled(this.btnViewerPreview, running);
    this._setDisabled(this.btnViewerStop, !running);
    this._setHidden(this.btnViewerStartAr, running);
    this._setHidden(this.btnViewerPreview, running);
    this._setHidden(this.btnViewerStop, !running);
    // 0.37.0 — 콘솔이 잠겨 있으면 일반 사용자 뷰 상단에 [잠금 해제] 칩을 띄운다
    if (this.btnViewerUnlock) this._setHidden(this.btnViewerUnlock, !(security && security.locked));
    // 0.40.0 — 일반 사용자 뷰에는 위치 보정이 켜져 있을 때만 최소 배지 하나를 띄운다
    if (this.viewerAnchorChip) {
      const brief = field && field.viewerAnchorBrief ? String(field.viewerAnchorBrief) : "";
      this._setHidden(this.viewerAnchorChip, !brief);
      if (brief) {
        this.viewerAnchorChip.textContent = brief;
        if (this.viewerAnchorChip.classList) {
          for (const lv of ["good", "fair", "poor", "simulated", "unknown"]) this.viewerAnchorChip.classList.remove(`level-${lv}`);
          this.viewerAnchorChip.classList.add(`level-${(field && field.viewerAnchorLevel) || "unknown"}`);
        }
      }
    }
    if (this.anchorConfidenceEl && field && field.anchor) {
      this.anchorConfidenceEl.textContent = field.anchor.detail;
      if (this.anchorConfidenceEl.classList) {
        this.anchorConfidenceEl.classList.toggle("poor", field.anchor.level === "poor");
      }
    }
    if (this.perfBudgetEl && field && field.perf) {
      this.perfBudgetEl.textContent = field.perf.detail;
      if (this.perfBudgetEl.classList) {
        this.perfBudgetEl.classList.toggle("warn", field.perf.level === "warn");
        this.perfBudgetEl.classList.toggle("over", field.perf.level === "over");
      }
    }
    if (this.btnSafeMode && field) {
      this.btnSafeMode.textContent = field.safeMode ? "세이프 모드 끄기 (켜짐)" : "세이프 모드";
      this._setActive(this.btnSafeMode, Boolean(field.safeMode));
      this._setDisabled(this.btnSafeMode, !field.safeModeAvailable);
    }
    if (this.btnTrimStrokes && field) {
      this._setDisabled(this.btnTrimStrokes, !field.safeModeAvailable || strokeCount === 0);
    }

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

    this.setEditMode(editMode, { fromState: true });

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
    // 0.32.0 — [전체 삭제] 2단계 확인 상태를 버튼에 보여 준다
    if (this.btnZoneClear) {
      const label = clearZonesArmed ? "한 번 더 누르면 삭제" : "전체 삭제";
      if (this.btnZoneClear.textContent !== label) this.btnZoneClear.textContent = label;
      if (this.btnZoneClear.classList) this.btnZoneClear.classList.toggle("armed", Boolean(clearZonesArmed));
    }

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
    // 0.34.0 — 숨기기/보이기 버튼이 선택 개체의 현재 상태를 말하게 한다
    if (this.btnEntityHide) {
      const selectedHidden = Boolean(selection && selection.hidden);
      const text = hasEntitySelection
        ? selectedHidden
          ? "개체 보이기"
          : "개체 숨기기"
        : hasText
          ? "숨기기/보이기"
          : "보이기/숨기기";
      if (this.btnEntityHide.textContent !== text) this.btnEntityHide.textContent = text;
      if (this.btnEntityHide.classList) this.btnEntityHide.classList.toggle("active", Boolean(hasEntitySelection && selectedHidden));
    }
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
    this.renderInventoryOutliner(outliner);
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
    // 0.44.0 — QR·마커 현장 고정(마커 앵커 목록·보정 상태·테스트용 QR 카드·뷰어 시트)
    this._renderMarkerSection(marker, isViewer);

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

    // ===== 0.23.0 — 파일럿 · 3D 모델 · 기즈모 · 선택 패널 =====
    this._setActive(this.btnModePilot, drawMode === DRAW_MODES.PILOT);
    const pilotActive = Boolean(pilotMode && running);
    // 파일럿에 들어가면 도구함을 접어 조종판과 캔버스를 넓게 쓴다(처음 들어갈 때 한 번)
    if (pilotActive && !this._pilotWasOn && this._drawerEnabled && !this._collapsed) this.closeDrawer();
    this._pilotWasOn = pilotActive;
    this._setHidden(this.pilotPad, !pilotActive);
    if (this.pilotHud) {
      const text = pilot && pilot.active ? pilot.label || "파일럿" : "파일럿 · 대기";
      if (text !== this._lastPilotText) {
        this.pilotHud.textContent = text;
        this._lastPilotText = text;
      }
    }
    if (pilot) {
      if (this.btnPilotDraw) {
        this.btnPilotDraw.textContent = pilot.drawing ? "그리기 끔" : "그리기 켬";
        this._setActive(this.btnPilotDraw, Boolean(pilot.drawing));
      }
      this._setActive(this.btnPilotBrake, Boolean(pilot.brake));
      if (this.pilotThrottleKnob && this.pilotThrottleKnob.style) {
        const value = Math.max(0, Math.min(1, Number(pilot.throttle) || 0));
        this.pilotThrottleKnob.style.bottom = `${Math.round(value * 100)}%`;
      }
    }

    // 3D 모델 도구함
    this._setDisabled(this.btnEntityModel, !running);
    this._setDisabled(this.btnModelUpload, false);
    for (const btn of this.modelPresetButtons) {
      this._setActive(btn, Boolean(models && models.selectedPreset === btn.dataset.modelPreset));
    }
    if (this.modelSummaryEl && models) {
      const text = models.summary || "3D 모델 0개";
      if (text !== this._lastModelSummary) {
        this.modelSummaryEl.textContent = text;
        this._lastModelSummary = text;
      }
    }
    // 0.27.0 — 마지막 모델 경량화 보고 (원본 vs 경량화 용량·삼각형 수)
    if (this.modelOptimizeReportEl) {
      const text = modelOptimize && modelOptimize.summary
        ? modelOptimize.summary
        : "모델 경량화 — 큰 모델은 감면·텍스처 압축을 거쳐 1.5MB 안으로 넣습니다";
      if (text !== this._lastModelOptimizeText) {
        this.modelOptimizeReportEl.textContent = text;
        this._lastModelOptimizeText = text;
      }
    }

    // 기즈모
    const gizmoMode = gizmo && gizmo.mode ? gizmo.mode : "move";
    this._setActive(this.btnGizmoMove, gizmoMode === "move");
    this._setActive(this.btnGizmoRotate, gizmoMode === "rotate");
    this._setActive(this.btnGizmoScale, gizmoMode === "scale");
    this._setActive(this.btnGizmoSnap, Boolean(gizmo && gizmo.snap));
    if (this.btnGizmoSnap) {
      const text = gizmo && gizmo.snap ? "스냅 5cm·15°" : "스냅 없음";
      if (this.btnGizmoSnap.textContent !== text) this.btnGizmoSnap.textContent = text;
    }
    // 0.32.0 — 정밀 스냅(1cm·5°) 칩
    if (this.btnGizmoSnapFine) {
      const fine = Boolean(gizmo && gizmo.fine);
      this._setActive(this.btnGizmoSnapFine, fine);
      this._setDisabled(this.btnGizmoSnapFine, !(gizmo && gizmo.visible && gizmo.snap));
    }
    const gizmoVisible = Boolean(gizmo && gizmo.visible);
    for (const el of [this.btnGizmoMove, this.btnGizmoRotate, this.btnGizmoScale]) {
      this._setDisabled(el, !gizmoVisible);
    }
    this._setDisabled(this.btnDropFloor, !gizmoVisible);
    this._setDisabled(this.btnResetPivot, !gizmoVisible);
    this.renderSelection(selection, nudge);

    // 0.25.0 — S펜·스타일러스 배지 및 설정 요약
    if (pen) {
      const label = pen.label || "펜 대기";
      if (this.penBadge) {
        if (label !== this._lastPenLabel) {
          this.penBadge.textContent = label;
          this._lastPenLabel = label;
        }
        if (this.penBadge.classList) {
          this.penBadge.classList.toggle("detected", Boolean(pen.detected && !pen.simulated));
          this.penBadge.classList.toggle("sim", Boolean(pen.simulated));
        }
      }
      if (this.btnPenSim) {
        this.btnPenSim.textContent = pen.simulated ? "펜 시뮬 끄기" : "펜 시뮬 켜기";
        this._setActive(this.btnPenSim, Boolean(pen.simulated));
      }
      if (this.btnPenPalm) {
        this.btnPenPalm.textContent = pen.palmRejection ? "팜 리젝션 켜짐" : "팜 리젝션 꺼짐";
        this._setActive(this.btnPenPalm, Boolean(pen.palmRejection));
      }
      if (this.btnPenBarrel) {
        const text = `사이드 버튼: ${pen.sideButtonLabel || "객체 선택·지우개"}`;
        if (this.btnPenBarrel.textContent !== text) this.btnPenBarrel.textContent = text;
      }
      if (this.penSummaryEl) {
        const summary = `S펜 ${pen.detected ? "인식됨" : pen.simulated ? "시뮬" : "대기"} · 필압 ${Math.round((pen.pressure || 0) * 100)}% · 기울기 ${Math.round(pen.tiltDeg || 0)}° · 사이드 버튼 ${pen.sideButtonLabel || ""} · 팜 리젝션 ${pen.palmRejection ? "켜짐" : "꺼짐"}`;
        if (summary !== this._lastPenSummary) {
          this.penSummaryEl.textContent = summary;
          this._lastPenSummary = summary;
        }
      }
    }

    // 0.29.0 — 일반 사용자 뷰: 카테고리·레이어 필터, 상태줄, 탭한 콘텐츠 카드
    // 0.30.0 — 빈 공간이면 첫 방문 안내 + 예시 장면 버튼, 콘텐츠 0개 카테고리 칩은 흐리게
    if (viewer) {
      for (const btn of this.viewerCategoryButtons) {
        const id = btn.dataset.viewerCategory;
        const pressed = Boolean(viewer.categories && viewer.categories[id]);
        this._setActive(btn, pressed);
        const count = viewer.counts && Number.isFinite(viewer.counts[id]) ? viewer.counts[id] : null;
        const text = categoryChipLabel(id, count);
        if (btn.textContent !== text) btn.textContent = text;
        if (btn.classList) btn.classList.toggle("is-empty", count === 0);
        if (btn.setAttribute) {
          btn.setAttribute("aria-disabled", count === 0 ? "true" : "false");
          // 0.34.0 — 화면 낭독기에서도 켜짐/꺼짐을 읽을 수 있게
          btn.setAttribute("aria-pressed", pressed ? "true" : "false");
        }
      }
      const showEmpty = Boolean(isViewer && viewer.empty);
      this._setHidden(this.viewerEmpty, !showEmpty);
      this._setDisabled(this.btnViewerSample, !isViewer);
      this._setActive(this.btnViewerAll, Boolean(viewer.allCategoriesOn));
      if (this.btnViewerAll && this.btnViewerAll.setAttribute) {
        this.btnViewerAll.setAttribute("aria-pressed", viewer.allCategoriesOn ? "true" : "false");
      }
      for (const btn of this.viewerLayerButtons) {
        const id = btn.dataset.viewerLayer;
        const pressed = Boolean(viewer.layers && viewer.layers[id]);
        this._setActive(btn, pressed);
        if (btn.setAttribute) btn.setAttribute("aria-pressed", pressed ? "true" : "false");
      }
      if (this.viewerSummaryEl && viewer.summary && this.viewerSummaryEl.textContent !== viewer.summary) {
        this.viewerSummaryEl.textContent = viewer.summary;
      }
      const focus = viewer.focus;
      if (this.viewerInfo) {
        this._setHidden(this.viewerInfo, !(isViewer && focus));
        if (focus) {
          if (this.viewerInfoTitle) {
            this.viewerInfoTitle.textContent = `${focus.categoryIcon || "🎨"} ${focus.categoryLabel || "아트"} · ${focus.label || ""}`;
          }
          if (this.viewerInfoMeta) {
            this.viewerInfoMeta.textContent = `${focus.kindLabel || "개체"} · ${focus.triggerLabel || "반응 없음"} · 움직임 ${focus.motionLabel || "정지"}`;
          }
          // 0.31.0 — 방금 탭해서 무엇이 일어났는지(또는 왜 반응이 없는지)·지금 반응 중인 이유
          if (this.viewerInfoReaction) {
            const reactionText = describeViewerReaction(focus);
            if (this.viewerInfoReaction.textContent !== reactionText) this.viewerInfoReaction.textContent = reactionText;
          }
        }
      }
      this._applyViewerFiltersCollapse();
      this._applyViewerListVisibility();
      this.renderViewerList(viewer.list || []);
    } else if (this.viewerInfo) {
      this._setHidden(this.viewerInfo, true);
      this._setHidden(this.viewerEmpty, true);
    }

    // 0.30.0 — 관리 콘솔 상단 요약(기술자 진단) · 좌표 보정 상세 진단
    if (this.consoleSummaryEl) {
      const text = adminConsoleSummaryLine({ consoleSummary, zoneCount, entityCount, strokeCount, platformMode });
      if (text !== this._lastConsoleSummary) {
        this.consoleSummaryEl.textContent = text;
        this._lastConsoleSummary = text;
      }
    }
    if (this.anchorDetailEl) {
      const text = describeAnchorDetail(anchor);
      if (text !== this._lastAnchorDetail) {
        this.anchorDetailEl.textContent = text;
        this._lastAnchorDetail = text;
      }
    }
    // 0.30.0 — 인벤토리 전체 숨김/보이기 버튼
    if (this.btnEntityHideAll) {
      const total = inventory && inventory.counts ? inventory.counts.total : 0;
      const allHidden = Boolean(inventory && inventory.allHidden);
      this._setDisabled(this.btnEntityHideAll, !running || total === 0);
      const text = allHidden ? "전체 보이기" : "전체 숨기기";
      if (this.btnEntityHideAll.textContent !== text) this.btnEntityHideAll.textContent = text;
      this._setActive(this.btnEntityHideAll, allHidden);
    }
    // 0.31.0 — 카테고리별 일괄 숨김/보이기 칩
    if (this.entityHideCategoryButtons && this.entityHideCategoryButtons.length > 0) {
      for (const btn of this.entityHideCategoryButtons) {
        const id = btn.dataset.entityHideCategory;
        const state = inventory && inventory.categoryStates ? inventory.categoryStates[id] : null;
        const total = state ? state.total : 0;
        const allHidden = Boolean(state && state.allHidden);
        this._setDisabled(btn, !running || total === 0);
        this._setActive(btn, allHidden);
        const text = `${categoryIcon(id)} ${categoryLabel(id)} ${allHidden ? "모두 보이기" : "모두 숨기기"}${total ? ` (${state.hidden}/${total})` : ""}`;
        if (btn.textContent !== text) btn.textContent = text;
      }
    }
    // 0.31.0 — 현장 진단 한 줄
    if (this.diagnosticsSummaryEl) {
      const text = diagnostics && diagnostics.text
        ? `${diagnostics.copied ? "복사됨" : "생성됨"} · ${diagnostics.text}`
        : "진단 — [진단 정보 복사]로 현재 상태를 한 줄로 복사합니다";
      if (text !== this._lastDiagnosticsText) {
        this.diagnosticsSummaryEl.textContent = text;
        this._lastDiagnosticsText = text;
      }
    }

    // 0.29.0 — 관리 콘솔: 개체·레이어 인벤토리, 선택 개체 카테고리, 충돌 정책
    if (this.inventorySummaryEl && inventory) {
      const text = `인벤토리 · ${inventory.summary || ""}`;
      if (this.inventorySummaryEl.textContent !== text) this.inventorySummaryEl.textContent = text;
    }
    for (const btn of this.entityCategoryButtons) {
      this._setActive(btn, Boolean(selectedEntityCategory) && btn.dataset.entityCategory === selectedEntityCategory);
    }
    if (this.categorySummaryEl) {
      const text = selectedEntityCategory
        ? `카테고리 레이어: ${categoryLabel(selectedEntityCategory)} — 일반 사용자 뷰의 [${categoryLabel(selectedEntityCategory)}] 필터에 따라 보입니다`
        : "개체를 선택하면 카테고리 레이어(광고·안내·위젯·아트)를 옮길 수 있습니다";
      if (this.categorySummaryEl.textContent !== text) this.categorySummaryEl.textContent = text;
    }
    if (this.btnPolicyCollision) {
      const text = `충돌 정책: ${collisionPolicyLabel || "정지"}`;
      if (this.btnPolicyCollision.textContent !== text) this.btnPolicyCollision.textContent = text;
      this._setActive(this.btnPolicyCollision, Boolean(collisionPolicyLabel && collisionPolicyLabel !== "정지"));
    }
    // 0.33.0 — 개체·레이어 탭에서도 선택 개체의 충돌 정책을 바로 바꾼다
    if (this.btnEntityPolicy) {
      const text = `충돌 정책: ${collisionPolicyLabel || "정지"}`;
      if (this.btnEntityPolicy.textContent !== text) this.btnEntityPolicy.textContent = text;
      this._setActive(this.btnEntityPolicy, Boolean(collisionPolicyLabel && collisionPolicyLabel !== "정지"));
      this._setDisabled(this.btnEntityPolicy, !running || !hasEntitySelection);
    }
    // 0.33.0 — 수동 보정 미세 스텝 칩
    if (this.btnGeoFine) {
      this._setActive(this.btnGeoFine, Boolean(geoFineStep));
      this._setDisabled(this.btnGeoFine, !running);
    }

    this.setAnchorStatus(anchor);
    // 0.26.0 — 도크 즐겨찾기 그리기
    this.renderFavorites(favorites);
    // 0.28.0 — 공간 실측(방 크기) 표시
    if (room) {
      if (this.btnRoomCycle) {
        const text = `방 크기: ${room.presetLabel || `${Number(room.width).toFixed(1)}×${Number(room.depth).toFixed(1)}m`}`;
        if (this.btnRoomCycle.textContent !== text) this.btnRoomCycle.textContent = text;
      }
      const focusedW = typeof document !== "undefined" && document.activeElement === this.roomWidthInput;
      const focusedD = typeof document !== "undefined" && document.activeElement === this.roomDepthInput;
      if (this.roomWidthInput && !focusedW && Number.isFinite(Number(room.width))) this.roomWidthInput.value = String(Number(room.width));
      if (this.roomDepthInput && !focusedD && Number.isFinite(Number(room.depth))) this.roomDepthInput.value = String(Number(room.depth));
      if (this.roomSummaryEl) {
        const summary = room.summary || `작업 공간 ${Number(room.width).toFixed(1)}×${Number(room.depth).toFixed(1)}m`;
        if (summary !== this._lastRoomText) {
          this.roomSummaryEl.textContent = summary;
          this._lastRoomText = summary;
        }
      }
    }
  }

  /** 도크 즐겨찾기 — 도크 슬롯(누르면 도구 실행)과 설정 탭 피커(고정·순서)를 그린다 */
  renderFavorites(info) {
    const items = info && Array.isArray(info.items) ? info.items : [];
    const catalog = info && Array.isArray(info.catalog) ? info.catalog : [];
    if (this.favSummaryEl && info) {
      const summary = info.summary || "";
      if (this.favSummaryEl.textContent !== summary) this.favSummaryEl.textContent = summary;
    }
    if (this.dockFavorites) this._setHidden(this.dockFavorites, items.length === 0);
    const signature = JSON.stringify(items.map((item) => item.id)) + `|${catalog.map((c) => (c.pinned ? c.id : "")).join(",")}`;
    if (signature === this._lastFavSig) return;
    this._lastFavSig = signature;
    if (typeof document === "undefined" || typeof document.createElement !== "function") return;
    const clear = (container) => {
      if (!container) return;
      while (container.firstChild && typeof container.removeChild === "function") container.removeChild(container.firstChild);
      if (Array.isArray(container.children) && typeof container.removeChild === "function") {
        for (const child of [...container.children]) container.removeChild(child);
      }
    };
    if (this.dockFavorites) {
      clear(this.dockFavorites);
      for (const item of items) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "dock-fav-btn";
        btn.dataset.favId = item.id;
        btn.textContent = `${item.icon || "•"} ${item.label || item.id}`;
        btn.title = `${item.label || item.id} — 도크 고정 도구`;
        if (typeof btn.addEventListener === "function") {
          btn.addEventListener("click", () => this._onFavoriteAction && this._onFavoriteAction(item.id));
        }
        this.dockFavorites.appendChild(btn);
      }
      if (items.length === 0) {
        const empty = document.createElement("span");
        empty.className = "dock-fav-empty";
        empty.textContent = "설정 탭에서 도구를 도크에 고정해 보세요";
        this.dockFavorites.appendChild(empty);
      }
    }
    if (this.favPicker) {
      clear(this.favPicker);
      const pinnedCount = catalog.filter((item) => item.pinned).length;
      for (const item of catalog) {
        const row = document.createElement("div");
        row.className = "fav-pick-row";
        const pin = document.createElement("button");
        pin.type = "button";
        pin.className = `chip-btn fav-pick-btn${item.pinned ? " active" : ""}`;
        pin.dataset.favPick = item.id;
        pin.textContent = `${item.pinned ? "★" : "☆"} ${item.icon || "•"} ${item.label || item.id}`;
        if (typeof pin.addEventListener === "function") {
          pin.addEventListener("click", () => this._onToggleFavorite && this._onToggleFavorite(item.id));
        }
        row.appendChild(pin);
        if (item.pinned) {
          const prev = document.createElement("button");
          prev.type = "button";
          prev.className = "fav-order-btn";
          prev.textContent = "◀";
          prev.disabled = item.order <= 0;
          if (typeof prev.addEventListener === "function") {
            prev.addEventListener("click", () => this._onMoveFavorite && this._onMoveFavorite(item.id, -1));
          }
          row.appendChild(prev);
          const next = document.createElement("button");
          next.type = "button";
          next.className = "fav-order-btn";
          next.textContent = "▶";
          next.disabled = item.order >= pinnedCount - 1;
          if (typeof next.addEventListener === "function") {
            next.addEventListener("click", () => this._onMoveFavorite && this._onMoveFavorite(item.id, 1));
          }
          row.appendChild(next);
        }
        this.favPicker.appendChild(row);
      }
    }
  }
}
