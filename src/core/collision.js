// [MODULE] src/core/collision.js — 축정렬 바운딩 박스(AABB) 겹침·밀어내기·구역 내 클램프 순수 계산 (구역·개체 간섭 방지의 기준)

import { COLLISION_CONFIG } from "../config.js";

/** {x,y,z} 또는 [x,y,z] 를 [x,y,z] 로 통일 */
export function toVec3(value) {
  if (!value) return [0, 0, 0];
  if (Array.isArray(value)) return [Number(value[0]) || 0, Number(value[1]) || 0, Number(value[2]) || 0];
  return [Number(value.x) || 0, Number(value.y) || 0, Number(value.z) || 0];
}

/** 중심·크기로 박스 생성: { min:[x,y,z], max:[x,y,z] } */
export function boxFromCenterSize(center, size) {
  const c = toVec3(center);
  const s = toVec3(size);
  return {
    min: [c[0] - s[0] / 2, c[1] - s[1] / 2, c[2] - s[2] / 2],
    max: [c[0] + s[0] / 2, c[1] + s[1] / 2, c[2] + s[2] / 2],
  };
}

export function boxCenter(box) {
  return [
    (box.min[0] + box.max[0]) / 2,
    (box.min[1] + box.max[1]) / 2,
    (box.min[2] + box.max[2]) / 2,
  ];
}

export function boxSize(box) {
  return [box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]];
}

export function copyBox(box) {
  return { min: [box.min[0], box.min[1], box.min[2]], max: [box.max[0], box.max[1], box.max[2]] };
}

export function translateBox(box, delta) {
  const d = toVec3(delta);
  return {
    min: [box.min[0] + d[0], box.min[1] + d[1], box.min[2] + d[2]],
    max: [box.max[0] + d[0], box.max[1] + d[1], box.max[2] + d[2]],
  };
}

/** 축별 겹침 길이 — 0 이하면 그 축에서는 떨어져 있다 */
export function overlapDepth(a, b) {
  return [
    Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]),
    Math.min(a.max[1], b.max[1]) - Math.max(a.min[1], b.min[1]),
    Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]),
  ];
}

/** 세 축 모두 epsilon보다 깊게 겹칠 때만 간섭으로 본다 (면이 닿은 것은 통과) */
export function boxesIntersect(a, b, epsilon = COLLISION_CONFIG.epsilon) {
  if (!a || !b) return false;
  const d = overlapDepth(a, b);
  return d[0] > epsilon && d[1] > epsilon && d[2] > epsilon;
}

export function boxContainsPoint(box, point, epsilon = 0) {
  const p = toVec3(point);
  return (
    p[0] >= box.min[0] - epsilon &&
    p[0] <= box.max[0] + epsilon &&
    p[1] >= box.min[1] - epsilon &&
    p[1] <= box.max[1] + epsilon &&
    p[2] >= box.min[2] - epsilon &&
    p[2] <= box.max[2] + epsilon
  );
}

export function boxFitsInside(inner, outer, epsilon = 0) {
  if (!inner || !outer) return false;
  for (let i = 0; i < 3; i += 1) {
    if (inner.min[i] < outer.min[i] - epsilon) return false;
    if (inner.max[i] > outer.max[i] + epsilon) return false;
  }
  return true;
}

/** 박스를 컨테이너 안으로 밀어 넣는다(크기는 유지). 컨테이너보다 크면 그 축은 가운데 정렬 */
export function clampBoxInside(inner, outer) {
  const min = [inner.min[0], inner.min[1], inner.min[2]];
  const max = [inner.max[0], inner.max[1], inner.max[2]];
  for (let i = 0; i < 3; i += 1) {
    const size = max[i] - min[i];
    const outerSize = outer.max[i] - outer.min[i];
    if (size >= outerSize) {
      const center = (outer.min[i] + outer.max[i]) / 2;
      min[i] = center - size / 2;
      max[i] = center + size / 2;
      continue;
    }
    if (min[i] < outer.min[i]) {
      const shift = outer.min[i] - min[i];
      min[i] += shift;
      max[i] += shift;
    }
    if (max[i] > outer.max[i]) {
      const shift = max[i] - outer.max[i];
      min[i] -= shift;
      max[i] -= shift;
    }
  }
  return { min, max };
}

