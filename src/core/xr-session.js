// [MODULE] src/core/xr-session.js — 세션 관리, 그리기(폰 붓/표면/공중) 분기, 공간 구역·개체 편집과 이동 규칙 재생 통합

import * as THREE from "three";
import {
  XR_CONFIG,
  DRAW_MODES,
  DRAW_CONFIG,
  EDIT_MODES,
  ZONE_CONFIG,
  ENTITY_CONFIG,
  MOTION_CONFIG,
  GEO_CONFIG,
  SCENE_CONFIG,
  SESSION_CONFIG,
  SLATE_CONFIG,
  HISTORY_CONFIG,
  BRUSH_CONFIG,
  ERASER_CONFIG,
  TRIGGER_CONFIG,
  SHARE_CONFIG,
  UX_CONFIG,
  ZONE_OBB_CONFIG,
  SNAP_PAINT_CONFIG,
  TEXT_CONFIG,
  CHAIN_CONFIG,
  GRID_CONFIG,
  TEMPLATE_CONFIG,
  QR_CONFIG,
  COLLAB_CONFIG,
  WALK_CONFIG,
  GAZE_CONFIG,
  ASSET_CONFIG,
  STAGE_CONFIG,
  PLACE_CONFIG,
  MODEL_CONFIG,
  GIZMO_CONFIG,
  PILOT_CONFIG,
  LONG_PRESS_CONFIG,
  SELECTION_CONFIG,
  NUDGE_CONFIG,
  MODEL_EDIT_CONFIG,
  PEN_CONFIG,
  DOCK_FAVORITE_CONFIG,
  MODEL_OPTIMIZE_CONFIG,
  ROOM_CONFIG,
  AI_COMMAND_CONFIG,
  GOVERNANCE_CONFIG,
  FIELD_CONFIG,
  MARKER_CONFIG,
  TELEMETRY_CONFIG,
  APP_VERSION,
  SCHEMA_VERSION,
} from "../config.js";
import { HitTestManager } from "./hit-test.js";
import { AnchorManager } from "./anchor.js";
import { ZoneManager } from "./zone.js";
import { EntityManager } from "./entity.js";
import { GeoAnchorManager } from "./geo-anchor.js";
import { SlateManager, shouldSplitSlateStroke } from "./slate.js";
import { HistoryManager, createSceneSnapshot } from "./history.js";
import { InteractionManager, describeTriggers } from "./interaction.js";
import { GazeTracker } from "./gaze.js";
import { normalizeAsset, normalizeAssets, upsertAsset, findAsset, nextAssetId, describeAssets } from "./assets.js";
import { presetAsset } from "./asset-presets.js";
import { normalizeModel, normalizeModels, upsertModel, findModel, nextModelId, describeModels } from "./models.js";
import { validateModelFileMeta, inspectModelBytes, bytesToDataUrl, dataUrlToBytes, dataUrlToText } from "./model-import.js";
import {
  analyzeModel,
  shouldOptimizeModel,
  optimizeModel,
  describeOptimizeReport,
} from "./model-optimize.js";
import { resizeImageDataUrl } from "../render/image-resize.js";
import {
  pickGizmoHandle,
  applyGizmoDrag,
  gizmoLengthFor,
  dropToFloor,
  resetPose,
} from "./gizmo.js";
import {
  attachPilotBounds,
  pilotBoundaryRadius,
} from "./pilot.js";
import {
  normalizeRoom,
  roomFromPreset,
  cycleRoomPreset as nextRoomPreset,
  setRoomSize as applyRoomSizeValue,
  pilotBoundsFromRoom,
  previewStageExtent,
  describeRoom,
  estimateRoomFromPolygons,
  roomFromEstimate,
  findRoomPreset,
  resetRoom as resetRoomValue,
} from "./room.js";
import {
  createPilotState,
  stepPilot,
  pilotTip,
  pilotCameraPose,
  setPilotSteer,
  setPilotThrottle,
  setPilotBrake,
  setPilotDraw,
  togglePilotDraw,
  nudgePilotAltitude,
  resetPilot,
  pilotSnapshot,
  describePilot,
  forwardVector,
  headingDegrees,
} from "./pilot.js";
import { LongPressTracker } from "./long-press.js";
import {
  cameraHeadingBasis,
  nudgeDelta,
  normalizeNudgeStep,
  applyNudgeDelta,
  nudgeStepLabel,
  nudgeDirectionLabel,
  isNudgeDirection,
} from "./nudge.js";
import { PenTracker, pressureWidthScale, tiltDegrees } from "./pen.js";
import {
  loadFavorites,
  saveFavorites,
  toggleFavorite,
  moveFavorite,
  resetFavorites,
  describeFavorites,
  describeFavoriteItems,
  favoriteLabel,
} from "./dock-favorites.js";
import { getPresetParts } from "./model-presets.js";
import {
  normalizeModelStyle,
  resolveModelStyle,
  setModelStylePreset,
  cycleModelStylePreset,
  setModelTint,
  cycleModelTint,
  clampModelParts,
  selectModelPart,
  stepModelPart,
  toggleModelPartHidden,
  detachModelPart,
  resetModelPartOffsets,
  resetModelParts,
  normalizeClip,
  toggleClip,
  cycleClipAxis,
  nudgeClipOffset,
  flipClip,
  describeModelStyle,
  describeModelParts,
  describeClip,
  describeModelEdit,
} from "./model-edit.js";
import { normalizePlaces, upsertPlace, removePlace, findMatchingPlace, offsetLatLon, nextPlaceId, describePlaces } from "./places.js";
import { encodeShareCode, decodeShareCode, buildShareUrl, parseShareHash } from "./share.js";
import {
  createWaypointPath,
  createWallFollowMotion,
  createSpiralMotion,
  createMotionRig,
  addLayerToRig,
  removeLayerFromRig,
  hasLayer,
  setSpeedScale,
  describeMotion,
  samplePathPoints,
  MOTION_TYPES,
  MOTION_LAYERS,
} from "./motion.js";
import { boxFromCenterSize, shrinkBox } from "./collision.js";
import {
  PLATFORM_MODES,
  normalizeCategory,
  categoryLabel,
  categoryIcon,
  countEntitiesByCategory,
  inventorySummary,
  createViewerFilter,
  toggleViewerCategory as toggleViewerCategoryFilter,
  resetViewerCategories as resetViewerCategoriesFilter,
  toggleViewerLayer as toggleViewerLayerFilter,
  allCategoriesOn,
  isEntityVisibleInViewer as isEntityVisibleInViewerRule,
  viewerSummary,
  viewerIsEmpty,
  categoryEmptyNotice,
  categoryIds,
  platformModeLabel,
  consoleSummary,
  buildDiagnosticsReport,
  loadViewerFilter,
  saveViewerFilter,
} from "./platform.js";
import { zoneToObb, obbAabb, normalizeAngle } from "./obb.js";
import { intersectZones, shouldSplitSnapStroke, zoneFaces } from "./surface-snap.js";
import { ChainEngine, describeChains, normalizeChains } from "./chain.js";
import { normalizeTextSpec, cycleTextColor } from "./text-spec.js";
import { buildTemplateScene, TEMPLATE_IDS } from "./templates.js";
import { packScene, unpackScene, packToCode, codeToPack } from "./scene-pack.js";
import { encodeQr, qrToSvg } from "./qr.js";
import { CollabSession } from "./collab.js";
import { createWalkState, stepWalk, walkCameraPosition, keysToWalkInput } from "./walkthrough.js";
import {
  exportSceneData,
  importSceneData,
  parseSceneJson,
  exportJsonString,
  saveToStorage,
  loadFromStorage,
  materializeScene,
  sceneSummary,
  createProjectId,
  worldToLocalPoint,
} from "./scene-store.js";
import { SceneManager } from "../render/scene.js";
import { StrokeManager, smoothPointEMA } from "../render/stroke.js";
import { PointerInputManager } from "../input/pointer.js";
import {
  parseBuiltinCommand,
  previewPlan as previewAIPlanContract,
  executePlan as executeAIPlanContract,
} from "./ai-tools.js";
import {
  loadLLMConfig,
  saveLLMConfig,
  clearLLMConfig,
  describeLLMConfig,
  isExternalConfigured,
  requestExternalPlan,
  describeLLMAdapterContract,
} from "./ai-llm.js";
import {
  SecurityManager,
  AuditLog,
  roleMeta,
  roleHasConsoleAccess,
  roleCapabilities,
  ROLE_IDS,
} from "./governance.js";
import { checkEntityRotationFit as checkEntityRotationFitRule, entityFootprint, footprintsOverlap } from "./entity-obb.js";
import { normalizeChainRule } from "./chain.js";
import { evaluateAnchorConfidence, evaluatePerfBudget } from "./field-health.js";
import {
  createMarkerAnchor,
  updateMarkerAnchor as updateMarkerAnchorRecord,
  removeMarkerAnchor as removeMarkerAnchorRecord,
  findMarkerAnchor,
  findMarkerAnchorByCode,
  resolveAnchorTransform,
  simulateMarkerDetection,
  estimateMarkerDetection,
  evaluateMarkerAnchorHealth,
  describeMarkerAnchors,
  describeMarkerTransform,
  describeMarkerOrigin,
  formatMarkerSizeCm,
  buildMarkerAnchorQr,
  applyMarkerListPatch,
} from "./markerAnchor.js";
import {
  TelemetryStore,
  classifyDevice,
  createSessionId,
  evaluateExperienceCompletion,
} from "./telemetry.js";
import {
  LocalSceneAdapter,
  RemoteSceneAdapter,
  listSyncAdapters,
  syncAdapterContract,
  createScenePatch,
  parseScenePatch,
  previewPatchMerge,
  mergePatchIntoScene,
  patchHasChanges,
  SYNC_CONTRACT_VERSION,
} from "./sync-adapter.js";

const TAP_MOVE_THRESHOLD = SESSION_CONFIG.tapMoveThresholdNdc; // NDC 기준 — 이보다 적게 움직이면 '탭'으로 본다
const WARNING_FLASH_MS = 1500;

export class XRSessionController {
  constructor({ container, overlayRoot, onStatusChange, onStateChange, onLongPress }) {
    this.container = container;
    this.overlayRoot = overlayRoot;
    this.onStatusChange = onStatusChange || (() => {});
    this.onStateChange = onStateChange || (() => {});
    this.onLongPress = onLongPress || (() => {});

    this.drawMode = DRAW_CONFIG.defaultMode; // 'phoneBrush' | 'surface' | 'air'
    this.editMode = EDIT_MODES.PAINT; // 'paint' | 'zone' | 'entity'
    this.airDistanceMeters = DRAW_CONFIG.defaultAirDistanceMeters;
    this.phoneBrushDistanceMeters = DRAW_CONFIG.phoneBrushDistanceMeters;
    this.phoneBrushStrokeWidth = DRAW_CONFIG.phoneBrushStrokeWidth;
    this.smoothPoint = smoothPointEMA;

    this.sceneManager = new SceneManager(container, overlayRoot);
    this.hitTestManager = new HitTestManager();
    this.anchorManager = new AnchorManager();
    this.zoneManager = new ZoneManager();
    this.entityManager = new EntityManager();
    this.geoManager = new GeoAnchorManager();
    this.geoManager.onFix(() => {
      // fix 가 들어오면 다음 프레임에서 보정·HUD 를 갱신한다
      this._geoDirty = true;
      // 0.40.0 — 앵커 신뢰도·드리프트 진단용 최근 fix 표본
      this._recordAnchorSample();
    });
    this._anchorSamples = [];
    this._anchorLastFixAt = 0;
    this.safeMode = false;
    // 0.44.0 — QR·마커 현장 고정(Anchor): 마커 레지스트리(장면 anchor.markers 에 저장)와 적용 상태
    this.markerAnchors = [];
    this._markerState = {
      selectedId: null,
      activeId: null,
      appliedAt: 0,
      detection: null,
      transform: null,
      source: "",
      simulated: false,
      sessionOnly: false,
      message: "",
      beforeOrigin: null,
    };
    this._markerScan = null; // 카메라 QR 스캔 상태 { stream, timer, detector, video }
    this._lowFpsNotified = false;
    // 공간 가상 스케치판(0.8.0) — 판 계산·상태는 slate.js 가 맡고 컨트롤러는 호출만 한다
    this.slateManager = new SlateManager(SLATE_CONFIG);
    this._slateMissed = false;

    // 되돌리기/다시 실행(0.9.0) — 장면 데이터 스냅샷 이력
    this.history = new HistoryManager(HISTORY_CONFIG);
    this.brush = { color: BRUSH_CONFIG.defaultColor, widthMeters: null, style: BRUSH_CONFIG.defaultStyle };
    this.eraser = false;
    // 이미지 자산(0.20.0) — 장면과 함께 저장되는 포스터·로고 목록
    this.assets = [];
    this.selectedAssetPreset = ASSET_CONFIG.presets[0].id;
    // 3D 모델 자산(0.23.0) — 장면 models[] 에 담고 개체(modelId)가 참조한다
    this.models = [];
    this.selectedModelPreset = MODEL_CONFIG.presets[0].id;
    this._modelImportBusy = false;
    this._lastModelOptimize = null; // 0.27.0 — 마지막 모델 경량화 보고(원본 vs 경량화)
    // 기즈모·선택 상태(0.23.0)
    this.gizmoMode = GIZMO_CONFIG.MODES.MOVE;
    this.gizmoSnap = true;
    this.gizmoFineSnap = false; // 0.32.0 — 정밀 스냅(1cm·5°) 토글
    this._gizmoDrag = null;
    this._selection = { kind: null, id: null };
    this._strokeSelection = null; // { id, center, size }
    // 꾹 누르기 객체 인식(0.23.0)
    this.longPress = new LongPressTracker(LONG_PRESS_CONFIG);
    this._longPressActive = false;
    // 파일럿 그리기 모드(0.23.0) — 실행 중에만 쓰는 주행 상태
    this.pilotState = null;
    this._pilotHudAccumulator = 0;
    this.bannerText = "WELCOME";
    this.stickerGlyph = TEXT_CONFIG.glyphs[0];

    // 개체 반응(0.10.0) — 근접/탭 트리거 상태기계와 강조 표시
    this.interactionManager = new InteractionManager(TRIGGER_CONFIG);
    this._interactionAccumulator = 0;
    this._highlightUntil = new Map();
    this._manualOverrideUntil = new Map();
    // 시선 트리거(0.19.0) — 응시 누적은 실행 상태일 뿐 저장하지 않는다
    this.gazeTracker = new GazeTracker(GAZE_CONFIG);
    this._gazeProgress = null;
    this._gazeDirty = false;
    // 연쇄 트리거(0.15.0) — 규칙은 장면에, 실행 상태는 엔진에
    this.chainEngine = new ChainEngine(CHAIN_CONFIG);
    this.chains = [];
    this.gridSnap = false;
    this.sceneTemplate = null;
    this._pendingTemplate = null;
    this._pendingClearZonesUntil = 0; // 0.32.0 — [전체 삭제] 2단계 확인
    // QR 즉시 공유(0.17.0)
    this._qr = null;
    // 서버 없는 협업(0.17.0)
    this.collab = new CollabSession({ onMessage: (message) => this._onCollabMessage(message) });
    this._collabRoom = COLLAB_CONFIG.defaultRoomId;
    this._applyingRemote = false;
    this._collabTouchAt = 0;
    // 1인칭 워크스루(0.17.0)
    this.walkState = null;
    this._walkKeys = new Set();
    this._walkTouch = { forward: 0, strafe: 0, turn: 0 };
    // 성능 안전장치(0.18.0) — 평균 fps 가 낮으면 해상도를 한 번 낮춘다
    this._fps = { acc: 0, frames: 0, value: 0, adjusted: false };
    this._onWalkKeyDown = (event) => {
      if (!this.walkState || !event || typeof event.code !== "string") return;
      if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"].includes(event.code)) {
        this._walkKeys.add(event.code);
        if (typeof event.preventDefault === "function") event.preventDefault();
      }
    };
    this._onWalkKeyUp = (event) => {
      if (!event || typeof event.code !== "string") return;
      this._walkKeys.delete(event.code);
    };
    // 데스크톱·글래스 보조: L 키 = 화면 가운데 대상을 꾹 누른 것으로 인식 (0.23.0)
    this._onPickKey = (event) => {
      if (!event || event.code !== "KeyL" || event.repeat) return;
      const tag = event.target && event.target.tagName ? String(event.target.tagName).toUpperCase() : "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (typeof event.preventDefault === "function") event.preventDefault();
      this.longPressAtCenter();
    };
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("keydown", this._onWalkKeyDown);
      window.addEventListener("keyup", this._onWalkKeyUp);
      window.addEventListener("keydown", this._onPickKey);
    }
    this._snapHit = null;
    this._snapStroke = null;
    this.strokeManager = new StrokeManager(
      this.sceneManager.strokeGroup,
      this.anchorManager,
      DRAW_CONFIG.smoothingAlpha
    );

    this.xrSession = null;
    this.refSpace = null;
    this.previewRafId = null;
    this.isRunning = false;
    this.mode = "idle"; // 'idle' | 'ar' | 'preview'

    this._waitingForSurfaceLock = false;
    this._isStrokeActive = false;
    this._latestPointer = null;
    this._lastARFrame = null;

    this._pointerStartNdc = null;
    this._pointerNdc = { ndcX: 0, ndcY: 0 };
    this._draggingEntityId = null;
    this._dragPlaneY = 0;
    // 0.43.0 — 드래그 시작~끝을 한 단계로 묶고, 놓을 때 충돌을 판정하기 위한 기록
    this._dragStartCenter = null;
    this._dragLastValidCenter = null;
    this._dragMoved = false;
    // 0.43.0 — 방향키(D-pad) 정밀 이동 보폭과 꾹 누르기(연속 이동) 한 번의 묶음
    this.nudgeStepMeters = NUDGE_CONFIG.defaultStepMeters;
    this._nudgeBurst = { active: false, changed: false };
    this._pendingPick = null; // 'motionA' | 'motionB' | 'route' | 'wall' | 'spiral'
    this._pickState = null;
    this._routePoints = [];
    this._routeMode = MOTION_CONFIG.MODES.PINGPONG;
    this._routeCurve = MOTION_CONFIG.CURVES.LINEAR;
    this._geoDirty = false;
    this._lastGeoStatus = null;
    this._lastSurfaceHit = null;
    this._warningZoneIds = [];
    this._warningEntityIds = [];
    this._warningUntil = 0;
    this._lastFrameMs = 0;
    this._pointerDownAt = 0;
    this._geoAccumulator = 0;

    // 장면(Scene) 저장·불러오기 상태 (0.7.0)
    this.storage = this._resolveStorage();
    // 거버넌스 (0.37.0) — 역할(RBAC)·관리 콘솔 잠금(PIN·세션)·감사 로그. 장면 JSON 과 분리해 localStorage 에 둔다
    this.security = new SecurityManager(this.storage);
    this.audit = new AuditLog(this.storage);
    this._lastAutoLockCheck = 0;
    // 체험 리포트 (0.45.0) — 익명 세션 이벤트를 이 브라우저 localStorage 에만 기록한다(외부 전송 없음)
    this.telemetry = new TelemetryStore(this.storage, { now: () => Date.now() });
    this._telemetrySessionId = "";
    this._telemetryCompletedSessions = new Set();
    this._telemetrySummaryCache = null;
    this._telemetryDirty = true;
    // 동기화 어댑터·변경분(Patch) (0.38.0) — 저장/불러오기를 어댑터 계약으로 분리, 기본은 로컬 어댑터
    this.syncAdapter = new LocalSceneAdapter(this.storage, { saveImpl: saveToStorage, loadImpl: loadFromStorage });
    this.remoteAdapter = new RemoteSceneAdapter({});
    this._patchBaseScene = null;
    this._patchBaseInfo = null;
    this._pendingPatch = null;
    this._lastPatchExport = null;
    this._lastPatchMerge = null;
    // S펜·스타일러스 인식 (0.25.0) — 설정은 장면과 분리해 localStorage 에 둔다
    this.penTracker = new PenTracker(PEN_CONFIG, { storage: this.storage });
    this._penHover = null;
    this._penEmitAt = 0;
    // 도크 즐겨찾기 (0.26.0) — 자주 쓰는 도구 고정·순서, localStorage 에 따로 저장
    this.favorites = loadFavorites(this.storage);
    // 공간 실측 (0.28.0) — 방 크기(파일럿 경계·무대). 장면 settings.room 에 저장
    this.room = normalizeRoom(null);
    this._lastXrRoomAt = 0;
    // AR 공간 플랫폼 2축 구조 (0.29.0) — 일반 사용자 뷰(viewer) / 관리자·설계자·기술자 콘솔(admin)
    // 0.37.0 — 잠긴 콘솔·일반 사용자 역할이면 앱을 열 때부터 일반 사용자 뷰로 시작한다
    {
      const initialSec = this.security.getState();
      this.platformMode = initialSec.locked || !initialSec.consoleAccess ? PLATFORM_MODES.VIEWER : PLATFORM_MODES.ADMIN;
    }
    // AI 명령 인터페이스 (0.35.0) — 도구 호출 계획의 실행 기록(장면과 분리: 저장하지 않음)과 외부 AI 설정 요약
    this._aiLog = [];
    this._aiLogSeq = 0;
    {
      const externalConfig = loadLLMConfig(this.storage);
      this._aiExternalSummary = describeLLMConfig(externalConfig);
      this._aiExternalConfigured = isExternalConfigured(externalConfig);
    }
    // 0.33.0 — 지난 번에 켜고 끈 카테고리·레이어를 기억해 그대로 다시 연다
    const initialViewerFilter = loadViewerFilter(this.storage);
    this.viewerCategories = initialViewerFilter.categories;
    this.viewerLayers = initialViewerFilter.layers;
    this._viewerFocus = null;
    this.geoFineStep = false; // 0.33.0 — 수동 보정 0.05m 미세 스텝
    // 다중 제작자 질서·현실 공간 레이어 (0.21.0)
    this.places = [];
    this.activePlaceId = null;
    this.creatorName = PLACE_CONFIG.defaultCreatorName;
    this._creatorNameTouched = false;
    this._placeSwitchAt = 0;
    this._simReference = null;
    this.stageTheme = STAGE_CONFIG.defaultTheme;
    this._loadPlaces();
    this._projectId = null;
    this._revision = 0;
    this._lastSavedAt = null;
    this._saveState = "idle";
    this._saveMessage = "";
    this._sceneDirty = false;
    this._autosaveTimer = null;
    this._applyingScene = false;
    this._restoredScene = false;
    this._placingScene = false;
    this.walkState = null;
    this._walkKeys.clear();
    this._pendingShare = null;
    this._shareState = "idle";
    this._shareMessage = "";
    this._lastShareUrl = "";

    this._previewYaw = 0;
    this._previewPitch = 0.6;
    this._previewTarget = new THREE.Vector3(0, -1.0, -0.7);
    this._previewRadius = 3.1;

    this.pointerManager = new PointerInputManager({
      overlayTarget: this.overlayRoot,
      canvasTarget: this.sceneManager.getCanvas(),
      onDrawStart: (pointer) => this._handleDrawStart(pointer),
      onDrawMove: (pointer) => this._handleDrawMove(pointer),
      onDrawEnd: () => this._handleDrawEnd(),
      onPenSample: (sample) => this._onPenSample(sample),
      onPenHover: (pointer) => this._onPenHover(pointer),
      onPenHoverEnd: () => this._onPenHoverEnd(),
      onPenBarrel: (pointer) => this._handlePenBarrel(pointer),
      shouldIgnorePointer: (event) => this.penTracker.shouldIgnoreTouch(event, Date.now()),
    });
    this.pointerManager.attach();
    // 0.25.0 보완 — 저장된 펜 시뮬레이션 설정이 있으면 다음 실행에서도 포인터 시뮬레이터를 켜 둔다
    if (this.penTracker.simulation) this.pointerManager.setSimulatePen(true);

    // 그래픽 장치를 잃었을 때(백그라운드 장시간·메모리 부족) 안내하고 복구를 기다린다 (0.12.0)
    this._onContextLost = (event) => {
      if (event && typeof event.preventDefault === "function") event.preventDefault();
      this._contextLost = true;
      this._status("그래픽 장치(WebGL) 연결이 끊겼습니다 — 화면이 검게 보이면 잠시 뒤 자동으로 복구됩니다. 계속되면 [종료] 후 다시 열어 주세요.");
    };
    this._onContextRestored = () => {
      this._contextLost = false;
      this._syncObjects();
      this._syncSlateMesh();
      this.sceneManager.render();
      this._status("그래픽 장치를 복구했습니다 — 이어서 작업하세요.");
    };
    const canvasEl = this.sceneManager.getCanvas();
    if (canvasEl && typeof canvasEl.addEventListener === "function") {
      canvasEl.addEventListener("webglcontextlost", this._onContextLost, false);
      canvasEl.addEventListener("webglcontextrestored", this._onContextRestored, false);
    }

    this._handleResize = this._handleResize.bind(this);
    this._onXRFrame = this._onXRFrame.bind(this);
    this._onPreviewFrame = this._onPreviewFrame.bind(this);
    window.addEventListener("resize", this._handleResize);

    // 백그라운드 전환·화면 끔: 진행 중인 획을 정리하고 저장을 밀어 넣은 뒤, 복귀 때 dt가 폭주하지 않게 시계를 리셋한다
    this._onVisibilityChange = () => {
      if (typeof document === "undefined") return;
      if (document.visibilityState === "hidden") {
        this._finishCurrentStrokeAndUnlock();
        this.pointerManager.reset();
        this._placingScene = false;
        this.flushSceneSave();
      } else {
        this._lastFrameMs = 0;
        this._geoAccumulator = 0;
      }
    };
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", this._onVisibilityChange);
    }
    this._onPageHide = () => {
      this.flushSceneSave();
    };
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("pagehide", this._onPageHide);
    }

    // 앱을 다시 열면 마지막 자동 저장 장면을 불러온다(없으면 빈 장면으로 시작)
    this._restoreSavedSceneAtBoot();
    // 스케치판도 마지막 배치를 복원한다(작업대일 뿐이라 장면 JSON과 분리해 둔다)
    this._restoreSlateHint();
    // 공유 링크로 들어왔으면 그 장면을 대기시킨다(로컬 장면이 비어 있으면 바로 연다)
    this._restoreSharedSceneAtBoot();
    this._restorePackedAtBoot();
    // 이력의 기준점은 앱을 열었을 때의 장면 — 첫 되돌리기가 빈 장면으로 가지 않게 한다
    this.history.reset(this._captureHistoryState(), HISTORY_CONFIG.initialLabel);
    // 0.38.0 — 변경분(Patch) 기준 장면도 앱을 열었을 때의 장면에서 시작한다
    this.resetPatchBase("앱 시작");
  }

  _resolveStorage() {
    try {
      if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
    } catch (_) {}
    return null;
  }

  _emitState() {
    this.onStateChange(this.getStateSnapshot());
  }

  _emitStateOnly() {
    this.onStateChange(this.getStateSnapshot());
  }

  /** 장면 내용이 실제로 바뀐 시점에만 호출 — 디바운스 자동 저장을 예약한다 */
  _touchScene() {
    this._sceneDirty = true;
    if (this.collab && this.collab.active && !this._applyingRemote) {
      this.collab.sendScene(this._buildSceneData({ bumpRevision: false }));
    }
    if (!this.storage) return;
    if (this._applyingScene) return;
    if (this._autosaveTimer !== null) return;
    this._autosaveTimer = setTimeout(() => {
      this._autosaveTimer = null;
      this.flushSceneSave();
    }, SCENE_CONFIG.autosaveDebounceMs);
  }

  /** HUD 가 필요로 하는 전체 상태 — 부팅 시·탭 변화·프레임 갱신에 같이 쓴다 */
  getStateSnapshot() {
    const selectedEntity = this.entityManager.get(this.entityManager.selectedId);
    const rig = selectedEntity && selectedEntity.motion ? selectedEntity.motion : null;
    return {
      running: this.isRunning,
      mode: this.mode,
      strokeCount: this.strokeManager.getStrokeCount(),
      drawMode: this.drawMode,
      airDistanceMeters: this.airDistanceMeters,
      phoneBrushDistanceMeters: this.phoneBrushDistanceMeters,
      editMode: this.editMode,
      platformMode: this.platformMode,
      platformModeLabel: platformModeLabel(this.platformMode),
      viewer: this._viewerInfo(),
      inventory: this._inventoryInfo(),
      selectedEntityCategory: selectedEntity ? normalizeCategory(selectedEntity.category, selectedEntity.kind) : null,
      collisionPolicyLabel: selectedEntity
        ? MOTION_CONFIG.policyLabels[selectedEntity.motionPolicy || MOTION_CONFIG.conflictPolicy] || "정지"
        : null,
      consoleSummary: consoleSummary({
        zones: this.zoneManager.count(),
        entities: this.entityManager.count(),
        strokes: this.strokeManager.getStrokeCount(),
        modeLabel: platformModeLabel(this.platformMode),
      }),
      zoneCount: this.zoneManager.count(),
      entityCount: this.entityManager.count(),
      selectedZoneId: this.zoneManager.selectedId,
      selectedEntityId: this.entityManager.selectedId,
      selectedEntityHasMotion: Boolean(rig),
      motionPlaying: Boolean(selectedEntity && rig && selectedEntity.motionPlaying),
      pendingPick: this._pendingPick,
      motionSummary: rig ? describeMotion(rig) : "",
      activeLayers: rig ? rig.layers.map((layer) => layer.kind) : [],
      motionLoop: rig && rig.path ? rig.path.mode === MOTION_CONFIG.MODES.LOOP : this._routeMode === MOTION_CONFIG.MODES.LOOP,
      motionCurve: rig && rig.path ? rig.path.curve === MOTION_CONFIG.CURVES.SPLINE : this._routeCurve === MOTION_CONFIG.CURVES.SPLINE,
      anchor: this.geoManager.snapshot(),
      placingScene: this._placingScene,
      sceneInfo: this._sceneInfo(),
      slate: this.slateManager.snapshot(),
      history: this.history.summary(),
      brush: { ...this.brush },
      eraser: this.eraser,
      triggerSummary: this._triggerSummaryText(selectedEntity),
      sharedScene: {
        state: this._shareState,
        message: this._shareMessage,
        available: Boolean(this._pendingShare),
        zoneCount: this._pendingShare?.zones?.length || 0,
        entityCount: this._pendingShare?.entities?.length || 0,
        strokeCount: this._pendingShare?.strokes?.length || 0,
        lastUrlLength: this._lastShareUrl ? this._lastShareUrl.length : 0,
      },
      activeTriggerIds: [...this._collectActiveIds()],
      selectedEntityTrigger: selectedEntity ? selectedEntity.trigger || null : null,
      selectedZone: this._selectedZoneInfo(),
      snapFaceLabel: this._snapHit ? this._snapHit.label || null : null,
      zoneSnapMode: this.drawMode === DRAW_MODES.ZONE_SNAP,
      chains: { count: this.chains.length, summary: describeChains(this.chains) },
      assets: {
        count: this.assets.length,
        summary: describeAssets(this.assets),
        selectedPreset: this.selectedAssetPreset,
        selectedImageId: selectedEntity ? selectedEntity.imageId || null : null,
      },
      models: {
        count: this.models.length,
        summary: describeModels(this.models),
        selectedPreset: this.selectedModelPreset,
        selectedModelId: selectedEntity ? selectedEntity.modelId || null : null,
        list: this.models.map((model) => ({ id: model.id, name: model.name, format: model.format, optimization: model.optimization || null })),
      },
      modelOptimize: this._lastModelOptimize
        ? { summary: this._lastModelOptimize.message || describeOptimizeReport(this._lastModelOptimize), report: { ...this._lastModelOptimize } }
        : null,
      gizmo: {
        mode: this.gizmoMode,
        snap: Boolean(this.gizmoSnap),
        fine: Boolean(this.gizmoSnap && this.gizmoFineSnap),
        visible: Boolean(selectedEntity && this.isRunning),
        activeAxis: this._gizmoDrag ? this._gizmoDrag.axis : null,
      },
      selection: this._selectionInfo(),
      // 0.43.0 — 선택 개체 정밀 이동(방향키) 사용 가능 여부·현재 보폭
      nudge: this._nudgeInfo(selectedEntity),
      pilot: pilotSnapshot(this.pilotState),
      pilotMode: this.drawMode === DRAW_MODES.PILOT,
      pen: this.penTracker.snapshot(),
      favorites: this._favoritesInfo(),
      room: this._roomInfo(),
      creator: { name: this.creatorName },
      places: {
        count: this.places.length,
        activeId: this.activePlaceId,
        summary: describePlaces(this.places, this.activePlaceId),
        list: this.places.map((place) => ({ id: place.id, name: place.name, radiusMeters: place.radiusMeters, active: place.id === this.activePlaceId })),
      },
      theme: this.stageTheme,
      themeLabel: (STAGE_CONFIG.themes.find((t) => t.id === this.stageTheme) || STAGE_CONFIG.themes[0]).label,
      selectedEntityText: selectedEntity && selectedEntity.text ? { ...selectedEntity.text } : null,
      bannerText: this.bannerText,
      stickerGlyph: this.stickerGlyph,
      gridSnap: Boolean(this.gridSnap),
      outliner: this._outlinerInfo(),
      template: this.sceneTemplate || null,
      templates: TEMPLATE_CONFIG.list,
      qr: this._qr
        ? {
            ready: Boolean(this._qr.svg),
            url: this._qr.url,
            version: this._qr.qrVersion || 0,
            bytes: this._qr.bytes || 0,
            tooLong: Boolean(this._qr.tooLong),
            message: this._qr.message || "",
          }
        : null,
      collab: this.collab.snapshot(),
      gaze: this._gazeProgress
        ? {
            active: true,
            targetId: this._gazeProgress.entityId,
            progress: Math.round(this._gazeProgress.progress * 100) / 100,
            label: this._gazeLabel(this._gazeProgress.entityId),
          }
        : { active: false, targetId: null, progress: 0, label: "" },
      walk: { active: Boolean(this.walkState), eyeHeight: WALK_CONFIG.eyeHeightMeters },
      perf: { fps: Math.round(this._fps.value), adjusted: Boolean(this._fps.adjusted) },
      diagnostics: this._lastDiagnostics ? { text: this._lastDiagnostics.text, copied: Boolean(this._lastDiagnostics.copied) } : null,
      clearZonesArmed: Boolean(this._pendingClearZonesUntil && Date.now() < this._pendingClearZonesUntil),
      geoFineStep: Boolean(this.geoFineStep),
      ai: {
        log: (this._aiLog || []).map((entry) => ({ ...entry })),
        externalSummary: this._aiExternalSummary || AI_COMMAND_CONFIG.notice,
        externalConfigured: Boolean(this._aiExternalConfigured),
      },
      security: this._securityInfo(),
      audit: this._auditInfo(),
      telemetry: this._telemetryInfo(),
      sync: this._syncInfo(),
      field: this._fieldInfo(),
      // 0.44.0 — QR·마커 현장 고정(앵커 목록·보정 상태·신뢰도·스캔 지원 여부)
      marker: this._markerInfo(),
    };
  }

  // ===================== 현장 안정성 (0.40.0) — 앵커 신뢰도·성능 예산·세이프 모드 =====================

  /** 최근 GPS fix 표본을 링 버퍼에 남긴다(드리프트 추정용) */
  _recordAnchorSample(now = Date.now()) {
    if (!this.geoManager) return;
    const snap = this.geoManager.snapshot();
    if (!snap || !Number.isFinite(snap.latitude) || !Number.isFinite(snap.longitude) || snap.status === "off") return;
    if (!Array.isArray(this._anchorSamples)) this._anchorSamples = [];
    this._anchorLastFixAt = now;
    const prev = this._anchorSamples[this._anchorSamples.length - 1];
    if (prev && prev.lat === snap.latitude && prev.lon === snap.longitude) {
      prev.at = now;
      prev.accuracyM = snap.accuracyM;
      return;
    }
    this._anchorSamples.push({ lat: snap.latitude, lon: snap.longitude, accuracyM: snap.accuracyM, at: now });
    while (this._anchorSamples.length > FIELD_CONFIG.anchor.sampleWindow) this._anchorSamples.shift();
  }

  /** 앵커 신뢰도 점수·드리프트·안내 — 기술자 상세 진단과 뷰어 배지가 함께 쓴다 */
  getAnchorConfidence(now = Date.now()) {
    return evaluateAnchorConfidence({
      snapshot: this.geoManager.snapshot(),
      samples: this._anchorSamples || [],
      lastFixAt: this._anchorLastFixAt || null,
      nowMs: now,
    });
  }

  _strokePointCount() {
    const strokes = (this.strokeManager && this.strokeManager.strokes) || [];
    // 상태 갱신마다 전 획을 다시 세지 않도록 (개수·처음·끝 id)로 캐시한다 — 완료된 획의 점 배열은 불변
    const key = strokes.length === 0 ? "0" : `${strokes.length}|${strokes[0].id}|${strokes[strokes.length - 1].id}`;
    if (this._strokePointCache && this._strokePointCache.key === key) return this._strokePointCache.value;
    let total = 0;
    for (const stroke of strokes) {
      const pts = stroke && (stroke.localPoints || stroke.points);
      if (Array.isArray(pts)) total += pts.length;
    }
    this._strokePointCache = { key, value: total };
    return total;
  }

  /** 성능 예산 — 개체·구역·획·점·모델·자산의 추정 메모리와 경고·제안 */
  getPerfBudget() {
    const budget = evaluatePerfBudget({
      zones: this.zoneManager.count(),
      entities: this.entityManager.count(),
      strokes: this.strokeManager.getStrokeCount(),
      strokePoints: this._strokePointCount(),
      models: this.models || [],
      assets: this.assets || [],
      fps: this._fps ? this._fps.value : 0,
      safeMode: Boolean(this.safeMode),
    });
    return { ...budget, safeMode: Boolean(this.safeMode) };
  }

  _fieldInfo() {
    const anchor = this.getAnchorConfidence();
    const perf = this.getPerfBudget();
    const markerHealth = this.getMarkerAnchorHealth();
    return {
      anchor,
      // 일반 사용자 뷰에 띄우는 최소 배지 — 위치 보정이 켜져 있을 때만 글자가 있다
      viewerAnchorBrief: anchor.viewerBrief,
      viewerAnchorLevel: anchor.level,
      perf,
      safeMode: Boolean(this.safeMode),
      safeModeAvailable: Boolean(this.security && this.security.can("perf").allowed),
      markerHealth,
      viewerMarkerBrief: markerHealth.viewerBrief || "",
      viewerMarkerLevel: markerHealth.level || "unknown",
    };
  }

  /** 세이프 모드 — 그림·3D 모델·포스터를 가려 프레임을 확보한다(데이터는 그대로, 언제든 해제) */
  toggleSafeMode(on = null) {
    if (!this._guard("perf", "perf.action", { target: "safeMode" })) return null;
    const next = on === null ? !this.safeMode : Boolean(on);
    if (next === this.safeMode) return this.safeMode;
    const before = this.safeMode ? "켜짐" : "꺼짐";
    this.safeMode = next;
    this._audit("perf.action", { target: "safeMode", before, after: next ? "켜짐" : "꺼짐" });
    this._syncObjects();
    this._emitState();
    this._status(
      next
        ? "세이프 모드 켜짐 — 그림·3D 모델·포스터를 잠시 가려 화면을 가볍게 했습니다(콘텐츠는 그대로)."
        : "세이프 모드 꺼짐 — 그림·3D 모델·포스터를 다시 표시합니다."
    );
    return next;
  }

  /** 오래된 획부터 덜어내 메모리·프레임을 확보한다(최신 획은 유지, 되돌리기 1단계) */
  trimOldestStrokes({ keepRatio = FIELD_CONFIG.perf.trimKeepRatio, maxStrokes = null } = {}) {
    if (!this._guard("perf", "perf.action", { target: "trimStrokes" })) return { ok: false, code: "forbidden" };
    const strokes = this.strokeManager.strokes || [];
    const total = strokes.length;
    if (total === 0) {
      this._status("덜어낼 획이 없습니다.");
      return { ok: false, reason: "empty" };
    }
    const ratio = Math.min(1, Math.max(0.05, Number(keepRatio) || FIELD_CONFIG.perf.trimKeepRatio));
    const explicit = Number.isFinite(maxStrokes) && maxStrokes >= 0 ? Math.floor(maxStrokes) : null;
    const keep = explicit !== null ? Math.min(total, explicit) : Math.max(1, Math.floor(total * ratio));
    const removeCount = total - keep;
    if (removeCount <= 0) {
      this._status(`획 ${total}개 — 기준(${explicit !== null ? explicit : Math.floor(ratio * 100) + "%"}) 안이라 덜어낼 것이 없습니다.`);
      return { ok: false, reason: "nothing", total };
    }
    const beforePoints = this._strokePointCount();
    const removedIds = strokes.slice(0, removeCount).map((stroke) => stroke.id);
    for (const id of removedIds) this.strokeManager.removeById(id);
    const afterPoints = this._strokePointCount();
    this._recordHistory("오래된 획 정리", {
      action: "perf.action",
      target: `획 ${removeCount}개`,
      before: `획 ${total}(${beforePoints.toLocaleString("ko-KR")}점)`,
      after: `획 ${keep}(${afterPoints.toLocaleString("ko-KR")}점)`,
    });
    this._syncObjects();
    this._touchScene();
    this._status(`오래된 획 ${removeCount}개를 덜어냈습니다 — 획 ${keep}개 · 점 ${afterPoints.toLocaleString("ko-KR")}개 (되돌리기로 복구 가능).`);
    this._emitState();
    return { ok: true, removed: removeCount, remaining: keep, beforePoints, afterPoints, removedIds };
  }

  // ===================== QR·마커 현장 고정(Anchor) (0.44.0) =====================

  _markerProjectId() {
    if (!this._projectId) this._projectId = createProjectId();
    return this._projectId;
  }

  _markerZones() {
    return this.zoneManager.list().map((zone) => ({ id: zone.id, label: zone.label }));
  }

  /** 마커 앵커를 바꿀 수 있는지 — viewer 모드에서는 항상 막고, 관리 콘솔에서는 can('anchor') */
  _markerCanEdit() {
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      return {
        allowed: false,
        code: "viewer_mode",
        message: "일반 사용자 뷰에서는 마커 앵커를 바꿀 수 없습니다 — 관리자·설계자·기술자 모드에서 하세요.",
      };
    }
    const verdict = this.security.can("anchor");
    if (!verdict.allowed) return { allowed: false, code: verdict.code, message: verdict.message };
    return { allowed: true, code: "ok", message: "" };
  }

  /** 마커 앵커 변경 권한 가드 — 막히면 상태줄로 알리고 거부 기록을 남긴다 */
  _guardMarker(action, target = "") {
    if (this.security && this.security.getState().pinSet && !this.security.getState().locked) this.touchConsoleActivity();
    const verdict = this._markerCanEdit();
    if (verdict.allowed) return true;
    this._status(verdict.message);
    this._audit(action, { target, result: "denied", detail: `anchor: ${verdict.message}` });
    this._emitStateOnly();
    return false;
  }

  /** 브라우저 내장 BarcodeDetector + 카메라 접근이 있는지 (Android Chrome 등) */
  isMarkerScanSupported() {
    try {
      if (typeof window === "undefined" || typeof window.BarcodeDetector !== "function") return false;
      if (typeof navigator === "undefined" || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") return false;
      return true;
    } catch (_) {
      return false;
    }
  }

  getMarkerAnchors() {
    return this.markerAnchors.map((a) => ({ ...a, worldOffset: { ...a.worldOffset } }));
  }

  /** 마커 앵커 신뢰도 — 인식·보정 상태를 점수(0~100)로 추정한다(실측 SLAM 아님) */
  getMarkerAnchorHealth(anchorId = null) {
    const st = this._markerState;
    const id = anchorId || st.activeId || st.selectedId;
    const anchor = findMarkerAnchor(this.markerAnchors, id);
    if (!anchor) return evaluateMarkerAnchorHealth({ anchor: null, nowMs: Date.now() });
    const applied = st.activeId === anchor.id && Boolean(st.appliedAt);
    return evaluateMarkerAnchorHealth({
      anchor,
      sceneId: this._projectId || "",
      zoneIds: this.zoneManager.list().map((zone) => zone.id),
      applied,
      transform: applied ? st.transform : null,
      simulated: applied ? Boolean(st.simulated) : false,
      source: applied ? st.source : "",
      appliedAt: applied ? st.appliedAt : null,
      nowMs: Date.now(),
    });
  }

  _markerInfo() {
    const st = this._markerState;
    const zones = this._markerZones();
    const activeAnchor = findMarkerAnchor(this.markerAnchors, st.activeId);
    const selectedAnchor = findMarkerAnchor(this.markerAnchors, st.selectedId);
    const health = this.getMarkerAnchorHealth(st.activeId || st.selectedId);
    const healthList = {};
    for (const anchor of this.markerAnchors) {
      const h = this.getMarkerAnchorHealth(anchor.id);
      healthList[anchor.id] = { level: h.level, label: h.label, score: h.score, available: h.available };
    }
    const verdict = this._markerCanEdit();
    return {
      count: this.markerAnchors.length,
      anchors: this.markerAnchors.map((a) => ({ ...a, worldOffset: { ...a.worldOffset } })),
      zones,
      selectedId: st.selectedId,
      selectedAnchor: selectedAnchor ? { ...selectedAnchor, worldOffset: { ...selectedAnchor.worldOffset } } : null,
      activeId: st.activeId,
      activeAnchor: activeAnchor ? { ...activeAnchor, worldOffset: { ...activeAnchor.worldOffset } } : null,
      applied: Boolean(st.activeId && st.appliedAt),
      sessionOnly: Boolean(st.sessionOnly),
      simulated: Boolean(st.simulated),
      source: st.source || "",
      message: st.message || "",
      summary: describeMarkerAnchors(this.markerAnchors, st.activeId, st.selectedId, zones),
      health,
      healthDetail: health.detail || "",
      healthLevel: health.level || "unknown",
      healthLabel: health.label || "",
      healthList,
      transform: st.transform
        ? { ...st.transform, origin: st.transform.origin ? { position: [...st.transform.origin.position], rotationY: st.transform.origin.rotationY } : null }
        : null,
      transformSummary: st.transform ? describeMarkerTransform(st.transform) : "마커 보정 상태 — 아직 적용 전",
      canEdit: verdict.allowed,
      canEditReason: verdict.allowed ? "" : verdict.message,
      scanSupported: this.isMarkerScanSupported(),
      scanning: Boolean(this._markerScan),
      historyLabels: { ...MARKER_CONFIG.history },
    };
  }

  /** 새 마커 기본 위치(장면 로컬) — 선택한 구역 중심, 없으면 카메라 자리(바닥 투영), 없으면 원점 */
  _defaultMarkerWorldOffset() {
    const origin = this.anchorManager.origin;
    const zone = this.zoneManager.get(this.zoneManager.selectedId);
    if (zone && Array.isArray(zone.center)) return worldToLocalPoint(zone.center, origin);
    const cam = this.sceneManager && this.sceneManager.camera;
    if (cam && cam.position && Number.isFinite(cam.position.x)) {
      const local = worldToLocalPoint([cam.position.x, cam.position.y, cam.position.z], origin);
      return [local[0], 0, local[2]];
    }
    return [0, 0, 0];
  }

  /** + 마커 앵커 추가 — 현재 장면 원점 기준으로 마커 자리·구역·크기를 등록한다 */
  addMarkerAnchor(input = {}) {
    const label = typeof input.label === "string" ? input.label.trim() : "";
    if (!this._guardMarker("anchor.marker.add", label ? `마커 ${label}` : "새 마커")) return { ok: false, code: "forbidden" };
    const zonesBefore = this.zoneManager.list();
    const zoneIdInput = input.zoneId !== undefined ? input.zoneId : this.zoneManager.selectedId || null;
    let zoneId = null;
    if (zoneIdInput !== null && zoneIdInput !== undefined && zoneIdInput !== "") {
      const zone = this.zoneManager.get(zoneIdInput);
      if (!zone) {
        this._status("연결할 구역을 찾을 수 없습니다.");
        return { ok: false, code: "zone_not_found", message: "연결할 구역을 찾을 수 없습니다." };
      }
      zoneId = zone.id;
    }
    const worldOffset = input.worldOffset !== undefined ? input.worldOffset : this._defaultMarkerWorldOffset();
    const created = createMarkerAnchor(
      { ...input, zoneId, worldOffset },
      { sceneId: this._markerProjectId(), existing: this.markerAnchors }
    );
    if (!created.ok) {
      this._status(created.message);
      return created;
    }
    this.markerAnchors = [...this.markerAnchors, created.anchor];
    this._markerState.selectedId = created.anchor.id;
    const zoneLabel = zoneId ? zonesBefore.find((z) => z.id === zoneId)?.label || zoneId : "구역 없음";
    this._recordHistory(MARKER_CONFIG.history.addLabel, {
      action: "anchor.marker.add",
      target: `${created.anchor.id} ${created.anchor.label}`,
      before: `마커 ${this.markerAnchors.length - 1}개`,
      after: `마커 ${this.markerAnchors.length}개 · ${created.anchor.label} (${zoneLabel} · ${formatMarkerSizeCm(created.anchor.physicalSizeM)} · ${created.anchor.yawDeg}°)`,
      detail: created.anchor.codePayload,
    });
    this._touchScene();
    this._status(
      `마커 앵커를 등록했습니다 — '${created.anchor.label}' (${zoneLabel} · ${formatMarkerSizeCm(created.anchor.physicalSizeM)}) · 테스트용 QR 카드를 인쇄해 현장 자리에 붙이세요.`
    );
    return { ok: true, anchor: { ...created.anchor, worldOffset: { ...created.anchor.worldOffset } } };
  }

  selectMarkerAnchor(id) {
    const anchor = findMarkerAnchor(this.markerAnchors, id);
    if (!anchor) {
      this._status("마커 앵커를 찾을 수 없습니다.");
      return false;
    }
    this._markerState.selectedId = anchor.id;
    this._emitStateOnly();
    return true;
  }

  /** 마커 앵커 수정 — 이름·구역·크기·방향·위치(절대값 또는 증분) */
  updateMarkerAnchor(id, patch = {}) {
    const anchor = findMarkerAnchor(this.markerAnchors, id || this._markerState.selectedId);
    if (!anchor) {
      this._status("수정할 마커 앵커를 선택하세요.");
      return { ok: false, code: "not_found", message: "수정할 마커 앵커를 선택하세요." };
    }
    if (!this._guardMarker("anchor.marker.update", `${anchor.id} ${anchor.label}`)) return { ok: false, code: "forbidden" };
    if (patch && patch.zoneId !== undefined && patch.zoneId !== null && patch.zoneId !== "") {
      if (!this.zoneManager.get(patch.zoneId)) {
        this._status("연결할 구역을 찾을 수 없습니다.");
        return { ok: false, code: "zone_not_found", message: "연결할 구역을 찾을 수 없습니다." };
      }
    }
    const result = updateMarkerAnchorRecord(this.markerAnchors, anchor.id, patch, { sceneId: this._markerProjectId() });
    if (!result.ok) {
      this._status(result.message);
      return result;
    }
    if (!result.changed) {
      this._emitStateOnly();
      return { ok: true, changed: false, anchor: { ...result.anchor, worldOffset: { ...result.anchor.worldOffset } } };
    }
    this.markerAnchors = this.markerAnchors.map((a) => (a.id === anchor.id ? result.anchor : a));
    const fmt = (a) => `${a.label} · ${a.zoneId || "구역 없음"} · ${formatMarkerSizeCm(a.physicalSizeM)} · ${a.yawDeg}° · (${a.worldOffset.x}, ${a.worldOffset.y}, ${a.worldOffset.z})`;
    this._recordHistory(MARKER_CONFIG.history.updateLabel, {
      action: "anchor.marker.update",
      target: `${anchor.id} ${result.anchor.label}`,
      before: fmt(anchor),
      after: fmt(result.anchor),
      detail: result.anchor.codePayload,
    });
    this._touchScene();
    return { ok: true, changed: true, anchor: { ...result.anchor, worldOffset: { ...result.anchor.worldOffset } } };
  }

  nudgeMarkerAnchorSize(id, direction) {
    return this.updateMarkerAnchor(id, { sizeDeltaM: (direction < 0 ? -1 : 1) * MARKER_CONFIG.sizeStepM });
  }

  rotateMarkerAnchorYaw(id, direction) {
    return this.updateMarkerAnchor(id, { yawDeltaDeg: (direction < 0 ? -1 : 1) * MARKER_CONFIG.yawStepDeg });
  }

  nudgeMarkerAnchorOffset(id, axis, sign) {
    return this.updateMarkerAnchor(id, { nudge: { axis, deltaM: (sign < 0 ? -1 : 1) * MARKER_CONFIG.offsetStepM } });
  }

  resetMarkerAnchorOffset(id) {
    return this.updateMarkerAnchor(id, { worldOffset: { x: 0, y: 0, z: 0 } });
  }

  removeMarkerAnchor(id) {
    const anchor = findMarkerAnchor(this.markerAnchors, id || this._markerState.selectedId);
    if (!anchor) {
      this._status("삭제할 마커 앵커를 선택하세요.");
      return { ok: false, code: "not_found", message: "삭제할 마커 앵커를 선택하세요." };
    }
    if (!this._guardMarker("anchor.marker.remove", `${anchor.id} ${anchor.label}`)) return { ok: false, code: "forbidden" };
    const result = removeMarkerAnchorRecord(this.markerAnchors, anchor.id);
    if (!result.ok) {
      this._status(result.message);
      return result;
    }
    this.markerAnchors = result.list;
    if (this._markerState.selectedId === anchor.id) {
      this._markerState.selectedId = this.markerAnchors.length ? this.markerAnchors[0].id : null;
    }
    if (this._markerState.activeId === anchor.id) {
      this._markerState = {
        ...this._markerState,
        activeId: null,
        appliedAt: 0,
        detection: null,
        transform: null,
        source: "",
        simulated: false,
        sessionOnly: false,
        beforeOrigin: null,
        message: "",
      };
    }
    this._recordHistory(MARKER_CONFIG.history.removeLabel, {
      action: "anchor.marker.remove",
      target: `${anchor.id} ${anchor.label}`,
      before: `마커 ${this.markerAnchors.length + 1}개 · ${anchor.label}`,
      after: `마커 ${this.markerAnchors.length}개`,
    });
    this._touchScene();
    this._status(`마커 앵커를 삭제했습니다 — '${anchor.label}' (등록된 QR은 더 이상 이 장면에서 인식되지 않습니다).`);
    return { ok: true, removed: result.removed };
  }

  /**
   * 마커 인식 결과로 장면 원점을 보정한다.
   *  - 관리자·설계자·기술자 모드: can('anchor') 필요 · 장면 원점(localOrigin)을 바꿔 저장 · 감사 기록
   *  - 일반 사용자 뷰(viewer 모드): 이 세션에서만 시야 위치를 맞춘다(장면 데이터는 바꾸지 않음)
   */
  applyMarkerAnchor(anchorId, { detection = null, source = null } = {}) {
    const anchor = findMarkerAnchor(this.markerAnchors, anchorId);
    if (!anchor) {
      this._status("마커 앵커를 찾을 수 없습니다.");
      return { ok: false, code: "not_found", message: "마커 앵커를 찾을 수 없습니다." };
    }
    const viewerMode = this.platformMode === PLATFORM_MODES.VIEWER;
    if (!viewerMode && !this._guardMarker("anchor.marker.apply", `${anchor.id} ${anchor.label}`)) {
      return { ok: false, code: "forbidden" };
    }
    const originBefore = {
      position: [...this.anchorManager.origin.position],
      rotationY: this.anchorManager.origin.rotationY || 0,
    };
    const det = detection || simulateMarkerDetection({ anchor, origin: originBefore });
    const resolved = resolveAnchorTransform({ anchor, detection: det, previousOrigin: originBefore });
    if (!resolved.ok) {
      this._status(resolved.message);
      return resolved;
    }
    const effectiveSource = source || (det.source === "camera" ? "camera" : det.simulated ? "simulate" : "code");
    const localScene = this._buildSceneData({ bumpRevision: false });
    localScene.anchor.localOrigin = { position: [...resolved.origin.position], rotationY: resolved.origin.rotationY };
    this._applyScene(localScene, { origin: localScene.anchor.localOrigin, preserveGeo: true });
    this.history.reset(this._captureHistoryState(), MARKER_CONFIG.history.applyLabel);
    const now = Date.now();
    this._markerState = {
      selectedId: anchor.id,
      activeId: anchor.id,
      appliedAt: now,
      detection: { ...det },
      transform: resolved,
      source: effectiveSource,
      simulated: Boolean(resolved.simulated),
      sessionOnly: viewerMode,
      beforeOrigin: originBefore,
      message: "",
    };
    const sourceText = resolved.simulated ? "테스트(시뮬레이션) 인식" : effectiveSource === "camera" ? "카메라 QR 인식" : "코드 입력";
    // 체험 리포트 — 마커 인식·적용 성공은 marker_scan 으로 남긴다(익명 세션·구역·상태 코드만)
    this._recordTelemetry(TELEMETRY_CONFIG.types.MARKER_SCAN, { zoneId: anchor.zoneId || null, code: effectiveSource });
    if (viewerMode) {
      this._status(
        `QR 마커로 위치를 맞췄습니다 — '${anchor.label}' (${sourceText}) · 이 세션에서만 적용되며 장면 데이터는 바뀌지 않습니다.`
      );
    } else {
      this._touchScene();
      this._audit("anchor.marker.apply", {
        target: `${anchor.id} ${anchor.label}`,
        before: describeMarkerOrigin(originBefore),
        after: describeMarkerOrigin(resolved.origin),
        detail: `${sourceText} · 보정 ${resolved.shiftM.toFixed(2)}m / ${resolved.rotationDeltaDeg.toFixed(1)}°`,
      });
      this._status(
        `마커 앵커를 적용했습니다 — '${anchor.label}' (${sourceText}) · ${describeMarkerOrigin(resolved.origin)} · 보정 ${resolved.shiftM.toFixed(2)}m / ${resolved.rotationDeltaDeg.toFixed(1)}°`
      );
    }
    this._emitState();
    return {
      ok: true,
      anchorId: anchor.id,
      origin: { position: [...resolved.origin.position], rotationY: resolved.origin.rotationY },
      transform: resolved,
      sessionOnly: viewerMode,
    };
  }

  /** 마커 코드(페이로드 또는 마커 id) 직접 입력으로 위치 맞추기 — 자세는 테스트(시뮬레이션) 인식 */
  applyMarkerCode(text, { detection = null, source = null } = {}) {
    const found = findMarkerAnchorByCode(this.markerAnchors, text);
    if (!found.ok) {
      this._status(found.message);
      return { ok: false, code: found.code, message: found.message };
    }
    const effectiveSource = source || (detection && detection.source === "camera" ? "camera" : "simulate");
    return this.applyMarkerAnchor(found.anchor.id, { detection, source: effectiveSource });
  }

  /** [테스트 마커 인식] — 선택·적용 중인 마커를 시뮬레이션 인식으로 적용 */
  simulateMarkerRecognition(anchorId = null) {
    const id = anchorId || this._markerState.selectedId || this._markerState.activeId;
    if (!id) {
      this._status("먼저 마커 앵커를 등록하거나 선택하세요.");
      return { ok: false, code: "not_found" };
    }
    return this.applyMarkerAnchor(id, { source: "simulate" });
  }

  /** 적용 중인 마커 보정을 해제하고 적용 전 원점으로 되돌린다 */
  clearMarkerAlignment() {
    const st = this._markerState;
    if (!st.activeId) {
      this._status("적용 중인 마커 보정이 없습니다.");
      return { ok: false, code: "inactive" };
    }
    const viewerMode = this.platformMode === PLATFORM_MODES.VIEWER;
    if (!viewerMode && !this._guardMarker("anchor.marker.clear", st.activeId)) return { ok: false, code: "forbidden" };
    const activeId = st.activeId;
    if (st.beforeOrigin) {
      const localScene = this._buildSceneData({ bumpRevision: false });
      localScene.anchor.localOrigin = {
        position: [...st.beforeOrigin.position],
        rotationY: st.beforeOrigin.rotationY || 0,
      };
      this._applyScene(localScene, { origin: localScene.anchor.localOrigin, preserveGeo: true });
      this.history.reset(this._captureHistoryState(), "마커 보정 해제");
    }
    this._markerState = {
      ...this._markerState,
      activeId: null,
      appliedAt: 0,
      detection: null,
      transform: null,
      source: "",
      simulated: false,
      sessionOnly: false,
      beforeOrigin: null,
      message: "",
    };
    if (!viewerMode) {
      this._touchScene();
      this._audit("anchor.marker.clear", { target: activeId, before: "적용 중", after: "해제" });
    }
    this._status("마커 보정을 해제하고 이전 원점으로 되돌렸습니다.");
    this._emitState();
    return { ok: true };
  }

  /** 마커 QR 생성(표준 QR) — HUD 카드·저장용 */
  getMarkerQr(anchorId = null) {
    const anchor = findMarkerAnchor(this.markerAnchors, anchorId || this._markerState.selectedId);
    if (!anchor) return { ok: false, code: "not_found", message: "QR을 만들 마커 앵커를 선택하세요." };
    const qr = buildMarkerAnchorQr(anchor);
    if (!qr.ok) return qr;
    return { ...qr, anchor: { ...anchor, worldOffset: { ...anchor.worldOffset } } };
  }

  /** 현재 카메라 자세(월드) — BarcodeDetector 감지 상자로 마커 위치를 근사할 때 쓴다 */
  _cameraPoseForMarker() {
    const cam = this.sceneManager && this.sceneManager.camera;
    if (!cam) return null;
    try {
      if (typeof cam.updateMatrixWorld === "function") cam.updateMatrixWorld();
    } catch (_) {}
    const m = cam.matrixWorld && cam.matrixWorld.elements;
    if (!m) return null;
    const right = [m[0], m[1], m[2]];
    const up = [m[4], m[5], m[6]];
    const forward = [-m[8], -m[9], -m[10]];
    const pos = cam.position && Number.isFinite(cam.position.x) ? [cam.position.x, cam.position.y, cam.position.z] : [m[12], m[13], m[14]];
    if (![...right, ...up, ...forward, ...pos].every((v) => typeof v === "number" && Number.isFinite(v))) return null;
    return { position: pos, forward, right, up };
  }

  /** BarcodeDetector 감지 결과 하나 → 마커 자세 근사 → 적용 준비 */
  _markerDetectionFromScan(anchor, result, frameWidth, frameHeight) {
    const cameraPose = this._cameraPoseForMarker();
    if (!cameraPose) return { ok: false, code: "no_camera_pose", message: "카메라 자세를 읽을 수 없습니다." };
    const box = result && result.boundingBox ? result.boundingBox : null;
    const corners = result && Array.isArray(result.cornerPoints) ? result.cornerPoints : null;
    const estimated = estimateMarkerDetection({
      boundingBox: box,
      corners,
      frameWidth,
      frameHeight,
      physicalSizeM: anchor.physicalSizeM,
      cameraPose,
      fovDeg: MARKER_CONFIG.defaultFovDeg,
    });
    return estimated;
  }

  /**
   * 카메라 QR 실시간 스캔 시작 — BarcodeDetector 지원 브라우저(Android Chrome)에서만.
   * 감지되면 코드로 마커를 찾아 화면상 위치·크기로 근사 자세를 계산해 적용하고 스캔을 멈춘다.
   */
  async startMarkerScan() {
    if (this._markerScan) {
      this.stopMarkerScan();
      return { ok: false, code: "stopped" };
    }
    if (!this.isMarkerScanSupported()) {
      const message = "이 브라우저는 카메라 QR 인식(BarcodeDetector)을 지원하지 않습니다 — [테스트 마커 인식]이나 코드 직접 입력을 쓰세요.";
      this._status(message);
      this._emitStateOnly();
      return { ok: false, code: "unsupported", message };
    }
    let stream = null;
    let video = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      video = typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("marker-scan-video") : null;
      if (video) {
        video.srcObject = stream;
        video.hidden = false;
        if (typeof video.play === "function") {
          try {
            const played = video.play();
            if (played && typeof played.catch === "function") played.catch(() => {});
          } catch (_) {}
        }
      }
    } catch (_) {
      try {
        if (stream && typeof stream.getTracks === "function") stream.getTracks().forEach((track) => track.stop());
      } catch (__) {}
      const message = "카메라를 열지 못했습니다 — 카메라 권한을 허용했는지 확인해 주세요.";
      this._status(message);
      return { ok: false, code: "camera_failed", message };
    }
    let detector = null;
    try {
      detector = new window.BarcodeDetector({ formats: ["qr_code"] });
    } catch (_) {
      try {
        detector = new window.BarcodeDetector();
      } catch (__) {
        try {
          stream.getTracks().forEach((track) => track.stop());
        } catch (___) {}
        this._status("QR 인식기를 만들지 못했습니다 — [테스트 마커 인식]을 쓰세요.");
        return { ok: false, code: "detector_failed" };
      }
    }
    const scan = { stream, video, detector, timer: null, busy: false, lastMessage: "" };
    this._markerScan = scan;
    scan.timer = setInterval(async () => {
      if (!this._markerScan || this._markerScan !== scan || scan.busy) return;
      if (!video || (typeof video.readyState === "number" && video.readyState < 2)) return;
      scan.busy = true;
      try {
        const codes = await detector.detect(video);
        const hit = Array.isArray(codes) ? codes.find((c) => c && typeof c.rawValue === "string" && c.rawValue) : null;
        if (!hit) return;
        const found = findMarkerAnchorByCode(this.markerAnchors, hit.rawValue);
        if (!found.ok) {
          if (scan.lastMessage !== found.message) {
            scan.lastMessage = found.message;
            this._status(`QR을 읽었지만 이 장면의 마커가 아닙니다 — ${found.message}`);
          }
          return;
        }
        const frameWidth = Number(video.videoWidth) || 0;
        const frameHeight = Number(video.videoHeight) || 0;
        const estimated = this._markerDetectionFromScan(found.anchor, hit, frameWidth, frameHeight);
        if (this._markerScan) this.stopMarkerScan({ silent: true });
        if (estimated.ok) {
          this.applyMarkerAnchor(found.anchor.id, { detection: estimated, source: "camera" });
        } else {
          this._status(`QR은 읽었지만 카메라 자세를 계산하지 못해 코드 입력으로 처리합니다 — ${estimated.message || ""}`);
          this.applyMarkerAnchor(found.anchor.id, { detection: null, source: "simulate" });
        }
      } catch (_) {
        // 감지 실패 프레임은 무시하고 다음 주기에 다시 시도
      } finally {
        scan.busy = false;
      }
    }, MARKER_CONFIG.scanIntervalMs);
    this._status("QR 마커 스캔 중 — 현장에 붙인 QR을 카메라에 비춰 주세요.");
    this._emitState();
    return { ok: true };
  }

  stopMarkerScan({ silent = false } = {}) {
    const scan = this._markerScan;
    if (!scan) return false;
    this._markerScan = null;
    try {
      if (scan.timer) clearInterval(scan.timer);
    } catch (_) {}
    try {
      if (scan.stream && typeof scan.stream.getTracks === "function") scan.stream.getTracks().forEach((track) => track.stop());
    } catch (_) {}
    try {
      if (scan.video) {
        if (typeof scan.video.pause === "function") scan.video.pause();
        scan.video.srcObject = null;
        scan.video.hidden = true;
      }
    } catch (_) {}
    if (!silent) {
      this._status("QR 마커 스캔을 멈췄습니다.");
      this._emitState();
    }
    return true;
  }

  // ===================== 거버넌스 (0.37.0) — RBAC·콘솔 잠금·감사 로그 =====================

  _securityInfo() {
    const info = this.security.getState();
    return {
      ...info,
      consoleLocked: Boolean(info.locked || !info.consoleAccess),
      effectiveRole: this.platformMode === PLATFORM_MODES.VIEWER ? "viewer" : info.role,
    };
  }

  _auditInfo() {
    const listed = this.audit.list({ limit: 12 });
    return {
      count: listed.allCount,
      total: listed.total,
      entries: listed.entries,
      actions: listed.actions,
      filter: { ...(this._auditFilter || {}) },
    };
  }

  /** 권한 판단 — 잠긴 콘솔·역할 미달이면 {allowed:false} */
  canAction(capability) {
    return this.security.can(capability);
  }

  /** 권한이 없으면 상태줄로 알리고 거부 기록을 남긴다(있으면 true) */
  _guard(capability, action = "", { target = "", silent = false } = {}) {
    if (this.security && this.security.getState().pinSet && !this.security.getState().locked) this.touchConsoleActivity();
    const verdict = this.security.can(capability);
    if (verdict.allowed) return true;
    if (!silent) this._status(verdict.message);
    this._audit(action || "access.denied", { target, result: "denied", detail: `${capability}: ${verdict.message}` });
    this._emitStateOnly();
    return false;
  }

  /** 감사 로그 기록 — 모든 주요 상태 변경·권한 사건이 거친다 */
  _audit(action, { target = "", before = null, after = null, result = "ok", detail = "", role = null } = {}) {
    if (!this.audit) return null;
    const who = role || (this.security ? this.security.getState().role : "system");
    return this.audit.record({
      role: who,
      actor: this.creatorName || "",
      action,
      target,
      before,
      after,
      result,
      detail,
    });
  }

  /** 역할 변경(관리자 전용) — 나중에 서버가 내려준 역할을 여기에 넣는 계약 */
  changeRole(roleId) {
    if (!this._guard("security", "role.change", { target: String(roleId) })) return { ok: false, code: "forbidden" };
    if (!ROLE_IDS.includes(roleId)) return { ok: false, message: "알 수 없는 역할입니다." };
    const before = this.security.getState().role;
    const result = this.security.setRole(roleId);
    this._audit("role.change", { target: roleId, before, after: roleId, detail: result.changed ? "역할을 바꿨습니다" : "같은 역할" });
    // 역할이 일반 사용자면 일반 사용자 뷰로 내려간다(편집 도구를 내려놓는다)
    if (roleId === "viewer" && this.platformMode !== PLATFORM_MODES.VIEWER) this.setPlatformMode(PLATFORM_MODES.VIEWER);
    this._status(`역할을 “${roleMeta(roleId).label}”(으)로 바꿨습니다 — ${roleMeta(roleId).desc}`);
    this._emitState();
    return { ok: true, role: roleId, changed: result.changed };
  }

  /**
   * 0.42.0 — 기기에서 역할 칩으로 하는 전환(관리자만 쓰는 changeRole 과 구분).
   *  - 현재 관리자면 changeRole 그대로(엄격한 RBAC).
   *  - 관리자가 아닌 역할(편집자·기술자·일반 사용자)에서 다른 역할로 돌아갈 때:
   *      · PIN 이 설정돼 있으면 PIN 확인이 있어야 한다(code "need_pin").
   *      · PIN 이 없는 데모 모드에서는 누구나 관리자로 열 수 있는 상태와 같으므로 전환을 허용하고 감사에 남긴다.
   *    이렇게 하지 않으면 편집자로 바꾼 뒤 되돌릴 방법이 없어 현장 기기가 잠기는 막다른 길이 생긴다.
   */
  selectRoleForDevice(roleId, { pin = null } = {}) {
    if (!ROLE_IDS.includes(roleId)) return { ok: false, message: "알 수 없는 역할입니다." };
    const current = this.security.getState().role;
    if (roleId === current) return { ok: true, role: roleId, changed: false };
    if (current === "admin") return this.changeRole(roleId);
    const st = this.security.getState();
    if (st.pinSet && !this.security.verifyPin(pin)) {
      if (pin !== null && pin !== "") {
        this._audit("role.change", { target: roleId, result: "denied", detail: "PIN 확인 실패" });
        return { ok: false, code: "need_pin", message: "PIN 이 맞지 않습니다.", badPin: true };
      }
      this._audit("role.change", { target: roleId, result: "denied", detail: "PIN 확인 필요" });
      return { ok: false, code: "need_pin", message: "역할을 바꾸려면 콘솔 PIN 을 입력해 주세요." };
    }
    this.security.setRole(roleId);
    this._audit("role.change", { target: roleId, before: current, after: roleId, detail: st.pinSet ? "PIN 확인 후 전환" : "PIN 없는 데모 전환" });
    if (roleId === "viewer") {
      if (this.platformMode !== PLATFORM_MODES.VIEWER) this.setPlatformMode(PLATFORM_MODES.VIEWER);
    } else if (this.platformMode === PLATFORM_MODES.VIEWER && !st.locked) {
      this.setPlatformMode(PLATFORM_MODES.ADMIN);
    }
    this._status(`역할을 “${roleMeta(roleId).label}”(으)로 바꿨습니다 — ${roleMeta(roleId).desc}`);
    this._emitState();
    return { ok: true, role: roleId, changed: true };
  }

  /** 콘솔 PIN 설정(관리자 전용). 이미 PIN 이 있으면 currentPin 확인이 필요하다 */
  setConsolePin(pin, currentPin = null) {
    if (!this._guard("security", "security.pin.set")) return { ok: false, code: "forbidden" };
    const state = this.security.getState();
    if (state.pinSet && !this.security.verifyPin(currentPin)) {
      this._audit("security.pin.set", { result: "denied", detail: "기존 PIN 확인 실패" });
      this._status("기존 PIN 이 맞지 않습니다 — PIN 을 바꾸려면 현재 PIN 을 입력해 주세요.");
      return { ok: false, code: "bad_current_pin", message: "기존 PIN 이 맞지 않습니다." };
    }
    const result = this.security.setPin(pin);
    if (!result.ok) {
      this._status(result.message);
      return result;
    }
    this._audit("security.pin.set", { target: "console", before: state.pinSet ? "PIN 있음" : "PIN 없음", after: "PIN 설정됨" });
    this._status("콘솔 PIN 을 설정했습니다 — [잠그기]로 관리 콘솔을 즉시 잠글 수 있습니다.");
    this._emitState();
    return { ok: true, pinSet: true };
  }

  clearConsolePin(currentPin = null) {
    if (!this._guard("security", "security.pin.clear")) return { ok: false, code: "forbidden" };
    if (this.security.getState().pinSet && !this.security.verifyPin(currentPin)) {
      this._status("현재 PIN 을 정확히 입력해야 PIN 을 해제할 수 있습니다.");
      return { ok: false, code: "bad_current_pin", message: "현재 PIN 이 맞지 않습니다." };
    }
    this.security.clearPin();
    this._audit("security.pin.clear", { target: "console", before: "PIN 있음", after: "PIN 없음" });
    this._status("콘솔 PIN 을 해제했습니다.");
    this._emitState();
    return { ok: true, pinSet: false };
  }

  /** 관리 콘솔 즉시 잠금 — 일반 사용자 뷰로 내려가고 관리 도구를 닫는다 */
  lockConsole() {
    const result = this.security.lock();
    if (!result.ok) {
      this._status(result.message);
      return result;
    }
    if (this.platformMode !== PLATFORM_MODES.VIEWER) this.setPlatformMode(PLATFORM_MODES.VIEWER);
    this._audit("security.lock", { target: "console" });
    this._status("관리 콘솔을 잠갔습니다 — 다시 들어가려면 PIN 으로 잠금을 풀어 주세요.");
    this._emitState();
    return { ok: true, locked: true };
  }

  unlockConsole(pin, now = Date.now()) {
    const result = this.security.unlock(pin, now);
    if (!result.ok) {
      this._audit("security.unlock.failed", { result: "denied", detail: result.code || "bad_pin" });
      this._status(result.message);
      this._emitStateOnly();
      return result;
    }
    this.security.touch(now);
    this._audit("security.unlock", { target: "console" });
    this._status("잠금을 풀었습니다 — 관리 콘솔을 쓸 수 있습니다.");
    this._emitState();
    return { ok: true, locked: false };
  }

  setConsoleSessionTimeout(seconds) {
    if (!this._guard("security", "security.timeout")) return { ok: false, code: "forbidden" };
    const before = this.security.getState().sessionTimeoutSec;
    const result = this.security.setSessionTimeoutSec(Number(seconds));
    this._audit("security.timeout", { target: "session", before: `${before}초`, after: `${result.sessionTimeoutSec}초` });
    this._status(result.sessionTimeoutSec === 0 ? "세션 자동 잠금을 껐습니다 — 시간 제한 없음." : `세션 자동 잠금 — ${Math.round(result.sessionTimeoutSec / 60)}분 동안 활동이 없으면 관리 콘솔을 잠급니다.`);
    this._emitState();
    return result;
  }

  /** 세션 만료 확인(프레임·탭에서 주기적으로 호출) — 자동 잠금이 일어나면 일반 사용자 뷰로 내려간다 */
  checkConsoleSession(now = Date.now()) {
    const locked = this.security.checkSession(now);
    if (locked) {
      if (this.platformMode !== PLATFORM_MODES.VIEWER) this.setPlatformMode(PLATFORM_MODES.VIEWER);
      this._audit("security.autolock", { target: "console", detail: "세션 타임아웃" });
      this._status("활동이 없어 관리 콘솔을 자동으로 잠갔습니다 — PIN 으로 잠금을 풀어 주세요.");
      this._emitState();
    }
    return locked;
  }

  /** 사용자 활동 표시(편집·탭 등) — 세션 타임아웃 기준 시각을 갱신한다 */
  touchConsoleActivity(now = Date.now()) {
    const result = this.security.touch(now);
    if (result.autoLocked) {
      if (this.platformMode !== PLATFORM_MODES.VIEWER) this.setPlatformMode(PLATFORM_MODES.VIEWER);
      this._audit("security.autolock", { target: "console", detail: "세션 타임아웃" });
      this._status("활동이 없어 관리 콘솔을 자동으로 잠갔습니다 — PIN 으로 잠금을 풀어 주세요.");
      this._emitState();
    }
    return result;
  }

  listAuditLog(filter = {}) {
    // 읽기 조회는 감사 기록을 남기지 않는다 — 권한 없는 역할의 패널 갱신이 '거부 기록 → 상태 갱신 → 다시 조회' 루프를 만들지 않도록
    const verdict = this.security.can("auditView");
    if (!verdict.allowed) {
      return { total: 0, allCount: this.audit.entries.length, entries: [], actions: [], denied: true };
    }
    const merged = { ...filter };
    this._auditFilter = { query: merged.query || "", action: merged.action || "", role: merged.role || "", result: merged.result || "" };
    this._emitStateOnly();
    return this.audit.list(merged);
  }

  exportAuditLog(format = "json") {
    if (!this._guard("auditExport", "audit.export")) return { ok: false, code: "forbidden" };
    const isCsv = String(format).toLowerCase() === "csv";
    const data = isCsv ? this.audit.exportCsv() : this.audit.exportJson();
    const filename = `ar-space-audit-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${isCsv ? "csv" : "json"}`;
    this._audit("audit.export", { target: filename, detail: `${this.audit.entries.length}건 · ${isCsv ? "CSV" : "JSON"}` });
    this._status(`감사 로그를 ${isCsv ? "CSV" : "JSON"} 로 내보냈습니다 — ${filename} (${this.audit.entries.length}건)`);
    return { ok: true, filename, mime: isCsv ? "text/csv" : "application/json", data, count: this.audit.entries.length };
  }

  clearAuditLog() {
    if (!this._guard("auditClear", "audit.clear")) return { ok: false, code: "forbidden" };
    const removed = this.audit.clear();
    this._audit("audit.clear", { target: "audit", detail: `${removed}건 비움` });
    this._status(`감사 로그를 비웠습니다 (${removed}건).`);
    this._emitState();
    return { ok: true, removed };
  }

  // ===================== 체험 리포트 — 계측 최소선 (0.45.0) =====================
  //  세션 시작·마커 스캔·구역 진입·개체 상호작용·체험 완주를 익명 이벤트로만 남긴다.
  //  이름·전화번호·정확 GPS·카메라 프레임은 기록하지 않는다(src/core/telemetry.js 화이트리스트).

  _telemetryDeviceKind() {
    try {
      if (typeof navigator !== "undefined" && typeof navigator.userAgent === "string") return classifyDevice(navigator.userAgent);
    } catch (_) {}
    return "other";
  }

  /** 체험 리포트 상태 스냅샷 — 요약(캐시)·최근 이벤트·권한·저장 상태 */
  _telemetryInfo() {
    if (this._telemetryDirty || !this._telemetrySummaryCache) {
      this._telemetrySummaryCache = this.telemetry.summary();
      this._telemetryDirty = false;
    }
    const summary = this._telemetrySummaryCache;
    const zoneName = new Map(this.zoneManager.list().map((zone) => [zone.id, zone.label]));
    const zones = summary.zones.map((row) => ({ ...row, label: zoneName.get(row.zoneId) || "", exists: zoneName.has(row.zoneId) }));
    return {
      summary: { ...summary, zones },
      recent: this.telemetry.events.slice(-TELEMETRY_CONFIG.uiRecentLimit).map((event) => ({ ...event, typeLabel: TELEMETRY_CONFIG.typeLabels[event.type] || event.type })),
      storageOk: this.telemetry.storageOk,
      device: this._telemetryDeviceKind(),
      canView: this.security.can("telemetryView").allowed,
      canExport: this.security.can("telemetryExport").allowed,
      canClear: this.security.can("telemetryClear").allowed,
      version: 1,
    };
  }

  /** 현재 세션 ID 확보 — 체험(미리보기·AR) 시작 전 관리 콘솔에서 먼저 기록해도 익명 세션을 하나 만든다 */
  _ensureTelemetrySession() {
    if (!this._telemetrySessionId) this._telemetrySessionId = createSessionId();
    return this._telemetrySessionId;
  }

  /** 체험(미리보기/AR) 시작 = 새 익명 세션 — AR 지원 여부·굵은 기기 유형만 함께 남긴다 */
  _startTelemetrySession(mode) {
    if (!this.telemetry) return "";
    const sid = createSessionId();
    this._telemetrySessionId = sid;
    const arSupported = Boolean(this._xrSupported);
    const res = this.telemetry.record(TELEMETRY_CONFIG.types.SESSION_START, {
      sid,
      code: mode === "ar" ? "ar" : "preview",
      device: this._telemetryDeviceKind(),
      ar: mode === "ar" ? true : arSupported,
    });
    if (res && res.ok) this._telemetryDirty = true;
    return sid;
  }

  /** 이벤트 1건 기록 — 허용된 type 만 통과하며, 완주 조건을 만족하면 experience_complete 를 잇따라 남긴다 */
  _recordTelemetry(type, { zoneId = null, code = "" } = {}) {
    if (!this.telemetry) return null;
    const sid = this._ensureTelemetrySession();
    const res = this.telemetry.record(type, { sid, zoneId, code });
    if (res && res.ok) {
      this._telemetryDirty = true;
      this._maybeCompleteExperience();
    }
    return res;
  }

  /** 공개 훅 — 체험·미션 흐름이 이벤트를 남길 때 호출(완주 experience_complete 포함) */
  recordTelemetryEvent(type, { zoneId = null, code = "" } = {}) {
    return this._recordTelemetry(type, { zoneId, code });
  }

  /** 체험 완주 판정 — 세션 시작 후 모든 구역 진입 + 개체 상호작용(또는 구역 없으면 상호작용)이면 1회만 기록 */
  _maybeCompleteExperience() {
    if (!this.telemetry || !this._telemetrySessionId) return null;
    const sid = this._telemetrySessionId;
    if (this._telemetryCompletedSessions.has(sid)) return null;
    const zoneIds = this.zoneManager.list().map((zone) => zone.id);
    const verdict = evaluateExperienceCompletion({ events: this.telemetry.events, sessionId: sid, zoneIds });
    if (!verdict.complete) return null;
    this._telemetryCompletedSessions.add(sid);
    const res = this.telemetry.record(TELEMETRY_CONFIG.types.EXPERIENCE_COMPLETE, { sid, code: verdict.reason });
    if (res && res.ok) this._telemetryDirty = true;
    return res;
  }

  /** 체험 리포트 조회 — 읽기는 감사 항목을 남기지 않는다(갱신 루프 방지) */
  getTelemetryReport() {
    const verdict = this.security.can("telemetryView");
    if (!verdict.allowed) return { denied: true, summary: null, events: [] };
    return {
      denied: false,
      summary: this.telemetry.summary(),
      events: this.telemetry.events.map((event) => ({ ...event })),
      storageOk: this.telemetry.storageOk,
    };
  }

  /** 체험 리포트 내보내기(JSON·CSV) — telemetryExport 권한 + 감사 기록 */
  exportTelemetry(format = "json") {
    if (!this._guard("telemetryExport", "telemetry.export")) return { ok: false, code: "forbidden" };
    const isCsv = String(format).toLowerCase() === "csv";
    const count = this.telemetry.events.length;
    const data = isCsv
      ? this.telemetry.toCsv()
      : this.telemetry.toJson({ appVersion: APP_VERSION, schemaVersion: SCHEMA_VERSION });
    const filename = `ar-space-telemetry-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${isCsv ? "csv" : "json"}`;
    this._audit("telemetry.export", { target: filename, detail: `${count}건 · ${isCsv ? "CSV" : "JSON"}` });
    this._status(`체험 리포트를 ${isCsv ? "CSV" : "JSON"} 로 내보냈습니다 — ${filename} (${count}건)`);
    return { ok: true, filename, mime: isCsv ? "text/csv" : "application/json", data, count };
  }

  /** 체험 리포트 기록 초기화 — telemetryClear 권한 + 감사 기록 */
  clearTelemetryLog() {
    if (!this._guard("telemetryClear", "telemetry.clear")) return { ok: false, code: "forbidden" };
    const removed = this.telemetry.clear();
    this._telemetryDirty = true;
    this._telemetrySummaryCache = null;
    this._telemetryCompletedSessions.clear();
    this._audit("telemetry.clear", { target: "telemetry", detail: `${removed}건 비움` });
    this._status(`체험 리포트 기록을 초기화했습니다 (${removed}건).`);
    this._emitState();
    return { ok: true, removed };
  }

  // ===================== 동기화 어댑터·변경분(Patch) (0.38.0) =====================
  //  저장/불러오기는 어댑터(LocalSceneAdapter 기본 · RemoteSceneAdapter 계약)를 거치고,
  //  여러 기기·사람 사이에는 리비전 기준 변경분(Patch)만 주고받아 3-way 병합한다.

  _syncInfo() {
    const adapter = this.syncAdapter && typeof this.syncAdapter.getStatus === "function" ? this.syncAdapter.getStatus() : null;
    const pending = this._pendingPatch ? this._pendingPatch.preview : null;
    return {
      contractVersion: SYNC_CONTRACT_VERSION,
      adapterId: this.syncAdapter ? this.syncAdapter.id : "local",
      adapter,
      adapters: listSyncAdapters(),
      remote: this.remoteAdapter ? this.remoteAdapter.getStatus() : null,
      base: this._patchBaseInfo ? { ...this._patchBaseInfo } : null,
      pendingPatch: pending ? { ...pending } : null,
      lastExport: this._lastPatchExport ? { ...this._lastPatchExport } : null,
      lastMerge: this._lastPatchMerge ? { ...this._lastPatchMerge } : null,
    };
  }

  getSyncStatus() {
    return this._syncInfo();
  }

  /** 리뷰·문서용 어댑터 계약(인터페이스·로컬/원격 기대 동작) */
  getSyncAdapterContract() {
    return syncAdapterContract();
  }

  /** 변경분(Patch)의 기준 장면을 지금 장면으로 다시 잡는다 */
  resetPatchBase(label = "기준") {
    const scene = this._buildSceneData({ bumpRevision: false });
    this._patchBaseScene = JSON.parse(JSON.stringify(scene));
    this._patchBaseInfo = { revision: scene.revision, at: Date.now(), label };
    return { ...this._patchBaseInfo };
  }

  /** 어댑터 선택 — 현재는 로컬만 연결되어 있고 원격은 계약·미연동임을 정직하게 알린다 */
  async setSyncAdapter(adapterId) {
    if (adapterId === "local") {
      this._status("로컬 저장소 어댑터를 사용합니다 — 이 기기의 브라우저에 자동 저장합니다.");
      this._emitState();
      return { ok: true, adapter: "local", status: this.syncAdapter.getStatus() };
    }
    if (adapterId === "remote" || adapterId === "http") {
      const probe = await this.remoteAdapter.connect();
      if (!probe.connected) {
        this._status(probe.message || "원격 동기화 서버가 아직 연동되지 않았습니다.");
        this._emitState();
        return { ok: false, code: probe.code || "not_connected", adapter: "local", message: probe.message };
      }
      this.syncAdapter = this.remoteAdapter;
      this._status("원격 동기화 어댑터에 연결했습니다.");
      this._emitState();
      return { ok: true, adapter: "remote" };
    }
    return { ok: false, code: "unknown_adapter", message: "알 수 없는 어댑터입니다." };
  }

  /** 원격 어댑터 연결 시도(엔드포인트 점검) — 서버 미연동 시 not_connected 를 그대로 돌려준다 */
  async probeRemoteSync({ endpoint = null, token = null, fetchImpl = null } = {}) {
    const adapter = new RemoteSceneAdapter({ endpoint, token, fetchImpl });
    const result = await adapter.connect();
    this._remoteProbe = { ...result, endpoint: adapter.endpoint, at: Date.now() };
    this._emitStateOnly();
    return { ...result, adapter: adapter.describe() };
  }

  /**
   * 기준 장면 이후의 변경분(Patch)을 만든다. 성공하면 기준 장면을 지금 장면으로 옮겨 다음 내보내기는 증분이 된다.
   * 반환: { ok, filename, json, patch } | { ok:false, reason }
   */
  exportScenePatch({ note = "" } = {}) {
    if (!this._guard("sync", "sync.patch.export")) return { ok: false, code: "forbidden" };
    if (!this._patchBaseScene) this.resetPatchBase("기준");
    const base = this._patchBaseScene;
    const target = this._buildSceneData({ bumpRevision: false });
    const patch = createScenePatch(base, target, { note });
    if (!patchHasChanges(patch)) {
      this._status(`기준(r${this._patchBaseInfo ? this._patchBaseInfo.revision : "?"}) 이후 바뀐 내용이 없습니다 — 구역·개체·그림 등을 편집한 뒤 다시 내보내세요.`);
      return { ok: false, reason: "empty", patch };
    }
    const s = patch.summary;
    const filename = `ar-space-patch-${target.projectId || "project"}-r${patch.baseRevision ?? "?"}-to-r${patch.targetRevision ?? "?"}.json`;
    const json = JSON.stringify(patch, null, 2);
    this._lastPatchExport = {
      at: Date.now(),
      filename,
      baseRevision: patch.baseRevision,
      targetRevision: patch.targetRevision,
      summary: s,
      bytes: json.length,
    };
    this._patchBaseScene = JSON.parse(JSON.stringify(target));
    this._patchBaseInfo = { revision: target.revision, at: Date.now(), label: "내보냄" };
    this._audit("sync.patch.export", {
      target: filename,
      before: `기준 r${patch.baseRevision ?? "?"}`,
      after: `r${patch.targetRevision ?? "?"} · 구역 ${s.zones.total} · 개체 ${s.entities.total} · 연쇄 ${s.chains.total} · 선 ${s.strokes.total} · 설정 ${s.settings}`,
    });
    this._status(`변경분(Patch)을 만들었습니다 — 구역 ${s.zones.total} · 개체 ${s.entities.total} · 연쇄 ${s.chains.total} · 선 ${s.strokes.total} · 설정 ${s.settings} (${filename})`);
    this._emitState();
    return { ok: true, filename, json, patch };
  }

  /**
   * 변경분(Patch) JSON 문자열(또는 객체)을 받아 현재 장면과의 충돌을 미리 계산해 둔다(상태는 바꾸지 않는다).
   */
  importScenePatch(textOrObject) {
    const parsed = parseScenePatch(textOrObject);
    if (!parsed.ok) {
      this._status(`변경분(Patch)을 읽지 못했습니다 — ${parsed.error}`);
      return { ok: false, error: parsed.error };
    }
    const current = this._buildSceneData({ bumpRevision: false });
    const preview = previewPatchMerge(current, parsed.patch);
    this._pendingPatch = { patch: parsed.patch, preview, at: Date.now() };
    const c = preview.counts;
    this._status(
      `변경분(Patch) 미리보기 — 적용 ${c.changes}건(추가 ${c.add} · 수정 ${c.update} · 삭제 ${c.remove})${c.conflicts > 0 ? ` · ⚠ 충돌 ${c.conflicts}건` : " · 충돌 없음"} — [병합 적용]이나 [취소]를 골라 주세요.`
    );
    this._emitState();
    return { ok: true, preview, patch: parsed.patch };
  }

  discardScenePatch() {
    if (!this._pendingPatch) return false;
    this._pendingPatch = null;
    this._status("받은 변경분(Patch)을 취소했습니다.");
    this._emitState();
    return true;
  }

  /**
   * 대기 중인 변경분(Patch)을 현재 장면에 3-way 병합해 적용한다.
   * conflictPolicy: "local"(기본, 충돌 필드는 로컬 유지) | "incoming"(충돌 필드도 들어오는 값으로)
   */
  applyScenePatchMerge({ conflictPolicy = "local" } = {}) {
    if (!this._guard("sync", "sync.patch.denied", { target: "patch" })) return { ok: false, code: "forbidden" };
    if (!this._pendingPatch) {
      this._status("적용할 변경분(Patch)이 없습니다 — [변경분 가져오기]로 먼저 받아 주세요.");
      return { ok: false, reason: "no_patch" };
    }
    const policy = conflictPolicy === "incoming" ? "incoming" : "local";
    const patch = this._pendingPatch.patch;
    const current = this._buildSceneData({ bumpRevision: false });
    const beforeCounts = { zones: current.zones.length, entities: current.entities.length, chains: current.chains.length, strokes: current.strokes.length };
    const merged = mergePatchIntoScene(current, patch, { conflictPolicy: policy });
    // 병합 장면을 검증된 경로로 펼친다(스키마·좌표 검증·이력 재시작은 통째 교체와 동일한 규칙)
    this._applyScene(merged.scene, { origin: merged.scene.anchor && merged.scene.anchor.localOrigin ? merged.scene.anchor.localOrigin : null });
    this._projectId = merged.scene.projectId || this._projectId;
    this._revision = Math.max(0, (patch.targetRevision || merged.scene.revision || 1) - 1);
    this._sceneDirty = true;
    this.flushSceneSave({ force: true });
    const afterCounts = { zones: this.zoneManager.count(), entities: this.entityManager.count(), chains: this.chains.length, strokes: this.strokeManager.getStrokeCount() };
    this._pendingPatch = null;
    this._lastPatchMerge = {
      at: Date.now(),
      policy,
      applied: merged.applied.length,
      conflicts: merged.conflicts.length,
      keptLocal: merged.keptLocal.length,
      overwritten: merged.overwritten.length,
      revision: this._revision,
    };
    this._patchBaseScene = JSON.parse(JSON.stringify(this._buildSceneData({ bumpRevision: false })));
    this._patchBaseInfo = { revision: this._revision, at: Date.now(), label: "병합됨" };
    this._audit("sync.patch.apply", {
      target: patch.projectId || "patch",
      before: `구역 ${beforeCounts.zones} · 개체 ${beforeCounts.entities} · 연쇄 ${beforeCounts.chains} · 선 ${beforeCounts.strokes}`,
      after: `구역 ${afterCounts.zones} · 개체 ${afterCounts.entities} · 연쇄 ${afterCounts.chains} · 선 ${afterCounts.strokes} · 적용 ${merged.applied.length} · 충돌 ${merged.conflicts.length}(${policy === "incoming" ? "들어오는 값" : "로컬 유지"})`,
    });
    this._status(
      `변경분(Patch)을 병합했습니다 — 적용 ${merged.applied.length}건${merged.conflicts.length > 0 ? ` · 충돌 ${merged.conflicts.length}건 ${policy === "incoming" ? "들어오는 값으로 덮음" : "로컬 유지"}` : " · 충돌 없음"} (r${this._revision})`
    );
    this._emitState();
    return {
      ok: true,
      policy,
      applied: merged.applied,
      conflicts: merged.conflicts,
      keptLocal: merged.keptLocal,
      overwritten: merged.overwritten,
      before: beforeCounts,
      after: afterCounts,
      revision: this._revision,
    };
  }

  /** 아웃라이너(목록 패널) — 구역과 개체를 한 줄씩 */
  _outlinerInfo() {
    return {
      zones: this.zoneManager.list().map((zone) => ({
        id: zone.id,
        label: zone.label,
        color: zone.color,
        rotationDeg: Math.round(((zone.rotationY || 0) * 180) / Math.PI),
        locked: Boolean(zone.locked),
        owner: typeof zone.owner === "string" ? zone.owner : "",
        selected: zone.id === this.zoneManager.selectedId,
      })),
      entities: this.entityManager.list().map((entity) => ({
        id: entity.id,
        kind: entity.kind,
        label:
          entity.text && entity.text.content
            ? entity.text.content
            : `${ENTITY_CONFIG.labels[entity.kind] || "개체"}`,
        hidden: Boolean(entity.hidden),
        hasMotion: Boolean(entity.motion),
        category: normalizeCategory(entity.category, entity.kind),
        selected: entity.id === this.entityManager.selectedId,
      })),
    };
  }

  // ===================== AR 공간 플랫폼 2축 구조 (0.29.0) =====================

  /** 현재 뷰어 필터(카테고리·레이어) 묶음 */
  _viewerFilter() {
    return { categories: this.viewerCategories, layers: this.viewerLayers };
  }

  /** 이 개체가 뷰어 화면에 보이는지 — 숨김·설치물 레이어·카테고리 필터를 모두 통과해야 보인다 */
  _isEntityVisibleInViewer(entity) {
    return isEntityVisibleInViewerRule(entity, this._viewerFilter());
  }

  /** 뷰어에서 가려야 하는 개체 id 목록 — sceneManager.syncEntities(hiddenIds) 로 넘긴다 */
  _viewerHiddenEntityIds(entities = this.entityManager.list()) {
    return entities.filter((entity) => !this._isEntityVisibleInViewer(entity)).map((entity) => entity.id);
  }

  /** 뷰어 상태 — 카테고리·레이어 토글, 집계, 상태줄, 지금 탭한 콘텐츠 */
  _viewerInfo() {
    const entities = this.entityManager.list();
    const filter = this._viewerFilter();
    const counts = countEntitiesByCategory(entities);
    counts.visible = entities.filter((entity) => this._isEntityVisibleInViewer(entity)).length;
    counts.strokes = this.strokeManager.getStrokeCount();
    return {
      categories: { ...this.viewerCategories },
      layers: { ...this.viewerLayers },
      counts,
      allCategoriesOn: allCategoriesOn(filter),
      summary: viewerSummary(entities, this.strokeManager.getStrokeCount(), filter),
      // 0.30.0 — 이 공간에 콘텐츠가 아예 없는 '빈 화면'인지(필터로 가려진 것과 다르다)
      empty: viewerIsEmpty(entities, this.strokeManager.getStrokeCount()),
      sampleTemplate: "popup",
      // 0.32.0 — 뷰어 '콘텐츠 목록'에 보여 줄 지금 보이는 항목들
      // 0.34.0 — 반응하는 콘텐츠는 hasTrigger로 표시(LED ⚡)
      list: entities.filter((entity) => this._isEntityVisibleInViewer(entity)).map((entity) => {
        const category = normalizeCategory(entity.category, entity.kind);
        return {
          id: entity.id,
          label: this._viewerLabel(entity),
          category,
          categoryIcon: categoryIcon(category),
          categoryLabel: categoryLabel(category),
          hasTrigger: this._entityHasViewerReaction(entity),
          focused: Boolean(this._viewerFocus && this._viewerFocus.id === entity.id),
        };
      }),
      focus: this._viewerFocusInfo(),
    };
  }

  /** 뷰어가 지금 탭해 보고 있는 콘텐츠(읽기 전용 카드) */
  _viewerFocusInfo() {
    if (!this._viewerFocus) return null;
    const entity = this.entityManager.get(this._viewerFocus.id);
    if (!entity) return null;
    if (this.platformMode === PLATFORM_MODES.VIEWER && !this._isEntityVisibleInViewer(entity)) return null;
    const category = normalizeCategory(entity.category, entity.kind);
    // 직접 트리거가 없어도 연쇄 규칙으로 탭·시선 반응이 붙은 개체는 그 반응을 안내한다
    let triggerKindRaw = entity.trigger ? entity.trigger.kind : null;
    let triggerKind = entity.trigger ? TRIGGER_CONFIG.kindLabels[entity.trigger.kind] || "반응" : null;
    if (!triggerKind) {
      const chainRule = (this.chains || []).find(
        (rule) =>
          rule &&
          rule.enabled !== false &&
          rule.when &&
          rule.when.entityId === entity.id &&
          (rule.when.type === CHAIN_CONFIG.EVENTS.TAP || rule.when.type === CHAIN_CONFIG.EVENTS.GAZE)
      );
      if (chainRule) {
        triggerKindRaw = chainRule.when.type === CHAIN_CONFIG.EVENTS.TAP ? TRIGGER_CONFIG.KINDS.TAP : CHAIN_CONFIG.EVENTS.GAZE;
        triggerKind =
          chainRule.when.type === CHAIN_CONFIG.EVENTS.TAP
            ? TRIGGER_CONFIG.kindLabels.tap || "탭 반응"
            : TRIGGER_CONFIG.kindLabels.gaze || "시선 반응";
      }
    }
    // 0.31.0 — 지금 왜 반응 중인지(근접/시선 응시)를 카드에 적는다
    let activeReason = null;
    if (this.interactionManager.isActive(entity.id)) activeReason = "지금 근접 반응 중";
    else if (this._gazeProgress && this._gazeProgress.entityId === entity.id) {
      activeReason = `시선 응시 중 ${Math.round((this._gazeProgress.progress || 0) * 100)}%`;
    }
    return {
      id: entity.id,
      label: this._viewerLabel(entity),
      category,
      categoryLabel: categoryLabel(category),
      categoryIcon: categoryIcon(category),
      kindLabel: ENTITY_CONFIG.labels[entity.kind] || "개체",
      triggerLabel: triggerKind || "반응 없음",
      triggerKind: triggerKindRaw,
      motionLabel: entity.motion ? describeMotion(entity.motion) : "정지",
      hasTrigger: Boolean(entity.trigger || triggerKind),
      // 0.31.0 — 방금 탭해서 일어난 일과 지금 반응 중인 이유
      reaction: this._viewerFocus.reaction || null,
      activeReason,
    };
  }

  /** 관리 콘솔 인벤토리 — 카테고리별 개체 수와 숨김 수 */
  _inventoryInfo() {
    const entities = this.entityManager.list();
    const counts = countEntitiesByCategory(entities);
    // 0.31.0 — 카테고리별 일괄 숨김 상태 (운영자가 레이어 단위로 노출을 제어)
    const categoryStates = {};
    for (const id of categoryIds()) categoryStates[id] = { total: 0, hidden: 0, allHidden: false };
    for (const entity of entities) {
      const id = normalizeCategory(entity.category, entity.kind);
      if (!categoryStates[id]) categoryStates[id] = { total: 0, hidden: 0, allHidden: false };
      categoryStates[id].total += 1;
      if (entity.hidden) categoryStates[id].hidden += 1;
    }
    for (const id of Object.keys(categoryStates)) {
      const state = categoryStates[id];
      state.allHidden = state.total > 0 && state.hidden === state.total;
    }
    return {
      counts,
      summary: inventorySummary(entities),
      categoryStates,
      // 0.30.0 — 전체 숨김 상태이면 HUD 버튼이 [전체 보이기]로 바뀐다
      allHidden: counts.total > 0 && counts.hidden === counts.total,
    };
  }

  /** 개체에 직접 트리거나 탭·시선 연쇄가 붙어 있어 뷰어에서 반응하는지 */
  _entityHasViewerReaction(entity) {
    if (!entity) return false;
    if (entity.trigger) return true;
    return (this.chains || []).some(
      (rule) =>
        rule &&
        rule.enabled !== false &&
        rule.when &&
        rule.when.entityId === entity.id &&
        (rule.when.type === CHAIN_CONFIG.EVENTS.TAP || rule.when.type === CHAIN_CONFIG.EVENTS.GAZE)
    );
  }

  /**
   * 플랫폼 2축 전환 — 일반 사용자(생활형 AR 뷰) ↔ 관리자·설계자·기술자(공간 관리 콘솔).
   * 기존에 개발한 구역·충돌·소유권·보정·그리기·3D 모델 편집·도구함은 전부 관리자 모드에만 있다.
   */
  setPlatformMode(mode) {
    const next = mode === PLATFORM_MODES.VIEWER ? PLATFORM_MODES.VIEWER : PLATFORM_MODES.ADMIN;
    if (this.platformMode === next) {
      this._emitState();
      return this.platformMode;
    }
    // 0.37.0 거버넌스 — 잠긴 콘솔이거나 역할이 일반 사용자면 관리 콘솔로 들어오지 못한다
    if (next === PLATFORM_MODES.ADMIN) {
      const verdict = this.security.can("edit");
      if (!verdict.allowed) {
        this._status(verdict.code === "console_locked" ? verdict.message : `현재 역할(${roleMeta(this.security.getState().role).label})로는 관리 콘솔에 들어갈 수 없습니다 — 관리자에게 역할 변경을 요청하세요.`);
        this._audit("access.denied", { target: "admin", result: "denied", detail: verdict.message });
        this._emitState();
        return this.platformMode;
      }
    }
    this._finishCurrentStrokeAndUnlock();
    this._pendingPick = null;
    this._pickState = null;
    this._draggingEntityId = null;
    this._gizmoDrag = null;
    this._longPressActive = false;
    this.longPress.reset();
    this.onLongPress({ visible: false, progress: 0, x: 0, y: 0 });
    this.platformMode = next;
    if (next === PLATFORM_MODES.VIEWER) {
      // 뷰어에는 제작·관리 UI가 없다 — 선택·지우개·기즈모·긋기 상태를 모두 접는다
      this.entityManager.select(null);
      this.zoneManager.select(null);
      this._strokeSelection = null;
      this._selection = { kind: null, id: null };
      this._viewerFocus = null;
      this.eraser = false;
      if (this.walkState) this.stopWalkthrough();
      this.sceneManager.setGizmo({ visible: false });
      this.sceneManager.setBrushTipVisible(false);
      this.sceneManager.hideReticle();
      this._syncObjects();
      this._emitState();
      this._status(
        "일반 사용자 모드 — 광고·안내·위젯·아트를 카테고리·레이어로 켜고 끄며 보고, 개체를 탭하거나 바라보거나 다가가면 반응합니다."
      );
    } else {
      this._viewerFocus = null;
      // 0.30.0 — 뷰어에서 관리자 모드로 돌아오면 그리기(붓)가 아니라 관리 첫 탭(공간·구역)으로 착지한다
      // (뷰어에 머물다가 돌아온 사람이 모르는 사이 선을 그어 버리지 않도록)
      if (this.editMode === EDIT_MODES.PAINT) {
        this.editMode = EDIT_MODES.ZONE;
        this._pendingPick = null;
        this._pickState = null;
        this.sceneManager.setBrushTipVisible(false);
        this.sceneManager.hideReticle();
      }
      this._syncBrushTipIndicatorVisibility();
      this._syncObjects();
      this._emitState();
      this._status(
        "관리자·설계자·기술자 모드 — 공간 관리 콘솔: ①공간·구역(권한·충돌 정책) ②개체·레이어 인벤토리 ③좌표 보정 ④제작 도구(3D 모델·페인팅·텍스트/포스터/위젯)."
      );
    }
    return this.platformMode;
  }

  toggleViewerCategory(categoryId) {
    const next = toggleViewerCategoryFilter(this._viewerFilter(), categoryId);
    this.viewerCategories = next.categories;
    this.viewerLayers = next.layers;
    this._afterViewerFilterChange();
    // 0.30.0 — 콘텐츠가 0개인 카테고리를 눌렀다면 왜 화면이 그대로인지 바로 알려 준다
    const counts = countEntitiesByCategory(this.entityManager.list());
    if ((counts[categoryId] || 0) === 0) {
      this._status(categoryEmptyNotice(categoryId));
    }
    return Boolean(this.viewerCategories[categoryId]);
  }

  resetViewerCategories() {
    const next = resetViewerCategoriesFilter(this._viewerFilter());
    this.viewerCategories = next.categories;
    this.viewerLayers = next.layers;
    this._afterViewerFilterChange();
    return true;
  }

  toggleViewerLayer(layerId) {
    const next = toggleViewerLayerFilter(this._viewerFilter(), layerId);
    this.viewerCategories = next.categories;
    this.viewerLayers = next.layers;
    this._afterViewerFilterChange();
    return Boolean(this.viewerLayers[layerId]);
  }

  clearViewerFocus() {
    if (!this._viewerFocus) return false;
    this._viewerFocus = null;
    this._syncObjects();
    this._emitState();
    return true;
  }

  /** 0.32.0 — 뷰어 콘텐츠 목록에서 항목을 눌러 그 콘텐츠를 불러 온다(카드 표시·강조) */
  focusViewerEntity(id) {
    const entity = this.entityManager.get(id);
    if (!entity || !this._isEntityVisibleInViewer(entity)) {
      this._status("지금 필터에서 가려진 콘텐츠입니다 — 카테고리를 켜면 볼 수 있습니다.");
      return null;
    }
    this._viewerFocus = { id };
    this._highlightUntil.set(id, Date.now() + TRIGGER_CONFIG.highlightMs);
    this._syncObjects();
    this._emitState();
    const category = normalizeCategory(entity.category, entity.kind);
    this._status(`${categoryIcon(category)} ${categoryLabel(category)} · ${this._viewerLabel(entity)} — 목록에서 불러왔습니다.`);
    return id;
  }

  /**
   * 0.30.0 — 일반 사용자 모드의 빈 장면에서 [예시 장면으로 둘러보기].
   * 템플릿을 그대로 불러와(검증 경로 동일) 뷰어가 카테고리·레이어·반응을 바로 체감하게 한다.
   */
  loadViewerSample(templateId = "popup") {
    if (!this.isRunning) this.startPreview();
    const result = this.applyTemplate(templateId, { force: true });
    if (result && result.ok) {
      if (this.platformMode === PLATFORM_MODES.VIEWER) {
        this.editMode = EDIT_MODES.ZONE;
        this._status(
          "예시 장면을 열었습니다 — 광고·안내·위젯·아트를 켜고 끄며 보고, 개체를 탭하거나 다가가거나 바라보면 반응합니다."
        );
        this._emitState();
      }
    }
    return result;
  }

  /** 관리 콘솔 — 모든 개체를 한 번에 숨기기/보이기 (잘못 올라간 콘텐츠 즉시 차단·복구) */
  toggleAllEntitiesHidden() {
    const entities = this.entityManager.list();
    if (entities.length === 0) {
      this._status("숨길 개체가 없습니다 — 먼저 개체를 배치해 주세요.");
      return null;
    }
    const allHidden = entities.every((entity) => entity.hidden);
    const nextHidden = !allHidden;
    for (const entity of entities) this.entityManager.setHidden(entity.id, nextHidden);
    this._recordHistory(nextHidden ? "전체 개체 숨김" : "전체 개체 보이기", { action: "entity.hideAll", target: `개체 ${entities.length}개`, before: allHidden ? "숨김" : "보임", after: nextHidden ? "숨김" : "보임" });
    this._syncObjects();
    this._touchScene();
    this._emitState();
    this._status(
      nextHidden
        ? `개체 ${entities.length}개를 모두 숨겼습니다 — 일반 사용자 뷰에서 바로 사라지고, [전체 보이기]로 되돌립니다.`
        : `개체 ${entities.length}개를 모두 다시 보이게 했습니다.`
    );
    return nextHidden;
  }

  _afterViewerFilterChange() {
    const focus = this._viewerFocus ? this.entityManager.get(this._viewerFocus.id) : null;
    if (focus && !this._isEntityVisibleInViewer(focus)) this._viewerFocus = null;
    // 0.33.0 — 다음에 열어도 같은 필터를 쓰도록 기억해 둔다
    saveViewerFilter(this.storage, this._viewerFilter());
    this._syncObjects();
    this._emitState();
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      const entities = this.entityManager.list();
      const visible = entities.filter((entity) => this._isEntityVisibleInViewer(entity)).length;
      const strokesVisible = this.viewerLayers.strokes && this.strokeManager.getStrokeCount() > 0;
      if (entities.length > 0 && visible === 0 && !strokesVisible) {
        // 0.32.0 — 필터 때문에 아무것도 안 보일 때 '고장'이 아니라 '가려짐'이라고 알려 준다
        this._status("필터 때문에 표시되는 콘텐츠가 없습니다 — [전체]로 되돌리거나 다른 카테고리·레이어를 켜 보세요.");
      } else {
        this._status(`뷰어 필터 — ${viewerSummary(entities, this.strokeManager.getStrokeCount(), this._viewerFilter())}`);
      }
    }
  }

  /** 일반 사용자 뷰에서 개체 하나를 탭했을 때 — 선택·편집이 아니라 탭 반응과 연쇄만 돈다 */
  _handleViewerTap() {
    const ndc = this._pointerNdc;
    const camera = this.sceneManager.camera;
    if (!camera) return null;
    const hit = this.sceneManager.pick(ndc.ndcX, ndc.ndcY, camera);
    const entity = hit && hit.type === "entity" ? this.entityManager.get(hit.id) : null;
    if (!entity || !this._isEntityVisibleInViewer(entity)) {
      if (this._viewerFocus) {
        this._viewerFocus = null;
        this._syncObjects();
        this._emitState();
      }
      return null;
    }
    const nowMs = Date.now();
    // 체험 리포트 — 뷰어가 개체를 탭한 것도 개체 상호작용(object_interact)으로 남긴다
    this._recordTelemetry(TELEMETRY_CONFIG.types.OBJECT_INTERACT, { zoneId: entity.zoneId || null, code: "tap" });
    const tapEvent = this.interactionManager.evaluateTap(entity, nowMs);
    if (tapEvent) this._applyTriggerEvent(tapEvent);
    const chainCount = this._fireChainEvent({ type: CHAIN_CONFIG.EVENTS.TAP, entityId: entity.id, phase: "tap", nowMs });
    this._highlightUntil.set(entity.id, nowMs + TRIGGER_CONFIG.highlightMs);
    // 0.31.0 — 탭해서 무엇이 일어났는지(또는 왜 아무 일이 없는지)를 카드에 남긴다
    const actionLabel = tapEvent ? TRIGGER_CONFIG.actionLabels[tapEvent.action] || tapEvent.action : null;
    this._viewerFocus = {
      id: entity.id,
      reaction: { phaseLabel: "탭", actionLabel, chainCount: Number(chainCount) || 0 },
    };
    this._syncObjects();
    this._emitState();
    const category = normalizeCategory(entity.category, entity.kind);
    const triggerText = entity.trigger ? ` · ${TRIGGER_CONFIG.kindLabels[entity.trigger.kind] || "반응"}` : "";
    const reactionText = actionLabel
      ? ` — ${actionLabel}${chainCount > 0 ? ` + 연쇄 ${chainCount}개` : ""}`
      : chainCount > 0
        ? ` — 연쇄 ${chainCount}개 실행`
        : " — 탭 반응 없음";
    this._status(`${categoryIcon(category)} ${categoryLabel(category)} · ${this._entityLabel(entity)}${triggerText}${reactionText}`);
    return entity.id;
  }

  /**
   * 0.31.0 — 관리 콘솔: 카테고리(광고·안내·위젯·아트) 하나를 통째로 숨기거나 다시 보이게 한다.
   * 운영자가 "광고 레이어만 잠시 내리기" 같은 노출 제어를 한 번에 하도록.
   */
  toggleCategoryHidden(categoryId) {
    const label = categoryLabel(categoryId);
    const targets = this.entityManager
      .list()
      .filter((entity) => normalizeCategory(entity.category, entity.kind) === categoryId);
    if (targets.length === 0) {
      this._status(`${categoryIcon(categoryId)} ${label} — 이 카테고리에 개체가 없습니다.`);
      return null;
    }
    const allHidden = targets.every((entity) => entity.hidden);
    const nextHidden = !allHidden;
    for (const entity of targets) this.entityManager.setHidden(entity.id, nextHidden);
    this._recordHistory(`${label} ${nextHidden ? "숨김" : "표시"}`, { action: "category.hide", target: `${categoryId} ${label}`, before: allHidden ? "숨김" : "보임", after: nextHidden ? "숨김" : "보임" });
    this._syncObjects();
    this._touchScene();
    this._emitState();
    this._status(
      nextHidden
        ? `${categoryIcon(categoryId)} ${label} 개체 ${targets.length}개를 모두 숨겼습니다 — 일반 사용자 뷰의 [${label}]에서 바로 사라집니다.`
        : `${categoryIcon(categoryId)} ${label} 개체 ${targets.length}개를 모두 다시 보이게 했습니다.`
    );
    return nextHidden;
  }

  /** 0.31.0 — 현장 기술자용 진단 리포트 한 줄 (좌표·보정·개체 수·성능·지원 여부) */
  buildDiagnosticsText() {
    const anchor = this.geoManager.snapshot();
    const sceneInfo = this._sceneInfo();
    return buildDiagnosticsReport({
      version: APP_VERSION,
      schema: SCHEMA_VERSION,
      platformMode: platformModeLabel(this.platformMode),
      editMode: this.editMode,
      zoneCount: this.zoneManager.count(),
      entityCount: this.entityManager.count(),
      strokeCount: this.strokeManager.getStrokeCount(),
      anchorLabel: anchor.statusLabel,
      anchorAccuracyM: anchor.accuracyM,
      anchorCorrectionMeters: anchor.correctionMeters,
      fps: Math.round(this._fps.value),
      snapLabel: !this.gizmoSnap ? "스냅 없음" : this.gizmoFineSnap ? "정밀 스냅 1cm·5°" : "스냅 5cm·15°",
      xrSupported: this._xrSupported,
      saveState: sceneInfo.saveState,
      revision: sceneInfo.revision,
      anchorScore: this.getAnchorConfidence().available ? this.getAnchorConfidence().score : null,
      anchorDriftM: this.getAnchorConfidence().driftM,
      perfLevel: this.getPerfBudget().level,
      perfEstMB: this.getPerfBudget().estMemoryMB,
      safeMode: Boolean(this.safeMode),
    });
  }

  /** 진단 리포트를 클립보드에 복사하고 상태줄・저장본에 남긴다 (클립보드가 없으면 상태줄에 표시) */
  async copyDiagnostics() {
    const text = this.buildDiagnosticsText();
    let copied = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (_) {
      copied = false;
    }
    this._lastDiagnostics = { text, copied };
    this._emitState();
    this._status(copied ? `진단 정보를 클립보드에 복사했습니다 — ${text}` : `진단 정보 — ${text}`);
    return { text, copied };
  }

  // ===================== AI 명령 인터페이스 (0.35.0) =====================
  //  AI(내장 결정론적 파서 또는 선택 사항인 외부 LLM)는 Tool Registry 의 도구 호출(toolCalls)로만 상태를 바꾼다.
  //  흐름: planAICommand(자연어→도구 호출) → previewAIPlan(dry-run 검증) → [실행] → executeAIPlan(이력에 기록, Undo 가능).

  /** 내장 결정론적 한/영 파서 — 키 없이 오프라인으로 명령을 도구 호출 계획으로 바꾼다 */
  planAICommand(text) {
    return parseBuiltinCommand(this, text);
  }

  /** 계획 dry-run 미리보기 — 정규화된 params·대상·경고·충돌을 돌려준다(상태는 바꾸지 않는다) */
  previewAIPlan(plan) {
    return previewAIPlanContract(this, plan);
  }

  /** 계획 실행 — 모든 호출을 재검증한 뒤 순서대로 실행하고, 쓰기 도구가 있으면 이력에 한 번 기록한다(명령 하나 = 되돌리기 한 단계) */
  executeAIPlan(plan, { preview = null } = {}) {
    const outcome = executeAIPlanContract(this, plan, { preview });
    if (outcome && !outcome.ok) {
      const code = outcome.error && outcome.error.code;
      if (code === "forbidden" || code === "console_locked" || code === "viewer_mode") {
        this._audit("ai.plan.denied", { target: (plan && plan.title) || "", result: "denied", detail: outcome.message || code });
        this._status(outcome.message || "권한이 없어 실행하지 않았습니다.");
      }
    }
    if (outcome && outcome.ok) {
      this._aiLogSeq += 1;
      this._aiLog.unshift({
        id: `ai_${this._aiLogSeq}`,
        at: Date.now(),
        input: plan && plan.input ? plan.input : "",
        source: plan && plan.source ? plan.source : "builtin",
        title: (plan && plan.title) || "명령",
        summary: outcome.message || "",
        readOnly: Boolean(outcome.readOnly),
        undoRecorded: Boolean(outcome.undoRecorded),
      });
      if (this._aiLog.length > AI_COMMAND_CONFIG.maxLogEntries) this._aiLog.length = AI_COMMAND_CONFIG.maxLogEntries;
      const toolsUsed = (outcome.validations || []).map((step) => step.tool).filter(Boolean).join(", ");
      this._audit("ai.plan.execute", {
        target: (plan && plan.title) || "",
        before: (plan && plan.input) || "",
        after: outcome.readOnly ? "조회" : "실행됨",
        detail: toolsUsed ? `도구: ${toolsUsed}` : "",
      });
      this._emitStateOnly();
    }
    return outcome;
  }

  getAILog() {
    return (this._aiLog || []).map((entry) => ({ ...entry }));
  }

  /** 선택 사항인 외부 LLM 으로 명령 해석 — 설정돼 있을 때만, 사용자가 요청할 때만 한 번 보낸다 */
  async planAICommandExternal(text) {
    const config = loadLLMConfig(this.storage);
    return requestExternalPlan(this, config, text);
  }

  getExternalAIConfig() {
    const config = loadLLMConfig(this.storage);
    return { config, summary: describeLLMConfig(config), configured: isExternalConfigured(config) };
  }

  /** 외부 AI 설정 저장(브라우저 localStorage 전용) — apiKey 를 비우면 저장된 키 유지 */
  saveExternalAIConfig(input = {}) {
    const saved = saveLLMConfig(this.storage, input);
    this._aiExternalSummary = describeLLMConfig(saved);
    this._aiExternalConfigured = isExternalConfigured(saved);
    this._emitStateOnly();
    return {
      config: { ...saved, apiKey: undefined },
      summary: this._aiExternalSummary,
      configured: this._aiExternalConfigured,
      saved: Boolean(saved.saved),
    };
  }

  /** 0.39.0 — 외부 LLM 어댑터 계약(요청·응답 스키마·검증 파이프라인) — 리뷰·연동용 */
  getExternalAIContract() {
    return describeLLMAdapterContract();
  }

  clearExternalAIConfig() {
    const cleared = clearLLMConfig(this.storage);
    this._aiExternalSummary = describeLLMConfig(cleared);
    this._aiExternalConfigured = false;
    this._emitStateOnly();
    return { config: cleared, summary: this._aiExternalSummary, configured: false };
  }

  /** 선택 개체의 카테고리(광고·안내·위젯·아트) 변경 — 뷰어 카테고리 필터의 축 */
  setSelectedEntityCategory(category) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("카테고리를 바꿀 개체를 먼저 탭해서 선택해 주세요.");
      return null;
    }
    if (!this._ensureEntityEditable(entity)) return null;
    const next = this.entityManager.setCategory(entity.id, category);
    if (!next) return null;
    this._recordHistory("카테고리 변경");
    this._syncObjects();
    this._touchScene();
    this._emitState();
    this._status(
      `카테고리 — ${categoryIcon(next)} ${categoryLabel(next)} 레이어로 옮겼습니다. 일반 사용자 뷰의 [${categoryLabel(next)}] 필터에 따라 보입니다.`
    );
    return next;
  }

  /** 선택 개체의 충돌 정책 순환 — 정지 → 반사 → 우회 → 통과 (공간·구역 정책 관리) */
  cycleSelectedCollisionPolicy() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("충돌 정책을 바꿀 개체를 먼저 탭해서 선택해 주세요.");
      return null;
    }
    if (!this._ensureEntityEditable(entity)) return null;
    const order = [null, MOTION_CONFIG.POLICIES.REFLECT, MOTION_CONFIG.POLICIES.DETOUR, MOTION_CONFIG.POLICIES.ALLOW];
    const index = order.indexOf(entity.motionPolicy || null);
    const next = order[(index + 1) % order.length];
    this.entityManager.setMotionPolicy(entity.id, next);
    this._recordHistory("충돌 정책 변경");
    this._syncObjects();
    this._touchScene();
    this._emitState();
    const policy = next || MOTION_CONFIG.conflictPolicy;
    const label = MOTION_CONFIG.policyLabels[policy] || "정지";
    this._status(
      `충돌 정책 — ${label}. 다른 구역·개체와 부딪힐 때 ${
        label === "정지" ? "그 프레임을 멈춥니다" : label === "반사" ? "반사해서 튕겨 나옵니다" : label === "우회" ? "막힌 축을 빼고 미끄러집니다" : "그대로 통과합니다"
      }.`
    );
    return policy;
  }

  /** HUD 구역 상태 — 선택한 구역의 이름·회전·잠금·색 */
  _selectedZoneInfo() {
    const zone = this.zoneManager.get(this.zoneManager.selectedId);
    if (!zone) return null;
    return {
      id: zone.id,
      label: zone.label,
      rotationY: zone.rotationY || 0,
      rotationDeg: Math.round(((zone.rotationY || 0) * 180) / Math.PI),
      color: zone.color,
      opacity: zone.opacity,
      locked: Boolean(zone.locked),
      owner: typeof zone.owner === "string" ? zone.owner : "",
      foreign: Boolean(zone.owner && zone.owner !== this.creatorName),
      size: [zone.size[0], zone.size[1], zone.size[2]],
    };
  }

  /** 장면 탭·상태줄이 쓰는 요약 정보 */
  _sceneInfo() {
    return {
      projectId: this._projectId,
      revision: this._revision,
      savedAt: this._lastSavedAt,
      saveState: this._saveState,
      message: this._saveMessage,
      restored: this._restoredScene,
      zoneCount: this.zoneManager.count(),
      entityCount: this.entityManager.count(),
      strokeCount: this.strokeManager.getStrokeCount(),
    };
  }

  _status(message) {
    this.onStatusChange({ message, mode: this._getHudModeLabel() });
  }

  // ===================== 꾹 누르기 선택 · 컨텍스트 패널 (0.23.0) =====================

  /** 개체 이름 — 문구가 있으면 문구, 모델이면 모델 이름, 아니면 종류 이름 */
  _entityLabel(entity) {
    if (!entity) return "";
    if (entity.text && entity.text.content) return entity.text.content;
    if (entity.kind === ENTITY_CONFIG.KINDS.MODEL && entity.modelId) {
      const model = findModel(this.models, entity.modelId);
      if (model) return model.name;
    }
    if (entity.kind === ENTITY_CONFIG.KINDS.IMAGE) {
      const found = (this.assets || []).find((item) => item.id === entity.imageId);
      if (found) return found.name;
    }
    return `${ENTITY_CONFIG.labels[entity.kind] || "개체"} ${entity.id}`;
  }

  /** 0.34.0 — 일반 사용자에게 보여 줄 이름: 내부 id(e_pillar)를 붙이지 않은 종류 이름 */
  _viewerLabel(entity) {
    if (!entity) return "";
    if (entity.text && entity.text.content) return entity.text.content;
    if (entity.kind === ENTITY_CONFIG.KINDS.MODEL && entity.modelId) {
      const model = findModel(this.models, entity.modelId);
      if (model) return model.name;
    }
    if (entity.kind === ENTITY_CONFIG.KINDS.IMAGE) {
      const found = (this.assets || []).find((item) => item.id === entity.imageId);
      if (found) return found.name;
    }
    return ENTITY_CONFIG.labels[entity.kind] || "개체";
  }

  /** 컨텍스트 패널이 쓰는 선택 정보 — 이름·위치·크기·동작·복제/삭제 가능 여부 */
  _selectionInfo() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (entity) {
      const pose = entity.pose || {};
      const model = entity.modelId ? findModel(this.models, entity.modelId) : null;
      return {
        kind: SELECTION_CONFIG.kinds.ENTITY,
        id: entity.id,
        label: this._entityLabel(entity),
        kindLabel: ENTITY_CONFIG.labels[entity.kind] || "개체",
        position: [entity.center[0], entity.center[1], entity.center[2]],
        size: [entity.size[0], entity.size[1], entity.size[2]],
        rotation: {
          x: Math.round(((pose.rotationX || 0) * 180) / Math.PI),
          y: Math.round(((pose.rotationY || 0) * 180) / Math.PI),
          z: Math.round(((pose.rotationZ || 0) * 180) / Math.PI),
        },
        motion: entity.motion ? describeMotion(entity.motion) : "이동 없음",
        trigger: entity.trigger ? TRIGGER_CONFIG.kindLabels[entity.trigger.kind] || "반응" : "반응 없음",
        hidden: Boolean(entity.hidden),
        category: normalizeCategory(entity.category, entity.kind),
        categoryLabel: categoryLabel(normalizeCategory(entity.category, entity.kind)),
        collisionPolicy: entity.motionPolicy || MOTION_CONFIG.conflictPolicy,
        collisionPolicyLabel: MOTION_CONFIG.policyLabels[entity.motionPolicy || MOTION_CONFIG.conflictPolicy] || "정지",
        modelName: model ? model.name : null,
        editable: true,
        zoneLocked: false,
        // 0.24.0 — 모델 재질·파츠·컷 컨텍스트 패널 정보
        isModel: entity.kind === ENTITY_CONFIG.KINDS.MODEL,
        modelStyle: entity.kind === ENTITY_CONFIG.KINDS.MODEL ? resolveModelStyle(entity.modelStyle).label : null,
        modelEditSummary: entity.kind === ENTITY_CONFIG.KINDS.MODEL ? describeModelEdit(entity) : "",
        modelPartsSummary:
          entity.kind === ENTITY_CONFIG.KINDS.MODEL ? describeModelParts(entity.modelParts, this._modelPartCount(entity)) : "",
        partCount: entity.kind === ENTITY_CONFIG.KINDS.MODEL ? this._modelPartCount(entity) : 0,
        partIndex: entity.kind === ENTITY_CONFIG.KINDS.MODEL ? clampModelParts(entity.modelParts, this._modelPartCount(entity)).selected : 0,
        partHidden:
          entity.kind === ENTITY_CONFIG.KINDS.MODEL
            ? clampModelParts(entity.modelParts, this._modelPartCount(entity)).hidden.includes(clampModelParts(entity.modelParts, this._modelPartCount(entity)).selected)
            : false,
        tint: entity.kind === ENTITY_CONFIG.KINDS.MODEL ? resolveModelStyle(entity.modelStyle).tint : null,
        clipSummary: entity.kind === ENTITY_CONFIG.KINDS.MODEL ? describeClip(entity.clip) : "",
        clipEnabled: entity.kind === ENTITY_CONFIG.KINDS.MODEL ? Boolean(normalizeClip(entity.clip).enabled) : false,
        clipAxis: entity.kind === ENTITY_CONFIG.KINDS.MODEL ? normalizeClip(entity.clip).axis : "y",
        clipFlip: entity.kind === ENTITY_CONFIG.KINDS.MODEL ? Boolean(normalizeClip(entity.clip).flip) : false,
      };
    }
    const zone = this.zoneManager.get(this.zoneManager.selectedId);
    if (zone) {
      const foreign = Boolean(zone.owner && zone.owner !== this.creatorName);
      return {
        kind: SELECTION_CONFIG.kinds.ZONE,
        id: zone.id,
        label: zone.label,
        kindLabel: "구역",
        position: [zone.center[0], zone.center[1], zone.center[2]],
        size: [zone.size[0], zone.size[1], zone.size[2]],
        rotation: { x: 0, y: Math.round(((zone.rotationY || 0) * 180) / Math.PI), z: 0 },
        motion: "",
        trigger: "",
        hidden: false,
        modelName: null,
        editable: !zone.locked && !foreign,
        zoneLocked: Boolean(zone.locked || foreign),
      };
    }
    if (this._strokeSelection) {
      const info = this._strokeSelection;
      return {
        kind: SELECTION_CONFIG.kinds.STROKE,
        id: info.id,
        label: `그린 선 ${info.id}`,
        kindLabel: "그린 선",
        position: info.center,
        size: info.size,
        rotation: { x: 0, y: 0, z: 0 },
        motion: "",
        trigger: "",
        hidden: false,
        modelName: null,
        editable: true,
        zoneLocked: false,
      };
    }
    return { kind: null, id: null, label: "", kindLabel: "", position: [0, 0, 0], size: [0, 0, 0], rotation: { x: 0, y: 0, z: 0 }, motion: "", trigger: "", hidden: false, modelName: null, editable: false, zoneLocked: false };
  }

  /** 선택을 모두 통퇴 — 기즈모·하이라이트도 감춘다 */
  clearSelection() {
    this.entityManager.select(null);
    this.zoneManager.select(null);
    this._strokeSelection = null;
    this._selection = { kind: null, id: null };
    this._syncObjects();
    this._emitState();
    return true;
  }

  /** 기즈모 표시 갱신 — 선택 개체가 있고 실행 중이며 관리자 모드일 때만 */
  _syncGizmo() {
    if (!this.sceneManager || !this.sceneManager.setGizmo) return;
    const entity = this.entityManager.get(this.entityManager.selectedId);
    const viewer = this.platformMode === PLATFORM_MODES.VIEWER;
    if (entity && this.isRunning && !entity.hidden && !viewer) {
      this.sceneManager.setGizmo({
        visible: true,
        center: [entity.center[0], entity.center[1], entity.center[2]],
        size: [entity.size[0], entity.size[1], entity.size[2]],
        mode: this.gizmoMode,
        length: gizmoLengthFor(entity.size),
        activeAxis: this._gizmoDrag ? this._gizmoDrag.axis : null,
      });
    } else {
      this.sceneManager.setGizmo({ visible: false });
    }
    if (this._strokeSelection && !viewer) {
      this.sceneManager.setPickHighlight({ center: this._strokeSelection.center, size: this._strokeSelection.size });
    } else {
      this.sceneManager.setPickHighlight(null);
    }
  }

  setGizmoMode(mode) {
    const valid = [GIZMO_CONFIG.MODES.MOVE, GIZMO_CONFIG.MODES.ROTATE, GIZMO_CONFIG.MODES.SCALE];
    if (!valid.includes(mode)) return null;
    this.gizmoMode = mode;
    this._syncGizmo();
    this._emitState();
    this._status(`${GIZMO_CONFIG.modeLabels[mode]} 기즈모 — 개체의 색 축을 끌어 ${GIZMO_CONFIG.modeLabels[mode]}하세요.`);
    return mode;
  }

  toggleGizmoSnap(force = null) {
    this.gizmoSnap = force === null ? !this.gizmoSnap : Boolean(force);
    this._emitState();
    const fine = this.gizmoSnap && this.gizmoFineSnap;
    this._status(
      this.gizmoSnap
        ? fine
          ? `스냅 켜짐(정밀) — 이동 ${GIZMO_CONFIG.fineSnapMeters * 100}cm·회전 ${GIZMO_CONFIG.fineSnapDegrees}° 단위로 맞춰집니다.`
          : `스냅 켜짐 — 이동 ${GIZMO_CONFIG.snapMeters * 100}cm·회전 ${GIZMO_CONFIG.snapDegrees}° 단위로 맞춰집니다.`
        : "스냅 꺼짐 — 손가락 움직임 그대로 미세하게 다룰 수 있습니다."
    );
    return this.gizmoSnap;
  }

  /** 0.32.0 — 정밀 스냅(이동 1cm·회전 5°): 현장 기술자가 cm 단위로 개체를 맞춘다 */
  toggleGizmoFineSnap(force = null) {
    const next = force === null ? !this.gizmoFineSnap : Boolean(force);
    this.gizmoFineSnap = next;
    if (next && !this.gizmoSnap) this.gizmoSnap = true;
    this._emitState();
    this._status(
      next
        ? `정밀 스냅 켜짐 — 이동 ${GIZMO_CONFIG.fineSnapMeters * 100}cm·회전 ${GIZMO_CONFIG.fineSnapDegrees}° 단위로 맞춰집니다.`
        : `정밀 스냅 꺼짐 — 기본 스냅 ${GIZMO_CONFIG.snapMeters * 100}cm·회전 ${GIZMO_CONFIG.snapDegrees}°로 돌아갑니다.`
    );
    return next;
  }

  /** 지금 기즈모 드래그에 쓸 스냅 설정 — 정밀 스냅이면 1cm·5° */
  _gizmoSnapConfig() {
    if (this.gizmoSnap && this.gizmoFineSnap) {
      return { ...GIZMO_CONFIG, snapMeters: GIZMO_CONFIG.fineSnapMeters, snapDegrees: GIZMO_CONFIG.fineSnapDegrees };
    }
    return GIZMO_CONFIG;
  }

  /** 화면 좌표 → 광선(배열) — 기즈모·길게 누름 판정 공통 */
  _pointerRay(pointer = null) {
    const camera = this.sceneManager.camera;
    if (!camera) return null;
    const ptr = pointer || this._latestPointer || { ndcX: 0, ndcY: 0 };
    return this.hitTestManager.cameraRay(ptr.ndcX ?? 0, ptr.ndcY ?? 0, camera);
  }

  /** 포인터 아래에 기즈모 핸들이 있으면 잡는다. 반환: 잡았는지 */
  _beginGizmoDrag(pointer = null) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity || !this.isRunning) return false;
    const ray = this._pointerRay(pointer);
    if (!ray) return false;
    const handle = pickGizmoHandle({
      origin: [entity.center[0], entity.center[1], entity.center[2]],
      mode: this.gizmoMode,
      ray,
      size: entity.size,
    });
    if (!handle) return false;
    this._gizmoDrag = {
      entityId: entity.id,
      mode: handle.mode,
      axis: handle.axis,
      length: handle.length,
      axisParam: handle.axisParam,
      angle: handle.angle,
      startCenter: [entity.center[0], entity.center[1], entity.center[2]],
      startSize: [entity.size[0], entity.size[1], entity.size[2]],
      startPose: { ...(entity.pose || {}) },
      changed: false,
    };
    this._finishCurrentStrokeAndUnlock();
    this._syncGizmo();
    this._emitState();
    this._status(`${GIZMO_CONFIG.modeLabels[handle.mode] || "이동"} · ${handle.axis.toUpperCase()} 축을 잡았습니다 — 끌어서 옮기세요.`);
    return true;
  }

  _updateGizmoDrag(pointer = null) {
    const drag = this._gizmoDrag;
    if (!drag) return false;
    const entity = this.entityManager.get(drag.entityId);
    if (!entity) {
      this._gizmoDrag = null;
      return false;
    }
    const ray = this._pointerRay(pointer);
    if (!ray) return false;
    const result = applyGizmoDrag({
      mode: drag.mode,
      axis: drag.axis,
      start: {
        center: drag.startCenter,
        size: drag.startSize,
        pose: drag.startPose,
        length: drag.length,
        axisParam: drag.axisParam,
        angle: drag.angle,
      },
      ray,
      snap: this.gizmoSnap,
      config: this._gizmoSnapConfig(),
    });
    if (!result) return false;

    if (drag.mode === "move" && result.center) {
      const moved = this.entityManager.moveTo(entity.id, result.center, {
        container: this._zoneContainerFor(entity),
        extraObstacles: this._extraObstaclesFor(entity),
      });
      if (!moved.ok) {
        this._flashWarning({ entityIds: moved.blockedBy, message: "다른 개체·구역과 겹칩니다 — 이 방향으로는 더 못 갑니다." });
        return false;
      }
    } else if (drag.mode === "scale" && result.size) {
      const resized = this.entityManager.resize(entity.id, result.size, {
        container: this._zoneContainerFor(entity),
        extraObstacles: this._extraObstaclesFor(entity),
      });
      if (!resized.ok) {
        this._flashWarning({ entityIds: resized.blockedBy, message: "이 크기로는 구역·다른 개체와 겹칩니다." });
        return false;
      }
    } else if (drag.mode === "rotate" && result.pose) {
      // 0.39.0 — 회전 뒤 바닥 OBB 가 이웃 개체·구역과 겹치면 경고한다(수동 드래그는 막지 않고 알린다)
      const fit = this.checkEntityRotationFit(entity, { rotationY: result.pose.rotationY });
      if (fit.length > 0) {
        this._flashWarning({
          entityIds: fit.filter((item) => item.type === "entity").map((item) => item.id),
          zoneIds: fit.filter((item) => item.type === "zone").map((item) => item.id),
          message: `회전 주의 — ${fit.map((item) => item.label).join(", ")} 와(과) 겹칩니다.`,
        });
      }
      this.entityManager.setPose(entity.id, result.pose);
    }
    drag.changed = true;
    this._syncObjects();
    this._touchScene();
    this._emitState();
    return true;
  }

  _endGizmoDrag() {
    const drag = this._gizmoDrag;
    this._gizmoDrag = null;
    if (!drag) return false;
    if (drag.changed) {
      const label = drag.mode === "move" ? "기즈모 이동" : drag.mode === "scale" ? "기즈모 크기" : "기즈모 회전";
      this._recordHistory(label);
      this._touchScene();
    }
    this._syncGizmo();
    this._emitState();
    return true;
  }

  /** 선택 개체를 바닥에 붙인다 */
  dropSelectedToFloor() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) return { ok: false, reason: "noSelection" };
    if (!this._ensureEntityEditable(entity)) return { ok: false, reason: "locked" };
    const floorY = this._floorYFor(entity);
    const next = dropToFloor(entity.center, entity.size, floorY);
    const moved = this.entityManager.moveTo(entity.id, next, {
      container: this._zoneContainerFor(entity),
      extraObstacles: this._extraObstaclesFor(entity),
    });
    if (!moved.ok) {
      this._flashWarning({ entityIds: moved.blockedBy, message: "바닥으로 내리면 다른 개체와 겹칩니다." });
      return { ok: false, reason: "blocked" };
    }
    this._recordHistory("바닥 정렬");
    this._syncObjects();
    this._touchScene();
    this._status("바닥에 맞췄습니다 — 개체 밑면이 바닥에 닿습니다.");
    this._emitState();
    return { ok: true };
  }

  _floorYFor(entity) {
    const zoneBox = entity.zoneId ? this.zoneManager.box(entity.zoneId) : null;
    if (zoneBox) return zoneBox.min[1] + ENTITY_CONFIG.zoneMarginMeters;
    const hit = this._surfacePoint(this._pointerNdc);
    if (hit) return hit.y;
    return HIT_TEST_CONFIG.fallbackFloorHeightMeters;
  }

  /** 피벗·원점 리셋 — 회전·배율을 기본으로, 이동 없이 되돌린다 */
  resetSelectedPivot() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) return { ok: false, reason: "noSelection" };
    if (!this._ensureEntityEditable(entity)) return { ok: false, reason: "locked" };
    this.entityManager.setPose(entity.id, resetPose());
    this._recordHistory("원점 리셋");
    this._syncObjects();
    this._touchScene();
    this._status("회전과 배율을 기본값으로 되돌렸습니다 — 위치는 그대로입니다.");
    this._emitState();
    return { ok: true };
  }

  /** 컨텍스트 패널 — 위치 축 입력 */
  setSelectedPositionAxis(axis, value) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) return { ok: false, reason: "noSelection" };
    const index = axis === "x" ? 0 : axis === "y" ? 1 : axis === "z" ? 2 : -1;
    if (index < 0) return { ok: false, reason: "axis" };
    const number = Number(value);
    if (!Number.isFinite(number)) return { ok: false, reason: "value" };
    const next = [entity.center[0], entity.center[1], entity.center[2]];
    next[index] = Math.max(-SCENE_CONFIG.maxCoordinateAbs, Math.min(SCENE_CONFIG.maxCoordinateAbs, number));
    const moved = this.entityManager.moveTo(entity.id, next, {
      container: this._zoneContainerFor(entity),
      extraObstacles: this._extraObstaclesFor(entity),
    });
    if (!moved.ok) {
      this._flashWarning({ entityIds: moved.blockedBy, message: "그 자리로는 옮길 수 없습니다(겹침)." });
      return { ok: false, reason: "blocked" };
    }
    this._recordHistory("위치 입력");
    this._syncObjects();
    this._touchScene();
    this._emitState();
    return { ok: true };
  }

  /** 컨텍스트 패널 — 크기 축 입력 */
  setSelectedSizeAxis(axis, value) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) return { ok: false, reason: "noSelection" };
    const index = axis === "x" ? 0 : axis === "y" ? 1 : axis === "z" ? 2 : -1;
    if (index < 0) return { ok: false, reason: "axis" };
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return { ok: false, reason: "value" };
    const next = [entity.size[0], entity.size[1], entity.size[2]];
    next[index] = Math.max(SCENE_CONFIG.minEntitySize, Math.min(SCENE_CONFIG.maxEntitySize, number));
    const resized = this.entityManager.resize(entity.id, next, {
      container: this._zoneContainerFor(entity),
      extraObstacles: this._extraObstaclesFor(entity),
    });
    if (!resized.ok) {
      this._flashWarning({ entityIds: resized.blockedBy, message: "이 크기로는 구역·다른 개체와 겹칩니다." });
      return { ok: false, reason: "blocked" };
    }
    this._recordHistory("크기 입력");
    this._syncObjects();
    this._touchScene();
    this._emitState();
    return { ok: true };
  }

  /** 컨텍스트 패널 — 이름 바꾸기(구역 이름·배너 문구) */
  setSelectedName(value) {
    const text = String(value || "").trim();
    const zone = this.zoneManager.get(this.zoneManager.selectedId);
    if (zone) return this.renameSelectedZone(text);
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (entity && (entity.kind === ENTITY_CONFIG.KINDS.BANNER || entity.kind === ENTITY_CONFIG.KINDS.STICKER)) {
      return this.setSelectedEntityText(text);
    }
    this._status("이름을 바꿀 수 있는 대상은 구역과 배너·스티커입니다.");
    return { ok: false, reason: "unsupported" };
  }

  // ===================== 3D 모델 업로드·프리셋 (0.23.0) =====================

  /** 모델을 장면에 등록하고, 선택된 개체가 모델이면 그 모델로 바꾼다. 아니면 새 개체로 놓는다 */
  _registerModel(model, { replaceSelected = true } = {}) {
    if (!model) return { ok: false, reason: "invalid" };
    const normalized = normalizeModel(model, { index: this.models.length });
    if (!normalized) return { ok: false, reason: "invalid" };
    this.models = upsertModel(this.models, normalized);
    const stored = findModel(this.models, normalized.id) || normalized;
    const selected = this.entityManager.get(this.entityManager.selectedId);
    if (replaceSelected && selected && selected.kind === ENTITY_CONFIG.KINDS.MODEL) {
      this.entityManager.setModel(selected.id, stored.id);
      // 모델이 바뀌면 파츠 구성이 달라지므로 파츠·컷 편집은 초기화한다(재질·색은 유지)
      this.entityManager.setModelParts(selected.id, resetModelParts());
      this.entityManager.setClip(selected.id, normalizeClip(null));
      this._recordHistory("모델 변경");
      this._syncObjects();
      this._touchScene();
      this._status(`모델을 “${stored.name}”(으)로 바꿨습니다.`);
      this._emitState();
      return { ok: true, model: stored, replaced: true };
    }
    if (!this.isRunning) {
      this._emitState();
      this._status(`“${stored.name}” 모델을 준비했습니다 — 미리보기나 AR을 시작한 뒤 누르면 공간에 놓입니다.`);
      return { ok: true, model: stored, placed: false };
    }
    const placed = this.placeEntity(ENTITY_CONFIG.KINDS.MODEL, { modelId: stored.id });
    return placed.ok
      ? { ok: true, model: stored, entity: placed.entity, placed: true }
      : { ok: true, model: stored, placed: false };
  }

  /** 샘플 프리셋 — 파일 없이 바로 3D 모델 편집을 체험한다 */
  applyModelPreset(presetId) {
    const meta = MODEL_CONFIG.presets.find((preset) => preset.id === presetId);
    if (!meta) return null;
    this.selectedModelPreset = meta.id;
    const existing = (this.models || []).find((model) => model.format === "preset" && model.presetId === meta.id);
    const model =
      existing ||
      normalizeModel(
        { id: nextModelId(this.models, `preset_${meta.id}` || "m"), name: meta.name, format: "preset", presetId: meta.id },
        { index: this.models.length }
      );
    return this._registerModel(model);
  }

  /** 로컬 3D 파일 업로드 — 형식·크기·내용을 확인하고 data URL 로 장면에 담는다 */
  async importModelFile(file) {
    if (!file) return { ok: false, reason: "noFile" };
    if (this._modelImportBusy) {
      this._status("다른 모델을 읽는 중입니다 — 잠시 기다려 주세요.");
      return { ok: false, reason: "busy" };
    }
    const meta = validateModelFileMeta({ name: file.name, size: file.size, type: file.type });
    if (!meta.ok) {
      this._status(meta.message);
      return { ok: false, reason: meta.reason, message: meta.message };
    }
    this._modelImportBusy = true;
    this._status(`${file.name || "모델"} 을 읽는 중입니다…`);
    try {
      let bytes = null;
      let text = null;
      if (typeof file.arrayBuffer === "function") {
        bytes = new Uint8Array(await file.arrayBuffer());
      } else if (typeof FileReader !== "undefined") {
        bytes = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(new Uint8Array(reader.result || []));
          reader.onerror = () => reject(new Error("read"));
          reader.readAsArrayBuffer(file);
        });
      }
      if (!bytes || bytes.length === 0) {
        this._status("파일을 읽지 못했습니다 — 다시 시도해 주세요.");
        return { ok: false, reason: "read" };
      }
      if (meta.format === "gltf" || meta.format === "obj") {
        text = new TextDecoder().decode(bytes);
      }
      const inspected = inspectModelBytes({ format: meta.format, bytes, text });
      if (!inspected.ok) {
        this._status(inspected.message || "모델을 읽지 못했습니다.");
        return { ok: false, reason: inspected.reason, message: inspected.message };
      }

      // 0.27.0 — 모델 경량화 파이프라인: 큰 모델은 감면·텍스처 압축 후 1.5MB 상한 안으로 넣는다
      let finalBytes = bytes;
      let finalText = text;
      let optimization = null;
      const analysis = analyzeModel({ format: meta.format, bytes, text });
      if (shouldOptimizeModel(analysis, MODEL_OPTIMIZE_CONFIG, MODEL_CONFIG.maxFileBytes)) {
        this._status(`${file.name || "모델"} 을 경량화하는 중입니다 — 삼각형 감면·텍스처 압축…`);
        const optimized = await optimizeModel({
          format: meta.format,
          bytes,
          text,
          options: {
            targetTriangles: MODEL_OPTIMIZE_CONFIG.targetTriangles,
            minTriangles: MODEL_OPTIMIZE_CONFIG.minTriangles,
            clusterCellsPerAxis: MODEL_OPTIMIZE_CONFIG.clusterCellsPerAxis,
            maxTextureDimension: MODEL_OPTIMIZE_CONFIG.maxTextureDimension,
            textureJpegQuality: MODEL_OPTIMIZE_CONFIG.textureJpegQuality,
            transcodeImage: (dataUrl, info) => resizeImageDataUrl(dataUrl, info),
          },
        });
        if (optimized.ok) {
          if (optimized.format === "obj") {
            finalText = optimized.text;
            finalBytes = new TextEncoder().encode(finalText);
          } else if (optimized.format === "glb") {
            finalBytes = optimized.bytes;
          } else {
            finalText = optimized.text;
            finalBytes = new TextEncoder().encode(finalText);
          }
          optimization = { ...optimized.report };
          delete optimization.message;
          this._lastModelOptimize = { ...optimization, message: optimized.report.message };
        } else {
          this._status(optimized.message || "모델을 경량화하지 못했습니다.");
        }
      } else {
        this._lastModelOptimize = null;
      }

      if (finalBytes.length > MODEL_CONFIG.maxFileBytes) {
        const message = `모델이 너무 큽니다 — 경량화 후에도 ${Math.round(finalBytes.length / 1000)}KB 로 ${Math.round(
          MODEL_CONFIG.maxFileBytes / 1000
        )}KB 상한을 넘습니다. 더 단순한 모델을 올려 주세요.`;
        this._status(message);
        return { ok: false, reason: "tooLarge", message, report: this._lastModelOptimize };
      }

      const mime =
        meta.format === "glb"
          ? "model/gltf-binary"
          : meta.format === "gltf"
            ? "model/gltf+json"
            : "text/plain";
      const dataUrl = bytesToDataUrl(mime, finalBytes);
      if (dataUrl.length > MODEL_CONFIG.maxDataUrlLength) {
        this._status("모델이 장면에 담기 너무 큽니다 — 더 작은 모델이나 단순한 형식(.obj/.glb)을 올려 주세요.");
        return { ok: false, reason: "invalid" };
      }
      const model = normalizeModel(
        {
          id: nextModelId(this.models, "m"),
          name: String(file.name || "모델").replace(/\.[^.]+$/, "").slice(0, MODEL_CONFIG.nameMaxLength),
          format: meta.format,
          dataUrl,
          byteLength: finalBytes.length,
          optimization: optimization ? { ...optimization } : null,
        },
        { index: this.models.length }
      );
      if (!model) {
        this._status("모델을 장면에 담지 못했습니다 — 크기가 너무 크거나 형식이 맞지 않습니다.");
        return { ok: false, reason: "invalid" };
      }
      const registered = this._registerModel(model);
      if (optimization && this._lastModelOptimize && registered && registered.ok) {
        this._status(`${this._lastModelOptimize.message}${registered.placed || registered.replaced ? "" : " — 미리보기에서 놓으면 적용됩니다"}`);
      }
      return { ...registered, report: this._lastModelOptimize };
    } catch (err) {
      this._status(`모델을 읽지 못했습니다 — ${err?.message || "알 수 없는 오류"}`);
      return { ok: false, reason: "error" };
    } finally {
      this._modelImportBusy = false;
      this._emitState();
    }
  }

  // ===================== S펜·스타일러스 인식 연동 (0.25.0) =====================

  /** 펜 샘플 수신 — 처음 진짜 펜이 나타나면 안내한다(배지·필압·기울기) */
  _onPenSample(sample) {
    if (!sample) return;
    const wasDetected = this.penTracker.detected;
    this.penTracker.registerSample(sample, Date.now());
    if (!wasDetected && this.penTracker.detected) {
      this._status("S펜/스타일러스를 인식했습니다 — 필압으로 선 굵기·네온 밝기가 바뀌고, 펜을 띄우면 붓끝 미리보기 링이 보입니다.");
    }
    const now = Date.now();
    if (now - this._penEmitAt > 90) {
      this._penEmitAt = now;
      this._emitStateOnly();
    }
  }

  /** 펜 호버(접촉 없이 이동) — 붓끝·표면 타겟 미리보기 링을 띄운다 */
  _onPenHover(pointer) {
    if (!pointer) return;
    this.penTracker.setHover(
      pointer,
      {
        isPen: pointer.pointerType === "pen" && !pointer.simulated,
        simulated: Boolean(pointer.simulated),
        pressure: pointer.pressure,
        tiltX: pointer.tiltX,
        tiltY: pointer.tiltY,
        isBarrel: Boolean(pointer.barrel),
      },
      Date.now()
    );
    this._penHover = { ndcX: pointer.ndcX, ndcY: pointer.ndcY, barrel: Boolean(pointer.barrel) };
    this._syncPenHoverRing();
    const now = Date.now();
    if (now - this._penEmitAt > 90) {
      this._penEmitAt = now;
      this._emitStateOnly();
    }
  }

  _onPenHoverEnd() {
    this.penTracker.endHover();
    this._penHover = null;
    this.sceneManager.setPenHover({ visible: false });
    this._emitStateOnly();
  }

  /** 호버 링 위치 계산 — 그리기 모드에 맞는 붓끝·표면 타깃 */
  _penHoverPoint(pointer) {
    if (!pointer) return null;
    if (this.editMode !== EDIT_MODES.PAINT) {
      const hit = this._surfacePoint({ ndcX: pointer.ndcX, ndcY: pointer.ndcY });
      return hit ? [hit.x, hit.y, hit.z] : null;
    }
    if (this.drawMode === DRAW_MODES.SURFACE) {
      if (this.mode === "preview") {
        const hit = this.hitTestManager.hitTestPreviewSurface(pointer.ndcX, pointer.ndcY, this.sceneManager.camera, false);
        return hit ? [hit.position.x, hit.position.y, hit.position.z] : null;
      }
      const surface = this._lastSurfaceHit;
      return surface && surface.position ? [surface.position.x, surface.position.y, surface.position.z] : null;
    }
    if (this.drawMode === DRAW_MODES.ZONE_SNAP) {
      const hit = this._snapRayHit(pointer);
      return hit ? [hit.point[0], hit.point[1], hit.point[2]] : null;
    }
    if (this.drawMode === DRAW_MODES.SLATE) {
      const hit = this.sampleSlate(pointer);
      return hit && hit.inside && hit.point ? [hit.point.x, hit.point.y, hit.point.z] : null;
    }
    const point = this.getBrushTipWorldPoint(pointer);
    return point ? [point.x, point.y, point.z] : null;
  }

  /** 호버 링을 현재 위치·필압·기울기로 갱신한다 */
  _syncPenHoverRing() {
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      this.sceneManager.setPenHover({ visible: false });
      return false;
    }
    const now = Date.now();
    this.penTracker.pruneHover(now);
    if (!this.isRunning || !this.penTracker.isHoverActive(now) || !this._penHover) {
      this.sceneManager.setPenHover({ visible: false });
      return false;
    }
    const point = this._penHoverPoint(this._penHover);
    if (!point) {
      this.sceneManager.setPenHover({ visible: false });
      return false;
    }
    const snap = this.penTracker.snapshot();
    const barrel = this._penHover.barrel || snap.barrelHeld;
    this.sceneManager.setPenHover({
      visible: true,
      position: point,
      radius: PEN_CONFIG.hoverRadiusMeters,
      color: barrel ? PEN_CONFIG.hoverBarrelColor : PEN_CONFIG.hoverColor,
      pressure: snap.pressure,
      tiltRad: (snap.tiltDeg * Math.PI) / 180,
    });
    return true;
  }

  /**
   * S펜 사이드 버튼(배럴) — 지정 동작을 실행한다.
   * pick: 객체 선택(롱프레스 즉시) → 인식 대상이 없으면 그 자리의 선을 지운다 / eraser: 지우개 / snap: 기즈모 스냅 전환
   */
  _handlePenBarrel(pointer) {
    if (!pointer) return false;
    if (this.platformMode === PLATFORM_MODES.VIEWER) return false;
    this.penTracker.barrelHeld = true;
    this.penTracker.lastPenAt = Date.now();
    const action = this.penTracker.sideButtonAction;
    if (action === "snap") {
      this.toggleGizmoSnap();
      return true;
    }
    if (!this.isRunning) return false;
    const ndc = { ndcX: pointer.ndcX ?? 0, ndcY: pointer.ndcY ?? 0 };
    if (action === "eraser") {
      this._pointerNdc = ndc;
      if (!this.eraser) this.setEraser(true);
      this.eraseStrokeAt(ndc);
      this._emitState();
      return true;
    }
    // pick — 객체 선택(롱프레스 즉시 발동)
    const recognized = this._recognizeAtNdc(ndc, { source: "pen" });
    if (recognized) {
      this._emitState();
      return true;
    }
    // 대상이 없으면 그 자리의 선을 지우개로 지운다
    this._pointerNdc = ndc;
    this.eraseStrokeAt(ndc);
    this._emitState();
    return true;
  }

  /** 펜 시뮬레이션 — 마우스·터치를 S펜처럼(필압·기울기·호버) */
  setPenSimulation(on) {
    const next = this.penTracker.setSimulation(on);
    if (this.pointerManager && typeof this.pointerManager.setSimulatePen === "function") {
      this.pointerManager.setSimulatePen(next);
    }
    if (!next) this._onPenHoverEnd();
    this._status(
      next
        ? "펜 시뮬레이션 켜짐 — 마우스(또는 손가락)로 그리면 S펜처럼 필압과 기울기가 적용되고, 움직이면 호버 링이 보입니다."
        : "펜 시뮬레이션 꺼짐 — 실제 S펜/스타일러스 입력을 그대로 받습니다."
    );
    this._emitState();
    return next;
  }

  togglePenSimulation() {
    return this.setPenSimulation(!this.penTracker.simulation);
  }

  togglePenPalmRejection() {
    const next = this.penTracker.togglePalmRejection();
    this._status(next ? "팜 리젝션 켜짐 — 펜이 활동하는 동안 손바닥 터치는 무시됩니다." : "팜 리젝션 꺼짐 — 손가락 터치를 항상 받습니다.");
    this._emitState();
    return next;
  }

  cyclePenSideButton(direction = 1) {
    this.penTracker.cycleSideButtonAction(direction);
    this._status(`S펜 사이드 버튼 동작: ${this.penTracker.sideButtonLabel()}`);
    this._emitState();
    return this.penTracker.sideButtonAction;
  }

  // ===================== 모델 편집 심화 (0.24.0) — 재질·색·파츠·컷 =====================

  /** 선택한 개체가 3D 모델일 때만 — 편집 대상 */
  _selectedModelEntity() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity || entity.kind !== ENTITY_CONFIG.KINDS.MODEL) return null;
    return entity;
  }

  _modelPartCount(entity) {
    try {
      const info = this.sceneManager.getModelPartInfo ? this.sceneManager.getModelPartInfo(entity.id) : null;
      const count = info && info.count ? info.count : 0;
      if (count > 0) return count;
    } catch (_) {}
    const model = findModel(this.models, entity.modelId);
    if (model && model.format === "preset") {
      const parts = getPresetParts(model.presetId);
      if (parts.length > 0) return parts.length;
    }
    return 1;
  }

  _commitModelEdit(entity, label, message = "") {
    this._recordHistory(label);
    this._syncObjects();
    this._touchScene();
    if (message) this._status(message);
    this._emitState();
  }

  /** 재질 프리셋 순환 — 원본 → 메탈 → 매트 → 플라스틱 → 발광 */
  cycleSelectedModelStyle(direction = 1) {
    const entity = this._selectedModelEntity();
    if (!entity) {
      this._status("재질을 바꾸려면 3D 모델을 먼저 선택하세요(모델을 탭하거나 꾹 누르기).");
      return null;
    }
    const next = cycleModelStylePreset(entity.modelStyle, direction);
    this.entityManager.setModelStyle(entity.id, setModelStylePreset(next, next.preset));
    const resolved = resolveModelStyle(next);
    this._commitModelEdit(entity, "모델 재질", `모델 재질을 “${resolved.label}”(으)로 바꿨습니다 — ${describeModelStyle(next)}.`);
    return resolved;
  }

  /** 색 틴트 지정 — hex 문자열 또는 null(원색) */
  setSelectedModelTint(hex) {
    const entity = this._selectedModelEntity();
    if (!entity) return null;
    const next = setModelTint(entity.modelStyle, hex);
    this.entityManager.setModelStyle(entity.id, next);
    this._commitModelEdit(entity, "모델 색", `모델 색을 바꿨습니다 — ${describeModelStyle(next)}.`);
    return next;
  }

  /** 색 틴트 순환 */
  cycleSelectedModelTint(direction = 1) {
    const entity = this._selectedModelEntity();
    if (!entity) return null;
    const next = cycleModelTint(entity.modelStyle, direction);
    this.entityManager.setModelStyle(entity.id, next);
    this._commitModelEdit(entity, "모델 색", `모델 색을 바꿨습니다 — ${describeModelStyle(next)}.`);
    return next;
  }

  /** 파츠 선택 — 인덱스로 */
  setSelectedModelPart(index) {
    const entity = this._selectedModelEntity();
    if (!entity) return null;
    const count = this._modelPartCount(entity);
    const next = clampModelParts(selectModelPart(entity.modelParts, index, count), count);
    this.entityManager.setModelParts(entity.id, next);
    this._commitModelEdit(entity, "파츠 선택", `${describeModelParts(next, count)} — 선택한 파츠만 숨기거나 분리할 수 있습니다.`);
    return next;
  }

  /** 파츠 선택 이동(◀ ▶) */
  stepSelectedModelPart(direction = 1) {
    const entity = this._selectedModelEntity();
    if (!entity) return null;
    const count = this._modelPartCount(entity);
    if (count <= 1) {
      this._status("이 모델은 파츠가 1개입니다 — 여러 메시로 된 모델(로켓·의자 등)에서 파츠를 나룰 수 있습니다.");
      return null;
    }
    const next = clampModelParts(stepModelPart(entity.modelParts, direction, count), count);
    this.entityManager.setModelParts(entity.id, next);
    this._commitModelEdit(entity, "파츠 선택", `${describeModelParts(next, count)} — 선택한 파츠입니다.`);
    return next;
  }

  /** 선택 파츠 숨기기/보이기 */
  toggleSelectedModelPartHidden() {
    const entity = this._selectedModelEntity();
    if (!entity) return null;
    const count = this._modelPartCount(entity);
    const current = clampModelParts(entity.modelParts, count);
    const index = current.selected;
    const next = toggleModelPartHidden(current, index);
    this.entityManager.setModelParts(entity.id, next);
    const nowHidden = next.hidden.includes(index);
    this._commitModelEdit(
      entity,
      nowHidden ? "파츠 숨김" : "파츠 보이기",
      `파츠 ${index + 1}${nowHidden ? "을 숨겼습니다" : "를 다시 보입니다"} — ${describeModelParts(next, count)}.`
    );
    return next;
  }

  /** 선택 파츠를 모델 중심에서 바깥쪽으로 밀어 분리 */
  detachSelectedModelPart() {
    const entity = this._selectedModelEntity();
    if (!entity) return null;
    const count = this._modelPartCount(entity);
    if (count <= 1) {
      this._status("이 모델은 파츠가 1개라 분리할 하위 메시가 없습니다 — 로켓·의자 같은 다파츠 모델을 쓰세요.");
      return null;
    }
    const current = clampModelParts(entity.modelParts, count);
    const index = current.selected;
    let center = null;
    try {
      const info = this.sceneManager.getModelPartInfo ? this.sceneManager.getModelPartInfo(entity.id) : null;
      if (info && info.centers && info.centers[index]) center = info.centers[index];
    } catch (_) {}
    const result = detachModelPart(current, index, center);
    this.entityManager.setModelParts(entity.id, result.parts);
    this._commitModelEdit(
      entity,
      "파츠 분리",
      `파츠 ${index + 1}을 바깥으로 ${MODEL_EDIT_CONFIG.explodeStep.toFixed(2)}m 분리했습니다 — ${describeModelParts(result.parts, count)}.`
    );
    return result.parts;
  }

  /** 파츠 이동·숨김 되돌리기 (오프셋 초기화) */
  resetSelectedModelParts() {
    const entity = this._selectedModelEntity();
    if (!entity) return null;
    const count = this._modelPartCount(entity);
    const next = resetModelParts();
    this.entityManager.setModelParts(entity.id, clampModelParts(next, count));
    this._commitModelEdit(entity, "파츠 되돌리기", "파츠를 원래 자리로 되돌렸습니다.");
    return next;
  }

  /** 클리핑 컷 켜기/끄기 */
  toggleSelectedClip() {
    const entity = this._selectedModelEntity();
    if (!entity) {
      this._status("컷을 적용하려면 3D 모델을 먼저 선택하세요.");
      return null;
    }
    const next = toggleClip(entity.clip);
    this.entityManager.setClip(entity.id, next);
    this._commitModelEdit(
      entity,
      "모델 컷",
      next.enabled
        ? `클리핑 컷을 켰습니다 — ${describeClip(next)}. [축]·[이동]으로 자를 면을 옮겨 보세요.`
        : "클리핑 컷을 꺼서 모델 전체를 보여 줍니다."
    );
    return next;
  }

  /** 컷 축 순환 X → Y → Z */
  cycleSelectedClipAxis(direction = 1) {
    const entity = this._selectedModelEntity();
    if (!entity) return null;
    const base = { ...normalizeClip(entity.clip), enabled: true };
    const next = cycleClipAxis(base, direction);
    this.entityManager.setClip(entity.id, next);
    this._commitModelEdit(entity, "컷 축", `${describeClip(next)}.`);
    return next;
  }

  /** 컷 평면 이동 */
  nudgeSelectedClipOffset(direction = 1) {
    const entity = this._selectedModelEntity();
    if (!entity) return null;
    const base = { ...normalizeClip(entity.clip), enabled: true };
    const next = nudgeClipOffset(base, direction);
    this.entityManager.setClip(entity.id, next);
    this._commitModelEdit(entity, "컷 이동", `${describeClip(next)}.`);
    return next;
  }

  /** 컷 반대쪽 남기기 */
  flipSelectedClip() {
    const entity = this._selectedModelEntity();
    if (!entity) return null;
    const base = { ...normalizeClip(entity.clip), enabled: true };
    const next = flipClip(base);
    this.entityManager.setClip(entity.id, next);
    this._commitModelEdit(entity, "컷 반전", `${describeClip(next)}.`);
    return next;
  }

  /** 컷 초기화(끄기) */
  resetSelectedClip() {
    const entity = this._selectedModelEntity();
    if (!entity) return null;
    this.entityManager.setClip(entity.id, normalizeClip(null));
    this._commitModelEdit(entity, "컷 초기화", "클리핑 컷을 고혼습니다.");
    return null;
  }

  // ===================== AR 공간 실측 — 방 크기·주행 경계·무대 (0.28.0) =====================

  _roomInfo() {
    const room = normalizeRoom(this.room);
    const preset = findRoomPreset(room.preset);
    const bounds = pilotBoundsFromRoom(room, this.pilotState ? this.pilotState.home : [0, 0, 0]);
    return {
      ...room,
      presetLabel: preset ? preset.label : room.preset,
      sourceLabel: ROOM_CONFIG.sourceLabels[room.source] || "수동",
      summary: describeRoom(room, bounds),
      bounds,
      presets: ROOM_CONFIG.presets.map((item) => ({ id: item.id, label: item.label })),
    };
  }

  /** 워크스루 걷기 한계 — 방의 짧은 변 절반 */
  _walkBounds() {
    const room = normalizeRoom(this.room);
    return Math.max(1, Math.min(room.width, room.depth) / 2 - 0.2);
  }

  /** 방 설정이 바뀌면 주행 리그 경계·미리보기 격자를 바로 다시 맞춘다 */
  _applyRoomChange(message = null) {
    this.room = normalizeRoom(this.room);
    if (this.pilotState) {
      const bounds = pilotBoundsFromRoom(this.room, this.pilotState.home);
      attachPilotBounds(this.pilotState, bounds);
      if (this.mode === "preview") {
        const gridSize = previewStageExtent(this.room);
        this.sceneManager.setPilotFlightGrid(true, {
          radius: bounds.radiusMeters,
          size: gridSize,
          divisions: Math.max(20, Math.round(gridSize)),
          home: this.pilotState.home,
          bounds,
        });
      }
    }
    this._touchScene();
    if (message) this._status(message);
    this._emitState();
    return this._roomInfo();
  }

  _roomSummaryLine() {
    return describeRoom(this.room, pilotBoundsFromRoom(this.room, this.pilotState ? this.pilotState.home : [0, 0, 0]));
  }

  /** 프리셋 순환 — 기본 12×12 → 작은방 3×3 → 원룸 5×4 → 거실 6×5 → 회의실 8×6 → 강당 12×9 → 직접 입력 */
  cycleRoomPreset(direction = 1) {
    this.room = nextRoomPreset(this.room, direction);
    const preset = findRoomPreset(this.room.preset);
    return this._applyRoomChange(
      `방 크기: ${preset ? preset.label : this.room.preset} — ${this.room.width.toFixed(1)}×${this.room.depth.toFixed(1)}m. 파일럿 경계·무대가 이 크기에 맞춰집니다.`
    );
  }

  setRoomPreset(presetId) {
    if (!findRoomPreset(presetId)) return null;
    this.room = roomFromPreset(presetId, this.room);
    const preset = findRoomPreset(this.room.preset);
    return this._applyRoomChange(`방 크기를 “${preset ? preset.label : presetId}”(으)로 맞췄습니다 — ${this._roomSummaryLine()}.`);
  }

  /** 직접 입력 — 가로·세로(m) */
  setRoomSize({ width = null, depth = null } = {}) {
    this.room = applyRoomSizeValue(this.room, { width, depth });
    return this._applyRoomChange(`방 크기를 직접 입력했습니다 — ${this.room.width.toFixed(1)}×${this.room.depth.toFixed(1)}m · ${this._roomSummaryLine()}`);
  }

  resetRoomSize() {
    this.room = resetRoomValue();
    return this._applyRoomChange("방 크기를 기본값(12×12m)으로 되돌렸습니다.");
  }

  /** 평면 추정 결과 적용 */
  applyRoomEstimate(estimate) {
    if (!estimate || !estimate.ok) {
      this._status(`평면으로 방 크기를 재지 못했습니다 — ${estimate?.message || "평면이 보이지 않습니다"}. 수동으로 가로·세로를 입력해 주세요.`);
      return null;
    }
    this.room = roomFromEstimate(this.room, estimate);
    return this._applyRoomChange(
      `WebXR 평면 ${estimate.planeCount}개에서 방 크기를 측정했습니다 — ${this.room.width.toFixed(1)}×${this.room.depth.toFixed(1)}m.`
    );
  }

  /** [평면 감지로 측정] 버튼 — AR 세션의 감지 평면으로 방 크기를 잽니다 */
  measureRoomFromXrPlanes() {
    if (this.mode !== "ar") {
      this._status("평면 감지는 AR 세션에서만 됩니다 — [AR 시작] 뒤 방을 비추며 다시 눌러 주세요. 미리보기에서는 수동 입력·프리셋을 쓰면 됩니다.");
      return null;
    }
    const polygons = this._collectXrPlanePolygons(this._lastARFrame);
    if (polygons.length === 0) {
      this._status("아직 감지된 평면이 없습니다 — 바닥을 비추며 잠시 기다렸다가 다시 눌러 주세요. 기기가 평면 감지(plane-detection)를 지원하지 않으면 수동 입력·프리셋을 쓰세요.");
      return null;
    }
    const estimate = estimateRoomFromPolygons(polygons);
    return this.applyRoomEstimate(estimate);
  }

  /** 지금 WebXR 프레임의 평면 폴리곤(월드 좌표) — plane-detection 미지원이면 빈 배열 */
  _collectXrPlanePolygons(frame = null) {
    const targetFrame = frame || this._lastARFrame;
    if (!targetFrame || !targetFrame.detectedPlanes) return [];
    const polygons = [];
    try {
      const refSpace = this.refSpace;
      for (const plane of targetFrame.detectedPlanes) {
        if (!plane || !Array.isArray(plane.polygon) || plane.polygon.length < 3) continue;
        let matrix = null;
        if (plane.planeSpace && typeof targetFrame.getPose === "function" && refSpace) {
          const pose = targetFrame.getPose(plane.planeSpace, refSpace);
          if (pose && pose.transform && pose.transform.matrix) matrix = pose.transform.matrix;
        }
        const toWorld = (pt) => {
          const x = Number(pt && (pt.x ?? pt[0])) || 0;
          const y = Number(pt && (pt.y ?? pt[1])) || 0;
          const z = Number(pt && (pt.z ?? pt[2])) || 0;
          if (!matrix) return [x, y, z];
          // 열 우선 4x4 행렬 (XRPose transform.matrix)
          const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15] || 1;
          return [
            (matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / w,
            (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / w,
            (matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14]) / w,
          ];
        };
        polygons.push(plane.polygon.map(toWorld));
      }
    } catch (_) {}
    return polygons;
  }

  /** AR 프레임의 평면에서 방 크기를 자동 추정 (1초에 한 번) — 직접 입력(manual)은 덮어쓰지 않는다 */
  _updateRoomFromXrFrame(frame = null) {
    if (!frame || !frame.detectedPlanes) return null;
    const now = Date.now();
    if (now - this._lastXrRoomAt < 1000) return null;
    this._lastXrRoomAt = now;
    if (normalizeRoom(this.room).source === "manual") return null;
    const polygons = this._collectXrPlanePolygons(frame);
    if (polygons.length === 0) return null;
    const estimate = estimateRoomFromPolygons(polygons);
    if (!estimate.ok) return null;
    const current = normalizeRoom(this.room);
    if (current.source === "xr" && Math.abs(current.width - estimate.width) < 0.15 && Math.abs(current.depth - estimate.depth) < 0.15) return null;
    return this.applyRoomEstimate(estimate);
  }

  // ===================== 도크 즐겨찾기 — 툴바 사용자화 (0.26.0) =====================

  _favoritesInfo() {
    const items = describeFavoriteItems(this.favorites).filter((item) => item.pinned);
    return {
      list: [...this.favorites],
      items: items.map((item) => ({ ...item })),
      catalog: describeFavoriteItems(this.favorites),
      summary: describeFavorites(this.favorites),
      max: DOCK_FAVORITE_CONFIG.maxFavorites,
    };
  }

  /** 도구 고정/해제 */
  toggleDockFavorite(id) {
    const result = toggleFavorite(this.favorites, id);
    if (!result.changed) {
      this._status(result.message || "즐겨찾기를 바꿀 수 없습니다.");
      this._emitState();
      return this.favorites;
    }
    this.favorites = result.list;
    saveFavorites(this.storage, this.favorites);
    const label = favoriteLabel(id) || id;
    this._status(result.added ? `“${label}” 도구를 도크에 고정했습니다.` : `“${label}” 도크 고정을 해제했습니다.`);
    this._emitState();
    return this.favorites;
  }

  /** 즐겨찾기 순서를 한 칸 앞/뒤로 */
  moveDockFavorite(id, direction = 1) {
    const result = moveFavorite(this.favorites, id, direction);
    if (!result.changed) return this.favorites;
    this.favorites = result.list;
    saveFavorites(this.storage, this.favorites);
    this._emitState();
    return this.favorites;
  }

  resetDockFavorites() {
    this.favorites = resetFavorites();
    saveFavorites(this.storage, this.favorites);
    this._status("도크 즐겨찾기를 기본값으로 되돌렸습니다.");
    this._emitState();
    return this.favorites;
  }

  /** 도크 즐겨찾기 버튼을 눌렀을 때 — 각 도구의 기존 동작으로 그대로 이어 보낸다 */
  runFavoriteAction(id) {
    switch (id) {
      case "undo":
        return this.undoHistory();
      case "redo":
        return this.redoHistory();
      case "eraser":
        if (this.editMode !== EDIT_MODES.PAINT) this.setEditMode(EDIT_MODES.PAINT);
        return this.toggleEraser();
      case "neon":
        if (this.editMode !== EDIT_MODES.PAINT) this.setEditMode(EDIT_MODES.PAINT);
        return this.setBrushStyle(this.brush.style === "neon" ? "solid" : "neon");
      case "mode-slate":
        // 0.26.0 보완 — 도크 즐겨찾기에서 그리기 모드로 갈 때는 그리기 탭으로 함께 전환한다
        if (this.editMode !== EDIT_MODES.PAINT) this.setEditMode(EDIT_MODES.PAINT);
        this.setDrawMode(DRAW_MODES.SLATE);
        return DRAW_MODES.SLATE;
      case "mode-pilot":
        if (this.editMode !== EDIT_MODES.PAINT) this.setEditMode(EDIT_MODES.PAINT);
        this.setDrawMode(DRAW_MODES.PILOT);
        return DRAW_MODES.PILOT;
      case "entity-cube":
        return this.placeEntity(ENTITY_CONFIG.KINDS.CUBE);
      case "entity-model":
        return this.placeEntity(ENTITY_CONFIG.KINDS.MODEL);
      case "zone-add":
        return this.addZone();
      case "trigger-gaze":
        return this.setSelectedEntityTrigger(TRIGGER_CONFIG.KINDS.GAZE);
      case "scene-save":
        return this.saveScene();
      case "scene-share":
        return this.buildShareLink();
      case "stage-theme":
        return this.cycleStageTheme();
      default:
        this._status("알 수 없는 즐겨찾기 도구입니다.");
        return null;
    }
  }

  // ===================== 파일럿(조종사) 그리기 모드 (0.23.0) =====================

  _startPilotRig({ resetPosition = true } = {}) {
    const camera = this.sceneManager.camera;
    const start = camera ? [camera.position.x, camera.position.y - PILOT_CONFIG.eyeLiftMeters, camera.position.z] : [0, 0, 0];
    const yaw = this.mode === "preview" ? this._previewYaw : 0;
    if (!this.pilotState || resetPosition) {
      this.pilotState = createPilotState(start, { yaw: Number(yaw) || 0 });
    }
    attachPilotBounds(this.pilotState, pilotBoundsFromRoom(this.room, this.pilotState.home));
    this._pilotHudAccumulator = 0;
    return this.pilotState;
  }

  _stopPilotRig() {
    if (!this.pilotState) return false;
    this._finishCurrentStrokeAndUnlock();
    this.pilotState = null;
    this.sceneManager.setBrushTipVisible(false);
    this.sceneManager.setPilotFlightGrid(false);
    return true;
  }

  setPilotSteer(x, y) {
    if (!this.pilotState) return null;
    setPilotSteer(this.pilotState, x, y);
    return { x: this.pilotState.steerX, y: this.pilotState.steerY };
  }

  setPilotThrottle(value) {
    if (!this.pilotState) return null;
    setPilotThrottle(this.pilotState, value);
    return this.pilotState.throttle;
  }

  setPilotBrakeInput(on) {
    if (!this.pilotState) return null;
    setPilotBrake(this.pilotState, on);
    this._emitState();
    return this.pilotState.brake;
  }

  nudgePilotAltitude(direction) {
    if (!this.pilotState) return null;
    nudgePilotAltitude(this.pilotState, direction);
    this._emitState();
    return this.pilotState.position[1];
  }

  togglePilotDrawAction() {
    if (!this.pilotState) return null;
    togglePilotDraw(this.pilotState);
    if (!this.pilotState.drawing) this._finishCurrentStrokeAndUnlock();
    this._emitState();
    this._status(
      this.pilotState.drawing
        ? "그리기 켬 — 주행하는 붓끝이 선을 남깁니다."
        : "그리기 끔 — 이동만 합니다."
    );
    return this.pilotState.drawing;
  }

  resetPilotAction() {
    if (!this.pilotState) return null;
    this._finishCurrentStrokeAndUnlock();
    resetPilot(this.pilotState, { yaw: this.mode === "preview" ? this._previewYaw : this.pilotState.yaw });
    this._emitState();
    this._status(PILOT_CONFIG.resetMessage);
    return this.pilotState.position;
  }

  /** 파일럿 프레임 — 주행·붓끝·카메라(미리보기)를 갱신한다 */
  _updatePilotFrame(dt) {
    if (!this.isRunning || this.drawMode !== DRAW_MODES.PILOT) return;
    if (!this.pilotState) this._startPilotRig();
    const state = this.pilotState;
    if (!state) return;

    // 0.28.0 — 공간 실측 방 크기를 주행 경계로 (홈 기준 사각형)
    const roomBounds = pilotBoundsFromRoom(this.room, state.home);
    attachPilotBounds(state, roomBounds);
    stepPilot(state, dt);

    // 미리보기는 시점 자체가 공간을 주행한다(AR 에서는 사용자가 직접 걷기 때문에 리그만 주행)
    if (this.mode === "preview") {
      const gridSize = previewStageExtent(this.room);
      this.sceneManager.setPilotFlightGrid(true, {
        radius: roomBounds.radiusMeters,
        size: gridSize,
        divisions: Math.max(20, Math.round(gridSize)),
        home: state.home,
        bounds: roomBounds,
      });
      const pose = pilotCameraPose(state);
      if (pose) {
        const camera = this.sceneManager.camera;
        camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
        camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
        camera.updateMatrixWorld();
      }
    }

    const tip = pilotTip(state);
    if (tip) {
      this.sceneManager.setBrushTipVisible(true);
      this.sceneManager.setBrushTipPosition(new THREE.Vector3(tip[0], tip[1], tip[2]));
      if (state.drawing) {
        if (!this._isStrokeActive) {
          this._isStrokeActive = true;
          this._beginStroke(new THREE.Vector3(tip[0], tip[1], tip[2]));
        } else {
          this._appendStroke(new THREE.Vector3(tip[0], tip[1], tip[2]));
        }
      } else if (this._isStrokeActive) {
        this._finishCurrentStrokeAndUnlock();
        this._recordHistory("파일럿 획");
        this._touchScene();
      }
    }

    this._pilotHudAccumulator += dt;
    if (this._pilotHudAccumulator >= PILOT_CONFIG.hudUpdateIntervalSeconds) {
      this._pilotHudAccumulator = 0;
      this._emitState();
      this.onStatusChange({ message: this._pilotMessage(), mode: this._getHudModeLabel() });
    }
  }

  _pilotMessage() {
    const state = this.pilotState;
    if (!state) return "파일럿 준비 중입니다 — 잠시 뒤 다시 눌러 주세요.";
    const speed = Math.abs(state.speed).toFixed(2);
    const heading = headingDegrees(state).toFixed(0);
    if (state.atBoundary) {
      const boundaryRadius = pilotBoundaryRadius(state);
      return `경계(반경 ${boundaryRadius}m · 방 ${this.room.width.toFixed(1)}×${this.room.depth.toFixed(1)}m)에 닿았습니다 — 핸들로 방향을 돌리거나 [리셋]으로 돌아오세요. ${speed}m/s · 방위 ${heading}°`;
    }
    return state.drawing
      ? `파일럿 주행 중 — ${speed}m/s · 방위 ${heading}° · 붓끝이 선을 남깁니다. [브레이크]로 세우세요.`
      : `파일럿 대기 — 핸들로 방향을 잡고 [스로틀]로 전진하세요. ${speed}m/s · 방위 ${heading}°.`;
  }

  // ===================== 꾹 누르기 객체 인식 =====================

  _longPressRingPayload(progress) {
    const origin = this.longPress.origin || { ndcX: 0, ndcY: 0 };
    const width = typeof window !== "undefined" ? window.innerWidth || 1 : 1;
    const height = typeof window !== "undefined" ? window.innerHeight || 1 : 1;
    return {
      visible: progress > 0,
      progress,
      x: ((origin.ndcX + 1) / 2) * width,
      y: ((1 - origin.ndcY) / 2) * height,
    };
  }

  /** 데스크톱 보조 — 화면 가운데를 꾹 누른 것으로 처리한다(L 키) */
  longPressAtCenter() {
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      this._status("일반 사용자 뷰에서는 꾹 누르기 편집을 쓰지 않습니다 — 개체를 탭하면 반응합니다.");
      return null;
    }
    if (!this.isRunning) {
      this._status("미리보기나 AR을 시작한 뒤 화면 가운데 대상을 인식할 수 있습니다.");
      return null;
    }
    this._pointerNdc = { ndcX: 0, ndcY: 0 };
    this.longPress.start(Date.now() - LONG_PRESS_CONFIG.holdMs, { ndcX: 0, ndcY: 0 });
    this._longPressActive = true;
    this._updateLongPressFrame(Date.now());
    return this._selection;
  }

  _beginLongPress() {
    if (!this.isRunning) return false;
    this.longPress.start(Date.now(), this._pointerNdc);
    this._longPressActive = true;
    this.onLongPress(this._longPressRingPayload(0.01));
    return true;
  }

  /**
   * 0.43.0 — 진행 중인 꾹 누르기 준비를 접는다(링 숨김 포함).
   * 개체 드래그를 시작하는 손짓은 인식용 꾹 누르기가 아니라서, 450ms 뒤에 "꾹 누르기 인식"이
   * 끼어들어 포인터 추적을 끊고 다른 대상을 고르는 사고를 막는다.
   */
  _cancelLongPress() {
    const wasActive = this._longPressActive || this.longPress.phase !== "idle";
    this._longPressActive = false;
    this.longPress.reset();
    if (wasActive) this.onLongPress({ visible: false, progress: 0, x: 0, y: 0 });
    return wasActive;
  }

  _updateLongPressFrame(now = Date.now()) {
    if (!this._longPressActive) return;
    // 0.43.0 — 개체를 끌고 있는 동안에는 인식 타이머를 진행하지 않는다(방어)
    if (this._draggingEntityId || this._gizmoDrag) return;
    this.longPress.tick(now);
    if (this.longPress.isFired) {
      if (this.longPress.consumeFired()) this._fireLongPress();
      return;
    }
    this.onLongPress(this._longPressRingPayload(this.longPress.progress(now)));
  }

  _endLongPress() {
    if (!this._longPressActive) return { fired: false };
    const result = this.longPress.end();
    this._longPressActive = false;
    this.onLongPress({ visible: false, progress: 0, x: 0, y: 0 });
    return result;
  }

  /** 꾹 누른 지점의 대상을 인식해 즉시 편집으로 들어간다 */
  _fireLongPress() {
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      this._longPressActive = false;
      this.onLongPress({ visible: false, progress: 0, x: 0, y: 0 });
      return null;
    }
    // 0.43.0 — 끌고 있는 중에는 인식이 끼어들지 않는다(방어: 포인터 추적과 선택을 끊지 않게)
    if (this._draggingEntityId || this._gizmoDrag) {
      this._longPressActive = false;
      this.onLongPress({ visible: false, progress: 0, x: 0, y: 0 });
      return null;
    }
    const ndc = this.longPress.origin || this._pointerNdc;
    this._longPressActive = false;
    this.onLongPress({ visible: false, progress: 0, x: 0, y: 0, recognized: true });
    this._finishCurrentStrokeAndUnlock();
    // 이 손짓은 꾹 누르기로 소비한다 — 손을 떼도 탭으로 처리되지 않게
    this._pointerStartNdc = null;
    this.pointerManager.reset();
    return this._recognizeAtNdc(ndc, { source: "longPress" });
  }

  /**
   * 화면 좌표(NDC) 아래 대상 인식 — 꾹 누르기와 S펜 사이드 버튼이 함께 쓴다. 순서: 개체 → 구역 → 그린 선.
   * 반환: { kind, id } | null
   */
  _recognizeAtNdc(ndc, { source = "longPress" } = {}) {
    if (!ndc) return null;
    const camera = this.sceneManager.camera;
    if (!camera) return null;
    const hit = this.sceneManager.pick(ndc.ndcX, ndc.ndcY, camera);
    if (hit && hit.type === "entity") {
      const entity = this.entityManager.select(hit.id);
      if (!entity) return null;
      this._strokeSelection = null;
      this._selection = { kind: SELECTION_CONFIG.kinds.ENTITY, id: hit.id };
      if (this.editMode !== EDIT_MODES.ENTITY) this.setEditMode(EDIT_MODES.ENTITY);
      this._syncObjects();
      this._emitState();
      this._status(
        `“${this._entityLabel(entity)}” 인식 — 기즈모로 바로 ${GIZMO_CONFIG.modeLabels[this.gizmoMode]}하고, 아래 패널에서 위치·크기·동작을 다룰 수 있습니다.`
      );
      return { kind: "entity", id: hit.id };
    }

    if (hit && hit.type === "zone") {
      const zone = this.zoneManager.select(hit.id);
      if (!zone) return null;
      this._strokeSelection = null;
      this._selection = { kind: SELECTION_CONFIG.kinds.ZONE, id: hit.id };
      if (this.editMode !== EDIT_MODES.ZONE) this.setEditMode(EDIT_MODES.ZONE);
      this._syncObjects();
      this._emitState();
      this._status(`구역 “${zone.label}” 인식 — 아래 패널에서 이름·크기를 바꾸거나 [구역] 도구함에서 색·잠금을 다루세요.`);
      return { kind: "zone", id: hit.id };
    }

    const stroke = this.sceneManager.pickStroke(ndc.ndcX, ndc.ndcY, camera, {
      thresholdMeters: LONG_PRESS_CONFIG.strokePickThresholdMeters,
      maxDistanceMeters: LONG_PRESS_CONFIG.strokePickMaxDistanceMeters,
    });
    if (stroke) {
      const bounds = this.sceneManager.getStrokeBounds(stroke.id);
      if (bounds) {
        this.entityManager.select(null);
        this.zoneManager.select(null);
        this._strokeSelection = { id: stroke.id, center: bounds.center, size: bounds.size };
        this._selection = { kind: SELECTION_CONFIG.kinds.STROKE, id: stroke.id };
        this._syncObjects();
        this._emitState();
        this._status("그린 선을 인식했습니다 — 패널에서 [선 지우기]로 지울 수 있습니다.");
        return { kind: "stroke", id: stroke.id };
      }
    }

    if (source === "longPress") {
      this._status("꾹 누른 자리에 인식할 개체가 없습니다 — 개체·구역·선 위를 450ms 눌러 보세요.");
    }
    return null;
  }

  /** 인식한 선 지우기 */
  deleteSelectedStroke() {
    const selection = this._strokeSelection;
    if (!selection) return { ok: false, reason: "noSelection" };
    const removed = this.strokeManager.removeById(selection.id);
    this._strokeSelection = null;
    this._selection = { kind: null, id: null };
    if (removed) {
      this._recordHistory("선 지우기");
      this._touchScene();
      this._status("인식한 선을 지웠습니다.");
    }
    this._syncObjects();
    this._emitState();
    return { ok: Boolean(removed) };
  }

  _getModePrefix() {
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      const visible = this._viewerInfo().counts;
      // 0.30.0 — 배지가 "👀 일반 사용자 · 일반 사용자 뷰 4/5"처럼 같은 말을 되풀이하지 않게
      return `표시 ${visible.visible}/${visible.total}`;
    }
    if (this.editMode === EDIT_MODES.ZONE) {
      return `구역 ${this.zoneManager.count()}`;
    }
    if (this.editMode === EDIT_MODES.ENTITY) {
      return `개체 ${this.entityManager.count()}`;
    }
    if (this.editMode === EDIT_MODES.ANCHOR) {
      const snapshot = this.geoManager.snapshot();
      return `기준점 ${snapshot.statusLabel}`;
    }
    if (this.editMode === EDIT_MODES.SCENE) {
      return `장면${this._revision ? ` r${this._revision}` : ""}`;
    }
    if (this.drawMode === DRAW_MODES.ZONE_SNAP) {
      return this._snapHit ? `구역 면(${this._snapHit.label || "면"})` : "구역 면";
    }
    if (this.drawMode === DRAW_MODES.PHONE_BRUSH) {
      return `폰 붓(${this.phoneBrushDistanceMeters.toFixed(2)}m)`;
    }
    if (this.drawMode === DRAW_MODES.AIR) {
      return `공중(${this.airDistanceMeters.toFixed(1)}m)`;
    }
    if (this.drawMode === DRAW_MODES.SLATE) {
      const slate = this.slateManager.snapshot();
      const mode = slate.locked ? "고정" : "따라오기";
      return `스케치판(${mode} ${slate.distance.toFixed(1)}m)`;
    }
    if (this.drawMode === DRAW_MODES.PILOT) {
      const snapshot = pilotSnapshot(this.pilotState);
      return `파일럿(${snapshot.speed.toFixed(2)}m/s ${snapshot.heading}°)`;
    }
    return "표면";
  }

  _getSessionModeLabel() {
    if (!this.isRunning) return "대기 중";
    return this.mode === "ar" ? "AR 실행 중" : "미리보기";
  }

  _getHudModeLabel() {
    return `${this._getModePrefix()} · ${this._getSessionModeLabel()}`;
  }

  _syncBrushTipIndicatorVisibility() {
    const showTip =
      this.isRunning &&
      this.platformMode !== PLATFORM_MODES.VIEWER &&
      this.editMode === EDIT_MODES.PAINT &&
      (this.drawMode === DRAW_MODES.PHONE_BRUSH || this.drawMode === DRAW_MODES.PILOT);
    this.sceneManager.setBrushTipVisible(showTip);
  }

  /**
   * 붓끝 3D 월드 좌표를 정하는 단일 진입점
   * - 폰 붓: 카메라 정면 phoneBrushDistanceMeters(0.45m)
   * - 표면: 잠긴 평면 교점(또는 미리보기 가상 표면 교점)
   * - 공중: 포인터 광선 * airDistanceMeters
   */
  getBrushTipWorldPoint(pointer = null) {
    const camera = this.sceneManager.camera;
    if (!camera) return null;

    if (this.drawMode === DRAW_MODES.PHONE_BRUSH) {
      return this.hitTestManager.computePhoneBrushPoint(
        camera,
        this.phoneBrushDistanceMeters
      );
    }

    if (this.drawMode === DRAW_MODES.PILOT) {
      const tip = pilotTip(this.pilotState);
      return tip ? new THREE.Vector3(tip[0], tip[1], tip[2]) : null;
    }

    const activePtr = pointer || this._latestPointer || { ndcX: 0, ndcY: 0 };

    if (this.drawMode === DRAW_MODES.AIR) {
      return this.hitTestManager.computeAirPoint(
        activePtr.ndcX,
        activePtr.ndcY,
        camera,
        this.airDistanceMeters
      );
    }

    if (this.drawMode === DRAW_MODES.SURFACE) {
      if (this.hitTestManager.isSurfaceLocked()) {
        return this.hitTestManager.intersectLockedPlane(
          activePtr.ndcX,
          activePtr.ndcY,
          camera
        );
      }
      if (this.mode === "preview") {
        const hit = this.hitTestManager.hitTestPreviewSurface(
          activePtr.ndcX,
          activePtr.ndcY,
          camera,
          false
        );
        return hit ? hit.position : null;
      }
    }

    if (this.drawMode === DRAW_MODES.ZONE_SNAP) {
      const hit = this._snapRayHit(activePtr);
      return hit ? hit.point : null;
    }

    return null;
  }

  /** 화면 광선과 구역 면의 교점 — 선택한 구역을 우선한다 (0.13.0) */
  _snapRayHit(pointer = null) {
    if (this.zoneManager.count() === 0) return null;
    const camera = this.sceneManager.camera;
    const ptr = pointer || this._latestPointer || { ndcX: 0, ndcY: 0 };
    const ray = this.hitTestManager.cameraRay(ptr.ndcX ?? 0, ptr.ndcY ?? 0, camera);
    if (!ray) return null;
    const preferred = this.zoneManager.selectedId;
    return intersectZones(this.zoneManager.list(), ray.origin, ray.direction, {
      preferredZoneId: preferred,
      maxDistance: SNAP_PAINT_CONFIG.maxDistanceMeters,
      offset: SNAP_PAINT_CONFIG.faceOffsetMeters,
    });
  }

  /** 스냅 면 하이라이트를 현재 교점에 맞춘다 */
  _syncSnapFace(hit = null) {
    this._snapHit = hit || null;
    if (this.drawMode !== DRAW_MODES.ZONE_SNAP || !this.isRunning) {
      this.sceneManager.setSnapFace(null);
      return;
    }
    this.sceneManager.setSnapFace(hit && hit.faceRef ? hit.faceRef : null, Boolean(this._isStrokeActive));
  }

  setDrawMode(nextMode) {
    const validModes = [DRAW_MODES.PHONE_BRUSH, DRAW_MODES.SURFACE, DRAW_MODES.AIR, DRAW_MODES.SLATE, DRAW_MODES.ZONE_SNAP, DRAW_MODES.PILOT];
    if (!validModes.includes(nextMode)) return;
    if (this.drawMode === nextMode) return;

    if (this.drawMode === DRAW_MODES.PILOT) this._stopPilotRig();
    this._finishCurrentStrokeAndUnlock();
    this.strokeManager.resetSmoothingState();
    this.drawMode = nextMode;
    this._syncBrushTipIndicatorVisibility();

    if (this.drawMode === DRAW_MODES.PILOT) {
      this._startPilotRig();
      this.sceneManager.hideReticle();
      this._emitState();
      this.onStatusChange({
        message:
          "파일럿 모드 — [핸들]을 밀어 방향을 잡고, [스로틀]을 올려 전진하세요. [그리기]를 켜면 주행하는 붓끝이 선을 남깁니다.",
        mode: `${this._getModePrefix()} · 파일럿`,
      });
      return;
    }

    if (this.drawMode === DRAW_MODES.ZONE_SNAP) {
      this._snapHit = null;
      this._snapStroke = null;
      this.sceneManager.hideReticle();
      this.sceneManager.setSnapFace(null);
      const zones = this.zoneManager.count();
      this._emitState();
      this.onStatusChange({
        message:
          zones === 0
            ? "구역 면 그리기 — 먼저 [구역] 탭에서 구역을 만들어 주세요. 구역의 벽·바닥에 자석처럼 붙어 그려집니다."
            : this.zoneManager.selectedId
              ? "구역 면 그리기 — 선택한 구역의 벽/바닥에 붙어 그려집니다. 다른 구역에 그리려면 [구역] 탭에서 그 구역을 탭해 고르세요."
              : "구역 면 그리기 — 화면을 비추면 가장 가까운 구역의 벽/바닥에 붙어 그려집니다.",
        mode: `${this._getModePrefix()} · 구역 면`,
      });
      return;
    }

    if (this.drawMode === DRAW_MODES.SLATE && this.isRunning) {
      // 판이 없으면 지금 보는 방향에 바로 세워 준다(사용자가 버튼을 한 번 더 누르지 않아도 되게)
      // 저장된 판이 시야 밖이면 지금 보는 방향으로 다시 세운다(복원된 판을 찾지 못하는 혼란 방지).
      // 모드를 고르는 것만으로 세우는 판은 사용자의 편집이 아니므로 이력에는 남기지 않는다.
      if (this._slateNeedsRecentering()) {
        const pose = this._cameraPose();
        if (pose) this.slateManager.place(pose, { keepLock: false });
      }
      this._ensureSlatePlaced();
      // 모드를 다시 고르면 판을 항상 보이게 — 숨긴 채로 들어오면 그릴 곳이 없어 보인다
      this.slateManager.setVisible(true);
      this.sceneManager.hideReticle();
      this._syncSlateMesh();
      this._saveSlateHint();
    } else {
      this._syncSlateMesh();
    }

    if (this.drawMode === DRAW_MODES.PHONE_BRUSH && this.isRunning) {
      const tip = this.getBrushTipWorldPoint();
      if (tip) {
        this.sceneManager.setBrushTipPosition(tip);
      }
      this.sceneManager.hideReticle();
    }

    this._emitState();
    this.onStatusChange({
      message: this._drawModeMessage(),
      mode: `${this._getModePrefix()} · ${this._getSessionModeLabel()}`,
    });
  }

  _drawModeMessage() {
    if (this.drawMode === DRAW_MODES.PHONE_BRUSH) {
      return `폰 붓(${this.phoneBrushDistanceMeters.toFixed(2)}m) 모드 — 화면 아무 곳이나 누른 채 폰을 붓처럼 움직여 보세요.`;
    }
    if (this.drawMode === DRAW_MODES.AIR) {
      return `공중 모드(${this.airDistanceMeters.toFixed(1)}m 고정 거리)로 전환했습니다.`;
    }
    if (this.drawMode === DRAW_MODES.ZONE_SNAP) {
      return "구역 면 그리기 — 구역의 벽/바닥에 자석처럼 붙어 그려집니다.";
    }
    if (this.drawMode === DRAW_MODES.SLATE) {
      const slate = this.slateManager.snapshot();
      return slate.locked
        ? `스케치판 모드 — 판을 공간에 고정했습니다(${slate.distance.toFixed(1)}m). 판 안쪽을 드래그해 그리세요.`
        : `스케치판 모드 — 판이 눈앞 ${slate.distance.toFixed(1)}m에서 카메라를 따라옵니다. 판 안쪽을 드래그해 그리세요.`;
    }
    if (this.drawMode === DRAW_MODES.PILOT) {
      return "파일럿 모드 — 핸들로 방향, 스로틀로 전진, [그리기]로 선을 남깁니다.";
    }
    return "표면 모드(터치 시 평면 잠금)로 전환했습니다.";
  }

  // ===================== 되돌리기 · 색/굵기 · 지우개 (0.9.0) =====================

  /** 이력에 쌓을 장면 데이터 — 획 레코드는 구조 공유, 구역·개체는 복제(개체에는 runtime 표시 포함) */
  _captureHistoryState() {
    return createSceneSnapshot({
      strokes: this.strokeManager.exportStrokesCached(),
      zones: this.zoneManager.list(),
      entities: this.entityManager.listForHistory(),
      chains: this.chains,
      markers: this.markerAnchors,
      slate: this.slateManager.captureState(),
    });
  }

  /** 동작 뒤 상태를 이력에 쌓는다 */
  _recordHistory(label, audit = null) {
    this._historyDirty = false;
    this.history.push(this._captureHistoryState(), label);
    this._emitState();
    if (audit) {
      const info = typeof audit === "function" ? audit() : audit;
      this._audit(info.action || "edit", {
        target: info.target || "",
        before: info.before !== undefined ? info.before : label,
        after: info.after !== undefined ? info.after : null,
        detail: info.detail || "",
      });
    }
    return this.history.summary();
  }

  /**
   * 0.36.0 — 연쇄·반응·재생 토글이 엔진 쪽에서 바꾼 런타임 값(보임/숨김·재생 여부·속도·현재 자세)을
   * 현재 이력의 기준 스냅샷에 반영한다. 그러지 않으면 다음 사용자 동작의 델타가 그 런타임 변화를
   * 사용자 편집으로 잘못 담아, 되돌리기가 엉뚱한 개체를 건드릴 수 있다.
   */
  _syncHistoryBaselineEntity(id) {
    const entry = this.history && typeof this.history.current === "function" ? this.history.current() : null;
    if (!entry || !Array.isArray(entry.entities)) return;
    const record = entry.entities.find((e) => e && e.id === id);
    const live = this.entityManager.get(id);
    if (!record || !live) return;
    record.center = [live.center[0], live.center[1], live.center[2]];
    record.motionTime = live.motionTime;
    record.motion = live.motion || null;
    record.motionPlaying = Boolean(live.motionPlaying);
    record.rotationX = live.pose ? live.pose.rotationX || 0 : 0;
    record.rotationY = live.pose ? live.pose.rotationY : 0;
    record.rotationZ = live.pose ? live.pose.rotationZ || 0 : 0;
    record.scaleMul = live.pose ? live.pose.scaleMul : 1;
    record.billboard = Boolean(live.pose && live.pose.billboard);
    record.hidden = Boolean(live.hidden);
    record.runtime = Boolean(live.motion && live.motionPlaying);
  }

  /** 이력 상태를 장면에 붙인다(획은 다시 만들어 붙이고, 구역·개체는 그대로 교체) — 0.36.0부터는 델타가 없는 예전 호출용 fallback */
  _applyHistoryState(state) {
    if (!state) return false;
    this._finishCurrentStrokeAndUnlock();
    this.zoneManager.removeAll();
    this.entityManager.removeAll();
    if (Array.isArray(state.zones) && state.zones.length > 0) this.zoneManager.restore(state.zones);
    if (Array.isArray(state.entities) && state.entities.length > 0) this.entityManager.restore(state.entities);
    if (Array.isArray(state.markers)) this.markerAnchors = state.markers.map((a) => ({ ...a, worldOffset: { ...a.worldOffset } }));
    this.strokeManager.restoreStrokes(state.strokes || []);
    if (state.slate) this.slateManager.applyCapturedState(state.slate);
    this._syncObjects();
    this._syncSlateMesh();
    this._touchScene();
    this._emitState();
    return true;
  }

  /**
   * 0.36.0 — 되돌리기/다시 실행은 델타가 가리키는 항목·필드만 되돌린다.
   * 그 동작이 만지지 않은 개체(특히 스스로 움직이는 개체)의 위치·모션 시간·자세는 건드리지 않는다.
   */
  _applyHistoryPatch(patch, direction = "undo") {
    if (!patch) return false;
    const undo = direction !== "redo";
    this._finishCurrentStrokeAndUnlock();

    // 획 — 불변 레코드라 새로 생긴 것만 지우고, 사라진 것만 제자리에 되살린다
    const strokes = patch.strokes || {};
    const strokeAdds = undo ? strokes.removed || [] : strokes.added || [];
    const strokeRemoves = undo ? strokes.added || [] : strokes.removed || [];
    for (const entry of strokeRemoves) this.strokeManager.removeById(entry.item.id);
    for (const entry of [...strokeAdds].sort((a, b) => a.index - b.index)) {
      this.strokeManager.addRecord(entry.item, entry.index);
    }

    // 구역 → 개체 순서(개체가 구역을 참조하므로 구역을 먼저 되살린다)
    const zones = patch.zones || {};
    const zoneAdds = undo ? zones.removed || [] : zones.added || [];
    const zoneRemoves = undo ? zones.added || [] : zones.removed || [];
    const zoneUpdates = zones.updated || [];
    for (const entry of [...zoneAdds].sort((a, b) => a.index - b.index)) {
      this.zoneManager.restoreOne(entry.item, entry.index);
    }
    for (const entry of zoneRemoves) this.zoneManager.remove(entry.item.id);
    for (const update of zoneUpdates) {
      this.zoneManager.applyHistoryPatch(update.id, undo ? update.before : update.after);
    }

    const entities = patch.entities || {};
    const entityAdds = undo ? entities.removed || [] : entities.added || [];
    const entityRemoves = undo ? entities.added || [] : entities.removed || [];
    const entityUpdates = entities.updated || [];
    for (const entry of [...entityAdds].sort((a, b) => a.index - b.index)) {
      this.entityManager.restoreOne(entry.item, entry.index);
    }
    for (const entry of entityRemoves) this.entityManager.remove(entry.item.id);
    for (const update of entityUpdates) {
      this.entityManager.applyHistoryPatch(update.id, undo ? update.before : update.after, {
        runtime: undo ? update.beforeRuntime : update.afterRuntime,
      });
    }

    // 0.39.0 — 연쇄 규칙 델타: 추가·삭제·필드(토글/내용) 되돌리기
    const chainsPatch = patch.chains || null;
    if (chainsPatch) {
      const chainAdds = undo ? chainsPatch.removed || [] : chainsPatch.added || [];
      const chainRemoves = undo ? chainsPatch.added || [] : chainsPatch.removed || [];
      for (const entry of chainRemoves) this.chains = this.chains.filter((rule) => rule.id !== entry.item.id);
      for (const entry of [...chainAdds].sort((a, b) => a.index - b.index)) {
        if (!this.chains.some((rule) => rule.id === entry.item.id)) {
          const at = Math.min(Math.max(0, entry.index), this.chains.length);
          this.chains.splice(at, 0, JSON.parse(JSON.stringify(entry.item)));
        }
      }
      for (const update of chainsPatch.updated || []) {
        const rule = this.chains.find((item) => item.id === update.id);
        if (!rule) continue;
        const fields = undo ? update.before : update.after;
        for (const key of Object.keys(fields)) rule[key] = JSON.parse(JSON.stringify(fields[key]));
      }
      this.chainEngine.reset();
      this.chainEngine.pruneTo(this.chains);
    }

    if (patch.slate) {
      const slateState = undo ? patch.slate.before : patch.slate.after;
      if (slateState) this.slateManager.applyCapturedState(slateState);
    }

    // 0.44.0 — 마커 앵커 델타: 등록·수정·삭제 되돌리기(그 마커만 되돌린다)
    if (patch.markers) {
      this.markerAnchors = applyMarkerListPatch(this.markerAnchors, patch.markers, undo);
      const st = this._markerState;
      if (st.selectedId && !this.markerAnchors.some((a) => a.id === st.selectedId)) {
        this._markerState = { ...st, selectedId: this.markerAnchors.length ? this.markerAnchors[0].id : null };
      }
      if (st.activeId && !this.markerAnchors.some((a) => a.id === st.activeId)) {
        this._markerState = {
          ...this._markerState,
          activeId: null,
          appliedAt: 0,
          detection: null,
          transform: null,
          source: "",
          simulated: false,
          sessionOnly: false,
          beforeOrigin: null,
          message: "",
        };
      }
    }

    this._syncObjects();
    this._syncSlateMesh();
    this._touchScene();
    this._emitState();
    return true;
  }

  undoHistory() {
    if (!this._guard("edit", "history.undo")) return false;
    const result = this.history.undo();
    if (!result) {
      this._status("되돌릴 작업이 없습니다.");
      return false;
    }
    if (result.patch) this._applyHistoryPatch(result.patch, "undo");
    else this._applyHistoryState(result.state);
    this._audit("history.undo", { target: result.label, before: result.label, after: "취소" });
    this._status(`되돌렸습니다 — ${result.label} 취소 (남은 이력 ${this.history.index}단계)`);
    return true;
  }

  redoHistory() {
    if (!this._guard("edit", "history.redo")) return false;
    const result = this.history.redo();
    if (!result) {
      this._status("다시 실행할 작업이 없습니다.");
      return false;
    }
    if (result.patch) this._applyHistoryPatch(result.patch, "redo");
    else this._applyHistoryState(result.state);
    this._audit("history.redo", { target: result.label, before: result.label, after: "다시 실행" });
    this._status(`다시 실행했습니다 — ${result.label}`);
    return true;
  }

  /** [되돌리기] — 0.8.0 의 획 되돌리기를 전체 이력 되돌리기로 일반화했다 */
  undoLastStroke() {
    return this.undoHistory();
  }

  /** 새 획에 실을 붓 설정 */
  _brushOverride(defaultWidth = null) {
    const override = { color: this.brush.color, style: this.brush.style || BRUSH_CONFIG.defaultStyle };
    const width = Number.isFinite(this.brush.widthMeters) && this.brush.widthMeters > 0
      ? this.brush.widthMeters
      : defaultWidth;
    if (Number.isFinite(width) && width > 0) override.width = width;
    // 0.25.0 — S펜(또는 펜 시뮬레이션)으로 그리는 획은 필압 프로필·기울기를 함께 저장한다
    const pointer = this._latestPointer;
    if (pointer && pointer.penLike) {
      override.pen = true;
      override.tiltX = Number.isFinite(Number(pointer.tiltX)) ? Number(pointer.tiltX) : 0;
      override.tiltY = Number.isFinite(Number(pointer.tiltY)) ? Number(pointer.tiltY) : 0;
    }
    return override;
  }

  /** 현재 포인터가 펜(또는 펜 시뮬레이션)인지 */
  _penActive(pointer = null) {
    const p = pointer || this._latestPointer;
    return Boolean(p && p.penLike);
  }

  /** 현재 펜 필압(0~1) — 펜이 아니면 null */
  _penStrength(pointer = null) {
    const p = pointer || this._latestPointer;
    if (!p || !p.penLike) return null;
    const value = typeof p.strength === "number" ? p.strength : typeof p.pressure === "number" ? p.pressure : 0.5;
    return Math.max(0, Math.min(1, value));
  }

  /** 획 시작 단일 진입점 — 펜 필압을 함께 넘긴다 */
  _beginStroke(point, defaultWidth = null) {
    return this.strokeManager.beginStroke(point, this._brushOverride(defaultWidth), this._penStrength());
  }

  /** 획 점 추가 단일 진입점 — 펜 필압을 함께 넘긴다 */
  _appendStroke(point) {
    return this.strokeManager.appendPoint(point, this._penStrength());
  }

  setBrushColor(hex) {
    const color = typeof hex === "string" && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : null;
    if (!color) return null;
    this.brush.color = color;
    this._emitState();
    this._status(`붓 색을 ${color} 로 바꿨습니다 — 새로 그리는 획부터 적용됩니다.`);
    return color;
  }

  setBrushWidth(meters) {
    const width = Number(meters);
    if (!Number.isFinite(width) || width <= 0 || width > 0.2) return null;
    this.brush.widthMeters = width;
    this._emitState();
    this._status(`붓 굵기를 ${(width * 100).toFixed(1)}cm 로 바꿨습니다 — 새 획부터 적용됩니다.`);
    return width;
  }

  /** 붓 스타일 — solid(일반) | neon(네온 발광). 새 획부터 적용된다 (0.20.0) */
  setBrushStyle(style) {
    if (!BRUSH_CONFIG.styles.some((s) => s.id === style)) return null;
    this.brush.style = style;
    this._emitState();
    const meta = BRUSH_CONFIG.styles.find((s) => s.id === style);
    this._status(
      style === "neon"
        ? "네온 붓 켜짐 — 새로 그리는 선부터 빛나는 발광 획으로 그려집니다."
        : "일반 붓 — 새로 그리는 선부터 기본 선으로 그려집니다."
    );
    return meta ? meta.id : style;
  }

  /** [지우개] — 켜져 있으면 탭한 자리의 획을 지운다(그리기는 멈춘다) */
  setEraser(on) {
    this.eraser = Boolean(on);
    this._emitState();
    this._status(
      this.eraser
        ? "지우개 — 지우려는 선을 탭하세요. 한 번에 한 획씩 지워집니다."
        : "지우개를 껐습니다 — 다시 그릴 수 있습니다."
    );
    return this.eraser;
  }

  toggleEraser() {
    return this.setEraser(!this.eraser);
  }

  /** 탭 지점에서 가장 가까운 획을 지운다 */
  eraseStrokeAt(ndc = this._pointerNdc) {
    const hit = this.sceneManager.pickStroke(ndc.ndcX, ndc.ndcY, this.sceneManager.camera, {
      thresholdMeters: ERASER_CONFIG.hitThresholdMeters,
      maxDistanceMeters: ERASER_CONFIG.maxHitDistanceMeters,
    });
    if (!hit) {
      this._status("그 자리에서 선을 찾지 못했습니다 — 선을 조금 더 정확히 탭해 보세요.");
      return false;
    }
    const removed = this.strokeManager.removeById(hit.id);
    if (!removed) return false;
    this._syncSlateMesh();
    this._recordHistory("획 지우기");
    this._touchScene();
    this._status(`선 하나를 지웠습니다 — 남은 선 ${this.strokeManager.getStrokeCount()}개 ([되돌리기] 가능)`);
    return true;
  }

  /** 카메라의 현재 위치·정면 — 판 배치·따라오기의 입력 */
  _cameraPose() {
    const camera = this.sceneManager.camera;
    if (!camera) return null;
    camera.updateMatrixWorld();
    const position = new THREE.Vector3();
    const forward = new THREE.Vector3();
    camera.getWorldPosition(position);
    camera.getWorldDirection(forward);
    if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1);
    return {
      position: [position.x, position.y, position.z],
      forward: [forward.x, forward.y, forward.z],
    };
  }

  /** 판이 없으면 지금 카메라 앞에 하나 세운다 */
  _ensureSlatePlaced() {
    if (this.slateManager.isPlaced) return false;
    const pose = this._cameraPose();
    if (!pose) return false;
    this.slateManager.place(pose);
    return true;
  }

  /** 저장된 판이 지금 시야에서 너무 멀거나 등지고 있으면 다시 세워야 한다(0.12.0) */
  _slateNeedsRecentering() {
    if (!this.slateManager.isPlaced) return true;
    const pose = this._cameraPose();
    if (!pose) return false;
    const p = this.slateManager.state.position;
    const dx = p[0] - pose.position[0];
    const dy = p[1] - pose.position[1];
    const dz = p[2] - pose.position[2];
    const distance = Math.hypot(dx, dy, dz);
    if (distance < 0.1 || distance > 4.5) return true;
    const forwardLength = Math.hypot(pose.forward[0], pose.forward[1], pose.forward[2]) || 1;
    const cos = (dx * pose.forward[0] + dy * pose.forward[1] + dz * pose.forward[2]) / (distance * forwardLength);
    return cos < 0.5; // 60도 이상 벗어나면 화면 밖일 가능성이 높다
  }

  /** [판 놓기] — 지금 보는 방향·자리로 판을 다시 놓는다 */
  placeSlate() {
    const pose = this._cameraPose();
    if (!pose) {
      this._status("세션이 시작된 뒤에 판을 놓을 수 있습니다.");
      return null;
    }
    const state = this.slateManager.place(pose, { keepLock: false });
    if (!state) {
      this._status("판을 놓지 못했습니다 — 잠시 뒤 다시 시도해 주세요.");
      return null;
    }
    this._syncSlateMesh();
    this._saveSlateHint();
    this._recordHistory("판 배치");
    this._emitState();
    this._status(
      `스케치판을 ${state.distance.toFixed(1)}m 앞에 놓았습니다 — 카메라를 따라오며, [고정]을 누르면 이 자리에 남습니다.`
    );
    return state;
  }

  /** [고정]/[따라오기] — 판을 공간에 붙일지 카메라 앞에 둘지 */
  toggleSlateLock() {
    if (!this.slateManager.isPlaced) {
      const placed = this.placeSlate();
      if (!placed) return null;
    }
    const locked = this.slateManager.toggleLocked();
    this._syncSlateMesh();
    this._saveSlateHint();
    this._recordHistory(locked ? "판 고정" : "판 따라오기");
    this._emitState();
    this._status(
      locked
        ? "판을 공간에 고정했습니다 — 폰을 움직여도 판과 그린 선이 제자리에 남습니다."
        : "판을 카메라 따라오기로 바꿨습니다 — 판이 항상 눈앞에 있습니다."
    );
    return locked;
  }

  /** [판 숨김] — 판 테두리·격자만 감추고 이미 그린 선은 그대로 둔다 */
  toggleSlateVisibility() {
    if (!this.slateManager.isPlaced) return false;
    const visible = this.slateManager.toggleVisible();
    this._syncSlateMesh();
    this._saveSlateHint();
    this._recordHistory(visible ? "판 보이기" : "판 숨김");
    this._emitState();
    this._status(visible ? "판을 다시 보입니다." : "판만 숨겼습니다 — 그린 선은 그대로 남아 있습니다.");
    return visible;
  }

  /** 판을 가까이(-1)/멀리(+1) */
  nudgeSlateDistance(direction) {
    if (!this.slateManager.isPlaced) {
      const placed = this.placeSlate();
      if (!placed) return null;
    }
    const sign = Number(direction) < 0 ? -1 : 1;
    const state = this.slateManager.moveDistance(sign * SLATE_CONFIG.distanceStepMeters);
    if (!state) return null;
    this._syncSlateMesh();
    this._saveSlateHint();
    this._emitState();
    this._status(`판 거리 ${state.distance.toFixed(1)}m`);
    return state;
  }

  /** [되돌리기] — 방금 그은 획 1개를 되돌린다 */
  undoLastStroke() {
    this._finishCurrentStrokeAndUnlock();
    const removed = this.strokeManager.removeLast();
    this._syncSlateMesh();
    this._emitState();
    if (!removed) {
      this._status(this.slateManager.isPlaced ? "되돌릴 획이 없습니다 — 판 배치는 [판 놓기]로 다시 맞추세요." : "되돌릴 획이 없습니다.");
      return false;
    }
    this._touchScene();
    this._status(`방금 그은 획을 되돌렸습니다 — 남은 선 ${this.strokeManager.getStrokeCount()}개`);
    return true;
  }

  /** 판 위 획 시작 — 그리는 동안에는 판이 따라오지 않게 얼린다 */
  _beginSlateStroke(pointArr) {
    if (!pointArr) return false;
    this.slateManager.freeze();
    this._waitingForSurfaceLock = false;
    this._isStrokeActive = true;
    this._slateMissed = false;
    this._lastSlatePoint = [...pointArr];
    this._beginStroke(new THREE.Vector3(pointArr[0], pointArr[1], pointArr[2]));
    return true;
  }

  /**
   * 판 위 점 추가.
   * 판 밖으로 나갔다 다시 들어올 때 벌어진 거리가 크면 획을 끊어 새 선분으로 잇는다(테두리를 따라 그어지는 직선 방지).
   */
  _appendSlateStrokePoint(pointArr) {
    if (!pointArr) return false;
    if (!this._isStrokeActive) return this._beginSlateStroke(pointArr);

    if (this._slateMissed && shouldSplitSlateStroke(this._lastSlatePoint, pointArr)) {
      this.strokeManager.endStroke();
      this._beginStroke(new THREE.Vector3(pointArr[0], pointArr[1], pointArr[2]));
      this._lastSlatePoint = [...pointArr];
      this._slateMissed = false;
      return true;
    }

    this._slateMissed = false;
    this._lastSlatePoint = [...pointArr];
    return this._appendStroke(new THREE.Vector3(pointArr[0], pointArr[1], pointArr[2]));
  }

  /** 포인터 화면 좌표 → 판 교점. 판이 없거나 경계를 벗어나면 inside:false */
  sampleSlate(pointer = null) {
    if (!this.slateManager.isPlaced) return null;
    const camera = this.sceneManager.camera;
    const ptr = pointer || this._latestPointer || { ndcX: 0, ndcY: 0 };
    const ray = this.hitTestManager.cameraRay(ptr.ndcX ?? 0, ptr.ndcY ?? 0, camera);
    if (!ray) return null;
    return this.slateManager.hit(ray.origin, ray.direction);
  }

  _syncSlateMesh() {
    const show =
      this.isRunning &&
      this.editMode === EDIT_MODES.PAINT &&
      this.drawMode === DRAW_MODES.SLATE &&
      this.slateManager.isPlaced &&
      this.slateManager.visible;
    if (!this.slateManager.isPlaced) {
      this.sceneManager.hideSlate();
      return;
    }
    const state = this.slateManager.state;
    this.sceneManager.setSlate({
      visible: show,
      state: { ...state, locked: this.slateManager.locked },
    });
  }

  /** 스케치판 배치를 로컬 좌표 힌트로 남긴다(장면 JSON과 별도 키) */
  _saveSlateHint() {
    if (!this.storage || !this.slateManager.isPlaced) return false;
    const hint = this.slateManager.toHint({
      toLocalPoint: (vec) => this.anchorManager.worldToLocal(new THREE.Vector3(vec[0], vec[1], vec[2])),
      toLocalDirection: (vec) => this.anchorManager.directionToLocal(vec),
    });
    if (!hint) return false;
    try {
      this.storage.setItem(SLATE_CONFIG.storageKey, JSON.stringify(hint));
      return true;
    } catch (_) {
      return false;
    }
  }

  /** 앱을 다시 열었을 때 참배치 복원 */
  _restoreSlateHint() {
    if (!this.storage || typeof this.storage.getItem !== "function") return false;
    let hint = null;
    try {
      const text = this.storage.getItem(SLATE_CONFIG.storageKey);
      if (!text) return false;
      hint = JSON.parse(text);
    } catch (_) {
      return false;
    }
    const restored = this.slateManager.restoreHint(hint, {
      toWorldPoint: (local) => {
        const v = this.anchorManager.localToWorld(local);
        return [v.x, v.y, v.z];
      },
      toWorldDirection: (local) => this.anchorManager.directionToWorld(local),
    });
    if (restored) {
      // 다시 열었을 때 판이 보이지 않으면 그릴 곳을 찾지 못한다 — 자세만 복원하고 보임은 켠다
      this.slateManager.setVisible(true);
      this._syncSlateMesh();
    }
    return restored;
  }

  /** AR·미리보기 프레임에서 판을 따라오게 하고, 그리는 중에는 판을 멈춘다 */
  _updateSlateFrame(dt) {
    if (!this.slateManager.isPlaced) {
      this._ensureSlatePlaced();
      this._syncSlateMesh();
      return;
    }
    const pose = this._cameraPose();
    if (pose) {
      const moving = this.slateManager.follow(pose, dt);
      if (moving && !this._isStrokeActive) this._syncSlateMesh();
    }
    if (this._isStrokeActive && this._latestPointer) {
      const hit = this.sampleSlate(this._latestPointer);
      if (hit && hit.inside) {
        this._appendSlateStrokePoint(hit.point);
      } else {
        this._slateMissed = true;
      }
    }
    this.onStatusChange({
      message: this._isStrokeActive
        ? "스케치판 위에 그리는 중입니다 — 판 안에서만 선이 그려집니다."
        : this.slateManager.locked
          ? `스케치판 고정됨 · ${this.slateManager.state.distance.toFixed(1)}m — 판 안쪽을 드래그해 그리세요.`
          : `스케치판 · ${this.slateManager.state.distance.toFixed(1)}m — 카메라를 따라옵니다. 판 안쪽을 드래그하세요.`,
      mode: `${this._getModePrefix()} · ${this._isStrokeActive ? "판 그리기" : this.slateManager.locked ? "판 고정" : "판 따라오기"}`,
    });
  }

  setAirDistance(meters) {
    const numeric = Number(meters);
    if (!Number.isFinite(numeric) || numeric <= 0) return;
    if (this.airDistanceMeters === numeric) return;

    if (this.drawMode === DRAW_MODES.AIR) {
      this._finishCurrentStrokeAndUnlock();
      this.strokeManager.resetSmoothingState();
    }

    this.airDistanceMeters = numeric;
    this._emitState();
    this.onStatusChange({
      message: `공중 거리를 ${this.airDistanceMeters.toFixed(1)}m로 설정했습니다.`,
      mode: `${this._getModePrefix()} · ${this._getSessionModeLabel()}`,
    });
  }

  _finishCurrentStrokeAndUnlock() {
    this._waitingForSurfaceLock = false;
    this._isStrokeActive = false;
    this._latestPointer = null;
    this._snapStroke = null;
    this.hitTestManager.unlockSurfacePlane();
    const finished = this.strokeManager.endStroke();
    this.slateManager.unfreeze();
    this._slateMissed = false;
    this._lastSlatePoint = null;
    return finished;
  }

  _handleResize() {
    this.sceneManager.resize(this.mode === "ar");
  }

  async checkSupport() {
    if (!("xr" in navigator) || typeof navigator.xr.isSessionSupported !== "function") {
      this._xrSupported = false;
      return { arSupported: false, reason: "NO_NAVIGATOR_XR" };
    }
    try {
      const supported = await navigator.xr.isSessionSupported(XR_CONFIG.sessionMode);
      this._xrSupported = Boolean(supported);
      return { arSupported: Boolean(supported), reason: supported ? "OK" : "NOT_SUPPORTED" };
    } catch (err) {
      this._xrSupported = false;
      return { arSupported: false, reason: err?.message || "CHECK_ERROR" };
    }
  }

  async startAR() {
    if (this.isRunning) return;

    const { arSupported } = await this.checkSupport();
    if (!arSupported) {
      this.onStatusChange({
        message:
          "이 기기/브라우저에서는 WebXR AR 세션을 열 수 없습니다. [미리보기]를 눌러 테스트해 주세요.",
        mode: `${this._getModePrefix()} · AR 미지원`,
      });
      return;
    }

    const sessionInit = {
      requiredFeatures: [...XR_CONFIG.requiredFeatures],
      optionalFeatures: [...XR_CONFIG.optionalFeatures],
    };
    if (this.overlayRoot) {
      sessionInit.domOverlay = { root: this.overlayRoot };
    }

    try {
      const session = await navigator.xr.requestSession(XR_CONFIG.sessionMode, sessionInit);
      this.xrSession = session;
      this.mode = "ar";
      this.isRunning = true;
      this._lastFrameMs = 0;
      this._finishCurrentStrokeAndUnlock();
      this._syncBrushTipIndicatorVisibility();

      this.sceneManager.showCanvas(true);
      this._applyStageTheme();

      session.addEventListener("end", () => {
        this._cleanupAfterEnd("AR 세션이 종료되었습니다.", "대기 중");
      });

      this.refSpace = await session.requestReferenceSpace(XR_CONFIG.referenceSpaceType);
      await this.hitTestManager.initForSession(session);
      await this.sceneManager.renderer.xr.setSession(session);

      // 체험 리포트 — AR 세션 시작(AR 지원 true)을 익명으로 남긴다
      this._startTelemetrySession("ar");
      this._syncObjects();
      this._emitState();
      const restoredHint = this._restoredScene && this._hasSceneContent();
      this.onStatusChange({
        message:
          this.platformMode === PLATFORM_MODES.VIEWER
            ? "AR 시작됨 — 공간에 배치된 광고·안내·위젯·아트를 보고, 탭·시선·근접 반응을 느껴 보세요."
            : restoredHint
          ? "AR 시작됨 — 저장해 둔 장면이 있습니다. [장면] 탭 → [기준점 놓기]를 누르고 바닥을 탭하면 그 자리에 장면이 놓입니다."
          : this.editMode === EDIT_MODES.ZONE
            ? "AR 시작됨 — 바닥을 비춘 뒤 [구역 추가]를 누르면 눈앞에 구역이 생깁니다."
            : this.editMode === EDIT_MODES.ENTITY
              ? "AR 시작됨 — [큐브]/[구체]/[기둥]/[패널]로 개체를 놓고 탭해서 선택하세요."
              : this.drawMode === DRAW_MODES.PHONE_BRUSH
                ? "AR 시작됨 — 화면 아무 곳이나 누른 채 폰을 붓처럼 휘둘러 그려 보세요."
                : this.drawMode === DRAW_MODES.AIR
                  ? `AR 시작됨 — 공중(${this.airDistanceMeters.toFixed(1)}m)에서 화면을 드래그해 그려 보세요.`
                  : "AR 시작됨 — 바닥/벽 평면을 비춘 뒤 터치·드래그로 평면을 잠그고 그려 보세요.",
        mode: this._getHudModeLabel(),
      });

      this.sceneManager.renderer.setAnimationLoop(this._onXRFrame);
    } catch (err) {
      this._cleanupAfterEnd(
        `AR 시작 실패: ${err?.message || "권한 또는 센서 상태를 확인해 주세요."}`,
        "오류"
      );
    }
  }

  _applyPreviewCameraOrbit() {
    const cam = this.sceneManager.camera;
    // 세로 화면(390×844)은 가로 화각이 좁아 기본 거리(3.1m)에서 장면이 잘린다 — 비율에 맞춰 조금 물러난다 (0.22.0)
    const aspect = Number(cam.aspect) || 1.6;
    const portraitScale = aspect < 0.8 ? Math.min(2.0, 0.8 / Math.max(aspect, 0.35)) : 1;
    const radius = this._previewRadius * portraitScale;
    const cosPitch = Math.cos(this._previewPitch);
    const x = this._previewTarget.x + radius * cosPitch * Math.sin(this._previewYaw);
    const y = this._previewTarget.y + radius * Math.sin(this._previewPitch);
    const z = this._previewTarget.z + radius * cosPitch * Math.cos(this._previewYaw);
    cam.position.set(x, y, z);
    cam.lookAt(this._previewTarget);
    cam.updateMatrixWorld();
  }

  startPreview() {
    if (this.isRunning) return;

    this.mode = "preview";
    this.isRunning = true;
    this._lastFrameMs = 0;
    this._finishCurrentStrokeAndUnlock();

    this._previewYaw = 0;
    this._previewPitch = 0.6;

    this.sceneManager.showCanvas(false);
    this.sceneManager.setupPreviewEnvironment();
    this._applyStageTheme();
    this._applyPreviewCameraOrbit();
    this._syncBrushTipIndicatorVisibility();
    this._syncObjects();
    // 체험 리포트 — 미리보기 세션 시작을 익명으로 남긴다(AR 지원 여부·굵은 기기 유형 포함)
    this._startTelemetrySession("preview");

    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      // 뷰어는 붓끝·레티클 없이 장면만 보여 준다
      this.sceneManager.setBrushTipVisible(false);
      this.sceneManager.hideReticle();
    } else if (this.editMode === EDIT_MODES.PAINT && this.drawMode === DRAW_MODES.PHONE_BRUSH) {
      const tip = this.getBrushTipWorldPoint();
      if (tip) {
        this.sceneManager.setBrushTipPosition(tip);
      }
      this.sceneManager.hideReticle();
    } else if (this.editMode === EDIT_MODES.PAINT) {
      const previewHit = this.hitTestManager.hitTestPreviewSurface(
        0,
        0,
        this.sceneManager.camera,
        false
      );
      if (previewHit) {
        this.sceneManager.setReticleFromPosition(
          previewHit.position,
          this.drawMode === DRAW_MODES.AIR
        );
      }
    }

    this._emitState();
    this.onStatusChange({
      message:
        this.platformMode === PLATFORM_MODES.VIEWER
          ? "일반 사용자 뷰 미리보기 — 광고·안내·위젯·아트가 공간에 떠 있습니다. 아래 [카테고리]·[레이어]로 켜고 끄고, 개체를 탭해 반응을 느껴 보세요."
          : this.editMode === EDIT_MODES.ZONE
            ? "미리보기 구역 탭 — [구역 추가]로 구역을 만들고, 탭해서 선택한 뒤 [넓게]/[높게]로 크기를 조절하세요."
            : this.editMode === EDIT_MODES.ENTITY
              ? "미리보기 개체 탭 — 개체를 놓고 탭해서 선택하면 [왕복]/[벽면]/[기둥] 이동을 지정할 수 있습니다."
              : this.drawMode === DRAW_MODES.PHONE_BRUSH
                ? "미리보기 폰 붓(0.45m) — 누른 채 드래그하면 시점이 회전하며 붓끝 궤적이 그려집니다."
                : this.drawMode === DRAW_MODES.AIR
                  ? `미리보기 공중 모드(${this.airDistanceMeters.toFixed(1)}m) — 드래그해 그려 보세요.`
                  : "미리보기 표면 모드 — 드래그하면 가상 바닥 평면에 잠긴 채 그려집니다.",
      mode: this._getHudModeLabel(),
    });

    this.previewRafId = requestAnimationFrame(this._onPreviewFrame);
  }

  clearStrokes() {
    this._finishCurrentStrokeAndUnlock();
    this.strokeManager.clearAll();
    this._recordHistory("전체 지우기");
    this._touchScene();
    this._emitState();
    this.onStatusChange({
      message: "그린 선을 모두 지웠습니다.",
      mode: this._getHudModeLabel(),
    });
  }

  // ===================== 이동 경로 고스트 (0.15.0) =====================

  /** 선택한 개체의 이동 경로와 경유지 후보를 점선으로 보여 준다 */
  _syncGhosts() {
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      this.sceneManager.syncPathGhosts([]);
      return;
    }
    const ghosts = [];
    const selected = this.entityManager.get(this.entityManager.selectedId);
    if (selected && selected.motion && selected.motion.path) {
      ghosts.push({ id: selected.id, points: samplePathPoints(selected.motion.path, 64) });
    }
    if (this._pendingPick === "route" && this._routePoints.length > 0) {
      ghosts.push({ id: "route-draft", points: this._routePoints.map((p) => [...p]), draft: true });
    }
    this.sceneManager.syncPathGhosts(ghosts);
  }

  // ===================== 개체 반응 · 근접/탭 트리거 (0.10.0) =====================

  /** HUD 한 줄 — 반응 요약 + 선택 개체까지의 수평 거리 + 획 성능 안내 */
  _triggerSummaryText(selectedEntity) {
    const base = describeTriggers(this.entityManager.list(), this.interactionManager.activeIds);
    const parts = [base];
    if (selectedEntity && this.sceneManager.camera) {
      const camera = this.sceneManager.camera;
      const dx = selectedEntity.center[0] - camera.position.x;
      const dz = selectedEntity.center[2] - camera.position.z;
      parts.push(`선택까지 ${Math.hypot(dx, dz).toFixed(1)}m`);
    }
    if (this.strokeManager.getStrokeCount() >= UX_CONFIG.strokeWarnThreshold) {
      parts.push(`선 ${this.strokeManager.getStrokeCount()}개 — 많아지면 느려질 수 있습니다`);
    }
    return parts.join(" · ");
  }

  /** 지금 강조할 개체 — 근접 반응 중이거나 강조 시간이 남은 개체 */
  _collectActiveIds() {
    const now = Date.now();
    const ids = new Set(this.interactionManager.activeIds);
    for (const [id, until] of this._highlightUntil) {
      if (until > now) ids.add(id);
      else this._highlightUntil.delete(id);
    }
    return ids;
  }

  /** 선택한 개체에 반응을 붙인다 — kind: proximity|tap */
  setSelectedEntityTrigger(kind, action = TRIGGER_CONFIG.ACTIONS.PLAY) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("먼저 반응을 붙일 개체를 탭해서 선택해 주세요.");
      return null;
    }
    if (!this._ensureEntityEditable(entity)) return null;
    const triggerInput = {
      kind,
      action,
      radiusMeters: TRIGGER_CONFIG.defaultRadiusMeters,
      cooldownMs: TRIGGER_CONFIG.cooldownMs,
    };
    if (kind === TRIGGER_CONFIG.KINDS.GAZE) {
      triggerInput.dwellMs = GAZE_CONFIG.dwellMs;
      triggerInput.cooldownMs = GAZE_CONFIG.cooldownMs;
    }
    const result = this.entityManager.setTrigger(entity.id, triggerInput);
    if (!result.ok) {
      this._status("반응 설정을 만들지 못했습니다 — 잠시 뒤 다시 시도해 주세요.");
      return null;
    }
    this.interactionManager.reset(entity.id);
    this.gazeTracker.reset(entity.id);
    this._recordHistory("반응 설정");
    this._syncObjects();
    this._touchScene();
    this._emitState();
    const kindLabel = TRIGGER_CONFIG.kindLabels[kind] || kind;
    const actionLabel = TRIGGER_CONFIG.actionLabels[action] || action;
    this._status(
      `${kindLabel} 설정 — ${actionLabel}. ${
        kind === TRIGGER_CONFIG.KINDS.PROXIMITY
          ? `기기가 ${TRIGGER_CONFIG.defaultRadiusMeters.toFixed(1)}m 안에 들어오면 반응합니다.`
          : kind === TRIGGER_CONFIG.KINDS.GAZE
            ? `화면 가운데로 ${(GAZE_CONFIG.dwellMs / 1000).toFixed(1)}초 바라보면 반응합니다 — 워크스루에서 걸으며 시험해 보세요.`
            : "개체를 탭하면 반응합니다."
      }`
    );
    return result.trigger;
  }

  clearSelectedEntityTrigger() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) return false;
    if (!entity.trigger) {
      this._status("선택한 개체에는 반응이 없습니다.");
      return false;
    }
    this.entityManager.setTrigger(entity.id, null);
    this.interactionManager.reset(entity.id);
    this.gazeTracker.reset(entity.id);
    this._recordHistory("반응 해제");
    this._syncObjects();
    this._touchScene();
    this._emitState();
    this._status("개체의 반응을 뺐습니다.");
    return true;
  }

  /** 트리거 이벤트를 실제 상태로 반영한다 */
  _applyTriggerEvent(event) {
    if (!event) return false;
    const entity = this.entityManager.get(event.entityId);
    if (!entity) return false;

    // 자동 반응이 사용자의 수동 재생/정지와 싸우지 않게 한다
    const overrideUntil = this._manualOverrideUntil.get(event.entityId) || 0;
    const isPlaybackAction =
      event.action === TRIGGER_CONFIG.ACTIONS.PLAY || event.action === TRIGGER_CONFIG.ACTIONS.PAUSE;
    if (isPlaybackAction && Date.now() < overrideUntil) {
      return false;
    }

    if (event.action === TRIGGER_CONFIG.ACTIONS.PLAY) {
      this.entityManager.setMotionPlaying(entity.id, true);
      this._highlightUntil.set(entity.id, Date.now() + TRIGGER_CONFIG.highlightMs);
    } else if (event.action === TRIGGER_CONFIG.ACTIONS.PAUSE) {
      this.entityManager.setMotionPlaying(entity.id, false);
    } else if (event.action === TRIGGER_CONFIG.ACTIONS.TOGGLE) {
      this.entityManager.toggleMotion(entity.id);
      this._highlightUntil.set(entity.id, Date.now() + TRIGGER_CONFIG.highlightMs);
    } else if (event.action === TRIGGER_CONFIG.ACTIONS.HIGHLIGHT) {
      this._highlightUntil.set(entity.id, Date.now() + TRIGGER_CONFIG.highlightMs);
    }
    this._syncHistoryBaselineEntity(entity.id);
    this._syncObjects();
    if (event.phase === "enter" || event.phase === "gaze") {
      // 체험 리포트 — 근접·시선 반응도 개체 상호작용으로 센다(탭은 _handleViewerTap 에서 기록)
      this._recordTelemetry(TELEMETRY_CONFIG.types.OBJECT_INTERACT, { zoneId: entity.zoneId || null, code: event.phase });
    }
    if (event.phase === "enter" || event.phase === "tap" || event.phase === "gaze") {
      const label = entity.kind && ENTITY_CONFIG.labels[entity.kind] ? ENTITY_CONFIG.labels[entity.kind] : "개체";
      const phaseLabel = event.phase === "tap" ? "탭" : event.phase === "gaze" ? "시선" : "근접";
      this._status(
        `${label}가 반응했습니다 — ${TRIGGER_CONFIG.actionLabels[event.action] || event.action} (${phaseLabel})`
      );
    }
    return true;
  }

  /** 프레임에서 10Hz 로만 근접 반응을 검사한다 */
  _updateInteractionFrame(dt) {
    const interval = TRIGGER_CONFIG.evaluateIntervalSeconds;
    this._interactionAccumulator += Number.isFinite(dt) ? dt : 0;
    if (this._interactionAccumulator < interval) return false;
    this._interactionAccumulator = 0;

    const camera = this.sceneManager.camera;
    if (!camera) return false;
    camera.updateMatrixWorld();
    const position = [camera.position.x, camera.position.y, camera.position.z];
    const nowMs = Date.now();
    // 0.29.0 — 뷰어에서는 지금 보이는 개체(숨김·필터 통과)에만 반응한다
    const entities = this.platformMode === PLATFORM_MODES.VIEWER
      ? this.entityManager.list().filter((entity) => this._isEntityVisibleInViewer(entity))
      : this.entityManager.list();
    const events = this.interactionManager.evaluateProximity({
      entities,
      position,
      nowMs,
    });
    for (const event of events) this._applyTriggerEvent(event);

    // 연쇄 규칙(0.15.0) — 구역 입장/퇴장, 개체 근접을 이벤트로 바꿔 규칙을 판정한다
    const chainEvents = [
      ...this.chainEngine.evaluateZonePresence(this.zoneManager.list(), position, nowMs),
      ...this.chainEngine.evaluateEntityPresence(entities, position, nowMs),
    ];

    // 시선 트리거(0.19.0) — 카메라가 향하는 곳(화면 중심)을 일정 시간 바라보면 반응한다
    const gazeEvents = this._evaluateGaze(entities, camera, interval, nowMs);
    let gazeChanged = false;
    for (const event of gazeEvents) {
      this._applyTriggerEvent(event);
      this._fireChainEvent({
        type: CHAIN_CONFIG.EVENTS.GAZE,
        entityId: event.entityId,
        phase: "gaze",
        nowMs,
      });
      gazeChanged = true;
    }
    for (const event of chainEvents) {
      this._fireChainEvent(event);
      // 체험 리포트 — 구역 진입은 zone_enter 로 남긴다(구역 ID만)
      if (event.type === CHAIN_CONFIG.EVENTS.ZONE_ENTER) {
        this._recordTelemetry(TELEMETRY_CONFIG.types.ZONE_ENTER, { zoneId: event.zoneId, code: "walk" });
      }
    }

    const hadEvents = events.length + chainEvents.length + gazeEvents.length > 0;
    if (!hadEvents && !gazeChanged && !this._gazeDirty) return false;
    this._gazeDirty = false;
    this._emitState();
    return true;
  }

  /** 시선 판정 — 카메라 정면(월드 방향)과 개체 방향을 비교하고 응시 링을 갱신한다 */
  _evaluateGaze(entities, camera, intervalSeconds, nowMs) {
    camera.updateMatrixWorld();
    const origin = [camera.position.x, camera.position.y, camera.position.z];
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    const dtMs = Math.max(1, Number(intervalSeconds) || GAZE_CONFIG.evaluateIntervalSeconds) * 1000;
    const gazeEntities = entities.filter((e) => e.trigger && e.trigger.kind === TRIGGER_CONFIG.KINDS.GAZE);
    const events = this.gazeTracker.update({
      entities: gazeEntities,
      origin,
      forward: [forward.x, forward.y, forward.z],
      dtMs,
      nowMs,
    });
    const top = this.gazeTracker.activeTarget();
    const previous = this._gazeProgress;
    this._gazeProgress = top ? { ...top } : null;
    const changed =
      Boolean(previous) !== Boolean(this._gazeProgress) ||
      (previous && this._gazeProgress && (previous.entityId !== this._gazeProgress.entityId || Math.abs(previous.progress - this._gazeProgress.progress) > 0.04));
    if (changed) this._gazeDirty = true;
    this._syncGazeRing();
    return events;
  }

  /** 응시 중인 개체 위에 진행률 링을 띄운다 — "지금 바라보고 있으니 조금 더" 를 눈으로 보여 준다 */
  _syncGazeRing() {
    if (!this.sceneManager || typeof this.sceneManager.setGazeRing !== "function") return;
    const top = this._gazeProgress;
    if (!top || top.progress <= 0.02) {
      this.sceneManager.setGazeRing(null);
      return;
    }
    const entity = this.entityManager.get(top.entityId);
    if (!entity || entity.hidden) {
      this.sceneManager.setGazeRing(null);
      return;
    }
    this.sceneManager.setGazeRing({
      entityId: entity.id,
      center: [entity.center[0], entity.center[1], entity.center[2]],
      radius: Math.max(entity.size[0], entity.size[1]) * GAZE_CONFIG.ringRadiusFactor + 0.06,
      thickness: GAZE_CONFIG.ringThickness,
      progress: top.progress,
      complete: top.progress >= 1,
    });
  }

  _gazeLabel(entityId) {
    const entity = this.entityManager.get(entityId);
    if (!entity) return "";
    return entity.text && entity.text.content ? entity.text.content : ENTITY_CONFIG.labels[entity.kind] || "개체";
  }

  // ===================== 연쇄 트리거 (0.15.0) =====================

  /** 이벤트 → 규칙 → 행동. EMIT 행동은 깊이 제한 안에서 다음 이벤트를 만든다 */
  _fireChainEvent(event, depth = 0) {
    if (!event || depth > CHAIN_CONFIG.maxDepth) return 0;
    const actions = this.chainEngine.evaluate(event, this.chains, event.nowMs || Date.now());
    if (actions.length === 0) return 0;
    return this._applyChainActions(actions, depth);
  }

  /** 규칙 행동을 실제 상태로 반영한다 */
  _applyChainActions(actions, depth = 0) {
    const applied = [];
    const A = CHAIN_CONFIG.ACTIONS;
    for (const action of actions) {
      const entity = this.entityManager.get(action.targetId);
      if (!entity) continue;
      if (action.kind === A.PLAY) {
        this.entityManager.setMotionPlaying(entity.id, true);
        this._highlightUntil.set(entity.id, Date.now() + TRIGGER_CONFIG.highlightMs);
      } else if (action.kind === A.PAUSE) {
        this.entityManager.setMotionPlaying(entity.id, false);
      } else if (action.kind === A.TOGGLE) {
        if (entity.motion) this.entityManager.toggleMotion(entity.id);
        this._highlightUntil.set(entity.id, Date.now() + TRIGGER_CONFIG.highlightMs);
      } else if (action.kind === A.SHOW) {
        this.entityManager.setHidden(entity.id, false);
        this._highlightUntil.set(entity.id, Date.now() + TRIGGER_CONFIG.highlightMs);
      } else if (action.kind === A.HIDE) {
        this.entityManager.setHidden(entity.id, true);
      } else if (action.kind === A.HIGHLIGHT) {
        this._highlightUntil.set(entity.id, Date.now() + TRIGGER_CONFIG.highlightMs);
      } else if (action.kind === A.SPEED) {
        this.entityManager.setMotionSpeedScale(entity.id, action.value);
      } else if (action.kind === A.EMIT && depth < CHAIN_CONFIG.maxDepth) {
        this._fireChainEvent(
          { type: CHAIN_CONFIG.EVENTS.TAP, entityId: entity.id, phase: "chain", nowMs: Date.now() },
          depth + 1
        );
      }
      applied.push({ entity, action });
      this._syncHistoryBaselineEntity(entity.id);
    }

    if (applied.length === 0) return 0;
    this._syncObjects();
    this._touchScene();
    const labels = applied.map(({ entity, action }) => {
      const name = entity.text && entity.text.content ? entity.text.content : ENTITY_CONFIG.labels[entity.kind] || "개체";
      return `${name} ${CHAIN_CONFIG.actionLabels[action.kind] || action.kind}`;
    });
    this._status(`연쇄 반응 — ${labels.join(" · ")}`);
    this._emitState();
    return applied.length;
  }

  /**
   * 지금 고른 구역/개체로 연쇄 규칙을 만든다.
   * 구역: 들어가면 → 구역 밖 배너 보이기 + 구역 안 개체 재생
   * 개체: 탭하면 → 그 개체 재생/정지 + 같은 구역 다른 개체 이어 재생
   */
  addChainFromSelection() {
    if (!this.isRunning) {
      this._status("미리보기나 AR을 시작한 뒤 연쇄를 만들 수 있습니다.");
      return null;
    }
    const zone = this.zoneManager.get(this.zoneManager.selectedId);
    const selectedEntity = this.entityManager.get(this.entityManager.selectedId);
    const A = CHAIN_CONFIG.ACTIONS;
    const entities = this.entityManager.list();
    let rule = null;

    if (zone) {
      const actions = [];
      const outsideBanner = entities.find(
        (e) => (e.kind === ENTITY_CONFIG.KINDS.BANNER || e.kind === ENTITY_CONFIG.KINDS.STICKER) && e.zoneId !== zone.id && e.hidden
      );
      if (outsideBanner) actions.push({ kind: A.SHOW, targetId: outsideBanner.id });
      const inside = entities.filter((e) => e.zoneId === zone.id && e.id !== (outsideBanner && outsideBanner.id));
      for (const e of inside) {
        if (actions.length >= CHAIN_CONFIG.maxActionsPerRule) break;
        actions.push({ kind: e.motion ? A.PLAY : A.HIGHLIGHT, targetId: e.id });
      }
      if (actions.length === 0) {
        this._status("이 구역에는 반응할 개체가 없습니다 — 개체를 구역 안에 놓거나 이동을 붙인 뒤 다시 시도하세요.");
        return null;
      }
      rule = {
        id: `c_${this.chains.length + 1}_${Date.now().toString(36)}`,
        enabled: true,
        when: { type: CHAIN_CONFIG.EVENTS.ZONE_ENTER, zoneId: zone.id, entityId: null },
        actions,
        cooldownMs: CHAIN_CONFIG.defaultCooldownMs,
        once: false,
      };
    } else if (selectedEntity) {
      const actions = [];
      if (selectedEntity.motion) actions.push({ kind: A.TOGGLE, targetId: selectedEntity.id });
      else actions.push({ kind: A.HIGHLIGHT, targetId: selectedEntity.id });
      const sameZone = entities.filter(
        (e) => e.id !== selectedEntity.id && e.zoneId && e.zoneId === selectedEntity.zoneId && e.motion
      );
      for (const e of sameZone) {
        if (actions.length >= CHAIN_CONFIG.maxActionsPerRule) break;
        actions.push({ kind: A.EMIT, targetId: e.id });
      }
      const usesGaze = Boolean(selectedEntity.trigger && selectedEntity.trigger.kind === TRIGGER_CONFIG.KINDS.GAZE);
      rule = {
        id: `c_${this.chains.length + 1}_${Date.now().toString(36)}`,
        enabled: true,
        when: { type: usesGaze ? CHAIN_CONFIG.EVENTS.GAZE : CHAIN_CONFIG.EVENTS.TAP, zoneId: null, entityId: selectedEntity.id },
        actions,
        cooldownMs: CHAIN_CONFIG.defaultCooldownMs,
        once: false,
      };
    } else {
      this._status("먼저 반응을 시작할 구역이나 개체를 탭해서 골라 주세요.");
      return null;
    }

    if (this.chains.length >= CHAIN_CONFIG.maxRules) {
      this._status(`연쇄 규칙은 ${CHAIN_CONFIG.maxRules}개까지입니다 — [연쇄 지움]으로 정리한 뒤 다시 만들어 주세요.`);
      return null;
    }
    function whenLabelOf(r) {
      return CHAIN_CONFIG.eventLabels[r.when.type] || r.when.type;
    }
    this.chains.push(rule);
    this.chainEngine.reset();
    this._recordHistory("연쇄 규칙", { action: "chain.change", target: rule.id, before: `규칙 ${this.chains.length - 1}개`, after: `규칙 ${this.chains.length}개 · ${whenLabelOf(rule)} → ${rule.actions.map((a) => CHAIN_CONFIG.actionLabels[a.kind] || a.kind).join("/")}` });
    this._syncObjects();
    this._touchScene();
    const whenLabel = CHAIN_CONFIG.eventLabels[rule.when.type] || rule.when.type;
    this._status(
      `연쇄 규칙을 만들었습니다 — ${whenLabel}${zone ? `(${zone.label})` : ""} → ${rule.actions
        .map((a) => CHAIN_CONFIG.actionLabels[a.kind] || a.kind)
        .join(" · ")}`
    );
    this._emitState();
    return rule;
  }

  /**
   * 0.39.0 — 연쇄 규칙을 직접 만든다(AI 도구·향후 관리 UI 공용). 규칙은 normalizeChainRule 로 검증한다.
   * raw: { trigger, zoneId?, entityId?, actions:[{kind, targetId?, value?}], cooldownMs?, once?, enabled? }
   */
  addChainRule(raw = {}, { record = true } = {}) {
    if (!this._guard("edit", "chain.change", { target: "new" })) return { ok: false, code: "forbidden" };
    if (this.chains.length >= CHAIN_CONFIG.maxRules) {
      return { ok: false, code: "limit", message: `연쇄 규칙은 ${CHAIN_CONFIG.maxRules}개까지입니다.` };
    }
    const zoneIds = new Set(this.zoneManager.list().map((z) => z.id));
    const entityIds = new Set(this.entityManager.list().map((e) => e.id));
    const ruleInput = {
      id: `c_${this.chains.length + 1}_${Date.now().toString(36)}`,
      enabled: raw.enabled === undefined ? true : Boolean(raw.enabled),
      when: { type: raw.trigger || raw.when?.type, zoneId: raw.zoneId ?? null, entityId: raw.entityId ?? null },
      actions: raw.actions || [],
      cooldownMs: raw.cooldownMs === undefined ? CHAIN_CONFIG.defaultCooldownMs : raw.cooldownMs,
      once: Boolean(raw.once),
    };
    const rule = normalizeChainRule(ruleInput, { zoneIds, entityIds });
    if (!rule) {
      return { ok: false, code: "invalid_rule", message: "연쇄 규칙을 해석하지 못했습니다 — 트리거(구역/개체)와 동작 대상을 확인해 주세요." };
    }
    this.chains.push(rule);
    this.chainEngine.reset();
    this.chainEngine.pruneTo(this.chains);
    const auditInfo = {
      action: "chain.change",
      target: rule.id,
      before: `규칙 ${this.chains.length - 1}개`,
      after: `규칙 ${this.chains.length}개 · ${CHAIN_CONFIG.eventLabels[rule.when.type] || rule.when.type} → ${rule.actions.map((a) => CHAIN_CONFIG.actionLabels[a.kind] || a.kind).join("/")}`,
    };
    if (record) this._recordHistory("연쇄 규칙", auditInfo);
    else {
      this._audit(auditInfo.action, auditInfo);
      this._emitState();
    }
    this._syncObjects();
    this._touchScene();
    return { ok: true, rule };
  }

  setChainEnabled(id, enabled, { record = true } = {}) {
    if (!this._guard("edit", "chain.change", { target: String(id) })) return { ok: false, code: "forbidden" };
    const rule = this.chains.find((item) => item.id === id);
    if (!rule) return { ok: false, code: "not_found", message: `연쇄 규칙 “${id}”을(를) 찾지 못했습니다.` };
    const next = enabled === undefined ? rule.enabled === false : Boolean(enabled);
    rule.enabled = next;
    this.chainEngine.reset();
    this.chainEngine.pruneTo(this.chains);
    const auditInfo = { action: "chain.change", target: rule.id, before: next ? "꺼짐" : "켜짐", after: next ? "켜짐" : "꺼짐" };
    if (record) this._recordHistory(next ? "연쇄 규칙 켬" : "연쇄 규칙 끔", auditInfo);
    else {
      this._audit(auditInfo.action, auditInfo);
      this._emitState();
    }
    this._syncObjects();
    this._touchScene();
    return { ok: true, rule: { ...rule, when: { ...rule.when }, actions: rule.actions.map((a) => ({ ...a })) } };
  }

  removeChainRule(id, { record = true } = {}) {
    if (!this._guard("edit", "chain.change", { target: String(id) })) return { ok: false, code: "forbidden" };
    const rule = this.chains.find((item) => item.id === id);
    if (!rule) return { ok: false, code: "not_found", message: `연쇄 규칙 “${id}”을(를) 찾지 못했습니다.` };
    this.chains = this.chains.filter((item) => item.id !== id);
    this.chainEngine.reset();
    this.chainEngine.pruneTo(this.chains);
    const auditInfo = { action: "chain.change", target: id, before: CHAIN_CONFIG.eventLabels[rule.when.type] || rule.when.type, after: "삭제" };
    if (record) this._recordHistory("연쇄 규칙 삭제", auditInfo);
    else {
      this._audit(auditInfo.action, auditInfo);
      this._emitState();
    }
    this._syncObjects();
    this._touchScene();
    return { ok: true, rule };
  }

  /** 0.39.0 — 회전(OBB) 충돌 검사: 이 개체를 회전·이동·크기 변경하면 부딪히는 이웃 개체·구역 */
  checkEntityRotationFit(entityOrId, opts = {}) {
    const entity = typeof entityOrId === "string" ? this.entityManager.get(entityOrId) : entityOrId;
    if (!entity) return [];
    return checkEntityRotationFitRule(this, entity, opts);
  }

  clearChains() {
    if (this.chains.length === 0) {
      this._status("지울 연쇄 규칙이 없습니다.");
      return false;
    }
    const count = this.chains.length;
    this.chains = [];
    this.chainEngine.reset();
    this._recordHistory("연쇄 지움", { action: "chain.change", target: "all", before: `규칙 ${count}개`, after: "규칙 0개" });
    this._touchScene();
    this._status(`연쇄 규칙 ${count}개를 지웠습니다.`);
    this._emitState();
    return true;
  }

  // ===================== 무대 테마 (0.22.0) =====================

  _applyStageTheme() {
    if (!this.sceneManager || typeof this.sceneManager.setStageTheme !== "function") return;
    this.sceneManager.setStageTheme(this.stageTheme, { isAR: this.mode === "ar" });
  }

  setStageTheme(themeId) {
    const theme = STAGE_CONFIG.themes.find((t) => t.id === themeId);
    if (!theme) return null;
    this.stageTheme = theme.id;
    this._applyStageTheme();
    this._touchScene();
    this._status(`무대 테마 “${theme.label}” — 조명·안개·바닥·글로우가 바뀌었습니다(장면에 저장됩니다).`);
    this._emitState();
    return theme.id;
  }

  cycleStageTheme() {
    const index = STAGE_CONFIG.themes.findIndex((t) => t.id === this.stageTheme);
    const next = STAGE_CONFIG.themes[(index + 1) % STAGE_CONFIG.themes.length];
    return this.setStageTheme(next.id);
  }

  // ===================== 다중 제작자 질서 (0.21.0) =====================

  _isForeignZone(zone) {
    return Boolean(zone && zone.owner && zone.owner !== this.creatorName);
  }

  /** 다른 작성자의 구역 안 개체는 읽기만 된다 — 편집 앞에서 확인한다 */
  _ensureEntityEditable(entity) {
    if (!entity) return false;
    const zone = entity.zoneId ? this.zoneManager.get(entity.zoneId) : null;
    if (this._isForeignZone(zone)) {
      const label = entity.text && entity.text.content ? entity.text.content : ENTITY_CONFIG.labels[entity.kind] || "개체";
      this._status(`“${label}”은(는) ${zone.owner} 님의 구역 “${zone.label}” 안에 있습니다 — 이 이름으로는 고칠 수 없습니다.`);
      return false;
    }
    return true;
  }

  /** 작성자 이름 — 이 이름과 다른 소유자의 구역·개체는 잠긴다 */
  setCreatorName(name) {
    const text = String(name || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, PLACE_CONFIG.creatorNameMaxLength);
    if (!text) {
      this._status("작성자 이름을 한 글자 이상 입력해 주세요.");
      return null;
    }
    this.creatorName = text;
    this._creatorNameTouched = true;
    this._syncObjects();
    this._touchScene();
    this._status(`작성자 이름을 “${text}”(으)로 바꿨습니다 — 다른 이름의 구역은 잠기고, 내 구역만 고칠 수 있습니다.`);
    this._emitState();
    return text;
  }

  /** 선택 구역을 내 구역으로 표시/해제 — 남의 구역은 뺏을 수 없다 */
  claimSelectedZone() {
    const zone = this.zoneManager.get(this.zoneManager.selectedId);
    if (!zone) {
      this._status("먼저 소유자를 정할 구역을 탭해서 선택해 주세요.");
      return null;
    }
    if (zone.owner === this.creatorName) {
      const owner = this.zoneManager.setOwner(zone.id, "");
      this._recordHistory("구역 소유 해제");
      this._syncObjects();
      this._touchScene();
      this._status(`“${zone.label}”을(를) 공용 구역으로 풀었습니다 — 누구나 고칠 수 있습니다.`);
      this._emitState();
      return owner;
    }
    if (zone.owner) {
      this._status(`“${zone.label}”은(는) 이미 ${zone.owner} 님의 구역입니다 — 그 이름으로는 뺏을 수 없습니다.`);
      return null;
    }
    const owner = this.zoneManager.setOwner(zone.id, this.creatorName);
    this._recordHistory("구역 소유 표시");
    this._syncObjects();
    this._touchScene();
    this._status(`“${zone.label}”을(를) ${this.creatorName} 구역으로 표시했습니다 — 다른 작성자 이름으로는 고칠 수 없습니다.`);
    this._emitState();
    return owner;
  }

  // ===================== 현실 공간 레이어 — 장소(GPS)별 장면 (0.21.0) =====================

  _loadPlaces() {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(PLACE_CONFIG.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.places) ? parsed.places : [];
      this.places = normalizePlaces(list);
    } catch (_) {
      this.places = [];
    }
  }

  _savePlaces() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(PLACE_CONFIG.storageKey, JSON.stringify({ version: 1, places: this.places }));
      return true;
    } catch (_) {
      return false;
    }
  }

  _demoBasePosition() {
    const snapshot = this.geoManager.snapshot();
    if (Number.isFinite(snapshot.latitude) && Number.isFinite(snapshot.longitude)) {
      return { lat: snapshot.latitude, lon: snapshot.longitude };
    }
    return { lat: 37.55, lon: 127.1948 };
  }

  /** 지금 장면을 현재 GPS 위치(없으면 시뮬레이션 기준)의 장소로 등록한다 */
  registerCurrentPlace(name = null) {
    const snapshot = this.geoManager.snapshot();
    const hasFix = Number.isFinite(snapshot.latitude) && Number.isFinite(snapshot.longitude);
    const base = hasFix ? { lat: snapshot.latitude, lon: snapshot.longitude } : this._demoBasePosition();
    const active = this.places.find((place) => place.id === this.activePlaceId) || null;
    const id = active ? active.id : nextPlaceId(this.places, "place");
    const label = (typeof name === "string" && name.trim() ? name.trim() : active ? active.name : `장소 ${this.places.length + 1}`).slice(0, PLACE_CONFIG.nameMaxLength);
    const place = {
      id,
      name: label,
      lat: active ? active.lat : base.lat,
      lon: active ? active.lon : base.lon,
      radiusMeters: active ? active.radiusMeters : PLACE_CONFIG.defaultRadiusMeters,
      scene: this._buildSceneData({ bumpRevision: false }),
      updatedAt: new Date().toISOString(),
    };
    this.places = upsertPlace(this.places, place);
    this.activePlaceId = place.id;
    this._savePlaces();
    this._status(
      `“${label}” 장소로 등록했습니다 — 반경 ${Math.round(place.radiusMeters)}m 안에서 앱을 열면 이 장면이 자동으로 열립니다.${
        hasFix ? "" : " (GPS 위치가 없어 시뮬레이션 기준 좌표에 묶었습니다)"
      }`
    );
    this._emitState();
    return place;
  }

  /** 데모 장소 3곳(팝업스토어·갤러리·안전구역)을 현재 위치 주변에 만든다 */
  loadDemoPlaces() {
    const base = this._demoBasePosition();
    const specs = [
      { id: "place_demo_popup", name: "팝업스토어 광장", template: "popup", north: 0 },
      { id: "place_demo_gallery", name: "갤러리 동선", template: "gallery", north: PLACE_CONFIG.demoSpacingMeters },
      { id: "place_demo_safety", name: "공사 안전구역", template: "safety", north: PLACE_CONFIG.demoSpacingMeters * 2 },
    ];
    for (const spec of specs) {
      const scene = buildTemplateScene(spec.template, { projectId: `proj_place_${spec.template}`, revision: 1 });
      if (!scene) continue;
      const coord = offsetLatLon(base.lat, base.lon, 0, spec.north);
      this.places = upsertPlace(this.places, {
        id: spec.id,
        name: spec.name,
        lat: coord.lat,
        lon: coord.lon,
        radiusMeters: Math.max(PLACE_CONFIG.minRadiusMeters, Math.min(PLACE_CONFIG.defaultRadiusMeters, PLACE_CONFIG.demoSpacingMeters / 2 - 2)),
        scene,
        updatedAt: new Date().toISOString(),
      });
    }
    this._savePlaces();
    this._status(`데모 장소 ${specs.length}곳을 만들었습니다 — [장소 이동]을 누르면 GPS 가 다음 장소로 옮겨 가며 장면이 자동 전환됩니다.`);
    this._emitState();
    return this.places;
  }

  removePlaceById(id) {
    const before = this.places.length;
    this.places = removePlace(this.places, id);
    if (this.activePlaceId === id) this.activePlaceId = null;
    this._savePlaces();
    this._status(`장소를 지웠습니다(${before - this.places.length}곳).`);
    this._emitState();
    return before - this.places.length;
  }

  /** GPS 를 다음 장소로 옮기는 시뮬레이션 — 등록된 장소가 없으면 데모 3곳을 먼저 만든다 */
  simulatePlaceWalk() {
    if (this.places.length === 0) this.loadDemoPlaces();
    if (this.places.length === 0) return null;
    const currentIndex = this.places.findIndex((place) => place.id === this.activePlaceId);
    const nextIndex = (currentIndex + 1) % this.places.length;
    const target = this.places[nextIndex];
    this._simReference = { lat: target.lat, lon: target.lon, alt: 40 };
    this._simTime = 0;
    this.geoManager.startSimulation({ reference: this._simReference, timeSeconds: 0 });
    const snapshot = this.geoManager.snapshot();
    const switched = this._updatePlaceMatch({ lat: snapshot.latitude, lon: snapshot.longitude }, { force: true });
    if (!switched) this._status(`장소 이동(시뮬) — ${target.name} (${nextIndex + 1}/${this.places.length})`);
    this._emitState();
    return switched || { place: target, switched: false };
  }

  /** 지금 좌표가 어떤 장소 반경 안인지 보고, 다르면 그 장소의 장면으로 전환한다 */
  _updatePlaceMatch(position, { force = false } = {}) {
    if (!PLACE_CONFIG.autoSwitch || this.places.length === 0) return null;
    if (!position || !Number.isFinite(position.lat) || !Number.isFinite(position.lon)) return null;
    const match = findMatchingPlace(this.places, position, {
      activePlaceId: this.activePlaceId,
      hysteresisMeters: PLACE_CONFIG.hysteresisMeters,
    });
    if (!match || !match.place || match.place.id === this.activePlaceId) return null;
    const now = Date.now();
    if (!force && now - this._placeSwitchAt < PLACE_CONFIG.switchCooldownMs) return null;
    return this._switchToPlace(match.place, { now });
  }

  _switchToPlace(place, { now = Date.now() } = {}) {
    if (!place) return null;
    if (this._applyingScene) return null;
    // 지금 장소의 편집 내용을 저장해 두고 떠난다
    if (this.activePlaceId && this.activePlaceId !== place.id) {
      const previous = this.places.find((item) => item.id === this.activePlaceId);
      if (previous) {
        this.places = upsertPlace(this.places, {
          ...previous,
          scene: this._buildSceneData({ bumpRevision: false }),
          updatedAt: new Date().toISOString(),
        });
      }
    }
    let loaded = true;
    if (place.scene) {
      const imported = importSceneData(place.scene);
      if (imported.ok) {
        this._applyScene(imported.scene, { origin: imported.scene.anchor.localOrigin, preserveGeo: true });
      } else {
        loaded = false;
      }
    }
    if (!loaded) {
      this._status(`장소 “${place.name}”의 장면을 열지 못했습니다 — 장면 데이터를 다시 확인해 주세요.`);
      return null;
    }
    this.activePlaceId = place.id;
    this._placeSwitchAt = now;
    this._savePlaces();
    this._status(`장소 자동 전환 — ${place.name} (${this.places.findIndex((p) => p.id === place.id) + 1}/${this.places.length}) · 이 장소의 구역·개체·연쇄가 열렸습니다.`);
    this._emitState();
    return { place, switched: true };
  }

  // ===================== 장면 공유 링크 (0.11.0) =====================

  /** 현재 장면을 링크로 만든다 — 서버 없이 주소에 장면이 담긴다 */
  buildShareLink() {
    const scene = this._buildSceneData({ bumpRevision: false });
    const encoded = encodeShareCode(scene);
    if (!encoded.ok) {
      this._shareState = "invalid";
      this._shareMessage = encoded.error;
      this._status(encoded.error);
      this._emitState();
      return { ok: false, error: encoded.error };
    }
    const base =
      typeof location !== "undefined" && location.origin
        ? `${location.origin}${location.pathname}`
        : "";
    const url = buildShareUrl(base, encoded.code);
    this._lastShareUrl = url;
    // 주소창에도 링크를 반영해 두면 사용자가 주소를 그대로 복사할 수 있다
    try {
      if (typeof history !== "undefined" && typeof history.replaceState === "function") {
        history.replaceState(null, "", url);
      }
    } catch (_) {}
    this._shareState = "created";
    this._shareMessage = encoded.tooLong
      ? `링크가 ${encoded.length}자로 깁니다 — 메신저에서 잘릴 수 있으니 복사해 붙여 주세요.`
      : `링크 ${encoded.length}자`;

    let copied = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(url).catch(() => {});
        copied = true;
      }
    } catch (_) {
      copied = false;
    }

    this._status(
      `공유 링크를 만들었습니다 (${encoded.length}자) — ${copied ? "클립보드에 복사했습니다." : "링크를 길게 눌러 복사해 주세요."}${
        encoded.tooLong ? " 길이가 길어 일부 앱에서 잘릴 수 있습니다." : ""
      }`
    );
    this._emitState();
    return { ok: true, url, code: encoded.code, length: encoded.length, tooLong: encoded.tooLong, copied };
  }

  /** 링크로 받은 장면을 연다(현재 장면은 대체된다) */
  applySharedScene() {
    if (!this._pendingShare) {
      const hash = typeof location !== "undefined" ? location.hash : "";
      const code = parseShareHash(hash);
      const decoded = code ? decodeShareCode(code) : { ok: false, error: "공유 링크에 장면이 없습니다." };
      if (!decoded.ok) {
        this._shareState = "invalid";
        this._shareMessage = decoded.error;
        this._status(decoded.error);
        this._emitState();
        return { ok: false, error: decoded.error };
      }
      this._pendingShare = decoded.scene;
    }

    const result = this.importSceneFromJson(JSON.stringify(this._pendingShare));
    if (!result.ok) {
      this._shareState = "invalid";
      this._shareMessage = result.error || "공유 장면을 열지 못했습니다.";
      this._emitState();
      return result;
    }
    const counts = {
      zones: this.zoneManager.count(),
      entities: this.entityManager.count(),
      strokes: this.strokeManager.getStrokeCount(),
    };
    this._shareState = "applied";
    this._shareMessage = `공유 장면을 열었습니다 — 구역 ${counts.zones} · 개체 ${counts.entities} · 선 ${counts.strokes}`;
    this._pendingShare = null;
    this._status(`${this._shareMessage} (미리보기로 확인해 보세요)`);
    this._emitState();
    return { ok: true, counts };
  }

  /** 시작할 때 URL 해시의 공유 장면을 확인한다 */
  _restoreSharedSceneAtBoot() {
    if (typeof location === "undefined" || !location.hash) return false;
    const code = parseShareHash(location.hash);
    if (!code) return false;
    const decoded = decodeShareCode(code);
    if (!decoded.ok) {
      this._shareState = "invalid";
      this._shareMessage = decoded.error;
      return false;
    }
    this._pendingShare = decoded.scene;
    this._shareState = "pending";
    this._shareMessage = "공유 링크로 받은 장면이 있습니다 — [공유 장면 열기]를 누르면 엽니다.";
    // 로컬에 장면이 없으면 물어보지 않고 바로 연다(링크를 받은 사람이 바로 보게)
    if (!this._hasSceneContent()) {
      return Boolean(this.applySharedScene().ok);
    }
    return false;
  }

  // ===================== QR 즉시 공유 (0.17.0) =====================

  /**
   * 지금 장면의 '구조'(구역·개체·연쇄, 선 제외)를 이진 포장해 QR 로 그린다.
   * 선까지 담은 전체는 [공유 링크]를 쓰고, QR 은 폰 카메라 한 번으로 여는 용도다.
   */
  buildScenePackQr() {
    const scene = this._buildSceneData({ bumpRevision: false });
    const pack = packScene(scene, { template: this.sceneTemplate, gridSnap: this.gridSnap });
    if (!pack.ok) {
      this._status("QR용 장면을 만들지 못했습니다.");
      return { ok: false, error: pack.error };
    }
    const code = packToCode(pack.bytes);
    const base = typeof location !== "undefined" && location.origin ? `${location.origin}${location.pathname}` : "";
    const url = `${base}#${QR_CONFIG.packHashKey}=${QR_CONFIG.packPrefix}${code}`;
    const qr = encodeQr(url, { maxVersion: QR_CONFIG.maxVersion });
    if (!qr.ok) {
      this._qr = { url, bytes: pack.length, tooLong: true, message: `장면이 커서 QR 한 장에 담기지 않습니다(${pack.length}바이트) — [공유 링크]를 써 주세요.` };
      this._status(this._qr.message);
      this._emitState();
      return { ok: false, reason: qr.reason, bytes: pack.length, url };
    }
    const svg = qrToSvg(qr, { pixelSize: 4 });
    // QR 패널은 HUD 상태(문자열)로 옮기지 않고 여기서 바로 그린다(SVG 는 크다)
    try {
      if (typeof document !== "undefined" && typeof document.getElementById === "function") {
        const panel = document.getElementById("qr-panel");
        if (panel && typeof panel.innerHTML === "string") {
          panel.innerHTML = svg;
          panel.hidden = false;
        }
      }
    } catch (_) {}
    this._qr = {
      url,
      svg,
      bytes: pack.length,
      qrVersion: qr.version,
      tooLong: false,
      message: `QR v${qr.version} · ${pack.length}바이트 — 폰 카메라로 스캔하면 이 구조가 열립니다(선 제외).`,
    };
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(url).catch(() => {});
      }
    } catch (_) {}
    this._status(`QR을 만들었습니다 — ${this._qr.message}`);
    this._emitState();
    return { ok: true, url, svg, version: qr.version, bytes: pack.length };
  }

  /** 부팅 시 #pack= 링크를 읽어 공유 장면처럼 대기시킨다 */
  _restorePackedAtBoot() {
    if (typeof location === "undefined" || !location.hash) return false;
    const match = new RegExp(`[#&]${QR_CONFIG.packHashKey}=([^&]+)`).exec(location.hash);
    if (!match) return false;
    const raw = decodeURIComponent(match[1]);
    const code = raw.startsWith(QR_CONFIG.packPrefix) ? raw.slice(QR_CONFIG.packPrefix.length) : raw;
    const unpacked = unpackScene(codeToPack(code));
    if (!unpacked.ok) {
      this._shareState = "invalid";
      this._shareMessage = "QR 장면을 읽지 못했습니다.";
      return false;
    }
    this._pendingShare = unpacked.scene;
    this._shareState = "pending";
    this._shareMessage = "QR로 받은 장면이 있습니다 — [공유 장면 열기]를 누르면 엽니다.";
    this._qr = { url: location.href, svg: null, bytes: code.length, tooLong: false, message: "QR로 받은 장면" };
    if (!this._hasSceneContent()) return Boolean(this.applySharedScene().ok);
    return false;
  }

  // ===================== 서버 없는 다인 협업 (0.17.0) =====================

  /** 같은 브라우저의 다른 탭·창과 장면을 맞춘다(서버 없음) */
  startCollab(roomId = null) {
    const res = this.collab.start({ roomId: roomId || this._collabRoom });
    if (!res.ok) {
      this._status(
        res.reason === "unsupported"
          ? "이 브라우저는 탭 간 동기화(BroadcastChannel)를 지원하지 않습니다 — [QR]/[공유 링크]로 장면을 보내 주세요."
          : `함께 보기를 시작하지 못했습니다 — ${res.message || res.reason}`
      );
      this._emitState();
      return res;
    }
    this._collabRoom = res.roomId;
    this.collab.sendScene(this._buildSceneData({ bumpRevision: false }));
    this._status(`함께 보기 켜짐(방 ${res.roomId}) — 같은 브라우저에서 이 주소를 하나 더 열면 장면이 함께 바뀝니다.`);
    this._emitState();
    return res;
  }

  stopCollab() {
    this.collab.stop();
    this._status("함께 보기를 껐습니다.");
    this._emitState();
    return true;
  }

  toggleCollab() {
    return this.collab.active ? this.stopCollab() : this.startCollab();
  }

  _onCollabMessage(message) {
    if (!message) return;
    if (message.type === "peer") {
      // 새 참여자에게 지금 장면을 즉시 보낸다
      this.collab.sendScene(this._buildSceneData({ bumpRevision: false }));
      this._emitState();
      return;
    }
    if (message.type === "scene" && message.scene) {
      this._applyRemoteScene(message.scene);
    }
  }

  /** 다른 기기의 장면을 받아 적용 — 되돌아가는 브로드캐스트를 막는다 */
  _applyRemoteScene(scene) {
    if (this._applyingRemote) return false;
    this._applyingRemote = true;
    try {
      const result = importSceneData(scene);
      if (!result.ok) return false;
      this._applyScene(result.scene, { origin: result.scene.anchor.localOrigin });
      this._sceneDirty = false;
      this._saveState = "synced";
      this._saveMessage = "다른 탭과 동기화했습니다.";
      this._status("같은 방의 장면을 받았습니다 — 이어서 편집하면 서로 반영됩니다.");
      this._emitState();
      return true;
    } finally {
      this._applyingRemote = false;
    }
  }

  // ===================== 1인칭 워크스루 (0.17.0) =====================

  /** 미리보기에서 걷어 다니며 구역·반응을 체험하는 모드 */
  startWalkthrough() {
    if (this.mode !== "preview" || !this.isRunning) {
      this._status("워크스루는 [미리보기]에서만 됩니다 — 미리보기를 먼저 시작해 주세요.");
      return false;
    }
    const camera = this.sceneManager.camera;
    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    const pitch = Math.asin(Math.max(-1, Math.min(1, direction.y)));
    const yaw = Math.atan2(-direction.x, -direction.z);
    this.walkState = createWalkState({
      position: [camera.position.x, WALK_CONFIG.eyeHeightMeters, camera.position.z],
      yaw,
      pitch,
    });
    this._walkKeys.clear();
    this._walkTouch = { forward: 0, strafe: 0, turn: 0 };
    this._finishCurrentStrokeAndUnlock();
    this._applyWalkCamera();
    this._status("워크스루 — 바닥을 걸어 다니며 구역에 들어가 보세요. PC는 WASD, 폰은 아래 이동 버튼입니다.");
    this._emitState();
    return true;
  }

  stopWalkthrough() {
    if (!this.walkState) return false;
    this.walkState = null;
    this._walkKeys.clear();
    this._walkTouch = { forward: 0, strafe: 0, turn: 0 };
    this._applyPreviewCameraOrbit();
    this._status("워크스루를 끝냈습니다 — 다시 둘러보기 시점으로 돌아왔습니다.");
    this._emitState();
    return true;
  }

  toggleWalkthrough() {
    return this.walkState ? this.stopWalkthrough() : this.startWalkthrough();
  }

  /** HUD 이동 버튼 — 누르는 동안만 움직인다 */
  setWalkTouchInput(part, value) {
    if (!this.walkState || !part) return false;
    this._walkTouch = { ...this._walkTouch, [part]: Number(value) || 0 };
    return true;
  }

  /** 한 번에 지정 초만큼 걷기(버튼 탭·테스트용) */
  walkStep(input = {}, seconds = 0.3) {
    if (!this.walkState) return null;
    const total = Math.max(0.05, Math.min(2, Number(seconds) || 0.3));
    const frames = Math.ceil(total / 0.05);
    let state = this.walkState;
    for (let i = 0; i < frames; i += 1) {
      state = { ...state, ...stepWalk(state, input, total / frames, { bounds: this._walkBounds() }) };
    }
    this.walkState = state;
    this._applyWalkCamera();
    this._updateObjectFrame(0.02);
    this._emitState();
    return state;
  }

  _applyWalkCamera() {
    const camera = this.sceneManager.camera;
    if (!camera || !this.walkState) return;
    const [x, y, z] = walkCameraPosition(this.walkState);
    camera.position.set(x, y, z);
    const cosPitch = Math.cos(this.walkState.pitch);
    camera.lookAt(
      x - Math.sin(this.walkState.yaw) * cosPitch,
      y + Math.sin(this.walkState.pitch),
      z - Math.cos(this.walkState.yaw) * cosPitch
    );
    camera.updateMatrixWorld();
  }

  _updateWalkFrame(dt) {
    if (!this.walkState) return false;
    const input = keysToWalkInput(this._walkKeys);
    const merged = {
      forward: input.forward || this._walkTouch.forward,
      strafe: input.strafe || this._walkTouch.strafe,
      turn: this._walkTouch.turn,
      run: input.run,
    };
    const next = stepWalk(this.walkState, merged, dt, { bounds: this._walkBounds() });
    this.walkState = { ...this.walkState, ...next };
    this._applyWalkCamera();
    const zone = this.zoneManager.findAtPoint([next.position[0], 0, next.position[2]], 0.2);
    this.onStatusChange({
      message: zone
        ? `워크스루 · ${zone.label} 안 — 이 구역에 연쇄가 있으면 지금 반응합니다.`
        : `워크스루 · 걸은 거리 ${next.distanceWalked.toFixed(1)}m — 구역(반투명 박스)으로 걸어 들어가 보세요.`,
      mode: `${this._getModePrefix()} · 워크스루`,
    });
    return true;
  }

  // ===================== 장면(Scene) 저장·불러오기 (0.7.0) =====================

  /** 내용이 바뀌면 디바운스 뒤 자동 저장 — 획 그리는 중에는 획이 끝난 뒤로 미룬다 */
  _markSceneDirty() {
    if (this.strokeManager.activeStroke) {
      this._sceneDirty = true;
      return;
    }
    this._touchScene();
  }

  _cancelAutosaveTimer() {
    if (this._autosaveTimer !== null) {
      clearTimeout(this._autosaveTimer);
      this._autosaveTimer = null;
    }
  }

  _exportGeoHint() {
    const g = this.geoManager;
    const ref = g.reference;
    if (!ref) {
      return { enabled: g.status !== "off", simulated: Boolean(g.simulated), reference: null, manualOffset: [...g.manualOffset] };
    }
    return {
      enabled: true,
      simulated: Boolean(g.simulated),
      reference: {
        lat: ref.lat,
        lon: ref.lon,
        alt: ref.alt,
        yawRad: ref.yawRad,
        arOrigin: [...ref.arOrigin],
        marker: [...(ref.marker || ref.arOrigin)],
        altitudeUsed: Boolean(ref.altitudeUsed),
      },
      manualOffset: [...g.manualOffset],
    };
  }

  /** 현재 상태를 저장용 v2 장면 객체(로컬 앵커 좌표)로 뽑는다 */
  _buildSceneData({ bumpRevision = false } = {}) {
    if (!this._projectId) this._projectId = createProjectId();
    const revision = Math.max(1, (this._revision || 0) + (bumpRevision ? 1 : 0));
    return exportSceneData({
      anchor: this.anchorManager.origin,
      geo: this._exportGeoHint(),
      zones: this.zoneManager.list(),
      entities: this.entityManager.list(),
      strokes: this.strokeManager.exportStrokes(),
      chains: this.chains,
      assets: this.assets,
      models: this.models,
      markers: this.markerAnchors,
      settings: { gridSnap: this.gridSnap, template: this.sceneTemplate || null, theme: this.stageTheme, creatorName: this.creatorName, room: this.room },
      projectId: this._projectId,
      revision,
      savedAt: new Date().toISOString(),
    });
  }

  /** 대기 중인 자동 저장을 즉시 localStorage 로 밀어 넣는다 */
  flushSceneSave({ force = false } = {}) {
    this._cancelAutosaveTimer();
    if (!this.storage) return { ok: false, reason: "no-storage" };
    if (!force && !this._sceneDirty && this._revision > 0) return { ok: true, skipped: true };

    const scene = this._buildSceneData({ bumpRevision: true });
    const result = saveToStorage(this.storage, scene);
    if (result.ok) {
      this._revision = scene.revision;
      this._lastSavedAt = scene.savedAt;
      this._saveState = "saved";
      this._saveMessage = "";
      this._sceneDirty = false;
    } else {
      this._saveState = result.reason || "error";
      this._saveMessage = result.message || "저장하지 못했습니다.";
      this._sceneDirty = true;
    }
    this.onStateChange(this.getStateSnapshot());
    return result;
  }

  /** [장면] 탭 — 지금 저장 버튼 */
  saveScene() {
    const result = this.flushSceneSave({ force: true });
    if (result.ok) {
      this._audit("scene.save", { target: this._projectId || "", before: `r${Math.max(0, (this._revision || 1) - 1)}`, after: `r${this._revision}` });
      this._status(
        `장면을 저장했습니다 — 구역 ${this.zoneManager.count()} · 개체 ${this.entityManager.count()} · 선 ${this.strokeManager.getStrokeCount()} (r${this._revision})`
      );
    } else if (result.reason === "no-storage") {
      this._saveState = "no-storage";
      this._saveMessage = "이 브라우저에서는 로컬 저장소를 쓸 수 없습니다 — [JSON 내보내기]로 백업하세요.";
      this._status(this._saveMessage);
    } else {
      this._status(this._saveMessage || result.message || "저장하지 못했습니다.");
    }
    this._emitStateOnly();
    return result;
  }

  /** 저장용 JSON 문자열 만들기(파일 내보내기의 바탕) */
  exportSceneJson() {
    const scene = this._buildSceneData({ bumpRevision: false });
    const json = exportJsonString(scene);
    const filename = `${SCENE_CONFIG.exportFilePrefix}-${scene.projectId}-r${scene.revision}.json`;
    return { filename, json, scene };
  }

  /** [장면] 탭 — JSON 내보내기(브라우저 파일 다운로드) */
  exportSceneJsonFile() {
    const { filename, json } = this.exportSceneJson();
    let downloaded = false;
    try {
      if (
        typeof document !== "undefined" &&
        typeof document.createElement === "function" &&
        typeof URL !== "undefined" &&
        typeof URL.createObjectURL === "function" &&
        typeof Blob !== "undefined"
      ) {
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        if (typeof link.click === "function") link.click();
        else downloaded = false;
        downloaded = true;
        setTimeout(() => {
          try {
            URL.revokeObjectURL(url);
          } catch (_) {}
        }, 1000);
      }
    } catch (_) {
      downloaded = false;
    }
    this._status(
      downloaded
        ? `장면 JSON을 내보냈습니다 — ${filename}`
        : `이 환경에서는 파일 다운로드를 열 수 없습니다 — ${filename}`
    );
    this._emitStateOnly();
    return { filename, json, downloaded };
  }

  /** JSON 문자열을 검증해 장면을 통째로 교체한다(현재 장면은 대체됨) */
  importSceneFromJson(text) {
    if (!this._guard("edit", "scene.import")) return { ok: false, error: "권한이 없습니다.", warnings: [] };
    const beforeImport = { zones: this.zoneManager.count(), entities: this.entityManager.count(), strokes: this.strokeManager.getStrokeCount() };
    const parsed = parseSceneJson(text);
    if (!parsed.ok) {
      this._status(`장면을 가져오지 못했습니다 — ${parsed.error}`);
      return { ok: false, error: parsed.error, warnings: [] };
    }
    const result = importSceneData(parsed.raw);
    if (!result.ok) {
      this._status(`장면을 가져오지 못했습니다 — ${result.error}`);
      return { ok: false, error: result.error, warnings: result.warnings || [] };
    }
    this._applyScene(result.scene, { origin: result.scene.anchor.localOrigin });
    this._projectId = result.scene.projectId;
    this._revision = Math.max(0, result.scene.revision - 1);
    this._sceneDirty = true;
    this.flushSceneSave({ force: true });
    this.resetPatchBase("장면 가져옴");
    this._audit("scene.import", {
      target: result.scene.projectId,
      before: `구역 ${beforeImport.zones} · 개체 ${beforeImport.entities} · 선 ${beforeImport.strokes}`,
      after: `구역 ${result.scene.zones.length} · 개체 ${result.scene.entities.length} · 선 ${result.scene.strokes.length}`,
    });
    const warnings = result.warnings || [];
    this._status(
      `장면을 가져왔습니다 — 구역 ${result.scene.zones.length} · 개체 ${result.scene.entities.length} · 선 ${result.scene.strokes.length}` +
        (warnings.length > 0 ? ` (경고 ${warnings.length}: ${warnings[0]})` : "")
    );
    this._emitStateOnly();
    return { ok: true, scene: result.scene, warnings };
  }

  /** 파일 객체(File)를 읽어 가져오기 */
  async importSceneFile(file) {
    if (!file) return { ok: false, error: "파일이 없습니다.", warnings: [] };
    try {
      let text = null;
      if (typeof file.text === "function") {
        text = await file.text();
      } else if (typeof FileReader !== "undefined") {
        text = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.onerror = () => reject(reader.error);
          reader.readAsText(file);
        });
      }
      if (text === null) {
        this._status("이 환경에서는 파일을 읽을 수 없습니다.");
        return { ok: false, error: "no-reader", warnings: [] };
      }
      return this.importSceneFromJson(text);
    } catch (err) {
      const message = `파일을 읽지 못했습니다 (${err?.message || "오류"}).`;
      this._status(message);
      return { ok: false, error: message, warnings: [] };
    }
  }

  /** 검증된 v2 장면을 런타임(구역·개체·선·기준점)으로 펼쳐 통째로 교체한다 */
  _applyScene(scene, { origin = null, preserveGeo = false } = {}) {
    this._applyingScene = true;
    try {
      this._finishCurrentStrokeAndUnlock();
      this._pendingPick = null;
      this._pickState = null;
      this._draggingEntityId = null;
      this._routePoints = [];

      const o = origin || scene.anchor?.localOrigin || { position: [0, 0, 0], rotationY: 0 };
      this.anchorManager.setOrigin(o.position, o.rotationY || 0);

      const materialized = materializeScene(scene, o);
      this.zoneManager.restore(materialized.zones);
      this.entityManager.restore(materialized.entities);
      this.chains = materialized.chains || [];
      this.assets = Array.isArray(materialized.assets) ? materialized.assets : [];
      this.models = Array.isArray(materialized.models) ? materialized.models : [];
      // 0.44.0 — QR·마커 현장 고정 앵커(장면 로컬 오프셋). 앵커가 없던 기존 v8 장면은 빈 목록으로 시작한다
      this.markerAnchors = Array.isArray(materialized.markers) ? materialized.markers : [];
      this._lastModelOptimize = null;
      this.room = normalizeRoom(materialized.settings && materialized.settings.room);
      this._strokeSelection = null;
      this.chainEngine.reset();
      this.chainEngine.pruneTo(this.chains);
      this.gridSnap = Boolean(materialized.settings && materialized.settings.gridSnap);
      this.sceneTemplate = materialized.settings && materialized.settings.template ? materialized.settings.template : null;
      this.stageTheme = STAGE_CONFIG.themes.some((t) => t.id === (materialized.settings && materialized.settings.theme))
        ? materialized.settings.theme
        : STAGE_CONFIG.defaultTheme;
      this._applyStageTheme();
      if (!this._creatorNameTouched && materialized.settings && materialized.settings.creatorName) {
        this.creatorName = materialized.settings.creatorName;
      }
      this.strokeManager.restoreStrokes(materialized.strokes);

      // 장소 자동 전환(0.21.0)일 때는 지금 GPS fix·시뮬레이션을 그대로 둔다(장면을 바꿨다고 위치가 꺼지면 안 된다)
      if (!preserveGeo) {
        this.geoManager.clearRestored();
        this.geoManager.restoreHint({
          reference: materialized.geo.reference,
          manualOffset: materialized.geo.manualOffset,
        });
        this.sceneManager.setContentOffset(this.geoManager.effectiveOffset());
        this.sceneManager.setGeoAnchor({ visible: false });
        this._lastGeoStatus = null;
      }

      this._warningZoneIds = [];
      this._warningEntityIds = [];
      this._warningUntil = 0;
      this._placingScene = false;
    this._pendingShare = null;
    this._shareState = "idle";
    this._shareMessage = "";
    this._lastShareUrl = "";

      this._projectId = scene.projectId || this._projectId || createProjectId();
      this._revision = Number.isFinite(scene.revision) ? scene.revision : 0;
      this._lastSavedAt = scene.savedAt || this._lastSavedAt;
      this._syncObjects();
      this.interactionManager.reset();
      this.gazeTracker.reset();
      this._gazeProgress = null;
      this._syncGazeRing();
      this._highlightUntil.clear();
      this._manualOverrideUntil.clear();
      // 장면을 통째로 바꿨으니 이력도 여기서부터 새로 시작한다(엉뚱한 상태로 되돌리지 않게)
      this.history.reset(this._captureHistoryState(), "장면 불러옴");
      // 0.44.0 — 원점이 바뀌었으므로 마커 '적용' 상태는 초기화(등록 목록은 장면에서 다시 읽었다). 호출자가 적용 직후 상태를 다시 세팅할 수 있다
      const keepMarkerSelected = this.markerAnchors.some((a) => a.id === this._markerState.selectedId)
        ? this._markerState.selectedId
        : this.markerAnchors.length
          ? this.markerAnchors[0].id
          : null;
      this._markerState = {
        selectedId: keepMarkerSelected,
        activeId: null,
        appliedAt: 0,
        detection: null,
        transform: null,
        source: "",
        simulated: false,
        sessionOnly: false,
        beforeOrigin: null,
        message: "",
      };
      return materialized;
    } finally {
      this._applyingScene = false;
    }
  }

  /** 앱 시작 시 localStorage 에서 마지막 자동 저장 장면을 불러온다 */
  _restoreSavedSceneAtBoot() {
    if (!this.storage) return { status: "no-storage" };
    const result = loadFromStorage(this.storage, { now: () => Date.now() });
    if (result.status === "loaded" && result.scene) {
      this._applyScene(result.scene, { origin: result.scene.anchor.localOrigin });
      this._restoredScene = true;
      this._sceneDirty = false;
      this._saveState = "restored";
      this._saveMessage = result.warnings?.length ? result.warnings[0] : "";
      this._emitStateOnly();
      return result;
    }
    if (result.status === "corrupt" || result.status === "invalid") {
      this._saveState = result.status;
      this._saveMessage = result.warnings?.[0] || "저장된 장면을 불러오지 못했습니다.";
    }
    this._emitStateOnly();
    return result;
  }

  _hasSceneContent() {
    return this.zoneManager.count() + this.entityManager.count() + this.strokeManager.getStrokeCount() > 0;
  }

  /** [장면] 탭 — 기준점 놓기: 다음 탭 위치를 장면의 새 앵커 원점으로 삼는다 */
  beginScenePlacement() {
    if (!this.isRunning) {
      this._status("AR 또는 미리보기를 시작한 뒤 [기준점 놓기]로 장면 자리를 정할 수 있습니다.");
      return false;
    }
    this._placingScene = true;
    this._finishCurrentStrokeAndUnlock();
    this._status("장면 놓기 — 장면의 기준점으로 삼을 바닥 지점을 화면에서 한 번 탭하세요.");
    this._emitState();
    return true;
  }

  _placeSceneAtPointer() {
    const point = this._surfacePoint(this._pointerNdc);
    if (!point) {
      this._status("바닥 지점을 찾지 못했습니다 — 평면을 비춰 주세요.");
      return false;
    }
    const rotationY = this.anchorManager.origin.rotationY || 0;
    // 현재 월드 상태를 로컬로 뽑아 새 원점 기준으로 다시 펼친다
    const localScene = this._buildSceneData({ bumpRevision: false });
    const newOrigin = { position: [point.x, point.y, point.z], rotationY };
    localScene.anchor.localOrigin = newOrigin;
    this._applyScene(localScene, { origin: newOrigin });
    this._placingScene = false;
    this._pendingShare = null;
    this._shareState = "idle";
    this._shareMessage = "";
    this._lastShareUrl = "";
    this._touchScene();
    this._status(
      `장면을 이 자리에 놓았습니다 — 기준점 (${point.x.toFixed(2)}, ${point.y.toFixed(2)}, ${point.z.toFixed(2)})m`
    );
    this._emitState();
    return true;
  }

  // ===================== 편집 탭 / 구역 / 개체 =====================

  setEditMode(nextMode) {
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      this._status("일반 사용자 모드에서는 편집 도구를 쓸 수 없습니다 — [모드 전환]으로 관리자·설계자·기술자 모드를 고르세요.");
      return;
    }
    if (!this._guard("edit", "access.denied", { target: `edit:${nextMode}` })) return;
    const valid = [EDIT_MODES.PAINT, EDIT_MODES.ZONE, EDIT_MODES.ENTITY, EDIT_MODES.ANCHOR, EDIT_MODES.SCENE];
    if (!valid.includes(nextMode) || this.editMode === nextMode) return;

    this._finishCurrentStrokeAndUnlock();
    this._pendingPick = null;
    this._pickState = null;
    this._draggingEntityId = null;
    this._dragStartCenter = null;
    this._dragLastValidCenter = null;
    this._dragMoved = false;
    this._routePoints = [];
    this.editMode = nextMode;
    this._syncBrushTipIndicatorVisibility();
    if (nextMode !== EDIT_MODES.PAINT) {
      this.sceneManager.setBrushTipVisible(false);
      this.sceneManager.hideReticle();
    }
    this._syncSlateMesh();
    this._syncObjects();
    this._emitState();

    if (nextMode === EDIT_MODES.ZONE) {
      this._status(
        "구역 탭 — [구역 추가]를 누르면 화면 앞 바닥에 반투명 구역이 생깁니다. 탭해서 선택하고 [넓게]/[높게]/[삭제]로 다루세요."
      );
    } else if (nextMode === EDIT_MODES.ENTITY) {
      this._status(
        "개체 탭 — 개체를 놓고 탭해 선택한 뒤 [왕복]/[경유지 경로]/[벽면]/[기둥] 경로와 [자전]/[공전]/[부유]/[맥동]/[빌보드] 동작을 조합해 보세요."
      );
    } else if (nextMode === EDIT_MODES.ANCHOR) {
      this._status(
        "기준점 탭 — [GPS 켜기]로 위치를 받고, 바닥을 탭해 그 지점을 공간 기준으로 [기준점 잠금]하세요. 권한이 없으면 [시뮬레이션]으로 같은 흐름을 볼 수 있습니다."
      );
    } else if (nextMode === EDIT_MODES.SCENE) {
      this._status(
        "장면 탭 — 구역·개체·모션·선·기준점은 바뀔 때마다 자동 저장됩니다. [지금 저장]·[JSON 내보내기]·[JSON 가져오기]·[기준점 놓기]를 쓸 수 있습니다."
      );
    } else {
      this._status(
        this.drawMode === DRAW_MODES.PHONE_BRUSH
          ? `폰 붓(${this.phoneBrushDistanceMeters.toFixed(2)}m) — 화면 아무 곳이나 누른 채 폰을 움직이면 초록 붓끝이 선을 그립니다.`
          : this.drawMode === DRAW_MODES.AIR
            ? `공중 모드(${this.airDistanceMeters.toFixed(1)}m) — 드래그해 띄워 그려 보세요.`
            : "표면 모드 — 평면을 비춘 뒤 터치·드래그로 그려 보세요."
      );
    }
  }

  /** 지운 구역·개체를 가리키는 연쇄 규칙을 정리한다 — 유령 규칙이 남지 않게 */
  _pruneChains() {
    const zoneIds = new Set(this.zoneManager.list().map((zone) => zone.id));
    const entityIds = new Set(this.entityManager.list().map((entity) => entity.id));
    const result = normalizeChains(this.chains, { zoneIds, entityIds });
    this.chains = result.rules;
    this.chainEngine.pruneTo(this.chains);
    return this.chains.length;
  }

  _syncObjects() {
    const viewer = this.platformMode === PLATFORM_MODES.VIEWER;
    this.sceneManager.syncZones(this.zoneManager.list(), {
      selectedId: this.zoneManager.selectedId,
      warningIds: this._warningZoneIds,
    });
    // 0.29.0 — 구역 상자는 관리자의 작업 보조물이다: 뷰어에서는 감춘다
    if (this.sceneManager.zoneGroup) this.sceneManager.zoneGroup.visible = !viewer;
    const entities = this.entityManager.list();
    const viewerHidden = viewer ? this._viewerHiddenEntityIds(entities) : [];
    // 0.40.0 세이프 모드 — 그림·3D 모델·포스터를 가려 프레임을 확보한다(데이터는 그대로)
    const safeHidden = this.safeMode
      ? entities.filter((entity) => entity.kind === "model" || entity.kind === "image").map((entity) => entity.id)
      : [];
    const hiddenIds = safeHidden.length > 0 ? [...new Set([...viewerHidden, ...safeHidden])] : viewerHidden;
    this.sceneManager.syncEntities(entities, {
      selectedId: this.entityManager.selectedId,
      warningIds: this._warningEntityIds,
      activeIds: [...this._collectActiveIds()],
      assets: this.assets,
      models: this.models,
      hiddenIds,
    });
    this.sceneManager.syncTriggerRings(entities, [...this._collectActiveIds()]);
    if (viewer && this.sceneManager.triggerRingGroup) this.sceneManager.triggerRingGroup.visible = false;
    if (this.sceneManager.strokeGroup) {
      this.sceneManager.strokeGroup.visible = this.safeMode ? false : viewer ? Boolean(this.viewerLayers.strokes) : true;
    }
    this._syncGizmo();
    if (this._gazeProgress) this._syncGazeRing();
    this._syncGhosts();
    if (this.drawMode === DRAW_MODES.ZONE_SNAP && this._snapHit) {
      // 구역이 바뀌었으면 이전 면 하이라이트는 버린다(없는 면을 계속 그리지 않게)
      const alive = this.zoneManager.get(this._snapHit.zoneId);
      if (!alive) this._syncSnapFace(null);
      else this._syncSnapFace(this._snapHit);
    }
  }

  _flashWarning({ zoneIds = [], entityIds = [], message }) {
    this._warningZoneIds = [...zoneIds];
    this._warningEntityIds = [...entityIds];
    this._warningUntil = Date.now() + WARNING_FLASH_MS;
    this._syncObjects();
    if (message) this._status(message);
    this._emitState();
  }

  _clearExpiredWarnings() {
    if (this._warningUntil === 0 || Date.now() < this._warningUntil) return;
    if (this._warningZoneIds.length === 0 && this._warningEntityIds.length === 0) {
      this._warningUntil = 0;
      return;
    }
    this._warningZoneIds = [];
    this._warningEntityIds = [];
    this._warningUntil = 0;
    this._syncObjects();
  }

  _cameraForwardPoint(distanceMeters) {
    const camera = this.sceneManager.camera;
    if (!camera) return null;
    camera.updateMatrixWorld();
    const position = new THREE.Vector3();
    const forward = new THREE.Vector3();
    camera.getWorldPosition(position);
    camera.getWorldDirection(forward);
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
    forward.normalize();
    return position.addScaledVector(forward, distanceMeters);
  }

  /** 탭한 화면 좌표에 해당하는 공간의 표면 지점 (AR: hit-test, 미리보기: 가상 바닥) */
  _surfacePoint(ndc = this._pointerNdc) {
    const camera = this.sceneManager.camera;
    if (!camera) return null;
    camera.updateMatrixWorld();

    if (this.mode === "ar" && this._lastSurfaceHit && this._lastSurfaceHit.position) {
      return this._lastSurfaceHit.position.clone();
    }

    const hit = this.hitTestManager.hitTestPreviewSurface(ndc.ndcX, ndc.ndcY, camera, false);
    if (hit) return hit.position.clone();

    return this._cameraForwardPoint(ZONE_CONFIG.placeDistanceMeters);
  }

  _zoneContainerFor(entity) {
    if (!entity || !entity.zoneId) return null;
    const zoneBox = this.zoneManager.box(entity.zoneId);
    if (!zoneBox) return null;
    return shrinkBox(zoneBox, ENTITY_CONFIG.zoneMarginMeters);
  }

  _extraObstaclesFor(entity) {
    if (!entity || entity.zoneId) return [];
    // 자유 배치 개체라도 이미 어떤 구역 안에 들어 있으면 그 구역은 장애물이 아니다(안에서 옮길 수 있어야 한다)
    return this.zoneManager
      .list()
      .filter((zone) => !this.zoneManager.containsPoint(zone.id, entity.center, 0.05))
      .map((zone) => ({
        id: zone.id,
        box: boxFromCenterSize(zone.center, zone.size),
      }));
  }

  addZone() {
    if (!this.isRunning) return { ok: false, reason: "idle" };
    if (!this._guard("edit", "zone.add", { target: "new" })) return { ok: false, reason: "forbidden" };
    // 마지막으로 짚은 화면 위치(없으면 중앙)를 기준으로 놓는다. AR에서는 중앙 reticle 지점을 쓴다.
    const point = this._surfacePoint(this._pointerNdc);
    if (!point) return { ok: false, reason: "noPoint" };

    const size = [...ZONE_CONFIG.defaultSize];
    const center = [point.x, point.y + size[1] / 2 + ZONE_CONFIG.floorOffsetMeters, point.z];
    const palette = ZONE_OBB_CONFIG.palette;
    const result = this.zoneManager.add({
      center,
      size,
      allowPush: true,
      color: palette[this.zoneManager.count() % palette.length],
      owner: this.creatorName,
    });

    if (!result.ok) {
      this._flashWarning({
        zoneIds: result.blockedBy,
        message:
          result.reason === "overlap"
            ? "다른 구역과 겹칩니다 — 구역은 겹치지 않게만 만들 수 있습니다. 살짝 옆으로 옮겨 보세요."
            : "구역을 만들 수 없습니다.",
      });
      return result;
    }

    this._recordHistory("구역 추가", {
      action: "zone.add",
      target: `${result.zone.id} ${result.zone.label}`,
      before: "없음",
      after: `크기 ${result.zone.size.map((v) => v.toFixed(2)).join("×")}m · 중심 ${result.zone.center.map((v) => v.toFixed(2)).join(", ")}`,
    });
    this._syncObjects();
    this._touchScene();
    this._status(
      result.pushed
        ? `${result.zone.label} 생성 — 기존 구역과 겹쳐 옆으로 밀어 배치했습니다.`
        : `${result.zone.label} 생성 — 탭해서 선택하고 [넓게]/[높게]로 크기를 조절하세요.`
    );
    this._emitState();
    return result;
  }

  /** 선택 구역이 편집 가능한지 — 잠긴 구역은 풀기 전에는 바꾸지 않는다 */
  _ensureZoneEditable(message = "이 구역은 잠겨 있습니다 — [잠금]을 풀면 바꿀 수 있습니다.") {
    const zone = this.zoneManager.get(this.zoneManager.selectedId);
    if (!zone) {
      this._status("먼저 구역을 탭해서 선택해 주세요.");
      return null;
    }
    if (this._isForeignZone(zone)) {
      this._status(`“${zone.label}”은(는) ${zone.owner} 님이 만든 구역입니다 — 이 이름으로는 고칠 수 없습니다(구역 목록 표시만).`);
      return null;
    }
    if (zone.locked) {
      this._status(message);
      return null;
    }
    return zone;
  }

  /** 구역 회전 — 15도(기본)·3도(미세) */
  rotateSelectedZone(direction, fine = false) {
    const zone = this._ensureZoneEditable("잠긴 구역은 돌릴 수 없습니다 — [잠금]을 먼저 풀어 주세요.");
    if (!zone) return null;
    const step = (fine ? ZONE_OBB_CONFIG.rotationStepFineRad : ZONE_OBB_CONFIG.rotationStepRad) * (Number(direction) < 0 ? -1 : 1);
    const result = this.zoneManager.rotate(zone.id, step);
    if (!result.ok) {
      this._flashWarning({
        zoneIds: [...result.blockedBy, zone.id].filter(Boolean),
        message: "이 각도로 돌리면 다른 구역과 겹칩니다 — 반대 방향으로 돌리거나 조금 옮긴 뒤 다시 시도하세요.",
      });
      return null;
    }
    this._recordHistory("구역 회전");
    this._syncObjects();
    this._touchScene();
    const degrees = Math.round((result.rotationY * 180) / Math.PI);
    this._status(`${zone.label} 회전 ${degrees}° — 벽과 구역을 나란히 맞출 수 있습니다.`);
    this._emitState();
    return result.rotationY;
  }

  cycleSelectedZoneColor() {
    const zone = this._ensureZoneEditable();
    if (!zone) return null;
    const color = this.zoneManager.cycleColor(zone.id);
    this._recordHistory("구역 색");
    this._syncObjects();
    this._touchScene();
    this._status(`${zone.label} 색을 ${color} 로 바꿨습니다.`);
    this._emitState();
    return color;
  }

  cycleSelectedZoneOpacity() {
    const zone = this._ensureZoneEditable();
    if (!zone) return null;
    const opacity = this.zoneManager.cycleOpacity(zone.id);
    this._recordHistory("구역 투명도");
    this._syncObjects();
    this._touchScene();
    this._status(`${zone.label} 투명도 ${Math.round(opacity * 100)}% — 뒤를 가리지 않게 조절할 수 있습니다.`);
    this._emitState();
    return opacity;
  }

  /** 잠금은 편집을 막는 보호 장치라 잠긴 상태에서도 풀 수 있다 */
  toggleSelectedZoneLock() {
    const zone = this.zoneManager.get(this.zoneManager.selectedId);
    if (!zone) {
      this._status("먼저 구역을 탭해서 선택해 주세요.");
      return null;
    }
    const locked = this.zoneManager.toggleLock(zone.id);
    this._recordHistory(locked ? "구역 잠금" : "구역 잠금 해제");
    this._syncObjects();
    this._touchScene();
    this._status(
      locked
        ? `${zone.label} 잠금 — 탭 선택은 되지만 크기·회전·삭제는 잠금을 풀어야 합니다.`
        : `${zone.label} 잠금을 풀었습니다 — 다시 편집할 수 있습니다.`
    );
    this._emitState();
    return locked;
  }

  renameSelectedZone(name) {
    const zone = this.zoneManager.get(this.zoneManager.selectedId);
    if (!zone) return null;
    const label = this.zoneManager.setName(zone.id, name);
    if (!label) {
      this._status("구역 이름을 비울 수 없습니다 — 한 글자 이상 적어 주세요.");
      return null;
    }
    this._touchScene();
    this._syncObjects();
    this._status(`구역 이름을 “${label}”로 바꿨습니다.`);
    this._emitState();
    return label;
  }

  /** 구역 면 그리기 모드를 켜고/끈다 */
  toggleZoneSnapPaint(force = null) {
    const next = force === null ? this.drawMode !== DRAW_MODES.ZONE_SNAP : Boolean(force);
    if (next) {
      if (this.editMode !== EDIT_MODES.PAINT) this.setEditMode(EDIT_MODES.PAINT);
      this.setDrawMode(DRAW_MODES.ZONE_SNAP);
    } else if (this.drawMode === DRAW_MODES.ZONE_SNAP) {
      this.setDrawMode(DRAW_MODES.PHONE_BRUSH);
    }
    this._emitState();
    return this.drawMode === DRAW_MODES.ZONE_SNAP;
  }

  resizeSelectedZone(axis, direction) {
    const selected = this._ensureZoneEditable("잠긴 구역은 크기를 바꿀 수 없습니다 — [잠금]을 먼저 풀어 주세요.");
    const selectedId = selected ? selected.id : null;
    if (!selectedId) {
      return { ok: false, reason: "noSelection" };
    }

    const step = ZONE_CONFIG.resizeStepMeters * (direction < 0 ? -1 : 1);
    const delta = axis === "height" ? [0, step, 0] : [step, 0, step];
    const result = this.zoneManager.resize(selectedId, delta);

    if (!result.ok) {
      this._flashWarning({
        zoneIds: [...result.blockedBy, selectedId].filter(Boolean),
        message: "크기를 키우면 다른 구역과 겹칩니다 — 이 방향으로는 더 키울 수 없습니다.",
      });
      return result;
    }

    this._recordHistory("구역 크기");
    this._syncObjects();
    this._touchScene();
    const zone = this.zoneManager.get(selectedId);
    this._status(
      `${zone.label} 크기 ${zone.size[0].toFixed(1)}×${zone.size[1].toFixed(1)}×${zone.size[2].toFixed(1)}m`
    );
    this._emitState();
    return result;
  }

  deleteSelectedZone() {
    if (!this._guard("edit", "zone.delete", { target: "selected" })) return false;
    const zone = this.zoneManager.get(this.zoneManager.selectedId);
    if (!zone) {
      this._status("먼저 구역을 탭해서 선택해 주세요.");
      return false;
    }
    if (this._isForeignZone(zone)) {
      this._status(`“${zone.label}”은(는) ${zone.owner} 님이 만든 구역입니다 — 삭제할 수 없습니다.`);
      return false;
    }
    if (zone.locked) {
      this._status("잠긴 구역은 삭제할 수 없습니다 — [잠금]을 먼저 풀어 주세요.");
      return false;
    }
    const selectedId = zone.id;
    const removed = this.zoneManager.remove(selectedId);
    // 구역을 지워도 개체는 남기고, 소속만 풀어 자유 배치로 되돌린다
    for (const entity of this.entityManager.entities) {
      if (entity.zoneId === selectedId) entity.zoneId = null;
    }
    if (removed) {
      this._pruneChains();
      this._recordHistory("구역 삭제", { action: "zone.delete", target: `${zone.id} ${zone.label}`, before: zone.label, after: "삭제" });
    }
    this._syncObjects();
    if (removed) this._touchScene();
    this._status(removed ? `${zone ? zone.label : "구역"}을(를) 삭제했습니다.` : "삭제할 구역이 없습니다.");
    this._emitState();
    return removed;
  }

  clearZones() {
    if (!this._guard("edit", "zone.clear", { target: "all" })) return;
    // 0.32.0 — 구역·개체 전체 삭제는 2단계 확인(3초 안에 두 번째 탭) — 운영자의 실수로 전부 날리지 않게
    const now = Date.now();
    const beforeClear = { zones: this.zoneManager.count(), entities: this.entityManager.count() };
    const hasContent = this.zoneManager.count() > 0 || this.entityManager.count() > 0;
    if (hasContent && !(this._pendingClearZonesUntil && now < this._pendingClearZonesUntil)) {
      this._pendingClearZonesUntil = now + UX_CONFIG.clearConfirmMs;
      this._status(
        `구역·개체 전체 삭제 — ${Math.round(UX_CONFIG.clearConfirmMs / 1000)}초 안에 한 번 더 누르면 모두 지워집니다.`
      );
      this._emitState();
      return { ok: false, reason: "confirm" };
    }
    this._pendingClearZonesUntil = 0;
    // 다른 작성자의 구역은 남긴다(0.21.0) — 내 구역·공용 구역만 지운다
    const foreignZones = this.zoneManager.list().filter((zone) => this._isForeignZone(zone));
    if (foreignZones.length > 0) {
      const foreignIds = new Set(foreignZones.map((zone) => zone.id));
      const keepZones = foreignZones.map((zone) => ({ ...zone }));
      const keepEntities = this.entityManager.list().filter((entity) => entity.zoneId && foreignIds.has(entity.zoneId));
      this.zoneManager.restore(keepZones);
      this.entityManager.restore(keepEntities);
      this._pruneChains();
      this._recordHistory("구역 전체 삭제(남의 구역 유지)");
      this._syncObjects();
      this._touchScene();
      this._status(`${foreignZones.length}곳은 다른 작성자의 구역이라 남기고, 내 구역만 지웠습니다.`);
      this._emitState();
      return;
    }
    this.zoneManager.removeAll();
    this.entityManager.removeAll();
    this._warningZoneIds = [];
    this._warningEntityIds = [];
    this._pendingPick = null;
    this._pickState = null;
    this._pruneChains();
    this._recordHistory("구역·개체 전체 삭제", { action: "zone.clear", target: "all", before: `구역 ${beforeClear.zones} · 개체 ${beforeClear.entities}`, after: "구역 0 · 개체 0" });
    this._syncObjects();
    this._touchScene();
    this._status("구역과 개체를 모두 지웠습니다.");
    this._emitState();
  }

  placeEntity(kind = ENTITY_CONFIG.KINDS.CUBE, { text = null, imageId = null, modelId = null } = {}) {
    if (!this.isRunning) return { ok: false, reason: "idle" };
    if (!this._guard("edit", "entity.place", { target: String(kind) })) return { ok: false, reason: "forbidden" };

    const isBanner = kind === ENTITY_CONFIG.KINDS.BANNER;
    const isSticker = kind === ENTITY_CONFIG.KINDS.STICKER;
    const isImage = kind === ENTITY_CONFIG.KINDS.IMAGE;
    const isModel = kind === ENTITY_CONFIG.KINDS.MODEL;
    const rawText = text !== null ? text : isBanner ? this.bannerText : isSticker ? this.stickerGlyph : null;
    const textSpec = isBanner || isSticker ? normalizeTextSpec(rawText, kind) : null;
    if ((isBanner || isSticker) && !textSpec) {
      this._status(isBanner ? "배너에 넣을 문구를 먼저 입력해 주세요." : "스티커 글자를 골라 주세요.");
      return { ok: false, reason: "noText" };
    }
    // 포스터·로고(0.20.0) — 지정한 이미지가 없으면 지금 고른 프리셋 자산을 장면에 붙인다
    let resolvedImageId = null;
    let imageAsset = null;
    if (isImage) {
      imageAsset = imageId ? findAsset(this.assets, imageId) : null;
      if (!imageAsset) {
        imageAsset = this._ensurePresetAsset(this.selectedAssetPreset);
      }
      if (!imageAsset) {
        this._status("이미지 자산을 준비하지 못했습니다 — 다시 시도해 주세요.");
        return { ok: false, reason: "noAsset" };
      }
      resolvedImageId = imageAsset.id;
    }

    // 3D 모델(0.23.0) — 지정한 모델이 없으면 지금 고른 프리셋 모델을 쓴다
    let resolvedModelId = null;
    let modelAsset = null;
    if (isModel) {
      modelAsset = modelId ? findModel(this.models, modelId) : null;
      if (!modelAsset) {
        const presetId = this.selectedModelPreset;
        const existing = (this.models || []).find((model) => model.format === "preset" && model.presetId === presetId);
        const presetMeta = MODEL_CONFIG.presets.find((preset) => preset.id === presetId) || MODEL_CONFIG.presets[0];
        const prepared =
          existing ||
          normalizeModel(
            { id: nextModelId(this.models, `preset_${presetMeta.id}`), name: presetMeta.name, format: "preset", presetId: presetMeta.id },
            { index: this.models.length }
          );
        if (prepared) this.models = upsertModel(this.models, prepared);
        modelAsset = prepared ? findModel(this.models, prepared.id) || prepared : null;
      }
      if (!modelAsset) {
        this._status("3D 모델을 준비하지 못했습니다 — [모델 올리기]나 샘플 프리셋을 다시 골라 주세요.");
        return { ok: false, reason: "noModel" };
      }
      resolvedModelId = modelAsset.id;
    }

    const point = this._surfacePoint(this._pointerNdc);
    if (!point) return { ok: false, reason: "noPoint" };

    const baseSize = ENTITY_CONFIG.defaultSizes[kind] || ENTITY_CONFIG.defaultSizes.cube;
    const zone = this.zoneManager.findAtPoint([point.x, point.y, point.z], ZONE_CONFIG.floorOffsetMeters + 0.2);
    const zoneBox = zone ? this.zoneManager.box(zone.id) : null;
    const container = zoneBox ? shrinkBox(zoneBox, ENTITY_CONFIG.zoneMarginMeters) : null;

    const centerY = zoneBox
      ? zoneBox.min[1] + baseSize[1] / 2 + ENTITY_CONFIG.zoneMarginMeters
      : point.y + baseSize[1] / 2 + ENTITY_CONFIG.placeLiftMeters;

    const extraObstacles = container
      ? []
      : this.zoneManager.list().map((z) => ({ id: z.id, box: boxFromCenterSize(z.center, z.size) }));

    // 회전 구역 안에 놓을 때는 축정렬 박스가 아니라 구역 로컬 프레임으로 중심을 접는다(0.13.0)
    let desiredCenter = [point.x, centerY, point.z];
    if (zone && this.zoneManager.isRotated(zone.id)) {
      desiredCenter = this.zoneManager.clampCenter(zone.id, desiredCenter, baseSize, ENTITY_CONFIG.zoneMarginMeters);
    }
    // 격자 스냅(0.16.0) — 손으로 놓아도 딱 맞게
    desiredCenter = [this._snapValue(desiredCenter[0]), desiredCenter[1], this._snapValue(desiredCenter[2])];

    const result = this.entityManager.place({
      kind,
      center: desiredCenter,
      zoneId: zone ? zone.id : null,
      container,
      extraObstacles,
      text: textSpec,
      imageId: resolvedImageId,
      modelId: resolvedModelId,
    });

    if (!result.ok) {
      this._flashWarning({
        entityIds: result.blockedBy,
        zoneIds: result.reason === "tooLarge" && zone ? [zone.id] : [],
        message:
          result.reason === "tooLarge"
            ? "구역보다 개체가 큽니다 — 구역을 탭해 [높게]/[넓게]로 키운 뒤 다시 놓아 주세요."
            : "다른 개체와 겹칩니다 — 겹치지 않는 자리에 놓아 주세요.",
      });
      return result;
    }

    this._recordHistory("개체 배치", {
      action: "entity.place",
      target: `${result.entity.id} ${ENTITY_CONFIG.labels[kind] || kind}`,
      before: "없음",
      after: `${ENTITY_CONFIG.labels[kind] || kind} @ ${result.entity.center.map((v) => v.toFixed(2)).join(", ")}`,
    });
    this._syncObjects();
    this._touchScene();
    this._status(
      isModel && modelAsset
        ? `3D 모델 “${modelAsset.name}” 배치 — 꾹 누르면 기즈모로 위치·회전·크기를 바로 다듬을 수 있습니다.`
        : isImage && imageAsset
          ? `포스터 “${imageAsset.name}” 배치 — 탭해서 선택하면 다른 프리셋으로 바꾸거나 크기·이동을 지정할 수 있습니다.`
          : textSpec
            ? `${isBanner ? "배너" : "스티커"} “${textSpec.content}” 배치 — 탭해서 선택하면 문구·색을 바꿀 수 있습니다.`
            : `${ENTITY_CONFIG.labels[kind] || "개체"} 배치 — 탭해서 선택하면 크기·이동을 지정할 수 있습니다.`
    );
    this._emitState();
    return result;
  }

  // ===================== 이미지 포스터·로고 자산 (0.20.0) =====================

  /** 프리셋 자산을 확보한다 — 이미 있으면 그대로, 없으면 SVG 데이터를 만들어 장면에 담는다 */
  _ensurePresetAsset(presetId) {
    const meta = ASSET_CONFIG.presets.find((p) => p.id === presetId) || ASSET_CONFIG.presets[0];
    const existing = findAsset(this.assets, `preset_${meta.id}`);
    if (existing) return existing;
    const built = presetAsset(meta.id);
    if (!built) return null;
    this.assets = upsertAsset(this.assets, built);
    return findAsset(this.assets, built.id);
  }

  /** 프리셋 칩 — 선택한 개체가 포스터면 그 포스터를 바꾸고, 아니면 새 포스터를 놓는다 */
  applyAssetPreset(presetId) {
    const meta = ASSET_CONFIG.presets.find((p) => p.id === presetId);
    if (!meta) return null;
    this.selectedAssetPreset = meta.id;
    const asset = this._ensurePresetAsset(meta.id);
    if (!asset) return null;
    const selected = this.entityManager.get(this.entityManager.selectedId);
    if (selected && selected.kind === ENTITY_CONFIG.KINDS.IMAGE) {
      if (!this._ensureEntityEditable(selected)) return { ok: false, reason: "foreignZone" };
      this.entityManager.setImage(selected.id, asset.id);
      this._recordHistory("포스터 변경");
      this._syncObjects();
      this._touchScene();
      this._status(`포스터를 “${asset.name}”(으)로 바꿨습니다.`);
      this._emitState();
      return { ok: true, asset, replaced: true };
    }
    if (!this.isRunning) {
      this._emitState();
      this._status(`“${asset.name}” 프리셋을 골랐습니다 — 미리보기나 AR을 시작한 뒤 누르면 포스터로 배치됩니다.`);
      return { ok: false, reason: "idle", asset };
    }
    const placed = this.placeEntity(ENTITY_CONFIG.KINDS.IMAGE, { imageId: asset.id });
    return placed.ok ? { ok: true, asset, entity: placed.entity } : placed;
  }

  /** data URL 로 이미지 자산을 추가한다 — 선택한 개체가 포스터면 바꾸고, 아니면 새로 놓는다 */
  applyImageDataUrl({ dataUrl, name = "업로드 이미지", width = ASSET_CONFIG.defaultWidth, height = ASSET_CONFIG.defaultHeight } = {}) {
    const raw = {
      id: nextAssetId(this.assets, "img"),
      name,
      dataUrl,
      width,
      height,
      kind: "upload",
    };
    const asset = normalizeAsset(raw, { index: this.assets.length });
    if (!asset) {
      this._status("이미지를 받지 못했습니다 — PNG/JPG/WebP/GIF/SVG 파일을 600KB 이하로 올려 주세요.");
      return { ok: false, reason: "invalid" };
    }
    this.assets = upsertAsset(this.assets, asset);
    const stored = findAsset(this.assets, asset.id) || asset;
    const selected = this.entityManager.get(this.entityManager.selectedId);
    if (selected && selected.kind === ENTITY_CONFIG.KINDS.IMAGE) {
      this.entityManager.setImage(selected.id, stored.id);
      this._recordHistory("포스터 변경");
      this._syncObjects();
      this._touchScene();
      this._status(`포스터를 업로드한 “${stored.name}”(으)로 바꿨습니다.`);
      this._emitState();
      return { ok: true, asset: stored, replaced: true };
    }
    this._emitState();
    if (!this.isRunning) return { ok: true, asset: stored, placed: false };
    const placed = this.placeEntity(ENTITY_CONFIG.KINDS.IMAGE, { imageId: stored.id });
    return placed.ok ? { ok: true, asset: stored, entity: placed.entity, placed: true } : { ok: true, asset: stored, placed: false };
  }

  /** 로컬 이미지 파일 업로드 — 크기·형식을 확인하고 data URL 로 읽어 자산으로 만든다 */
  async importImageFile(file) {
    if (!file) return { ok: false, reason: "noFile" };
    const type = String(file.type || "").toLowerCase();
    const name = String(file.name || "업로드 이미지").replace(/\.[^.]+$/, "").slice(0, ASSET_CONFIG.nameMaxLength);
    if (type && !ASSET_CONFIG.allowedMime.includes(type)) {
      this._status(`지원하지 않는 이미지 형식(${type})입니다 — PNG/JPG/WebP/GIF/SVG를 올려 주세요.`);
      return { ok: false, reason: "type" };
    }
    if (Number(file.size) > ASSET_CONFIG.maxFileBytes) {
      this._status(`이미지가 너무 큽니다(${Math.round(Number(file.size) / 1024)}KB) — ${Math.round(ASSET_CONFIG.maxFileBytes / 1000)}KB 이하로 줄여 올려 주세요.`);
      return { ok: false, reason: "tooLarge" };
    }
    try {
      let dataUrl = "";
      const mime = type || "image/png";
      if (typeof FileReader !== "undefined") {
        dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
          reader.onerror = () => reject(new Error("read"));
          reader.readAsDataURL(file);
        });
      } else if (typeof file.arrayBuffer === "function") {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
        const base64 = typeof btoa === "function" ? btoa(binary) : typeof Buffer !== "undefined" ? Buffer.from(bytes).toString("base64") : "";
        dataUrl = `data:${mime};base64,${base64}`;
      }
      if (!dataUrl) {
        this._status("이미지를 읽지 못했습니다 — 다시 시도해 주세요.");
        return { ok: false, reason: "read" };
      }
      return this.applyImageDataUrl({ dataUrl, name });
    } catch (_) {
      this._status("이미지를 읽지 못했습니다 — 다시 시도해 주세요.");
      return { ok: false, reason: "read" };
    }
  }

  /** 선택한 배너·스티커의 문구 바꾸기 (0.14.0) */
  setSelectedEntityText(text) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("먼저 문구를 바꿀 배너나 스티커를 탭해 선택해 주세요.");
      return null;
    }
    if (!this._ensureEntityEditable(entity)) return null;
    if (entity.kind !== ENTITY_CONFIG.KINDS.BANNER && entity.kind !== ENTITY_CONFIG.KINDS.STICKER) {
      this.bannerText = String(text || "").slice(0, TEXT_CONFIG.maxLength) || this.bannerText;
      this._status("배너·스티커를 골라야 문구를 바꿀 수 있습니다 — 지금 입력한 문구는 다음 배너에 쓰입니다.");
      return null;
    }
    const spec = this.entityManager.setText(entity.id, text);
    if (!spec) {
      this._status("문구를 비울 수 없습니다 — 한 글자 이상 입력해 주세요.");
      return null;
    }
    if (entity.kind === ENTITY_CONFIG.KINDS.BANNER) this.bannerText = spec.content;
    else this.stickerGlyph = spec.content;
    this._recordHistory("문구 변경");
    this._syncObjects();
    this._touchScene();
    this._status(`문구를 “${spec.content}”(으)로 바꿨습니다.`);
    this._emitState();
    return spec;
  }

  /** 선택한 배너·스티커의 글자 색 순환 */
  cycleSelectedEntityTextColor() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity || !entity.text) {
      this._status("먼저 문구가 있는 배너·스티커를 탭해 선택해 주세요.");
      return null;
    }
    if (!this._ensureEntityEditable(entity)) return null;
    const next = cycleTextColor(entity.text.color);
    entity.text = { ...entity.text, color: next };
    this._recordHistory("문구 색");
    this._syncObjects();
    this._touchScene();
    this._status(`글자 색을 ${next} 로 바꿨습니다.`);
    this._emitState();
    return next;
  }

  /** 스티커 글자 고르기 — 누르면 그 글자로 스티커를 바로 놓는다 */
  placeSticker(glyph) {
    const normalized = normalizeTextSpec(glyph, ENTITY_CONFIG.KINDS.STICKER);
    if (!normalized) return { ok: false, reason: "invalidGlyph" };
    this.stickerGlyph = normalized.content;
    return this.placeEntity(ENTITY_CONFIG.KINDS.STICKER, { text: normalized.content });
  }

  /** 다음 배너에 쓸 문구 기억(HUD 입력) */
  setBannerDraft(text) {
    const normalized = normalizeTextSpec(text, ENTITY_CONFIG.KINDS.BANNER);
    if (!normalized) return null;
    this.bannerText = normalized.content;
    this._emitState();
    return this.bannerText;
  }

  /** 선택 개체 보이기/숨기기 — 연쇄 규칙과 같은 상태를 손으로도 바꿀 수 있게 */
  toggleSelectedEntityHidden() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) return null;
    if (!this._ensureEntityEditable(entity)) return null;
    const hidden = this.entityManager.toggleHidden(entity.id);
    this._recordHistory(hidden ? "개체 숨김" : "개체 보이기");
    this._syncObjects();
    this._touchScene();
    this._status(hidden ? "개체를 숨겼습니다(삭제 아님)." : "개체를 다시 보입니다.");
    this._emitState();
    return hidden;
  }

  // ===================== 원탭 템플릿 · 목록 · 정렬 (0.16.0) =====================

  /** 템플릿을 지금 자리에 연다. 내용이 있으면 3초 안에 한 번 더 눌러 확인한다 */
  applyTemplate(templateId, { force = false } = {}) {
    if (!this._guard("edit", "template.apply", { target: String(templateId) })) return { ok: false, reason: "forbidden" };
    if (!this.isRunning) {
      this._status("미리보기나 AR을 시작한 뒤 템플릿을 열 수 있습니다.");
      return { ok: false, reason: "idle" };
    }
    if (!TEMPLATE_IDS.includes(templateId)) return { ok: false, reason: "unknown" };
    const now = Date.now();
    if (this._hasSceneContent() && !force) {
      const armed = this._pendingTemplate;
      if (!armed || armed.id !== templateId || now > armed.until) {
        this._pendingTemplate = { id: templateId, until: now + UX_CONFIG.clearConfirmMs };
        const name = (TEMPLATE_CONFIG.list.find((t) => t.id === templateId) || {}).name || templateId;
        this._status(`${name} 템플릿을 열면 지금 장면이 바뀝니다 — ${Math.round(UX_CONFIG.clearConfirmMs / 1000)}초 안에 한 번 더 누르면 적용합니다.`);
        this._emitState();
        return { ok: false, reason: "confirm" };
      }
    }
    this._pendingTemplate = null;

    const point = this._surfacePoint(this._pointerNdc);
    const origin = {
      position: point ? [point.x, point.y, point.z] : [...this.anchorManager.origin.position],
      rotationY: this.anchorManager.origin.rotationY || 0,
    };
    const scene = buildTemplateScene(templateId, {
      projectId: `${this._projectId || "proj"}_tpl_${templateId}`,
      revision: 1,
    });
    if (!scene) return { ok: false, reason: "unknown" };
    scene.anchor.localOrigin = origin;

    const result = this.importSceneFromJson(JSON.stringify(scene));
    if (!result.ok) return { ok: false, reason: "import", error: result.error };
    this._audit("template.apply", { target: templateId, before: "이전 장면", after: `구역 ${this.zoneManager.count()} · 개체 ${this.entityManager.count()} · 연쇄 ${this.chains.length}` });
    this.sceneTemplate = templateId;
    this.gridSnap = false;
    this._touchScene();
    const name = (TEMPLATE_CONFIG.list.find((t) => t.id === templateId) || {}).name || templateId;
    this._status(
      `${name} 템플릿을 열었습니다 — 구역 ${this.zoneManager.count()} · 개체 ${this.entityManager.count()} · 연쇄 ${this.chains.length}. 미리보기에서 걸어 들어가 보세요.`
    );
    this._emitState();
    return { ok: true, scene: result.scene };
  }

  /** 템플릿을 열고 바로 미리보기까지 시작 — 처음 연 사람이 1번에 경험한다 */
  startWithTemplate(templateId) {
    if (!this.isRunning) this.startPreview();
    return this.applyTemplate(templateId, { force: true });
  }

  /** 격자 스냅 — 좌표를 10cm 격자에 맞춘다 */
  setGridSnap(on = null) {
    this.gridSnap = on === null ? !this.gridSnap : Boolean(on);
    this._touchScene();
    this._status(this.gridSnap ? `격자 스냅 켜짐 — 좌표를 ${GRID_CONFIG.stepMeters * 100}cm 격자에 맞춥니다.` : "격자 스냅을 껐습니다.");
    this._emitState();
    return this.gridSnap;
  }

  _snapValue(value) {
    if (!this.gridSnap) return value;
    return Math.round(value / GRID_CONFIG.stepMeters) * GRID_CONFIG.stepMeters;
  }

  /** 선택 개체 복제 — 옆으로 살짝 띄워 충돌 없이 놓는다 */
  duplicateSelectedEntity({ offset = 0.3 } = {}) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("먼저 복제할 개체를 탭해서 선택해 주세요.");
      return null;
    }
    if (!this._ensureEntityEditable(entity)) return null;
    const zone = entity.zoneId ? this.zoneManager.get(entity.zoneId) : null;
    const step = Math.max(GRID_CONFIG.stepMeters, Number(offset) || 0.3);
    const attempts = [
      [entity.center[0] + step, entity.center[1], entity.center[2]],
      [entity.center[0] - step, entity.center[1], entity.center[2]],
      [entity.center[0], entity.center[1], entity.center[2] + step],
      [entity.center[0], entity.center[1], entity.center[2] - step],
    ];
    for (const center of attempts) {
      const desired = zone ? this.zoneManager.clampCenter(zone.id, center, entity.size, ENTITY_CONFIG.zoneMarginMeters) : center;
      const result = this.entityManager.place({
        kind: entity.kind,
        center: desired,
        size: [...entity.size],
        zoneId: entity.zoneId || null,
        container: zone ? this.zoneManager.box(zone.id) : null,
        extraObstacles: zone ? [] : this._extraObstaclesFor(entity),
        text: entity.text ? { ...entity.text } : null,
        rotationY: entity.pose ? entity.pose.rotationY : 0,
        imageId: entity.imageId || null,
        category: entity.category || null,
      });
      if (!result.ok) continue;
      const copy = result.entity;
      if (entity.motion) {
        this.entityManager.setMotion(copy.id, JSON.parse(JSON.stringify(entity.motion)));
        this.entityManager.setMotionPlaying(copy.id, entity.motionPlaying);
      }
      if (entity.trigger) this.entityManager.setTrigger(copy.id, { ...entity.trigger });
      if (entity.motionPolicy) this.entityManager.setMotionPolicy(copy.id, entity.motionPolicy);
      this.entityManager.setHidden(copy.id, entity.hidden);
      this._recordHistory("개체 복제");
      this._syncObjects();
      this._touchScene();
      this._status(`${ENTITY_CONFIG.labels[entity.kind] || "개체"}를 복제했습니다 — 탭해서 옮기거나 문구를 바꾸세요.`);
      this._emitState();
      return copy;
    }
    this._status("복제할 자리가 없습니다 — 주변을 비우거나 격자 간격을 줄여 보세요.");
    return null;
  }

  /** 선택 개체를 소속 구역(없으면 장면 중심)의 축에 맞춘다 — axis: 'x' | 'z' | 'center' */
  alignSelectedEntity(axis = "center") {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("먼저 정렬할 개체를 탭해서 선택해 주세요.");
      return null;
    }
    const zone = entity.zoneId ? this.zoneManager.get(entity.zoneId) : null;
    const anchor = zone ? zone.center : [0, entity.center[1], 0];
    const next = [...entity.center];
    if (axis === "x" || axis === "center") next[0] = anchor[0];
    if (axis === "z" || axis === "center") next[2] = anchor[2];
    const desired = zone
      ? this.zoneManager.clampCenter(zone.id, next, entity.size, ENTITY_CONFIG.zoneMarginMeters)
      : next;
    const result = this.entityManager.moveTo(entity.id, desired, {
      container: zone ? this.zoneManager.box(zone.id) : null,
      extraObstacles: zone ? [] : this._extraObstaclesFor(entity),
    });
    if (!result.ok) {
      this._flashWarning({ entityIds: result.blockedBy, message: "정렬하려는 자리에 다른 개체가 있습니다 — 먼저 치워 주세요." });
      return null;
    }
    this._recordHistory("개체 정렬");
    this._syncObjects();
    this._touchScene();
    this._status(
      `${ENTITY_CONFIG.labels[entity.kind] || "개체"}를 ${zone ? zone.label : "장면 중심"} 기준으로 ${axis === "center" ? "가운데" : axis.toUpperCase()} 축에 맞췄습니다.`
    );
    this._emitState();
    return result.entity;
  }

  /** 선택 개체를 격자 한 칸씩 옮긴다 (dx, dz 는 칸 수) */
  nudgeSelectedEntity(dx = 0, dz = 0) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) return null;
    const step = GRID_CONFIG.stepMeters;
    const target = [
      entity.center[0] + Number(dx) * step,
      entity.center[1],
      entity.center[2] + Number(dz) * step,
    ];
    const zone = entity.zoneId ? this.zoneManager.get(entity.zoneId) : null;
    const desired = zone ? this.zoneManager.clampCenter(zone.id, target, entity.size, ENTITY_CONFIG.zoneMarginMeters) : target;
    const result = this.entityManager.moveTo(entity.id, desired, {
      container: zone ? this.zoneManager.box(zone.id) : null,
      extraObstacles: zone ? [] : this._extraObstaclesFor(entity),
    });
    if (!result.ok) {
      this._status("그 방향으로는 옮길 수 없습니다 — 다른 개체나 구역 끝에 닿았습니다.");
      return null;
    }
    this._syncObjects();
    this._touchScene();
    this._emitState();
    return result.entity;
  }

  // ===================== 0.43.0 — 선택 개체 정밀 이동(방향키 D-pad) =====================

  /** 방향키 보폭 선택(0.05·0.15·0.5m) — 허용되지 않은 값은 기본 보폭으로 돌아간다 */
  setNudgeStep(meters = null) {
    const next = normalizeNudgeStep(meters);
    this.nudgeStepMeters = next;
    this._emitState();
    this._status(`이동 보폭 ${nudgeStepLabel(next)} — 방향키 한 번에 ${next}m 씩 옵깁니다.`);
    return next;
  }

  /** 지금 카메라가 바라보는 수평 기준(전방·오른쪽) — 위·아래만 보거나 카메라가 없으면 기본 -Z */
  _nudgeCameraBasis() {
    const camera = this.sceneManager.camera;
    let forward = { x: 0, z: -1 };
    if (camera) {
      camera.updateMatrixWorld();
      const direction = new THREE.Vector3();
      camera.getWorldDirection(direction);
      forward = { x: direction.x, z: direction.z };
    }
    return cameraHeadingBasis(forward);
  }

  /**
   * 방향키로 선택 개체를 옮길 수 있는지 — 한 곳에서 판단한다.
   * 일반 사용자 뷰(viewer)·세션 미실행·선택 없음·권한(can('edit'))·남의 구역 소유권 순으로 막고 까닭을 돌려준다.
   */
  _nudgeAvailability(entity) {
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      return { enabled: false, code: "viewer", reason: "일반 사용자 뷰에서는 개체를 옮길 수 없습니다." };
    }
    if (!this.isRunning) {
      return { enabled: false, code: "idle", reason: "미리보기나 AR을 시작하면 방향키로 개체를 옮길 수 있습니다." };
    }
    if (!entity) {
      return { enabled: false, code: "noSelection", reason: "개체를 선택하면 방향키가 나타납니다." };
    }
    const verdict = this.canAction("edit");
    if (!verdict || !verdict.allowed) {
      return { enabled: false, code: "forbidden", reason: (verdict && verdict.message) || "이 작업 권한이 없습니다." };
    }
    const zone = entity.zoneId ? this.zoneManager.get(entity.zoneId) : null;
    if (this._isForeignZone(zone)) {
      return { enabled: false, code: "foreign", reason: `${zone.owner} 님의 구역 “${zone.label}” 안 개체는 옮길 수 없습니다.` };
    }
    return { enabled: true, code: "ok", reason: "" };
  }

  /** HUD 방향키 패드가 쓰는 상태 — 보폭·사용 가능 여부·막힌 까닭 */
  _nudgeInfo(entity = null) {
    const target = entity === null ? this.entityManager.get(this.entityManager.selectedId) : entity;
    const avail = this._nudgeAvailability(target);
    return { step: this.nudgeStepMeters, enabled: avail.enabled, code: avail.code, reason: avail.reason };
  }

  /** 방향키를 꾹 누르는 동안의 연속 이동을 한 단계의 이력으로 묶는다(누를 때 시작) */
  beginNudgeBurst() {
    this._nudgeBurst = { active: true, changed: false };
    return true;
  }

  /** 방향키에서 손을 뗐을 때 — 버스트 안에 실제로 움직였으면 그제서야 한 단계로 기록한다 */
  endNudgeBurst() {
    const burst = this._nudgeBurst || { active: false, changed: false };
    this._nudgeBurst = { active: false, changed: false };
    if (burst.changed) {
      this._recordHistory(NUDGE_CONFIG.historyLabel);
      return { ok: true, recorded: true };
    }
    return { ok: true, recorded: false };
  }

  /**
   * 0.43.0 — 선택 개체를 방향키로 옮긴다.
   * direction: forward|back|left|right (카메라 수평 기준) · up|down (Y축)
   * 충돌·구역 클램프·소유권·권한은 기존 이동 경로(moveTo + resolvePlacement)를 그대로 거친다.
   */
  nudgeSelectedEntityDirection(direction, { step = null } = {}) {
    if (!isNudgeDirection(direction)) return { ok: false, reason: "direction" };
    const entity = this.entityManager.get(this.entityManager.selectedId);
    const avail = this._nudgeAvailability(entity);
    if (!avail.enabled) {
      this._status(avail.reason);
      if (avail.code === "forbidden" && entity) {
        // 권한 거부는 감사에 남긴다 — 거부 기록이 다시 상태 갱신을 부르지 않도록 한 번만 쓴다
        const verdict = this.canAction("edit");
        this._audit("entity.nudge", {
          target: entity.id,
          result: "denied",
          detail: (verdict && verdict.message) || avail.reason,
        });
        this._emitStateOnly();
      }
      return { ok: false, reason: avail.code };
    }

    const meters = normalizeNudgeStep(step === null || step === undefined ? this.nudgeStepMeters : step);
    const delta = nudgeDelta(direction, this._nudgeCameraBasis(), meters);
    if (!delta) return { ok: false, reason: "direction" };

    const before = [...entity.center];
    const target = applyNudgeDelta(before, delta);
    const zone = entity.zoneId ? this.zoneManager.get(entity.zoneId) : null;
    const desired = zone
      ? this.zoneManager.clampCenter(zone.id, target, entity.size, ENTITY_CONFIG.zoneMarginMeters)
      : target;
    const result = this.entityManager.moveTo(entity.id, desired, {
      container: this._zoneContainerFor(entity),
      extraObstacles: this._extraObstaclesFor(entity),
    });
    if (!result.ok) {
      this._flashWarning({
        entityIds: result.blockedBy,
        message:
          result.reason === "tooLarge"
            ? "개체가 구역보다 커서 옮길 수 없습니다."
            : "그 방향으로는 더 못 갑니다 — 다른 개체나 구역 끝에 닿았습니다.",
      });
      return { ok: false, reason: "blocked", blockedBy: result.blockedBy || [] };
    }

    const after = result.entity.center;
    const moved = Math.hypot(after[0] - before[0], after[1] - before[1], after[2] - before[2]);
    if (moved < 1e-5) {
      this._status("그 방향으로는 더 못 갑니다 — 구역 끝에 닿았습니다.");
      return { ok: false, reason: "clamped" };
    }

    this._syncObjects();
    this._touchScene();
    if (this._nudgeBurst.active) this._nudgeBurst.changed = true;
    else this._recordHistory(NUDGE_CONFIG.historyLabel);
    this._status(
      `${ENTITY_CONFIG.labels[entity.kind] || "개체"} ${nudgeDirectionLabel(direction)} ${meters}m — 위치 (${after[0].toFixed(2)}, ${after[1].toFixed(2)}, ${after[2].toFixed(2)})`
    );
    this._emitState();
    return { ok: true, entity: result.entity, center: [...after], step: meters };
  }

  /** 아웃라이너(목록)에서 항목 선택 */
  selectFromOutliner(kind, id) {
    if (kind === "zone") {
      if (!this.zoneManager.get(id)) return null;
      this.zoneManager.select(id);
      this.entityManager.select(null);
      if (this.editMode !== EDIT_MODES.ZONE) this.setEditMode(EDIT_MODES.ZONE);
      const zone = this.zoneManager.get(id);
      this._syncObjects();
      this._status(`${zone.label} 선택 — 회전·색·잠금·연쇄를 다룰 수 있습니다.`);
      this._emitState();
      return zone;
    }
    if (kind === "entity") {
      if (!this.entityManager.get(id)) return null;
      this.entityManager.select(id);
      this.zoneManager.select(null);
      if (this.editMode !== EDIT_MODES.ENTITY) this.setEditMode(EDIT_MODES.ENTITY);
      const entity = this.entityManager.get(id);
      this._syncObjects();
      this._status(
        `${ENTITY_CONFIG.labels[entity.kind] || "개체"} 선택 — 이동·문구·연쇄를 다룰 수 있습니다.`
      );
      this._emitState();
      return entity;
    }
    return null;
  }

  scaleSelectedEntity(factor) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("먼저 개체를 탭해서 선택해 주세요.");
      return { ok: false, reason: "noSelection" };
    }
    if (!this._ensureEntityEditable(entity)) return { ok: false, reason: "foreignZone" };

    const result = this.entityManager.scale(entity.id, factor, {
      container: this._zoneContainerFor(entity),
      extraObstacles: this._extraObstaclesFor(entity),
    });

    if (!result.ok) {
      this._flashWarning({
        entityIds: result.blockedBy,
        message:
          result.reason === "tooLarge"
            ? "구역을 벗어날 만큼 커집니다 — 구역을 키운 뒤 다시 시도해 주세요."
            : "다른 개체와 겹칩니다 — 더 키울 수 없습니다.",
      });
      return result;
    }

    this._recordHistory("개체 크기");
    this._syncObjects();
    this._touchScene();
    this._status(
      `크기 ${result.entity.size[0].toFixed(2)}×${result.entity.size[1].toFixed(2)}×${result.entity.size[2].toFixed(2)}m`
    );
    this._emitState();
    return result;
  }

  deleteSelectedEntity() {
    if (!this._guard("edit", "entity.delete", { target: "selected" })) return false;
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("먼저 개체를 탭해서 선택해 주세요.");
      return false;
    }
    if (!this._ensureEntityEditable(entity)) return false;
    const removed = this.entityManager.remove(entity.id);
    if (removed) {
      this._pruneChains();
      if (this._strokeSelection) this._strokeSelection = null;
      this._recordHistory("개체 삭제", { action: "entity.delete", target: `${entity.id} ${this._entityLabel(entity)}`, before: this._entityLabel(entity), after: "삭제" });
    }
    this._syncObjects();
    if (removed) this._touchScene();
    this._status("개체를 삭제했습니다.");
    this._emitState();
    return removed;
  }

  startMotion(type) {
    if (!this.isRunning) return false;
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("먼저 이동시킬 개체를 탭해서 선택해 주세요.");
      return false;
    }

    if (type === MOTION_TYPES.WAYPOINTS || type === "pointToPoint") {
      this._pendingPick = "motionA";
      this._pickState = { type: MOTION_TYPES.WAYPOINTS, a: null };
      this._status("왕복 이동 — 시작점을 화면에서 탭하세요 (구역 안으로 자동 제한됩니다).");
    } else if (type === MOTION_TYPES.WALL_FOLLOW) {
      this._pendingPick = "wall";
      this._pickState = { type };
      this._status("벽면 따라가기 — 벽으로 쓸 지점을 탭하세요. 개체가 그 벽 앞에서 좌우/상하로 움직입니다.");
    } else if (type === MOTION_TYPES.SPIRAL) {
      this._pendingPick = "spiral";
      this._pickState = { type };
      this._status("기둥 휘감기 — 기둥 개체나 중심으로 쓸 지점을 탭하세요. 개체가 나선으로 오르내립니다.");
    } else {
      return false;
    }

    this._emitState();
    return true;
  }

  /** 자유 경유지 경로 — 탭할 때마다 경유지가 쌓이고 [경로 완성]으로 닫는다 */
  startRoute() {
    if (!this.isRunning) return false;
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("먼저 이동시킬 개체를 탭해서 선택해 주세요.");
      return false;
    }
    this._pendingPick = "route";
    this._pickState = { type: MOTION_TYPES.WAYPOINTS };
    this._routePoints = [];
    this._status("경유지 경로 — 지나갈 지점을 차례대로 탭하세요. 2개 이상이면 [경로 완성]으로 닫을 수 있습니다.");
    this._emitState();
    return true;
  }

  finishRoute() {
    if (this._pendingPick !== "route") return false;
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._pendingPick = null;
      this._pickState = null;
      this._routePoints = [];
      this._emitState();
      return false;
    }
    if (this._routePoints.length < 2) {
      this._status("경유지가 2개 이상이어야 경로를 만들 수 있습니다 — 지점을 더 탭해 주세요.");
      return false;
    }
    const path = createWaypointPath({
      points: this._routePoints,
      mode: this._routeMode,
      curve: this._routeCurve,
    });
    this._routePoints = [];
    this._pendingPick = null;
    this._pickState = null;
    const rig = this._applyMotionToRig(
      entity,
      (prev) =>
        createMotionRig({
          path,
          layers: prev ? prev.layers : [],
          speedScale: prev ? prev.speedScale : 1,
        }),
      "경유지 경로 시작"
    );
    this._status(`경유지 경로 시작 — ${describeMotion(rig)}`);
    return true;
  }

  /** 순환(loop) ↔ 왕복(pingpong) */
  toggleRouteLoop() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    const current = entity && entity.motion && entity.motion.path ? entity.motion.path : null;
    const nextMode =
      current && current.kind === MOTION_TYPES.WAYPOINTS
        ? current.mode === MOTION_CONFIG.MODES.LOOP
          ? MOTION_CONFIG.MODES.PINGPONG
          : MOTION_CONFIG.MODES.LOOP
        : this._routeMode === MOTION_CONFIG.MODES.LOOP
          ? MOTION_CONFIG.MODES.PINGPONG
          : MOTION_CONFIG.MODES.LOOP;
    this._routeMode = nextMode;

    if (entity && current && current.kind === MOTION_TYPES.WAYPOINTS) {
      const path = createWaypointPath({
        points: current.points,
        mode: nextMode,
        curve: current.curve,
        speed: current.speed,
      });
      const rig = this._applyMotionToRig(
        entity,
        (prev) => createMotionRig({ path, layers: prev ? prev.layers : [], speedScale: prev ? prev.speedScale : 1 }),
        null
      );
      this._status(`경로 방식을 ${nextMode === MOTION_CONFIG.MODES.LOOP ? "순환" : "왕복"}(으)로 바꿨습니다 — ${describeMotion(rig)}`);
    } else {
      this._status(`새 경로 방식을 ${nextMode === MOTION_CONFIG.MODES.LOOP ? "순환" : "왕복"}(으)로 정했습니다.`);
      this._emitState();
    }
    return nextMode;
  }

  /** 곡선(스플라인) ↔ 직선 */
  toggleRouteCurve() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    const current = entity && entity.motion && entity.motion.path ? entity.motion.path : null;
    const nextCurve =
      current && current.curve
        ? current.curve === MOTION_CONFIG.CURVES.SPLINE
          ? MOTION_CONFIG.CURVES.LINEAR
          : MOTION_CONFIG.CURVES.SPLINE
        : this._routeCurve === MOTION_CONFIG.CURVES.SPLINE
          ? MOTION_CONFIG.CURVES.LINEAR
          : MOTION_CONFIG.CURVES.SPLINE;
    this._routeCurve = nextCurve;

    if (entity && current && current.kind === MOTION_TYPES.WAYPOINTS) {
      const path = createWaypointPath({
        points: current.points,
        mode: current.mode,
        curve: nextCurve,
        speed: current.speed,
      });
      const rig = this._applyMotionToRig(
        entity,
        (prev) => createMotionRig({ path, layers: prev ? prev.layers : [], speedScale: prev ? prev.speedScale : 1 }),
        null
      );
      this._status(`경로를 ${nextCurve === MOTION_CONFIG.CURVES.SPLINE ? "곡선" : "직선"}(으)로 바꿨습니다 — ${describeMotion(rig)}`);
    } else {
      this._status(`새 경로를 ${nextCurve === MOTION_CONFIG.CURVES.SPLINE ? "곡선" : "직선"}(으)로 정했습니다.`);
      this._emitState();
    }
    return nextCurve;
  }

  /** 동작/변형 레이어 켜고 끄기 — 경로는 그대로 두고 조합만 바뀐다 */
  toggleMotionLayer(kind) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("먼저 동작을 붙일 개체를 탭해서 선택해 주세요.");
      return null;
    }
    const before = entity.motion ? hasLayer(entity.motion, kind) : false;
    const rig = entity.motion ? entity.motion : createMotionRig({});
    if (!before && rig.layers.length >= MOTION_CONFIG.maxLayers) {
      this._status(`동작은 ${MOTION_CONFIG.maxLayers}개까지만 겹칠 수 있습니다 — 하나를 끄고 더해 보세요.`);
      return null;
    }
    const next = before ? removeLayerFromRig(rig, kind) : addLayerToRig(rig, kind);
    if (!next || (!next.path && next.layers.length === 0)) {
      this.entityManager.clearMotion(entity.id);
      this._recordHistory("동작 초기화");
      this._touchScene();
      this._status("동작을 모두 빼서 이동이 없는 상태로 돌아왔습니다.");
      this._syncObjects();
      this._emitState();
      return null;
    }
    const previousTime = entity.motionTime;
    this.entityManager.setMotion(entity.id, next);
    entity.motionTime = previousTime;
    this.entityManager.setMotionPlaying(entity.id, true);
    this._recordHistory("동작 레이어");
    this._touchScene();
    const label = MOTION_CONFIG.layerLabels[kind] || kind;
    this._status(`${label} ${before ? "끔" : "켬"} — ${describeMotion(next)}`);
    this._syncObjects();
    this._emitState();
    return next;
  }

  changeMotionSpeed(direction) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity || !entity.motion) {
      this._status("먼저 이동이 붙은 개체를 탭해서 선택해 주세요.");
      return null;
    }
    const step = MOTION_CONFIG.speedScaleStep * (Number(direction) < 0 ? -1 : 1);
    const rig = setSpeedScale(entity.motion, (entity.motion.speedScale || 1) + step);
    const previousTime = entity.motionTime;
    this.entityManager.setMotion(entity.id, rig);
    entity.motionTime = previousTime;
    this._touchScene();
    this._status(`속도를 ×${rig.speedScale.toFixed(2)}로 바꿨습니다 — ${describeMotion(rig)}`);
    this._emitState();
    return rig.speedScale;
  }

  clearSelectedMotion() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) return false;
    this.entityManager.clearMotion(entity.id);
    this._recordHistory("이동 초기화");
    this._syncObjects();
    this._touchScene();
    this._status("선택한 개체의 이동·동작을 모두 뺐습니다.");
    this._emitState();
    return true;
  }

  /** rig 를 갱신하고 상태·씬·HUD 를 한 번에 맞춘다 */
  _applyMotionToRig(entity, build, message) {
    const rig = build(entity.motion || null);
    this.entityManager.setMotion(entity.id, rig);
    this.entityManager.setMotionPlaying(entity.id, true);
    this._recordHistory("이동 규칙");
    this._touchScene();
    this._syncObjects();
    if (message) this._status(message);
    this._emitState();
    return rig;
  }

  // ===================== 기준점(GPS 2중 보정) =====================

  _cameraWorldPosition() {
    const camera = this.sceneManager.camera;
    if (!camera) return [0, 0, 0];
    camera.updateMatrixWorld();
    return [camera.position.x, camera.position.y, camera.position.z];
  }

  startGeo() {
    const status = this.geoManager.start();
    if (status === "unavailable") {
      this._status("이 브라우저에서는 GPS 를 쓸 수 없습니다 — [시뮬레이션]으로 보정 흐름을 보거나 수동 보정(X/Y/Z)을 쓰세요.");
    } else if (status === "denied") {
      this._status("위치 권한이 거부되었습니다 — 기존 구역·개체는 그대로 두고 수동 보정만 쓸 수 있습니다.");
    } else {
      this._status("GPS 위치를 받는 중입니다 — 바닥을 탭해 공간 기준을 정한 뒤 [기준점 잠금]을 눌러 주세요.");
    }
    this._emitState();
    return status;
  }

  stopGeo() {
    this.geoManager.stop();
    this.sceneManager.setGeoAnchor({ visible: false });
    this.sceneManager.setContentOffset([0, 0, 0]);
    // 0.42.0 — GPS 를 끄면 앵커 표본도 비운다(이전 fix 흔들림이 다음 보정 진단에 섞이지 않게)
    this._anchorSamples = [];
    this._anchorLastFixAt = 0;
    this._status("GPS 기준점을 껐습니다 — 로컬 구역 좌표로 계속 동작합니다.");
    this._emitState();
    return this.geoManager.status;
  }

  toggleGeoSimulation() {
    if (this.geoManager.status === "simulated") {
      this.geoManager.stop();
      this.sceneManager.setGeoAnchor({ visible: false });
      this._anchorSamples = [];
      this._anchorLastFixAt = 0;
      this._status("시뮬레이션을 껐습니다.");
      this._touchScene();
    } else {
      this._simReference = null;
      this.geoManager.startSimulation({ timeSeconds: 0 });
      this._simTime = 0;
      const point = this._surfacePoint(this._pointerNdc);
      const markerPosition = point ? [point.x, point.y, point.z] : null;
      this.geoManager.lockAnchor({ arPosition: this._cameraWorldPosition(), markerPosition });
      this._geoAccumulator = GEO_CONFIG.updateIntervalSeconds || 0.1; // 다음 프레임에 즉시 갱신
      this._status("시뮬레이션 기준점을 잡았습니다 — 실제 GPS 가 아니므로 표시되는 위치는 가상입니다.");
    }
    this._touchScene();
    this._emitState();
    return this.geoManager.status;
  }

  /** 지금 짚고 있는 바닥 지점을 공간 기준으로 잠근다 */
  lockGeoAnchor() {
    if (!this.geoManager.fix) {
      this._status("위치 값을 먼저 받아야 합니다 — [GPS 켜기] 또는 [시뮬레이션]을 눌러 주세요.");
      return null;
    }
    const point = this._surfacePoint(this._pointerNdc);
    const arPosition = this._cameraWorldPosition();
    const markerPosition = point ? [point.x, point.y, point.z] : null;
    const reference = this.geoManager.lockAnchor({ arPosition, markerPosition });
    if (!reference) return null;
    this._geoAccumulator = GEO_CONFIG.updateIntervalSeconds || 0.1; // 다음 프레임에 즉시 갱신
    this._touchScene();
    this._status(
      reference.altitudeUsed
        ? "기준점을 잠갔습니다 — GPS 보정과 로컬 구역 보정을 함께 씁니다."
        : "기준점을 잠갔습니다 — 고도 신뢰도가 낮아 높이는 로컬 기준(수동 Y)을 씁니다."
    );
    this._emitState();
    return reference;
  }

  recalibrateGeoAnchor() {
    const reference = this.geoManager.recalibrate(this._cameraWorldPosition());
    if (!reference) {
      this._status("재보정할 위치 값이 없습니다 — [GPS 켜기]를 먼저 눌러 주세요.");
      return null;
    }
    this.sceneManager.setContentOffset([0, 0, 0]);
    this._geoAccumulator = GEO_CONFIG.updateIntervalSeconds || 0.1; // 다음 프레임에 즉시 갱신
    this._status("기준점을 다시 잡았습니다 — 누적 보정을 0으로 되돌렸습니다.");
    this._emitState();
    return reference;
  }

  nudgeGeoAnchor(axis, sign) {
    const step = this.geoFineStep ? GEO_CONFIG.manualFineStepMeters : GEO_CONFIG.manualStepMeters;
    const delta = step * (Number(sign) < 0 ? -1 : 1);
    const offset = this.geoManager.nudge(axis, delta);
    this._applyGeoOffset();
    this._touchScene();
    this._status(
      `수동 보정 ${axis.toUpperCase()} ${delta > 0 ? "+" : "-"}${step}m — 현재 (${offset[0].toFixed(1)}, ${offset[1].toFixed(1)}, ${offset[2].toFixed(1)})`
    );
    this._emitState();
    return offset;
  }

  /** 0.33.0 — 수동 보정 스텝을 0.1m ↔ 0.05m로 전환 (현장 미세 정렬) */
  toggleGeoFineStep(force = null) {
    this.geoFineStep = force === null ? !this.geoFineStep : Boolean(force);
    this._emitState();
    const step = this.geoFineStep ? GEO_CONFIG.manualFineStepMeters : GEO_CONFIG.manualStepMeters;
    this._status(
      this.geoFineStep
        ? `미세 보정 켜짐 — 수동 보정이 한 번에 ${step}m씩 움직입니다.`
        : `수동 보정 ${step}m 스텝으로 돌아왔습니다.`
    );
    return this.geoFineStep;
  }

  resetGeoManual() {
    this.geoManager.resetManual();
    this._applyGeoOffset();
    this._touchScene();
    this._status("수동 보정을 0으로 되돌렸습니다.");
    this._emitState();
    return this.geoManager.manualOffset;
  }

  _applyGeoOffset() {
    const offset = this.geoManager.effectiveOffset();
    this.sceneManager.setContentOffset(offset);
    return offset;
  }

  /**
   * 프레임마다 한 번: GPS 힌트와 AR 추적 위치를 비교해 보정량을 부드럽게 갱신하고,
   * 오차 반경 링과 HUD 상태를 함께 업데이트한다.
   */
  _updateGeoFrame(dt = 0) {
    const manager = this.geoManager;
    const snapshot = manager.snapshot();
    const reference = manager.reference;

    // 보정 재계산은 매 프레임 대신 10Hz 로 제한한다(발열·배터리 절약). 기준점을 잠그거나 바꿀 때는 즉시 한 번 돈다.
    const interval = Math.max(0.016, Number(GEO_CONFIG.updateIntervalSeconds) || 0.1);
    this._geoAccumulator = (this._geoAccumulator || 0) + Math.max(0, Number(dt) || 0);
    if (this._geoAccumulator + 1e-9 < interval) return;
    const step = this._geoAccumulator;
    this._geoAccumulator = 0;

    // 시뮬레이션일 때는 가상 fix 를 조금씩 흘러가게 해서 보정 루프를 실제로 돌린다
    if (manager.simulated) {
      this._simTime = (this._simTime || 0) + step;
      manager.startSimulation({ timeSeconds: this._simTime, ...(this._simReference ? { reference: this._simReference } : {}) });
    }

    // 현실 공간 레이어(0.21.0) — 지금 GPS 좌표가 어떤 장소 반경 안이면 그 장소의 장면으로 자동 전환한다
    const latest = manager.snapshot();
    if (Number.isFinite(latest.latitude) && Number.isFinite(latest.longitude)) {
      this._updatePlaceMatch({ lat: latest.latitude, lon: latest.longitude });
    }

    if (!reference || !snapshot.latitude) {
      if (this._lastGeoStatus !== snapshot.status) {
        this._lastGeoStatus = snapshot.status;
        this._emitState();
      }
      return;
    }

    const result = manager.reconcile({ arPosition: this._cameraWorldPosition() });
    this._applyGeoOffset();
    this.sceneManager.setGeoAnchor({
      visible: this.platformMode !== PLATFORM_MODES.VIEWER,
      position: reference.marker || reference.arOrigin,
      errorRadius: snapshot.errorRadiusM || GEO_CONFIG.errorRingMinRadiusM,
      corrected: result.applied,
    });

    const nextStatus = `${manager.status}:${result.applied ? "1" : "0"}`;
    if (nextStatus !== this._lastGeoStatus) {
      this._lastGeoStatus = nextStatus;
      this._emitState();
    }
  }

  toggleSelectedMotion() {
    const selected = this.entityManager.get(this.entityManager.selectedId);
    if (selected) {
      // 사용자가 직접 재생/정지를 누르면 잠시 자동 반응이 끼어들지 않는다(0.12.0)
      this._manualOverrideUntil.set(selected.id, Date.now() + UX_CONFIG.manualOverrideMs);
    }
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity || !entity.motion) {
      this._status("선택한 개체에 이동 규칙이 없습니다 — [왕복]/[벽면]/[기둥]으로 먼저 지정하세요.");
      return false;
    }
    const updated = this.entityManager.toggleMotion(entity.id);
    this._syncHistoryBaselineEntity(entity.id);
    this._touchScene();
    this._status(
      `${describeMotion(updated.motion)} ${updated.motionPlaying ? "재생" : "일시정지"}`
    );
    this._emitState();
    return updated.motionPlaying;
  }

  /** 재생 중인 개체들을 dt초 진행 (프레임 루프와 테스트에서 함께 사용) */
  advanceMotions(dt) {
    const zones = this.zoneManager.list().map((zone) => ({
      id: zone.id,
      box: boxFromCenterSize(zone.center, zone.size),
    }));
    const updated = this.entityManager.advance(dt, { zones });
    if (updated.length > 0) {
      this.sceneManager.applyEntityTransforms(this.entityManager.list());
    }
    return updated;
  }

  _updateObjectFrame(dt) {
    // 뷰어의 '움직임' 레이어를 끄면 모션을 멈춰 둔다(학생·전광판 없이 정지 화면)
    const viewer = this.platformMode === PLATFORM_MODES.VIEWER;
    if (!(viewer && !this.viewerLayers.motion)) this.advanceMotions(dt);
    this._updateGeoFrame(dt);
    this._updateInteractionFrame(dt);
    this._clearExpiredWarnings();
  }

  /** 초당 프레임을 재서 낮으면 해상도를 낮춘다(한 번만) */
  _updateFps(dt) {
    const step = Number(dt);
    if (!Number.isFinite(step) || step <= 0) return this._fps.value;
    this._fps.acc += step;
    this._fps.frames += 1;
    if (this._fps.acc >= 1) {
      this._fps.value = this._fps.frames / this._fps.acc;
      this._fps.acc = 0;
      this._fps.frames = 0;
      // 0.40.0 — 세션 자동 잠금 확인(2초마다, PIN 이 걸려 있을 때만) + 저프레임 세이프 모드 안내(1회)
      if (this.security && this.security.getState().pinSet && this.security.getState().locked === false) {
        const nowMs = Date.now();
        if (!this._lastAutoLockCheck || nowMs - this._lastAutoLockCheck > 2000) {
          this._lastAutoLockCheck = nowMs;
          this.checkConsoleSession(nowMs);
        }
      }
      if (!this._lowFpsNotified && this._fps.value > 0 && this._fps.value < FIELD_CONFIG.perf.fpsCritical) {
        this._lowFpsNotified = true;
        if (this.platformMode === PLATFORM_MODES.ADMIN && this.security && this.security.can("perf").allowed) {
          this._status(`프레임이 낮습니다(약 ${Math.round(this._fps.value)}fps) — [좌표 보정] 탭의 [세이프 모드]로 그림·모델을 잠시 가리면 부드러워집니다.`);
        }
      }
      if (!this._fps.adjusted && this._fps.value < 45 && this._fps.value > 0) {
        this._fps.adjusted = true;
        this.sceneManager.setPixelRatioScale(0.75);
        // 0.30.0 — 일반 사용자는 선을 줄일 수 없으므로 기술 문구 대신 부드러운 안내만 보여 준다
        this._status(
          this.platformMode === PLATFORM_MODES.VIEWER
            ? "화면이 부드럽게 보이도록 해상도를 자동으로 조절했습니다."
            : `화면이 무거워 해상도를 한 단계 낮췄습니다(약 ${Math.round(this._fps.value)}fps) — 선 수를 줄이면 더 부드러워집니다.`
        );
      }
    }
    return this._fps.value;
  }

  _frameDelta(time) {
    const now = typeof time === "number" && Number.isFinite(time) && time > 0 ? time : Date.now();
    const last = this._lastFrameMs;
    this._lastFrameMs = now;
    if (!last) return 0;
    const deltaSeconds = (now - last) / 1000;
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return 0;
    // 화면을 꺼 두었다 돌아올 때처럼 dt 가 크게 뛰어도 모션이 순간이동하지 않게 더 짧게 제한
    return Math.min(deltaSeconds, SESSION_CONFIG.maxFrameDtSeconds);
  }

  _clampPointForEntity(entity, point) {
    const container = this._zoneContainerFor(entity);
    const p = [point.x, point.y, point.z];
    if (!container) return p;
    const half = [entity.size[0] / 2, entity.size[1] / 2, entity.size[2] / 2];
    for (let i = 0; i < 3; i += 1) {
      const low = container.min[i] + half[i];
      const high = container.max[i] - half[i];
      p[i] = low <= high ? Math.min(high, Math.max(low, p[i])) : (container.min[i] + container.max[i]) / 2;
    }
    return p;
  }

  _applyMotionToSelectedEntity(motion, message) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._pendingPick = null;
      this._pickState = null;
      return null;
    }
    // 기존 동작 레이어는 유지하고 경로만 바꾼다
    const prev = entity.motion;
    const rig = prev
      ? createMotionRig({
          path: motion && motion.kind ? motion : motion ? prev.path : null,
          layers: prev.layers,
          speedScale: prev.speedScale,
        })
      : motion;
    this.entityManager.setMotion(entity.id, rig);
    this._touchScene();
    this._pendingPick = null;
    this._pickState = null;
    this._syncObjects();
    this._status(message);
    this._emitState();
    return rig;
  }

  _handleTap() {
    const ndc = this._pointerNdc;
    const camera = this.sceneManager.camera;

    if (this._pendingPick) {
      this._resolvePick(this._pendingPick, ndc);
      return;
    }

    if (this.editMode === EDIT_MODES.ZONE) {
      const hit = this.sceneManager.pick(ndc.ndcX, ndc.ndcY, camera);
      if (hit && hit.type === "zone") {
        this.zoneManager.select(hit.id);
        this._strokeSelection = null;
        const zone = this.zoneManager.get(hit.id);
        this._syncObjects();
        this._status(`${zone.label} 선택 — [넓게]/[높게]로 크기를 바꾸거나 [삭제]할 수 있습니다.`);
      } else {
        this.zoneManager.select(null);
        this._syncObjects();
        this._status("선택을 풀었습니다 — 구역을 탭하면 선택됩니다.");
      }
      this._emitState();
      return;
    }

    if (this.editMode === EDIT_MODES.ENTITY) {
      const hit = this.sceneManager.pick(ndc.ndcX, ndc.ndcY, camera);
      if (hit && hit.type === "entity") {
        this.entityManager.select(hit.id);
        this._strokeSelection = null;
        const entity = this.entityManager.get(hit.id);
        this._syncObjects();
        this._status(
          `${ENTITY_CONFIG.labels[entity.kind] || "개체"} 선택 — ${
            entity.motion ? describeMotion(entity.motion) + (entity.motionPlaying ? " 재생 중" : " 일시정지") : "이동 없음"
          } · [왕복]/[경유지 경로]/[벽면]/[기둥] 경로에 [자전]/[공전]/[부유]/[맥동]/[빌보드] 동작을 더할 수 있습니다.`
        );
        // 탭 반응이 붙은 개체는 탭으로 상태가 바뀐다(0.10.0) — 반응 안내가 선택 안내를 덮도록 마지막에 적용
        const tapEvent = this.interactionManager.evaluateTap(entity, Date.now());
        if (tapEvent) this._applyTriggerEvent(tapEvent);
        // 연쇄 규칙의 탭 이벤트(0.15.0) — 개체를 누르면 이어지는 규칙이 돈다
        this._fireChainEvent({ type: CHAIN_CONFIG.EVENTS.TAP, entityId: entity.id, phase: "tap", nowMs: Date.now() });
      } else {
        this.entityManager.select(null);
        this._syncObjects();
        this._status("선택을 풀었습니다 — 개체를 탭하면 선택됩니다.");
      }
      this._emitState();
      return;
    }

    if (this.editMode === EDIT_MODES.ANCHOR) {
      // 기준점 탭: 짚은 바닥 지점을 공간 기준 후보로 삼는다(잠금은 버튼으로 확정)
      const point = this._surfacePoint(ndc);
      if (point) {
        this._lastSurfaceHit = { position: point.clone(), normal: new THREE.Vector3(0, 1, 0) };
        this._status(
          `기준점 자리로 (${point.x.toFixed(2)}, ${point.y.toFixed(2)}, ${point.z.toFixed(2)})m 를 짚었습니다 — [기준점 잠금]을 누르면 이 자리를 공간 기준으로 고정합니다.`
        );
      }
      this._emitState();
    }
  }

  _resolvePick(kind, ndc) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._pendingPick = null;
      this._pickState = null;
      this._status("개체 선택이 풀렸습니다 — 다시 개체를 탭해 주세요.");
      return;
    }

    if (kind === "motionA") {
      const point = this._surfacePoint(ndc);
      if (!point) return;
      this._pickState = { type: MOTION_TYPES.WAYPOINTS, a: this._clampPointForEntity(entity, point) };
      this._pendingPick = "motionB";
      this._emitState();
      this._status("시작점을 잡았습니다 — 이제 도착점을 탭하세요.");
      return;
    }

    if (kind === "route") {
      const point = this._surfacePoint(ndc);
      if (!point) return;
      const clamped = this._clampPointForEntity(entity, point);
      if (this._routePoints.length >= MOTION_CONFIG.maxWaypoints) {
        this._status(`경유지는 ${MOTION_CONFIG.maxWaypoints}개까지입니다 — [경로 완성]으로 닫아 주세요.`);
        return;
      }
      this._routePoints.push(clamped);
      this._emitState();
      this._status(
        `경유지 ${this._routePoints.length}개 — 계속 탭하거나 [경로 완성]을 누르세요.`
      );
      return;
    }

    if (kind === "motionB") {
      const point = this._surfacePoint(ndc);
      if (!point || !this._pickState || !this._pickState.a) return;
      const a = this._pickState.a;
      const b = this._clampPointForEntity(entity, point);
      const motion = createWaypointPath({ points: [a, b], mode: this._routeMode, curve: this._routeCurve });
      this._applyMotionToSelectedEntity(
        motion,
        `${describeMotion(motion)} 시작 — 개체가 두 지점 사이를 오갑니다. [순환]/[곡선]으로 방식을 바꿀 수 있습니다.`
      );
      return;
    }

    if (kind === "wall") {
      const point = this._surfacePoint(ndc);
      if (!point) return;
      const camera = this.sceneManager.camera;
      const forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
      forward.normalize();

      let normal = forward.clone();
      if (this._lastSurfaceHit && this._lastSurfaceHit.normal) {
        const surfaceNormal = this._lastSurfaceHit.normal.clone().normalize();
        if (Math.abs(surfaceNormal.y) < 0.5) {
          normal = surfaceNormal;
        }
      }
      const tangent = new THREE.Vector3(-normal.z, 0, normal.x).normalize();
      const anchor = [point.x, point.y, point.z];
      const motion = createWallFollowMotion({
        anchor,
        normal: [normal.x, normal.y, normal.z],
        tangent: [tangent.x, 0, tangent.z],
      });
      this._applyMotionToSelectedEntity(
        motion,
        `${describeMotion(motion)} 시작 — 개체가 벽면을 따라 좌우/상하로 움직입니다.`
      );
      return;
    }

    if (kind === "spiral") {
      const hit = this.sceneManager.pick(ndc.ndcX, ndc.ndcY, this.sceneManager.camera);
      let axis = null;
      let radius = MOTION_CONFIG.spiralDefaultRadius;
      let baseY = null;

      if (hit && hit.type === "entity") {
        const pillar = this.entityManager.get(hit.id);
        if (pillar && pillar.kind === ENTITY_CONFIG.KINDS.PILLAR) {
          axis = [pillar.center[0], pillar.center[2]];
          radius = Math.max(0.3, pillar.size[0] / 2 + entity.size[0] * 0.7 + 0.06);
          baseY = pillar.center[1] - pillar.size[1] / 2;
        }
      }

      if (!axis) {
        const point = this._surfacePoint(ndc);
        if (!point) return;
        axis = [point.x, point.z];
        baseY = point.y + entity.size[1] / 2;
      }
      if (baseY === null) baseY = entity.center[1];

      const motion = createSpiralMotion({ axis: [axis[0], baseY, axis[1]], baseY, radius });
      this._applyMotionToSelectedEntity(
        motion,
        `${describeMotion(motion)} 시작 — 개체가 ${radius.toFixed(2)}m 반경으로 나선을 그리며 오르내립니다.`
      );
    }
  }

  /**
   * 0.43.0 — 손가락 드래그 이동.
   *  - 드래그 중에는 선택 개체 ID 를 고정한다(지나가는 다른 개체·빈 공간이 선택을 바꾸지 않는다).
   *  - 다른 개체 위를 지나가는 것은 막지 않는다(미리보기 이동). 진짜 충돌 판정은 놓을 때 _finishEntityDrag 가 한다.
   *  - 구역에 속한 개체는 구역 안쪽으로만 접힌다(구역 이탈은 드래그 중에도 막는다).
   */
  _dragEntityToPointer(pointer) {
    // 0.43.0 — 끌기 중에는 꾹 누르기 준비를 진행하지 않는다
    if (this._longPressActive || this.longPress.phase === "pending") {
      this.longPress.cancel();
      this._longPressActive = false;
      this.onLongPress({ visible: false, progress: 0, x: 0, y: 0 });
    }
    const entity = this.entityManager.get(this._draggingEntityId);
    if (!entity) {
      this._draggingEntityId = null;
      return;
    }
    if (!this._ensureEntityEditable(entity)) {
      this._draggingEntityId = null;
      return;
    }

    const point = this.sceneManager.pointerToHorizontalPlane(
      pointer.ndcX,
      pointer.ndcY,
      this._dragPlaneY,
      this.sceneManager.camera
    );
    if (!point) return;

    const container = this._zoneContainerFor(entity);
    const moved = this.entityManager.previewMoveTo(
      entity.id,
      [this._snapValue(point.x), entity.center[1], this._snapValue(point.z)],
      { container }
    );
    if (!moved.ok) return;

    // 지나온 자리 중 마지막으로 '놓아도 되는' 자리를 기억한다 — 놓을 때 겹치면 여기로 돌린다
    const check = this.entityManager.checkMove(entity.id, entity.center, {
      container,
      extraObstacles: this._extraObstaclesFor(entity),
    });
    if (check.ok) this._dragLastValidCenter = [...entity.center];
    if (this._dragStartCenter) {
      const dx = entity.center[0] - this._dragStartCenter[0];
      const dz = entity.center[2] - this._dragStartCenter[2];
      if (Math.hypot(dx, dz) > 1e-4) this._dragMoved = true;
    }

    this._syncObjects();
    this._touchScene();
    this._emitState();
  }

  /**
   * 0.43.0 — 드래그 끝 처리: 놓을 자리를 검사해 확정한다.
   *  - 유효한 자리면 그대로 두고 이력에 한 단계로 기록한다(드래그 시작~끝 = 1델타).
   *  - 다른 개체와 겹치는 자리면 지나온 마지막 유효 자리(없으면 원래 자리)로 돌리고 까닭을 알린다.
   */
  _finishEntityDrag() {
    const entityId = this._draggingEntityId;
    const entity = entityId ? this.entityManager.get(entityId) : null;
    const startCenter = this._dragStartCenter ? [...this._dragStartCenter] : null;
    const lastValid = this._dragLastValidCenter ? [...this._dragLastValidCenter] : null;
    const moved = Boolean(this._dragMoved);
    this._draggingEntityId = null;
    this._dragStartCenter = null;
    this._dragLastValidCenter = null;
    this._dragMoved = false;
    if (!entity || !moved) return { moved: false, ok: false, outcome: "none" };

    const container = this._zoneContainerFor(entity);
    const extraObstacles = this._extraObstaclesFor(entity);
    const check = this.entityManager.checkMove(entity.id, entity.center, { container, extraObstacles });
    let outcome = "kept";
    let blockedBy = [];
    if (!check.ok) {
      blockedBy = check.blockedBy || [];
      const sameAsStart = (c) => Boolean(startCenter) && Math.hypot(c[0] - startCenter[0], c[2] - startCenter[2]) < 1e-4;
      const fallback = lastValid && !sameAsStart(lastValid) ? lastValid : startCenter;
      if (fallback) {
        const res = this.entityManager.moveTo(entity.id, fallback, { container, extraObstacles });
        if (!res.ok) {
          entity.center = [...fallback];
          if (entity.motion && !entity.motion.path) entity.motionBase = [...fallback];
        }
      }
      outcome = lastValid && !sameAsStart(lastValid) ? "fallback" : "reverted";
    }

    const finalCenter = entity.center;
    const changed = !startCenter || Math.hypot(finalCenter[0] - startCenter[0], finalCenter[1] - startCenter[1], finalCenter[2] - startCenter[2]) > 1e-4;
    this._syncObjects();
    this._touchScene();
    if (changed) this._recordHistory(NUDGE_CONFIG.dragHistoryLabel);
    if (outcome === "kept") {
      if (changed) this._status("개체를 옮겼습니다 — 미세 조정은 아래 방향키로 이어서 하세요.");
      this._emitState();
    } else if (outcome === "fallback") {
      this._flashWarning({
        entityIds: blockedBy,
        message: "다른 개체와 겹쳐서 그 자리에 놓을 수 없어, 겹치지 않던 마지막 자리에 두었습니다.",
      });
    } else {
      this._flashWarning({
        entityIds: blockedBy,
        message: "다른 개체와 겹쳐서 그 자리에 놓을 수 없습니다 — 원래 자리로 돌아갔습니다.",
      });
    }
    return { moved: true, ok: outcome === "kept", outcome, changed, blockedBy };
  }

  _handleDrawStart(pointer) {
    if (!this.isRunning) return;
    this._latestPointer = { ...pointer };
    this._pointerNdc = { ndcX: pointer.ndcX ?? 0, ndcY: pointer.ndcY ?? 0 };
    this._pointerStartNdc = { ...this._pointerNdc };
    this._pointerDownAt = Date.now();
    // 0.25.0 — 펜 접촉: 팜 리젝션이 손바닥 터치를 억제하도록 표시
    if (pointer && pointer.penLike) {
      this.penTracker.down = true;
      this.penTracker.lastPenAt = Date.now();
    }

    // 장면 놓기 대기 중에는 그리기·선택을 시작하지 않고, 손을 뗐을 때 탭이면 그 자리에 놓는다
    if (this._placingScene) return;

    // 0.29.0 — 일반 사용자 뷰: 그리기·기즈모·꾹 누르기 없이 탭(반응)과 미리보기 시점 회전만 한다
    if (this.platformMode === PLATFORM_MODES.VIEWER) return;

    // 기즈모 핸들을 잡았으면 그 드래그만 처리한다 (0.23.0)
    // 경로·벽면 점 찍기(pendingPick) 중에는 탭이 핸들에 먹히지 않게 건너뛴다
    if (!this._pendingPick && this._beginGizmoDrag(pointer)) return;

    // 꾹 누르기 객체 인식 준비(0.23.0) — 움직이면 자동 취소된다
    this._beginLongPress();

    // 지우개가 켜져 있으면 그리지 않는다 — 탭한 자리의 획을 지운다(0.9.0)
    if (this.editMode === EDIT_MODES.PAINT && this.eraser) return;

    // 파일럿 모드 — 그리기는 [그리기] 토글이 맡는다(드래그는 시점 조작) (0.23.0)
    if (this.drawMode === DRAW_MODES.PILOT) return;

    if (this.editMode !== EDIT_MODES.PAINT) {
      if (this.editMode === EDIT_MODES.ENTITY && !this._pendingPick) {
        const hit = this.sceneManager.pick(
          this._pointerNdc.ndcX,
          this._pointerNdc.ndcY,
          this.sceneManager.camera
        );
        if (hit && hit.type === "entity") {
          this.entityManager.select(hit.id);
          this._draggingEntityId = hit.id;
          const entity = this.entityManager.get(hit.id);
          this._dragPlaneY = entity ? entity.center[1] : 0;
          // 0.43.0 — 이 손짓은 '드래그'다: 꾹 누르기 타이머를 끄고, 놓을 때 충돌을 판정할 기준 자리를 적어 둔다
          this._cancelLongPress();
          this._dragStartCenter = entity ? [...entity.center] : null;
          this._dragLastValidCenter = entity ? [...entity.center] : null;
          this._dragMoved = false;
          this._syncObjects();
          this._emitState();
          this._status("개체를 잡았습니다 — 손가락을 끌어 옮기고, 그냥 떼면 선택만 됩니다.");
        }
      }
      return;
    }

    if (this.drawMode === DRAW_MODES.PHONE_BRUSH) {
      // 폰 붓 모드에서 pointerdown은 획 시작 트리거일 뿐 좌표원은 현재 프레임의 붓끝 좌표
      this._waitingForSurfaceLock = false;
      this._isStrokeActive = true;
      const tip = this.getBrushTipWorldPoint(pointer);
      if (tip) {
        this.sceneManager.setBrushTipPosition(tip);
        this._beginStroke(tip, this.phoneBrushStrokeWidth);
        this._emitState();
      }
      return;
    }

    if (this.drawMode === DRAW_MODES.SURFACE) {
      if (this.mode === "ar") {
        this._waitingForSurfaceLock = true;
        this._isStrokeActive = false;
        return;
      }

      if (this.mode === "preview") {
        const hit = this.hitTestManager.hitTestPreviewSurface(
          pointer.ndcX,
          pointer.ndcY,
          this.sceneManager.camera,
          false
        );
        if (!hit) {
          this.onStatusChange({
            message: "평면을 비춰 주세요",
            mode: `${this._getModePrefix()} · 평면 대기`,
          });
          return;
        }
        this.hitTestManager.lockSurfacePlane(hit.position, hit.normal);
        this._waitingForSurfaceLock = false;
        this._isStrokeActive = true;
        this._beginStroke(hit.position);
        this.sceneManager.setReticleFromPosition(hit.position, false);
        this._emitState();
      }
      return;
    }

    if (this.drawMode === DRAW_MODES.SLATE) {
      if (!this.slateManager.isPlaced) this.placeSlate();
      const slateHit = this.sampleSlate(pointer);
      if (!slateHit || !slateHit.inside) {
        this.onStatusChange({
          message: "판 안쪽을 눌러 주세요 — 판 테두리 안에서만 그려집니다.",
          mode: `${this._getModePrefix()} · 판 밖`,
        });
        return;
      }
      this._beginSlateStroke(slateHit.point);
      this._emitState();
      return;
    }

    if (this.drawMode === DRAW_MODES.ZONE_SNAP) {
      const hit = this._snapRayHit(pointer);
      if (!hit) {
        this.onStatusChange({
          message: "구역 면을 화면에 맞춰 주세요 — 구역이 보이는 곳을 누르면 그 면에 붙어 그려집니다.",
          mode: `${this._getModePrefix()} · 면 없음`,
        });
        return;
      }
      this._beginSnapStroke(hit);
      this._emitState();
      return;
    }

    const airPoint = this.getBrushTipWorldPoint(pointer);
    if (airPoint) {
      this._waitingForSurfaceLock = false;
      this._isStrokeActive = true;
      this._beginStroke(airPoint);
      this.sceneManager.setReticleFromPosition(airPoint, true);
      this._emitState();
    }
  }

  _handleDrawMove(pointer) {
    if (!this.isRunning) return;
    this._latestPointer = { ...pointer };
    this._pointerNdc = { ndcX: pointer.ndcX ?? 0, ndcY: pointer.ndcY ?? 0 };

    // 기즈모 드래그 중에는 축 이동/회전/크기만 갱신한다 (0.23.0)
    if (this._gizmoDrag) {
      this._updateGizmoDrag(pointer);
      return;
    }

    // 0.29.0 — 일반 사용자 뷰: 미리보기에서 끌면 시점만 회전한다
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      if (this.mode === "preview") {
        this._previewYaw -= pointer.deltaX * DRAW_CONFIG.previewYawSpeed;
        this._previewPitch = Math.max(
          -DRAW_CONFIG.previewMaxPitch,
          Math.min(DRAW_CONFIG.previewMaxPitch, this._previewPitch + pointer.deltaY * DRAW_CONFIG.previewPitchSpeed)
        );
        this._applyPreviewCameraOrbit();
      }
      return;
    }

    if (this.editMode !== EDIT_MODES.PAINT) {
      if (this._draggingEntityId) {
        this._dragEntityToPointer(pointer);
        return;
      }
      this.longPress.move(this._pointerNdc);
      if (this.mode === "preview") {
        this._previewYaw -= pointer.deltaX * DRAW_CONFIG.previewYawSpeed;
        this._previewPitch = Math.max(
          -DRAW_CONFIG.previewMaxPitch,
          Math.min(
            DRAW_CONFIG.previewMaxPitch,
            this._previewPitch + pointer.deltaY * DRAW_CONFIG.previewPitchSpeed
          )
        );
        this._applyPreviewCameraOrbit();
      }
      return;
    }

    // 파일럿 모드 — 캔버스 드래그는 시점(핸들)을 돌린다 (0.23.0)
    if (this.drawMode === DRAW_MODES.PILOT) {
      this.longPress.move(this._pointerNdc);
      if (this.pilotState) {
        const sensitivity = 2.4;
        setPilotSteer(
          this.pilotState,
          Math.max(-1, Math.min(1, this.pilotState.steerX - pointer.deltaX * sensitivity)),
          Math.max(-1, Math.min(1, this.pilotState.steerY + pointer.deltaY * sensitivity))
        );
      }
      return;
    }

    // 꾹 누르기 판정 — 움직이면 자동 취소된다
    this.longPress.move(this._pointerNdc);

    if (this.drawMode === DRAW_MODES.PHONE_BRUSH) {
      // 폰 붓 모드: 미리보기에서 누른 채 이동할 때 시점 회전 + 붓끝 궤적 동시 처리
      if (this.mode === "preview" && this._isStrokeActive) {
        this._previewYaw -= pointer.deltaX * DRAW_CONFIG.previewYawSpeed;
        this._previewPitch = Math.max(
          -DRAW_CONFIG.previewMaxPitch,
          Math.min(
            DRAW_CONFIG.previewMaxPitch,
            this._previewPitch + pointer.deltaY * DRAW_CONFIG.previewPitchSpeed
          )
        );
        this._applyPreviewCameraOrbit();
      }
      return;
    }

    if (this.drawMode === DRAW_MODES.SURFACE) {
      if (this.mode === "preview" && this._isStrokeActive) {
        const lockedPoint = this.getBrushTipWorldPoint(pointer);
        if (lockedPoint) {
          this._appendStroke(lockedPoint);
          this.sceneManager.setReticleFromPosition(lockedPoint, false);
        }
      }
      return;
    }

    if (this.drawMode === DRAW_MODES.SLATE) {
      if (!this._isStrokeActive) return;
      const slateHit = this.sampleSlate(pointer);
      if (slateHit && slateHit.inside) {
        this._appendSlateStrokePoint(slateHit.point);
      } else {
        this._slateMissed = true;
      }
      return;
    }

    if (this.drawMode === DRAW_MODES.ZONE_SNAP) {
      const hit = this._snapRayHit(pointer);
      if (!hit) return;
      this._appendSnapStroke(hit);
      return;
    }

    if (this.drawMode === DRAW_MODES.AIR && this._isStrokeActive) {
      const airPoint = this.getBrushTipWorldPoint(pointer);
      if (airPoint) {
        this._appendStroke(airPoint);
        this.sceneManager.setReticleFromPosition(airPoint, true);
      }
    }
  }

  _handleDrawEnd() {
    // 0.25.0 — 펜 접촉 종료
    if (this.penTracker.down) {
      this.penTracker.endContact();
      this._emitStateOnly();
    }
    // 기즈모 드래그 종료 — 이력을 남기고 핸들을 되돌린다
    if (this._gizmoDrag) {
      this._endGizmoDrag();
      this._pointerStartNdc = null;
      this._draggingEntityId = null;
      return;
    }

    const wasEditMode = this.editMode !== EDIT_MODES.PAINT;
    const movedDistance = this._pointerStartNdc
      ? Math.hypot(
          this._pointerNdc.ndcX - this._pointerStartNdc.ndcX,
          this._pointerNdc.ndcY - this._pointerStartNdc.ndcY
        )
      : Number.POSITIVE_INFINITY;
    const heldMs = this._pointerDownAt ? Date.now() - this._pointerDownAt : 0;
    const wasTap = movedDistance < TAP_MOVE_THRESHOLD && heldMs <= SESSION_CONFIG.tapMaxDurationMs;

    // 꾹 누르기 — 인식이 이미 일어났으면 탭·획 마무리를 건너뛰다
    this._updateLongPressFrame(Date.now());
    const longPressResult = this._endLongPress();
    if (longPressResult.fired) {
      this._pointerStartNdc = null;
      this._draggingEntityId = null;
      this._dragStartCenter = null;
      this._dragLastValidCenter = null;
      this._dragMoved = false;
      this._emitState();
      return;
    }

    if (this._placingScene) {
      this._finishCurrentStrokeAndUnlock();
      this._pointerStartNdc = null;
      this._draggingEntityId = null;
      if (wasTap) {
        this._placeSceneAtPointer();
      } else {
        this._status("장면 놓기 — 바닥을 한 번 탭해 주세요.");
        this._emitState();
      }
      return;
    }

    // 0.29.0 — 일반 사용자 뷰: 탭하면 선택이 아니라 반응(트리거·연쇄)과 읽기 전용 카드만 뜬다
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      this._pointerStartNdc = null;
      this._draggingEntityId = null;
      if (wasTap && this.isRunning) {
        this._handleViewerTap();
      } else {
        this._emitState();
      }
      return;
    }

    if (wasEditMode) {
      const wasDragging = Boolean(this._draggingEntityId);
      // 0.43.0 — 실제로 개체가 움직인 드래그는 탭이 아니다(짧은 끌기 뒤 탭 처리로 선택이 풀리지 않게)
      const dragMoved = wasDragging && this._dragMoved;
      if (wasDragging) {
        this._finishEntityDrag();
      } else {
        this._dragStartCenter = null;
        this._dragLastValidCenter = null;
        this._dragMoved = false;
      }
      this._pointerStartNdc = null;
      // 손가락이 거의 움직이지 않았으면 개체를 잡았더라도 '탭'으로 본다(탭 반응·선택이 동작하도록)
      if (wasTap && !dragMoved && this.isRunning) {
        this._handleTap();
      } else if (wasDragging) {
        this._emitState();
      }
      return;
    }

    this._pointerStartNdc = null;
    if (this.eraser) {
      this._finishCurrentStrokeAndUnlock();
      if (wasTap) this.eraseStrokeAt(this._pointerNdc);
      this._emitState();
      return;
    }

    const hadActiveOrWaiting = this._isStrokeActive || this._waitingForSurfaceLock;
    const finished = this._finishCurrentStrokeAndUnlock();
    if (hadActiveOrWaiting) {
      if (finished) this._recordHistory("획 추가");
      this._touchScene();
      this._emitState();
    }
  }

  /** 구역 면 위 획 시작 */
  _beginSnapStroke(hit) {
    if (!hit || !hit.point) return false;
    this._waitingForSurfaceLock = false;
    this._isStrokeActive = true;
    this._snapStroke = { zoneId: hit.zoneId, face: hit.face, point: [...hit.point] };
    this._beginStroke(new THREE.Vector3(hit.point[0], hit.point[1], hit.point[2]));
    this._syncSnapFace(hit);
    return true;
  }

  /** 구역 면 위 점 추가 — 면이나 구역이 바뀌면 획을 끊어 새 선분으로 잇는다 */
  _appendSnapStroke(hit) {
    if (!hit || !hit.point) return false;
    if (!this._isStrokeActive) return this._beginSnapStroke(hit);
    if (this._snapStroke && shouldSplitSnapStroke(this._snapStroke, hit)) {
      this.strokeManager.endStroke();
      this._beginSnapStroke(hit);
      return true;
    }
    this._snapStroke = { zoneId: hit.zoneId, face: hit.face, point: [...hit.point] };
    this._syncSnapFace(hit);
    return this._appendStroke(new THREE.Vector3(hit.point[0], hit.point[1], hit.point[2]));
  }

  /** 프레임마다: 스냅 면 하이라이트 갱신 + (AR에서 폰을 움직일 때) 점 이어 붙이기 */
  _updateZoneSnapFrame() {
    if (!this.isRunning || this.editMode !== EDIT_MODES.PAINT || this.drawMode !== DRAW_MODES.ZONE_SNAP) {
      this.sceneManager.setSnapFace(null);
      return;
    }
    const hit = this._snapRayHit(this._latestPointer);
    this._syncSnapFace(hit);
    if (this._isStrokeActive && hit) this._appendSnapStroke(hit);
    this.onStatusChange({
      message: !hit
        ? "구역 면 그리기 — 구역(벽·바닥)이 보이게 비추세요. 선택한 구역이 있으면 그 구역에 우선 붙습니다."
        : this._isStrokeActive
          ? `${hit.label || "구역 면"}에 그리는 중입니다 — 면을 벗어나면 획이 끊깁니다.`
          : `${hit.label || "구역 면"} 감지 — 누르면 이 면에 자석처럼 붙어 그려집니다.`,
      mode: `${this._getModePrefix()} · ${this._isStrokeActive ? "면 그리기" : hit ? "면 감지" : "면 찾기"}`,
    });
  }

  /**
   * AR·미리보기 공통 폰 붓 프레임 갱신:
   * 카메라 월드 자세에서 0.45m 앞 붓끝을 계산하고 인디케이터 및 획 점을 갱신
   */
  _updatePhoneBrushFrame() {
    const cam = this.sceneManager.camera;
    if (cam) {
      cam.updateMatrixWorld();
    }

    this.sceneManager.hideReticle();
    this.sceneManager.setBrushTipVisible(true);

    const tip = this.getBrushTipWorldPoint(this._latestPointer);
    if (!tip) return;

    this.sceneManager.setBrushTipPosition(tip);

    if (this._isStrokeActive) {
      if (!this.strokeManager.activeStroke) {
        this._beginStroke(tip, this.phoneBrushStrokeWidth);
        this._emitState();
      } else {
        const appended = this._appendStroke(tip);
        if (appended) {
          this._emitState();
        }
      }
    }

    this.onStatusChange({
      message: this._isStrokeActive
        ? `폰 붓(${this.phoneBrushDistanceMeters.toFixed(2)}m) 그리는 중 — 폰을 붓처럼 움직이세요.`
        : `폰 붓(${this.phoneBrushDistanceMeters.toFixed(2)}m) — 화면 아무 곳이나 누른 채 폰을 움직이면 초록 붓끝이 선을 그립니다.`,
      mode: `${this._getModePrefix()} · ${this._isStrokeActive ? "그리기 중" : this._getSessionModeLabel()}`,
    });
  }

  _onXRFrame(time, frame) {
    if (!frame || !this.isRunning || this.mode !== "ar") return;
    this._lastARFrame = frame;

    if (this.sceneManager.camera) {
      this.sceneManager.camera.updateMatrixWorld();
    }

    const dt = this._frameDelta(time);
    this._updateFps(dt);
    this._updateObjectFrame(dt);
    this._updateLongPressFrame(Date.now());
    this._syncPenHoverRing();

    // 0.29.0 — 일반 사용자 뷰: 그리기·기즈모·평면 안내 없이 장면과 반응만 보여 준다
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      this.sceneManager.setBrushTipVisible(false);
      this.sceneManager.hideReticle();
      this.sceneManager.render();
      return;
    }

    if (this.editMode === EDIT_MODES.PAINT && this.drawMode === DRAW_MODES.PILOT) {
      this._updatePilotFrame(dt);
      this.sceneManager.render();
      return;
    }

    if (this.editMode !== EDIT_MODES.PAINT) {
      // 구역·개체 탭: 그리지 않고, 탭 지점용 표면(hit-test)만 계속 갱신한다
      this.sceneManager.setBrushTipVisible(false);
      this._updateRoomFromXrFrame(frame);
      const { reticleHit, touchSurfaceHit } = this.hitTestManager.updateARFrame(frame, this.refSpace);
      if (touchSurfaceHit) {
        this._lastSurfaceHit = touchSurfaceHit;
      } else if (reticleHit) {
        this._lastSurfaceHit = { position: reticleHit.position, normal: reticleHit.normal };
      }
      if (reticleHit) {
        this.sceneManager.setReticleFromMatrix(reticleHit.matrixArray, true);
      } else {
        this.sceneManager.hideReticle();
      }
      this.sceneManager.render();
      return;
    }

    if (this.drawMode === DRAW_MODES.PHONE_BRUSH) {
      this._updatePhoneBrushFrame();
      this.sceneManager.render();
      return;
    }

    if (this.drawMode === DRAW_MODES.SLATE) {
      this.sceneManager.setBrushTipVisible(false);
      this._updateSlateFrame(dt);
      this.sceneManager.render();
      return;
    }

    if (this.drawMode === DRAW_MODES.ZONE_SNAP) {
      this.sceneManager.setBrushTipVisible(false);
      this._updateZoneSnapFrame();
      this.sceneManager.render();
      return;
    }

    this.sceneManager.setBrushTipVisible(false);

    const { reticleHit, touchSurfaceHit } = this.hitTestManager.updateARFrame(
      frame,
      this.refSpace
    );
    if (touchSurfaceHit) {
      this._lastSurfaceHit = touchSurfaceHit;
    } else if (reticleHit) {
      this._lastSurfaceHit = { position: reticleHit.position, normal: reticleHit.normal };
    }

    if (this.drawMode === DRAW_MODES.SURFACE) {
      if (this._waitingForSurfaceLock) {
        if (!touchSurfaceHit) {
          this.onStatusChange({
            message: "평면을 비춰 주세요",
            mode: `${this._getModePrefix()} · 평면 대기`,
          });
          this.sceneManager.hideReticle();
          this.sceneManager.render();
          return;
        }

        this.hitTestManager.lockSurfacePlane(touchSurfaceHit.position, touchSurfaceHit.normal);
        this._waitingForSurfaceLock = false;
        this._isStrokeActive = true;
        this._beginStroke(touchSurfaceHit.position);
        this.sceneManager.setReticleFromPosition(touchSurfaceHit.position, false);
        this._emitState();
      } else if (this._isStrokeActive && this._latestPointer) {
        const lockedPoint = this.getBrushTipWorldPoint(this._latestPointer);
        if (lockedPoint) {
          this._appendStroke(lockedPoint);
          this.sceneManager.setReticleFromPosition(lockedPoint, false);
        }
      } else if (reticleHit) {
        this.sceneManager.setReticleFromMatrix(reticleHit.matrixArray, false);
      } else {
        this.sceneManager.hideReticle();
      }

      this.onStatusChange({
        message: this._isStrokeActive
          ? "표면 잠금 고정 중 — 잠긴 평면 위에 매끄럽게 그리는 중입니다."
          : reticleHit
            ? "평면 감지됨 — 터치하면 해당 평면을 잠그고 그립니다."
            : "평면 탐색 중 — 표면을 비춰 주세요.",
        mode: `${this._getModePrefix()} · ${this._isStrokeActive ? "잠금 그리기" : reticleHit ? "평면 감지" : "탐색 중"}`,
      });
    } else {
      if (this._isStrokeActive && this._latestPointer) {
        const airPoint = this.getBrushTipWorldPoint(this._latestPointer);
        if (airPoint) {
          this._appendStroke(airPoint);
          this.sceneManager.setReticleFromPosition(airPoint, true);
        }
      } else {
        const centerAir = this.getBrushTipWorldPoint({ ndcX: 0, ndcY: 0 });
        if (centerAir) {
          this.sceneManager.setReticleFromPosition(centerAir, true);
        }
      }

      this.onStatusChange({
        message: this._isStrokeActive
          ? `공중(${this.airDistanceMeters.toFixed(1)}m 고정 거리)에 그리는 중입니다.`
          : `공중 모드(${this.airDistanceMeters.toFixed(1)}m) — 화면을 드래그해 띄워 그려 보세요.`,
        mode: `${this._getModePrefix()} · ${this._isStrokeActive ? "공중 그리기" : "준비됨"}`,
      });
    }

    this.sceneManager.render();
  }

  _onPreviewFrame(time) {
    if (!this.isRunning || this.mode !== "preview") return;

    if (this.sceneManager.camera) {
      this.sceneManager.camera.updateMatrixWorld();
    }

    const dt = this._frameDelta(time);
    this._updateFps(dt);
    this._updateLongPressFrame(Date.now());
    this._syncPenHoverRing();
    if (this.walkState) {
      this._updateWalkFrame(dt);
      this._updateObjectFrame(dt);
      this.sceneManager.render();
      this.previewRafId = requestAnimationFrame(this._onPreviewFrame);
      return;
    }
    this._updateObjectFrame(dt);

    // 0.29.0 — 일반 사용자 뷰: 편집 보조물(붓끝·레티클) 없이 장면과 반응만 보여 준다
    if (this.platformMode === PLATFORM_MODES.VIEWER) {
      this.sceneManager.setBrushTipVisible(false);
      this.sceneManager.hideReticle();
      this.sceneManager.render();
      this.previewRafId = requestAnimationFrame(this._onPreviewFrame);
      return;
    }

    if (this.editMode === EDIT_MODES.PAINT && this.drawMode === DRAW_MODES.PILOT) {
      this._updatePilotFrame(dt);
      this.sceneManager.render();
      this.previewRafId = requestAnimationFrame(this._onPreviewFrame);
      return;
    }

    if (this.editMode !== EDIT_MODES.PAINT) {
      this.sceneManager.setBrushTipVisible(false);
      this.sceneManager.render();
      this.previewRafId = requestAnimationFrame(this._onPreviewFrame);
      return;
    }

    if (this.drawMode === DRAW_MODES.PHONE_BRUSH) {
      this._updatePhoneBrushFrame();
    } else if (this.drawMode === DRAW_MODES.SLATE) {
      this._updateSlateFrame(dt);
    } else if (this.drawMode === DRAW_MODES.ZONE_SNAP) {
      this._updateZoneSnapFrame();
    } else {
      this.sceneManager.setBrushTipVisible(false);
    }

    this.sceneManager.render();
    this.previewRafId = requestAnimationFrame(this._onPreviewFrame);
  }

  async stop() {
    if (!this.isRunning) return;

    if (this.mode === "ar" && this.xrSession) {
      try {
        await this.xrSession.end();
        return;
      } catch (_) {}
    }

    this._cleanupAfterEnd("세션을 종료했습니다.", "대기 중");
  }

  _cleanupAfterEnd(message, modeLabel) {
    if (this.previewRafId !== null) {
      cancelAnimationFrame(this.previewRafId);
      this.previewRafId = null;
    }

    this.geoManager.stop();
    this.stopMarkerScan({ silent: true });
    this.sceneManager.setGeoAnchor({ visible: false });
    this.sceneManager.setContentOffset([0, 0, 0]);
    this._lastGeoStatus = null;
    this._geoAccumulator = 0;
    this._placingScene = false;
    this._pendingShare = null;
    this._shareState = "idle";
    this._shareMessage = "";
    this._lastShareUrl = "";

    this.sceneManager.renderer.setAnimationLoop(null);
    this._finishCurrentStrokeAndUnlock();
    this.strokeManager.resetSmoothingState();
    this._gizmoDrag = null;
    this._longPressActive = false;
    this.longPress.reset();
    this.onLongPress({ visible: false, progress: 0, x: 0, y: 0 });
    this.penTracker.endContact();
    this.penTracker.endHover();
    this._penHover = null;
    this.sceneManager.setPenHover({ visible: false });
    this._strokeSelection = null;
    this.pilotState = null;
    this.sceneManager.setPilotFlightGrid(false);
    this.hitTestManager.dispose();
    this.pointerManager.reset();
    this.sceneManager.hideSlate();
    this.sceneManager.teardownPreviewEnvironment();
    this.sceneManager.hideCanvas();

    this._lastARFrame = null;
    this.xrSession = null;
    this.refSpace = null;
    this._viewerFocus = null;
    this.gazeTracker.reset();
    this._gazeProgress = null;
    this.sceneManager.setGazeRing(null);
    this.isRunning = false;
    this.mode = "idle";
    this._pendingPick = null;
    this._pickState = null;
    this._draggingEntityId = null;
    this._dragStartCenter = null;
    this._dragLastValidCenter = null;
    this._dragMoved = false;
    this._nudgeBurst = { active: false, changed: false };
    this._pointerStartNdc = null;
    this._lastSurfaceHit = null;
    this._lastFrameMs = 0;
    this._warningZoneIds = [];
    this._warningEntityIds = [];
    this._warningUntil = 0;

    this._emitState();
    // 세션이 끝나기 전에 대기 중인 자동 저장을 밀어 넣는다
    this.flushSceneSave();
    this.onStatusChange({
      message,
      mode: `${this._getModePrefix()} · ${modeLabel}`,
    });
  }
}
