// [MODULE] src/core/scene-store.js — 장면(Scene) 직렬화·검증·v1→v2 마이그레이션·localStorage 어댑터 (three 비의존 순수 모듈)
//  설계(제미나이 리뷰 반영):
//   - 저장 좌표는 전부 '로컬 앵커 원점 기준 미터(m)' — 기기 절대좌표·화면 픽셀·Three.js 메시는 섞지 않는다(추후 공유 시 원점 정렬만 하면 재사용).
//   - 최상위에 schemaVersion/appVersion/projectId/revision/coordinateSpace 를 고정해 다인 공유의 기초로 삼는다.
//   - 가져오기(import)는 NaN·Infinity·음수 크기·알 수 없는 kind·없는 zoneId 를 경고로 남기고 안전한 값으로 복구한다.

import {
  APP_VERSION,
  SCHEMA_VERSION,
  SCENE_CONFIG,
  ZONE_CONFIG,
  ZONE_OBB_CONFIG,
  ENTITY_CONFIG,
  MOTION_CONFIG,
  STROKE_DEFAULTS,
  GEO_CONFIG,
  TRIGGER_CONFIG,
  GAZE_CONFIG,
  STAGE_CONFIG,
  PLACE_CONFIG,
} from "../config.js";
import {
  createWaypointPath,
  createWallFollowMotion,
  createSpiralMotion,
  createMotionRig,
  normalizeRig,
  MOTION_RIG_VERSION,
} from "./motion.js";
import { normalizeTextSpec } from "./text-spec.js";
import { normalizeChains } from "./chain.js";
import { normalizeAngle } from "./obb.js";
import { normalizeAssets } from "./assets.js";
import { normalizeModels } from "./models.js";
import { normalizeModelEdit } from "./model-edit.js";
import { normalizeRoom } from "./room.js";
import { normalizeCategory } from "./platform.js";
import { normalizeMarkerAnchors } from "./markerAnchor.js";

const COORDINATE_SPACE = {
  basis: "local-anchor",
  unit: "m",
  handedness: "right-handed-minus-z-forward",
};

const VALID_PATH_KINDS = [
  MOTION_CONFIG.PATHS.WAYPOINTS,
  MOTION_CONFIG.PATHS.WALL_FOLLOW,
  MOTION_CONFIG.PATHS.SPIRAL,
];
const VALID_LAYER_KINDS = Object.values(MOTION_CONFIG.LAYERS);
const VALID_ENTITY_KINDS = Object.values(ENTITY_CONFIG.KINDS);
const VALID_MODES = Object.values(MOTION_CONFIG.MODES);
const VALID_CURVES = Object.values(MOTION_CONFIG.CURVES);

export function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

/** [x,y,z] 또는 {x,y,z} → 유한한 3원소 배열. 숫자가 아니거나 비정상이면 null (null/문자열을 0으로 바꾸지 않는다) */
export function toFiniteVec3(value, maxAbs = SCENE_CONFIG.maxCoordinateAbs) {
  if (!value) return null;
  let raw;
  if (Array.isArray(value)) raw = value;
  else if (typeof value === "object") raw = [value.x, value.y, value.z];
  else return null;
  const out = [raw[0], raw[1], raw[2]];
  if (!out.every((v) => typeof v === "number" && Number.isFinite(v))) return null;
  return out.map((n) => clamp(n, -maxAbs, maxAbs));
}

// ===================== 앵커 로컬 ↔ 월드 변환 (anchor.js 와 같은 공식) =====================

export function normalizeOrigin(origin) {
  const pos = toFiniteVec3(origin && origin.position) || [0, 0, 0];
  const rotationY = isFiniteNumber(origin && origin.rotationY) ? origin.rotationY : 0;
  return { position: pos, rotationY };
}

export function worldToLocalPoint(point, origin) {
  const o = normalizeOrigin(origin);
  const p = toFiniteVec3(point) || [0, 0, 0];
  const dx = p[0] - o.position[0];
  const dy = p[1] - o.position[1];
  const dz = p[2] - o.position[2];
  const cos = Math.cos(-o.rotationY);
  const sin = Math.sin(-o.rotationY);
  return [dx * cos - dz * sin, dy, dx * sin + dz * cos];
}

export function localToWorldPoint(point, origin) {
  const o = normalizeOrigin(origin);
  const p = toFiniteVec3(point) || [0, 0, 0];
  const cos = Math.cos(o.rotationY);
  const sin = Math.sin(o.rotationY);
  return [
    o.position[0] + (p[0] * cos - p[2] * sin),
    o.position[1] + p[1],
    o.position[2] + (p[0] * sin + p[2] * cos),
  ];
}

/** 방향 벡터(위치 이동 없음) 회전 — 월드→로컬 */
export function worldToLocalDir(dir, rotationY = 0) {
  const d = toFiniteVec3(dir) || [0, 0, 0];
  const cos = Math.cos(-rotationY);
  const sin = Math.sin(-rotationY);
  return [d[0] * cos - d[2] * sin, d[1], d[0] * sin + d[2] * cos];
}

/** 방향 벡터 회전 — 로컬→월드 */
export function localToWorldDir(dir, rotationY = 0) {
  const d = toFiniteVec3(dir) || [0, 0, 0];
  const cos = Math.cos(rotationY);
  const sin = Math.sin(rotationY);
  return [d[0] * cos - d[2] * sin, d[1], d[0] * sin + d[2] * cos];
}

// ===================== 모션 rig 직렬화 =====================

/** 런타임 rig(월드 좌표) → 저장용 rig(로컬 좌표). 파생 필드(samples/lengths/up 등)는 저장하지 않고 복원 때 다시 계산한다 */
export function localizeRig(rig, origin) {
  const normalized = normalizeRig(rig);
  if (!normalized) return null;

  let path = null;
  const p = normalized.path;
  if (p && VALID_PATH_KINDS.includes(p.kind)) {
    if (p.kind === MOTION_CONFIG.PATHS.WAYPOINTS) {
      path = {
        kind: p.kind,
        points: (p.points || []).map((pt) => worldToLocalPoint(pt, origin)),
        mode: VALID_MODES.includes(p.mode) ? p.mode : MOTION_CONFIG.MODES.PINGPONG,
        curve: VALID_CURVES.includes(p.curve) ? p.curve : MOTION_CONFIG.CURVES.LINEAR,
        speed: isFiniteNumber(p.speed) ? p.speed : MOTION_CONFIG.pointSpeedMPS,
      };
    } else if (p.kind === MOTION_CONFIG.PATHS.WALL_FOLLOW) {
      path = {
        kind: p.kind,
        anchor: worldToLocalPoint(p.anchor, origin),
        normal: worldToLocalDir(p.normal, normalizeOrigin(origin).rotationY),
        tangent: worldToLocalDir(p.tangent, normalizeOrigin(origin).rotationY),
        span: p.span,
        bob: p.bob,
        hz: p.hz,
        distance: p.distance,
      };
    } else if (p.kind === MOTION_CONFIG.PATHS.SPIRAL) {
      const localAxisPoint = worldToLocalPoint([p.axis[0], p.baseY, p.axis[1]], origin);
      path = {
        kind: p.kind,
        axis: [localAxisPoint[0], localAxisPoint[2]],
        baseY: localAxisPoint[1],
        radius: p.radius,
        rise: p.rise,
        turns: p.turns,
        duration: p.duration,
        phase: p.phase,
      };
    }
  }

  const layers = (normalized.layers || [])
    .filter((layer) => layer && VALID_LAYER_KINDS.includes(layer.kind))
    .slice(0, MOTION_CONFIG.maxLayers)
    .map((layer) => ({ kind: layer.kind, params: { ...(layer.params || {}) } }));

  if (!path && layers.length === 0) return null;
  return {
    rigVersion: MOTION_RIG_VERSION,
    path,
    layers,
    speedScale: normalized.speedScale,
  };
}

