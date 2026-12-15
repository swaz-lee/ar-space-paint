// [MODULE] src/core/xr-session.js — 세션 관리, 폰 붓(0.45m)/표면 잠금/공중 고정 거리 분기 및 getBrushTipWorldPoint() 통합

import * as THREE from "three";
import { XR_CONFIG, DRAW_MODES, DRAW_CONFIG } from "../config.js";
import { HitTestManager } from "./hit-test.js";
import { AnchorManager } from "./anchor.js";
import { SceneManager } from "../render/scene.js";
import { StrokeManager, smoothPointEMA } from "../render/stroke.js";
import { PointerInputManager } from "../input/pointer.js";

export class XRSessionController {
  constructor({ container, overlayRoot, onStatusChange, onStateChange }) {
    this.container = container;
    this.overlayRoot = overlayRoot;
    this.onStatusChange = onStatusChange || (() => {});
    this.onStateChange = onStateChange || (() => {});

    this.drawMode = DRAW_CONFIG.defaultMode; // 'phoneBrush' | 'surface' | 'air'
    this.airDistanceMeters = DRAW_CONFIG.defaultAirDistanceMeters;
    this.phoneBrushDistanceMeters = DRAW_CONFIG.phoneBrushDistanceMeters;
    this.phoneBrushStrokeWidth = DRAW_CONFIG.phoneBrushStrokeWidth;
    this.smoothPoint = smoothPointEMA;

    this.sceneManager = new SceneManager(container, overlayRoot);
    this.hitTestManager = new HitTestManager();
    this.anchorManager = new AnchorManager();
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
    this.onStateChange({
      running: this.isRunning,
      mode: this.mode,
      strokeCount: this.strokeManager.getStrokeCount(),
      drawMode: this.drawMode,
      airDistanceMeters: this.airDistanceMeters,
      phoneBrushDistanceMeters: this.phoneBrushDistanceMeters,
    });
  }

  _getModePrefix() {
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

  _syncBrushTipIndicatorVisibility() {
    const showTip = this.isRunning && this.drawMode === DRAW_MODES.PHONE_BRUSH;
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
      this._finishCurrentStrokeAndUnlock();
      this._syncBrushTipIndicatorVisibility();

      this.sceneManager.showCanvas(true);

      session.addEventListener("end", () => {
        this._cleanupAfterEnd("AR 세션이 종료되었습니다.", "대기 중");
      });

      this.refSpace = await session.requestReferenceSpace(XR_CONFIG.referenceSpaceType);
      await this.hitTestManager.initForSession(session);
      await this.sceneManager.renderer.xr.setSession(session);

      this._emitState();
      this.onStatusChange({
        message:
          this.drawMode === DRAW_MODES.PHONE_BRUSH
            ? "AR 시작됨 — 화면 아무 곳이나 누른 채 폰을 붓처럼 휘둘러 그려 보세요."
            : this.drawMode === DRAW_MODES.AIR
              ? `AR 시작됨 — 공중(${this.airDistanceMeters.toFixed(1)}m)에서 화면을 드래그해 그려 보세요.`
              : "AR 시작됨 — 바닥/벽 평면을 비춘 뒤 터치·드래그로 평면을 잠그고 그려 보세요.",
        mode: `${this._getModePrefix()} · AR 실행 중`,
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
    this._finishCurrentStrokeAndUnlock();

    this._previewYaw = 0;
    this._previewPitch = 0.6;

    this.sceneManager.showCanvas(false);
    this.sceneManager.setupPreviewEnvironment();
    this._applyPreviewCameraOrbit();
    this._syncBrushTipIndicatorVisibility();

    if (this.drawMode === DRAW_MODES.PHONE_BRUSH) {
      const tip = this.getBrushTipWorldPoint();
      if (tip) {
        this.sceneManager.setBrushTipPosition(tip);
      }
      this.sceneManager.hideReticle();
    } else {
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
        this.drawMode === DRAW_MODES.PHONE_BRUSH
          ? "미리보기 폰 붓(0.45m) — 누른 채 드래그하면 시점이 회전하며 붓끝 궤적이 그려집니다."
          : this.drawMode === DRAW_MODES.AIR
            ? `미리보기 공중 모드(${this.airDistanceMeters.toFixed(1)}m) — 드래그해 그려 보세요.`
            : "미리보기 표면 모드 — 드래그하면 가상 바닥 평면에 잠긴 채 그려집니다.",
      mode: `${this._getModePrefix()} · 미리보기`,
    });

    this.previewRafId = requestAnimationFrame(this._onPreviewFrame);
  }

  clearStrokes() {
    this._finishCurrentStrokeAndUnlock();
    this.strokeManager.clearAll();
    this._emitState();
    this.onStatusChange({
      message: "그린 선을 모두 지웠습니다.",
      mode: `${this._getModePrefix()} · ${this._getSessionModeLabel()}`,
    });
  }

  _handleDrawStart(pointer) {
    if (!this.isRunning) return;
    this._latestPointer = { ...pointer };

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

  _onPreviewFrame() {
    if (!this.isRunning || this.mode !== "preview") return;

    if (this.sceneManager.camera) {
      this.sceneManager.camera.updateMatrixWorld();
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

    this._emitState();
    this.onStatusChange({
      message,
      mode: `${this._getModePrefix()} · ${modeLabel}`,
    });
  }
}