// [MODULE] src/core/model-import.js — 3D 모델 파일 검증·해석 (three 비의존 순수 모듈)
//  0.23.0 — .glb / .gltf / .obj 를 받기 전에 형식·크기·내용을 확인하고, 장면에 담을 data URL 을 만든다.
//  브라우저에서 무거운 로더를 부르기 전에 여기서 걸러 사용자에게 이유를 정확히 알려 준다.

import { MODEL_CONFIG } from "../config.js";

const GLB_MAGIC = 0x46546c67; // 'glTF' (little endian)
const GLB_JSON_CHUNK = 0x4e4f534a; // 'JSON'

/** 파일 이름·MIME 으로 형식을 판별한다. 모르면 null */
export function detectModelFormat(name = "", mime = "") {
  const lower = String(name || "").toLowerCase();
  const type = String(mime || "").toLowerCase();
  for (const format of MODEL_CONFIG.formats) {
    for (const ext of format.ext) {
      if (lower.endsWith(ext)) return format.id;
    }
  }
  if (lower.endsWith(".glb") || type === "model/gltf-binary") return "glb";
  if (lower.endsWith(".gltf") || type === "model/gltf+json") return "gltf";
  if (lower.endsWith(".obj")) return "obj";
  return null;
}

/** 파일 이름·크기·MIME 만으로 하는 1차 검증 (읽기 전) — 0.27.0 부터는 큰 파일도 경량화를 위해 받아 본다 */
export function validateModelFileMeta({ name = "", size = 0, type = "" } = {}) {
  const format = detectModelFormat(name, type);
  if (!format) {
    return {
      ok: false,
      format: null,
      reason: "type",
      message: "지원하지 않는 형식입니다 — .glb / .gltf / .obj 파일을 올려 주세요.",
    };
  }
  const bytes = Number(size) || 0;
  if (bytes <= 0) {
    return { ok: false, format, reason: "empty", message: "빈 파일입니다 — 다른 파일을 골라 주세요." };
  }
  if (bytes > MODEL_CONFIG.maxSourceBytes) {
    return {
      ok: false,
      format,
      reason: "tooLarge",
      message: `모델이 너무 큽니다(${Math.round(bytes / 1024)}KB) — ${Math.round(
        MODEL_CONFIG.maxSourceBytes / 1000000
      )}MB 이하로 줄여 주세요(비슷한 크기라면 자동 경량화를 거칩니다).`,
      bytes,
    };
  }
  return { ok: true, format, reason: "", message: "", bytes, needsOptimize: bytes > MODEL_CONFIG.maxFileBytes };
}

/** ArrayBuffer/Uint8Array → data URL (btoa 없는 환경도 처리) */
export function bytesToDataUrl(mime, bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  let base64 = "";
  if (typeof btoa === "function") {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      binary += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    base64 = btoa(binary);
  } else if (typeof Buffer !== "undefined") {
    base64 = Buffer.from(u8).toString("base64");
  }
  return `data:${mime || "application/octet-stream"};base64,${base64}`;
}

/** data URL → Uint8Array */
export function dataUrlToBytes(dataUrl) {
  const text = String(dataUrl || "");
  const comma = text.indexOf(",");
  if (comma < 0) return new Uint8Array(0);
  const payload = text.slice(comma + 1);
  if (!/;base64/i.test(text.slice(0, comma))) {
    const decoded = decodeURIComponentSafe(payload);
    return new TextEncoder().encode(decoded);
  }
  if (typeof atob === "function") {
    const binary = atob(payload);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  }
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(payload, "base64");
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  return new Uint8Array(0);
}

/** data URL → UTF-8 문자열 */
export function dataUrlToText(dataUrl) {
  return new TextDecoder().decode(dataUrlToBytes(dataUrl));
}

function decodeURIComponentSafe(text) {
  try {
    return decodeURIComponent(text);
  } catch (_) {
    return text;
  }
}

/**
 * GLB 헤더·JSON 청크 확인.
 * 반환: { ok, reason, message, version, declaredLength, meshes, nodes }
 */
export function parseGlbHeader(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (u8.length < 20) {
    return { ok: false, reason: "short", message: "GLB 파일이 너무 짧습니다 — 다시 내보내 주세요." };
  }
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== GLB_MAGIC) {
    return { ok: false, reason: "magic", message: "GLB 서명이 아닙니다 — .glb 로 다시 내보내 주세요." };
  }
  const version = view.getUint32(4, true);
  const declaredLength = view.getUint32(8, true);
  if (version !== 2) {
    return { ok: false, reason: "version", message: `GLB 버전 ${version} 은 지원하지 않습니다(2만 지원).` };
  }
  if (declaredLength > u8.length + 16) {
    return { ok: false, reason: "truncated", message: "GLB 파일이 잘렸습니다 — 다시 내보내 주세요." };
  }
  const chunkLength = view.getUint32(12, true);
  const chunkType = view.getUint32(16, true);
  if (chunkType !== GLB_JSON_CHUNK || chunkLength <= 0 || 20 + chunkLength > u8.length) {
    return { ok: false, reason: "chunk", message: "GLB 안에 장면(JSON) 정보가 없습니다." };
  }
  const jsonBytes = u8.subarray(20, 20 + chunkLength);
  let json = null;
  try {
    json = JSON.parse(new TextDecoder().decode(jsonBytes).replace(/\u0000+$/g, "").trim());
  } catch (_) {
    return { ok: false, reason: "json", message: "GLB 안의 장면 정보를 읽지 못했습니다." };
  }
  const inspected = inspectGltfJson(json);
  return {
    ok: inspected.ok,
    reason: inspected.reason,
    message: inspected.message,
    version,
    declaredLength,
    meshes: inspected.meshes,
    nodes: inspected.nodes,
    json,
  };
}

