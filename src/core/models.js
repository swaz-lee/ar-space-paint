// [MODULE] src/core/models.js — 3D 모델 자산(GLB·glTF·OBJ·프리셋) 정규화·검증·조회 (three 비의존 순수 모듈)
//  0.23.0 — 외부 3D 툴에서 만든 모델을 장면 models[] 에 담고 개체(modelId)가 참조한다.
//  - data:application/octet-stream · model/gltf-binary · model/gltf+json · text/plain 만 허용
//  - 길이 상한(maxDataUrlLength)을 넘으면 버린다(자동 저장·공유 링크 보호)

import { MODEL_CONFIG } from "../config.js";

const DATA_URL_RE = /^data:([a-z0-9.+/-]+)(;[a-zA-Z0-9=_.-]+)*,/i;
const VALID_FORMATS = ["glb", "gltf", "obj", "preset"];

function clampNumber(value, low, high, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(high, Math.max(low, n));
}

/** data URL 접두에서 MIME 을 읽는다 */
export function mimeFromModelDataUrl(dataUrl) {
  const match = DATA_URL_RE.exec(String(dataUrl || ""));
  return match ? match[1].toLowerCase() : null;
}

/** 프리셋 id 가 실제 존재하는지 — 렌더가 프리셋을 만들 수 있는지 판단한다 */
export function isModelPresetId(presetId) {
  return MODEL_CONFIG.presets.some((preset) => preset.id === presetId);
}

function normalizeOptimization(raw) {
  if (!raw || typeof raw !== "object") return null;
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : 0);
  return {
    originalBytes: num(raw.originalBytes),
    optimizedBytes: num(raw.optimizedBytes),
    originalTriangles: num(raw.originalTriangles),
    optimizedTriangles: num(raw.optimizedTriangles),
    texturesResized: num(raw.texturesResized),
  };
}

/**
 * 모델 하나 검증 — 잘못된 값은 null(버린다).
 * 반환: { id, name, format, source, dataUrl, byteLength, presetId, optimization }
 */
export function normalizeModel(raw, { index = 0 } = {}) {
  if (!raw || typeof raw !== "object") return null;
  const format = VALID_FORMATS.includes(raw.format) ? raw.format : null;
  if (!format) return null;

  let id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 32) : `m_${index + 1}`;
  id = id.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!id) id = `m_${index + 1}`;
  const name =
    typeof raw.name === "string" && raw.name.trim()
      ? raw.name.trim().slice(0, MODEL_CONFIG.nameMaxLength)
      : `모델 ${index + 1}`;

  if (format === "preset") {
    const presetId = typeof raw.presetId === "string" ? raw.presetId : "";
    if (!isModelPresetId(presetId)) return null;
    const preset = MODEL_CONFIG.presets.find((item) => item.id === presetId);
    return {
      id,
      name: name || preset.name,
      format: "preset",
      source: "preset",
      dataUrl: "",
      byteLength: 0,
      presetId,
      optimization: null,
    };
  }

  const dataUrl = typeof raw.dataUrl === "string" ? raw.dataUrl.trim() : "";
  if (!dataUrl || !dataUrl.startsWith("data:")) return null;
  if (dataUrl.length > MODEL_CONFIG.maxDataUrlLength) return null;
  const mime = mimeFromModelDataUrl(dataUrl) || "application/octet-stream";
  const byteLength = Math.max(0, Math.round(Number(raw.byteLength) || 0));
  if (byteLength > MODEL_CONFIG.maxFileBytes) return null;
  return {
    id,
    name,
    format,
    source: "upload",
    dataUrl,
    byteLength,
    presetId: null,
    mime,
    optimization: normalizeOptimization(raw.optimization),
  };
}

/** 모델 목록 검증 — 상한을 넘으면 자르고, 잘못된 항목은 경고를 남기고 버린다 */
export function normalizeModels(rawList, warnings = null) {
  const models = [];
  if (!Array.isArray(rawList)) return models;
  if (rawList.length > MODEL_CONFIG.MAX_COUNT && warnings) {
    warnings.push(`3D 모델이 너무 많아 앞의 ${MODEL_CONFIG.MAX_COUNT}개만 불러왔습니다.`);
  }
  const seen = new Set();
  rawList.slice(0, MODEL_CONFIG.MAX_COUNT).forEach((raw, index) => {
    const model = normalizeModel(raw, { index });
    if (!model) {
      if (warnings) warnings.push(`3D 모델(${index + 1})을 해석하지 못해 건너뛰었습니다.`);
      return;
    }
    let id = model.id;
    let suffix = 1;
    while (seen.has(id)) {
      suffix += 1;
      id = `${model.id}_${suffix}`;
    }
    seen.add(id);
    models.push({ ...model, id });
  });
  return models;
}

export function findModel(models, id) {
  if (!Array.isArray(models) || !id) return null;
  return models.find((model) => model && model.id === id) || null;
}

/** 같은 id 가 있으면 교체, 없으면 뒤에 붙인다 — 상한 초과 시 가장 오래된 것부터 밀어낸다 */
export function upsertModel(models, model) {
  const list = Array.isArray(models) ? [...models] : [];
  const normalized = normalizeModel(model, { index: list.length });
  if (!normalized) return list;
  const existing = list.findIndex((item) => item && item.id === normalized.id);
  if (existing >= 0) {
    list[existing] = normalized;
    return list;
  }
  list.push(normalized);
  while (list.length > MODEL_CONFIG.MAX_COUNT) list.shift();
  return list;
}

/** 새 모델 id — 기존 id 와 겹치지 않게 */
export function nextModelId(models, prefix = "m") {
  const used = new Set((models || []).map((model) => model && model.id));
  let n = 1;
  while (used.has(`${prefix}_${n}`)) n += 1;
  return `${prefix}_${n}`;
}

/** 장면에 담긴 모델 데이터의 대략적인 크기(바이트) — 자동 저장 한계 안내에 쓴다 */
export function estimateModelsBytes(models) {
  return (Array.isArray(models) ? models : []).reduce((sum, model) => {
    if (!model) return sum;
    if (model.format === "preset") return sum + 64;
    return sum + Math.round(String(model.dataUrl || "").length * 0.75);
  }, 0);
}

/** HUD 한 줄 요약 */
export function describeModels(models) {
  const list = Array.isArray(models) ? models.filter(Boolean) : [];
  if (list.length === 0) return "3D 모델 0개 — [모델 올리기] 또는 샘플 프리셋으로 시작하세요";
  const names = list.slice(0, 3).map((model) => model.name).join(", ");
  return `3D 모델 ${list.length}개 · ${names}${list.length > 3 ? " …" : ""}`;
}
