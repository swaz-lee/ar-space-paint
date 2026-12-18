// [MODULE] src/render/model-loader.js — 3D 모델(GLB·glTF·OBJ·프리셋) → three 객체 (브라우저 전용, 지연 로딩)
//  0.23.0 — 무거운 로더(GLTFLoader/OBJLoader)는 모델을 처음 쓸 때만 동적으로 불러온다.
//  로드에 실패하면(네트워크·헤드리스) 자리표시 상자를 유지해 앱이 멈추지 않게 한다.
//  결과물은 항상 '단위 상자'(가장 긴 변 = 1, 원점 중심)로 정규화해 개체 size 로 바로 쓸 수 있다.

import { getPresetParts } from "../core/model-presets.js";
import { dataUrlToBytes, dataUrlToText, normalizeModelBounds } from "../core/model-import.js";

const objectCache = new Map(); // key → THREE.Object3D (복제해서 쓴다)
const loadingKeys = new Set();

function cacheKey(model) {
  if (!model) return "none";
  if (model.format === "preset") return `preset:${model.presetId}`;
  return `${model.format}:${model.id}:${String(model.dataUrl || "").length}:${model.byteLength || 0}`;
}

function toRendererSafeMaterial(material, { fallbackColor = 0x9fb4c9 } = {}) {
  if (!material) return null;
  const copy = Array.isArray(material) ? material.map((m) => m.clone()) : material.clone();
  const apply = (mat) => {
    if (!mat) return;
    // 저장·공유한 모델은 조명이 없어도 보이게 약간의 발광을 준다
    if (mat.emissive && typeof mat.emissive.setHex === "function") mat.emissive.setHex(0x0a0f18);
    mat.side = mat.side;
    if (mat.color && (!mat.map || mat.opacity === 0)) {
      // 텍스처가 없는 재질이 새까맣게 보이지 않게
      if (mat.color.r + mat.color.g + mat.color.b < 0.02) mat.color.setHex(fallbackColor);
    }
    mat.needsUpdate = true;
  };
  if (Array.isArray(copy)) copy.forEach(apply);
  else apply(copy);
  return copy;
}

/** 프리셋 부품을 three 도형으로 만든다 */
export function buildPresetObject(presetId, THREE, { fallbackColor = 0x9fb4c9 } = {}) {
  const parts = getPresetParts(presetId);
  if (!THREE || parts.length === 0) return null;
  const group = new THREE.Group();
  group.name = `preset_${presetId}`;
  for (const part of parts) {
    let geometry;
    const [a, b, c] = part.size;
    if (part.shape === "cyl" || part.shape === "cylinder") geometry = new THREE.CylinderGeometry(a / 2, b / 2, c, 20);
    else if (part.shape === "cone") geometry = new THREE.ConeGeometry(a / 2, c, 20);
    else if (part.shape === "sphere") geometry = new THREE.SphereGeometry(a / 2, 20, 14);
    else geometry = new THREE.BoxGeometry(a, b, c);
    const material = new THREE.MeshStandardMaterial({
      color: part.color || fallbackColor,
      roughness: 0.5,
      metalness: 0.15,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(part.pos[0], part.pos[1], part.pos[2]);
    if (part.rotateZ) mesh.rotation.z = part.rotateZ;
    mesh.userData.objectKind = "entity-part";
    group.add(mesh);
  }
  return group;
}

/** 로드한 객체를 단위 상자로 정규화한 래퍼 그룹으로 만든다 */
export function normalizeObjectToUnitBox(object, THREE) {
  if (!object || !THREE) return null;
  const wrapper = new THREE.Group();
  const inner = object.clone ? object.clone(true) : object;
  // 0.27.0 — 감면(decimation) 과정에서 노멀을 잃은 메시는 노멀을 다시 계산해 음영이 깨지지 않게 한다
  try {
    inner.traverse((node) => {
      if (node && node.isMesh && node.geometry && typeof node.geometry.computeVertexNormals === "function") {
        const attributes = node.geometry.attributes;
        if (attributes && attributes.position && !attributes.normal) node.geometry.computeVertexNormals();
      }
    });
  } catch (_) {}
  wrapper.add(inner);
  let box = null;
  try {
    box = new THREE.Box3().setFromObject(inner);
  } catch (_) {
    box = null;
  }
  if (box && !box.isEmpty()) {
    const bounds = {
      min: [box.min.x, box.min.y, box.min.z],
      max: [box.max.x, box.max.y, box.max.z],
    };
    const norm = normalizeModelBounds(bounds);
    inner.scale.multiplyScalar(norm.scale);
    inner.position.x += norm.offset[0];
    inner.position.y += norm.offset[1];
    inner.position.z += norm.offset[2];
  }
  wrapper.name = "modelUnit";
  return wrapper;
}

function makePlaceholder(THREE, color = 0x9fb4c9) {
  if (!THREE) return null;
  const group = new THREE.Group();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, transparent: true, opacity: 0.35 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "modelPlaceholder";
  group.add(mesh);
  try {
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry),
      new THREE.LineBasicMaterial({ color: 0x5ce1e6, transparent: true, opacity: 0.85 })
    );
    group.add(edges);
  } catch (_) {}
  return group;
}