/** glTF JSON 확인 — 메시가 있는지, 외부 파일을 참조하는지(자체 완결형만 허용) */
export function inspectGltfJson(raw) {
  let json = raw;
  if (typeof raw === "string") {
    try {
      json = JSON.parse(raw);
    } catch (_) {
      return { ok: false, reason: "json", message: "glTF JSON 을 읽지 못했습니다.", meshes: 0, nodes: 0 };
    }
  }
  if (!json || typeof json !== "object") {
    return { ok: false, reason: "json", message: "glTF JSON 이 비어 있습니다.", meshes: 0, nodes: 0 };
  }
  const meshes = Array.isArray(json.meshes) ? json.meshes.length : 0;
  const nodes = Array.isArray(json.nodes) ? json.nodes.length : 0;
  if (meshes === 0) {
    return { ok: false, reason: "noMesh", message: "모델 안에 메시(형상)가 없습니다.", meshes, nodes };
  }
  const external = [];
  for (const buffer of Array.isArray(json.buffers) ? json.buffers : []) {
    if (buffer && typeof buffer.uri === "string" && !buffer.uri.startsWith("data:")) external.push(buffer.uri);
  }
  for (const image of Array.isArray(json.images) ? json.images : []) {
    if (image && typeof image.uri === "string" && !image.uri.startsWith("data:")) external.push(image.uri);
  }
  if (external.length > 0) {
    return {
      ok: false,
      reason: "external",
      message: "외부 .bin/텍스처를 참조하는 glTF 는 아직 지원하지 않습니다 — [glTF Embedded] 나 .glb 로 내보내 주세요.",
      meshes,
      nodes,
      external,
    };
  }
  return { ok: true, reason: "", message: "", meshes, nodes };
}

/** OBJ 텍스트 확인 — 정점·면 개수. 재질(mtl)·텍스처 참조는 무시하고 형상만 쓴다 */
export function inspectObjText(text) {
  const source = String(text || "");
  if (!source.trim()) {
    return { ok: false, reason: "empty", message: "OBJ 내용이 비어 있습니다.", vertexCount: 0, faceCount: 0 };
  }
  let vertexCount = 0;
  let faceCount = 0;
  for (const line of source.split(/\r?\n/)) {
    if (line.startsWith("v ")) vertexCount += 1;
    else if (line.startsWith("f ")) faceCount += 1;
    if (vertexCount > 2000000) break;
  }
  if (vertexCount < 3) {
    return {
      ok: false,
      reason: "noVertex",
      message: "OBJ 안에 정점이 부족합니다 — 형상이 있는 파일인지 확인해 주세요.",
      vertexCount,
      faceCount,
    };
  }
  return { ok: true, reason: "", message: "", vertexCount, faceCount };
}

/**
 * 업로드한 모델의 내용을 검사한다(로더 없이). 반환은 항상 같은 모양.
 * { ok, format, reason, message, meshes, vertexCount, faceCount, byteLength }
 */
export function inspectModelBytes({ format, bytes = null, text = null } = {}) {
  const base = { ok: false, format, reason: "", message: "", meshes: 0, vertexCount: 0, faceCount: 0, byteLength: 0 };
  if (format === "glb") {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(0);
    const parsed = parseGlbHeader(u8);
    return {
      ...base,
      ok: parsed.ok,
      reason: parsed.reason || "",
      message: parsed.message || "",
      meshes: parsed.meshes || 0,
      byteLength: u8.length,
    };
  }
  if (format === "gltf") {
    const source = typeof text === "string" ? text : dataUrlToText(bytes || "");
    const inspected = inspectGltfJson(source);
    return {
      ...base,
      ok: inspected.ok,
      reason: inspected.reason || "",
      message: inspected.message || "",
      meshes: inspected.meshes || 0,
      byteLength: new TextEncoder().encode(source).length,
    };
  }
  if (format === "obj") {
    const source = typeof text === "string" ? text : dataUrlToText(bytes || "");
    const inspected = inspectObjText(source);
    return {
      ...base,
      ok: inspected.ok,
      reason: inspected.reason || "",
      message: inspected.message || "",
      vertexCount: inspected.vertexCount || 0,
      faceCount: inspected.faceCount || 0,
      byteLength: new TextEncoder().encode(source).length,
    };
  }
  return { ...base, reason: "type", message: "지원하지 않는 형식입니다." };
}

/**
 * 로드한 모델의 경계 상자(bounds)를 '단위 상자'로 맞추는 값.
 * bounds: { min:[x,y,z], max:[x,y,z] } — 반환: { scale, offset, size }
 * scale 은 가장 큰 변이 1이 되게 하고, offset 은 중심을 원점으로 옮긴다.
 */
export function normalizeModelBounds(bounds) {
  if (!bounds || !Array.isArray(bounds.min) || !Array.isArray(bounds.max)) {
    return { scale: 1, offset: [0, 0, 0], size: [1, 1, 1] };
  }
  const size = [bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]].map(
    (v) => (Number.isFinite(v) && Math.abs(v) > 1e-6 ? Math.abs(v) : 1e-6)
  );
  const longest = Math.max(size[0], size[1], size[2]);
  const scale = longest > 1e-6 ? 1 / longest : 1;
  const center = [
    (bounds.min[0] + bounds.max[0]) / 2,
    (bounds.min[1] + bounds.max[1]) / 2,
    (bounds.min[2] + bounds.max[2]) / 2,
  ];
  return {
    scale,
    offset: [-center[0] * scale, -center[1] * scale, -center[2] * scale],
    size: size.map((v) => v * scale),
  };
}
