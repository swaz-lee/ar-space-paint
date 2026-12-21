// [MODULE] src/core/platform.js — AR 공간 플랫폼 2축 구조의 순수 규칙 (0.29.0)
//  일반 사용자 모드(생활형 AR 뷰)와 관리자·설계자·기술자 모드(공간 관리 콘솔)가 함께 쓰는
//  카테고리 정규화·집계·뷰어 필터·관리 콘솔 섹션 목록. DOM·three 에 의존하지 않는다.

import { PLATFORM_CONFIG, ENTITY_CONFIG } from "../config.js";

export const PLATFORM_MODES = PLATFORM_CONFIG.modes;

/** 뷰어가 켜고 끄는 카테고리 id 목록 (광고·안내·위젯·아트) */
export function categoryIds() {
  return PLATFORM_CONFIG.categories.map((category) => category.id);
}

export function categoryMeta(id) {
  return PLATFORM_CONFIG.categories.find((category) => category.id === id) || null;
}

/** 카테고리 정규화 — 모르는 값·빈 값이면 개체 종류의 기본 카테고리(없으면 아트)로 떨어뜨린다 */
export function normalizeCategory(value, kind = null) {
  const ids = categoryIds();
  if (typeof value === "string" && ids.includes(value)) return value;
  if (typeof kind === "string" && PLATFORM_CONFIG.defaultCategoryByKind[kind]) {
    return PLATFORM_CONFIG.defaultCategoryByKind[kind];
  }
  return PLATFORM_CONFIG.defaultCategory;
}

export function categoryLabel(id) {
  const meta = categoryMeta(id);
  return meta ? meta.label : "아트";
}

export function categoryIcon(id) {
  const meta = categoryMeta(id);
  return meta ? meta.icon : "🎨";
}

/** 카테고리 칩에 보여 줄 이름 — "📣 광고" */
export function categoryChipLabel(id, count = null) {
  const meta = categoryMeta(id) || { icon: "🎨", label: "아트" };
  return Number.isFinite(count) ? `${meta.icon} ${meta.label} ${count}` : `${meta.icon} ${meta.label}`;
}

/** 개체 목록의 카테고리별 집계 + 숨김 수 — 관리 콘솔 인벤토리 상태줄이 쓴다 */
export function countEntitiesByCategory(entities = []) {
  const counts = { ad: 0, guide: 0, widget: 0, art: 0, total: 0, hidden: 0 };
  for (const entity of Array.isArray(entities) ? entities : []) {
    if (!entity) continue;
    const id = normalizeCategory(entity.category, entity.kind);
    counts[id] += 1;
    counts.total += 1;
    if (entity.hidden) counts.hidden += 1;
  }
  return counts;
}

/** 인벤토리 상태줄 — "광고 2 · 안내 3 · 위젯 0 · 아트 1 · 숨김 1" */
export function inventorySummary(entities = []) {
  const counts = countEntitiesByCategory(entities);
  const parts = PLATFORM_CONFIG.categories.map((category) => `${category.label} ${counts[category.id]}`);
  parts.push(`숨김 ${counts.hidden}`);
  return parts.join(" · ");
}

/** 뷰어 필터 기본값 — 카테고리 4종 모두 켜짐, 레이어 3종 모두 켜짐 */
export function createViewerFilter() {
  const categories = {};
  for (const id of categoryIds()) categories[id] = true;
  const layers = {};
  for (const layer of PLATFORM_CONFIG.layers) layers[layer.id] = true;
  return { categories, layers };
}

/** 카테고리 하나 켜기/끄기 — 새 필터 객체를 돌려준다(저장 상태를 직접 건드리지 않음) */
export function toggleViewerCategory(filter, categoryId) {
  const base = normalizeViewerFilter(filter);
  if (!(categoryId in base.categories)) return base;
  return {
    categories: { ...base.categories, [categoryId]: !base.categories[categoryId] },
    layers: { ...base.layers },
  };
}

/** 모든 카테고리 한 번에 켜기 */
export function resetViewerCategories(filter) {
  const base = normalizeViewerFilter(filter);
  return { categories: createViewerFilter().categories, layers: { ...base.layers } };
}

export function toggleViewerLayer(filter, layerId) {
  const base = normalizeViewerFilter(filter);
  if (!(layerId in base.layers)) return base;
  return {
    categories: { ...base.categories },
    layers: { ...base.layers, [layerId]: !base.layers[layerId] },
  };
}