/**
 * 모델 객체를 준비한다(비동기 로더). cache 에 완성본이 있으면 즉시 clone 을 돌려준다.
 * 반환: { object, ready } — ready=false 면 object 는 자리표시이고, 로드가 끝나면 onReady(object) 를 부른다.
 */
export function getModelObject(model, THREE, onReady = null) {
  if (!model || !THREE) return { object: makePlaceholder(THREE), ready: false };
  const key = cacheKey(model);

  if (objectCache.has(key)) {
    return { object: objectCache.get(key).clone(true), ready: true };
  }

  if (model.format === "preset") {
    const built = buildPresetObject(model.presetId, THREE);
    const unit = normalizeObjectToUnitBox(built, THREE);
    if (unit) {
      objectCache.set(key, unit);
      return { object: unit.clone(true), ready: true };
    }
    return { object: makePlaceholder(THREE), ready: false };
  }

  if (loadingKeys.has(key)) {
    return { object: makePlaceholder(THREE), ready: false };
  }
  loadingKeys.add(key);

  const finish = (object) => {
    loadingKeys.delete(key);
    const unit = object ? normalizeObjectToUnitBox(object, THREE) : null;
    if (!unit) {
      if (typeof onReady === "function") onReady(null);
      return;
    }
    objectCache.set(key, unit);
    if (typeof onReady === "function") onReady(unit.clone(true));
  };

  loadWithThree(model, THREE)
    .then((object) => finish(object))
    .catch(() => finish(null));

  return { object: makePlaceholder(THREE), ready: false };
}

async function loadWithThree(model, THREE) {
  if (model.format === "glb") {
    const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
    const loader = new GLTFLoader();
    const bytes = dataUrlToBytes(model.dataUrl);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return new Promise((resolve, reject) => {
      loader.parse(buffer, "", (gltf) => resolve(gltf.scene || gltf.scenes?.[0] || null), reject);
    });
  }
  if (model.format === "gltf") {
    const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
    const loader = new GLTFLoader();
    const json = dataUrlToText(model.dataUrl);
    return new Promise((resolve, reject) => {
      loader.parse(json, "", (gltf) => resolve(gltf.scene || gltf.scenes?.[0] || null), reject);
    });
  }
  if (model.format === "obj") {
    const { OBJLoader } = await import("three/addons/loaders/OBJLoader.js");
    const loader = new OBJLoader();
    const text = dataUrlToText(model.dataUrl);
    const object = loader.parse(text);
    if (!object) return null;
    object.traverse((node) => {
      if (node.isMesh) node.material = toRendererSafeMaterial(node.material) || node.material;
    });
    return object;
  }
  return null;
}

/** 테스트·재로드용 캐시 비우기 */
export function clearModelCache() {
  objectCache.clear();
  loadingKeys.clear();
}