/** 저장용 rig(로컬 좌표) → 런타임 rig(월드 좌표). 알 수 없는 kind 는 경고 후 버린다 */
export function localizeRigToWorld(stored, origin, warnings = []) {
  if (!stored || typeof stored !== "object") return null;
  const o = normalizeOrigin(origin);
  let path = null;
  const p = stored.path;
  if (p && typeof p === "object") {
    if (p.kind === MOTION_CONFIG.PATHS.WAYPOINTS) {
      const pts = (Array.isArray(p.points) ? p.points : [])
        .map((pt) => toFiniteVec3(pt))
        .filter(Boolean)
        .map((pt) => localToWorldPoint(pt, o));
      if (pts.length > 0) {
        path = createWaypointPath({
          points: pts,
          mode: p.mode,
          curve: p.curve,
          speed: p.speed,
        });
      } else {
        warnings.push("경유지 경로의 좌표가 없어 경로를 건너뛰었습니다.");
      }
    } else if (p.kind === MOTION_CONFIG.PATHS.WALL_FOLLOW) {
      const anchor = toFiniteVec3(p.anchor);
      if (anchor) {
        path = createWallFollowMotion({
          anchor: localToWorldPoint(anchor, o),
          normal: localToWorldDir(toFiniteVec3(p.normal) || [0, 0, 1], o.rotationY),
          tangent: localToWorldDir(toFiniteVec3(p.tangent) || [1, 0, 0], o.rotationY),
          span: p.span,
          bob: p.bob,
          hz: p.hz,
          distance: p.distance,
        });
      } else {
        warnings.push("벽면 경로의 기준 좌표가 없어 경로를 건너뛰었습니다.");
      }
    } else if (p.kind === MOTION_CONFIG.PATHS.SPIRAL) {
      const axis = toFiniteVec3([p.axis?.[0], p.baseY, p.axis?.[1]]);
      if (axis && Array.isArray(p.axis)) {
        const world = localToWorldPoint(axis, o);
        path = createSpiralMotion({
          axis: [world[0], world[1], world[2]],
          baseY: world[1],
          radius: p.radius,
          rise: p.rise,
          turns: p.turns,
          duration: p.duration,
          phase: p.phase,
        });
      } else {
        warnings.push("기둥 나선 경로의 축 좌표가 없어 경로를 건너뛰었습니다.");
      }
    } else {
      warnings.push(`알 수 없는 이동 경로 종류(${String(p.kind)})를 건너뛰었습니다.`);
    }
  }

  const layers = [];
  if (Array.isArray(stored.layers)) {
    for (const layer of stored.layers) {
      if (!layer || !VALID_LAYER_KINDS.includes(layer.kind)) {
        if (layer && layer.kind !== undefined) warnings.push(`알 수 없는 동작 레이어(${String(layer.kind)})를 건너뛰었습니다.`);
        continue;
      }
      if (layers.some((existing) => existing.kind === layer.kind)) continue;
      if (layers.length >= MOTION_CONFIG.maxLayers) break;
      const params = { ...(MOTION_CONFIG.layerDefaults[layer.kind] || {}) };
      for (const [key, value] of Object.entries(layer.params || {})) {
        if (isFiniteNumber(value)) params[key] = value;
      }
      layers.push({ kind: layer.kind, params });
    }
  }

  if (!path && layers.length === 0) return null;
  return createMotionRig({ path, layers, speedScale: stored.speedScale });
}

// ===================== 내보내기 (런타임 → v2 객체) =====================

export function createProjectId(now = Date.now(), random = Math.random) {
  const d = new Date(now);
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const suffix = Math.floor(clamp(Number(random()) || 0, 0, 0.999999) * 0xffffff)
    .toString(16)
    .padStart(6, "0");
  return `proj_${ymd}_${suffix}`;
}

/**
 * 현재 런타임 상태를 저장용 v2 장면 객체로 만든다.
 *  anchor: { position:[x,y,z], rotationY } — 로컬 좌표의 기준이 되는 앵커 원점(월드)
 *  geo: { enabled, simulated, reference:{lat,lon,alt,yawRad,arOrigin,marker,altitudeUsed}|null, manualOffset } | null
 *  zones / entities: ZoneManager.list() / EntityManager.list() (월드 좌표)
 *  strokes: StrokeManager.exportStrokes() → [{ id, brush, points(:로컬 좌표) }]
 */
