// [MODULE] src/render/scene.js — Three.js 씬, 카메라, 렌더러, 조명, reticle, 붓끝 인디케이터 및 선 그룹 관리

import * as THREE from "three";
import { XR_CONFIG, HIT_TEST_CONFIG } from "../config.js";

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

    this.strokeGroup = new THREE.Group();
    this.strokeGroup.name = "strokeGroup";
    this.scene.add(this.strokeGroup);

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
    this.renderer.xr.enabled = isAR;
    this.renderer.domElement.style.display = "block";
    if (!isAR) {
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    }
  }

  hideCanvas() {
    this.reticle.visible = false;
    this.setBrushTipVisible(false);
    this.renderer.domElement.style.display = "none";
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
  }

  teardownPreviewEnvironment() {
    if (this.previewGrid) {
      this.scene.remove(this.previewGrid);
      this.previewGrid.geometry.dispose();
      this.previewGrid.material.dispose();
      this.previewGrid = null;
    }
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
}