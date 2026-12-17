// [MODULE] src/core/scene-pack.js — 장면 구조(구역·개체·연쇄)를 이진 포장해 QR 한 장에 담는다 (0.17.0)
//  기존 JSON+LZW 공유 링크는 선·서식까지 담아 수 KB지만, QR 은 800여 바이트가 한계다.
//  그래서 QR 용으로는 mm/cm 단위로 양자화한 이진 포장을 쓴다. 선(strokes)은 담지 않는다(전체는 링크로).

import { SCHEMA_VERSION, APP_VERSION, ZONE_OBB_CONFIG, TEXT_CONFIG, ENTITY_CONFIG, CHAIN_CONFIG, MOTION_CONFIG } from "../config.js";
import { normalizeAngle } from "./obb.js";

const MAGIC = [0x41, 0x50]; // 'AP'
const PACK_VERSION = 1;

const ENTITY_KINDS = [
  ENTITY_CONFIG.KINDS.CUBE,
  ENTITY_CONFIG.KINDS.SPHERE,
  ENTITY_CONFIG.KINDS.PILLAR,
  ENTITY_CONFIG.KINDS.PANEL,
  ENTITY_CONFIG.KINDS.BANNER,
  ENTITY_CONFIG.KINDS.STICKER,
  ENTITY_CONFIG.KINDS.IMAGE,
];
const LAYERS = [MOTION_CONFIG.LAYERS.SPIN, MOTION_CONFIG.LAYERS.ORBIT, MOTION_CONFIG.LAYERS.BOB, MOTION_CONFIG.LAYERS.PULSE, MOTION_CONFIG.LAYERS.BILLBOARD];
const POLICIES = ["clampAndHold", "reflect", "detour", "allow"];
const EVENT_TYPES = [CHAIN_CONFIG.EVENTS.ZONE_ENTER, CHAIN_CONFIG.EVENTS.ZONE_EXIT, CHAIN_CONFIG.EVENTS.ENTITY_ENTER, CHAIN_CONFIG.EVENTS.ENTITY_EXIT, CHAIN_CONFIG.EVENTS.TAP, CHAIN_CONFIG.EVENTS.GAZE];
const ACTION_KINDS = [
  CHAIN_CONFIG.ACTIONS.PLAY,
  CHAIN_CONFIG.ACTIONS.PAUSE,
  CHAIN_CONFIG.ACTIONS.TOGGLE,
  CHAIN_CONFIG.ACTIONS.SHOW,
  CHAIN_CONFIG.ACTIONS.HIDE,
  CHAIN_CONFIG.ACTIONS.HIGHLIGHT,
  CHAIN_CONFIG.ACTIONS.SPEED,
  CHAIN_CONFIG.ACTIONS.EMIT,
];

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

class Writer {
  constructor() {
    this.bytes = [];
  }
  u8(value) {
    this.bytes.push(clamp(Math.round(Number(value) || 0), 0, 255));
    return this;
  }
  i8(value) {
    const v = clamp(Math.round(Number(value) || 0), -128, 127);
    this.bytes.push(v < 0 ? v + 256 : v);
    return this;
  }
  u16(value) {
    const v = clamp(Math.round(Number(value) || 0), 0, 65535);
    this.bytes.push(v & 0xff, (v >> 8) & 0xff);
    return this;
  }
  i16(value) {
    const v = clamp(Math.round(Number(value) || 0), -32768, 32767);
    this.bytes.push(v & 0xff, (v >> 8) & 0xff);
    return this;
  }
  text(value, maxBytes = 60) {
    let utf8 = new TextEncoder().encode(String(value || ""));
    if (utf8.length > maxBytes) {
      // 문자 경계를 지켜 자른다
      let text = String(value || "");
      while (utf8.length > maxBytes && text.length > 0) {
        text = text.slice(0, -1);
        utf8 = new TextEncoder().encode(text);
      }
    }
    this.u8(utf8.length);
    for (const b of utf8) this.bytes.push(b);
    return this;
  }
}

