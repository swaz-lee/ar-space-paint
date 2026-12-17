// [MODULE] src/render/image-texture.js — 이미지 자산(data URL)을 THREE 텍스처로 읽는다 (0.20.0)
//  브라우저에서는 Image 로 비동기 로드하고, 로드되는 순간 콜백으로 재질에 붙인다.
//  이미지 객체가 없는 환경(헤드리스·구형 웹뷰)에서는 null 을 돌려주고 호출자가 색판으로 대체한다.

import * as THREE from "three";

const cache = new Map(); // key → { texture, loading, ready, failed, listeners }

/** 자산이 바뀌었는지 비교하는 키 — id + 데이터 길이 + 끝부분 */
export function imageTextureKey(asset) {
  if (!asset || typeof asset.dataUrl !== "string") return "";
  const url = asset.dataUrl;
  return `${asset.id}|${url.length}|${url.slice(-24)}`;
}

/** 자산에 해당하는 텍스처를 (준비됐으면) 돌려주고, 아직 로드 중이면 onReady 를 예약한다 */
export function getImageTexture(asset, onReady = null) {
  if (!asset || typeof asset.dataUrl !== "string" || !asset.dataUrl) return null;
  if (typeof Image === "undefined") return null; // 헤드리스 환경 — 색판 폴백
  const key = imageTextureKey(asset);
  let entry = cache.get(key);
  if (!entry) {
    entry = { texture: null, loading: false, ready: false, failed: false, listeners: [] };
    cache.set(key, entry);
    try {
      const img = new Image();
      entry.loading = true;
      img.onload = () => {
        entry.loading = false;
        entry.ready = true;
        try {
          const texture = new THREE.Texture(img);
          texture.needsUpdate = true;
          if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = 4;
          entry.texture = texture;
        } catch (_) {
          entry.failed = true;
        }
        const listeners = entry.listeners.slice();
        entry.listeners = [];
        for (const callback of listeners) {
          try {
            callback(entry.texture);
          } catch (_) {}
        }
      };
      img.onerror = () => {
        entry.loading = false;
        entry.failed = true;
        entry.listeners = [];
      };
      img.src = asset.dataUrl;
    } catch (_) {
      entry.loading = false;
      entry.failed = true;
    }
  }
  if (onReady) {
    if (entry.ready && entry.texture) onReady(entry.texture);
    else if (entry.loading) entry.listeners.push(onReady);
  }
  return entry.ready ? entry.texture : null;
}

/** 테스트·정리용 — 캐시 비우기 */
export function clearImageTextureCache() {
  for (const entry of cache.values()) {
    if (entry.texture && typeof entry.texture.dispose === "function") entry.texture.dispose();
  }
  cache.clear();
}
