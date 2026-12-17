// [MODULE] src/core/share.js — 서버 없이 장면을 링크로 넘기는 압축 직렬화(LZW + base64url)와 해시 파싱 — three 비의존

import { SHARE_CONFIG } from "../config.js";

// ---- base64url (브라우저 btoa/atob 에 의존하지 않는 자체 구현) ----
const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64_INDEX = (() => {
  const map = new Map();
  for (let i = 0; i < B64_ALPHABET.length; i += 1) map.set(B64_ALPHABET[i], i);
  return map;
})();

export function bytesToBase64Url(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_ALPHABET[b0 >> 2];
    out += B64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += B64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += B64_ALPHABET[b2 & 0x3f];
  }
  return out;
}

export function base64UrlToBytes(text) {
  const clean = String(text || "").replace(/=+$/, "");
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const value = B64_INDEX.get(ch);
    if (value === undefined) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return bytes;
}

// ---- LZW (UTF-16 코드 단위, 고정 12비트) ----
// 12비트 = 코드 0~4095. 사전이 차면 새 항목을 더 넣지 않고 계속 같은 폭으로 기록한다
// (가변 폭은 인코더/디코더 폭 전환 시점이 어긋나기 쉬워, 링크 안정성을 위해 고정 폭을 쓴다).
const LZW_BITS = 12;
const LZW_MAX_CODES = 1 << LZW_BITS;

function utf8Bytes(text) {
  if (typeof TextEncoder === "function") return new TextEncoder().encode(text);
  const out = [];
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return new Uint8Array(out);
}

function utf8Decode(bytes) {
  if (typeof TextDecoder === "function") return new TextDecoder().decode(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i]);
  return out;
}

/** UTF-8 바이트를 1바이트 = 1문자(latin1) 문자열로 — LZW 사전 키를 만들기 위한 중간 표현 */
function bytesToLatin1(bytes) {
  let out = "";
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return out;
}

function latin1ToBytes(text) {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i) & 0xff;
  return bytes;
}

/**
 * 문자열 → 12비트 코드 배열.
 * 한글 등 멀티바이트 문자를 잃지 않도록 UTF-8 바이트 단위로 압축한다(코드 0~255 = 바이트).
 */
export function lzwCompress(input) {
  const text = bytesToLatin1(utf8Bytes(String(input || "")));
  const dictionary = new Map();
  for (let i = 0; i < 256; i += 1) dictionary.set(String.fromCharCode(i), i);
  let nextCode = 257;
  let phrase = "";
  const codes = [];
  for (const ch of text) {
    const combined = phrase + ch;
    if (dictionary.has(combined)) {
      phrase = combined;
      continue;
    }
    codes.push(phrase === "" ? ch.charCodeAt(0) & 0xff : dictionary.get(phrase));
    if (nextCode < LZW_MAX_CODES) {
      dictionary.set(combined, nextCode);
      nextCode += 1;
    }
    phrase = ch;
  }
  if (phrase !== "") codes.push(dictionary.get(phrase));
  return codes.map((code) => (Number.isFinite(code) ? code : 0));
}

/** 12비트 코드 배열 → 문자열 */
export function lzwDecompress(codes) {
  if (!Array.isArray(codes) || codes.length === 0) return "";
  const dictionary = [];
  for (let i = 0; i < 256; i += 1) dictionary[i] = String.fromCharCode(i);
  let nextCode = 257;
  let previous = dictionary[codes[0]];
  if (previous === undefined) return "";
  let out = previous;
  for (let i = 1; i < codes.length; i += 1) {
    const code = codes[i];
    let entry;
    if (code < dictionary.length && dictionary[code] !== undefined) entry = dictionary[code];
    else if (code === nextCode) entry = previous + previous[0];
    else return out; // 깨진 코드 — 지금까지 복원한 것만 돌려준다
    out += entry;
    if (nextCode < LZW_MAX_CODES) {
      dictionary[nextCode] = previous + entry[0];
      nextCode += 1;
    }
    previous = entry;
  }
  return utf8Decode(latin1ToBytes(out));
}

