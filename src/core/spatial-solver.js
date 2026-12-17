// [MODULE] src/core/spatial-solver.js — 이동 결과의 구역 클램프·간섭 해소를 한 곳에서 확정하는 순수 계산
//  모션 엔진은 "가고 싶은 위치"만 계산하고, 실제로 적용할 위치는 항상 이 모듈이 결정한다.
//  정책(policy): 'clampAndHold'(기본) — 구역 안으로 접고, 다른 구역/개체와 부딪히면 그 프레임은 멈춘다.

import { MOTION_CONFIG, COLLISION_CONFIG } from "../config.js";
import { boxFromCenterSize, boxCenter, boxFitsInside, clampBoxInside, boxesIntersect, toVec3 } from "./collision.js";

/** 중심 좌표를 박스 안쪽(개체 반크기만큼 여유)으로 접는다 */
export function clampCenterIntoBox(center, size, box) {
  if (!box) return toVec3(center);
  const c = toVec3(center);
  const half = [size[0] / 2, size[1] / 2, size[2] / 2];
  const out = [...c];
  for (let i = 0; i < 3; i += 1) {
    const low = box.min[i] + half[i];
    const high = box.max[i] - half[i];
    out[i] = low <= high ? Math.min(high, Math.max(low, c[i])) : (box.min[i] + box.max[i]) / 2;
  }
  return out;
}

function hitsAny(box, boxes) {
  for (const other of boxes || []) {
    if (other && boxesIntersect(box, other, 0.001)) return true;
  }
  return false;
}

/**
 * 한 프레임의 이동을 실제 적용 위치로 확정한다.
 *  - maxStepMeters 보다 긴 이동은 잘게 나눠 검사한다(터널링 방지).
 *  - 자기 구역이 있으면 구역 밖으로 나가지 않게 접는다.
 *  - 다른 구역(자기 구역이 있을 때)이나 다른 개체와 겹치면 정책에 따라 멈추거나 통과시킨다.
 *
 * @returns {{ok:boolean, center:number[], box:object, clamped:boolean, blocked:boolean, reason:string}}
 */
export function solveMotionStep({
  previousCenter,
  desiredCenter,
  size,
  ownZoneBox = null,
  otherZoneBoxes = [],
  otherEntityBoxes = [],
  policy = MOTION_CONFIG.conflictPolicy,
  maxStepMeters = MOTION_CONFIG.maxStepMeters,
  epsilon = COLLISION_CONFIG.epsilon,
} = {}) {
  const s = toVec3(size);
  const previous = toVec3(previousCenter);
  const previousBox = boxFromCenterSize(previous, s);
  const desired = toVec3(desiredCenter);

  if (!Number.isFinite(desired[0]) || !Number.isFinite(desired[1]) || !Number.isFinite(desired[2])) {
    return { ok: false, center: previous, box: previousBox, clamped: false, blocked: true, reason: "invalid" };
  }

  const distance = Math.hypot(desired[0] - previous[0], desired[1] - previous[1], desired[2] - previous[2]);
  const stepLimit = Math.max(0.01, Number(maxStepMeters) || MOTION_CONFIG.maxStepMeters);
  const steps = Math.max(1, Math.min(64, Math.ceil(distance / stepLimit)));
  const allowPass = policy === "allow";
  const detour = policy === "detour";

  let clamped = false;
  let acceptedCenter = previous;
  let acceptedBox = previousBox;

  const isFree = (center) => {
    const box = boxFromCenterSize(center, s);
    if (ownZoneBox && !boxFitsInside(box, ownZoneBox, 1e-6)) return false;
    return !hitsAny(box, otherZoneBoxes) && !hitsAny(box, otherEntityBoxes);
  };

  for (let i = 1; i <= steps; i += 1) {
    const f = i / steps;
    const raw = [
      previous[0] + (desired[0] - previous[0]) * f,
      previous[1] + (desired[1] - previous[1]) * f,
      previous[2] + (desired[2] - previous[2]) * f,
    ];

    let candidate = raw;
    if (ownZoneBox && !boxFitsInside(boxFromCenterSize(raw, s), ownZoneBox, 1e-6)) {
      candidate = boxCenter(clampBoxInside(boxFromCenterSize(raw, s), ownZoneBox));
      clamped = true;
    }

    const candidateBox = boxFromCenterSize(candidate, s);
    const blockedByZone = Boolean(ownZoneBox) && hitsAny(candidateBox, otherZoneBoxes);
    const blockedByEntity = hitsAny(candidateBox, otherEntityBoxes);

    if ((blockedByZone || blockedByEntity) && !allowPass) {
      // 우회(detour): 막힌 축을 빼고 다른 축으로만 미끄러져 본다
      if (detour) {
        const slides = [
          [candidate[0], acceptedCenter[1], acceptedCenter[2]],
          [acceptedCenter[0], acceptedCenter[1], candidate[2]],
        ];
        let slid = false;
        for (const slide of slides) {
          const clampedSlide = ownZoneBox
            ? boxCenter(clampBoxInside(boxFromCenterSize(slide, s), ownZoneBox))
            : slide;
          if (isFree(clampedSlide)) {
            acceptedCenter = clampedSlide;
            acceptedBox = boxFromCenterSize(clampedSlide, s);
            slid = true;
            break;
          }
        }
        if (slid) continue;
      }

      // 반사(reflect): 이번 프레임을 되돌린다. 호출자(모션 엔진)가 시간을 되감아 실제로 되튕긴다.
      if (policy === "reflect") {
        return {
          ok: false,
          center: acceptedCenter,
          box: acceptedBox,
          clamped,
          blocked: true,
          bounced: true,
          reason: blockedByEntity ? "entity" : "zone",
        };
      }

      return {
        ok: false,
        center: acceptedCenter,
        box: acceptedBox,
        clamped,
        blocked: true,
        bounced: false,
        reason: blockedByEntity ? "entity" : "zone",
      };
    }

    acceptedCenter = candidate;
    acceptedBox = candidateBox;
  }

  const moved = distance > epsilon;
  return { ok: true, center: acceptedCenter, box: acceptedBox, clamped, blocked: false, bounced: false, reason: moved ? "moved" : "still" };
}
