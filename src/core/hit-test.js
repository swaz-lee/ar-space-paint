// [MODULE] src/core/hit-test.js — WebXR hit-test(position + normal), 폰 붓/공중 3D 점 계산 및 표면 잠금 평면 교점 계산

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
    this._tempForward = new THREE.Vector3();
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
    const safeNormal =
      normal && normal.lengthSq() > 0.0001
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

  /**
   * 폰 붓 모드: 카메라 월드 자세(정면 방향 * phoneBrushDistanceMeters)에서 붓끝 3D 좌표 계산
   */
  computePhoneBrushPoint(camera, distanceMeters = DRAW_CONFIG.phoneBrushDistanceMeters) {
    if (!camera) return null;
    camera.updateMatrixWorld();

    const dist =
      typeof distanceMeters === "number" && distanceMeters > 0
        ? distanceMeters
        : DRAW_CONFIG.phoneBrushDistanceMeters;

    const worldPos = new THREE.Vector3();
    const forwardDir = new THREE.Vector3();
    camera.getWorldPosition(worldPos);
    camera.getWorldDirection(forwardDir);

    if (forwardDir.lengthSq() < 0.0001) {
      forwardDir.set(0, 0, -1);
    } else {
      forwardDir.normalize();
    }

    return worldPos.addScaledVector(forwardDir, dist);
  }

  /**
   * 공중 모드: 카메라 광선 방향으로 airDistanceMeters 만큼 뻗은 3D 구면 좌표 계산
   */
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

  /**
   * 화면 좌표(NDC) → 카메라 광선. 스케치판처럼 평면 교점을 직접 계산하는 쪽에 넘겨 쓴다.
   * 반환: { origin:[x,y,z], direction:[x,y,z] } | null
   */
  cameraRay(ndcX, ndcY, camera) {
    if (!camera) return null;
    camera.updateMatrixWorld();
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    const { origin, direction } = this.raycaster.ray;
    if (!origin || !direction) return null;
    return {
      origin: [origin.x, origin.y, origin.z],
      direction: [direction.x, direction.y, direction.z],
    };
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