export function exportSceneData({
  anchor,
  geo = null,
  zones = [],
  entities = [],
  strokes = [],
  chains = [],
  assets = [],
  models = [],
  markers = [],
  settings = null,
  projectId = null,
  revision = 1,
  appVersion = APP_VERSION,
  savedAt = null,
} = {}) {
  const origin = normalizeOrigin(anchor);
  const projectIdValue = projectId || createProjectId();

  const localZones = (zones || []).map((z) => ({
    id: z.id,
    label: z.label,
    center: worldToLocalPoint(z.center, origin),
    size: toFiniteVec3(z.size) || [...ZONE_CONFIG.defaultSize],
    rotationY: isFiniteNumber(z.rotationY) ? z.rotationY : 0,
    color: typeof z.color === "string" && /^#[0-9a-fA-F]{6}$/.test(z.color) ? z.color : ZONE_OBB_CONFIG.palette[0],
    opacity: isFiniteNumber(z.opacity) ? z.opacity : 1,
    locked: Boolean(z.locked),
    owner: typeof z.owner === "string" ? z.owner.slice(0, PLACE_CONFIG.creatorNameMaxLength) : "",
  }));

  const localEntities = (entities || []).map((e) => ({
    id: e.id,
    kind: e.kind,
    center: worldToLocalPoint(e.center, origin),
    size: toFiniteVec3(e.size) || [...(ENTITY_CONFIG.defaultSizes[e.kind] || ENTITY_CONFIG.defaultSizes.cube)],
    zoneId: e.zoneId ?? null,
    trigger: sanitizeTrigger(e.trigger, null),
    motion: e.motion ? localizeRig(e.motion, origin) : null,
    motionPlaying: Boolean(e.motionPlaying),
    motionTime: isFiniteNumber(e.motionTime) ? e.motionTime : 0,
    pose: {
      rotationX: isFiniteNumber(e.rotationX) ? e.rotationX : e.pose?.rotationX || 0,
      rotationY: isFiniteNumber(e.rotationY) ? e.rotationY : e.pose?.rotationY || 0,
      rotationZ: isFiniteNumber(e.rotationZ) ? e.rotationZ : e.pose?.rotationZ || 0,
      scaleMul: isFiniteNumber(e.scaleMul) ? e.scaleMul : e.pose?.scaleMul || 1,
      billboard: Boolean(e.billboard ?? e.pose?.billboard),
    },
    text: normalizeTextSpec(e.text, e.kind),
    hidden: Boolean(e.hidden),
    category: normalizeCategory(e.category, e.kind),
    motionPolicy: Object.values(MOTION_CONFIG.POLICIES).includes(e.motionPolicy) ? e.motionPolicy : null,
    imageId: e.kind === ENTITY_CONFIG.KINDS.IMAGE && typeof e.imageId === "string" && e.imageId ? e.imageId : null,
    modelId: e.kind === ENTITY_CONFIG.KINDS.MODEL && typeof e.modelId === "string" && e.modelId ? e.modelId : null,
    ...normalizeModelEdit(e),
  }));

  const localStrokes = (strokes || []).map((s) => ({
    id: s.id,
    brush: { ...STROKE_DEFAULTS.brush, ...(s.brush || {}) },
    points: (s.points || s.localPoints || []).map((pt) =>
      Array.isArray(pt) ? [pt[0], pt[1], pt[2]] : [pt.x, pt.y, pt.z]
    ),
  }));

  let geoHint = { enabled: false, simulated: false, reference: null, manualOffset: [0, 0, 0] };
  if (geo && typeof geo === "object") {
    const ref = geo.reference || null;
    geoHint = {
      enabled: Boolean(geo.enabled ?? Boolean(ref)),
      simulated: Boolean(geo.simulated),
      reference: ref
        ? {
            lat: ref.lat,
            lon: ref.lon,
            alt: ref.alt,
            yawRad: ref.yawRad,
            arOrigin: worldToLocalPoint(ref.arOrigin || [0, 0, 0], origin),
            marker: worldToLocalPoint(ref.marker || ref.arOrigin || [0, 0, 0], origin),
            altitudeUsed: Boolean(ref.altitudeUsed),
          }
        : null,
      manualOffset: toFiniteVec3(geo.manualOffset) || [0, 0, 0],
    };
  }

  return {
    schemaVersion: SCENE_CONFIG.schemaVersion,
    appVersion,
    projectId: projectIdValue,
    revision: Number.isFinite(revision) ? Math.max(1, Math.floor(revision)) : 1,
    savedAt: savedAt || new Date().toISOString(),
    coordinateSpace: { ...COORDINATE_SPACE },
    anchor: {
      localOrigin: origin,
      geoHint,
      // 0.44.0 — QR·마커 현장 고정 앵커. 이 필드가 없는 기존 v8 장면도 그대로 열린다(기본값 [])
      markers: normalizeMarkerAnchors(markers, { sceneId: projectIdValue }),
    },
    zones: localZones,
    entities: localEntities,
    strokes: localStrokes,
    assets: normalizeAssets(assets),
    models: normalizeModels(models),
    chains: (chains || []).map((rule) => ({
      id: rule.id,
      enabled: rule.enabled !== false,
      when: { type: rule.when.type, zoneId: rule.when.zoneId ?? null, entityId: rule.when.entityId ?? null },
      actions: (rule.actions || []).map((action) => ({ kind: action.kind, targetId: action.targetId ?? null, ...(action.value !== undefined ? { value: action.value } : {}) })),
      cooldownMs: isFiniteNumber(rule.cooldownMs) ? rule.cooldownMs : 900,
      once: Boolean(rule.once),
    })),
    settings: {
      gridSnap: Boolean(settings && settings.gridSnap),
      template: settings && typeof settings.template === "string" ? settings.template : null,
      theme: STAGE_CONFIG.themes.some((t) => t.id === (settings && settings.theme)) ? settings.theme : STAGE_CONFIG.defaultTheme,
      creatorName:
        settings && typeof settings.creatorName === "string" && settings.creatorName.trim()
          ? settings.creatorName.trim().slice(0, PLACE_CONFIG.creatorNameMaxLength)
          : null,
      room: normalizeRoom(settings && settings.room),
    },
  };
}

// ===================== 마이그레이션 (v1 → v2) =====================

function defaultGeoHint() {
  return { enabled: false, simulated: false, reference: null, manualOffset: [0, 0, 0] };
}

/**
 * 어떤 버전의 장면이든 v2 형태로 승격한다. 지원하지 않는 상위 스키마는 명시적 오류로 돌려준다.
 *  v1: { schemaVersion:1, anchor:{position, rotationY}, layers:[{strokes:[{id,brush,points}]}] }
 */
export function migrateToV2(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "장면 데이터가 JSON 객체가 아닙니다." };
  }

  let version = raw.schemaVersion;
  if (version === undefined || version === null) {
    if (Array.isArray(raw.layers)) version = 1;
    else if (Array.isArray(raw.zones) || Array.isArray(raw.entities) || Array.isArray(raw.strokes)) version = 2;
    else return { ok: false, error: "장면 데이터에 schemaVersion 이 없어 형식을 알 수 없습니다." };
  }
  if (!Number.isInteger(version) || version < 1) {
    return { ok: false, error: `장면 데이터의 schemaVersion(${String(raw.schemaVersion)})이 올바르지 않습니다.` };
  }
  if (version > SCHEMA_VERSION) {
    return {
      ok: false,
      error: `지원하지 않는 상위 스키마(v${version})입니다 — 앱을 최신 버전으로 올린 뒤 다시 열어 주세요.`,
    };
  }

  if (version === 1) {
    const flatStrokes = [];
    if (Array.isArray(raw.layers)) {
      for (const layer of raw.layers) {
        for (const stroke of layer?.strokes || []) {
          flatStrokes.push({
            id: stroke?.id,
            brush: stroke?.brush,
            points: stroke?.points || stroke?.localPoints || [],
          });
        }
      }
    }
    for (const stroke of Array.isArray(raw.strokes) ? raw.strokes : []) {
      flatStrokes.push({
        id: stroke?.id,
        brush: stroke?.brush,
        points: stroke?.points || stroke?.localPoints || [],
      });
    }
    const anchorPos = raw.anchor && Array.isArray(raw.anchor.position) ? raw.anchor.position : [0, 0, 0];
    return {
      ok: true,
      migratedFrom: 1,
      scene: {
        schemaVersion: SCENE_CONFIG.schemaVersion,
        appVersion: raw.appVersion || APP_VERSION,
        projectId: raw.projectId || null,
        revision: Number.isFinite(raw.revision) ? raw.revision : 1,
        savedAt: raw.savedAt || null,
        coordinateSpace: { ...COORDINATE_SPACE },
        anchor: {
          localOrigin: {
            position: anchorPos,
            rotationY: isFiniteNumber(raw.anchor?.rotationY) ? raw.anchor.rotationY : 0,
          },
          geoHint: defaultGeoHint(),
          markers: [],
        },
        zones: Array.isArray(raw.zones) ? raw.zones : [],
        entities: Array.isArray(raw.entities) ? raw.entities : [],
        strokes: flatStrokes,
      },
    };
  }

  // v2 (또는 그 이상 아님) — 필드 이름만 맞춰 통과시키고 검증은 importSceneData 가 한다
  const anchorRaw = raw.anchor || {};
  return {
    ok: true,
    migratedFrom: 2,
    scene: {
      schemaVersion: SCENE_CONFIG.schemaVersion,
      appVersion: raw.appVersion || APP_VERSION,
      projectId: raw.projectId || null,
      revision: Number.isFinite(raw.revision) ? raw.revision : 1,
      savedAt: raw.savedAt || null,
      coordinateSpace: raw.coordinateSpace && typeof raw.coordinateSpace === "object" ? { ...raw.coordinateSpace } : { ...COORDINATE_SPACE },
      anchor: {
        localOrigin: normalizeOrigin(anchorRaw.localOrigin || anchorRaw.origin || raw.anchor),
        geoHint: anchorRaw.geoHint || anchorRaw.geo || defaultGeoHint(),
        markers: Array.isArray(anchorRaw.markers) ? anchorRaw.markers : [],
      },
      zones: raw.zones,
      entities: raw.entities,
      strokes: raw.strokes,
      // v4(0.13.0)·v5(0.20.0) 이후 필드 — 이전 입력에는 없으므로 그대로 넘기고 migrateToV4/V5 가 기본값을 채운다
      chains: raw.chains,
      settings: raw.settings,
      assets: raw.assets,
      models: raw.models,
    },
  };
}

