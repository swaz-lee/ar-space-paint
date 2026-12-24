// [MODULE] src/render/scene.js — Three.js 씬, 카메라, 렌더러, 조명, reticle, 붓끝 인디케이터, 선 그룹, 구역 박스와 개체 메시 관리

import * as THREE from "three";
import { XR_CONFIG, HIT_TEST_CONFIG, ZONE_CONFIG, ENTITY_CONFIG, GEO_CONFIG, SLATE_CONFIG, UX_CONFIG, TEXT_CONFIG, GAZE_CONFIG, ASSET_CONFIG, STAGE_CONFIG, GIZMO_CONFIG, MODEL_CONFIG, PEN_CONFIG } from "../config.js";
import { createLabelTexture, labelTextureKey } from "./text-texture.js";
import { getImageTexture, imageTextureKey } from "./image-texture.js";
import { GizmoView } from "./gizmo-view.js";
import { getModelObject } from "./model-loader.js";
import { resolveModelStyle, normalizeModelParts, normalizeClip } from "../core/model-edit.js";

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_BOX_EDGES = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));

function makeZoneColor(color) {
  return new THREE.Color(color);
}

export class SceneManager {
  constructor(container, overlayRoot) {
    this.container = container;
    this.overlayRoot = overlayRoot;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      70,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.01,
      50
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    // 0.24.0 — 모델 클리핑 컷(THREE.Plane)을 쓰려면 로컬 클리핑을 켬다
    this.renderer.localClippingEnabled = true;
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType(XR_CONFIG.referenceSpaceType);

    const canvas = this.renderer.domElement;
    canvas.style.position = "absolute";
    canvas.style.inset = "0";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "none";
    canvas.style.touchAction = "none";
    this.container.insertBefore(canvas, this.overlayRoot);

    const ambientLight = new THREE.AmbientLight(0xffffff, 1.15);
    this.scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.85);
    dirLight.position.set(1, 3, 2);
    this.scene.add(dirLight);

    // 무대 조명(0.22.0) — 하늘/땅 반구광 + 반대편 림 라이트로 입체감을 준다
    this.ambientLight = ambientLight;
    this.dirLight = dirLight;
    this.hemiLight = new THREE.HemisphereLight(0x2a3a55, 0x0b0e15, 0.5);
    this.scene.add(this.hemiLight);
    this.rimLight = new THREE.DirectionalLight(0x5ce1e6, 0.3);
    this.rimLight.position.set(-2.2, 1.4, -1.8);
    this.scene.add(this.rimLight);
    this.stageTheme = STAGE_CONFIG.defaultTheme;
    this.isARMode = false;
    this._glowTexture = null;
    this._glowTextureReady = false;

    this.strokeGroup = new THREE.Group();
    this.strokeGroup.name = "strokeGroup";
    this.scene.add(this.strokeGroup);

    // 공간 구역(반투명 박스)과 그 경계선
    this.zoneGroup = new THREE.Group();
    this.zoneGroup.name = "zoneGroup";
    this.scene.add(this.zoneGroup);

    // 배치한 3D 개체들
    this.entityGroup = new THREE.Group();
    this.entityGroup.name = "entityGroup";
    this.scene.add(this.entityGroup);

    // 기준점(GPS 앵커) 시각화 — 오차 반경 링과 기준점 마커
    this.geoGroup = new THREE.Group();
    this.geoGroup.name = "geoGroup";
    this.scene.add(this.geoGroup);
    this._geoRing = null;
    this._geoMarker = null;
    this.contentOffset = [0, 0, 0];

    const ringGeo = new THREE.RingGeometry(
      HIT_TEST_CONFIG.reticleInnerRadius,
      HIT_TEST_CONFIG.reticleOuterRadius,
      36
    );
    ringGeo.rotateX(-Math.PI / 2);
    this.reticleMaterial = new THREE.MeshBasicMaterial({
      color: HIT_TEST_CONFIG.reticleColor,
      side: THREE.DoubleSide,
    });
    this.reticle = new THREE.Mesh(ringGeo, this.reticleMaterial);
    this.reticle.matrixAutoUpdate = false;
    this.reticle.visible = false;
    this.scene.add(this.reticle);

    this.brushTipIndicator = null;
    this.ensureBrushTipIndicator();

    this.previewGrid = null;
    this._zoneMeshes = new Map();
    this._entityMeshes = new Map();
    this._pickRaycaster = new THREE.Raycaster();

