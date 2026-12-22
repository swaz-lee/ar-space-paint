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

// ===================== 0.33.0 — 뷰어 필터 기억(로컬 저장) =====================

/** 뷰어 필터를 로컬 저장소에 적어 둔다 — 다시 열어도 켜고 끈 카테고리·레이어를 기억한다 */
export function saveViewerFilter(storage, filter, key = PLATFORM_CONFIG.viewerFilterStorageKey) {
  if (!storage || typeof storage.setItem !== "function") return false;
  try {
    const base = normalizeViewerFilter(filter);
    storage.setItem(key, JSON.stringify({ categories: base.categories, layers: base.layers }));
    return true;
  } catch (_) {
    return false;
  }
}

/** 저장해 둔 뷰어 필터 불러오기 — 없거나 깨졌을 때는 모두 켜진 기본값 */
export function loadViewerFilter(storage, key = PLATFORM_CONFIG.viewerFilterStorageKey) {
  if (!storage || typeof storage.getItem !== "function") return createViewerFilter();
  try {
    const text = storage.getItem(key);
    if (!text) return createViewerFilter();
    const raw = JSON.parse(text);
    return normalizeViewerFilter(raw && typeof raw === "object" ? raw : null);
  } catch (_) {
    return createViewerFilter();
  }
}

// ===================== 0.30.0 — 첫 방문·빈 화면·진단 안내 =====================

/**
 * 일반 사용자 뷰가 텅 비었는지 — 이 공간(장면)에 개체도 획도 하나도 없을 때.
 * 필터로 가려진 것과 다르다(필터 때문에 안 보이는 것과 콘텐츠가 아예 없는 것은 다른 안내가 필요하다).
 */
export function viewerIsEmpty(entities = [], strokeCount = 0) {
  const list = Array.isArray(entities) ? entities.filter(Boolean) : [];
  return list.length === 0 && !(Number(strokeCount) > 0);
}

/** 빈 일반 사용자 뷰 안내 — 첫 방문자가 무엇을 하면 되는지 한 줄로 */
export function viewerEmptyNotice() {
  return "이 공간에는 아직 배치된 콘텐츠가 없습니다 — [예시 장면으로 둘러보기]로 구경하거나, 관리자 모드에서 광고·안내·위젯·아트를 배치하세요.";
}

/** 콘텐츠가 0개인 카테고리 칩을 눌렀을 때의 안내 */
export function categoryEmptyNotice(categoryId) {
  const meta = categoryMeta(categoryId) || { icon: "🎨", label: "아트" };
  return `${meta.icon} ${meta.label} — 지금 이 공간에는 ${meta.label} 콘텐츠가 없습니다. 다른 카테고리를 켜 두고 둘러보세요.`;
}

function signedMeters(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "+0.00";
  const rounded = Math.abs(number).toFixed(2);
  return `${number < 0 ? "-" : "+"}${rounded}`;
}

/**
 * 좌표 보정(기준점) 상세 진단 한 줄 — 현장 기술자가 위도·경도·정확도·고도·보정량·수동 오프셋을
 * 한눈에 읽도록 한다. 상단 요약에는 상태만 두고, 좌표 보정 패널에 이 상세를 보여 준다.
 */
export function describeAnchorDetail(snapshot) {
  if (!snapshot || !Number.isFinite(snapshot.latitude)) {
    return "기준점 진단 — 꺼짐 · [GPS 켜기]나 [시뮬레이션]으로 시작하면 위도·경도·정확도·보정량을 표시합니다";
  }
  const parts = [`위도 ${snapshot.latitude.toFixed(5)} · 경도 ${snapshot.longitude.toFixed(5)}`];
  if (Number.isFinite(snapshot.accuracyM)) parts.push(`정확도 ±${snapshot.accuracyM.toFixed(1)}m`);
  if (snapshot.altitudeUsable && Number.isFinite(snapshot.altitude)) parts.push(`고도 ${snapshot.altitude.toFixed(1)}m`);
  else parts.push("고도 미신뢰");
  const correction = Number.isFinite(snapshot.correctionMeters) ? snapshot.correctionMeters : 0;
  parts.push(`보정 ${correction.toFixed(2)}m`);
  const manual = Array.isArray(snapshot.manualOffset) ? snapshot.manualOffset : [0, 0, 0];
  parts.push(`수동 X${signedMeters(manual[0])} Y${signedMeters(manual[1])} Z${signedMeters(manual[2])}m`);
  return `기준점 진단 — ${snapshot.statusLabel || "켜짐"} · ${parts.join(" · ")}`;
}

