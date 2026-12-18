// [MODULE] src/core/model-optimize.js — 모델 경량화 파이프라인 (three 비의존 순수 모듈)
//  0.27.0 — 승주 님 "모델 경량화" 요청. 큰 .obj/.gltf/.glb 를 받으면
//  - 버텍스 클러스터링으로 삼각형을 감면(decimation)하고,
//  - 내장 이미지/텍스처를 리사이즈·압축(브라우저 콜백 transcodeImage)한 뒤,
//  - 원본 vs 경량화 용량·삼각형 수를 비교해 보고한다.
//  최종 상한(1.5MB)을 넘으면 통과시키지 않는다.

import { MODEL_OPTIMIZE_CONFIG } from "../config.js";
import { parseGlbHeader, bytesToDataUrl, dataUrlToBytes, dataUrlToText } from "./model-import.js";

const COMPONENT_SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const GLB_MAGIC = 0x46546c67;
const GLB_JSON = 0x4e4f534a;
const GLB_BIN = 0x004e4942;
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;

function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}MB`;
  if (n >= 1000) return `${Math.round(n / 1000)}KB`;
  return `${Math.round(n)}B`;
}

function pct(before, after) {
  if (!before || before <= 0) return 0;
  return Math.round((1 - after / before) * 100);
}

/** GLB 바이트에서 JSON 과 BIN 청크를 꺼낸다 */
export function extractGlb(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (u8.length < 20) return null;
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) return null;
  const jsonLength = view.getUint32(12, true);
  const jsonType = view.getUint32(16, true);
  if (jsonType !== GLB_JSON || 20 + jsonLength > u8.length) return null;
  let json = null;
  try {
    json = JSON.parse(new TextDecoder().decode(u8.subarray(20, 20 + jsonLength)).replace(/\u0000+$/g, "").trim());
  } catch (_) {
    return null;
  }
  let bin = new Uint8Array(0);
  let offset = 20 + jsonLength;
  if (offset + 8 <= u8.length) {
    const binLength = view.getUint32(offset, true);
    const binType = view.getUint32(offset + 4, true);
    if (binType === GLB_BIN && offset + 8 + binLength <= u8.length) {
      bin = u8.subarray(offset + 8, offset + 8 + binLength);
    }
  }
  return { json, bin };
}

/** glTF JSON 의 첫 버퍼(data URI)를 바이트로 꺼낸다 */
export function extractGltfBuffer(json) {
  const uri = json && Array.isArray(json.buffers) && json.buffers[0] ? json.buffers[0].uri : null;
  if (typeof uri === "string" && uri.startsWith("data:")) return dataUrlToBytes(uri);
  return new Uint8Array(0);
}

function accessorCountForPrimitive(json, primitive) {
  const mode = primitive.mode === undefined ? 4 : primitive.mode; // 4 = TRIANGLES
  if (mode !== 4 && mode !== 5 && mode !== 6) return 0;
  const positionIndex = primitive.attributes ? primitive.attributes.POSITION : undefined;
  const position = positionIndex !== undefined && json.accessors ? json.accessors[positionIndex] : null;
  if (!position) return 0;
  let count = 0;
  if (primitive.indices !== undefined && json.accessors && json.accessors[primitive.indices]) {
    count = Math.floor(Number(json.accessors[primitive.indices].count) || 0);
  } else {
    count = Math.floor(Number(position.count) || 0);
  }
  if (mode === 5) return Math.floor(count / 3); // TRIANGLE_STRIP
  if (mode === 6) return Math.max(0, count - 2); // TRIANGLE_FAN
  return Math.floor(count / 3);
}

/** OBJ 텍스트 분석 — 정점·삼각형 수 */
export function analyzeObjText(text) {
  const source = String(text || "");
  let vertices = 0;
  let triangles = 0;
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("v ")) vertices += 1;
    else if (line.startsWith("f ")) {
      const parts = line.split(/\s+/).length - 1;
      if (parts >= 3) triangles += parts - 2;
    }
  }
  return { vertices, triangles, byteLength: new TextEncoder().encode(source).length };
}

/** glTF JSON(+BIN) 분석 — 정점·삼각형·내장 이미지 크기 */
export function analyzeGltf(json, bin = null) {
  const meshes = Array.isArray(json && json.meshes) ? json.meshes : [];
  let vertices = 0;
  let triangles = 0;
  let primitiveCount = 0;
  for (const mesh of meshes) {
    for (const primitive of Array.isArray(mesh.primitives) ? mesh.primitives : []) {
      primitiveCount += 1;
      triangles += accessorCountForPrimitive(json, primitive);
      const posIndex = primitive.attributes && primitive.attributes.POSITION;
      const acc = posIndex !== undefined && json.accessors ? json.accessors[posIndex] : null;
      vertices += acc ? Number(acc.count) || 0 : 0;
    }
  }
  let imageBytes = 0;
  let imageCount = 0;
  for (const image of Array.isArray(json && json.images) ? json.images : []) {
    imageCount += 1;
    if (image && image.bufferView !== undefined && json.bufferViews && json.bufferViews[image.bufferView]) {
      imageBytes += Number(json.bufferViews[image.bufferView].byteLength) || 0;
    } else if (image && typeof image.uri === "string" && image.uri.startsWith("data:")) {
      imageBytes += Math.round((image.uri.length * 3) / 4);
    }
  }
  return {
    vertices,
    triangles,
    meshes: meshes.length,
    primitives: primitiveCount,
    images: imageCount,
    imageBytes,
    byteLength: bin && bin.byteLength ? bin.byteLength : 0,
  };
}

/** 업로드한 모델의 기하·이미지 규모 분석 (형식별) */
export function analyzeModel({ format, bytes = null, text = null } = {}) {
  if (format === "obj") {
    const source = typeof text === "string" ? text : text === null && bytes ? new TextDecoder().decode(bytes) : "";
    const analyzed = analyzeObjText(source);
    return { format, ...analyzed, meshes: 1, primitives: 1, images: 0, imageBytes: 0 };
  }
  if (format === "glb") {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(0);
    const extracted = extractGlb(u8);
    if (!extracted) return { format, vertices: 0, triangles: 0, meshes: 0, primitives: 0, images: 0, imageBytes: 0, byteLength: u8.length };
    const analyzed = analyzeGltf(extracted.json, extracted.bin);
    return { format, ...analyzed, byteLength: u8.length };
  }
  if (format === "gltf") {
    const source = typeof text === "string" ? text : bytes ? dataUrlToText(bytes) : "";
    let json = null;
    try {
      json = JSON.parse(source);
    } catch (_) {
      json = null;
    }
    if (!json) return { format, vertices: 0, triangles: 0, meshes: 0, primitives: 0, images: 0, imageBytes: 0, byteLength: new TextEncoder().encode(source).length };
    const bin = extractGltfBuffer(json);
    const analyzed = analyzeGltf(json, bin);
    return { format, ...analyzed, byteLength: new TextEncoder().encode(source).length };
  }
  return { format, vertices: 0, triangles: 0, meshes: 0, primitives: 0, images: 0, imageBytes: 0, byteLength: 0 };
}

/** 경량화가 필요한지 — 용량이 상한을 넘거나, 삼각형이 너무 많거나, 내장 이미지가 큰 경우 */
export function shouldOptimizeModel(analysis, config = MODEL_OPTIMIZE_CONFIG, maxBytes = config.targetBytes) {
  if (!analysis) return false;
  if ((analysis.byteLength || 0) > maxBytes) return true;
  if ((analysis.triangles || 0) > config.targetTriangles) return true;
  if ((analysis.imageBytes || 0) > config.targetBytes * 0.45) return true;
  return false;
}

// ===================== OBJ 감면 (버텍스 클러스터링) =====================

/**
 * OBJ 텍스트를 버텍스 클러스터링으로 감면한다.
 * - 격자 셀 하나의 정점들을 대표점(평균 위치)으로 합치고, 삼각형이 사라진 면은 버린다.
 * - 목표 삼각형 수 이하가 되는 가장 촘촘한 격자를 고른다.
 * 반환: { text, vertices, triangles, bytes }
 */
export function optimizeObjText(text, options = {}) {
  const config = { ...MODEL_OPTIMIZE_CONFIG, ...options };
  const targetTriangles = Math.max(config.minTriangles, Number(options.targetTriangles) || config.targetTriangles);
  const lines = String(text || "").split(/\r?\n/);
  const verts = [];
  const faces = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith("v ")) {
      const parts = line.split(/\s+/);
      const x = Number(parts[1]);
      const y = Number(parts[2]);
      const z = Number(parts[3]);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) verts.push([x, y, z]);
    } else if (line.startsWith("f ")) {
      const parts = line.split(/\s+/).slice(1);
      const face = [];
      for (const token of parts) {
        const first = Number(String(token).split("/")[0]);
        if (!Number.isInteger(first) || first === 0) continue;
        face.push(first > 0 ? first - 1 : verts.length + first);
      }
      if (face.length >= 3) faces.push(face);
    }
  }
  if (verts.length < 3 || faces.length === 0) {
    return { text: String(text || ""), vertices: verts.length, triangles: 0, bytes: new TextEncoder().encode(String(text || "")).length };
  }
  // 삼각형으로 펼치기
  const triangles = [];
  for (const face of faces) {
    for (let i = 1; i + 1 < face.length; i += 1) triangles.push([face[0], face[i], face[i + 1]]);
  }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const v of verts) {
    for (let a = 0; a < 3; a += 1) {
      min[a] = Math.min(min[a], v[a]);
      max[a] = Math.max(max[a], v[a]);
    }
  }
  const extent = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
  const attempts = [config.clusterCellsPerAxis, 36, 28, 22, 16, 12, 8, 6, 4];
  let best = null;
  for (const cells of attempts) {
    const cellSize = extent / cells;
    const clusterOf = new Map();
    const reps = []; // { sum:[..], count, index }
    const vertexCluster = new Int32Array(verts.length).fill(-1);
    for (let i = 0; i < verts.length; i += 1) {
      const v = verts[i];
      const key = `${Math.floor((v[0] - min[0]) / cellSize)},${Math.floor((v[1] - min[1]) / cellSize)},${Math.floor((v[2] - min[2]) / cellSize)}`;
      let cluster = clusterOf.get(key);
      if (cluster === undefined) {
        cluster = reps.length;
        clusterOf.set(key, cluster);
        reps.push({ sum: [0, 0, 0], count: 0 });
      }
      reps[cluster].sum[0] += v[0];
      reps[cluster].sum[1] += v[1];
      reps[cluster].sum[2] += v[2];
      reps[cluster].count += 1;
      vertexCluster[i] = cluster;
    }
    const positions = reps.map((rep) => [rep.sum[0] / rep.count, rep.sum[1] / rep.count, rep.sum[2] / rep.count]);
    const seenTriangles = new Set();
    const newTriangles = [];
    for (const tri of triangles) {
      const a = vertexCluster[tri[0]];
      const b = vertexCluster[tri[1]];
      const c = vertexCluster[tri[2]];
      if (a < 0 || b < 0 || c < 0 || a === b || b === c || a === c) continue;
      const sorted = [a, b, c].sort((x, y) => x - y).join(",");
      if (seenTriangles.has(sorted)) continue;
      seenTriangles.add(sorted);
      newTriangles.push([a, b, c]);
    }
    const candidate = { cells, positions, triangles: newTriangles };
    // 목표 이하 중 가장 많은 삼각형(최고 품질)을 고른다. 목표를 넘으면 가장 가까운(가장 적은) 것을 남긴다
    if (candidate.triangles.length <= targetTriangles) {
      if (!best || best.triangles.length > targetTriangles || candidate.triangles.length > best.triangles.length) best = candidate;
    } else if (!best || (best.triangles.length > targetTriangles && candidate.triangles.length < best.triangles.length)) {
      best = candidate;
    }
  }
  if (!best) best = { positions: verts, triangles };
  const out = [];
  for (const p of best.positions) {
    out.push(`v ${p[0].toFixed(5)} ${p[1].toFixed(5)} ${p[2].toFixed(5)}`);
  }
  for (const t of best.triangles) {
    out.push(`f ${t[0] + 1} ${t[1] + 1} ${t[2] + 1}`);
  }
  const textOut = `${out.join("\n")}\n`;
  return {
    text: textOut,
    vertices: best.positions.length,
    triangles: best.triangles.length,
    bytes: new TextEncoder().encode(textOut).length,
  };
}

// ===================== glTF / GLB 감면 =====================

function readAccessorLayout(json, bufferIndex, accessorIndex) {
  const accessor = json.accessors ? json.accessors[accessorIndex] : null;
  if (!accessor) return null;
  const view = json.bufferViews ? json.bufferViews[accessor.bufferView] : null;
  if (!view) return null;
  const componentSize = COMPONENT_SIZE[accessor.componentType] || 4;
  const componentCount = TYPE_COUNT[accessor.type] || 1;
  const elementSize = componentSize * componentCount;
  const stride = Number(view.byteStride) || elementSize;
  const baseOffset = (Number(view.byteOffset) || 0) + (Number(accessor.byteOffset) || 0);
  return { accessor, view, componentSize, componentCount, elementSize, stride, baseOffset };
}

function readVec3Floats(layout, bin, count) {
  const out = new Float32Array(count * 3);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let i = 0; i < count; i += 1) {
    const offset = layout.baseOffset + i * layout.stride;
    out[i * 3] = view.getFloat32(offset, true);
    out[i * 3 + 1] = view.getFloat32(offset + 4, true);
    out[i * 3 + 2] = view.getFloat32(offset + 8, true);
  }
  return out;
}

function readIndexArray(json, bin, primitive, vertexCount) {
  const accessorIndex = primitive.indices;
  if (accessorIndex === undefined || accessorIndex === null) {
    const seq = new Uint32Array(vertexCount);
    for (let i = 0; i < vertexCount; i += 1) seq[i] = i;
    return seq;
  }
  const layout = readAccessorLayout(json, 0, accessorIndex);
  if (!layout) return null;
  const count = layout.accessor.count;
  const out = new Uint32Array(count);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let i = 0; i < count; i += 1) {
    const offset = layout.baseOffset + i * layout.stride;
    if (layout.accessor.componentType === 5125) out[i] = view.getUint32(offset, true);
    else if (layout.accessor.componentType === 5123) out[i] = view.getUint16(offset, true);
    else out[i] = view.getUint8(offset);
  }
  return out;
}

function readElementBytes(json, bin, accessorIndex, vertexIndex) {
  const layout = readAccessorLayout(json, 0, accessorIndex);
  if (!layout) return null;
  const offset = layout.baseOffset + vertexIndex * layout.stride;
  return { bytes: bin.subarray(offset, offset + layout.elementSize), layout };
}

function clusterIndices(positions, vertexCount, indices, cells, min, extent) {
  const cellSize = extent / cells;
  const clusterOf = new Map();
  const vertexCluster = new Int32Array(vertexCount).fill(-1);
  const reps = [];
  for (let i = 0; i < vertexCount; i += 1) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const key = `${Math.floor((x - min[0]) / cellSize)},${Math.floor((y - min[1]) / cellSize)},${Math.floor((z - min[2]) / cellSize)}`;
    let cluster = clusterOf.get(key);
    if (cluster === undefined) {
      cluster = reps.length;
      clusterOf.set(key, cluster);
      reps.push(i);
    }
    vertexCluster[i] = cluster;
  }
  const seen = new Set();
  const outIndices = [];
  const triangles = Math.floor(indices.length / 3);
  for (let t = 0; t < triangles; t += 1) {
    const a = vertexCluster[indices[t * 3]];
    const b = vertexCluster[indices[t * 3 + 1]];
    const c = vertexCluster[indices[t * 3 + 2]];
    if (a < 0 || b < 0 || c < 0 || a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((p, q) => p - q).join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    outIndices.push(a, b, c);
  }
  return { reps, indices: outIndices, triangleCount: outIndices.length / 3 };
}

/**
 * glTF JSON(+BIN)을 버텍스 클러스터링으로 감면한다.
 * - 모든 정점 속성(POSITION·NORMAL·TEXCOORD_0 …)을 대표 정점 기준으로 복사해 보존한다.
 * - 내장 이미지는 data URI 로 꺼내고, options.transcodeImage 가 있으면 리사이즈·압축한다.
 * - 애니메이션·스킨·모프 타깃은 버린다(경량화 우선).
 * 반환: { json, bin, report }
 */
export async function simplifyGltf(json, bin, options = {}) {
  const config = { ...MODEL_OPTIMIZE_CONFIG, ...options };
  const targetTriangles = Math.max(config.minTriangles, Number(options.targetTriangles) || config.targetTriangles);
  const next = JSON.parse(JSON.stringify(json));
  const oldBin = bin instanceof Uint8Array ? bin : new Uint8Array(0);
  const oldAccessors = Array.isArray(json.accessors) ? json.accessors : [];
  const newBufferViews = [];
  const newAccessors = [];
  const chunks = [];
  let byteLength = 0;
  const pushView = (bytes, target) => {
    const pad = (4 - (byteLength % 4)) % 4;
    if (pad > 0) {
      chunks.push(new Uint8Array(pad));
      byteLength += pad;
    }
    const offset = byteLength;
    chunks.push(bytes);
    byteLength += bytes.length;
    const view = { buffer: 0, byteOffset: offset, byteLength: bytes.length };
    if (target) view.target = target;
    newBufferViews.push(view);
    return newBufferViews.length - 1;
  };
  const addAccessor = (accessorSpec, bytes, target) => {
    const bufferView = pushView(bytes, target);
    newAccessors.push({ ...accessorSpec, bufferView });
    return newAccessors.length - 1;
  };

  let totalTriangles = 0;
  let totalVertices = 0;
  const meshes = Array.isArray(next.meshes) ? next.meshes : [];
  for (const mesh of meshes) {
    const primitives = Array.isArray(mesh.primitives) ? mesh.primitives : [];
    for (const primitive of primitives) {
      const attributes = primitive.attributes || {};
      const positionIndex = attributes.POSITION;
      if (positionIndex === undefined || !oldAccessors[positionIndex]) continue;
      const posLayout = readAccessorLayout(json, 0, positionIndex);
      if (!posLayout || posLayout.accessor.componentType !== 5126 || posLayout.accessor.type !== "VEC3") continue;
      const vertexCount = posLayout.accessor.count;
      const positions = readVec3Floats(posLayout, oldBin, vertexCount);
      const indices = readIndexArray(json, oldBin, primitive, vertexCount);
      if (!indices) continue;
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < vertexCount; i += 1) {
        for (let a = 0; a < 3; a += 1) {
          min[a] = Math.min(min[a], positions[i * 3 + a]);
          max[a] = Math.max(max[a], positions[i * 3 + a]);
        }
      }
      const extent = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
      const attempts = [config.clusterCellsPerAxis, 36, 28, 22, 16, 12, 8, 6, 4];
      let best = null;
      for (const cells of attempts) {
        const result = clusterIndices(positions, vertexCount, indices, cells, min, extent);
        if (result.triangleCount <= targetTriangles) {
          if (!best || best.triangleCount > targetTriangles || result.triangleCount > best.triangleCount) best = result;
        } else if (!best || (best.triangleCount > targetTriangles && result.triangleCount < best.triangleCount)) {
          best = result;
        }
      }
      if (!best) best = clusterIndices(positions, vertexCount, indices, 4, min, extent);
      const newVertexCount = best.reps.length;
      totalTriangles += best.triangleCount;
      totalVertices += newVertexCount;

      // 속성별 새 버퍼 만들기 — 대표 정점의 바이트를 복사
      const newAttributes = {};
      for (const [name, accessorIndex] of Object.entries(attributes)) {
        const layout = readAccessorLayout(json, 0, accessorIndex);
        if (!layout) continue;
        const bytes = new Uint8Array(newVertexCount * layout.elementSize);
        const src = oldBin;
        for (let i = 0; i < newVertexCount; i += 1) {
          const from = layout.baseOffset + best.reps[i] * layout.stride;
          bytes.set(src.subarray(from, from + layout.elementSize), i * layout.elementSize);
        }
        const spec = {
          componentType: layout.accessor.componentType,
          count: newVertexCount,
          type: layout.accessor.type,
        };
        if (layout.accessor.normalized) spec.normalized = true;
        if (layout.accessor.min && Array.isArray(layout.accessor.min)) spec.min = [...layout.accessor.min];
        if (layout.accessor.max && Array.isArray(layout.accessor.max)) spec.max = [...layout.accessor.max];
        // POSITION 의 min/max 는 새 정점 기준으로 다시 계산한다
        if (name === "POSITION") {
          const mins = [Infinity, Infinity, Infinity];
          const maxs = [-Infinity, -Infinity, -Infinity];
          for (let i = 0; i < newVertexCount; i += 1) {
            for (let a = 0; a < 3; a += 1) {
              const value = positions[best.reps[i] * 3 + a];
              mins[a] = Math.min(mins[a], value);
              maxs[a] = Math.max(maxs[a], value);
            }
          }
          spec.min = mins;
          spec.max = maxs;
          spec.componentType = 5126;
        }
        newAttributes[name] = addAccessor(spec, bytes, ARRAY_BUFFER);
      }
      const indexBytes = new Uint32Array(best.indices);
      const indexAccessor = addAccessor(
        { componentType: 5125, count: indexBytes.length, type: "SCALAR" },
        new Uint8Array(indexBytes.buffer),
        ELEMENT_ARRAY_BUFFER
      );
      primitive.attributes = newAttributes;
      primitive.indices = indexAccessor;
      delete primitive.targets;
      if (primitive.mode === undefined) primitive.mode = 4;
    }
  }

  // 내장 이미지 → data URI (+ 가능하면 리사이즈·압축)
  let texturesResized = 0;
  const images = Array.isArray(next.images) ? next.images : [];
  for (let i = 0; i < images.length; i += 1) {
    const image = images[i];
    if (!image) continue;
    let bytes = null;
    let mime = image.mimeType || "image/png";
    if (image.bufferView !== undefined && json.bufferViews && json.bufferViews[image.bufferView]) {
      const view = json.bufferViews[image.bufferView];
      const start = Number(view.byteOffset) || 0;
      const length = Number(view.byteLength) || 0;
      bytes = oldBin.subarray(start, start + length);
    } else if (typeof image.uri === "string" && image.uri.startsWith("data:")) {
      bytes = dataUrlToBytes(image.uri);
      const match = /^data:([^;,]+)/i.exec(image.uri);
      if (match) mime = match[1];
    }
    if (!bytes || bytes.length === 0) continue;
    let dataUrl = bytesToDataUrl(mime, bytes);
    delete image.bufferView;
    delete image.mimeType;
    if (typeof options.transcodeImage === "function") {
      try {
        const smaller = await options.transcodeImage(dataUrl, {
          mime,
          byteLength: bytes.length,
          maxDimension: config.maxTextureDimension,
          quality: config.textureJpegQuality,
        });
        if (smaller && typeof smaller === "string" && smaller.startsWith("data:") && smaller.length < dataUrl.length) {
          dataUrl = smaller;
          texturesResized += 1;
        }
      } catch (_) {}
    }
    image.uri = dataUrl;
  }

  // 버퍼·뷰·액세서리 교체
  const totalPad = (4 - (byteLength % 4)) % 4;
  if (totalPad > 0) {
    chunks.push(new Uint8Array(totalPad));
    byteLength += totalPad;
  }
  const newBin = new Uint8Array(byteLength);
  let cursor = 0;
  for (const chunk of chunks) {
    newBin.set(chunk, cursor);
    cursor += chunk.length;
  }
  next.bufferViews = newBufferViews;
  next.accessors = newAccessors;
  next.buffers = [{ byteLength: newBin.byteLength }];
  delete next.animations;
  delete next.skins;
  delete next.extensionsRequired;

  return {
    json: next,
    bin: newBin,
    report: {
      triangles: totalTriangles,
      vertices: totalVertices,
      texturesResized,
      images: images.length,
    },
  };
}

/** glTF JSON + BIN → GLB 바이트 */
export function assembleGlb(json, bin) {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const jsonLength = jsonBytes.length + jsonPad;
  const binBytes = bin instanceof Uint8Array ? bin : new Uint8Array(0);
  const binPad = (4 - (binBytes.length % 4)) % 4;
  const binLength = binBytes.length + binPad;
  const total = 12 + 8 + jsonLength + (binLength > 0 ? 8 + binLength : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, GLB_JSON, true);
  out.set(jsonBytes, 20);
  for (let i = 0; i < jsonPad; i += 1) out[20 + jsonBytes.length + i] = 0x20;
  if (binLength > 0) {
    const offset = 20 + jsonLength;
    view.setUint32(offset, binLength, true);
    view.setUint32(offset + 4, GLB_BIN, true);
    out.set(binBytes, offset + 8);
  }
  return out;
}

function gltfToDataUrl(json, bin) {
  const copy = JSON.parse(JSON.stringify(json));
  copy.buffers = [{ byteLength: bin.byteLength, uri: bytesToDataUrl("application/octet-stream", bin) }];
  const text = JSON.stringify(copy);
  return { text, dataUrl: bytesToDataUrl("model/gltf+json", new TextEncoder().encode(text)) };
}

/** 경량화 보고 한 줄 */
export function describeOptimizeReport(report) {
  if (!report) return "";
  const sizeText = `${fmtBytes(report.originalBytes)} → ${fmtBytes(report.optimizedBytes)}`;
  const triText = `${Number(report.originalTriangles || 0).toLocaleString("ko-KR")}△ → ${Number(report.optimizedTriangles || 0).toLocaleString("ko-KR")}△`;
  const bits = [`원본 ${sizeText}`, triText];
  if (report.texturesResized > 0) bits.push(`텍스처 ${report.texturesResized}장 압축`);
  const saved = pct(report.originalBytes, report.optimizedBytes);
  const triSaved = pct(report.originalTriangles, report.optimizedTriangles);
  if (saved > 0) bits.push(`용량 ${saved}% 감소`);
  if (triSaved > 0) bits.push(`삼각형 ${triSaved}% 감면`);
  return `모델 경량화 — ${bits.join(" · ")}`;
}

/**
 * 업로드 모델 경량화 오케스트레이터.
 * options: { targetTriangles, minTriangles, clusterCellsPerAxis, maxTextureDimension, textureJpegQuality, transcodeImage }
 * 반환: { ok, format, bytes | text, dataUrl, report }
 */
export async function optimizeModel({ format, bytes = null, text = null, options = {} } = {}) {
  const config = { ...MODEL_OPTIMIZE_CONFIG, ...options };
  const analysis = analyzeModel({ format, bytes, text });
  const reportBase = {
    originalBytes: analysis.byteLength || (bytes ? bytes.length : 0),
    originalTriangles: analysis.triangles || 0,
    originalVertices: analysis.vertices || 0,
    originalImages: analysis.images || 0,
    texturesResized: 0,
  };
  if (format === "obj") {
    const source = typeof text === "string" ? text : bytes ? new TextDecoder().decode(bytes) : "";
    const out = optimizeObjText(source, config);
    const report = {
      ...reportBase,
      optimizedBytes: out.bytes,
      optimizedTriangles: out.triangles,
      optimizedVertices: out.vertices,
    };
    report.message = describeOptimizeReport(report);
    return { ok: true, format, text: out.text, dataUrl: null, report };
  }
  if (format === "glb" || format === "gltf") {
    let json = null;
    let bin = null;
    if (format === "glb") {
      const extracted = extractGlb(bytes || new Uint8Array(0));
      if (!extracted) return { ok: false, reason: "glb", message: "GLB 를 읽지 못해 경량화하지 못했습니다." };
      json = extracted.json;
      bin = extracted.bin;
    } else {
      const source = typeof text === "string" ? text : bytes ? dataUrlToText(bytes) : "";
      try {
        json = JSON.parse(source);
      } catch (_) {
        return { ok: false, reason: "json", message: "glTF JSON 을 읽지 못해 경량화하지 못했습니다." };
      }
      bin = extractGltfBuffer(json);
    }
    const simplified = await simplifyGltf(json, bin, config);
    let outBytes = null;
    let outText = null;
    let dataUrl = null;
    if (format === "glb") {
      outBytes = assembleGlb(simplified.json, simplified.bin);
      dataUrl = bytesToDataUrl("model/gltf-binary", outBytes);
    } else {
      const converted = gltfToDataUrl(simplified.json, simplified.bin);
      outText = converted.text;
      dataUrl = converted.dataUrl;
      outBytes = new TextEncoder().encode(outText);
    }
    const report = {
      ...reportBase,
      optimizedBytes: outBytes.length,
      optimizedTriangles: simplified.report.triangles,
      optimizedVertices: simplified.report.vertices,
      texturesResized: simplified.report.texturesResized,
    };
    report.message = describeOptimizeReport(report);
    return { ok: true, format, bytes: outBytes, text: outText, dataUrl, report };
  }
  return { ok: false, reason: "type", message: "지원하지 않는 형식입니다." };
}

export { fmtBytes };