/**
 * v3(0.10.0) 승격 — 개체 반응(trigger) 필드를 추가한다.
 * v1·v2 저장본에는 trigger 가 없으므로 null(반응 없음)을 넣어 그대로 열리게 한다.
 */
export function migrateToV3(scene) {
  if (!scene || typeof scene !== "object") {
    return { ok: false, error: "장면 데이터가 JSON 객체가 아닙니다." };
  }
  const entities = Array.isArray(scene.entities)
    ? scene.entities.map((entity) =>
        entity && typeof entity === "object"
          ? { ...entity, trigger: entity.trigger ?? null }
          : entity
      )
    : scene.entities;
  return {
    ok: true,
    migratedFrom: scene.schemaVersion,
    scene: {
      ...scene,
      schemaVersion: SCENE_CONFIG.schemaVersion,
      entities,
    },
  };
}

// ===================== 마이그레이션 (v3 → v4) =====================

/**
 * v4(0.13.0) 승격 — 구역 회전·색·투명도·잠금, 개체 문구·숨김·간섭 정책, 연쇄 규칙을 더한다.
 * v1·v2·v3 저장본에는 이 필드가 없으므로 기본값을 넣어 그대로 열리게 한다(무손실).
 */
export function migrateToV4(scene) {
  if (!scene || typeof scene !== "object") {
    return { ok: false, error: "장면 데이터가 JSON 객체가 아닙니다." };
  }
  const zones = Array.isArray(scene.zones)
    ? scene.zones.map((zone) =>
        zone && typeof zone === "object"
          ? {
              ...zone,
              rotationY: isFiniteNumber(zone.rotationY) ? zone.rotationY : 0,
              color:
                typeof zone.color === "string" && /^#[0-9a-fA-F]{6}$/.test(zone.color)
                  ? zone.color
                  : ZONE_OBB_CONFIG.palette[0],
              opacity: isFiniteNumber(zone.opacity) ? zone.opacity : 1,
              locked: Boolean(zone.locked),
            }
          : zone
      )
    : scene.zones;
  const entities = Array.isArray(scene.entities)
    ? scene.entities.map((entity) =>
        entity && typeof entity === "object"
          ? {
              ...entity,
              text: entity.text ?? null,
              hidden: Boolean(entity.hidden),
              motionPolicy: entity.motionPolicy ?? null,
            }
          : entity
      )
    : scene.entities;
  return {
    ok: true,
    migratedFrom: scene.schemaVersion,
    scene: {
      ...scene,
      schemaVersion: SCENE_CONFIG.schemaVersion,
      zones,
      entities,
      chains: Array.isArray(scene.chains) ? scene.chains : [],
      settings: scene.settings && typeof scene.settings === "object" ? scene.settings : { gridSnap: false, template: null },
    },
  };
}

// ===================== 마이그레이션 (v4 → v5) =====================

/**
 * v5(0.20.0) 승격 — 이미지 자산(assets[]·entities.imageId), 구역 소유자(zones.owner),
 * 설정(theme·creatorName)을 더한다. v1~v4 저장본에는 없으므로 기본값을 채워 무손실로 연다.
 */
export function migrateToV5(scene) {
  if (!scene || typeof scene !== "object") {
    return { ok: false, error: "장면 데이터가 JSON 객체가 아닙니다." };
  }
  const zones = Array.isArray(scene.zones)
    ? scene.zones.map((zone) =>
        zone && typeof zone === "object"
          ? { ...zone, owner: typeof zone.owner === "string" ? zone.owner : "" }
          : zone
      )
    : scene.zones;
  const entities = Array.isArray(scene.entities)
    ? scene.entities.map((entity) =>
        entity && typeof entity === "object"
          ? { ...entity, imageId: typeof entity.imageId === "string" && entity.imageId ? entity.imageId : null }
          : entity
      )
    : scene.entities;
  const baseSettings = scene.settings && typeof scene.settings === "object" ? scene.settings : { gridSnap: false, template: null };
  return {
    ok: true,
    migratedFrom: scene.schemaVersion,
    scene: {
      ...scene,
      schemaVersion: SCENE_CONFIG.schemaVersion,
      zones,
      entities,
      assets: Array.isArray(scene.assets) ? scene.assets : [],
      settings: {
        gridSnap: Boolean(baseSettings.gridSnap),
        template: typeof baseSettings.template === "string" ? baseSettings.template : null,
        theme: STAGE_CONFIG.themes.some((t) => t.id === baseSettings.theme) ? baseSettings.theme : STAGE_CONFIG.defaultTheme,
        creatorName: typeof baseSettings.creatorName === "string" && baseSettings.creatorName.trim() ? baseSettings.creatorName.trim().slice(0, PLACE_CONFIG.creatorNameMaxLength) : null,
        // 0.28.0 — 방 크기 실측은 migrateToV5 를 거쳐도 잃지 않는다
        room: normalizeRoom(baseSettings.room),
      },
    },
  };
}

// ===================== 마이그레이션 (v5 → v6) =====================

/**
 * v6(0.23.0) 승격 — 3D 모델 자산(models[]·entities.modelId)과 3축 회전(pose.rotationX/Z)을 더한다.
 * v1~v5 저장본에는 없으므로 기본값을 채워 무손실로 연다.
 */
export function migrateToV6(scene) {
  if (!scene || typeof scene !== "object") {
    return { ok: false, error: "장면 데이터가 JSON 객체가 아닙니다." };
  }
  const entities = Array.isArray(scene.entities)
    ? scene.entities.map((entity) => {
        if (!entity || typeof entity !== "object") return entity;
        const pose = entity.pose && typeof entity.pose === "object" ? entity.pose : {};
        return {
          ...entity,
          modelId: typeof entity.modelId === "string" && entity.modelId ? entity.modelId : null,
          pose: {
            rotationX: isFiniteNumber(pose.rotationX) ? pose.rotationX : 0,
            rotationY: isFiniteNumber(pose.rotationY) ? pose.rotationY : 0,
            rotationZ: isFiniteNumber(pose.rotationZ) ? pose.rotationZ : 0,
            scaleMul: isFiniteNumber(pose.scaleMul) ? pose.scaleMul : 1,
            billboard: Boolean(pose.billboard),
          },
        };
      })
    : scene.entities;
  return {
    ok: true,
    migratedFrom: scene.schemaVersion,
    scene: {
      ...scene,
      schemaVersion: SCENE_CONFIG.schemaVersion,
      entities,
      models: Array.isArray(scene.models) ? scene.models : [],
    },
  };
}

// ===================== 검증·복구 (가져오기) =====================

/**
 * v7(0.24.0~0.28.0) 승격 — 모델 편집(modelStyle·modelParts·clip)과 공간 실측(settings.room)을 더한다.
 * v1~v6 저장본에는 없으므로 기본값을 채워 무손실로 연다.
 */