/** 관리 콘솔 상단 요약 — 지금 몇 개의 구역·개체·선이 있는지 한 줄로 (기술자 진단용) */
export function adminConsoleSummaryLine(state = {}) {
  return state.consoleSummary || consoleSummary({
    zones: Number(state.zoneCount) || 0,
    entities: Number(state.entityCount) || 0,
    strokes: Number(state.strokeCount) || 0,
    modeLabel: platformModeLabel(state.platformMode || "admin"),
  });
}

// ===================== 0.31.0 — 반응의 이유·진단 리포트 =====================

/**
 * 뷰어 카드의 '방금 반응' 한 줄 — 탭해서 무엇이 일어났는지(또는 왜 안 일어났는지), 지금 근접·시선 반응 중인지.
 * focus: { reaction: { actionLabel, chainCount } | null, activeReason, triggerKind, triggerLabel, hasTrigger }
 */
export function describeViewerReaction(focus) {
  if (!focus) return "";
  const parts = [];
  if (focus.activeReason) parts.push(focus.activeReason);
  const reaction = focus.reaction || null;
  if (reaction) {
    if (reaction.actionLabel) {
      parts.push(
        `방금 탭 → ${reaction.actionLabel}${reaction.chainCount > 0 ? ` · 연쇄 ${reaction.chainCount}개 실행` : ""}`
      );
    } else if (reaction.chainCount > 0) {
      parts.push(`방금 탭 → 연쇄 ${reaction.chainCount}개 실행`);
    } else if (focus.triggerKind === "gaze") {
      parts.push("탭 반응 없음 — 화면 가운데로 1.2초 바라보면 반응합니다");
    } else if (focus.triggerKind === "proximity") {
      parts.push("탭 반응 없음 — 가까이 다가가면 반응합니다");
    } else if (focus.hasTrigger) {
      parts.push("지금은 탭 반응이 없습니다 — 잠시 뒤 다시 눌러 보세요");
    } else {
      parts.push("탭 반응 없음 — 보기 전용 콘텐츠입니다");
    }
  }
  if (parts.length === 0) {
    return focus.hasTrigger
      ? `탭하거나 ${focus.triggerLabel || "반응"}으로 깨어나요.`
      : "반응 없음 — 보기 전용 콘텐츠입니다.";
  }
  return parts.join(" · ");
}

/** 현장 기술자용 진단 리포트 한 줄 — 좌표·보정·개체 수·성능·지원 여부 */
export function buildDiagnosticsReport(input = {}) {
  const parts = [];
  if (input.version) parts.push(`v${input.version}${input.schema ? ` (schema ${input.schema})` : ""}`);
  if (input.platformMode) parts.push(input.platformMode);
  if (input.editMode) parts.push(`탭 ${input.editMode}`);
  parts.push(`구역 ${Number(input.zoneCount) || 0} · 개체 ${Number(input.entityCount) || 0} · 선 ${Number(input.strokeCount) || 0}`);
  if (input.anchorLabel) {
    const anchorBits = [input.anchorLabel];
    if (Number.isFinite(input.anchorAccuracyM)) anchorBits.push(`±${input.anchorAccuracyM.toFixed(1)}m`);
    if (Number.isFinite(input.anchorCorrectionMeters)) anchorBits.push(`보정 ${input.anchorCorrectionMeters.toFixed(2)}m`);
    parts.push(`기준점 ${anchorBits.join(" ")}`);
  }
  if (Number.isFinite(input.anchorScore)) parts.push(`앵커 신뢰도 ${Math.round(input.anchorScore)}/100${Number.isFinite(input.anchorDriftM) ? ` · 흔들림 ${input.anchorDriftM.toFixed(1)}m` : ""}`);
  if (input.perfLevel) parts.push(`성능 ${input.perfLevel === "ok" ? "여유" : input.perfLevel === "warn" ? "주의" : "초과"}${Number.isFinite(input.perfEstMB) ? ` ${input.perfEstMB.toFixed(1)}MB` : ""}${input.safeMode ? " · 세이프 모드" : ""}`);
  if (Number.isFinite(input.fps) && input.fps > 0) parts.push(`${Math.round(input.fps)}fps`);
  if (input.snapLabel) parts.push(input.snapLabel);
  if (typeof input.xrSupported === "boolean") parts.push(input.xrSupported ? "AR 지원" : "AR 미지원");
  if (input.saveState) parts.push(`저장 ${input.saveState}${input.revision ? ` r${input.revision}` : ""}`);
  return parts.join(" · ");
}
