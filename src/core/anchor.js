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
    // Vector3 와 [x,y,z] 배열 둘 다 받는다(장면 복원 시 저장된 원점 배열 그대로 사용)
    const x = Array.isArray(worldPosition) ? Number(worldPosition[0]) || 0 : worldPosition.x;
    const y = Array.isArray(worldPosition) ? Number(worldPosition[1]) || 0 : worldPosition.y;
    const z = Array.isArray(worldPosition) ? Number(worldPosition[2]) || 0 : worldPosition.z;
    this.origin = {
      position: [x, y, z],
      rotationY: Number.isFinite(rotationY) ? rotationY : 0,
    };
    this._originVec.set(x, y, z);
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

  /** 방향 벡터(위치 아님)를 로컬로 — 스케치판 기저 저장용. 이동은 무시하고 회전만 적용한다 */
  directionToLocal(worldVec) {
    const x = Array.isArray(worldVec) ? Number(worldVec[0]) || 0 : worldVec.x;
    const y = Array.isArray(worldVec) ? Number(worldVec[1]) || 0 : worldVec.y;
    const z = Array.isArray(worldVec) ? Number(worldVec[2]) || 0 : worldVec.z;
    const cos = Math.cos(-this.origin.rotationY);
    const sin = Math.sin(-this.origin.rotationY);
    return [x * cos - z * sin, y, x * sin + z * cos];
  }

  /** 방향 벡터를 월드로 */
  directionToWorld(localArr) {
    const x = Number(localArr?.[0]) || 0;
    const y = Number(localArr?.[1]) || 0;
    const z = Number(localArr?.[2]) || 0;
    const cos = Math.cos(this.origin.rotationY);
    const sin = Math.sin(this.origin.rotationY);
    return [x * cos - z * sin, y, x * sin + z * cos];
  }
}