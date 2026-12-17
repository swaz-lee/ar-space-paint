// [MODULE] src/core/obb.js — 회전한 공간 구역(OBB)의 순수 기하: 월드↔로컬 변환, 점 포함, SAT 겹침, 밀어내기
//  three 비의존. 각도 규약은 three.js rotation.y 와 같다:
//   로컬 +x 는 월드 (cos, 0, -sin), 로컬 +z 는 월드 (sin, 0, cos) 방향이다.

const EPS = 1e-9;

/** 각도를 [-π, π) 로 정리 */
export function normalizeAngle(angle) {
  const a = Number(angle);
  if (!Number.isFinite(a)) return 0;
  const twoPi = Math.PI * 2;
  let wrapped = a % twoPi;
  if (wrapped >= Math.PI) wrapped -= twoPi;
  if (wrapped < -Math.PI) wrapped += twoPi;
  return wrapped;
}

export function toVec3(value) {
  if (!value) return [0, 0, 0];
  if (Array.isArray(value)) return [Number(value[0]) || 0, Number(value[1]) || 0, Number(value[2]) || 0];
  return [Number(value.x) || 0, Number(value.y) || 0, Number(value.z) || 0];
}

/** 구역(또는 그와 같은 모양의 객체) → OBB 계산용 구조 */
export function zoneToObb(zone) {
  const center = toVec3(zone && zone.center);
  const size = toVec3(zone && zone.size).map((v) => Math.abs(v) || 0.001);
  const rotationY = normalizeAngle(zone && zone.rotationY);
  return {
    center,
    size,
    rotationY,
    cos: Math.cos(rotationY),
    sin: Math.sin(rotationY),
    id: zone && zone.id !== undefined ? zone.id : null,
  };
}

/** 바닥 평면(x,z) 위 두 축 — [X축, Z축] */
export function obbAxes2D(obb) {
  return [
    [obb.cos, -obb.sin],
    [obb.sin, obb.cos],
  ];
}

/** 월드 점 → 구역 로컬 좌표 [lx, ly, lz] */
export function pointToLocal(obb, point) {
  const p = toVec3(point);
  const dx = p[0] - obb.center[0];
  const dy = p[1] - obb.center[1];
  const dz = p[2] - obb.center[2];
  return [dx * obb.cos - dz * obb.sin, dy, dx * obb.sin + dz * obb.cos];
}

/** 구역 로컬 좌표 → 월드 좌표 [x, y, z] */
export function pointToWorld(obb, local) {
  const l = toVec3(local);
  return [
    obb.center[0] + l[0] * obb.cos + l[2] * obb.sin,
    obb.center[1] + l[1],
    obb.center[2] - l[0] * obb.sin + l[2] * obb.cos,
  ];
}

/** 로컬 방향 → 월드 방향(회전만) */
export function directionToWorld(obb, direction) {
  const d = toVec3(direction);
  return [d[0] * obb.cos + d[2] * obb.sin, d[1], -d[0] * obb.sin + d[2] * obb.cos];
}

/** 로컬 안쪽 박스(중심 기준 반폭) — 개체를 구역 안에 가둘 때 쓴다 */
export function obbLocalBox(obb, margin = 0) {
  const m = Math.max(0, Number(margin) || 0);
  const half = [obb.size[0] / 2 - m, obb.size[1] / 2 - m, obb.size[2] / 2 - m];
  return {
    min: [-Math.max(0, half[0]), -Math.max(0, half[1]), -Math.max(0, half[2])],
    max: [Math.max(0, half[0]), Math.max(0, half[1]), Math.max(0, half[2])],
  };
}

/** 바닥 위 네 모서리의 (x,z) — 렌더·충돌 확인용 */
export function obbCorners2D(obb) {
  const hx = obb.size[0] / 2;
  const hz = obb.size[2] / 2;
  return [
    [-hx, -hz],
    [hx, -hz],
    [hx, hz],
    [-hx, hz],
  ].map(([lx, lz]) => [
    obb.center[0] + lx * obb.cos + lz * obb.sin,
    obb.center[2] - lx * obb.sin + lz * obb.cos,
  ]);
}