export function migrateToV7(scene) {
  if (!scene || typeof scene !== "object") {
    return { ok: false, error: "장면 데이터가 JSON 객체가 아닙니다." };
  }
  const entities = Array.isArray(scene.entities)
    ? scene.entities.map((entity) => (entity && typeof entity === "object" ? { ...entity, ...normalizeModelEdit(entity) } : entity))
    : scene.entities;
  const baseSettings = scene.settings && typeof scene.settings === "object" ? scene.settings : {};
  return {
    ok: true,
    migratedFrom: scene.schemaVersion,
    scene: {
      ...scene,
      schemaVersion: SCENE_CONFIG.schemaVersion,
      entities,
      settings: {
        gridSnap: Boolean(baseSettings.gridSnap),
        template: typeof baseSettings.template === "string" ? baseSettings.template : null,
        theme: STAGE_CONFIG.themes.some((t) => t.id === baseSettings.theme) ? baseSettings.theme : STAGE_CONFIG.defaultTheme,
        creatorName:
          typeof baseSettings.creatorName === "string" && baseSettings.creatorName.trim()
            ? baseSettings.creatorName.trim().slice(0, PLACE_CONFIG.creatorNameMaxLength)
            : null,
        room: normalizeRoom(baseSettings.room),
      },
    },
  };
}

/**
 * v8(0.29.0) 승격 — 플랫폼 2축 구조: 개체마다 카테고리 레이어(광고·안내·위젯·아트)를 더한다.
 * v1~v7 저장본에는 없으므로 개체 종류(배너→안내, 포스터→광고, 패널→위젯, 그 외→아트) 기본값을 채워 무손실로 연다.
 */
export function migrateToV8(scene) {
  if (!scene || typeof scene !== "object") {
    return { ok: false, error: "장면 데이터가 JSON 객체가 아닙니다." };
  }
  const entities = Array.isArray(scene.entities)
    ? scene.entities.map((entity) =>
        entity && typeof entity === "object"
          ? { ...entity, category: normalizeCategory(entity.category, entity.kind) }
          : entity
      )
    : scene.entities;
  return {
    ok: true,
    migratedFrom: scene.schemaVersion,
    scene: {
      ...scene,
      schemaVersion: SCENE_CONFIG.schemaVersion,
      entities,
    },
  };
}

function sanitizeZones(rawZones, warnings) {
  const zones = [];
  const ids = new Set();
  if (!Array.isArray(rawZones)) {
    if (rawZones !== undefined) warnings.push("zones 가 배열이 아니어서 빈 목록으로 시작합니다.");
    return zones;
  }
  if (rawZones.length > SCENE_CONFIG.maxZones) {
    warnings.push(`구역이 너무 많아 앞의 ${SCENE_CONFIG.maxZones}개만 불러왔습니다.`);
  }
  rawZones.slice(0, SCENE_CONFIG.maxZones).forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const center = toFiniteVec3(raw.center);
    if (!center) {
      warnings.push(`구역(${index + 1})의 좌표가 비정상이어 건너뛰었습니다.`);
      return;
    }
    let id = typeof raw.id === "string" && raw.id ? raw.id : `z_${index + 1}`;
    while (ids.has(id)) id = `${id}_${index + 1}`;
    ids.add(id);
    const sizeRaw = toFiniteVec3(raw.size, SCENE_CONFIG.maxCoordinateAbs) || [...ZONE_CONFIG.defaultSize];
    const min = ZONE_CONFIG.minSize;
    const max = ZONE_CONFIG.maxSize;
    const size = sizeRaw.map((v) => clamp(Math.abs(v), min, max));
    zones.push({
      id,
      label: typeof raw.label === "string" && raw.label ? raw.label.slice(0, ZONE_OBB_CONFIG.nameMaxLength) : `${ZONE_CONFIG.labelPrefix} ${zones.length + 1}`,
      center,
      size,
      rotationY: isFiniteNumber(raw.rotationY) ? normalizeAngle(raw.rotationY) : 0,
      color:
        typeof raw.color === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.color)
          ? raw.color.toLowerCase()
          : ZONE_OBB_CONFIG.palette[zones.length % ZONE_OBB_CONFIG.palette.length],
      opacity: isFiniteNumber(raw.opacity) ? clamp(raw.opacity, 0.15, 1) : 1,
      locked: Boolean(raw.locked),
      owner: typeof raw.owner === "string" ? raw.owner.trim().slice(0, PLACE_CONFIG.creatorNameMaxLength) : "",
    });
  });
  return zones;
}

function sanitizeStoredRig(raw, warnings) {
  if (!raw || typeof raw !== "object") return null;
  // 저장용(로컬) rig 형태를 기대한다. path/layers 종류가 유효한지만 먼저 보고,
  // 월드 좌표 변환(파생 필드 재계산)은 localizeRigToWorld 가 맡는다.
  const path = raw.path && typeof raw.path === "object" ? raw.path : null;
  const pathKindOk = !path || VALID_PATH_KINDS.includes(path.kind);
  if (path && !pathKindOk) warnings.push(`알 수 없는 이동 경로(${String(path.kind)})를 건너뛰었습니다.`);
  const cleanPath = path && pathKindOk ? path : null;
  const layers = [];
  for (const layer of Array.isArray(raw.layers) ? raw.layers : []) {
    if (!layer || !VALID_LAYER_KINDS.includes(layer.kind)) {
      if (layer && layer.kind !== undefined) warnings.push(`알 수 없는 동작 레이어(${String(layer.kind)})를 건너뛰었습니다.`);
      continue;
    }
    if (layers.some((existing) => existing.kind === layer.kind)) continue;
    if (layers.length >= MOTION_CONFIG.maxLayers) break;
    layers.push({ kind: layer.kind, params: layer.params && typeof layer.params === "object" ? layer.params : {} });
  }
  if (!cleanPath && layers.length === 0) return null;
  return {
    rigVersion: MOTION_RIG_VERSION,
    path: cleanPath,
    layers,
    speedScale: isFiniteNumber(raw.speedScale) ? raw.speedScale : 1,
  };
}

/** 트리거 검증 — 알 수 없는 kind/action 은 null(반응 없음)로, 수치는 범위로 클램프 */
function sanitizeTrigger(raw, warnings) {
  if (!raw || typeof raw !== "object") return null;
  const kinds = Object.values(TRIGGER_CONFIG.KINDS);
  const actions = Object.values(TRIGGER_CONFIG.ACTIONS);
  if (!kinds.includes(raw.kind) || !actions.includes(raw.action)) {
    if (warnings) warnings.push(`알 수 없는 반응 설정(${String(raw.kind)}/${String(raw.action)})을 반응 없음으로 되돌렸습니다.`);
    return null;
  }
  const radius = Number(raw.radiusMeters);
  const trigger = {
    kind: raw.kind,
    action: raw.action,
    radiusMeters: Number.isFinite(radius)
      ? clamp(radius, TRIGGER_CONFIG.minRadiusMeters, TRIGGER_CONFIG.maxRadiusMeters)
      : TRIGGER_CONFIG.defaultRadiusMeters,
    once: Boolean(raw.once),
    cooldownMs: Number.isFinite(Number(raw.cooldownMs))
      ? clamp(Number(raw.cooldownMs), 0, 10000)
      : TRIGGER_CONFIG.cooldownMs,
  };
  if (raw.kind === TRIGGER_CONFIG.KINDS.GAZE) {
    const dwell = Number(raw.dwellMs);
    trigger.dwellMs = Number.isFinite(dwell) ? clamp(dwell, GAZE_CONFIG.minDwellMs, GAZE_CONFIG.maxDwellMs) : GAZE_CONFIG.dwellMs;
  }
  return trigger;
}

