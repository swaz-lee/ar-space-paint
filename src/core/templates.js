// [MODULE] src/core/templates.js — 원탭 공간 템플릿 4종 (0.16.0)
//  템플릿은 '로컬 좌표 장면 JSON'을 그대로 만든다. 그래서 적용은 기존 검증·마이그레이션·머티리얼라이즈 경로를 그대로 탄다
//  (템플릿이 깨지면 importSceneData 검증에서 바로 드러난다).

import { APP_VERSION, SCHEMA_VERSION } from "../config.js";
import { createMotionRig, createWaypointPath } from "./motion.js";
import { presetAsset } from "./asset-presets.js";
import { normalizeCategory } from "./platform.js";

const COORDINATE_SPACE = {
  basis: "local-anchor",
  unit: "m",
  handedness: "right-handed-minus-z-forward",
};

const GEO_HINT = { enabled: false, simulated: false, reference: null, manualOffset: [0, 0, 0] };

function zone(id, label, center, size, rotationY, color, opacity = 1, locked = false) {
  return { id, label, center, size, rotationY, color, opacity, locked };
}

function entity(id, kind, center, size, extra = {}) {
  return {
    id,
    kind,
    center,
    size,
    zoneId: extra.zoneId ?? null,
    motion: extra.motion ?? null,
    motionPlaying: Boolean(extra.motionPlaying),
    motionTime: 0,
    pose: { rotationY: extra.rotationY || 0, scaleMul: extra.scaleMul || 1, billboard: extra.billboard !== false && (kind === "banner" || kind === "sticker" ? true : Boolean(extra.billboard)) },
    trigger: extra.trigger ?? null,
    text: extra.text ?? null,
    hidden: Boolean(extra.hidden),
    // 0.29.0 — 플랫폼 2축 구조: 템플릿마다 콘텐츠 카테고리(광고·안내·위젯·아트)를 붙인다(없으면 종류별 기본값)
    category: extra.category ?? normalizeCategory(null, kind),
    motionPolicy: extra.motionPolicy ?? null,
    imageId: extra.imageId ?? null,
  };
}

function rule(id, when, actions, extra = {}) {
  return { id, enabled: true, when, actions, cooldownMs: extra.cooldownMs ?? 900, once: Boolean(extra.once) };
}

