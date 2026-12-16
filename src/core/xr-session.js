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
} from "../config.js";
import { HitTestManager } from "./hit-test.js";
import { AnchorManager } from "./anchor.js";
import { ZoneManager } from "./zone.js";
import { EntityManager } from "./entity.js";
import {
  createPointToPointMotion,
  createWallFollowMotion,
  createSpiralMotion,
  describeMotion,
  MOTION_TYPES,
} from "./motion.js";
import { boxFromCenterSize, shrinkBox } from "./collision.js";
import { SceneManager } from "../render/scene.js";
import { StrokeManager, smoothPointEMA } from "../render/stroke.js";
import { PointerInputManager } from "../input/pointer.js";

const TAP_MOVE_THRESHOLD = 0.02; // NDC 기준 — 이보다 적게 움직이면 '탭'으로 본다
const WARNING_FLASH_MS = 1500;

export class XRSessionController {
  constructor({ container, overlayRoot, onStatusChange, onStateChange }) {
    this.container = container;
    this.overlayRoot = overlayRoot;
    this.onStatusChange = onStatusChange || (() => {});
    this.onStateChange = onStateChange || (() => {});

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
    this._pendingPick = null; // 'motionA' | 'motionB' | 'wall' | 'spiral'
    this._pickState = null;
    this._lastSurfaceHit = null;
    this._warningZoneIds = [];
    this._warningEntityIds = [];
    this._warningUntil = 0;
    this._lastFrameMs = 0;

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
    });
    this.pointerManager.attach();

    this._handleResize = this._handleResize.bind(this);
    this._onXRFrame = this._onXRFrame.bind(this);
    this._onPreviewFrame = this._onPreviewFrame.bind(this);
    window.addEventListener("resize", this._handleResize);
  }

  _emitState() {
    const selectedEntity = this.entityManager.get(this.entityManager.selectedId);
    this.onStateChange({
      running: this.isRunning,
      mode: this.mode,
      strokeCount: this.strokeManager.getStrokeCount(),
      drawMode: this.drawMode,
      airDistanceMeters: this.airDistanceMeters,
      phoneBrushDistanceMeters: this.phoneBrushDistanceMeters,
      editMode: this.editMode,
      zoneCount: this.zoneManager.count(),
      entityCount: this.entityManager.count(),
      selectedZoneId: this.zoneManager.selectedId,
      selectedEntityId: this.entityManager.selectedId,
      selectedEntityHasMotion: Boolean(selectedEntity && selectedEntity.motion),
      motionPlaying: Boolean(selectedEntity && selectedEntity.motion && selectedEntity.motionPlaying),
      pendingPick: this._pendingPick,
    });
  }

  _status(message) {
    this.onStatusChange({ message, mode: this._getHudModeLabel() });
  }

  _getModePrefix() {
    if (this.editMode === EDIT_MODES.ZONE) {
      return `구역 ${this.zoneManager.count()}`;
    }
    if (this.editMode === EDIT_MODES.ENTITY) {
      return `개체 ${this.entityManager.count()}`;
    }
    if (this.drawMode === DRAW_MODES.PHONE_BRUSH) {
      return `폰 붓(${this.phoneBrushDistanceMeters.toFixed(2)}m)`;
    }
    if (this.drawMode === DRAW_MODES.AIR) {
      return `공중(${this.airDistanceMeters.toFixed(1)}m)`;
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
      this.isRunning && this.editMode === EDIT_MODES.PAINT && this.drawMode === DRAW_MODES.PHONE_BRUSH;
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

    return null;
  }

  setDrawMode(nextMode) {
    const validModes = [DRAW_MODES.PHONE_BRUSH, DRAW_MODES.SURFACE, DRAW_MODES.AIR];
    if (!validModes.includes(nextMode)) return;
    if (this.drawMode === nextMode) return;

    this._finishCurrentStrokeAndUnlock();
    this.strokeManager.resetSmoothingState();
    this.drawMode = nextMode;
    this._syncBrushTipIndicatorVisibility();

    if (this.drawMode === DRAW_MODES.PHONE_BRUSH && this.isRunning) {
      const tip = this.getBrushTipWorldPoint();
      if (tip) {
        this.sceneManager.setBrushTipPosition(tip);
      }
      this.sceneManager.hideReticle();
    }

    this._emitState();
    this.onStatusChange({
      message:
        this.drawMode === DRAW_MODES.PHONE_BRUSH
          ? `폰 붓(${this.phoneBrushDistanceMeters.toFixed(2)}m) 모드 — 화면 아무 곳이나 누른 채 폰을 붓처럼 움직여 보세요.`
          : this.drawMode === DRAW_MODES.AIR
            ? `공중 모드(${this.airDistanceMeters.toFixed(1)}m 고정 거리)로 전환했습니다.`
            : "표면 모드(터치 시 평면 잠금)로 전환했습니다.",
      mode: `${this._getModePrefix()} · ${this._getSessionModeLabel()}`,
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
    this.hitTestManager.unlockSurfacePlane();
    this.strokeManager.endStroke();
  }

  _handleResize() {
    this.sceneManager.resize(this.mode === "ar");
  }

  async checkSupport() {
    if (!("xr" in navigator) || typeof navigator.xr.isSessionSupported !== "function") {
      return { arSupported: false, reason: "NO_NAVIGATOR_XR" };
    }
    try {
      const supported = await navigator.xr.isSessionSupported(XR_CONFIG.sessionMode);
      return { arSupported: Boolean(supported), reason: supported ? "OK" : "NOT_SUPPORTED" };
    } catch (err) {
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

      session.addEventListener("end", () => {
        this._cleanupAfterEnd("AR 세션이 종료되었습니다.", "대기 중");
      });

      this.refSpace = await session.requestReferenceSpace(XR_CONFIG.referenceSpaceType);
      await this.hitTestManager.initForSession(session);
      await this.sceneManager.renderer.xr.setSession(session);

      this._syncObjects();
      this._emitState();
      this.onStatusChange({
        message:
          this.editMode === EDIT_MODES.ZONE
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
    const cosPitch = Math.cos(this._previewPitch);
    const x = this._previewTarget.x + this._previewRadius * cosPitch * Math.sin(this._previewYaw);
    const y = this._previewTarget.y + this._previewRadius * Math.sin(this._previewPitch);
    const z = this._previewTarget.z + this._previewRadius * cosPitch * Math.cos(this._previewYaw);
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
    this._applyPreviewCameraOrbit();
    this._syncBrushTipIndicatorVisibility();
    this._syncObjects();

    if (this.editMode === EDIT_MODES.PAINT && this.drawMode === DRAW_MODES.PHONE_BRUSH) {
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
        this.editMode === EDIT_MODES.ZONE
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
    this._emitState();
    this.onStatusChange({
      message: "그린 선을 모두 지웠습니다.",
      mode: this._getHudModeLabel(),
    });
  }

  // ===================== 편집 탭 / 구역 / 개체 =====================

  setEditMode(nextMode) {
    const valid = [EDIT_MODES.PAINT, EDIT_MODES.ZONE, EDIT_MODES.ENTITY];
    if (!valid.includes(nextMode) || this.editMode === nextMode) return;

    this._finishCurrentStrokeAndUnlock();
    this._pendingPick = null;
    this._pickState = null;
    this._draggingEntityId = null;
    this.editMode = nextMode;
    this._syncBrushTipIndicatorVisibility();
    if (nextMode !== EDIT_MODES.PAINT) {
      this.sceneManager.setBrushTipVisible(false);
      this.sceneManager.hideReticle();
    }
    this._syncObjects();
    this._emitState();

    if (nextMode === EDIT_MODES.ZONE) {
      this._status(
        "구역 탭 — [구역 추가]를 누르면 화면 앞 바닥에 반투명 구역이 생깁니다. 탭해서 선택하고 [넓게]/[높게]/[삭제]로 다루세요."
      );
    } else if (nextMode === EDIT_MODES.ENTITY) {
      this._status(
        "개체 탭 — [큐브]/[구체]/[기둥]/[패널]로 배치하고, 개체를 탭해 선택한 뒤 [왕복]/[벽면]/[기둥] 이동을 지정하세요."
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

  _syncObjects() {
    this.sceneManager.syncZones(this.zoneManager.list(), {
      selectedId: this.zoneManager.selectedId,
      warningIds: this._warningZoneIds,
    });
    this.sceneManager.syncEntities(this.entityManager.list(), {
      selectedId: this.entityManager.selectedId,
      warningIds: this._warningEntityIds,
    });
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
    return this.zoneManager.list().map((zone) => ({
      id: zone.id,
      box: boxFromCenterSize(zone.center, zone.size),
    }));
  }

  addZone() {
    if (!this.isRunning) return { ok: false, reason: "idle" };

    // 마지막으로 짚은 화면 위치(없으면 중앙)를 기준으로 놓는다. AR에서는 중앙 reticle 지점을 쓴다.
    const point = this._surfacePoint(this._pointerNdc);
    if (!point) return { ok: false, reason: "noPoint" };

    const size = [...ZONE_CONFIG.defaultSize];
    const center = [point.x, point.y + size[1] / 2 + ZONE_CONFIG.floorOffsetMeters, point.z];
    const result = this.zoneManager.add({ center, size, allowPush: true });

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

    this._syncObjects();
    this._status(
      result.pushed
        ? `${result.zone.label} 생성 — 기존 구역과 겹쳐 옆으로 밀어 배치했습니다.`
        : `${result.zone.label} 생성 — 탭해서 선택하고 [넓게]/[높게]로 크기를 조절하세요.`
    );
    this._emitState();
    return result;
  }

  resizeSelectedZone(axis, direction) {
    const selectedId = this.zoneManager.selectedId;
    if (!selectedId) {
      this._status("먼저 구역을 탭해서 선택해 주세요.");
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

    this._syncObjects();
    const zone = this.zoneManager.get(selectedId);
    this._status(
      `${zone.label} 크기 ${zone.size[0].toFixed(1)}×${zone.size[1].toFixed(1)}×${zone.size[2].toFixed(1)}m`
    );
    this._emitState();
    return result;
  }

  deleteSelectedZone() {
    const selectedId = this.zoneManager.selectedId;
    if (!selectedId) {
      this._status("먼저 구역을 탭해서 선택해 주세요.");
      return false;
    }
    const zone = this.zoneManager.get(selectedId);
    const removed = this.zoneManager.remove(selectedId);
    // 구역을 지워도 개체는 남기고, 소속만 풀어 자유 배치로 되돌린다
    for (const entity of this.entityManager.entities) {
      if (entity.zoneId === selectedId) entity.zoneId = null;
    }
    this._syncObjects();
    this._status(removed ? `${zone ? zone.label : "구역"}을(를) 삭제했습니다.` : "삭제할 구역이 없습니다.");
    this._emitState();
    return removed;
  }

  clearZones() {
    this.zoneManager.removeAll();
    this.entityManager.removeAll();
    this._warningZoneIds = [];
    this._warningEntityIds = [];
    this._pendingPick = null;
    this._pickState = null;
    this._syncObjects();
    this._status("구역과 개체를 모두 지웠습니다.");
    this._emitState();
  }

  placeEntity(kind = ENTITY_CONFIG.KINDS.CUBE) {
    if (!this.isRunning) return { ok: false, reason: "idle" };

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

    const result = this.entityManager.place({
      kind,
      center: [point.x, centerY, point.z],
      zoneId: zone ? zone.id : null,
      container,
      extraObstacles,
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

    this._syncObjects();
    this._status(
      `${ENTITY_CONFIG.labels[kind] || "개체"} 배치 — 탭해서 선택하면 크기·이동을 지정할 수 있습니다.`
    );
    this._emitState();
    return result;
  }

  scaleSelectedEntity(factor) {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("먼저 개체를 탭해서 선택해 주세요.");
      return { ok: false, reason: "noSelection" };
    }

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

    this._syncObjects();
    this._status(
      `크기 ${result.entity.size[0].toFixed(2)}×${result.entity.size[1].toFixed(2)}×${result.entity.size[2].toFixed(2)}m`
    );
    this._emitState();
    return result;
  }

  deleteSelectedEntity() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity) {
      this._status("먼저 개체를 탭해서 선택해 주세요.");
      return false;
    }
    const removed = this.entityManager.remove(entity.id);
    this._syncObjects();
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

    if (type === MOTION_TYPES.POINT_TO_POINT) {
      this._pendingPick = "motionA";
      this._pickState = { type, a: null };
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

  toggleSelectedMotion() {
    const entity = this.entityManager.get(this.entityManager.selectedId);
    if (!entity || !entity.motion) {
      this._status("선택한 개체에 이동 규칙이 없습니다 — [왕복]/[벽면]/[기둥]으로 먼저 지정하세요.");
      return false;
    }
    const updated = this.entityManager.toggleMotion(entity.id);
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
    this.advanceMotions(dt);
    this._clearExpiredWarnings();
  }

  _frameDelta(time) {
    const now = typeof time === "number" && Number.isFinite(time) && time > 0 ? time : Date.now();
    const last = this._lastFrameMs;
    this._lastFrameMs = now;
    if (!last) return 0;
    const deltaSeconds = (now - last) / 1000;
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return 0;
    return Math.min(deltaSeconds, MOTION_CONFIG.maxFrameStepSeconds);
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
    this.entityManager.setMotion(entity.id, motion);
    this._pendingPick = null;
    this._pickState = null;
    this._syncObjects();
    this._status(message);
    this._emitState();
    return motion;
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
        const entity = this.entityManager.get(hit.id);
        this._syncObjects();
        this._status(
          `${ENTITY_CONFIG.labels[entity.kind] || "개체"} 선택 — ${
            entity.motion ? describeMotion(entity.motion) + (entity.motionPlaying ? " 재생 중" : " 일시정지") : "이동 규칙 없음"
          } · [크게]/[작게]/[삭제], [왕복]/[벽면]/[기둥]`
        );
      } else {
        this.entityManager.select(null);
        this._syncObjects();
        this._status("선택을 풀었습니다 — 개체를 탭하면 선택됩니다.");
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
      this._pickState = { type: MOTION_TYPES.POINT_TO_POINT, a: this._clampPointForEntity(entity, point) };
      this._pendingPick = "motionB";
      this._emitState();
      this._status("시작점을 잡았습니다 — 이제 도착점을 탭하세요.");
      return;
    }

    if (kind === "motionB") {
      const point = this._surfacePoint(ndc);
      if (!point || !this._pickState || !this._pickState.a) return;
      const a = this._pickState.a;
      const b = this._clampPointForEntity(entity, point);
      const motion = createPointToPointMotion({ a, b });
      this._applyMotionToSelectedEntity(
        motion,
        `${describeMotion(motion)} 시작 — 개체가 두 지점 사이를 왕복합니다. [재생]으로 멈추거나 다시 시작할 수 있습니다.`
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

  _dragEntityToPointer(pointer) {
    const entity = this.entityManager.get(this._draggingEntityId);
    if (!entity) {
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

    const result = this.entityManager.moveTo(
      entity.id,
      [point.x, entity.center[1], point.z],
      { container: this._zoneContainerFor(entity), extraObstacles: this._extraObstaclesFor(entity) }
    );

    if (!result.ok) {
      this._flashWarning({
        entityIds: result.blockedBy,
        message: "다른 개체와 겹칩니다 — 여기로는 옮길 수 없습니다.",
      });
      return;
    }

    this._syncObjects();
    this._emitState();
  }

  _handleDrawStart(pointer) {
    if (!this.isRunning) return;
    this._latestPointer = { ...pointer };
    this._pointerNdc = { ndcX: pointer.ndcX ?? 0, ndcY: pointer.ndcY ?? 0 };
    this._pointerStartNdc = { ...this._pointerNdc };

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
        this.strokeManager.beginStroke(tip, { width: this.phoneBrushStrokeWidth });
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
        this.strokeManager.beginStroke(hit.position);
        this.sceneManager.setReticleFromPosition(hit.position, false);
        this._emitState();
      }
      return;
    }

    const airPoint = this.getBrushTipWorldPoint(pointer);
    if (airPoint) {
      this._waitingForSurfaceLock = false;
      this._isStrokeActive = true;
      this.strokeManager.beginStroke(airPoint);
      this.sceneManager.setReticleFromPosition(airPoint, true);
      this._emitState();
    }
  }

  _handleDrawMove(pointer) {
    if (!this.isRunning) return;
    this._latestPointer = { ...pointer };
    this._pointerNdc = { ndcX: pointer.ndcX ?? 0, ndcY: pointer.ndcY ?? 0 };

    if (this.editMode !== EDIT_MODES.PAINT) {
      if (this._draggingEntityId) {
        this._dragEntityToPointer(pointer);
        return;
      }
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
          this.strokeManager.appendPoint(lockedPoint);
          this.sceneManager.setReticleFromPosition(lockedPoint, false);
        }
      }
      return;
    }

    if (this.drawMode === DRAW_MODES.AIR && this._isStrokeActive) {
      const airPoint = this.getBrushTipWorldPoint(pointer);
      if (airPoint) {
        this.strokeManager.appendPoint(airPoint);
        this.sceneManager.setReticleFromPosition(airPoint, true);
      }
    }
  }

  _handleDrawEnd() {
    const wasEditMode = this.editMode !== EDIT_MODES.PAINT;
    const movedDistance = this._pointerStartNdc
      ? Math.hypot(
          this._pointerNdc.ndcX - this._pointerStartNdc.ndcX,
          this._pointerNdc.ndcY - this._pointerStartNdc.ndcY
        )
      : Number.POSITIVE_INFINITY;
    const wasTap = movedDistance < TAP_MOVE_THRESHOLD;

    if (wasEditMode) {
      const wasDragging = Boolean(this._draggingEntityId);
      this._draggingEntityId = null;
      this._pointerStartNdc = null;
      if (wasTap && !wasDragging && this.isRunning) {
        this._handleTap();
      } else if (wasDragging) {
        this._emitState();
      }
      return;
    }

    this._pointerStartNdc = null;
    const hadActiveOrWaiting = this._isStrokeActive || this._waitingForSurfaceLock;
    this._finishCurrentStrokeAndUnlock();
    if (hadActiveOrWaiting) {
      this._emitState();
    }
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
        this.strokeManager.beginStroke(tip, { width: this.phoneBrushStrokeWidth });
        this._emitState();
      } else {
        const appended = this.strokeManager.appendPoint(tip);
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
    this._updateObjectFrame(dt);

    if (this.editMode !== EDIT_MODES.PAINT) {
      // 구역·개체 탭: 그리지 않고, 탭 지점용 표면(hit-test)만 계속 갱신한다
      this.sceneManager.setBrushTipVisible(false);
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
        this.strokeManager.beginStroke(touchSurfaceHit.position);
        this.sceneManager.setReticleFromPosition(touchSurfaceHit.position, false);
        this._emitState();
      } else if (this._isStrokeActive && this._latestPointer) {
        const lockedPoint = this.getBrushTipWorldPoint(this._latestPointer);
        if (lockedPoint) {
          this.strokeManager.appendPoint(lockedPoint);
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
          this.strokeManager.appendPoint(airPoint);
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
    this._updateObjectFrame(dt);

    if (this.editMode !== EDIT_MODES.PAINT) {
      this.sceneManager.setBrushTipVisible(false);
      this.sceneManager.render();
      this.previewRafId = requestAnimationFrame(this._onPreviewFrame);
      return;
    }

    if (this.drawMode === DRAW_MODES.PHONE_BRUSH) {
      this._updatePhoneBrushFrame();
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

    this.sceneManager.renderer.setAnimationLoop(null);
    this._finishCurrentStrokeAndUnlock();
    this.strokeManager.resetSmoothingState();
    this.hitTestManager.dispose();
    this.pointerManager.reset();
    this.sceneManager.teardownPreviewEnvironment();
    this.sceneManager.hideCanvas();

    this._lastARFrame = null;
    this.xrSession = null;
    this.refSpace = null;
    this.isRunning = false;
    this.mode = "idle";
    this._pendingPick = null;
    this._pickState = null;
    this._draggingEntityId = null;
    this._pointerStartNdc = null;
    this._lastSurfaceHit = null;
    this._lastFrameMs = 0;
    this._warningZoneIds = [];
    this._warningEntityIds = [];
    this._warningUntil = 0;

    this._emitState();
    this.onStatusChange({
      message,
      mode: `${this._getModePrefix()} · ${modeLabel}`,
    });
  }
}