function sanitizeEntities(rawEntities, zoneIds, warnings, assetIds = null, modelIds = null) {
  const entities = [];
  const ids = new Set();
  if (!Array.isArray(rawEntities)) {
    if (rawEntities !== undefined) warnings.push("entities 가 배열이 아니어서 빈 목록으로 시작합니다.");
    return entities;
  }
  if (rawEntities.length > SCENE_CONFIG.maxEntities) {
    warnings.push(`개체가 너무 많아 앞의 ${SCENE_CONFIG.maxEntities}개만 불러왔습니다.`);
  }
  rawEntities.slice(0, SCENE_CONFIG.maxEntities).forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    if (!VALID_ENTITY_KINDS.includes(raw.kind)) {
      warnings.push(`알 수 없는 개체 종류(${String(raw.kind)})를 건너뛰었습니다.`);
      return;
    }
    const center = toFiniteVec3(raw.center);
    if (!center) {
      warnings.push(`개체(${index + 1})의 좌표가 비정상이어 건너뛰었습니다.`);
      return;
    }
    let id = typeof raw.id === "string" && raw.id ? raw.id : `e_${index + 1}`;
    while (ids.has(id)) id = `${id}_${index + 1}`;
    ids.add(id);

    const baseSize = ENTITY_CONFIG.defaultSizes[raw.kind] || ENTITY_CONFIG.defaultSizes.cube;
    const sizeRaw = toFiniteVec3(raw.size);
    const size = (sizeRaw || [...baseSize]).map((v) =>
      clamp(Math.abs(v) || baseSize[0], SCENE_CONFIG.minEntitySize, SCENE_CONFIG.maxEntitySize)
    );

    let zoneId = raw.zoneId ?? null;
    if (zoneId !== null && !zoneIds.has(zoneId)) {
      warnings.push(`개체(${id})가 가리키는 구역(${String(zoneId)})이 없어 자유 배치로 되돌렸습니다.`);
      zoneId = null;
    }

    const poseRaw = raw.pose && typeof raw.pose === "object" ? raw.pose : {};
    const isTextKind = raw.kind === ENTITY_CONFIG.KINDS.BANNER || raw.kind === ENTITY_CONFIG.KINDS.STICKER;
    const motionPolicyRaw = Object.values(MOTION_CONFIG.POLICIES).includes(raw.motionPolicy) ? raw.motionPolicy : null;
    let imageId = raw.kind === ENTITY_CONFIG.KINDS.IMAGE && typeof raw.imageId === "string" && raw.imageId ? raw.imageId : null;
    if (imageId && assetIds && !assetIds.has(imageId)) {
      warnings.push(`개체(${id})가 참조하는 이미지(${String(imageId)})가 없어 빈 패널로 표시합니다.`);
      imageId = null;
    }
    let modelId = raw.kind === ENTITY_CONFIG.KINDS.MODEL && typeof raw.modelId === "string" && raw.modelId ? raw.modelId : null;
    if (modelId && modelIds && !modelIds.has(modelId)) {
      warnings.push(`개체(${id})가 참조하는 3D 모델(${String(modelId)})이 없어 자리표시로 표시합니다.`);
      modelId = null;
    }
    entities.push({
      id,
      kind: raw.kind,
      center,
      size,
      zoneId,
      motion: sanitizeStoredRig(raw.motion, warnings),
      trigger: sanitizeTrigger(raw.trigger, warnings),
      motionPlaying: Boolean(raw.motionPlaying),
      motionTime: isFiniteNumber(raw.motionTime) && raw.motionTime >= 0 ? raw.motionTime : 0,
      pose: {
        rotationX: isFiniteNumber(poseRaw.rotationX) ? poseRaw.rotationX : 0,
        rotationY: isFiniteNumber(poseRaw.rotationY) ? poseRaw.rotationY : 0,
        rotationZ: isFiniteNumber(poseRaw.rotationZ) ? poseRaw.rotationZ : 0,
        scaleMul: isFiniteNumber(poseRaw.scaleMul) ? clamp(poseRaw.scaleMul, 0.2, 3) : 1,
        billboard: Boolean(poseRaw.billboard),
      },
      text: isTextKind ? normalizeTextSpec(raw.text, raw.kind) : null,
      hidden: Boolean(raw.hidden),
      category: normalizeCategory(raw.category, raw.kind),
      motionPolicy: motionPolicyRaw,
      imageId,
      modelId,
      ...normalizeModelEdit(raw),
    });
  });
  return entities;
}

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function sanitizeBrush(raw) {
  const base = { ...STROKE_DEFAULTS.brush };
  if (!raw || typeof raw !== "object") return base;
  return {
    type: typeof raw.type === "string" ? raw.type : base.type,
    color: typeof raw.color === "string" && HEX_COLOR_RE.test(raw.color) ? raw.color : base.color,
    width: isFiniteNumber(raw.width) ? clamp(raw.width, 0.001, 0.5) : base.width,
    opacity: isFiniteNumber(raw.opacity) ? clamp(raw.opacity, 0, 1) : base.opacity,
    style: raw.style === "neon" ? "neon" : "solid",
    // 0.25.0 — S펜 필압 프로필(점마다 0~1)과 기울기. 획 점 수만큼만 보관한다
    ...(Array.isArray(raw.pressureProfile) && raw.pressureProfile.length > 0
      ? {
          pressureProfile: raw.pressureProfile
            .slice(0, SCENE_CONFIG.maxPointsPerStroke)
            .map((value) => (isFiniteNumber(Number(value)) ? clamp(Number(value), 0, 1) : 0.5)),
        }
      : {}),
    ...(raw.pen === true || raw.pen === false ? { pen: Boolean(raw.pen) } : {}),
    ...(isFiniteNumber(raw.tiltX) || isFiniteNumber(raw.tiltY)
      ? { tiltX: isFiniteNumber(raw.tiltX) ? clamp(raw.tiltX, -90, 90) : 0, tiltY: isFiniteNumber(raw.tiltY) ? clamp(raw.tiltY, -90, 90) : 0 }
      : {}),
  };
}

function sanitizeStrokes(rawStrokes, warnings) {
  const strokes = [];
  if (!Array.isArray(rawStrokes)) {
    if (rawStrokes !== undefined) warnings.push("strokes 가 배열이 아니어서 빈 목록으로 시작합니다.");
    return strokes;
  }
  if (rawStrokes.length > SCENE_CONFIG.maxStrokes) {
    warnings.push(`선이 너무 많아 앞의 ${SCENE_CONFIG.maxStrokes}개만 불러왔습니다.`);
  }
  let skipped = 0;
  rawStrokes.slice(0, SCENE_CONFIG.maxStrokes).forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const rawPoints = Array.isArray(raw.points) ? raw.points : Array.isArray(raw.localPoints) ? raw.localPoints : [];
    const points = [];
    for (const pt of rawPoints) {
      const v = toFiniteVec3(pt);
      if (v) points.push(v);
      else skipped += 1;
      if (points.length >= SCENE_CONFIG.maxPointsPerStroke) break;
    }
    if (points.length < 2) {
      skipped += 1;
      return;
    }
    strokes.push({
      id: typeof raw.id === "string" && raw.id ? raw.id : `s_${index + 1}`,
      brush: sanitizeBrush(raw.brush),
      points,
    });
  });
  if (skipped > 0) warnings.push(`비정상 좌표 ${skipped}개를 건너뛰었습니다.`);
  return strokes;
}