class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.offset = 0;
  }
  u8() {
    return this.bytes[this.offset++] || 0;
  }
  i8() {
    const v = this.u8();
    return v > 127 ? v - 256 : v;
  }
  u16() {
    return this.u8() | (this.u8() << 8);
  }
  i16() {
    const v = this.u16();
    return v > 32767 ? v - 65536 : v;
  }
  text() {
    const length = this.u8();
    const slice = this.bytes.slice(this.offset, this.offset + length);
    this.offset += length;
    return new TextDecoder().decode(new Uint8Array(slice));
  }
  left() {
    return this.bytes.length - this.offset;
  }
}

const mm = (v) => clamp((Number(v) || 0) * 1000, -32768, 32767);
const cm = (v) => clamp(Math.abs(Number(v) || 0) * 100, 1, 65535);
const rot = (v) => clamp(normalizeAngle(v) * 10000, -32768, 32767);

function colorIndex(color, palette) {
  const index = palette.indexOf(String(color || "").toLowerCase());
  return index >= 0 ? index : 0;
}

/** 장면(로컬 좌표 JSON) → 이진 포장 */
export function packScene(scene, { template = null, gridSnap = false } = {}) {
  if (!scene || typeof scene !== "object") return { ok: false, error: "pack:no-scene" };
  const zones = Array.isArray(scene.zones) ? scene.zones.slice(0, 60) : [];
  const entities = Array.isArray(scene.entities) ? scene.entities.slice(0, 60) : [];
  const chains = Array.isArray(scene.chains) ? scene.chains.slice(0, 12) : [];
  const w = new Writer();
  w.u8(MAGIC[0]).u8(MAGIC[1]).u8(PACK_VERSION);
  const zoneIndex = new Map(zones.map((zone, index) => [zone.id, index]));
  const entityIndex = new Map(entities.map((entity, index) => [entity.id, index]));

  w.u8(zones.length);
  for (const zone of zones) {
    w.text(zone.label || "", 48);
    w.i16(mm(zone.center?.[0])).i16(mm(zone.center?.[1])).i16(mm(zone.center?.[2]));
    w.u16(cm(zone.size?.[0])).u16(cm(zone.size?.[1])).u16(cm(zone.size?.[2]));
    w.i16(rot(zone.rotationY || 0));
    const palette = ZONE_OBB_CONFIG.palette;
    const cIndex = colorIndex(zone.color, palette);
    w.u8(cIndex);
    const opacity = Number(zone.opacity);
    const oIndex = Number.isFinite(opacity) ? ZONE_OBB_CONFIG.opacities.findIndex((v) => Math.abs(v - opacity) < 0.02) : 0;
    w.u8(oIndex >= 0 ? oIndex : 3);
    if (oIndex < 0) w.u8(Math.round(clamp(opacity || 1, 0.15, 1) * 100));
    w.u8(zone.locked ? 1 : 0);
  }

  w.u8(entities.length);
  for (const entity of entities) {
    const kindIndex = ENTITY_KINDS.indexOf(entity.kind);
    w.u8(kindIndex >= 0 ? kindIndex : 0);
    w.i16(mm(entity.center?.[0])).i16(mm(entity.center?.[1])).i16(mm(entity.center?.[2]));
    w.u16(cm(entity.size?.[0])).u16(cm(entity.size?.[1])).u16(cm(entity.size?.[2]));
    const zoneIdx = entity.zoneId && zoneIndex.has(entity.zoneId) ? zoneIndex.get(entity.zoneId) : -1;
    w.i8(zoneIdx);
    w.i16(rot(entity.pose?.rotationY || 0));
    const text = entity.text && entity.text.content ? entity.text : null;
    const policyIndex = POLICIES.indexOf(entity.motionPolicy);
    w.u8(
      (entity.pose?.billboard ? 1 : 0) |
        (entity.hidden ? 2 : 0) |
        (text ? 4 : 0) |
        (entity.motionPlaying ? 8 : 0) |
        (entity.trigger ? 16 : 0) |
        (entity.motion ? 32 : 0) |
        ((policyIndex >= 0 ? policyIndex : 0) << 6)
    );
    if (text) {
      w.text(text.content, 60);
      w.u8(colorIndex(text.color, TEXT_CONFIG.colors));
    }
    if (entity.motion) {
      const path = entity.motion.path;
      const layers = Array.isArray(entity.motion.layers) ? entity.motion.layers : [];
      const isWaypoints = path && path.kind === MOTION_CONFIG.PATHS.WAYPOINTS;
      w.u8(isWaypoints ? 1 : 2);
      w.u8(clamp((Number(entity.motion.speedScale) || 1) * 100, 25, 300));
      if (isWaypoints) {
        const modeIndex = [MOTION_CONFIG.MODES.PINGPONG, MOTION_CONFIG.MODES.LOOP, MOTION_CONFIG.MODES.ONCE].indexOf(path.mode);
        w.u8(modeIndex >= 0 ? modeIndex : 0);
        w.u8(path.curve === MOTION_CONFIG.CURVES.SPLINE ? 1 : 0);
        const points = (path.points || []).slice(0, 8);
        w.u8(points.length);
        for (const p of points) w.i16(mm(p[0])).i16(mm(p[1])).i16(mm(p[2]));
      }
      let mask = 0;
      for (const layer of layers) {
        const li = LAYERS.indexOf(layer.kind);
        if (li >= 0) mask |= 1 << li;
      }
      w.u8(mask);
    }
    if (entity.trigger) {
      const t = entity.trigger;
      const triggerKind = t.kind === "tap" ? 1 : t.kind === "gaze" ? 2 : 0;
      w.u8(triggerKind);
      w.u8(clamp(Math.round((Number(t.radiusMeters) || 1.5) * 20), 1, 255));
      w.u8(Math.round(clamp(Number(t.cooldownMs) || 900, 0, 60000) / 10));
      w.u8(t.once ? 1 : 0);
      if (triggerKind === 2) w.u8(clamp(Math.round((Number(t.dwellMs) || 1200) / 50), 1, 255));
    }
  }

  w.u8(chains.length);
  for (const rule of chains) {
    const eventIndex = EVENT_TYPES.indexOf(rule.when?.type);
    w.u8(eventIndex >= 0 ? eventIndex : 0);
    w.i8(rule.when?.zoneId && zoneIndex.has(rule.when.zoneId) ? zoneIndex.get(rule.when.zoneId) : -1);
    w.i8(rule.when?.entityId && entityIndex.has(rule.when.entityId) ? entityIndex.get(rule.when.entityId) : -1);
    w.u8(rule.once ? 1 : 0);
    w.u8(clamp(Math.round((Number(rule.cooldownMs) || 900) / 10), 0, 255));
    const actions = (rule.actions || []).slice(0, 4);
    w.u8(actions.length);
    for (const action of actions) {
      const kindIndex = ACTION_KINDS.indexOf(action.kind);
      w.u8(kindIndex >= 0 ? kindIndex : 0);
      w.i8(action.targetId && entityIndex.has(action.targetId) ? entityIndex.get(action.targetId) : -1);
      w.u8(action.kind === CHAIN_CONFIG.ACTIONS.SPEED ? clamp(Math.round((Number(action.value) || 1) * 100), 25, 255) : 0);
    }
  }

  const templateIndex = template ? Math.max(-1, ["popup", "gallery", "safety", "photozone"].indexOf(template)) : -1;
  w.u8(templateIndex >= 0 ? templateIndex : 255);
  w.u8(gridSnap ? 1 : 0);

  return { ok: true, bytes: w.bytes, length: w.bytes.length };
}

