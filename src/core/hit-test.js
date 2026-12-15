// [MODULE] src/core/hit-test.js — WebXR hit-test(position + normal), 표면 잠금 평면 교점 및 공중 구면 좌표 계산

import * as THREE from "three";
import { DRAW_CONFIG, HIT_TEST_CONFIG } from "../config.js";

function extractPosePositionAndNormal(pose, outPos, outNormal) {
  if (!pose || !pose.transform) return false;

  outPos.set(
    pose.transform.position.x,
    pose.transform.position.y,
    pose.transform.position.z
  );

  const mat = new THREE.Matrix4().fromArray(pose.transform.matrix);
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  mat.decompose(pos, quat, scale);

  // WebXR hit-test pose의 +Y 축을 표면 법선으로 사용(수평 바닥 기준 (0, 1, 0))
  outNormal.set(0, 1, 0).applyQuaternion(quat).normalize();
  if (outNormal.lengthSq() < 0.0001) {
    outNormal.set(0, 1, 0);
  }

  return true;
}

export class HitTestManager {
  constructor() {
    this.viewerSpace = null;
    this.viewerHitTestSource = null;
    this.transientInputSource = null;

    this.lockedPlane = null;
    this.previewSurfacePlane = new THREE.Plane(
      new THREE.Vector3(0, 1, 0),
      -HIT_TEST_CONFIG.fallbackFloorHeightMeters
    );

    this.raycaster = new THREE.Raycaster();
    this._tempPos = new THREE.Vector3();
    this._tempNormal = new THREE.Vector3();
    this._tempHit = new THREE.Vector3();
  }

  async initForSession(session) {
    this.dispose();

    this.viewerSpace = await session.requestReferenceSpace("viewer");
    if (typeof session.requestHitTestSource === "function") {
      this.viewerHitTestSource = await session.requestHitTestSource({
        space: this.viewerSpace,
      });
    }

    if (typeof session.requestHitTestSourceForTransientInput === "function") {
      try {
        this.transientInputSource = await session.requestHitTestSourceForTransientInput({
          profile: "generic-touchscreen",
        });
      } catch (_) {
        this.transientInputSource = null;
      }
    }
  }

  lockSurfacePlane(point, normal) {
    const safeNormal = normal && normal.lengthSq() > 0.0001
      ? normal.clone().normalize()
      : new THREE.Vector3(0, 1, 0);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(safeNormal, point);
    this.lockedPlane = plane;
    return plane;
  }

  unlockSurfacePlane() {
    this.lockedPlane = null;
  }

  isSurfaceLocked() {
    return this.lockedPlane !== null;
  }

  computeAirPoint(ndcX, ndcY, camera, airDistanceMeters) {
    if (!camera) return null;
    camera.updateMatrixWorld();
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);

    const dist =
      typeof airDistanceMeters === "number" && airDistanceMeters > 0
        ? airDistanceMeters
        : DRAW_CONFIG.defaultAirDistanceMeters;

    return new THREE.Vector3()
      .copy(this.raycaster.ray.origin)
      .addScaledVector(this.raycaster.ray.direction, dist);
  }

  intersectLockedPlane(ndcX, ndcY, camera) {
    if (!this.lockedPlane || !camera) return null;
    camera.updateMatrixWorld();
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);

    const hitPoint = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(this.lockedPlane, hitPoint);
    if (!hit) return null;

    const distance = hitPoint.distanceTo(this.raycaster.ray.origin);
    if (distance <= 0.02 || distance > DRAW_CONFIG.maxSurfaceRayDistanceMeters) {
      return null;
    }

    return hitPoint;
  }

  /**
   * AR 프레임 갱신:
   * - viewerHitTestSource로 중앙 reticle 정보 반환
   * - transientInputSource 우선으로 터치 위치의 position + normal 추출
   * - transient 결과가 없으면 viewerHitTestSource 결과로 대체
   */
  updateARFrame(frame, refSpace) {
    let reticleHit = null;
    let viewerHitWithNormal = null;

    if (this.viewerHitTestSource && refSpace) {
      const results = frame.getHitTestResults(this.viewerHitTestSource);
      if (results && results.length > 0) {
        const pose = results[0].getPose(refSpace);
        if (pose && extractPosePositionAndNormal(pose, this._tempPos, this._tempNormal)) {
          reticleHit = {
            matrixArray: pose.transform.matrix,
            position: this._tempPos.clone(),
            normal: this._tempNormal.clone(),
          };
          viewerHitWithNormal = {
            position: this._tempPos.clone(),
            normal: this._tempNormal.clone(),
          };
        }
      }
    }

    let touchSurfaceHit = null;
    if (this.transientInputSource && refSpace) {
      const transientResults = frame.getHitTestResultsForTransientInput(
        this.transientInputSource
      );
      if (transientResults && transientResults.length > 0) {
        const firstSource = transientResults[0];
        if (firstSource.results && firstSource.results.length > 0) {
          const pose = firstSource.results[0].getPose(refSpace);
          if (pose && extractPosePositionAndNormal(pose, this._tempPos, this._tempNormal)) {
            touchSurfaceHit = {
              position: this._tempPos.clone(),
              normal: this._tempNormal.clone(),
              source: "transient",
            };
          }
        }
      }
    }

    if (!touchSurfaceHit && viewerHitWithNormal) {
      touchSurfaceHit = {
        position: viewerHitWithNormal.position.clone(),
        normal: viewerHitWithNormal.normal.clone(),
        source: "viewer",
      };
    }

    return {
      reticleHit,
      touchSurfaceHit,
    };
  }

  /**
   * 미리보기 모드용:
   * - 잠긴 표면 평면이 있으면 해당 평면 교점만 반환
   * - 새 표면 시작 시 가상 바닥 평면(y = fallbackFloorHeightMeters) 교점 반환
   */
  hitTestPreviewSurface(ndcX, ndcY, camera, useLockedPlane = false) {
    if (!camera) return null;
    camera.updateMatrixWorld();

    if (useLockedPlane && this.lockedPlane) {
      const lockedPt = this.intersectLockedPlane(ndcX, ndcY, camera);
      return lockedPt
        ? { position: lockedPt, normal: this.lockedPlane.normal.clone() }
        : null;
    }

    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    const hitPoint = new THREE.Vector3();
    const intersected = this.raycaster.ray.intersectPlane(this.previewSurfacePlane, hitPoint);
    if (!intersected) return null;

    const distance = hitPoint.distanceTo(this.raycaster.ray.origin);
    if (distance <= 0.02 || distance > 20.0) {
      return null;
    }

    return {
      position: hitPoint,
      normal: this.previewSurfacePlane.normal.clone(),
    };
  }

  dispose() {
    this.unlockSurfacePlane();

    if (this.viewerHitTestSource && typeof this.viewerHitTestSource.cancel === "function") {
      try {
        this.viewerHitTestSource.cancel();
      } catch (_) {}
    }
    if (
      this.transientInputSource &&
      typeof this.transientInputSource.cancel === "function"
    ) {
      try {
        this.transientInputSource.cancel();
      } catch (_) {}
    }

    this.viewerHitTestSource = null;
    this.transientInputSource = null;
    this.viewerSpace = null;
  }
}