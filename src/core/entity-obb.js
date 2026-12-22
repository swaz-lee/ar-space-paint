// [MODULE] src/core/entity-obb.js — 회전한 개체의 바닥 OBB(회전 사각형) 충돌 검사 (0.39.0)
//
//  기존 이동·크기 검사(resolvePlacement)는 축정렬 박스(AABB) 기준이라 회전(Y)한 개체가 이웃 개체·구역과
//  비스듬히 겹치는 경우를 놓쳤다. 여기서는 바닥(x,z) 평면의 회전 사각형 두 개를 분리축 정리(SAT)로 비교하고,
//  구역 안 개체는 회전 뒤 네 모서리가 구역 OBB 안에 남는지도 확인한다.
//  three 비의존 순수 모듈 — AI 도구 검증(dry-run)과 기즈모 회전 경고가 함께 쓴다.

import { zoneToObb, obbContainsPoint } from "./obb.js";

function halfExtents(size) {
  const s = Array.isArray(size) ? size : [0.3, 0.3, 0.3];
  return [Math.abs(Number(s[0]) || 0.001) / 2, Math.abs(Number(s[1]) || 0.001) / 2, Math.abs(Number(s[2]) || 0.001) / 2];
}

/** 개체의 바닥 회전 사각형 — center/size/rotationY 를 지정하면 그 값으로 예측한다 */
export function entityFootprint(entity, { center = null, size = null, rotationY = null } = {}) {
  const c = center || (entity && entity.center) || [0, 0, 0];
  const s = size || (entity && entity.size) || [0.3, 0.3, 0.3];
  const rot =
    rotationY === null || rotationY === undefined
      ? entity && entity.pose && Number.isFinite(entity.pose.rotationY)
        ? entity.pose.rotationY
        : 0
      : rotationY;
  const half = halfExtents(s);
  return {
    cx: Number(c[0]) || 0,
    cy: Number(c[1]) || 0,
    cz: Number(c[2]) || 0,
    hx: half[0],
    hy: half[1],
    hz: half[2],
    rot,
    cos: Math.cos(rot),
    sin: Math.sin(rot),
  };
}

/** 바닥(x,z) 위 회전 사각형 두 개가 겹치는지 — SAT(4축) + 높이(Y) 구간 겹침 */
export function footprintsOverlap(a, b, epsilon = 1e-4) {
  if (!a || !b) return false;
  // 높이 구간이 닿지 않으면 겹치지 않는다
  if (Math.abs(a.cy - b.cy) >= a.hy + b.hy - epsilon) return false;
  // 각 사각형의 로컬 x·z 축 (pointToLocal 규칙: lx = dx*cos - dz*sin, lz = dx*sin + dz*cos)
  const axes = [
    [a.cos, -a.sin],
    [a.sin, a.cos],
    [b.cos, -b.sin],
    [b.sin, b.cos],
  ];
  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;
  const project = (fp, ax, az) => Math.abs(ax * fp.cos - az * fp.sin) * fp.hx + Math.abs(ax * fp.sin + az * fp.cos) * fp.hz;
  for (const [ax, az] of axes) {
    const dist = Math.abs(dx * ax + dz * az);
    const ra = project(a, ax, az);
    const rb = project(b, ax, az);
    if (dist >= ra + rb - epsilon) return false;
  }
  return true;
}

/** 회전 사각형의 네 모서리 (x,z) */
export function footprintCorners(fp) {
  const ux = [fp.cos, -fp.sin];
  const uz = [fp.sin, fp.cos];
  const out = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      out.push([fp.cx + ux[0] * fp.hx * sx + uz[0] * fp.hz * sz, fp.cz + ux[1] * fp.hx * sx + uz[1] * fp.hz * sz]);
    }
  }
  return out;
}

/**
 * 이 개체를 회전(또는 회전+이동/크기)했을 때 부딪히는 것들을 찾는다.
 * 반환: [{ type:"entity"|"zone", id, label }]
 */
export function checkEntityRotationFit(controller, entity, { center = null, size = null, rotationY = null } = {}) {
  const conflicts = [];
  if (!controller || !entity) return conflicts;
  const candidate = entityFootprint(entity, { center, size, rotationY });
  const others = controller.entityManager.list();
  for (const other of others) {
    if (!other || other.id === entity.id) continue;
    if (footprintsOverlap(candidate, entityFootprint(other))) {
      conflicts.push({ type: "entity", id: other.id, label: controller._viewerLabel(other) || other.id });
    }
  }
  if (entity.zoneId) {
    const zone = controller.zoneManager.get(entity.zoneId);
    if (zone) {
      const obb = zoneToObb(zone);
      const corners = footprintCorners(candidate);
      const outside = corners.some(([x, z]) => !obbContainsPoint(obb, [x, candidate.cy, z], 0.0005));
      if (outside) conflicts.push({ type: "zone", id: zone.id, label: zone.label || zone.id });
    }
  }
  return conflicts;
}
