// [MODULE] src/core/qr.js — QR 코드 인코더 (바이트 모드, 오류정정 L, 버전 1~20) — 외부 라이브러리 없이 순수 계산
//  0.17.0 — 폰으로 바로 스캔해 같은 장면을 열 수 있게 URL 을 QR 로 그린다.
//  출력: { version, size, modules(행 우선 Uint8Array), mask } — modules[row*size+col] === 1 이면 검은 칸.

const ECC_L = [
  null,
  { ec: 7, blocks: [[1, 19]] },
  { ec: 10, blocks: [[1, 34]] },
  { ec: 15, blocks: [[1, 55]] },
  { ec: 20, blocks: [[1, 80]] },
  { ec: 26, blocks: [[1, 108]] },
  { ec: 18, blocks: [[2, 68]] },
  { ec: 20, blocks: [[2, 78]] },
  { ec: 24, blocks: [[2, 97]] },
  { ec: 30, blocks: [[2, 116]] },
  { ec: 18, blocks: [[2, 68], [2, 69]] },
  { ec: 20, blocks: [[4, 81]] },
  { ec: 24, blocks: [[2, 92], [2, 93]] },
  { ec: 26, blocks: [[4, 107]] },
  { ec: 30, blocks: [[3, 115], [1, 116]] },
  { ec: 22, blocks: [[5, 87], [1, 88]] },
  { ec: 24, blocks: [[5, 98], [1, 99]] },
  { ec: 28, blocks: [[1, 107], [5, 108]] },
  { ec: 30, blocks: [[5, 120], [1, 121]] },
  { ec: 28, blocks: [[3, 113], [4, 114]] },
  { ec: 28, blocks: [[3, 107], [5, 108]] },
];

const ALIGN = [
  null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
  [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78],
  [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90],
];

// ---------- GF(256) ----------
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(function initGalois() {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

/** n 개 오류정정 코드워드를 만드는 생성 다항식 (최고차항 1) */
export function rsGenerator(n) {
  let poly = [1];
  for (let i = 0; i < n; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

/** 리드-솔로몬 오류정정 코드워드 */
export function rsEncode(data, ecLen) {
  const gen = rsGenerator(ecLen);
  const buffer = new Uint8Array(data.length + ecLen);
  buffer.set(data, 0);
  for (let i = 0; i < data.length; i += 1) {
    const factor = buffer[i];
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j += 1) {
      buffer[i + j] ^= gfMul(gen[j], factor);
    }
  }
  return buffer.slice(data.length);
}

/** 오류정정 코드워드 검사(신드롬 0) — 테스트·검증용 */
export function rsSyndromesZero(codewords) {
  for (let i = 0; i < 16; i += 1) {
    let sum = 0;
    const a = EXP[i];
    for (const cw of codewords) sum = gfMul(sum, a) ^ cw;
    if (sum !== 0) return false;
  }
  return true;
}

function dataCapacityBytes(version) {
  const spec = ECC_L[version];
  return spec.blocks.reduce((sum, [count, len]) => sum + count * len, 0);
}

function countBitsFor(version) {
  return version <= 9 ? 8 : 16;
}

/** 바이트 데이터를 코드워드들로 (모드·길이·터미네이터·패딩 포함) */
export function makeDataCodewords(bytes, version) {
  const capacity = dataCapacityBytes(version);
  const bits = [];
  const push = (value, length) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, countBitsFor(version));
  for (const b of bytes) push(b, 8);
  const totalBits = capacity * 8;
  const terminator = Math.min(4, totalBits - bits.length);
  for (let i = 0; i < terminator; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const bytesOut = [];
  for (let i = 0; i < bits.length; i += 8) {
    let value = 0;
    for (let j = 0; j < 8; j += 1) value = (value << 1) | bits[i + j];
    bytesOut.push(value);
  }
  let padToggle = true;
  while (bytesOut.length < capacity) {
    bytesOut.push(padToggle ? 0xec : 0x11);
    padToggle = !padToggle;
  }
  return bytesOut;
}

/** 버전 선택 — 주어진 바이트가 들어가는 가장 작은 버전 (없으면 null) */
export function pickVersion(byteLength, maxVersion = 20) {
  for (let v = 1; v <= Math.min(20, maxVersion); v += 1) {
    const capacity = dataCapacityBytes(v) * 8;
    const needed = 4 + countBitsFor(v) + byteLength * 8;
    if (needed <= capacity) return v;
  }
  return null;
}

/** 데이터 → 블록 분할·ECC·인터리브 코드워드 */
export function buildCodewords(bytes, version) {
  const spec = ECC_L[version];
  const data = makeDataCodewords(bytes, version);
  const blocks = [];
  let offset = 0;
  for (const [count, len] of spec.blocks) {
    for (let i = 0; i < count; i += 1) {
      const chunk = data.slice(offset, offset + len);
      offset += len;
      blocks.push({ data: chunk, ec: rsEncode(chunk, spec.ec) });
    }
  }
  const out = [];
  const maxLen = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxLen; i += 1) {
    for (const block of blocks) if (i < block.data.length) out.push(block.data[i]);
  }
  for (let i = 0; i < spec.ec; i += 1) {
    for (const block of blocks) out.push(block.ec[i]);
  }
  return out;
}

// ---------- 행렬 ----------
function makeMatrix(size) {
  return {
    size,
    modules: new Uint8Array(size * size),
    reserved: new Uint8Array(size * size),
  };
}

function setModule(m, row, col, dark, reserve = true) {
  if (row < 0 || col < 0 || row >= m.size || col >= m.size) return;
  const i = row * m.size + col;
  if (reserve) m.reserved[i] = 1;
  m.modules[i] = dark ? 1 : 0;
}

function drawFunctionPatterns(m, version) {
  const size = m.size;
  for (let i = 0; i < size; i += 1) {
    setModule(m, 6, i, i % 2 === 0);
    setModule(m, i, 6, i % 2 === 0);
  }
  const finder = (row, col) => {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setModule(m, row + dy, col + dx, dist !== 2 && dist !== 4);
      }
    }
  };
  finder(3, 3);
  finder(3, size - 4);
  finder(size - 4, 3);

  const positions = ALIGN[version] || [];
  for (const row of positions) {
    for (const col of positions) {
      if ((row === 6 && col === 6) || (row === 6 && col === size - 7) || (row === size - 7 && col === 6)) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          setModule(m, row + dy, col + dx, dist !== 1);
        }
      }
    }
  }

  // 형식 정보 자리(값은 마스크 확정 뒤 채운다)
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setModule(m, 8, i, false);
      setModule(m, i, 8, false);
    }
  }
  setModule(m, 8, 8, false);
  setModule(m, 8, size - 8, true); // dark module
  for (let i = 0; i < 8; i += 1) setModule(m, 8, size - 1 - i, false);
  for (let i = 0; i < 7; i += 1) setModule(m, size - 7 + i, 8, false);

  // 버전 정보(7 이상)
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i += 1) {
      const bit = (bits >> i) & 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setModule(m, b, a, bit === 1);
      setModule(m, a, b, bit === 1);
    }
  }
}

