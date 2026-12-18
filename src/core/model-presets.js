// [MODULE] src/core/model-presets.js — 파일 없이 바로 써 보는 샘플 3D 모델 정의 (three 비의존)
//  0.23.0 — 승주 님이 파일을 준비하지 않아도 [로켓]/[의자]/[이정표] 를 눌러 3D 편집을 체험할 수 있게 한다.
//  각 부품은 단순 도형(상자·원기둥·원뿔·구)의 크기·위치·색만 담는다 — 렌더가 three 로 만든다.

export const MODEL_PRESET_PARTS = {
  rocket: [
    { shape: "cylinder", size: [0.3, 0.3, 1.1], pos: [0, 0.55, 0], color: 0xe8eef7 },
    { shape: "cone", size: [0.3, 0.3, 0.42], pos: [0, 1.31, 0], color: 0xff5a5f },
    { shape: "box", size: [0.06, 0.42, 0.3], pos: [0.24, 0.3, 0], color: 0x5ce1e6 },
    { shape: "box", size: [0.06, 0.42, 0.3], pos: [-0.24, 0.3, 0], color: 0x5ce1e6 },
    { shape: "box", size: [0.3, 0.42, 0.06], pos: [0, 0.3, 0.24], color: 0x5ce1e6 },
    { shape: "sphere", size: [0.16, 0.16, 0.16], pos: [0, 0.86, 0.19], color: 0x38bdf8 },
  ],
  chair: [
    { shape: "box", size: [0.5, 0.07, 0.5], pos: [0, 0.44, 0], color: 0xffb703 },
    { shape: "box", size: [0.5, 0.46, 0.07], pos: [0, 0.7, -0.22], color: 0xffb703 },
    { shape: "box", size: [0.06, 0.42, 0.06], pos: [0.21, 0.21, 0.21], color: 0x9fb4c9 },
    { shape: "box", size: [0.06, 0.42, 0.06], pos: [-0.21, 0.21, 0.21], color: 0x9fb4c9 },
    { shape: "box", size: [0.06, 0.42, 0.06], pos: [0.21, 0.21, -0.21], color: 0x9fb4c9 },
    { shape: "box", size: [0.06, 0.42, 0.06], pos: [-0.21, 0.21, -0.21], color: 0x9fb4c9 },
  ],
  sign: [
    { shape: "cylinder", size: [0.05, 0.05, 1.1], pos: [0, 0.55, 0], color: 0x9fb4c9 },
    { shape: "box", size: [0.62, 0.34, 0.06], pos: [0, 1.08, 0], color: 0x38bdf8 },
    { shape: "box", size: [0.5, 0.24, 0.02], pos: [0, 1.08, 0.04], color: 0x0b1220 },
    { shape: "cone", size: [0.14, 0.14, 0.22], pos: [0.36, 1.08, 0.02], color: 0x7cf29c, rotateZ: -Math.PI / 2 },
  ],
};

/** 프리셋 id 의 부품 목록을 돌려준다(없으면 빈 배열) */
export function getPresetParts(presetId) {
  const parts = MODEL_PRESET_PARTS[presetId];
  return Array.isArray(parts) ? parts.map((part) => ({ ...part })) : [];
}

/** 프리셋 부품들의 대략적인 경계(min/max) — 정규화 전 크기 확인·테스트용 */
export function presetBounds(presetId) {
  const parts = getPresetParts(presetId);
  if (parts.length === 0) return null;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    const half = [part.size[0] / 2, part.size[1] / 2, part.size[2] / 2];
    // 원뿔·구는 회전에 따라 달라지지만, 놓을 때 쓰는 근사값으로 충분하다
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], part.pos[axis] - half[axis]);
      max[axis] = Math.max(max[axis], part.pos[axis] + half[axis]);
    }
  }
  return { min, max };
}
