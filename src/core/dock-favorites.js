// [MODULE] src/core/dock-favorites.js — 도크 즐겨찾기(자주 쓰는 도구 고정·해제·순서) 순수 로직 (three 비의존)
//  0.26.0 — 승주 님 "툴바 사용자화" 요청. 목록은 장면 JSON 과 분리해 localStorage 에 저장한다.

import { DOCK_FAVORITE_CONFIG } from "../config.js";

function catalogMap() {
  const map = new Map();
  for (const item of DOCK_FAVORITE_CONFIG.catalog) map.set(item.id, item);
  return map;
}

/** 카탈로그 전체(복사본) — HUD 가 목록을 그린다 */
export function favoritesCatalog() {
  return DOCK_FAVORITE_CONFIG.catalog.map((item) => ({ ...item }));
}

export function favoriteLabel(id) {
  const item = catalogMap().get(id);
  return item ? item.label : null;
}

/** 즐겨찾기 목록 정규화 — 모르는 도구·중복은 버리고 상한(max)까지 자른다 */
export function normalizeFavorites(raw, max = DOCK_FAVORITE_CONFIG.maxFavorites) {
  const map = catalogMap();
  const out = [];
  const seen = new Set();
  for (const id of Array.isArray(raw) ? raw : []) {
    if (typeof id !== "string" || !map.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

export function defaultFavorites() {
  return normalizeFavorites(DOCK_FAVORITE_CONFIG.defaults);
}

export function isFavorite(list, id) {
  return normalizeFavorites(list).includes(id);
}

/** 고정/해제 — 이미 있으면 빼고, 없으면 상한 안에서 뒤에 붙인다 */
export function toggleFavorite(list, id, max = DOCK_FAVORITE_CONFIG.maxFavorites) {
  const current = normalizeFavorites(list, max);
  const map = catalogMap();
  if (!map.has(id)) return { list: current, changed: false, added: false, reason: "unknown", message: "알 수 없는 도구입니다." };
  if (current.includes(id)) {
    return { list: current.filter((item) => item !== id), changed: true, added: false, id };
  }
  if (current.length >= max) {
    return {
      list: current,
      changed: false,
      added: false,
      reason: "full",
      message: `도크 즐겨찾기는 ${max}개까지 고정할 수 있습니다 — 하나를 빼고 다시 고정해 주세요.`,
    };
  }
  return { list: [...current, id], changed: true, added: true, id };
}

export function addFavorite(list, id, max = DOCK_FAVORITE_CONFIG.maxFavorites) {
  const result = toggleFavorite(list, id, max);
  return result.added ? result.list : normalizeFavorites(list, max);
}

export function removeFavorite(list, id) {
  return normalizeFavorites(list).filter((item) => item !== id);
}

/** 순서 조정 — direction -1(앞으로) / +1(뒤로). 끝에서는 그대로 */
export function moveFavorite(list, id, direction = 1) {
  const current = normalizeFavorites(list);
  const index = current.indexOf(id);
  if (index < 0) return { list: current, changed: false, reason: "missing" };
  const step = direction < 0 ? -1 : 1;
  const target = index + step;
  if (target < 0 || target >= current.length) return { list: current, changed: false, reason: "edge" };
  const next = [...current];
  next[index] = next[target];
  next[target] = id;
  return { list: next, changed: true, from: index, to: target };
}

export function resetFavorites() {
  return defaultFavorites();
}

/** 저장소에서 읽기 — 저장된 적이 없으면 기본 즐겨찾기(빈 배열도 그대로 존중) */
export function loadFavorites(storage, key = DOCK_FAVORITE_CONFIG.storageKey) {
  if (!storage || typeof storage.getItem !== "function") return defaultFavorites();
  try {
    const text = storage.getItem(key);
    if (text === null || text === undefined) return defaultFavorites();
    const raw = JSON.parse(text);
    if (!Array.isArray(raw)) return defaultFavorites();
    return normalizeFavorites(raw);
  } catch (_) {
    return defaultFavorites();
  }
}

export function saveFavorites(storage, list, key = DOCK_FAVORITE_CONFIG.storageKey) {
  if (!storage || typeof storage.setItem !== "function") return false;
  try {
    storage.setItem(key, JSON.stringify(normalizeFavorites(list)));
    return true;
  } catch (_) {
    return false;
  }
}

/** 작은 세로 화면(<=480px)에서 한 번에 보이는 슬롯 수 — 나머지는 가로 스크롤 */
export function visibleFavoriteSlots(viewportWidth = 390) {
  return Number(viewportWidth) <= 480 ? DOCK_FAVORITE_CONFIG.mobileVisibleSlots : DOCK_FAVORITE_CONFIG.maxFavorites;
}

/** 목록을 HUD 가 그리기 좋은 모양으로 — [{ id, label, icon, pinned }] */
export function describeFavoriteItems(list) {
  const pinned = normalizeFavorites(list);
  return DOCK_FAVORITE_CONFIG.catalog.map((item) => ({
    id: item.id,
    label: item.label,
    icon: item.icon,
    pinned: pinned.includes(item.id),
    order: pinned.indexOf(item.id),
  }));
}

/** 한 줄 요약 */
export function describeFavorites(list) {
  const items = normalizeFavorites(list);
  if (items.length === 0) return "도크 고정 0개 — [도크 즐겨찾기]에서 자주 쓰는 도구를 고정해 보세요";
  const names = items.slice(0, 4).map((id) => favoriteLabel(id) || id).join(", ");
  return `도크 고정 ${items.length}개 · ${names}${items.length > 4 ? " …" : ""}`;
}
