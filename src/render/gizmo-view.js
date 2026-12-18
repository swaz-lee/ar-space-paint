// [MODULE] src/render/gizmo-view.js — 3축 이동·회전·크기 기즈모와 인식 하이라이트 메시 (three 의존)
//  0.23.0 — 꾹 눌러 인식한 개체 위에 핸들을 세우고, 선택한 축을 밝혀 지금 무엇을 잡았는지 보여 준다.
//  크기는 월드 미터 기준(폰 거리 1~3m)으로, 개체가 커지면 핸들도 조금 길어진다.

import * as THREE from "three";
import { GIZMO_CONFIG } from "../config.js";

const AXES = ["x", "y", "z"];

function axisQuaternion(axis) {
  const q = new THREE.Quaternion();
  if (axis === "x") q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
  else if (axis === "z") q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  return q;
}

export class GizmoView {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = "gizmoGroup";
    this.group.visible = false;
    scene.add(this.group);

    this.mode = GIZMO_CONFIG.MODES.MOVE;
    this.activeAxis = null;
    this._arrowParts = {};
    this._ringParts = {};
    this._scaleParts = {};
    this._buildArrows();
    this._buildRings();
    this._buildScaleHandles();
    this._buildCenterHandle();
    this._buildHighlight();
    this.setMode(this.mode);
  }

  _material(color, opacity = 1) {
    return new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthTest: false });
  }

  _buildArrows() {
    for (const axis of AXES) {
      const color = GIZMO_CONFIG.axisColors[axis];
      const group = new THREE.Group();
      group.name = `gizmoArrow_${axis}`;

      const shaftGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.72, 8);
      const shaft = new THREE.Mesh(shaftGeo, this._material(color));
      shaft.position.set(0, 0.36, 0);
      shaft.userData.gizmoAxis = axis;
      shaft.userData.gizmoPart = "move";
      group.add(shaft);

      const headGeo = new THREE.ConeGeometry(0.035, 0.16, 12);
      const head = new THREE.Mesh(headGeo, this._material(color));
      head.position.set(0, 0.82, 0);
      head.userData.gizmoAxis = axis;
      head.userData.gizmoPart = "move";
      group.add(head);

      group.quaternion.copy(axisQuaternion(axis));
      group.userData.gizmoAxis = axis;
      this.group.add(group);
      this._arrowParts[axis] = group;
    }
  }

  _buildRings() {
    for (const axis of AXES) {
      const color = GIZMO_CONFIG.axisColors[axis];
      const geometry = new THREE.RingGeometry(0.56, 0.6, 64);
      const mesh = new THREE.Mesh(geometry, this._material(color, 0.9));
      mesh.name = `gizmoRing_${axis}`;
      mesh.userData.gizmoAxis = axis;
      mesh.userData.gizmoPart = "rotate";
      if (axis === "x") mesh.rotation.y = Math.PI / 2;
      else if (axis === "y") mesh.rotation.x = -Math.PI / 2;
      this.group.add(mesh);
      this._ringParts[axis] = mesh;
    }
  }

  _buildScaleHandles() {
    for (const axis of AXES) {
      const color = GIZMO_CONFIG.axisColors[axis];
      const group = new THREE.Group();
      group.name = `gizmoScale_${axis}`;
      const shaftGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.78, 8);
      const shaft = new THREE.Mesh(shaftGeo, this._material(color, 0.9));
      shaft.position.set(0, 0.39, 0);
      group.add(shaft);
      const boxGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
      const box = new THREE.Mesh(boxGeo, this._material(color));
      box.position.set(0, 0.82, 0);
      box.userData.gizmoAxis = axis;
      box.userData.gizmoPart = "scale";
      group.add(box);
      group.quaternion.copy(axisQuaternion(axis));
      this.group.add(group);
      this._scaleParts[axis] = group;
    }
  }

  _buildCenterHandle() {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.09, 0.09),
      this._material(GIZMO_CONFIG.axisColors.uniform)
    );
    mesh.name = "gizmoCenter";
    mesh.userData.gizmoAxis = "uniform";
    mesh.userData.gizmoPart = "scale";
    this.group.add(mesh);
    this._centerHandle = mesh;
  }

  _buildHighlight() {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.LineBasicMaterial({ color: 0x7cf29c, transparent: true, opacity: 0.95 });
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), material);
    box.name = "recognizedHighlight";
    box.visible = false;
    this.scene.add(box);
    this.highlight = box;
  }

  setMode(mode) {
    this.mode = mode === GIZMO_CONFIG.MODES.ROTATE ? "rotate" : mode === GIZMO_CONFIG.MODES.SCALE ? "scale" : "move";
    for (const axis of AXES) {
      if (this._arrowParts[axis]) this._arrowParts[axis].visible = this.mode === "move";
      if (this._ringParts[axis]) this._ringParts[axis].visible = this.mode === "rotate";
      if (this._scaleParts[axis]) this._scaleParts[axis].visible = this.mode === "scale";
    }
    if (this._centerHandle) this._centerHandle.visible = this.mode === "scale";
    return this.mode;
  }

  setHandleActive(axis = null) {
    this.activeAxis = axis;
    for (const name of AXES) {
      const color = GIZMO_CONFIG.axisColors[name];
      const active = !axis || axis === name || axis === "uniform";
      const dim = axis && axis !== "uniform" && axis !== name ? 0.35 : 1;
      for (const part of [this._arrowParts[name], this._scaleParts[name]]) {
        if (!part) continue;
        part.traverse((node) => {
          if (node.material) {
            node.material.color.setHex(active ? 0xffd166 : color);
            node.material.opacity = dim;
          }
        });
      }
      const ring = this._ringParts[name];
      if (ring && ring.material) {
        ring.material.color.setHex(axis === name ? 0xffd166 : color);
        ring.material.opacity = dim;
      }
    }
  }

  /** 기즈모 위치·크기·표시 */
  setState({ visible = false, center = null, size = [0.25, 0.25, 0.25], length = 0.4 } = {}) {
    if (!visible || !center) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.group.position.set(center[0], center[1], center[2]);
    const scale = Math.max(0.4, Number(length) || 0.4);
    this.group.scale.setScalar(scale);
    this._lastCenter = [...center];
    this._lastScale = scale;
  }

  /** 꾹 눌러 인식한 대상의 경계 상자를 보여 준다 */
  setHighlight({ visible = false, center = null, size = [0.25, 0.25, 0.25] } = {}) {
    if (!this.highlight) return;
    if (!visible || !center) {
      this.highlight.visible = false;
      return;
    }
    this.highlight.visible = true;
    this.highlight.position.set(center[0], center[1], center[2]);
    this.highlight.scale.set(
      Math.max(0.02, size[0] * 1.04),
      Math.max(0.02, size[1] * 1.04),
      Math.max(0.02, size[2] * 1.04)
    );
  }

  dispose() {
    if (this.group && this.group.parent) this.group.parent.remove(this.group);
    if (this.highlight && this.highlight.parent) this.highlight.parent.remove(this.highlight);
  }
}