export function sameBox(a, b, epsilon = 1e-6) {
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) {
    if (Math.abs(a.min[i] - b.min[i]) > epsilon) return false;
    if (Math.abs(a.max[i] - b.max[i]) > epsilon) return false;
  }
  return true;
}

export function shrinkBox(box, margin = 0) {
  const m = Math.max(0, Number(margin) || 0);
  const size = boxSize(box);
  return {
    min: [box.min[0] + m, box.min[1] + m, box.min[2] + m],
    max: [
      Math.max(box.min[0] + m, box.max[0] - m),
      Math.max(box.min[1] + m, box.max[1] - m),
      Math.max(box.min[2] + m, box.max[2] - m),
    ],
  };
}

/**
 * 겹친 장애물에서 가장 얇은 축으로 밀어내는 이동량을 계산한다.
 * 반환: { delta:[x,y,z], axis, depth } 또는 null(겹치지 않음)
 */
export function pushOutBox(box, obstacle, epsilon = COLLISION_CONFIG.epsilon, axes = [0, 1, 2]) {
  const depth = overlapDepth(box, obstacle);
  if (!(depth[0] > epsilon && depth[1] > epsilon && depth[2] > epsilon)) return null;

  const allowed = axes.length > 0 ? axes : [0, 1, 2];
  let axis = allowed[0];
  for (const i of allowed) {
    // 부동소수 오차로 축이 바뀌지 않게 1e-6 이상 차이가 날 때만 더 얇은 축을 고른다
    if (depth[i] < depth[axis] - 1e-6) axis = i;
  }

  const boxCenterVal = (box.min[axis] + box.max[axis]) / 2;
  const otherCenterVal = (obstacle.min[axis] + obstacle.max[axis]) / 2;
  const direction = boxCenterVal >= otherCenterVal ? 1 : -1;
  const delta = [0, 0, 0];
  delta[axis] = direction * (depth[axis] + epsilon);
  return { delta, axis, depth: depth[axis] };
}

/**
 * 후보 박스를 장애물들과 부딪히지 않는 자리로 확정한다.
 * - container가 있으면 먼저 안으로 밀어 넣고(가장자리 제한), 더 크면 실패(tooLarge)
 * - 장애물과 겹치면 allowPush일 때 가장 얇은 축으로 밀어 보고, 안 되면 실패(overlap)
 * 반환: { ok, box, clamped, pushed, blockedBy:[장애물 index], reason }
 */
export function resolvePlacement({
  box,
  obstacles = [],
  container = null,
  epsilon = COLLISION_CONFIG.epsilon,
  maxAttempts = COLLISION_CONFIG.maxPushAttempts,
  allowPush = true,
  pushAxes = null,
}) {
  if (!box) return { ok: false, box: null, clamped: false, pushed: false, blockedBy: [], reason: "noBox" };

  let working = copyBox(box);
  let clamped = false;

  if (container) {
    const inside = clampBoxInside(working, container);
    clamped = !sameBox(inside, working, 1e-9);
    working = inside;
    if (!boxFitsInside(working, container, 1e-6)) {
      return {
        ok: false,
        box: copyBox(box),
        clamped,
        pushed: false,
        blockedBy: [],
        reason: "tooLarge",
      };
    }
  }

  const blockedBy = [];
  let pushed = false;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let hitIndex = -1;
    for (let i = 0; i < obstacles.length; i += 1) {
      if (boxesIntersect(working, obstacles[i], epsilon)) {
        hitIndex = i;
        break;
      }
    }

    if (hitIndex === -1) {
      return { ok: true, box: working, clamped, pushed, blockedBy: [], reason: null };
    }

    if (!blockedBy.includes(hitIndex)) blockedBy.push(hitIndex);
    if (!allowPush) break;

    const push = pushOutBox(working, obstacles[hitIndex], epsilon, pushAxes || [0, 1, 2]);
    if (!push) break;

    const candidate = translateBox(working, push.delta);
    if (container && !boxFitsInside(candidate, container, 1e-6)) break;

    working = candidate;
    pushed = true;
  }

  return { ok: false, box: working, clamped, pushed, blockedBy, reason: "overlap" };
}