function sanitizeGeo(raw, warnings) {
  const hint = defaultGeoHint();
  if (!raw || typeof raw !== "object") return hint;
  hint.enabled = Boolean(raw.enabled);
  hint.simulated = Boolean(raw.simulated);
  hint.manualOffset = (toFiniteVec3(raw.manualOffset) || [0, 0, 0]).map((v) =>
    clamp(v, -GEO_CONFIG.maxManualOffsetMeters, GEO_CONFIG.maxManualOffsetMeters)
  );
  const ref = raw.reference;
  if (ref && typeof ref === "object") {
    const lat = Number(ref.lat);
    const lon = Number(ref.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      hint.reference = {
        lat,
        lon,
        alt: isFiniteNumber(ref.alt) ? ref.alt : 0,
        yawRad: isFiniteNumber(ref.yawRad) ? ref.yawRad : 0,
        arOrigin: toFiniteVec3(ref.arOrigin) || [0, 0, 0],
        marker: toFiniteVec3(ref.marker) || toFiniteVec3(ref.arOrigin) || [0, 0, 0],
        altitudeUsed: Boolean(ref.altitudeUsed),
      };
    } else {
      warnings.push("GPS 기준점 좌표가 범위를 벗어나 기준점 힌트를 버렸습니다.");
    }
  }
  return hint;
}

/**
 * 가져온 객체(또는 파일 JSON)를 검증·복구해 안전한 v2 장면으로 돌려준다.
 * 성공: { ok:true, scene, warnings } / 실패: { ok:false, error, warnings }
 */
export function importSceneData(raw) {
  const migrated = migrateToV2(raw);
  if (!migrated.ok) return { ok: false, error: migrated.error, warnings: [] };
  const upgradedV3 = migrateToV3(migrated.scene);
  if (!upgradedV3.ok) return { ok: false, error: upgradedV3.error, warnings: [] };
  const upgraded = migrateToV4(upgradedV3.scene);
  if (!upgraded.ok) return { ok: false, error: upgraded.error, warnings: [] };
  const upgradedV5 = migrateToV5(upgraded.scene);
  if (!upgradedV5.ok) return { ok: false, error: upgradedV5.error, warnings: [] };
  const upgradedV6 = migrateToV6(upgradedV5.scene);
  if (!upgradedV6.ok) return { ok: false, error: upgradedV6.error, warnings: [] };
  const upgradedV7 = migrateToV7(upgradedV6.scene);
  if (!upgradedV7.ok) return { ok: false, error: upgradedV7.error, warnings: [] };
  const upgradedV8 = migrateToV8(upgradedV7.scene);
  if (!upgradedV8.ok) return { ok: false, error: upgradedV8.error, warnings: [] };
  const candidate = upgradedV8.scene;
  const warnings = [];

  const assets = normalizeAssets(candidate.assets, warnings);
  const assetIds = new Set(assets.map((a) => a.id));
  const models = normalizeModels(candidate.models, warnings);
  const modelIds = new Set(models.map((m) => m.id));
  const zones = sanitizeZones(candidate.zones, warnings);
  const zoneIds = new Set(zones.map((z) => z.id));
  const entities = sanitizeEntities(candidate.entities, zoneIds, warnings, assetIds, modelIds);
  const entityIds = new Set(entities.map((e) => e.id));
  const chainResult = normalizeChains(candidate.chains, { zoneIds, entityIds });
  warnings.push(...chainResult.warnings);
  const strokes = sanitizeStrokes(candidate.strokes, warnings);
  const geoHint = sanitizeGeo(candidate.anchor?.geoHint, warnings);
  const origin = normalizeOrigin(candidate.anchor?.localOrigin);
  const projectId =
    typeof candidate.projectId === "string" && candidate.projectId
      ? candidate.projectId
      : createProjectId();
  const markers = normalizeMarkerAnchors(candidate.anchor?.markers, { sceneId: projectId });
  if (Array.isArray(candidate.anchor?.markers) && markers.length < candidate.anchor.markers.length) {
    warnings.push(`마커 앵커 ${candidate.anchor.markers.length - markers.length}개를 건너뛰었습니다(형식이 올바르지 않거나 중복).`);
  }

  const scene = {
    schemaVersion: SCENE_CONFIG.schemaVersion,
    appVersion: typeof candidate.appVersion === "string" ? candidate.appVersion : APP_VERSION,
    projectId,
    revision: Number.isFinite(candidate.revision) ? Math.max(1, Math.floor(candidate.revision)) : 1,
    savedAt: typeof candidate.savedAt === "string" ? candidate.savedAt : new Date().toISOString(),
    coordinateSpace: { ...COORDINATE_SPACE },
    anchor: {
      localOrigin: origin,
      geoHint,
      markers,
    },
    zones,
    entities,
    strokes,
    assets,
    models,
    chains: chainResult.rules,
    settings: {
      gridSnap: Boolean(candidate.settings && candidate.settings.gridSnap),
      template: candidate.settings && typeof candidate.settings.template === "string" ? candidate.settings.template : null,
      theme: STAGE_CONFIG.themes.some((t) => t.id === (candidate.settings && candidate.settings.theme)) ? candidate.settings.theme : STAGE_CONFIG.defaultTheme,
      creatorName:
        candidate.settings && typeof candidate.settings.creatorName === "string" && candidate.settings.creatorName.trim()
          ? candidate.settings.creatorName.trim().slice(0, PLACE_CONFIG.creatorNameMaxLength)
          : null,
      room: normalizeRoom(candidate.settings && candidate.settings.room),
    },
  };

  return { ok: true, scene, warnings, migratedFrom: migrated.migratedFrom };
}