function formatBits(mask) {
  const data = (1 << 3) | mask; // ECC L = 01
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  return bits;
}

function drawFormat(m, mask) {
  const size = m.size;
  const bits = formatBits(mask);
  const bit = (i) => ((bits >> i) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) setModule(m, i, 8, bit(i));
  setModule(m, 7, 8, bit(6));
  setModule(m, 8, 8, bit(7));
  setModule(m, 8, 7, bit(8));
  for (let i = 9; i < 15; i += 1) setModule(m, 8, 14 - i, bit(i));
  for (let i = 0; i < 8; i += 1) setModule(m, 8, size - 1 - i, bit(i));
  for (let i = 8; i < 15; i += 1) setModule(m, size - 15 + i, 8, bit(i));
  setModule(m, size - 8, 8, true);
}

function drawData(m, codewords) {
  const size = m.size;
  const bits = [];
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i -= 1) bits.push((cw >> i) & 1);
  }
  let index = 0;
  let row = size - 1;
  let direction = -1;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (;;) {
      for (let c = 0; c < 2; c += 1) {
        const cc = col - c;
        if (m.reserved[row * size + cc]) continue;
        const value = index < bits.length ? bits[index] : 0;
        m.modules[row * size + cc] = value;
        index += 1;
      }
      row += direction;
      if (row < 0 || row >= size) {
        row -= direction;
        direction = -direction;
        break;
      }
    }
  }
}

function maskBit(mask, row, col) {
  switch (mask) {
    case 0: return (row + col) % 2 === 0;
    case 1: return row % 2 === 0;
    case 2: return col % 3 === 0;
    case 3: return (row + col) % 3 === 0;
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default: return false;
  }
}

function applyMask(m, mask) {
  const out = new Uint8Array(m.modules);
  for (let row = 0; row < m.size; row += 1) {
    for (let col = 0; col < m.size; col += 1) {
      if (m.reserved[row * m.size + col]) continue;
      if (maskBit(mask, row, col)) out[row * m.size + col] ^= 1;
    }
  }
  return out;
}