/** 축에 투영한 구간 */
export function projectObb2D(obb, axis) {
  const corners = obbCorners2D(obb);
  let min = Infinity;
  let max = -Infinity;
  for (const corner of corners) {
    const value = corner[0] * axis[0] + corner[1] * axis[1];
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return [min, max];
}

/**
 * 두 OBB 의 바닥 겹침(SAT). y축은 따로 본다.
 * 반환: { hit, depth, axis:[ax,az] } — depth 는 가장 얇게 겹친 축의 겹침 길이
 */
export function obbIntersectInfo(a, b, epsilon = 0) {
  if (!a || !b) return { hit: false, depth: 0, axis: null };
  const aMinY = a.center[1] - a.size[1] / 2;
  const aMaxY = a.center[1] + a.size[1] / 2;
  const bMinY = b.center[1] - b.size[1] / 2;
  const bMaxY = b.center[1] + b.size[1] / 2;
  if (Math.min(aMaxY, bMaxY) - Math.max(aMinY, bMinY) <= epsilon) {
    return { hit: false, depth: 0, axis: null };
  }

  const axes = [...obbAxes2D(a), ...obbAxes2D(b)];
  let best = null;
  for (const axis of axes) {
    const [aMin, aMax] = projectObb2D(a, axis);
    const [bMin, bMax] = projectObb2D(b, axis);
    const overlap = Math.min(aMax, bMax) - Math.max(aMin, bMin);
    if (overlap <= epsilon) return { hit: false, depth: 0, axis: null };
    if (!best || overlap < best.depth) best = { axis: [axis[0], axis[1]], depth: overlap };
  }
  return { hit: true, depth: best.depth, axis: best.axis };
}

export function obbIntersects(a, b, epsilon = 0) {
  return obbIntersectInfo(a, b, epsilon).hit;
}

/** 겹친 두 OBB 를 가장 얇은 축으로 떼어 놓는 최소 이동량 (a 를 움직인다) */
export function obbPushOut(a, b, epsilon = 0) {
  const info = obbIntersectInfo(a, b, epsilon);
  if (!info.hit) return null;
  const axis = info.axis;
  const centerA = a.center[0] * axis[0] + a.center[2] * axis[1];
  const centerB = b.center[0] * axis[0] + b.center[2] * axis[1];
  const direction = centerA >= centerB ? 1 : -1;
  const delta = [axis[0] * direction * (info.depth + epsilon), 0, axis[1] * direction * (info.depth + epsilon)];
  return { delta, depth: info.depth, axis };
}

/** 점이 구역 안(회전 반영)인지. margin 은 바깥 여유 */
export function obbContainsPoint(obb, point, margin = 0) {
  const p = toVec3(point);
  const m = Math.max(0, Number(margin) || 0);
  const local = pointToLocal(obb, p);
  return (
    Math.abs(local[0]) <= obb.size[0] / 2 + m &&
    Math.abs(local[1]) <= obb.size[1] / 2 + m &&
    Math.abs(local[2]) <= obb.size[2] / 2 + m
  );
}

/** 회전 구역을 감싸는 축정렬 박스(AABB) — 다른 시스템과의 호환용 */
export function obbAabb(obb) {
  const hx = Math.abs(obb.cos) * (obb.size[0] / 2) + Math.abs(obb.sin) * (obb.size[2] / 2);
  const hz = Math.abs(obb.sin) * (obb.size[0] / 2) + Math.abs(obb.cos) * (obb.size[2] / 2);
  return {
    min: [obb.center[0] - hx, obb.center[1] - obb.size[1] / 2, obb.center[2] - hz],
    max: [obb.center[0] + hx, obb.center[1] + obb.size[1] / 2, obb.center[2] + hz],
  };
}

/**
 * 개체 중심을 회전 구역 안으로 접는다(개체 반크기 여유).
 * 구역이 개체보다 작은 축은 가운데로 모은다.
 */
export function clampCenterIntoObb(obb, center, size, margin = 0) {
  const c = toVec3(center);
  const s = toVec3(size);
  const local = pointToLocal(obb, c);
  const box = obbLocalBox(obb, margin);
  for (let i = 0; i < 3; i += 1) {
    const half = Math.abs(s[i]) / 2;
    const low = box.min[i] + half;
    const high = box.max[i] - half;
    local[i] = low <= high ? Math.min(high, Math.max(low, local[i])) : (box.min[i] + box.max[i]) / 2;
  }
  return pointToWorld(obb, local);
}

/** 점에서 OBB 표면(바닥 포함)까지의 대략 거리 — 반응 반경 표시용 */
export function obbDistanceToPoint(obb, point) {
  const local = pointToLocal(obb, point);
  const d = [
    Math.max(0, Math.abs(local[0]) - obb.size[0] / 2),
    Math.max(0, Math.abs(local[1]) - obb.size[1] / 2),
    Math.max(0, Math.abs(local[2]) - obb.size[2] / 2),
  ];
  return Math.hypot(d[0], d[1], d[2]);
}

/** 같은 모양인지(회전 포함) */
export function sameObbShape(a, b, epsilon = 1e-6) {
  if (!a || !b) return false;
  return (
    Math.abs(a.center[0] - b.center[0]) <= epsilon &&
    Math.abs(a.center[1] - b.center[1]) <= epsilon &&
    Math.abs(a.center[2] - b.center[2]) <= epsilon &&
    Math.abs(a.size[0] - b.size[0]) <= epsilon &&
    Math.abs(a.size[1] - b.size[1]) <= epsilon &&
    Math.abs(a.size[2] - b.size[2]) <= epsilon &&
    Math.abs(normalizeAngle(a.rotationY - b.rotationY)) <= Math.max(epsilon, EPS)
  );
}
