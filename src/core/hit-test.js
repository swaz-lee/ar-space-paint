// [MODULE] src/core/hit-test.js — WebXR hit-test 소스 관리 및 화면 터치 좌표→3D 공간 교점 계산

import * as THREE from "three";
import { HIT_TEST_CONFIG } from "../config.js";

export class HitTestManager {
  constructor() {
    this.viewerSpace = null;
    this.viewerHitTestSource = null;

    this.transientInputSource = null;
    this.transientHits = [];

    this.previewPlane = new THREE.Plane(
      new THREE.Vector3(0, 1, 0),
      -HIT_TEST_CONFIG.fallbackFloorHeightMeters
    );
    this.raycaster = new THREE.Raycaster();
    this._tempMatrix = new THREE.Matrix4();
    this._tempPos = new THREE.Vector3();
    this._tempQuat = new THREE.Quaternion();
    this._tempScale = new THREE.Vector3();
    this._tempDir = new THREE.Vector3();
    this._tempOrigin = new THREE.Vector3();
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

  /**
   * AR 프레임 루프 안에서 호출:
   * 1) 화면 중앙 reticle용 hit-test
   * 2) 터치(transient input) hit-test 및 실패 시 카메라 정면 fallbackDistanceMeters 대체 좌표 계산
   */
  updateARFrame(frame, refSpace, camera, pendingPointer) {
    let reticlePose = null;

    if (this.viewerHitTestSource && refSpace) {
      const results = frame.getHitTestResults(this.viewerHitTestSource);
      if (results && results.length > 0) {
        const pose = results[0].getPose(refSpace);
        if (pose) {
          reticlePose = {
            matrixArray: pose.transform.matrix,
            position: new THREE.Vector3(
              pose.transform.position.x,
              pose.transform.position.y,
              pose.transform.position.z
            ),
          };
        }
      }
    }

    let pointerHit = null;
    if (pendingPointer && pendingPointer.active) {
      // 1순위: WebXR transient-input hit-test (터치한 화면 좌표의 실제 표면 교점)
      if (this.transientInputSource && refSpace) {
        const transientResults = frame.getHitTestResultsForTransientInput(
          this.transientInputSource
        );
        if (transientResults && transientResults.length > 0) {
          const firstSource = transientResults[0];
          if (firstSource.results && firstSource.results.length > 0) {
            const pose = firstSource.results[0].getPose(refSpace);
            if (pose) {
              pointerHit = {
                position: new THREE.Vector3(
                  pose.transform.position.x,
                  pose.transform.position.y,
                  pose.transform.position.z
                ),
                isFallback: false,
              };
            }
          }
        }
      }

      // 2순위: transient-input이 없거나 평면 미인식이면 NDC 광선 + fallbackDistanceMeters 대체 지점 사용
      if (!pointerHit && camera) {
        this.raycaster.setFromCamera(
          new THREE.Vector2(pendingPointer.ndcX, pendingPointer.ndcY),
          camera
        );

        // 만약 중앙 reticle 평면이 잡혀 있다면 그 높이를 기준으로 먼저 교차 시도
        if (reticlePose) {
          const dynamicPlane = new THREE.Plane(
            new THREE.Vector3(0, 1, 0),
            -reticlePose.position.y
          );
          const hitPoint = new THREE.Vector3();
          const intersected = this.raycaster.ray.intersectPlane(dynamicPlane, hitPoint);
          if (
            intersected &&
            hitPoint.distanceTo(this.raycaster.ray.origin) <= 6.0
          ) {
            pointerHit = {
              position: hitPoint,
              isFallback: false,
            };
          }
        }

        // 그래도 없으면 카메라(광선) 정면 fallbackDistanceMeters 거리 고정
        if (!pointerHit) {
          const fallbackPoint = new THREE.Vector3()
            .copy(this.raycaster.ray.origin)
            .addScaledVector(
              this.raycaster.ray.direction,
              HIT_TEST_CONFIG.fallbackDistanceMeters
            );
          pointerHit = {
            position: fallbackPoint,
            isFallback: true,
          };
        }
      }
    }

    return {
      reticlePose,
      pointerHit,
    };
  }

  /**
   * 미리보기 폴백 모드용 가상 바닥 평면 교점 계산
   */
  hitTestPreview(ndcX, ndcY, camera) {
    if (!camera) return null;

    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    const hitPoint = new THREE.Vector3();
    const intersected = this.raycaster.ray.intersectPlane(this.previewPlane, hitPoint);

    if (intersected && hitPoint.distanceTo(this.raycaster.ray.origin) <= 15.0) {
      return {
        position: hitPoint,
        isFallback: false,
      };
    }

    const fallbackPoint = new THREE.Vector3()
      .copy(this.raycaster.ray.origin)
      .addScaledVector(
        this.raycaster.ray.direction,
        HIT_TEST_CONFIG.fallbackDistanceMeters
      );

    return {
      position: fallbackPoint,
      isFallback: true,
    };
  }

  dispose() {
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