/** 마스크 패널티 — 어두운/밝은 덩어리·줄무늬·찾기패턴 유사도를 줄인다 */
export function penalty(modules, size) {
  let score = 0;
  const get = (r, c) => modules[r * size + c];
  for (let r = 0; r < size; r += 1) {
    let runColor = get(r, 0);
    let runLength = 1;
    for (let c = 1; c < size; c += 1) {
      if (get(r, c) === runColor) runLength += 1;
      else {
        if (runLength >= 5) score += 3 + (runLength - 5);
        runColor = get(r, c);
        runLength = 1;
      }
    }
    if (runLength >= 5) score += 3 + (runLength - 5);
  }
  for (let c = 0; c < size; c += 1) {
    let runColor = get(0, c);
    let runLength = 1;
    for (let r = 1; r < size; r += 1) {
      if (get(r, c) === runColor) runLength += 1;
      else {
        if (runLength >= 5) score += 3 + (runLength - 5);
        runColor = get(r, c);
        runLength = 1;
      }
    }
    if (runLength >= 5) score += 3 + (runLength - 5);
  }
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = get(r, c);
      if (v === get(r, c + 1) && v === get(r + 1, c) && v === get(r + 1, c + 1)) score += 3;
    }
  }
  const finderLike = [1, 0, 1, 1, 1, 0, 1];
  const matches = (values) => values.every((v, i) => v === finderLike[i]);
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c + 7 <= size; c += 1) {
      const slice = [];
      for (let i = 0; i < 7; i += 1) slice.push(get(r, c + i));
      if (matches(slice)) score += 40;
    }
  }
  for (let c = 0; c < size; c += 1) {
    for (let r = 0; r + 7 <= size; r += 1) {
      const slice = [];
      for (let i = 0; i < 7; i += 1) slice.push(get(r + i, c));
      if (matches(slice)) score += 40;
    }
  }
  const dark = modules.reduce((sum, v) => sum + v, 0);
  const ratio = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(ratio - 50) / 5) * 10;
  return score;
}

/**
 * 문자열(UTF-8)을 QR 행렬로.
 * 반환: { ok, version, size, modules, mask } 또는 { ok:false, reason:"tooLong", maxBytes }
 */
export function encodeQr(text, { maxVersion = 20 } = {}) {
  const bytes = typeof TextEncoder === "function" ? new TextEncoder().encode(String(text)) : null;
  if (!bytes) return { ok: false, reason: "no-encoder", maxBytes: 0 };
  const version = pickVersion(bytes.length, maxVersion);
  if (!version) {
    const capacity = dataCapacityBytes(Math.min(20, maxVersion));
    const overhead = Math.ceil((4 + countBitsFor(Math.min(20, maxVersion))) / 8);
    return { ok: false, reason: "tooLong", maxBytes: Math.max(0, capacity - overhead - 1), byteLength: bytes.length };
  }
  const codewords = buildCodewords(bytes, version);
  const size = 21 + 4 * (version - 1);
  let best = null;
  for (let mask = 0; mask < 8; mask += 1) {
    const m = makeMatrix(size);
    drawFunctionPatterns(m, version);
    drawData(m, codewords);
    const masked = applyMask(m, mask);
    const score = penalty(masked, size);
    if (!best || score < best.score) best = { mask, modules: masked, score };
  }
  const final = makeMatrix(size);
  final.modules = best.modules;
  final.reserved = new Uint8Array(size * size);
  drawFunctionPatterns(final, version);
  drawFormat(final, best.mask);
  return { ok: true, version, size, modules: final.modules, mask: best.mask, byteLength: bytes.length };
}

/** 행렬을 SVG 문자열로 (HUD 표시용, 외부 의존 없음) */
export function qrToSvg(result, { quietZone = 4, pixelSize = 4, dark = "#0b1220", light = "#ffffff" } = {}) {
  if (!result || !result.ok) return null;
  const moduleCount = result.size + quietZone * 2;
  const dimension = moduleCount * pixelSize;
  const parts = [];
  for (let row = 0; row < result.size; row += 1) {
    for (let col = 0; col < result.size; col += 1) {
      if (result.modules[row * result.size + col]) {
        parts.push(
          `<rect x="${(col + quietZone) * pixelSize}" y="${(row + quietZone) * pixelSize}" width="${pixelSize}" height="${pixelSize}"/>`
        );
      }
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dimension}" height="${dimension}" viewBox="0 0 ${dimension} ${dimension}" shape-rendering="crispEdges">` +
    `<rect width="${dimension}" height="${dimension}" fill="${light}"/>` +
    `<g fill="${dark}">${parts.join("")}</g></svg>`
  );
}
