// [MODULE] src/core/asset-presets.js — 내장 포스터·로고 프리셋 6종 (SVG 데이터 URL, three 비의존)
//  0.20.0 — 업로드 이미지가 없어도 "실제 광고물다운" 패널을 바로 세울 수 있게 한다.
//  SVG 는 코드로 만들고 data URL 로 담아 기존 자산(assets.js)과 같은 경로로 저장·렌더된다.

import { ASSET_CONFIG } from "../config.js";

const WIDTH = 600;
const HEIGHT = 800;

function frame({ bg1, bg2, accent, ring = false }) {
  const rings = ring
    ? `<circle cx="300" cy="330" r="190" fill="none" stroke="${accent}" stroke-opacity="0.25" stroke-width="2"/>
       <circle cx="300" cy="330" r="140" fill="none" stroke="${accent}" stroke-opacity="0.4" stroke-width="2"/>
       <circle cx="300" cy="330" r="90" fill="none" stroke="${accent}" stroke-opacity="0.6" stroke-width="3"/>`
    : "";
  return `
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${bg1}"/>
      <stop offset="1" stop-color="${bg2}"/>
    </linearGradient>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" rx="28" fill="url(#bg)"/>
  <rect x="18" y="18" width="${WIDTH - 36}" height="${HEIGHT - 36}" rx="20" fill="none" stroke="${accent}" stroke-width="4" stroke-opacity="0.85"/>
  ${rings}`;
}

const BUILDERS = {
  sale() {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">
      ${frame({ bg1: "#ff2d6f", bg2: "#7a0c3b", accent: "#ffe45e" })}
      <text x="300" y="215" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="86" fill="#ffffff" letter-spacing="6">SALE</text>
      <text x="300" y="470" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="210" fill="#ffe45e">50%</text>
      <text x="300" y="640" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="44" fill="#ffffff">오늘만 · 전 품목</text>
      <text x="300" y="720" text-anchor="middle" font-family="Arial, sans-serif" font-weight="600" font-size="28" fill="#ffd1e0">LIMITED TIME ONLY</text>
    </svg>`;
  },
  open() {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">
      ${frame({ bg1: "#141821", bg2: "#2b1b4d", accent: "#ffd166", ring: true })}
      <text x="300" y="330" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="92" fill="#ffd166">OPEN</text>
      <text x="300" y="430" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="42" fill="#ffffff">GRAND OPENING</text>
      <line x1="150" y1="480" x2="450" y2="480" stroke="#ffd166" stroke-width="4"/>
      <text x="300" y="560" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="36" fill="#e8eef6">12.20 SAT · 11:00</text>
      <text x="300" y="640" text-anchor="middle" font-family="Arial, sans-serif" font-weight="600" font-size="30" fill="#b9a8e8">1F 팝업 라운지</text>
    </svg>`;
  },
  art() {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">
      <defs>
        <linearGradient id="artbg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#0f2742"/>
          <stop offset="0.55" stop-color="#3b6ea5"/>
          <stop offset="1" stop-color="#f3c969"/>
        </linearGradient>
        <radialGradient id="sun" cx="0.5" cy="0.42" r="0.35">
          <stop offset="0" stop-color="#fff3c4" stop-opacity="0.95"/>
          <stop offset="1" stop-color="#fff3c4" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${WIDTH}" height="${HEIGHT}" rx="28" fill="url(#artbg)"/>
      <circle cx="300" cy="330" r="220" fill="url(#sun)"/>
      <path d="M60 560 Q 190 430 300 520 T 540 470" fill="none" stroke="#f8fafc" stroke-width="10" stroke-linecap="round" stroke-opacity="0.85"/>
      <path d="M40 620 Q 180 520 320 600 T 570 560" fill="none" stroke="#9bd0ff" stroke-width="6" stroke-linecap="round" stroke-opacity="0.7"/>
      <rect x="18" y="18" width="${WIDTH - 36}" height="${HEIGHT - 36}" rx="20" fill="none" stroke="#ffffff" stroke-opacity="0.5" stroke-width="3"/>
      <text x="300" y="720" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-weight="700" font-size="46" fill="#ffffff">빛의 결 — ART SPACE</text>
    </svg>`;
  },
  arrow() {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">
      ${frame({ bg1: "#0b2233", bg2: "#124a63", accent: "#5ce1e6" })}
      <text x="300" y="440" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="330" fill="#5ce1e6">→</text>
      <text x="300" y="600" text-anchor="middle" font-family="Arial, sans-serif" font-weight="800" font-size="54" fill="#ffffff">NEXT</text>
      <text x="300" y="680" text-anchor="middle" font-family="Arial, sans-serif" font-weight="600" font-size="30" fill="#a7e9ee">전시장 입구 · 2F</text>
    </svg>`;
  },
  neon() {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">
      ${frame({ bg1: "#090416", bg2: "#22103d", accent: "#ff7ab6", ring: true })}
      <text x="300" y="360" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="120" fill="#ff7ab6" stroke="#ffd1e8" stroke-width="2">NEON</text>
      <text x="300" y="480" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="72" fill="#5ce1e6" stroke="#c9f7fa" stroke-width="2">STUDIO</text>
      <text x="300" y="640" text-anchor="middle" font-family="Arial, sans-serif" font-weight="600" font-size="30" fill="#c9b8f5">야간 팝업 · 22:00 OPEN</text>
    </svg>`;
  },
  safe() {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">
      <defs>
        <pattern id="hazard" width="56" height="56" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="56" height="56" fill="#ffb703"/>
          <rect width="28" height="56" fill="#161616"/>
        </pattern>
      </defs>
      <rect width="${WIDTH}" height="${HEIGHT}" rx="28" fill="#161616"/>
      <rect x="0" y="0" width="${WIDTH}" height="90" fill="url(#hazard)"/>
      <rect x="0" y="${HEIGHT - 90}" width="${WIDTH}" height="90" fill="url(#hazard)"/>
      <text x="300" y="330" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="118" fill="#ffb703">!</text>
      <text x="300" y="450" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="62" fill="#ffffff">KEEP CLEAR</text>
      <text x="300" y="540" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="38" fill="#ffb703">출입금지 · 공사 중</text>
      <text x="300" y="620" text-anchor="middle" font-family="Arial, sans-serif" font-weight="600" font-size="28" fill="#d6d6d6">AUTHORIZED ONLY</text>
    </svg>`;
  },
};

/** 프리셋 id → SVG 문자열 (알 수 없으면 null) */
export function buildPresetSvg(presetId) {
  const build = BUILDERS[presetId];
  if (!build) return null;
  return build().replace(/>\s+</g, "><").trim();
}

/** 프리셋 id → 자산 객체 { id: "preset_sale", name, mime, dataUrl, width, height, kind: "preset" } */
export function presetAsset(presetId) {
  const meta = ASSET_CONFIG.presets.find((p) => p.id === presetId);
  if (!meta) return null;
  const svg = buildPresetSvg(presetId);
  if (!svg) return null;
  return {
    id: `preset_${meta.id}`,
    name: meta.name,
    mime: "image/svg+xml",
    dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    width: WIDTH,
    height: HEIGHT,
    kind: "preset",
  };
}

/** 프리셋 6종 자산 목록 */
export function presetAssetList() {
  return ASSET_CONFIG.presets.map((preset) => presetAsset(preset.id)).filter(Boolean);
}

/** 파일 이름 확장자/ MIME 으로 프리셋 추천 */
export function presetByIdOrName(value) {
  return presetAsset(value) || null;
}
