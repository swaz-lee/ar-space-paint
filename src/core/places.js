// [MODULE] src/core/places.js — 현실 공간 레이어: 장소(Place) 등록·GPS 매칭·요약 (three 비의존 순수 모듈)
//  0.21.0 — "같은 좌표에 서면 그 장소에 등록된 장면이 자동으로 열린다".
//  장소 하나 = { id, name, lat, lon, radiusMeters, scene(검증된 장면 JSON), updatedAt }.
//  GPS 는 광역 힌트이므로 반경(기본 30m) 안에서 가장 가까운 장소 하나만 고른다(히스테리시스로 경계 떨림 방지).

import { PLACE_CONFIG } from "../config.js";

const EARTH_RADIUS_M = 6371000;
const DEG = Math.PI / 180;

function num(value, fallback = NaN) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/** 두 좌표({lat,lon} 또는 [lat,lon]) 사이의 대원 거리(미터, haversine) */
export function distanceMeters(a, b) {
  const lat1Raw = Array.isArray(a) ? a[0] : a && a.lat;
  const lon1Raw = Array.isArray(a) ? a[1] : a && a.lon;
  const lat2Raw = Array.isArray(b) ? b[0] : b && b.lat;
  const lon2Raw = Array.isArray(b) ? b[1] : b && b.lon;
  const lat1 = num(lat1Raw), lon1 = num(lon1Raw), lat2 = num(lat2Raw), lon2 = num(lon2Raw);
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return Number.POSITIVE_INFINITY;
  const dLat = (lat2 - lat1) * DEG;
  const dLon = (lon2 - lon1) * DEG;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 기준 좌표에서 동쪽 eastM·북쪽 northM 떨어진 좌표 — 데모 장소 배치용 */
export function offsetLatLon(lat, lon, eastMeters = 0, northMeters = 0) {
  const dLat = (northMeters / EARTH_RADIUS_M) / DEG;
  const dLon = (eastMeters / (EARTH_RADIUS_M * Math.cos(lat * DEG))) / DEG;
  return { lat: lat + dLat, lon: lon + dLon };
}

/** 장소 하나 검증 — 좌표가 없으면 null */
export function normalizePlace(raw, { index = 0 } = {}) {
  if (!raw || typeof raw !== "object") return null;
  const lat = num(raw.lat);
  const lon = num(raw.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const name =
    typeof raw.name === "string" && raw.name.trim()
      ? raw.name.trim().slice(0, PLACE_CONFIG.nameMaxLength)
      : `장소 ${index + 1}`;
  let id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 40) : `place_${index + 1}`;
  id = id.replace(/[^a-zA-Z0-9_-]/g, "") || `place_${index + 1}`;
  return {
    id,
    name,
    lat,
    lon,
    radiusMeters: clamp(num(raw.radiusMeters, PLACE_CONFIG.defaultRadiusMeters), PLACE_CONFIG.minRadiusMeters, PLACE_CONFIG.maxRadiusMeters),
    scene: raw.scene && typeof raw.scene === "object" ? raw.scene : null,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
  };
}

/** 장소 목록 검증 — 상한 초과는 자르고 중복 id 는 고유하게 만든다 */
export function normalizePlaces(rawList) {
  const places = [];
  if (!Array.isArray(rawList)) return places;
  const seen = new Set();
  rawList.slice(0, PLACE_CONFIG.maxPlaces).forEach((raw, index) => {
    const place = normalizePlace(raw, { index });
    if (!place) return;
    let id = place.id;
    let suffix = 1;
    while (seen.has(id)) {
      suffix += 1;
      id = `${place.id}_${suffix}`;
    }
    seen.add(id);
    places.push({ ...place, id });
  });
  return places;
}

/** 같은 id 면 교체, 아니면 추가. 상한을 넘으면 가장 오래된(앞) 것부터 버린다 */
export function upsertPlace(places, place) {
  const list = Array.isArray(places) ? [...places] : [];
  const normalized = normalizePlace(place, { index: list.length });
  if (!normalized) return list;
  const at = list.findIndex((item) => item && item.id === normalized.id);
  if (at >= 0) {
    list[at] = { ...list[at], ...normalized };
    return list;
  }
  list.push(normalized);
  while (list.length > PLACE_CONFIG.maxPlaces) list.shift();
  return list;
}

export function removePlace(places, id) {
  return (Array.isArray(places) ? places : []).filter((place) => place && place.id !== id);
}

/**
 * 현재 위치({lat,lon})에서 반경 안에 있는 가장 가까운 장소를 고른다.
 * activePlaceId 가 있고 그 장소의 반경 + hysteresis 안이면 계속 그 장소를 유지한다(경계 떨림 방지).
 */
export function findMatchingPlace(places, position, { activePlaceId = null, hysteresisMeters = 0 } = {}) {
  const list = Array.isArray(places) ? places : [];
  if (!position || !Number.isFinite(num(position.lat)) || !Number.isFinite(num(position.lon))) return null;
  if (activePlaceId) {
    const active = list.find((place) => place && place.id === activePlaceId);
    if (active) {
      const activeDistance = distanceMeters(active, position);
      if (activeDistance <= active.radiusMeters + Math.max(0, hysteresisMeters)) {
        return { place: active, distanceMeters: activeDistance };
      }
    }
  }
  let best = null;
  for (const place of list) {
    if (!place) continue;
    const d = distanceMeters(place, position);
    if (d <= place.radiusMeters && (!best || d < best.distanceMeters)) {
      best = { place, distanceMeters: d };
    }
  }
  return best;
}

export function nextPlaceId(places = [], prefix = "place") {
  const used = new Set((places || []).map((p) => p && p.id));
  let n = 1;
  while (used.has(`${prefix}_${n}`)) n += 1;
  return `${prefix}_${n}`;
}

/** HUD 한 줄 — 장소 수와 지금 활성 장소 */
export function describePlaces(places = [], activePlaceId = null) {
  const list = (places || []).filter(Boolean);
  if (list.length === 0) return "장소 0곳 — [이 장소 등록]으로 현재 장면을 장소에 묶거나 [장소 데모]로 체험해 보세요";
  const active = list.find((place) => place.id === activePlaceId);
  if (active) {
    const index = list.findIndex((place) => place.id === activePlaceId) + 1;
    return `장소 ${list.length}곳 · 지금 ${active.name} (${index}/${list.length}) · 반경 ${Math.round(active.radiusMeters)}m`;
  }
  return `장소 ${list.length}곳 · 활성 장소 없음 — GPS 반경 안에 들어가면 자동으로 열립니다`;
}