/** 이진 포장 → 장면 JSON(importSceneData 로 검증 가능) */
export function unpackScene(bytes) {
  if (!bytes || bytes.length < 4) return { ok: false, error: "pack:empty" };
  const r = new Reader(bytes);
  if (r.u8() !== MAGIC[0] || r.u8() !== MAGIC[1]) return { ok: false, error: "pack:magic" };
  const version = r.u8();
  if (version !== PACK_VERSION) return { ok: false, error: "pack:version" };

  const zoneCount = r.u8();
  const zones = [];
  for (let i = 0; i < zoneCount; i += 1) {
    const label = r.text();
    const center = [r.i16() / 1000, r.i16() / 1000, r.i16() / 1000];
    const size = [r.u16() / 100, r.u16() / 100, r.u16() / 100];
    const rotationY = r.i16() / 10000;
    const color = ZONE_OBB_CONFIG.palette[clamp(r.u8(), 0, ZONE_OBB_CONFIG.palette.length - 1)];
    const oIndex = r.u8();
    const opacity = oIndex === 3 ? clamp(r.u8() / 100, 0.15, 1) : ZONE_OBB_CONFIG.opacities[clamp(oIndex, 0, ZONE_OBB_CONFIG.opacities.length - 1)];
    const flags = r.u8();
    zones.push({
      id: `z_${i + 1}`,
      label: label || `구역 ${i + 1}`,
      center,
      size,
      rotationY,
      color,
      opacity,
      locked: Boolean(flags & 1),
    });
  }

  const entityCount = r.u8();
  const entities = [];
  for (let i = 0; i < entityCount; i += 1) {
    const kind = ENTITY_KINDS[clamp(r.u8(), 0, ENTITY_KINDS.length - 1)];
    const center = [r.i16() / 1000, r.i16() / 1000, r.i16() / 1000];
    const size = [r.u16() / 100, r.u16() / 100, r.u16() / 100];
    const zoneIdx = r.i8();
    const rotationY = r.i16() / 10000;
    const flags = r.u8();
    const billboard = Boolean(flags & 1);
    const hidden = Boolean(flags & 2);
    const hasText = Boolean(flags & 4);
    const playing = Boolean(flags & 8);
    const hasTrigger = Boolean(flags & 16);
    const hasMotion = Boolean(flags & 32);
    const policy = POLICIES[(flags >> 6) & 3];
    let text = null;
    if (hasText) {
      const content = r.text();
      const color = TEXT_CONFIG.colors[clamp(r.u8(), 0, TEXT_CONFIG.colors.length - 1)];
      text = content ? { content, color, background: TEXT_CONFIG.background } : null;
    }
    let motion = null;
    if (hasMotion) {
      const motionKind = r.u8();
      const speedScale = clamp(r.u8() / 100, 0.25, 3);
      let path = null;
      if (motionKind === 1) {
        const modeIndex = clamp(r.u8(), 0, 2);
        const curve = r.u8() === 1 ? MOTION_CONFIG.CURVES.SPLINE : MOTION_CONFIG.CURVES.LINEAR;
        const pointCount = r.u8();
        const points = [];
        for (let p = 0; p < pointCount; p += 1) points.push([r.i16() / 1000, r.i16() / 1000, r.i16() / 1000]);
        if (points.length >= 2) {
          path = {
            kind: MOTION_CONFIG.PATHS.WAYPOINTS,
            points,
            mode: [MOTION_CONFIG.MODES.PINGPONG, MOTION_CONFIG.MODES.LOOP, MOTION_CONFIG.MODES.ONCE][modeIndex],
            curve,
          };
        }
      }
      const layerMask = r.u8();
      const layers = LAYERS.filter((_, index) => layerMask & (1 << index)).map((kindName) => ({ kind: kindName, params: {} }));
      if (path || layers.length > 0) motion = { rigVersion: 1, path, layers, speedScale };
    }
    let trigger = null;
    if (hasTrigger) {
      const kindByte = r.u8();
      const kind = kindByte === 1 ? "tap" : kindByte === 2 ? "gaze" : "proximity";
      const radiusMeters = clamp(r.u8() / 20, 0.4, 5);
      const cooldownMs = clamp(r.u8() * 10, 0, 10000);
      const once = r.u8() === 1;
      trigger = { kind, action: "play", radiusMeters, cooldownMs, once };
      if (kindByte === 2) trigger.dwellMs = clamp(r.u8() * 50, 300, 5000);
    }
    entities.push({
      id: `e_${i + 1}`,
      kind,
      center,
      size,
      zoneId: zoneIdx >= 0 && zoneIdx < zones.length ? zones[zoneIdx].id : null,
      motion,
      motionPlaying: Boolean(playing),
      motionTime: 0,
      pose: { rotationY, scaleMul: 1, billboard },
      trigger,
      text,
      hidden,
      motionPolicy: policy === "clampAndHold" ? null : policy,
    });
  }

  const chainCount = r.u8();
  const chains = [];
  for (let i = 0; i < chainCount; i += 1) {
    const eventType = EVENT_TYPES[clamp(r.u8(), 0, EVENT_TYPES.length - 1)];
    const zoneIdx = r.i8();
    const entityIdx = r.i8();
    const once = r.u8() === 1;
    const cooldownMs = r.u8() * 10;
    const actionCount = r.u8();
    const actions = [];
    for (let a = 0; a < actionCount; a += 1) {
      const kind = ACTION_KINDS[clamp(r.u8(), 0, ACTION_KINDS.length - 1)];
      const targetIdx = r.i8();
      const value = r.u8();
      const action = { kind, targetId: targetIdx >= 0 && targetIdx < entities.length ? entities[targetIdx].id : null };
      if (kind === CHAIN_CONFIG.ACTIONS.SPEED) action.value = clamp(value / 100, 0.25, 3);
      actions.push(action);
    }
    const when = { type: eventType, zoneId: null, entityId: null };
    if (eventType === CHAIN_CONFIG.EVENTS.ZONE_ENTER || eventType === CHAIN_CONFIG.EVENTS.ZONE_EXIT) {
      when.zoneId = zoneIdx >= 0 && zoneIdx < zones.length ? zones[zoneIdx].id : null;
    } else {
      when.entityId = entityIdx >= 0 && entityIdx < entities.length ? entities[entityIdx].id : null;
    }
    chains.push({ id: `c_${i + 1}`, enabled: true, when, actions, cooldownMs, once });
  }

  const templateIndex = r.u8();
  const gridSnap = r.u8() === 1;
  const template = templateIndex < 4 ? ["popup", "gallery", "safety", "photozone"][templateIndex] : null;

  return {
    ok: true,
    scene: {
      schemaVersion: SCHEMA_VERSION,
      appVersion: APP_VERSION,
      projectId: null,
      revision: 1,
      savedAt: new Date().toISOString(),
      coordinateSpace: { basis: "local-anchor", unit: "m", handedness: "right-handed-minus-z-forward" },
      anchor: { localOrigin: { position: [0, 0, 0], rotationY: 0 }, geoHint: { enabled: false, simulated: false, reference: null, manualOffset: [0, 0, 0] } },
      zones,
      entities,
      strokes: [],
      chains,
      settings: { gridSnap, template },
    },
  };
}

/** 이진 → base64url 문자열 (URL 해시 한 조각) */
export function packToCode(bytes) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : null;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : null;
    out += alphabet[b0 >> 2];
    out += alphabet[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)];
    if (b1 === null) break;
    out += alphabet[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)];
    if (b2 === null) break;
    out += alphabet[b2 & 63];
  }
  return out;
}

/** base64url → 이진 */
export function codeToPack(code) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const text = String(code || "").replace(/=+$/, "");
  const bytes = [];
  for (let i = 0; i < text.length; i += 4) {
    const c0 = alphabet.indexOf(text[i]);
    const c1 = alphabet.indexOf(text[i + 1]);
    const c2 = i + 2 < text.length ? alphabet.indexOf(text[i + 2]) : -1;
    const c3 = i + 3 < text.length ? alphabet.indexOf(text[i + 3]) : -1;
    if (c0 < 0 || c1 < 0) break;
    bytes.push((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) bytes.push(((c1 & 15) << 4) | (c2 >> 2));
    if (c3 >= 0) bytes.push(((c2 & 3) << 6) | c3);
  }
  return bytes;
}
