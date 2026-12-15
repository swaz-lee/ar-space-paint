// [MODULE] src/core/xr-session.js — WebXR/미리보기 세션 수명주기, 프레임 루프 및 입력·hit-test·선 렌더링 연결

import { XR_CONFIG } from "../config.js";
import { HitTestManager } from "./hit-test.js";
import { AnchorManager } from "./anchor.js";
import { SceneManager } from "../render/scene.js";
import { StrokeManager } from "../render/stroke.js";
import { PointerInputManager } from "../input/pointer.js";

export class XRSessionController {
  constructor({ container, overlayRoot, onStatusChange, onStateChange }) {
    this.container = container;
    this.overlayRoot = overlayRoot;
    this.onStatusChange = onStatusChange || (() => {});
    this.onStateChange = onStateChange || (() => {});

    this.sceneManager = new SceneManager(container, overlayRoot);
    this.hitTestManager = new HitTestManager();
    this.anchorManager = new AnchorManager();
    this.strokeManager = new StrokeManager(
      this.sceneManager.strokeGroup,
      this.anchorManager
    );

    this.xrSession = null;
    this.refSpace = null;
    this.previewRafId = null;
    this.isRunning = false;
    this.mode = "idle"; // 'idle' | 'ar' | 'preview'

    this._pendingStrokeStart = false;
    this._isDrawing = false;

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
        mode: "AR 미지원",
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
      this._pendingStrokeStart = false;
      this._isDrawing = false;

      this.sceneManager.showCanvas(true);

      session.addEventListener("end", () => {
        this._cleanupAfterEnd("AR 세션이 종료되었습니다.", "대기 중");
      });

      this.refSpace = await session.requestReferenceSpace(XR_CONFIG.referenceSpaceType);
      await this.hitTestManager.initForSession(session);
      await this.sceneManager.renderer.xr.setSession(session);

      this.onStateChange({
        running: true,
        mode: "ar",
        strokeCount: this.strokeManager.getStrokeCount(),
      });
      this.onStatusChange({
        message: "AR 시작됨 — 바닥을 비춘 뒤 화면을 터치·드래그해 선을 그려 보세요.",
        mode: "AR 실행 중",
      });

      this.sceneManager.renderer.setAnimationLoop(this._onXRFrame);
    } catch (err) {
      this._cleanupAfterEnd(
        `AR 시작 실패: ${err?.message || "권한 또는 센서 상태를 확인해 주세요."}`,
        "오류"
      );
    }
  }

  startPreview() {
    if (this.isRunning) return;

    this.mode = "preview";
    this.isRunning = true;
    this._pendingStrokeStart = false;
    this._isDrawing = false;

    this.sceneManager.showCanvas(false);
    this.sceneManager.setupPreviewEnvironment();

    const centerHit = this.hitTestManager.hitTestPreview(0, 0, this.sceneManager.camera);
    if (centerHit) {
      this.sceneManager.setReticleFromPosition(centerHit.position, centerHit.isFallback);
    }

    this.onStateChange({
      running: true,
      mode: "preview",
      strokeCount: this.strokeManager.getStrokeCount(),
    });
    this.onStatusChange({
      message: "미리보기 모드 — 화면을 드래그하면 가상 바닥 위에 3D 선이 그려집니다.",
      mode: "미리보기",
    });

    this.previewRafId = requestAnimationFrame(this._onPreviewFrame);
  }

  clearStrokes() {
    this._pendingStrokeStart = false;
    this._isDrawing = false;
    this.strokeManager.clearAll();
    this.onStateChange({
      running: this.isRunning,
      mode: this.mode,
      strokeCount: 0,
    });
    this.onStatusChange({
      message: "그린 선을 모두 지웠습니다.",
      mode: this.mode === "ar" ? "AR 실행 중" : this.mode === "preview" ? "미리보기" : "대기 중",
    });
  }

  _handleDrawStart(pointer) {
    if (!this.isRunning) return;

    if (this.mode === "ar") {
      // AR은 다음 XRFrame 안에서 최신 hit-test 결과로 시작점을 확정
      this._pendingStrokeStart = true;
      this._isDrawing = true;
      return;
    }

    if (this.mode === "preview") {
      const hit = this.hitTestManager.hitTestPreview(
        pointer.ndcX,
        pointer.ndcY,
        this.sceneManager.camera
      );
      if (hit) {
        this._isDrawing = true;
        this.sceneManager.setReticleFromPosition(hit.position, hit.isFallback);
        this.strokeManager.beginStroke(hit.position);
        this.onStateChange({
          running: true,
          mode: "preview",
          strokeCount: this.strokeManager.getStrokeCount(),
        });
      }
    }
  }

  _handleDrawMove(pointer) {
    if (!this.isRunning || !this._isDrawing) return;

    if (this.mode === "preview") {
      const hit = this.hitTestManager.hitTestPreview(
        pointer.ndcX,
        pointer.ndcY,
        this.sceneManager.camera
      );
      if (hit) {
        this.sceneManager.setReticleFromPosition(hit.position, hit.isFallback);
        this.strokeManager.appendPoint(hit.position);
      }
    }
  }

  _handleDrawEnd() {
    if (!this._isDrawing && !this._pendingStrokeStart) return;

    this._pendingStrokeStart = false;
    this._isDrawing = false;
    this.strokeManager.endStroke();

    this.onStateChange({
      running: this.isRunning,
      mode: this.mode,
      strokeCount: this.strokeManager.getStrokeCount(),
    });
  }

  _onXRFrame(time, frame) {
    if (!frame || !this.isRunning || this.mode !== "ar") return;

    const activePointer = this._isDrawing ? this.pointerManager.getLatestPointer() : null;
    const { reticlePose, pointerHit } = this.hitTestManager.updateARFrame(
      frame,
      this.refSpace,
      this.sceneManager.camera,
      activePointer
    );

    if (reticlePose) {
      this.sceneManager.setReticleFromMatrix(reticlePose.matrixArray, false);
    } else if (!this._isDrawing) {
      this.sceneManager.hideReticle();
    }

    if (this._isDrawing && pointerHit) {
      this.sceneManager.setReticleFromPosition(pointerHit.position, pointerHit.isFallback);

      if (this._pendingStrokeStart) {
        this._pendingStrokeStart = false;
        this.strokeManager.beginStroke(pointerHit.position);
        this.onStateChange({
          running: true,
          mode: "ar",
          strokeCount: this.strokeManager.getStrokeCount(),
        });
      } else {
        this.strokeManager.appendPoint(pointerHit.position);
      }
    }

    if (this._isDrawing) {
      this.onStatusChange({
        message: pointerHit?.isFallback
          ? "평면 미인식 — 카메라 정면 고정 거리 기준으로 선을 그리는 중입니다."
          : "공간 표면 위에 3D 선을 그리는 중입니다.",
        mode: "그리기 중",
      });
    } else {
      this.onStatusChange({
        message: reticlePose
          ? "평면 감지됨 — 화면을 터치·드래그하면 선이 공간에 고정됩니다."
          : "평면 탐색 중… 지금 터치하면 카메라 정면 거리로 바로 그려집니다.",
        mode: reticlePose ? "평면 감지됨" : "탐색 중",
      });
    }

    this.sceneManager.render();
  }

  _onPreviewFrame() {
    if (!this.isRunning || this.mode !== "preview") return;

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
    this.hitTestManager.dispose();
    this.pointerManager.reset();
    this.sceneManager.teardownPreviewEnvironment();
    this.sceneManager.hideCanvas();

    this.xrSession = null;
    this.refSpace = null;
    this._pendingStrokeStart = false;
    this._isDrawing = false;
    this.isRunning = false;
    this.mode = "idle";

    this.onStateChange({
      running: false,
      mode: "idle",
      strokeCount: this.strokeManager.getStrokeCount(),
    });
    this.onStatusChange({ message, mode: modeLabel });
  }
}