// [MODULE] src/core/surface-snap.js — 회전 구역의 6개 면(벽·바닥·천장)과 화면 광선의 교점 계산 (순수 기하, three 비의존)
//  0.13.0 '구역 표면 스냅 그리기'의 기준. 획의 점은 항상 선택한 면 위에 놓인다.

import { SNAP_PAINT_CONFIG } from "../config.js";
import { zoneToObb, pointToWorld, directionToWorld } from "./obb.js";

const FACE_SPECS = [
  // face, 로컬 중심(비율), 로컬 노멀, 로컬 right, 로컬 up, 반폭(비율)
  { face: "px", offset: [0.5, 0, 0], normal: [1, 0, 0], right: [0, 0, -1], up: [0, 1, 0], half: ["z", "y"] },
  { face: "nx", offset: [-0.5, 0, 0], normal: [-1, 0, 0], right: [0, 0, 1], up: [0, 1, 0], half: ["z", "y"] },
  { face: "pz", offset: [0, 0, 0.5], normal: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0], half: ["x", "y"] },
  { face: "nz", offset: [0, 0, -0.5], normal: [0, 0, -1], right: [-1, 0, 0], up: [0, 1, 0], half: ["x", "y"] },
  { face: "top", offset: [0, 0.5, 0], normal: [0, 1, 0], right: [1, 0, 0], up: [0, 0, -1], half: ["x", "z"] },
  { face: "bottom", offset: [0, -0.5, 0], normal: [0, -1, 0], right: [1, 0, 0], up: [0, 0, 1], half: ["x", "z"] },
];

const AXIS_INDEX = { x: 0, y: 1, z: 2 };

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** 구역의 6개 면 — 월드 좌표 중심·노멀·오른쪽·위·반폭 */
export function zoneFaces(zone, { offset = SNAP_PAINT_CONFIG.faceOffsetMeters } = {}) {
  if (!zone) return [];
  const obb = zoneToObb(zone);
  const faces = [];
  for (const spec of FACE_SPECS) {
    if (spec.half.some((axis) => obb.size[AXIS_INDEX[axis]] < 0.02)) continue;
    const localCenter = [
      spec.offset[0] * obb.size[0],
      spec.offset[1] * obb.size[1],
      spec.offset[2] * obb.size[2],
    ];
    const right = directionToWorld(obb, spec.right);
    const up = directionToWorld(obb, spec.up);
    const normal = directionToWorld(obb, spec.normal);
    const center = pointToWorld(
      obb,
      [
        localCenter[0] + spec.normal[0] * offset,
        localCenter[1] + spec.normal[1] * offset,
        localCenter[2] + spec.normal[2] * offset,
      ]
    );
    faces.push({
      zoneId: zone.id,
      face: spec.face,
      label: SNAP_PAINT_CONFIG.faceLabels[spec.face] || spec.face,
      center,
      normal,
      right,
      up,
      halfRight: obb.size[AXIS_INDEX[spec.half[0]]] / 2,
      halfUp: obb.size[AXIS_INDEX[spec.half[1]]] / 2,
    });
  }
  return faces;
}

/** 특정 면 하나 */
export function zoneFace(zone, faceId, options = {}) {
  return zoneFaces(zone, options).find((face) => face.face === faceId) || null;
}

/**
 * 광선과 한 면의 교점.
 * 반환: { distance, point, u, v, inside } — inside 는 면 범위 안인지
 */
export function intersectFace(face, origin, direction, { maxDistance = SNAP_PAINT_CONFIG.maxDistanceMeters } = {}) {
  if (!face || !origin || !direction) return null;
  const denom = dot3(direction, face.normal);
  if (Math.abs(denom) < 1e-6) return null;
  const toFace = [face.center[0] - origin[0], face.center[1] - origin[1], face.center[2] - origin[2]];
  const distance = dot3(toFace, face.normal) / denom;
  if (!Number.isFinite(distance) || distance <= 0.001 || distance > maxDistance) return null;
  const point = [
    origin[0] + direction[0] * distance,
    origin[1] + direction[1] * distance,
    origin[2] + direction[2] * distance,
  ];
  const rel = [point[0] - face.center[0], point[1] - face.center[1], point[2] - face.center[2]];
  const u = dot3(rel, face.right);
  const v = dot3(rel, face.up);
  return {
    distance,
    point,
    u,
    v,
    inside: Math.abs(u) <= face.halfRight + 1e-6 && Math.abs(v) <= face.halfUp + 1e-6,
  };
}

/** 한 구역의 6면 중 광선이 닿는 면 — 기본은 면 범위 안(inside)인 것만 고른다 */
export function intersectZone(zone, origin, direction, { requireInside = true, ...options } = {}) {
  let best = null;
  for (const face of zoneFaces(zone, options)) {
    const hit = intersectFace(face, origin, direction, options);
    if (!hit) continue;
    if (requireInside && !hit.inside) continue;
    if (!best || hit.distance < best.distance) {
      best = { ...hit, face: face.face, label: face.label, normal: face.normal, zoneId: zone.id, faceRef: face };
    }
  }
  return best;
}

/**
 * 여러 구역 중 광선이 먼저 닿는 면.
 * preferredZoneId 가 주어지면 그 구역을 우선한다(선택한 구역에만 그리는 동작).
 */
export function intersectZones(zones, origin, direction, { preferredZoneId = null, requireInside = true, ...options } = {}) {
  const list = Array.isArray(zones) ? zones : [];
  const ordered = preferredZoneId
    ? [...list.filter((z) => z.id === preferredZoneId), ...list.filter((z) => z.id !== preferredZoneId)]
    : list;

  let best = null;
  for (const zone of ordered) {
    const hit = intersectZone(zone, origin, direction, { ...options, requireInside });
    if (!hit) continue;
    if (!best || hit.distance < best.distance) best = hit;
    if (preferredZoneId && zone.id === preferredZoneId) break;
  }
  return best;
}

/** 점을 면 위로 정확히 투영한다(획 점 보정용) */
export function projectPointToFace(face, point) {
  if (!face || !point) return null;
  const rel = [point[0] - face.center[0], point[1] - face.center[1], point[2] - face.center[2]];
  const distance = dot3(rel, face.normal);
  return [
    point[0] - face.normal[0] * distance,
    point[1] - face.normal[1] * distance,
    point[2] - face.normal[2] * distance,
  ];
}

/** 면 위의 (u,v) → 월드 점. 반폭 밖이면 잘라낸다(면 밖으로 선이 새지 않게) */
export function faceLocalToWorld(face, u, v) {
  const cu = Math.max(-face.halfRight, Math.min(face.halfRight, u));
  const cv = Math.max(-face.halfUp, Math.min(face.halfUp, v));
  return [
    face.center[0] + face.right[0] * cu + face.up[0] * cv,
    face.center[1] + face.right[1] * cu + face.up[1] * cv,
    face.center[2] + face.right[2] * cu + face.up[2] * cv,
  ];
}

/** 두 스냅 점이 이어 그릴 만큼 가까운지(다른 면/구역으로 건너뛰면 끊는다) */
export function shouldSplitSnapStroke(previous, next, gapMeters = SNAP_PAINT_CONFIG.splitGapMeters) {
  if (!previous || !next) return false;
  if (previous.zoneId !== next.zoneId || previous.face !== next.face) return true;
  const d = Math.hypot(next.point[0] - previous.point[0], next.point[1] - previous.point[1], next.point[2] - previous.point[2]);
  return d > gapMeters;
}