    // 3D 기즈모·인식 하이라이트 (0.23.0)
    this.gizmoView = new GizmoView(this.scene);
    // S펜 호버 미리보기 링 (0.25.0)
    this.penHover = null;
    this._penHoverParts = null;
  }

  /** S펜 호버 미리보기 링 — 접촉 없이 펜을 띄우면 3D 붓끝·표면 타겟에 링을 보여 준다 */
  ensurePenHoverIndicator() {
    if (this.penHover) return this.penHover;
    const group = new THREE.Group();
    group.name = "penHoverIndicator";
    const ringGeo = new THREE.RingGeometry(0.78, 1.0, PEN_CONFIG.hoverSegments || 40);
    const ringMat = new THREE.MeshBasicMaterial({
      color: PEN_CONFIG.hoverColor,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.renderOrder = 30;
    group.add(ring);
    const dotGeo = new THREE.CircleGeometry(0.16, 20);
    const dotMat = new THREE.MeshBasicMaterial({
      color: PEN_CONFIG.hoverColor,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.renderOrder = 31;
    group.add(dot);
    group.visible = false;
    this.scene.add(group);
    this.penHover = group;
    this._penHoverParts = { ring, ringMat, dot, dotMat };
    return group;
  }

  /** S펜 호버 링 상태 — 위치·반지름(필압)·색(사이드 버튼)·기울기 */
  setPenHover({ visible = false, position = null, radius = PEN_CONFIG.hoverRadiusMeters, color = null, pressure = 0.5, tiltRad = 0 } = {}) {
    const group = this.ensurePenHoverIndicator();
    if (!group) return;
    if (!visible || !position) {
      group.visible = false;
      return;
    }
    group.visible = true;
    group.position.set(position[0], position[1], position[2]);
    const r = Math.max(0.02, Number(radius) || PEN_CONFIG.hoverRadiusMeters) * (0.8 + 0.35 * Math.max(0, Math.min(1, pressure)));
    // 기울기 반영 — 펜을 기울인 만큼 링을 살짝 납작하게 만들어 각도를 읽을 수 있게 한다
    const squash = 1 + Math.min(0.45, Math.abs(Math.sin(tiltRad || 0)) * 0.45);
    group.scale.set(r * squash, r, r);
    if (this.camera) group.quaternion.copy(this.camera.quaternion);
    const hex = color !== null && color !== undefined ? color : PEN_CONFIG.hoverColor;
    if (this._penHoverParts) {
      this._penHoverParts.ringMat.color.setHex(hex);
      this._penHoverParts.dotMat.color.setHex(hex);
    }
  }

  ensureBrushTipIndicator() {
    if (this.brushTipIndicator) return this.brushTipIndicator;

    const tipGroup = new THREE.Group();
    tipGroup.name = "brushTipIndicator";

    const sphereGeo = new THREE.SphereGeometry(HIT_TEST_CONFIG.brushTipSphereRadius, 20, 16);
    const sphereMat = new THREE.MeshBasicMaterial({
      color: HIT_TEST_CONFIG.brushTipColor,
    });
    const sphereMesh = new THREE.Mesh(sphereGeo, sphereMat);
    sphereMesh.name = "brushTipSphere";
    tipGroup.add(sphereMesh);

    const outerRingGeo = new THREE.RingGeometry(
      HIT_TEST_CONFIG.brushTipRingInnerRadius,
      HIT_TEST_CONFIG.brushTipRingOuterRadius,
      32
    );
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: HIT_TEST_CONFIG.brushTipColor,
      side: THREE.DoubleSide,
    });
    const outerRingMesh = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRingMesh.name = "brushTipRing";
    tipGroup.add(outerRingMesh);

    tipGroup.visible = false;
    this.scene.add(tipGroup);
    this.brushTipIndicator = tipGroup;
    return this.brushTipIndicator;
  }

  setBrushTipPosition(worldPos) {
    const tip = this.ensureBrushTipIndicator();
    if (!worldPos) return;
    tip.position.copy(worldPos);
    tip.quaternion.copy(this.camera.quaternion);
    tip.updateMatrix();
  }

  setBrushTipVisible(visible) {
    const tip = this.ensureBrushTipIndicator();
    tip.visible = Boolean(visible);
  }

  getCanvas() {
    return this.renderer.domElement;
  }

  showCanvas(isAR) {
    this.isARMode = Boolean(isAR);
    this.renderer.xr.enabled = isAR;
    this.renderer.domElement.style.display = "block";
    if (!isAR) {
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    }
    this.setStageTheme(this.stageTheme, { isAR: this.isARMode });
  }

  hideCanvas() {
    this.reticle.visible = false;
    this.setBrushTipVisible(false);
    this.setGeoAnchor({ visible: false });
    this.renderer.domElement.style.display = "none";
  }

  // ===================== 무대 테마 — 조명·안개·바닥·글로우 (0.22.0) =====================

  /** 방사형 글로우 텍스처 — 캔버스가 없으면 null(색판 가산 혼합으로 대체) */
  getGlowTexture() {
    if (this._glowTextureReady) return this._glowTexture;
    this._glowTextureReady = true;
    if (typeof document === "undefined" || typeof document.createElement !== "function") {
      this._glowTexture = null;
      return null;
    }
    try {
      const size = 128;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
      if (!ctx || typeof ctx.createRadialGradient !== "function") {
        this._glowTexture = null;
        return null;
      }
      const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      gradient.addColorStop(0, "rgba(255,255,255,0.95)");
      gradient.addColorStop(0.35, "rgba(255,255,255,0.35)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
      const texture = new THREE.CanvasTexture(canvas);
      if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
      this._glowTexture = texture;
    } catch (_) {
      this._glowTexture = null;
    }
    return this._glowTexture;
  }

  /** 무대 테마 적용 — 미드나잇 / 네온 / 자연광. AR 에서는 안개를 끈다(현실 카메라를 흐리지 않게) */
  setStageTheme(themeId, { isAR = null } = {}) {
    const theme = STAGE_CONFIG.themes.find((t) => t.id === themeId) || STAGE_CONFIG.themes[0];
    this.stageTheme = theme.id;
    if (isAR !== null) this.isARMode = Boolean(isAR);

    if (this.ambientLight) {
      this.ambientLight.intensity = theme.ambient + 0.4;
      this.ambientLight.color.setHex(theme.sky);
    }
    if (this.dirLight) {
      this.dirLight.intensity = theme.sunIntensity;
      this.dirLight.color.setHex(theme.sun);
    }
    if (this.hemiLight) {
      this.hemiLight.color.setHex(theme.sky);
      this.hemiLight.groundColor.setHex(theme.ground);
      this.hemiLight.intensity = 0.55;
    }
    if (this.rimLight) {
      this.rimLight.color.setHex(theme.rim);
      this.rimLight.intensity = theme.rimIntensity;
    }
    if (this.isARMode) {
      this.scene.fog = null;
    } else {
      this.scene.fog = new THREE.FogExp2(theme.fog, theme.fogDensity);
    }
    if (this.renderer) {
      if (THREE.ACESFilmicToneMapping !== undefined) this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = theme.exposure;
      if (THREE.SRGBColorSpace && "outputColorSpace" in this.renderer) this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    this._applyStageFloor(theme);
    if (this.shadowGroup) this.shadowGroup.visible = !this.isARMode;
    return theme;
  }

  /** 미리보기 바닥 무대 — 어두운 원판 + 발광 동심 링(공간의 '바닥'과 깊이감을 만든다) */
  _applyStageFloor(theme) {
    if (!this.stageGroup && !this.previewGrid) return;
    if (!this.stageGroup) {
      const group = new THREE.Group();
      group.name = "stageFloor";
      const floorY = HIT_TEST_CONFIG.fallbackFloorHeightMeters - 0.004;
      const discGeo = new THREE.CircleGeometry(3.6, 64);
      discGeo.rotateX(-Math.PI / 2);
      const discMat = new THREE.MeshBasicMaterial({ color: theme.floor, transparent: true, opacity: 0.55, depthWrite: false });
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.name = "stageDisc";
      disc.position.y = floorY;
      group.add(disc);

      const ringMat = () =>
        new THREE.MeshBasicMaterial({ color: theme.glow, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
      const rings = [1.15, 2.35, 3.3].map((radius, index) => {
        const geo = new THREE.RingGeometry(radius - 0.012, radius + 0.012, 96);
        geo.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geo, ringMat());
        mesh.position.y = floorY + 0.002 + index * 0.0005;
        mesh.name = `stageRing${index}`;
        group.add(mesh);
        return mesh;
      });
      const glowGeo = new THREE.RingGeometry(0.0, 1.1, 64);
      glowGeo.rotateX(-Math.PI / 2);
      const glowMat = new THREE.MeshBasicMaterial({ color: theme.glow, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending });
      const centerGlow = new THREE.Mesh(glowGeo, glowMat);
      centerGlow.position.y = floorY + 0.001;
      centerGlow.name = "stageCenterGlow";
      group.add(centerGlow);

      this.scene.add(group);
      this.stageGroup = group;
      this._stageFloorParts = { disc, discMat, rings, centerGlow, glowMat };
    }
    const parts = this._stageFloorParts;
    if (!parts) return;
    parts.discMat.color.setHex(theme.floor);
    parts.glowMat.color.setHex(theme.glow);
    for (const ring of parts.rings) ring.material.color.setHex(theme.glow);
    parts.centerGlow.material.color.setHex(theme.glow);
    this.stageGroup.visible = !this.isARMode;
  }

  setupPreviewEnvironment() {
    this.camera.position.set(0, 0.85, 1.85);
    this.camera.lookAt(0, HIT_TEST_CONFIG.fallbackFloorHeightMeters, -0.7);

    if (!this.previewGrid) {
      this.previewGrid = new THREE.GridHelper(4, 16, 0x3b495e, 0x222936);
      this.previewGrid.name = "previewGrid";
      this.previewGrid.position.y = HIT_TEST_CONFIG.fallbackFloorHeightMeters;
      this.scene.add(this.previewGrid);
    }
    // 무대 바닥·조명을 지금 테마로 맞춘다(안개 포함)
    this.isARMode = false;
    this.setStageTheme(this.stageTheme, { isAR: false });
  }

  teardownPreviewEnvironment() {
    if (this.previewGrid) {
      this.scene.remove(this.previewGrid);
      this.previewGrid.geometry.dispose();
      this.previewGrid.material.dispose();
      this.previewGrid = null;
    }
    if (this.stageGroup) {
      this.scene.remove(this.stageGroup);
      this.stageGroup.traverse((node) => {
        if (node.geometry) node.geometry.dispose();
        if (node.material) node.material.dispose();
      });
      this.stageGroup = null;
      this._stageFloorParts = null;
    }
    if (this.shadowGroup) {
      this.scene.remove(this.shadowGroup);
      this.shadowGroup = null;
      this._shadowMeshes = null;
    }
    this.scene.fog = null;
  }

  /** 파일럿 주행용 넓은 바닥 격자·경계 (0.23.0 / 0.28.0 — 방 크기 실측에 맞춰 사각형 경계·격자 크기 변경) */
  setPilotFlightGrid(visible, { radius = 6, size = 30, divisions = 120, home = null, bounds = null } = {}) {
    if (visible) {
      const floorY = HIT_TEST_CONFIG.fallbackFloorHeightMeters + 0.001;
      const rect = bounds && bounds.shape === "rect" ? bounds : null;
      const key = `${size}:${divisions}:${radius}:${rect ? `${rect.halfWidth}x${rect.halfDepth}@${rect.center[0]},${rect.center[1]}` : "circle"}`;
      if (!this.flightGrid || this._flightGridKey !== key) {
        for (const old of [this.flightGrid, this.pilotHomeRing, this.flightRing, this.pilotBoundaryRect]) {
          if (!old) continue;
          this.scene.remove(old);
          if (old.geometry && typeof old.geometry.dispose === "function") old.geometry.dispose();
          if (old.material && typeof old.material.dispose === "function") {
            if (Array.isArray(old.material)) old.material.forEach((m) => m.dispose && m.dispose());
            else old.material.dispose();
          }
        }
        this.flightRing = null;
        this.pilotBoundaryRect = null;

        const grid = new THREE.GridHelper(size, divisions, 0x4a6080, 0x2a3a50);
        grid.name = "pilotFlightGrid";
        grid.position.y = floorY;
        this.scene.add(grid);
        this.flightGrid = grid;

        // 출발 지점(리셋 자리) 표시 — 넓은 격자에서 방향을 잃지 않게
        const homeGeo = new THREE.RingGeometry(0.26, 0.32, 48);
        homeGeo.rotateX(-Math.PI / 2);
        const homeRing = new THREE.Mesh(
          homeGeo,
          new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })
        );
        homeRing.name = "pilotHomeRing";
        homeRing.position.set(0, floorY + 0.006, 0);
        this.scene.add(homeRing);
        this.pilotHomeRing = homeRing;

        if (rect) {
          // 0.28.0 — 실제 방 크기의 사각형 주행 경계
          const cx = rect.center[0];
          const cz = rect.center[1];
          const hw = rect.halfWidth;
          const hd = rect.halfDepth;
          const points = [
            new THREE.Vector3(cx - hw, floorY + 0.004, cz - hd),
            new THREE.Vector3(cx + hw, floorY + 0.004, cz - hd),
            new THREE.Vector3(cx + hw, floorY + 0.004, cz + hd),
            new THREE.Vector3(cx - hw, floorY + 0.004, cz + hd),
            new THREE.Vector3(cx - hw, floorY + 0.004, cz - hd),
          ];
          const lineGeo = new THREE.BufferGeometry().setFromPoints(points);
          const line = new THREE.Line(
            lineGeo,
            new THREE.LineBasicMaterial({ color: 0x5ce1e6, transparent: true, opacity: 0.75 })
          );
          line.name = "pilotBoundaryRect";
          this.scene.add(line);
          this.pilotBoundaryRect = line;
        } else {
          const ringGeo = new THREE.RingGeometry(Math.max(0.5, radius - 0.02), Math.max(0.52, radius), 96);
          ringGeo.rotateX(-Math.PI / 2);
          const ring = new THREE.Mesh(
            ringGeo,
            new THREE.MeshBasicMaterial({ color: 0x5ce1e6, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
          );
          ring.name = "pilotBoundaryRing";
          ring.position.y = floorY + 0.004;
          this.scene.add(ring);
          this.flightRing = ring;
        }
        this._flightGridKey = key;
        this._flightGridParams = { size, divisions, radius, bounds: rect ? { ...rect } : null };
      }
      this.flightGrid.visible = true;
      if (this.flightRing) this.flightRing.visible = true;
      if (this.pilotBoundaryRect) this.pilotBoundaryRect.visible = true;
      if (this.pilotHomeRing) {
        this.pilotHomeRing.visible = true;
        if (Array.isArray(home) && home.length === 3) {
          this.pilotHomeRing.position.set(home[0], HIT_TEST_CONFIG.fallbackFloorHeightMeters + 0.006, home[2]);
        }
      }
      return;
    }
    if (this.flightGrid) this.flightGrid.visible = false;
    if (this.flightRing) this.flightRing.visible = false;
    if (this.pilotBoundaryRect) this.pilotBoundaryRect.visible = false;
    if (this.pilotHomeRing) this.pilotHomeRing.visible = false;
  }

  setReticleFromMatrix(matrixArray, isAirMode = false) {
    this.reticle.visible = true;
    this.reticle.matrix.fromArray(matrixArray);
    this.reticleMaterial.color.setHex(
      isAirMode ? HIT_TEST_CONFIG.reticleAirColor : HIT_TEST_CONFIG.reticleColor
    );
  }

  setReticleFromPosition(position, isAirMode = false) {
    this.reticle.visible = true;
    this.reticle.position.copy(position);
    this.reticle.quaternion.identity();
    this.reticle.scale.set(1, 1, 1);
    this.reticle.updateMatrix();
    this.reticleMaterial.color.setHex(
      isAirMode ? HIT_TEST_CONFIG.reticleAirColor : HIT_TEST_CONFIG.reticleColor
    );
  }

  hideReticle() {
    this.reticle.visible = false;
  }

  // ===================== 공간 가상 스케치판(Sketch Slate) =====================

  /** 판 메시(반투명 면 + 격자 + 테두리) 한 번만 만든다 — 단위 평면을 기저 행렬·스케일로 변형해 쓴다 */
  ensureSlateGroup(divisions = SLATE_CONFIG.gridDivisions) {
    if (this.slateGroup) return this.slateGroup;

    const group = new THREE.Group();
    group.name = "slateGroup";

    const fillGeometry = new THREE.PlaneGeometry(1, 1);
    const fillMaterial = new THREE.MeshBasicMaterial({
      color: SLATE_CONFIG.color,
      transparent: true,
      opacity: SLATE_CONFIG.fillOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const fillMesh = new THREE.Mesh(fillGeometry, fillMaterial);
    fillMesh.name = "slateFill";
    group.add(fillMesh);

    const borderGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.5, -0.5, 0),
      new THREE.Vector3(0.5, -0.5, 0),
      new THREE.Vector3(0.5, 0.5, 0),
      new THREE.Vector3(-0.5, 0.5, 0),
      new THREE.Vector3(-0.5, -0.5, 0),
    ]);
    const borderMaterial = new THREE.LineBasicMaterial({
      color: SLATE_CONFIG.color,
      transparent: true,
      opacity: SLATE_CONFIG.borderOpacity,
    });
    const border = new THREE.Line(borderGeometry, borderMaterial);
    border.name = "slateBorder";
    group.add(border);

    const gridPoints = [];
    const count = Math.max(2, Math.floor(divisions));
    for (let i = 1; i < count; i++) {
      const t = -0.5 + i / count;
      gridPoints.push(new THREE.Vector3(t, -0.5, 0), new THREE.Vector3(t, 0.5, 0));
      gridPoints.push(new THREE.Vector3(-0.5, t, 0), new THREE.Vector3(0.5, t, 0));
    }
    const gridGeometry = new THREE.BufferGeometry().setFromPoints(gridPoints);
    const gridMaterial = new THREE.LineBasicMaterial({
      color: SLATE_CONFIG.color,
      transparent: true,
      opacity: SLATE_CONFIG.gridOpacity,
    });
    const grid = new THREE.LineSegments(gridGeometry, gridMaterial);
    grid.name = "slateGrid";
    group.add(grid);

    group.visible = false;
    group.renderOrder = 1;
    this.scene.add(group);
    this.slateGroup = group;
    this._slateMaterials = { fillMaterial, borderMaterial, gridMaterial };
    return group;
  }

  /** 판 자세를 기저 행렬로 적용한다. state 가 없으면 숨긴다 */
  setSlate({ visible = true, state = null } = {}) {
    const group = this.ensureSlateGroup();
    if (!state || !state.position || !state.right || !state.up || !state.normal) {
      group.visible = false;
      return group;
    }

    const right = new THREE.Vector3(state.right[0], state.right[1], state.right[2]);
    const up = new THREE.Vector3(state.up[0], state.up[1], state.up[2]);
    const normal = new THREE.Vector3(state.normal[0], state.normal[1], state.normal[2]);
    const position = new THREE.Vector3(state.position[0], state.position[1], state.position[2]);

    const matrix = new THREE.Matrix4().makeBasis(right, up, normal);
    matrix.scale(new THREE.Vector3(state.width, state.height, 1));
    matrix.setPosition(position);

    group.matrixAutoUpdate = false;
    group.matrix.copy(matrix);
    group.matrixWorldNeedsUpdate = true;

    const materials = this._slateMaterials || {};
    const color = state.locked ? SLATE_CONFIG.lockedColor : SLATE_CONFIG.color;
    if (materials.fillMaterial) {
      materials.fillMaterial.color.setHex(color);
      materials.fillMaterial.opacity = visible ? SLATE_CONFIG.fillOpacity : SLATE_CONFIG.hiddenFillOpacity;
    }
    if (materials.borderMaterial) {
      materials.borderMaterial.color.setHex(color);
      materials.borderMaterial.opacity = visible ? SLATE_CONFIG.borderOpacity : SLATE_CONFIG.gridOpacity;
    }
    if (materials.gridMaterial) materials.gridMaterial.color.setHex(color);

    group.visible = Boolean(visible);
    return group;
  }

  setSlateVisible(visible) {
    if (!this.slateGroup) return;
    this.slateGroup.visible = Boolean(visible);
  }

  hideSlate() {
    if (this.slateGroup) this.slateGroup.visible = false;
  }

  /** 성능이 떨어지면 해상도를 한 단계 낮춘다(0.18.0) */
  setPixelRatioScale(scale = 1) {
    this.pixelRatioScale = Math.max(0.5, Math.min(1, Number(scale) || 1));
    const dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2);
    this.renderer.setPixelRatio(dpr * this.pixelRatioScale);
    return this.pixelRatioScale;
  }

  resize(isAR) {
    const width = window.innerWidth;
    const height = Math.max(window.innerHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (!isAR) {
      this.renderer.setSize(width, height);
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  // ===================== 공간 구역(Zone) =====================

  ensureZoneMesh(zone) {
    const existing = this._zoneMeshes.get(zone.id);
    if (existing) return existing;

    const group = new THREE.Group();
    group.name = `zone_${zone.id}`;

    const fillMaterial = new THREE.MeshBasicMaterial({
      color: makeZoneColor(ZONE_CONFIG.color),
      transparent: true,
      opacity: ZONE_CONFIG.fillOpacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const fill = new THREE.Mesh(UNIT_BOX, fillMaterial);
    fill.userData.zoneId = zone.id;
    fill.userData.objectKind = "zone";
    group.add(fill);

    const edgeMaterial = new THREE.LineBasicMaterial({
      color: makeZoneColor(ZONE_CONFIG.color),
      transparent: true,
      opacity: ZONE_CONFIG.edgeOpacity,
    });
    const edges = new THREE.LineSegments(UNIT_BOX_EDGES, edgeMaterial);
    edges.userData.zoneId = zone.id;
    edges.userData.objectKind = "zone";
    group.add(edges);

    this.zoneGroup.add(group);
    const entry = { group, fill, edges, fillMaterial, edgeMaterial };
    this._zoneMeshes.set(zone.id, entry);
    return entry;
  }

  setZoneTransform(id, center, size, rotationY = 0) {
    const entry = this._zoneMeshes.get(id);
    if (!entry) return;
    entry.group.position.set(center[0], center[1], center[2]);
    entry.group.scale.set(size[0], size[1], size[2]);
    entry.group.rotation.set(0, Number(rotationY) || 0, 0);
  }

  removeZoneMesh(id) {
    const entry = this._zoneMeshes.get(id);
    if (!entry) return;
    this.zoneGroup.remove(entry.group);
    entry.fillMaterial.dispose();
    entry.edgeMaterial.dispose();
    this._zoneMeshes.delete(id);
  }

  syncZones(zones, { selectedId = null, warningIds = [] } = {}) {
    const alive = new Set(zones.map((z) => z.id));
    for (const id of [...this._zoneMeshes.keys()]) {
      if (!alive.has(id)) this.removeZoneMesh(id);
    }

    for (const zone of zones) {
      const entry = this.ensureZoneMesh(zone);
      this.setZoneTransform(zone.id, zone.center, zone.size, zone.rotationY || 0);
      const selected = zone.id === selectedId;
      const warning = warningIds.includes(zone.id);
      const zoneColor = typeof zone.color === "string" ? zone.color : ZONE_CONFIG.color;
      const opacity = Number.isFinite(zone.opacity) ? zone.opacity : 1;
      const color = warning ? ZONE_CONFIG.warningColor : selected ? ZONE_CONFIG.selectedColor : zoneColor;
      entry.fillMaterial.color.set(color);
      entry.fillMaterial.opacity = (selected ? ZONE_CONFIG.selectedFillOpacity : ZONE_CONFIG.fillOpacity) * opacity;
      entry.edgeMaterial.color.set(color);
      entry.edgeMaterial.opacity = ZONE_CONFIG.edgeOpacity * Math.max(0.45, opacity);
    }
  }

  // ===================== 구역 표면 하이라이트 (0.13.0) =====================

  /** 스냅 그리기 중인 면을 반투명 사각형으로 보여 준다 — 어디에 붙어 그려지는지 눈으로 확인 */
  setSnapFace(face = null, active = false) {
    if (!this.snapFaceMesh) {
      const geometry = new THREE.PlaneGeometry(1, 1);
      const material = new THREE.MeshBasicMaterial({
        color: 0x7cf29c,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = "snapFace";
      mesh.visible = false;
      mesh.matrixAutoUpdate = false;
      this.scene.add(mesh);
      this.snapFaceMesh = mesh;
    }
    const mesh = this.snapFaceMesh;
    if (!face || !face.center || !face.right || !face.up || !face.normal) {
      mesh.visible = false;
      return mesh;
    }
    const right = new THREE.Vector3(face.right[0], face.right[1], face.right[2]);
    const up = new THREE.Vector3(face.up[0], face.up[1], face.up[2]);
    const normal = new THREE.Vector3(face.normal[0], face.normal[1], face.normal[2]);
    const matrix = new THREE.Matrix4().makeBasis(right, up, normal);
    matrix.scale(new THREE.Vector3((face.halfRight || 0.1) * 2, (face.halfUp || 0.1) * 2, 1));
    matrix.setPosition(new THREE.Vector3(face.center[0], face.center[1], face.center[2]));
    mesh.matrix.copy(matrix);
    mesh.matrixWorldNeedsUpdate = true;
    mesh.material.color.setHex(active ? 0x7cf29c : 0x5ce1e6);
    mesh.material.opacity = active ? 0.26 : 0.12;
    mesh.visible = true;
    return mesh;
  }

  // ===================== 시선 응시 링 (0.19.0) =====================

  /**
   * 응시 중인 개체 주위에 진행률 링을 그린다 — 바라보는 동안 링이 차오르고, 다 차면 반응한다.
   * info: { center, radius, thickness, progress, complete } | null
   */
  setGazeRing(info) {
    if (!this.gazeRingGroup) {
      const group = new THREE.Group();
      group.name = "gazeRing";
      group.visible = false;
      this.scene.add(group);
      this.gazeRingGroup = group;
      this._gazeRingMesh = { bg: null, arc: null, key: "" };
    }
    const group = this.gazeRingGroup;
    if (!info || !info.center) {
      group.visible = false;
      return group;
    }
    const radius = Math.max(0.08, Number(info.radius) || 0.3);
    const thickness = Math.max(0.008, Number(info.thickness) || GAZE_CONFIG.ringThickness);
    const progress = Math.max(0, Math.min(1, Number(info.progress) || 0));
    const inner = Math.max(0.02, radius - thickness);
    const segments = GAZE_CONFIG.ringSegments;

    if (!this._gazeRingMesh.bg) {
      const bgMat = new THREE.MeshBasicMaterial({
        color: GAZE_CONFIG.ringColor,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const bg = new THREE.Mesh(new THREE.RingGeometry(inner, radius, segments), bgMat);
      group.add(bg);
      const arcMat = new THREE.MeshBasicMaterial({
        color: GAZE_CONFIG.ringActiveColor,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const arc = new THREE.Mesh(new THREE.RingGeometry(inner, radius, segments, 1, 0.01), arcMat);
      group.add(arc);
      this._gazeRingMesh.bg = bg;
      this._gazeRingMesh.arc = arc;
    }
    // 반지름이 바뀌면 배경 링 지오메트리를 다시 만든다
    const sizeKey = `${radius.toFixed(3)}|${inner.toFixed(3)}`;
    if (this._gazeRingMesh.key !== sizeKey) {
      this._gazeRingMesh.bg.geometry.dispose();
      this._gazeRingMesh.bg.geometry = new THREE.RingGeometry(inner, radius, segments);
      this._gazeRingMesh.key = sizeKey;
    }
    // 진행 호 — 위(12시)에서 시계 방향으로 차오른다
    const arc = this._gazeRingMesh.arc;
    if (arc.userData.progress !== progress) {
      arc.geometry.dispose();
      arc.geometry = new THREE.RingGeometry(inner, radius, Math.max(8, Math.round(segments * Math.max(0.08, progress))), 1, Math.PI / 2 - progress * Math.PI * 2, Math.max(0.001, progress * Math.PI * 2));
      arc.userData.progress = progress;
    }
    this._gazeRingMesh.arc.material.color.setHex(info.complete ? GAZE_CONFIG.ringActiveColor : GAZE_CONFIG.ringColor);
    group.position.set(info.center[0], info.center[1], info.center[2]);
    if (this.camera) {
      group.lookAt(this.camera.position);
    }
    group.visible = true;
    return group;
  }

  // ===================== 개체(Entity) =====================

  createEntityGeometry(kind) {
    if (kind === ENTITY_CONFIG.KINDS.SPHERE) {
      return new THREE.SphereGeometry(0.5, 24, 18);
    }
    if (kind === ENTITY_CONFIG.KINDS.PILLAR) {
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
    }
    if (kind === ENTITY_CONFIG.KINDS.BANNER || kind === ENTITY_CONFIG.KINDS.STICKER || kind === ENTITY_CONFIG.KINDS.IMAGE) {
      // 글자·포스터는 XY 평면에 그려 +z 를 바라본다(빌보드가 카메라 쪽으로 돌린다)
      return new THREE.PlaneGeometry(1, 1);
    }
    return UNIT_BOX;
  }

  /** 배너·스티커 메시의 글자 재질을 문구에 맞춰 갱긴다 */
  updateTextMaterial(entry, entity) {
    if (!entry || (entry.kind !== ENTITY_CONFIG.KINDS.BANNER && entry.kind !== ENTITY_CONFIG.KINDS.STICKER)) return false;
    const key = labelTextureKey(entity.text, entry.kind);
    if (entry.textKey === key) return false;
    const made = createLabelTexture(entity.text, { kind: entry.kind });
    if (entry.material.map) {
      entry.material.map.dispose();
      entry.material.map = null;
    }
    if (made) {
      entry.material.map = made.texture;
      entry.material.transparent = true;
      entry.material.color.setHex(0xffffff);
    } else {
      // 캔버스가 없는 환경 — 색판으로 대체해 위치·크기가 보이게 한다
      const base = ENTITY_CONFIG.colors[entry.kind] || ENTITY_CONFIG.colors.banner;
      entry.material.color.set(base);
      entry.material.transparent = true;
      entry.material.opacity = 0.9;
    }
    entry.material.needsUpdate = true;
    entry.textKey = key;
    return true;
  }

  /** 포스터·로고 메시의 이미지 재질을 자산에 맞춰 갱신한다 (0.20.0) — 이미지가 없거나 로드 전이면 색판 */
  updateImageMaterial(entry, entity, asset) {
    if (!entry || entry.kind !== ENTITY_CONFIG.KINDS.IMAGE) return false;
    const key = imageTextureKey(asset) || "none";
    if (entry.imageKey === key) return false;
    if (entry.material.map) {
      entry.material.map.dispose();
      entry.material.map = null;
    }
    const applyFallback = () => {
      entry.material.color.setHex(ASSET_CONFIG.fallbackColor);
      entry.material.opacity = 0.82;
      entry.material.needsUpdate = true;
    };
    const applyTexture = (texture) => {
      if (!texture || !entry.material) return;
      if (entry.material.map && entry.material.map !== texture) entry.material.map.dispose();
      entry.material.map = texture;
      entry.material.color.setHex(0xffffff);
      entry.material.opacity = 1;
      entry.material.needsUpdate = true;
    };
    if (asset && asset.dataUrl) {
      const ready = getImageTexture(asset, applyTexture);
      if (ready) applyTexture(ready);
      else applyFallback();
    } else {
      applyFallback();
    }
    entry.imageKey = key;
    return true;
  }

  ensureEntityMesh(entity, model = null) {
    const existing = this._entityMeshes.get(entity.id);
    if (existing) return existing;

    const group = new THREE.Group();
    group.name = `entity_${entity.id}`;
    // 0.43.0 — 모델처럼 내부 자식 메시가 따로 있는 개체도 광선이 닿은 자식을 거슬러 올라가 개체를 찾을 수 있게
    group.userData.entityId = entity.id;

    const isModel = entity.kind === ENTITY_CONFIG.KINDS.MODEL;
    let geometry = null;
    let material = null;
    let mesh = null;
    let modelHolder = null;
    if (isModel) {
      // 3D 모델(0.23.0) — 파일 모델은 비동기 로드, 그 전에는 자리표시 상자를 유지한다
      modelHolder = new THREE.Group();
      modelHolder.name = `entityModel_${entity.id}`;
      const loaded = getModelObject(model, THREE, (object) => this._onModelReady(entity.id, object));
      if (loaded.object) modelHolder.add(loaded.object);
      group.add(modelHolder);
    } else {
      geometry = this.createEntityGeometry(entity.kind);
      const isTextual = entity.kind === ENTITY_CONFIG.KINDS.BANNER || entity.kind === ENTITY_CONFIG.KINDS.STICKER;
      const isFlat = isTextual || entity.kind === ENTITY_CONFIG.KINDS.IMAGE;
      material = isFlat
        ? new THREE.MeshBasicMaterial({
            color: new THREE.Color(ENTITY_CONFIG.colors[entity.kind] || ENTITY_CONFIG.colors.banner),
            transparent: true,
            side: THREE.DoubleSide,
          })
        : new THREE.MeshStandardMaterial({
            color: makeZoneColor(ENTITY_CONFIG.colors[entity.kind] || ENTITY_CONFIG.colors.cube),
            roughness: 0.45,
            metalness: 0.1,
            emissive: new THREE.Color(0x000000),
          });
      mesh = new THREE.Mesh(geometry, material);
      mesh.userData.entityId = entity.id;
      mesh.userData.objectKind = "entity";
      group.add(mesh);
    }

    const outlineGeometry = isModel ? new THREE.BoxGeometry(1, 1, 1) : geometry;
    const outlineMaterial = new THREE.LineBasicMaterial({
      color: makeZoneColor(ENTITY_CONFIG.selectedColor),
      transparent: true,
      opacity: 0.95,
    });
    const outline = new THREE.LineSegments(new THREE.EdgesGeometry(outlineGeometry), outlineMaterial);
    outline.userData.entityId = entity.id;
    outline.userData.objectKind = "entity";
    outline.visible = false;
    group.add(outline);

    // 글로우(활성·선택 강조) — 가산 혼합 판을 개체 뒤에 겹치게 빛나 보이게 한다 (0.22.0)
    let glow = null;
    const isFlat = entity.kind === ENTITY_CONFIG.KINDS.BANNER || entity.kind === ENTITY_CONFIG.KINDS.STICKER || entity.kind === ENTITY_CONFIG.KINDS.IMAGE;
    if (isFlat && geometry) {
      const glowTexture = this.getGlowTexture();
      const glowMaterial = new THREE.MeshBasicMaterial({
        color: 0x5ce1e6,
        transparent: true,
        opacity: glowTexture ? 0.55 : 0.22,
        map: glowTexture || null,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      glow = new THREE.Mesh(geometry, glowMaterial);
      glow.name = `entityGlow_${entity.id}`;
      glow.position.z = -0.12;
      glow.scale.set(2.4, 2.4, 1);
      glow.visible = false;
      glow.renderOrder = -1;
      group.add(glow);
    }

    this.entityGroup.add(group);
    const entry = {
      group,
      mesh,
      outline,
      glow,
      material,
      outlineMaterial,
      kind: entity.kind,
      textKey: null,
      imageKey: null,
      modelHolder,
      modelId: isModel && model ? model.id : null,
    };
    this._entityMeshes.set(entity.id, entry);
    this.updateTextMaterial(entry, entity);
    return entry;
  }

  /** 모델 로드 완료 — 자리표시를 실제 모델로 바꾼다 */
  _onModelReady(entityId, object) {
    const entry = this._entityMeshes.get(entityId);
    if (!entry || !entry.modelHolder) return;
    if (!object) return; // 실패하면 자리표시를 그대로 둔다
    while (entry.modelHolder.children.length > 0) entry.modelHolder.remove(entry.modelHolder.children[0]);
    entry.modelHolder.add(object);
    const entity = this._lastEntities ? this._lastEntities.get(entityId) : null;
    if (entity) this._applyModelEdit(entity, entry);
  }

  /** 모델 메시 목록을 순서대로 — 파츠 인덱스는 이 순서로 고정한다 */
  _modelMeshes(entry) {
    const meshes = [];
    if (!entry || !entry.modelHolder) return meshes;
    entry.modelHolder.traverse((node) => {
      if (node && node.isMesh && node.name !== "modelPlaceholder") meshes.push(node);
    });
    return meshes;
  }

  /**
   * 3D 모델 편집 적용 (0.24.0) — 재질·색 틴트·파츠 숨김/이동·클리핑 컷.
   * clone 된 재질을 개체별로 따로 들고 있어 다른 개체의 모델에 영향을 주지 않는다.
   */
  _applyModelEdit(entity, entry = null) {
    if (!entity || entity.kind !== ENTITY_CONFIG.KINDS.MODEL) return;
    const target = entry || this._entityMeshes.get(entity.id);
    if (!target || !target.modelHolder) return;
    const holder = target.modelHolder;
    const meshes = this._modelMeshes(target);
    const parts = normalizeModelParts(entity.modelParts);
    const style = resolveModelStyle(entity.modelStyle);
    const clip = normalizeClip(entity.clip);

    // 1) 개체별 재질 복제 + 원래 색 기억(모델 캐시의 재질을 건드리지 않게)
    for (const mesh of meshes) {
      if (!mesh.userData._editPrepared) {
        const cloneMat = (mat) => {
          if (!mat) return mat;
          const copy = mat.clone();
          copy.userData = { ...(mat.userData || {}) };
          if (copy.color) copy.userData._origColor = copy.color.getHex();
          if (copy.emissive) copy.userData._origEmissive = copy.emissive.getHex();
          return copy;
        };
        if (Array.isArray(mesh.material)) mesh.material = mesh.material.map(cloneMat);
        else if (mesh.material) mesh.material = cloneMat(mesh.material);
        mesh.userData._basePos = [mesh.position.x, mesh.position.y, mesh.position.z];
        mesh.userData._editPrepared = true;
      }
    }

    // 2) 클리핑 평면 — 개체의 실제 월드 회전(빌보드 포함)을 반영한다
    let clipPlane = null;
    if (clip.enabled) {
      target.group.updateMatrixWorld(true);
      const axisIndex = clip.axis === "x" ? 0 : clip.axis === "y" ? 1 : 2;
      const sign = clip.flip ? -1 : 1;
      const normal = new THREE.Vector3(axisIndex === 0 ? sign : 0, axisIndex === 1 ? sign : 0, axisIndex === 2 ? sign : 0);
      normal.applyQuaternion(target.group.quaternion).normalize();
      const offset = clip.offset * (Number(entity.size[axisIndex]) || 0);
      const point = new THREE.Vector3(axisIndex === 0 ? offset : 0, axisIndex === 1 ? offset : 0, axisIndex === 2 ? offset : 0);
      point.applyQuaternion(target.group.quaternion).add(target.group.position);
      clipPlane = new THREE.Plane(normal, -normal.dot(point));
    }

    // 3) 파츠별 숨김·이동 + 재질 값
    holder.updateMatrixWorld(true);
    const holderScale = new THREE.Vector3().setFromMatrixScale(holder.matrixWorld);
    const tint = style.tint ? new THREE.Color(style.tint) : null;
    meshes.forEach((mesh, index) => {
      const base = mesh.userData._basePos || [mesh.position.x, mesh.position.y, mesh.position.z];
      const offsetVec = parts.offsets[String(index)] || [0, 0, 0];
      // 파츠 이동량은 단위 상자 기준 — 메시 부모의 배율만큼 나눠 메시 로컬 좌표로 바꾼다
      const parentScale = new THREE.Vector3().setFromMatrixScale(mesh.parent ? mesh.parent.matrixWorld : holder.matrixWorld);
      const ratio = [
        holderScale.x ? holderScale.x / (parentScale.x || 1) : 1,
        holderScale.y ? holderScale.y / (parentScale.y || 1) : 1,
        holderScale.z ? holderScale.z / (parentScale.z || 1) : 1,
      ];
      mesh.position.set(
        base[0] + offsetVec[0] * ratio[0],
        base[1] + offsetVec[1] * ratio[1],
        base[2] + offsetVec[2] * ratio[2]
      );
      mesh.visible = !parts.hidden.includes(index);
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of materials) {
        if (!mat) continue;
        if (mat.color) {
          if (mat.userData._origColor !== undefined) mat.color.setHex(mat.userData._origColor);
          if (tint) mat.color.multiply(tint);
        }
        if (style.roughness !== null && style.roughness !== undefined && "roughness" in mat) mat.roughness = style.roughness;
        if (style.metalness !== null && style.metalness !== undefined && "metalness" in mat) mat.metalness = style.metalness;
        if (mat.emissive) {
          if (mat.userData._origEmissive !== undefined) mat.emissive.setHex(mat.userData._origEmissive);
          if (style.emissive > 0 && mat.color) {
            const glow = mat.color.clone().multiplyScalar(style.emissive);
            mat.emissive.add(glow);
          }
        }
        mat.clippingPlanes = clipPlane ? [clipPlane] : null;
        mat.clipShadows = false;
        mat.needsUpdate = true;
      }
    });
    target.modelPartCount = meshes.length;
  }

  /** 파츠 수·중심(개체 중심 기준 단위 상자 좌표) — 파츠 분리 방향 계산에 쓴다 */
  getModelPartInfo(entityId) {
    const entry = this._entityMeshes.get(entityId);
    if (!entry || !entry.modelHolder) return { count: 0, centers: [] };
    const meshes = this._modelMeshes(entry);
    entry.group.updateMatrixWorld(true);
    const origin = new THREE.Vector3();
    entry.group.getWorldPosition(origin);
    const centers = meshes.map((mesh) => {
      const p = new THREE.Vector3();
      mesh.getWorldPosition(p);
      const size = entry.group.scale;
      return [
        size.x ? (p.x - origin.x) / size.x : 0,
        size.y ? (p.y - origin.y) / size.y : 0,
        size.z ? (p.z - origin.z) / size.z : 0,
      ].map((v) => (Number.isFinite(v) ? v : 0));
    });
    return { count: meshes.length, centers };
  }

  /** 선택 개체 위에 기즈모를 세운다 (0.23.0) */
  setGizmo({ visible = false, center = null, size = [0.25, 0.25, 0.25], mode = GIZMO_CONFIG.MODES.MOVE, length = null, activeAxis = null } = {}) {
    if (!this.gizmoView) return;
    this.gizmoView.setMode(mode);
    this.gizmoView.setHandleActive(activeAxis);
    this.gizmoView.setState({
      visible,
      center,
      size,
      length: length || Math.max(0.32, Math.max(size[0], size[1], size[2]) * 0.9 + 0.22),
    });
  }

  /** 인식된 대상의 경계 하이라이트 */
  setPickHighlight(info = null) {
    if (!this.gizmoView) return;
    if (!info) {
      this.gizmoView.setHighlight({ visible: false });
      return;
    }
    this.gizmoView.setHighlight({ visible: true, center: info.center, size: info.size });
  }

  /** 개체의 위치·크기·자세(회전/맥동/빌보드)를 적용한다 */
  setEntityTransform(id, center, size, pose = null) {
    const entry = this._entityMeshes.get(id);
    if (!entry) return;
    const scaleMul = pose && Number.isFinite(pose.scaleMul) ? pose.scaleMul : 1;
    entry.group.position.set(center[0], center[1], center[2]);
    entry.group.scale.set(size[0] * scaleMul, size[1] * scaleMul, size[2] * scaleMul);

    let rotationX = pose && Number.isFinite(pose.rotationX) ? pose.rotationX : 0;
    let rotationY = pose && Number.isFinite(pose.rotationY) ? pose.rotationY : 0;
    let rotationZ = pose && Number.isFinite(pose.rotationZ) ? pose.rotationZ : 0;
    if (pose && pose.billboard && this.camera) {
      // 카메라를 바라보게 — 위치 차이의 yaw 만 쓴다(기울임은 무시)
      const dx = this.camera.position.x - center[0];
      const dz = this.camera.position.z - center[2];
      rotationY = Math.atan2(dx, dz);
      rotationX = 0;
      rotationZ = 0;
    }
    entry.group.rotation.set(rotationX, rotationY, rotationZ);
  }

  removeEntityMesh(id) {
    const entry = this._entityMeshes.get(id);
    if (!entry) return;
    this.entityGroup.remove(entry.group);
    entry.outline.geometry.dispose();
    entry.outlineMaterial.dispose();
    if (entry.material && entry.material.map) entry.material.map.dispose();
    if (entry.material) entry.material.dispose();
    if (entry.mesh && entry.mesh.geometry && entry.mesh.geometry !== UNIT_BOX) entry.mesh.geometry.dispose();
    if (entry.modelHolder) {
      entry.modelHolder.traverse((node) => {
        if (node.geometry) node.geometry.dispose();
        if (node.material) {
          const materials = Array.isArray(node.material) ? node.material : [node.material];
          for (const material of materials) {
            if (material.map) material.map.dispose();
            material.dispose();
          }
        }
      });
    }
    this._entityMeshes.delete(id);
  }

  syncEntities(entities, { selectedId = null, warningIds = [], activeIds = [], assets = [], models = [], hiddenIds = [] } = {}) {
    const alive = new Set(entities.map((e) => e.id));
    for (const id of [...this._entityMeshes.keys()]) {
      if (!alive.has(id)) this.removeEntityMesh(id);
    }
    const assetById = new Map();
    for (const asset of assets || []) {
      if (asset && asset.id) assetById.set(asset.id, asset);
    }
    const modelById = new Map();
    for (const model of models || []) {
      if (model && model.id) modelById.set(model.id, model);
    }
    // 0.24.0 — 비동기 모델 로드가 끝났을 때도 최신 편집값을 적용할 수 있게 보관한다
    this._lastEntities = new Map();
    for (const entity of entities) {
      if (entity && entity.id) this._lastEntities.set(entity.id, entity);
    }

    for (const entity of entities) {
      const model = entity.kind === ENTITY_CONFIG.KINDS.MODEL && entity.modelId ? modelById.get(entity.modelId) || null : null;
      const existing = this._entityMeshes.get(entity.id);
      // 모델 참조가 바뀌었으면 메시를 새로 만든다
      if (existing && entity.kind === ENTITY_CONFIG.KINDS.MODEL && existing.modelId !== (model ? model.id : null)) {
        this.removeEntityMesh(entity.id);
      }
      const entry = this.ensureEntityMesh(entity, model);
      this.updateTextMaterial(entry, entity);
      if (entity.kind === ENTITY_CONFIG.KINDS.IMAGE) {
        this.updateImageMaterial(entry, entity, entity.imageId ? assetById.get(entity.imageId) || null : null);
      }
      this.setEntityTransform(entity.id, entity.center, entity.size, {
        rotationX: entity.rotationX,
        rotationY: entity.rotationY,
        rotationZ: entity.rotationZ,
        scaleMul: entity.scaleMul,
        billboard: entity.billboard,
      });
      // 0.24.0 — 3D 모델 재질·파츠·클리핑 컷
      if (entity.kind === ENTITY_CONFIG.KINDS.MODEL) {
        this._applyModelEdit(entity, entry);
      }
      // 숨김(show/hide 연쇄)과 0.29.0 뷰어 필터(카테고리·레이어)는 메시를 아예 감춘다(삭제하지 않고 상태만 바꿈)
      const filteredOut = hiddenIds.includes(entity.id);
      const visibleInScene = !entity.hidden && !filteredOut;
      entry.group.visible = visibleInScene;
      const warning = warningIds.includes(entity.id);
      const active = activeIds.includes(entity.id);
      const highlighted = visibleInScene && (warning || active || entity.id === selectedId);
      entry.outline.visible = highlighted;
      entry.outlineMaterial.color.setHex(
        warning
          ? ENTITY_CONFIG.warningColor
          : active
            ? SLATE_CONFIG.lockedColor
            : ENTITY_CONFIG.selectedColor
      );
      if (entry.glow) {
        const theme = STAGE_CONFIG.themes.find((t) => t.id === this.stageTheme) || STAGE_CONFIG.themes[0];
        entry.glow.visible = highlighted;
        entry.glow.material.color.setHex(active ? theme.glow : warning ? 0xff4d5e : theme.glow);
        entry.glow.material.opacity = active ? 0.7 : warning ? 0.5 : 0.35;
      }
      if (entry.material && entry.material.emissive) {
        entry.material.emissive.setHex(warning ? 0x5a0d13 : 0x000000);
        if (active) entry.material.emissive.setHex(0x1f3a12);
      }
    }
    this._syncEntityShadows(entities, hiddenIds);
  }

  /** 개체 아래 부드러운 그림자 — 공간에 '바닥'이 느껴지게 하는 가짜 접지 그림자 (0.22.0) */
  _syncEntityShadows(entities, hiddenIds = []) {
    if (!this.shadowGroup) {
      this.shadowGroup = new THREE.Group();
      this.shadowGroup.name = "shadowGroup";
      this.scene.add(this.shadowGroup);
      this._shadowMeshes = new Map();
    }
    const alive = new Set((entities || []).map((e) => e.id));
    for (const [id, mesh] of this._shadowMeshes) {
      if (!alive.has(id)) {
        this.shadowGroup.remove(mesh);
        mesh.material.dispose();
        this._shadowMeshes.delete(id);
      }
    }
    const floorY = HIT_TEST_CONFIG.fallbackFloorHeightMeters + 0.004;
    const shadowGeo = this._shadowGeometry || (this._shadowGeometry = (() => {
      const geo = new THREE.CircleGeometry(0.5, 24);
      geo.rotateX(-Math.PI / 2);
      return geo;
    })());
    for (const entity of entities || []) {
      let mesh = this._shadowMeshes.get(entity.id);
      if (!mesh) {
        const material = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: STAGE_CONFIG.shadowOpacity, depthWrite: false });
        mesh = new THREE.Mesh(shadowGeo, material);
        mesh.name = `shadow_${entity.id}`;
        this.shadowGroup.add(mesh);
        this._shadowMeshes.set(entity.id, mesh);
      }
      const groundY = this.isARMode ? entity.center[1] - entity.size[1] / 2 - 0.02 : floorY;
      mesh.position.set(entity.center[0], groundY, entity.center[2]);
      const radius = Math.max(0.12, Math.max(entity.size[0], entity.size[2]) * STAGE_CONFIG.shadowRadiusFactor);
      mesh.scale.set(radius * 2, 1, radius * 2);
      mesh.visible = !entity.hidden && !hiddenIds.includes(entity.id);
    }
    this.shadowGroup.visible = !this.isARMode;
  }

  applyEntityTransforms(entities) {
    for (const entity of entities) {
      this.setEntityTransform(entity.id, entity.center, entity.size, {
        rotationY: entity.rotationY,
        scaleMul: entity.scaleMul,
        billboard: entity.billboard,
      });
    }
  }

  // ===================== 기준점(GPS 앵커) 시각화 =====================

  ensureGeoObjects() {
    if (!this._geoRing) {
      const ringGeo = new THREE.RingGeometry(0.96, 1.0, 64);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: GEO_CONFIG.errorRingColor,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      this._geoRing = new THREE.Mesh(ringGeo, ringMat);
      this._geoRing.name = "geoErrorRing";
      this._geoRing.visible = false;
      this.geoGroup.add(this._geoRing);
    }
    if (!this._geoMarker) {
      const markerGeo = new THREE.CylinderGeometry(
        GEO_CONFIG.anchorMarkerRadiusM,
        GEO_CONFIG.anchorMarkerRadiusM,
        0.01,
        16
      );
      const markerMat = new THREE.MeshBasicMaterial({ color: GEO_CONFIG.errorRingColor });
      this._geoMarker = new THREE.Mesh(markerGeo, markerMat);
      this._geoMarker.name = "geoAnchorMarker";
      this._geoMarker.visible = false;
      this.geoGroup.add(this._geoMarker);
    }
  }

  /**
   * 기준점 표시 — position(월드), errorRadius(미터). corrected 이면 색을 바꿔 '보정 적용 중'을 보인다.
   */
  setGeoAnchor({ visible = false, position = null, errorRadius = 1, corrected = false } = {}) {
    this.ensureGeoObjects();
    if (!visible || !position) {
      this._geoRing.visible = false;
      this._geoMarker.visible = false;
      return;
    }
    const raw = Number(errorRadius) || GEO_CONFIG.errorRingMinRadiusM;
    // 실제 오차(수 m~수십 m)는 화면을 벗어나므로, 보이는 링은 최대 반경까지 줄여 그린다(수치는 HUD에 그대로)
    const radius = Math.max(
      GEO_CONFIG.errorRingMinRadiusM,
      Math.min(GEO_CONFIG.errorRingMaxRadiusM, raw)
    );
    const color = corrected ? GEO_CONFIG.correctedRingColor : GEO_CONFIG.errorRingColor;
    this._geoRing.visible = true;
    this._geoRing.position.set(position[0], position[1] + 0.012, position[2]);
    this._geoRing.scale.set(radius, 1, radius);
    this._geoRing.material.color.setHex(color);
    this._geoMarker.visible = true;
    this._geoMarker.position.set(position[0], position[1] + 0.02, position[2]);
    this._geoMarker.material.color.setHex(color);
  }

  /**
   * GPS 보정 오프셋을 콘텐츠 전체(선·구역·개체·기준점 표시)에 적용한다.
   * 그리는 좌표계는 그대로 두고 '보이는 위치'만 옮겨, 두 기기 사이 기준을 맞춘다.
   */
  setContentOffset(offset) {
    const o = Array.isArray(offset) ? offset : [0, 0, 0];
    const changed =
      Math.abs(o[0] - this.contentOffset[0]) > 1e-6 ||
      Math.abs(o[1] - this.contentOffset[1]) > 1e-6 ||
      Math.abs(o[2] - this.contentOffset[2]) > 1e-6;
    if (!changed) return false;
    this.contentOffset = [o[0] || 0, o[1] || 0, o[2] || 0];
    for (const group of [this.strokeGroup, this.zoneGroup, this.entityGroup, this.geoGroup]) {
      if (group) group.position.set(this.contentOffset[0], this.contentOffset[1], this.contentOffset[2]);
    }
    return true;
  }

  // ===================== 선택용 레이캐스트 =====================

  _firstHitId(objects) {
    for (const object of objects) {
      let node = object;
      while (node) {
        if (node.userData && node.userData.entityId) {
          return { type: "entity", id: node.userData.entityId };
        }
        if (node.userData && node.userData.zoneId) {
          return { type: "zone", id: node.userData.zoneId };
        }
        node = node.parent;
      }
    }
    return null;
  }

  /**
   * 화면 좌표(NDC) 아래에 있는 개체를 먼저, 없으면 구역을 돌려준다.
   * (구역은 부피라서 먼저 잡히면 안쪽 개체를 가리므로 개체 우선)
   */
  /**
   * 지우개·선택용 획 레이케스트 — 얇은 Line 은 화면에서 맞히기 어려우므로
   * Raycaster 의 Line threshold 를 넓히고, 같은 geometry 의 Points 도 함께 검사한다.
   * 반환: { id, distance } | null
   */
  pickStroke(ndcX, ndcY, camera, { thresholdMeters = 0.045, maxDistanceMeters = 6 } = {}) {
    const cam = camera || this.camera;
    if (!cam) return null;
    this.scene.updateMatrixWorld(true);
    cam.updateMatrixWorld();
    this._pickRaycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), cam);
    this._pickRaycaster.params.Line = { threshold: thresholdMeters };
    this._pickRaycaster.params.Points = { threshold: thresholdMeters * 1.1 };

    const hits = this._pickRaycaster.intersectObjects(this.strokeGroup.children, true);
    let best = null;
    for (const hit of hits) {
      if (hit.distance > maxDistanceMeters) continue;
      let node = hit.object;
      let id = null;
      let guard = 0;
      while (node && guard < 12) {
        if (node.userData && node.userData.strokeId) {
          id = node.userData.strokeId;
          break;
        }
        node = node.parent;
        guard += 1;
      }
      if (!id) continue;
      if (!best || hit.distance < best.distance) best = { id, distance: hit.distance };
    }
    return best;
  }

  // ===================== 반응 반경 링 (0.12.0) =====================

  /** 근접 반응 반경을 바닥에 눕힌 링으로 보여 준다 — 사용자가 '어디까지 가면 반응하는지' 눈으로 안다 */
  syncTriggerRings(entities = [], activeIds = []) {
    if (!this.triggerRingGroup) {
      this.triggerRingGroup = new THREE.Group();
      this.triggerRingGroup.name = "triggerRingGroup";
      this.scene.add(this.triggerRingGroup);
      this._triggerRings = new Map();
    }

    const withRings = (entities || []).filter(
      (entity) => entity && entity.trigger && entity.trigger.kind === "proximity"
    );
    const alive = new Set(withRings.map((entity) => entity.id));
    for (const [id, ring] of this._triggerRings) {
      if (!alive.has(id)) {
        this.triggerRingGroup.remove(ring.mesh);
        ring.mesh.geometry.dispose();
        ring.mesh.material.dispose();
        this._triggerRings.delete(id);
      }
    }

    for (const entity of withRings) {
      const radius = Math.max(0.1, Number(entity.trigger.radiusMeters) || 0.5);
      let entry = this._triggerRings.get(entity.id);
      if (!entry) {
        const geometry = new THREE.RingGeometry(radius * 0.985, radius, UX_CONFIG.triggerRingSegments);
        geometry.rotateX(-Math.PI / 2); // 지면에 눕힌다
        const material = new THREE.MeshBasicMaterial({
          color: UX_CONFIG.triggerRingColor,
          transparent: true,
          opacity: UX_CONFIG.triggerRingOpacity,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = `triggerRing_${entity.id}`;
        this.triggerRingGroup.add(mesh);
        entry = { mesh, radius, material };
        this._triggerRings.set(entity.id, entry);
      } else if (Math.abs(entry.radius - radius) > 1e-6) {
        // 반경이 바뀌면 링을 다시 만든다(스케일 대신 지오메트리 교체 — 두께가 일정하게 유지)
        entry.mesh.geometry.dispose();
        const geometry = new THREE.RingGeometry(radius * 0.985, radius, UX_CONFIG.triggerRingSegments);
        geometry.rotateX(-Math.PI / 2);
        entry.mesh.geometry = geometry;
        entry.radius = radius;
      }
      const active = activeIds.includes(entity.id);
      entry.material.color.setHex(active ? UX_CONFIG.triggerRingActiveColor : UX_CONFIG.triggerRingColor);
      entry.material.opacity = active ? 0.85 : UX_CONFIG.triggerRingOpacity;
      entry.mesh.position.set(
        entity.center[0],
        entity.center[1] - entity.size[1] / 2 + 0.01,
        entity.center[2]
      );
    }
    this.triggerRingGroup.visible = this.triggerRingGroup.children.length > 0;
  }

  // ===================== 이동 경로 고스트 (0.15.0) =====================

  /** 경로 점선과 경유지 점 — 선택한 개체가 어디로 움직일지 미리 보여 준다 */
  syncPathGhosts(ghosts = []) {
    if (!this.ghostGroup) {
      this.ghostGroup = new THREE.Group();
      this.ghostGroup.name = "ghostGroup";
      this.scene.add(this.ghostGroup);
      this._ghostEntries = new Map();
    }
    const alive = new Set((ghosts || []).map((ghost) => ghost.id));
    for (const [id, entry] of this._ghostEntries) {
      if (!alive.has(id)) {
        this.ghostGroup.remove(entry.line);
        entry.line.geometry.dispose();
        entry.line.material.dispose();
        this._ghostEntries.delete(id);
      }
    }

    for (const ghost of ghosts || []) {
      const points = (ghost.points || []).filter((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite));
      if (points.length < 2) continue;
      let entry = this._ghostEntries.get(ghost.id);
      if (!entry) {
        const geometry = new THREE.BufferGeometry().setFromPoints(
          points.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
        );
        const material = new THREE.LineDashedMaterial({
          color: ghost.draft ? 0xffd166 : 0x5ce1e6,
          dashSize: 0.08,
          gapSize: 0.06,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        });
        const line = new THREE.Line(geometry, material);
        line.name = `ghost_${ghost.id}`;
        line.computeLineDistances();
        this.ghostGroup.add(line);
        entry = { line, material };
        this._ghostEntries.set(ghost.id, entry);
      } else {
        entry.line.geometry.dispose();
        entry.line.geometry = new THREE.BufferGeometry().setFromPoints(
          points.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
        );
        entry.line.computeLineDistances();
      }
      entry.material.color.setHex(ghost.draft ? 0xffd166 : 0x5ce1e6);
    }
  }

  pick(ndcX, ndcY, camera) {
    const cam = camera || this.camera;
    if (!cam) return null;
    this.scene.updateMatrixWorld(true);
    cam.updateMatrixWorld();
    this._pickRaycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), cam);
    // 0.43.0 — 선분(윤곽선)은 three 기본 허용치(1m)에서 가까운 '다른' 개체의 윤곽선까지 잡혀
    //   엉뚱한 개체가 선택·드래그됐다. 윤곽선·점은 아주 가까이 닿았을 때만 맞히게 좁힌다.
    this._pickRaycaster.params.Line = { threshold: HIT_TEST_CONFIG.pickLineThresholdMeters };
    this._pickRaycaster.params.Points = { threshold: HIT_TEST_CONFIG.pickLineThresholdMeters };

    const entityHits = this._pickRaycaster.intersectObjects(this.entityGroup.children, true);
    // 0.43.0 — 꺼져 있는 보조물(비선택 개체의 윤곽선·글로우, 숨긴 개체)은 탭·드래그 대상이 아니다
    const visibleHits = entityHits.filter((hit) => {
      let node = hit.object;
      while (node && node !== this.entityGroup) {
        if (node.visible === false) return false;
        node = node.parent;
      }
      return true;
    });
    const entityPick = this._firstHitId(visibleHits.map((h) => h.object));
    if (entityPick) return entityPick;

    // 구역은 부피라서 광선이 여러 구역을 통과할 수 있다.
    // 탭한 지점에서 '중심이 광선에 가장 가까운' 구역을 고른다(앞뒤로 겹쳐 보일 때 예측 가능).
    const zoneHits = this._pickRaycaster.intersectObjects(this.zoneGroup.children, true);
    if (zoneHits.length === 0) return null;

    const entryByZone = new Map();
    for (const hit of zoneHits) {
      let node = hit.object;
      let zoneId = null;
      while (node) {
        if (node.userData && node.userData.zoneId) {
          zoneId = node.userData.zoneId;
          break;
        }
        node = node.parent;
      }
      if (!zoneId) continue;
      const known = entryByZone.get(zoneId);
      if (!known || hit.distance < known) entryByZone.set(zoneId, hit.distance);
    }
    if (entryByZone.size === 0) return null;

    const ray = this._pickRaycaster.ray;
    let best = null;
    for (const [zoneId, distance] of entryByZone) {
      const entry = this._zoneMeshes.get(zoneId);
      if (!entry) continue;
      const toCenter = entry.group.position.clone().sub(ray.origin);
      const perpendicular = toCenter.clone().cross(ray.direction).length();
      if (!best || perpendicular < best.perpendicular - 0.01 ||
        (Math.abs(perpendicular - best.perpendicular) <= 0.01 && distance < best.distance)) {
        best = { zoneId, distance, perpendicular };
      }
    }
    return best ? { type: "zone", id: best.zoneId } : null;
  }

  /** 지우개·긴 누름 선택용 — 획 하나의 월드 경계 상자 { center, size } (0.23.0) */
  getStrokeBounds(id) {
    if (!id) return null;
    const group = this.strokeGroup.children.find((child) => child.userData && child.userData.strokeId === id);
    if (!group) return null;
    const box = new THREE.Box3().setFromObject(group);
    if (!box || box.isEmpty()) return null;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    return {
      center: [center.x, center.y, center.z],
      size: [
        Math.max(0.03, size.x),
        Math.max(0.03, size.y),
        Math.max(0.03, size.z),
      ],
    };
  }

  /** 지정한 높이의 수평면과 화면 광선의 교점 (개체 끌기 이동에 사용) */
  pointerToHorizontalPlane(ndcX, ndcY, heightY, camera) {
    const cam = camera || this.camera;
    if (!cam) return null;
    this.scene.updateMatrixWorld(true);
    cam.updateMatrixWorld();
    this._pickRaycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), cam);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -heightY);
    const point = new THREE.Vector3();
    const hit = this._pickRaycaster.ray.intersectPlane(plane, point);
    if (!hit) return null;
    return point;
  }
}