/** 저장된 로컬 좌표 장면 → 런타임 월드 좌표 (origin 기본값: scene.anchor.localOrigin) */
export function materializeScene(scene, origin = null, warnings = []) {
  const o = normalizeOrigin(origin || scene?.anchor?.localOrigin);
  const zones = (scene?.zones || []).map((z) => ({
    id: z.id,
    label: z.label,
    center: localToWorldPoint(z.center, o),
    size: [...z.size],
    rotationY: Number.isFinite(z.rotationY) ? z.rotationY : 0,
    color: z.color,
    opacity: Number.isFinite(z.opacity) ? z.opacity : 1,
    locked: Boolean(z.locked),
    owner: typeof z.owner === "string" ? z.owner : "",
  }));

  const entities = (scene?.entities || []).map((e) => ({
    id: e.id,
    kind: e.kind,
    center: localToWorldPoint(e.center, o),
    size: [...e.size],
    zoneId: e.zoneId ?? null,
    trigger: e.trigger ? { ...e.trigger } : null,
    motion: e.motion ? localizeRigToWorld(e.motion, o, warnings) : null,
    motionPlaying: Boolean(e.motionPlaying),
    motionTime: e.motionTime || 0,
    pose: e.pose ? { rotationX: 0, rotationZ: 0, ...e.pose } : { rotationX: 0, rotationY: 0, rotationZ: 0, scaleMul: 1, billboard: false },
    text: e.text ? { ...e.text } : null,
    hidden: Boolean(e.hidden),
    category: normalizeCategory(e.category, e.kind),
    motionPolicy: e.motionPolicy || null,
    imageId: e.kind === ENTITY_CONFIG.KINDS.IMAGE && typeof e.imageId === "string" && e.imageId ? e.imageId : null,
    modelId: e.kind === ENTITY_CONFIG.KINDS.MODEL && typeof e.modelId === "string" && e.modelId ? e.modelId : null,
    ...normalizeModelEdit(e),
  }));

  const strokes = (scene?.strokes || []).map((s) => ({
    id: s.id,
    brush: { ...s.brush },
    points: (s.points || []).map((pt) => [pt[0], pt[1], pt[2]]),
  }));

  const geoHint = scene?.anchor?.geoHint || defaultGeoHint();
  let geoReference = null;
  if (geoHint.reference) {
    geoReference = {
      lat: geoHint.reference.lat,
      lon: geoHint.reference.lon,
      alt: geoHint.reference.alt,
      yawRad: geoHint.reference.yawRad,
      arOrigin: localToWorldPoint(geoHint.reference.arOrigin, o),
      marker: localToWorldPoint(geoHint.reference.marker, o),
      altitudeUsed: Boolean(geoHint.reference.altitudeUsed),
    };
  }

  return {
    origin: o,
    zones,
    entities,
    strokes,
    assets: (scene?.assets || []).map((asset) => ({ ...asset })),
    models: (scene?.models || []).map((model) => ({ ...model })),
    // 0.44.0 — QR·마커 현장 고정 앵커(장면 로컬 오프셋 그대로; 원점을 다시 맞춰도 로컬 값은 변하지 않는다)
    markers: normalizeMarkerAnchors(scene?.anchor?.markers, { sceneId: scene?.projectId || "" }),
    chains: (scene?.chains || []).map((rule) => ({
      ...rule,
      when: { ...rule.when },
      actions: (rule.actions || []).map((action) => ({ ...action })),
    })),
    settings: scene?.settings
      ? { gridSnap: false, template: null, theme: STAGE_CONFIG.defaultTheme, creatorName: null, room: normalizeRoom(scene.settings.room), ...scene.settings }
      : { gridSnap: false, template: null, theme: STAGE_CONFIG.defaultTheme, creatorName: null, room: normalizeRoom(null) },
    geo: {
      enabled: Boolean(geoHint.enabled),
      simulated: Boolean(geoHint.simulated),
      reference: geoReference,
      manualOffset: [...(geoHint.manualOffset || [0, 0, 0])],
    },
  };
}

// ===================== JSON 문자열 / localStorage 어댑터 =====================

export function exportJsonString(scene) {
  return JSON.stringify(scene, null, 2);
}

export function parseSceneJson(text) {
  if (typeof text !== "string" || text.trim() === "") {
    return { ok: false, error: "파일 내용이 비어 있습니다." };
  }
  try {
    const raw = JSON.parse(text);
    return { ok: true, raw };
  } catch (err) {
    return { ok: false, error: `JSON 형식이 아닙니다 (${err?.message || "해석 실패"}).` };
  }
}

function isQuotaError(err) {
  if (!err) return false;
  const name = String(err.name || "");
  const code = err.code;
  return (
    name === "QuotaExceededError" ||
    name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    code === 22 ||
    code === 1014 ||
    /quota/i.test(String(err.message || ""))
  );
}

export function sceneSummary(scene) {
  return {
    zoneCount: Array.isArray(scene?.zones) ? scene.zones.length : 0,
    entityCount: Array.isArray(scene?.entities) ? scene.entities.length : 0,
    strokeCount: Array.isArray(scene?.strokes) ? scene.strokes.length : 0,
    markerCount: Array.isArray(scene?.anchor?.markers) ? scene.anchor.markers.length : 0,
  };
}

/** localStorage 에 저장. 용량 초과(QuotaExceeded)는 던지지 않고 결과로 알린다 */
export function saveToStorage(storage, scene, { key = SCENE_CONFIG.storageKey, metaKey = SCENE_CONFIG.metaKey } = {}) {
  if (!storage || typeof storage.setItem !== "function" || typeof storage.getItem !== "function") {
    return { ok: false, reason: "no-storage", message: "이 브라우저에서는 로컬 저장소를 쓸 수 없습니다." };
  }
  let json;
  try {
    json = JSON.stringify(scene);
  } catch (err) {
    return { ok: false, reason: "serialize", message: `장면을 문자열로 바꾸지 못했습니다 (${err?.message || "오류"}).` };
  }

  try {
    storage.setItem(key, json);
  } catch (err) {
    if (isQuotaError(err)) {
      return {
        ok: false,
        reason: "quota",
        message: "로컬 저장소 용량이 가득 찼습니다 — [JSON 내보내기]로 백업해 주세요.",
      };
    }
    return { ok: false, reason: "error", message: `로컬 저장에 실패했습니다 (${err?.message || "오류"}).` };
  }

  try {
    if (metaKey) {
      storage.setItem(
        metaKey,
        JSON.stringify({
          projectId: scene.projectId,
          revision: scene.revision,
          savedAt: scene.savedAt,
          ...sceneSummary(scene),
        })
      );
    }
  } catch (_) {
    // 메타 색인 실패는 치명적이지 않다 — 본 저장은 이미 성공
  }
  return { ok: true, bytes: json.length };
}

/** localStorage 에서 장면을 읽는다. 손상된 값은 백업 키로 격리하고 빈 장면으로 시작하도록 알린다 */
export function loadFromStorage(storage, { key = SCENE_CONFIG.storageKey, now = Date.now } = {}) {
  if (!storage || typeof storage.getItem !== "function") {
    return { status: "no-storage", scene: null, warnings: [] };
  }
  let text = null;
  try {
    text = storage.getItem(key);
  } catch (err) {
    return { status: "unavailable", scene: null, warnings: [`저장소를 읽지 못했습니다 (${err?.message || "오류"}).`] };
  }
  if (text === null || text === undefined) return { status: "empty", scene: null, warnings: [] };

  const isolate = () => {
    try {
      const corruptKey = `${SCENE_CONFIG.corruptKeyPrefix}${now()}`;
      if (typeof storage.setItem === "function") storage.setItem(corruptKey, text);
      if (typeof storage.removeItem === "function") storage.removeItem(key);
    } catch (_) {}
  };

  const parsed = parseSceneJson(text);
  if (!parsed.ok) {
    isolate();
    return {
      status: "corrupt",
      scene: null,
      warnings: ["저장된 장면 데이터가 손상되어 백업으로 옮기고 빈 장면으로 시작합니다."],
    };
  }
  const imported = importSceneData(parsed.raw);
  if (!imported.ok) {
    isolate();
    return { status: "invalid", scene: null, warnings: [`저장된 장면을 불러오지 못했습니다: ${imported.error}`] };
  }
  return { status: "loaded", scene: imported.scene, warnings: imported.warnings };
}

export function clearStorage(storage, { key = SCENE_CONFIG.storageKey, metaKey = SCENE_CONFIG.metaKey } = {}) {
  if (!storage || typeof storage.removeItem !== "function") return false;
  try {
    storage.removeItem(key);
    if (metaKey) storage.removeItem(metaKey);
    return true;
  } catch (_) {
    return false;
  }
}