function codesToBytes(codes) {
  const out = [];
  let buffer = 0;
  let bits = 0;
  for (const code of codes) {
    buffer = (buffer << LZW_BITS) | (code & (LZW_MAX_CODES - 1));
    bits += LZW_BITS;
    while (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out.push((buffer << (8 - bits)) & 0xff);
  return new Uint8Array(out);
}

function bytesToCodes(bytes) {
  const codes = [];
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= LZW_BITS) {
      bits -= LZW_BITS;
      codes.push((buffer >> bits) & (LZW_MAX_CODES - 1));
    }
    buffer &= (1 << bits) - 1;
  }
  return codes;
}

/** 좌표를 mm 단위로 반올림해 링크 길이를 줄인다(3D 저작에서 1mm 손실은 눈에 보이지 않는다) */
export function quantizeNumbers(value, precision = SHARE_CONFIG.precisionMeters) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return 0;
    const factor = 1 / precision;
    return Math.round(value * factor) / factor;
  }
  if (Array.isArray(value)) return value.map((item) => quantizeNumbers(item, precision));
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = quantizeNumbers(item, precision);
    return out;
  }
  return value;
}

/** 장면 → 공유 코드(접두어 + base64url(LZW(JSON))) */
export function encodeShareCode(scene) {
  if (!scene || typeof scene !== "object") return { ok: false, error: "공유할 장면이 없습니다." };
  let json;
  try {
    json = JSON.stringify(quantizeNumbers(scene));
  } catch (_) {
    return { ok: false, error: "장면을 문자열로 바꾸지 못했습니다." };
  }
  const codes = lzwCompress(json);
  const code = SHARE_CONFIG.codePrefix + bytesToBase64Url(codesToBytes(codes));
  return {
    ok: true,
    code,
    length: code.length,
    tooLong: code.length > SHARE_CONFIG.maxCodeLength,
    sourceLength: json.length,
  };
}

/** 공유 코드 → 장면 객체 */
export function decodeShareCode(code) {
  const text = String(code || "").trim();
  if (!text.startsWith(SHARE_CONFIG.codePrefix)) {
    return { ok: false, error: "공유 코드 형식이 아닙니다." };
  }
  const bytes = base64UrlToBytes(text.slice(SHARE_CONFIG.codePrefix.length));
  if (!bytes || bytes.length < 2) return { ok: false, error: "공유 코드가 손상되었습니다." };
  const json = lzwDecompress(bytesToCodes(bytes));
  if (!json) return { ok: false, error: "공유 코드를 풀지 못했습니다." };
  try {
    const scene = JSON.parse(json);
    if (!scene || typeof scene !== "object" || Array.isArray(scene)) {
      return { ok: false, error: "공유 코드 안에 장면이 없습니다." };
    }
    return { ok: true, scene };
  } catch (_) {
    return { ok: false, error: "공유 장면을 해석하지 못했습니다." };
  }
}

/** 현재 페이지 주소에 공유 코드를 붙인 링크 */
export function buildShareUrl(baseUrl, code) {
  const base = String(baseUrl || "").split("#")[0];
  const separator = SHARE_CONFIG.hashKey.includes("=") ? "#" : "#";
  return `${base}${separator}${SHARE_CONFIG.hashKey}=${code}`;
}

/** location.hash 에서 공유 코드 추출 */
export function parseShareHash(hash) {
  const text = String(hash || "");
  const needle = `${SHARE_CONFIG.hashKey}=`;
  const index = text.indexOf(needle);
  if (index < 0) return null;
  const raw = text.slice(index + needle.length).split("&")[0];
  return raw ? decodeURIComponent(raw) : null;
}

/** 링크를 붙이지 않고 지금 페이지 주소만 남긴다 */
export function stripShareHash(url) {
  return String(url || "").split("#")[0];
}