const BUILDERS = {
  /** 팝업스토어 — 회전 간판, 입장 존에 들어가면 환영 배너가 켜지고 기둥이 돈다 */
  popup() {
    const zones = [
      zone("z_entry", "입장 존", [0, 0.75, 1.6], [2.4, 1.5, 2.0], 0, "#ffd166", 1),
      zone("z_show", "전시 존", [-0.4, 0.75, -1.2], [1.8, 1.5, 1.6], 0.26, "#b07cff", 1),
    ];
    const entities = [
      entity("e_sign", "banner", [0, 1.5, 0.35], [1.15, 0.33, 0.02], {
        text: { content: "WELCOME", color: "#ffd166", background: "#141821" },
        category: "guide",
        billboard: true,
        // 0.19.0 — 간판을 1.2초 바라보면 반응한다(시선 트리거)
        trigger: { kind: "gaze", action: "highlight", radiusMeters: 1.5, dwellMs: 1200, once: false, cooldownMs: 1500 },
      }),
      entity("e_greeting", "banner", [-1.55, 1.05, 1.75], [1.0, 0.28, 0.02], {
        text: { content: "오늘 12시 오픈", color: "#ffffff", background: "#b85cff" },
        category: "ad",
        hidden: true,
        billboard: true,
      }),
      entity("e_pillar", "pillar", [1.35, 0.5, 0.3], [0.2, 1.0, 0.2], {
        motion: createMotionRig({
          layers: [
            { kind: "spin", params: { rateHz: 0.25 } },
            { kind: "bob", params: { amplitude: 0.05, hz: 0.3 } },
          ],
        }),
        motionPlaying: true,
      }),
      entity("e_arrow", "sticker", [0.75, 0.3, 2.1], [0.26, 0.26, 0.02], {
        text: { content: "→", color: "#5ce1e6", background: "#0b1220" },
        billboard: true,
      }),
      entity("e_goods", "cube", [-0.35, 0.2, -1.2], [0.25, 0.25, 0.25], {
        zoneId: "z_show",
        motion: createMotionRig({
          path: createWaypointPath({ points: [[-0.35, 0.85, -1.2], [0.45, 0.85, -1.2]], mode: "pingpong", curve: "spline" }),
          layers: [{ kind: "spin", params: { rateHz: 0.2 } }],
        }),
        motionPlaying: true,
        motionPolicy: "detour",
      }),
    ];
    const chains = [
      rule("c_welcome", { type: "zoneEnter", zoneId: "z_entry" }, [
        { kind: "show", targetId: "e_greeting" },
        { kind: "play", targetId: "e_pillar" },
      ], { once: true }),
      rule("c_sign_gaze", { type: "gaze", entityId: "e_sign" }, [
        { kind: "toggle", targetId: "e_greeting" },
        { kind: "play", targetId: "e_goods" },
      ]),
    ];
    return { zones, entities, chains };
  },

  /** 갤러리 — 작품 패널 3점과 기둥 네온 트레일, 동선을 따라 걷는다 */
  gallery() {
    const zones = [
      zone("z_hall", "전시 홀", [0, 1.1, 0], [3.2, 2.2, 4.0], 0, "#59c3ff", 0.6),
    ];
    // 0.20.0 — 작품 포스터(프리셋 SVG) 한 점: 실제 광고물·작품 패널의 첫 예
    const posterAsset = presetAsset("art");
    const entities = [
      entity("e_poster", "image", [-1.2, 0.82, 1.2], [0.62, 0.82, 0.02], {
        imageId: posterAsset ? posterAsset.id : null,
        category: "art",
        billboard: true,
      }),
      entity("e_art1", "banner", [-1.2, 1.35, 1.2], [0.6, 0.24, 0.02], {
        text: { content: "빛의 결", color: "#ffffff", background: "#1b2230" },
        category: "art",
        billboard: true,
      }),
      entity("e_art2", "banner", [-1.2, 1.35, 0], [0.6, 0.24, 0.02], {
        text: { content: "공간의 시선", color: "#ffffff", background: "#1b2230" },
        category: "art",
        billboard: true,
        trigger: { kind: "gaze", action: "highlight", radiusMeters: 1.5, dwellMs: 1200, once: false, cooldownMs: 1500 },
      }),
      entity("e_art3", "banner", [-1.2, 1.35, -1.2], [0.6, 0.24, 0.02], {
        text: { content: "머무는 자리", color: "#ffffff", background: "#1b2230" },
        category: "art",
        billboard: true,
      }),
      entity("e_pillar", "pillar", [1.2, 1.1, 0.2], [0.18, 2.0, 0.18], {
        zoneId: "z_hall",
        motion: createMotionRig({
          path: createWaypointPath({ points: [[1.2, 0.35, 1.4], [1.2, 0.35, -1.4]], mode: "loop", curve: "spline" }),
          layers: [{ kind: "spin", params: { rateHz: 0.12 } }],
        }),
        motionPlaying: true,
        motionPolicy: "detour",
      }),
      entity("e_trail", "sphere", [1.55, 0.4, 1.4], [0.16, 0.16, 0.16], {
        zoneId: "z_hall",
        motion: createMotionRig({
          path: createWaypointPath({ points: [[1.55, 0.4, 1.4], [1.55, 0.4, -1.4]], mode: "loop", curve: "spline", speed: 0.35 }),
        }),
        motionPlaying: true,
      }),
      entity("e_entry", "sticker", [0, 0.4, 1.85], [0.28, 0.28, 0.02], {
        text: { content: "↑", color: "#7cf29c", background: "#0b1220" },
        category: "guide",
        billboard: true,
      }),
    ];
    const chains = [
      rule("c_enter", { type: "zoneEnter", zoneId: "z_hall" }, [
        { kind: "play", targetId: "e_pillar" },
        { kind: "play", targetId: "e_trail" },
        { kind: "highlight", targetId: "e_art2" },
      ], { once: true }),
      rule("c_gaze_art", { type: "gaze", entityId: "e_art2" }, [
        { kind: "highlight", targetId: "e_art2" },
        { kind: "speed", targetId: "e_trail", value: 2 },
      ]),
    ];
    return { zones, entities, chains, assets: posterAsset ? [posterAsset] : [] };
  },

  /** 공사 안전구역 — 빗금 경고존에 들어가면 경고 배너가 켜지고 이동 개체가 멈춘다 */
  safety() {
    const zones = [
      zone("z_warn", "공사 구역", [0, 0.9, 0], [2.2, 1.8, 2.2], 0.52, "#ff8a5c", 0.6),
      zone("z_safe", "통행로", [2.6, 0.9, 0.4], [1.2, 1.8, 2.4], 0, "#7cf29c", 0.35),
    ];
    const entities = [
      entity("e_warn", "banner", [0, 1.9, -1.15], [1.3, 0.36, 0.02], {
        text: { content: "출입금지 · 공사 중", color: "#ffd166", background: "#5a0d13" },
        category: "guide",
        hidden: true,
        billboard: true,
      }),
      entity("e_cone", "pillar", [-0.85, 0.4, 0.85], [0.18, 0.8, 0.18], {
        motion: createMotionRig({ layers: [{ kind: "pulse", params: { amplitude: 0.12, hz: 0.5 } }] }),
        motionPlaying: true,
      }),
      entity("e_bar", "cube", [0, 0.5, 0.9], [0.9, 0.12, 0.12], {
        motion: createMotionRig({
          path: createWaypointPath({ points: [[-1.0, 0.5, 0.9], [1.0, 0.5, 0.9]], mode: "pingpong" }),
        }),
        motionPlaying: true,
        motionPolicy: "reflect",
      }),
      entity("e_mark", "sticker", [0.9, 0.35, -0.9], [0.3, 0.3, 0.02], {
        text: { content: "!", color: "#ff5a5f", background: "#0b1220" },
        category: "guide",
        billboard: true,
      }),
      entity("e_gate", "banner", [2.6, 1.5, 0.4], [0.8, 0.26, 0.02], {
        text: { content: "안전 통행로", color: "#7cf29c", background: "#0b1220" },
        category: "guide",
        billboard: true,
      }),
    ];
    const chains = [
      rule("c_warning", { type: "zoneEnter", zoneId: "z_warn" }, [
        { kind: "show", targetId: "e_warn" },
        { kind: "pause", targetId: "e_bar" },
      ]),
      rule("c_leave", { type: "zoneExit", zoneId: "z_warn" }, [
        { kind: "hide", targetId: "e_warn" },
        { kind: "play", targetId: "e_bar" },
      ]),
      rule("c_mark_tap", { type: "tap", entityId: "e_mark" }, [
        { kind: "show", targetId: "e_warn" },
        { kind: "highlight", targetId: "e_cone" },
      ]),
    ];
    return { zones, entities, chains };
  },

  /** 포토존 — 회전 별과 하트 스티커, 프레임 배너. 별을 누르면 배너가 바뀌듯 깜빡인다 */
  photozone() {
    const zones = [
      zone("z_photo", "포토 존", [0, 0.9, -0.4], [2.6, 1.8, 2.2], -0.2, "#ff7ab6", 0.5),
    ];
    const entities = [
      entity("e_frame", "banner", [0, 1.85, -1.2], [1.5, 0.4, 0.02], {
        text: { content: "PHOTO ZONE", color: "#ff7ab6", background: "#0b1220" },
        category: "guide",
        billboard: true,
      }),
      entity("e_star", "sticker", [0, 0.55, -0.2], [0.34, 0.34, 0.02], {
        zoneId: "z_photo",
        text: { content: "★", color: "#ffd166", background: "#0b1220" },
        billboard: true,
        motion: createMotionRig({
          layers: [
            { kind: "orbit", params: { radius: 0.55, hz: 0.15 } },
            { kind: "pulse", params: { amplitude: 0.18, hz: 0.6 } },
          ],
        }),
        motionPlaying: true,
      }),
      entity("e_heart", "sticker", [-0.95, 1.25, -0.6], [0.24, 0.24, 0.02], {
        text: { content: "♥", color: "#ff5a5f", background: "#0b1220" },
        billboard: true,
        motion: createMotionRig({ layers: [{ kind: "bob", params: { amplitude: 0.06, hz: 0.3 } }] }),
        motionPlaying: true,
      }),
      entity("e_spark", "sphere", [0.95, 1.25, -0.6], [0.18, 0.18, 0.18], {
        motion: createMotionRig({ layers: [{ kind: "sway", params: { amplitude: 0.08, hz: 0.25 } }] }),
        motionPlaying: true,
      }),
    ];
    const chains = [
      rule("c_star_tap", { type: "tap", entityId: "e_star" }, [
        { kind: "toggle", targetId: "e_frame" },
        { kind: "speed", targetId: "e_star", value: 2 },
      ]),
      rule("c_enter", { type: "zoneEnter", zoneId: "z_photo" }, [
        { kind: "highlight", targetId: "e_star" },
        { kind: "play", targetId: "e_heart" },
      ], { once: true }),
    ];
    return { zones, entities, chains };
  },
};

export const TEMPLATE_IDS = Object.keys(BUILDERS);

/** 템플릿 장면(로컬 좌표) — importSceneData 로 검증 가능한 완전한 장면 JSON */
export function buildTemplateScene(id, { projectId = `proj_tpl_${id}`, revision = 1 } = {}) {
  const build = BUILDERS[id];
  if (!build) return null;
  const { zones, entities, chains, assets = [] } = build();
  return {
    schemaVersion: SCHEMA_VERSION,
    appVersion: APP_VERSION,
    projectId,
    revision,
    savedAt: new Date().toISOString(),
    coordinateSpace: { ...COORDINATE_SPACE },
    anchor: { localOrigin: { position: [0, 0, 0], rotationY: 0 }, geoHint: { ...GEO_HINT } },
    zones,
    entities,
    strokes: [],
    assets,
    chains,
    settings: { gridSnap: false, template: id, theme: "midnight", creatorName: null },
  };
}