export function normalizeViewerFilter(raw) {
  const base = createViewerFilter();
  if (!raw || typeof raw !== "object") return base;
  for (const id of Object.keys(base.categories)) {
    if (raw.categories && typeof raw.categories === "object") base.categories[id] = raw.categories[id] !== false;
  }
  for (const id of Object.keys(base.layers)) {
    if (raw.layers && typeof raw.layers === "object") base.layers[id] = raw.layers[id] !== false;
  }
  return base;
}

export function allCategoriesOn(filter) {
  const base = normalizeViewerFilter(filter);
  return Object.values(base.categories).every(Boolean);
}

/**
 * 뷰어 화면에 보여야 하는 개체인지 — 숨김 상태가 아니고, 설치물 레이어가 켜져 있고,
 * 그 개체의 카테고리가 켜져 있어야 한다. 뷰어의 탭·근접·시선 반응도 이 판정을 따른다.
 */
export function isEntityVisibleInViewer(entity, filter) {
  if (!entity) return false;
  if (entity.hidden) return false;
  const base = normalizeViewerFilter(filter);
  if (!base.layers.objects) return false;
  const category = normalizeCategory(entity.category, entity.kind);
  return Boolean(base.categories[category]);
}

/** 뷰어 상태줄 — "표시 7 / 10 · 📣 광고 2 · 🧭 안내 3 · 🧩 위젯 0 · 🎨 아트 1 · 그림 4" */
export function viewerSummary(entities = [], strokeCount = 0, filter = null) {
  const base = normalizeViewerFilter(filter);
  const list = Array.isArray(entities) ? entities.filter(Boolean) : [];
  const counts = countEntitiesByCategory(list);
  const visible = list.filter((entity) => isEntityVisibleInViewer(entity, base)).length;
  const parts = [`표시 ${visible} / ${counts.total}`];
  for (const category of PLATFORM_CONFIG.categories) {
    parts.push(`${category.icon} ${category.label} ${counts[category.id]}`);
  }
  parts.push(`그림 ${Number(strokeCount) || 0}${base.layers.strokes ? "" : " (숨김)"}`);
  if (!base.layers.motion) parts.push("움직임 꺼짐");
  return parts.join(" · ");
}

export function platformModeLabel(mode) {
  return PLATFORM_CONFIG.modeLabels[mode] || PLATFORM_CONFIG.modeLabels.admin;
}

export function platformModeIcon(mode) {
  return PLATFORM_CONFIG.modeIcons[mode] || PLATFORM_CONFIG.modeIcons.admin;
}

/**
 * 관리자·설계자·기술자 모드(공간 관리 콘솔) 최상위 구조.
 * 페인팅은 ④제작·수정 하위 도구 안에 있다 — 관리가 최상위, 제작이 하위다.
 */
export const CONSOLE_SECTIONS = [
  { id: "space", order: 1, label: "공간·구역", icon: "🏠", editMode: "zone", desc: "구역·권한(소유자/잠금)·충돌 정책" },
  { id: "inventory", order: 2, label: "개체·레이어", icon: "📦", editMode: "entity", desc: "배치 개체 인벤토리·카테고리 레이어·상태" },
  { id: "calibrate", order: 3, label: "좌표 보정", icon: "🎯", editMode: "anchor", desc: "GPS + 로컬 앵커 + WebXR 실측" },
  {
    id: "create",
    order: 4,
    label: "제작 도구",
    icon: "🧰",
    editMode: null,
    desc: "하위 도구: 3D 모델 편집 · 페인팅/스케치 · 텍스트/포스터/위젯",
    tools: [
      { id: "model", label: "3D 모델 편집", icon: "🧊", editMode: "entity", scope: "model" },
      { id: "paint", label: "페인팅·스케치", icon: "🖌", editMode: "paint", scope: "all" },
      { id: "text", label: "텍스트·포스터·위젯", icon: "🪧", editMode: "entity", scope: "text" },
    ],
  },
  { id: "scene", order: 5, label: "장면·공유", icon: "🎬", editMode: "scene", desc: "저장·내보내기·QR·함께 보기" },
];

export function consoleSection(id) {
  return CONSOLE_SECTIONS.find((section) => section.id === id) || null;
}

/** 관리 콘솔 한 줄 요약 — 상태줄에 띄운다 */
export function consoleSummary({ zones = 0, entities = 0, strokes = 0, modeLabel = "관리자·설계자·기술자" } = {}) {
  return `${modeLabel} · 공간·구역 ${zones} · 개체 ${entities} · 그림 ${strokes}`;
}

/** 등록된 개체 종류인지 확인 — 카테고리 기본값 안내에 쓴다 */
export function entityKindLabel(kind) {
  return ENTITY_CONFIG.labels[kind] || "개체";
}
