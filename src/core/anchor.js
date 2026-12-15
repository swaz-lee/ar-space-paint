// [MODULE] src/core/anchor.js — 기준 앵커 원점 관리 및 월드↔로컬 좌표 변환

import * as THREE from "three";

export class AnchorManager {
  constructor() {
    this.origin = {
      position: [0, 0, 0],
      rotationY: 0,
    };
    this.isOriginSet = false;
    this._originVec = new THREE.Vector3(0, 0, 0);
  }

  reset() {
    this.origin = {
      position: [0, 0, 0],
      rotationY: 0,
    };
    this.isOriginSet = false;
    this._originVec.set(0, 0, 0);
  }

  setOrigin(worldPosition, rotationY = 0) {
    this.origin = {
      position: [worldPosition.x, worldPosition.y, worldPosition.z],
      rotationY,
    };
    this._originVec.set(worldPosition.x, worldPosition.y, worldPosition.z);
    this.isOriginSet = true;
  }

  ensureOrigin(worldPosition, rotationY = 0) {
    if (!this.isOriginSet && worldPosition) {
      this.setOrigin(worldPosition, rotationY);
    }
  }

  worldToLocal(worldVec) {
    const dx = worldVec.x - this._originVec.x;
    const dy = worldVec.y - this._originVec.y;
    const dz = worldVec.z - this._originVec.z;

    const cos = Math.cos(-this.origin.rotationY);
    const sin = Math.sin(-this.origin.rotationY);

    return [
      dx * cos - dz * sin,
      dy,
      dx * sin + dz * cos,
    ];
  }

  localToWorld(localArr) {
    const [lx, ly, lz] = localArr;
    const cos = Math.cos(this.origin.rotationY);
    const sin = Math.sin(this.origin.rotationY);

    return new THREE.Vector3(
      this._originVec.x + (lx * cos - lz * sin),
      this._originVec.y + ly,
      this._originVec.z + (lx * sin + lz * cos)
    );
  }
}