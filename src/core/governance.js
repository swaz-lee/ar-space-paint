// [MODULE] src/core/governance.js — 거버넌스(0.37.0): 역할 기반 접근 제어(RBAC), 관리 콘솔 잠금(PIN·세션 타임아웃·시도 제한), 감사 로그(Audit Log)
//
//  - 모든 권한 판단은 can(capability) 한 곳을 거친다 — 나중에 서버(OAuth + RBAC)를 붙일 때 서버가 내려준 토큰의
//    역할을 setRole(role, {source:"server"}) 로 넣으면 클라이언트 코드는 그대로 동작한다.
//  - PIN 은 이 브라우저(localStorage)에만 솔트+SHA-256 해시로 저장한다(평문 없음). 로컬 잠금 문이며
//    실제 계정 인증/권한 발급은 서버 인증이 필요하다(어댑터 계약만 준비 — 미연동).
//  - 감사 로그는 장면 JSON 과 분리해 localStorage 에 최근 GOVERNANCE_CONFIG.maxAuditEntries 건을 남긴다.

import { GOVERNANCE_CONFIG } from "../config.js";

export const ROLE_IDS = GOVERNANCE_CONFIG.roles.map((role) => role.id);

export function roleMeta(roleId) {
  return GOVERNANCE_CONFIG.roles.find((role) => role.id === roleId) || GOVERNANCE_CONFIG.roles.find((role) => role.id === GOVERNANCE_CONFIG.defaultRole);
}

export function normalizeRole(roleId) {
  return ROLE_IDS.includes(roleId) ? roleId : GOVERNANCE_CONFIG.defaultRole;
}

export function roleCapabilities(roleId) {
  return [...(GOVERNANCE_CONFIG.roleCapabilities[normalizeRole(roleId)] || ["view"])];
}

export function roleHasCapability(roleId, capability) {
  return roleCapabilities(roleId).includes(capability);
}

export function roleHasConsoleAccess(roleId) {
  return Boolean(roleMeta(roleId).consoleAccess);
}

export function capabilityLabel(capability) {
  return GOVERNANCE_CONFIG.capabilities[capability] || capability;
}

export function actionLabel(action) {
  return GOVERNANCE_CONFIG.actionLabels[action] || action;
}

// ===================== 동기 SHA-256 (PIN 해시 전용, 외부 의존성 없음) =====================

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function utf8Bytes(text) {
  const out = [];
  for (let i = 0; i < text.length; i += 1) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        i += 1;
      }
    }
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return out;
}

export function sha256Hex(text) {
  const bytes = utf8Bytes(String(text));
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
  bytes.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const W = new Array(64);
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      W[i] = ((bytes[offset + i * 4] << 24) | (bytes[offset + i * 4 + 1] << 16) | (bytes[offset + i * 4 + 2] << 8) | bytes[offset + i * 4 + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((W[i - 15] >>> 7) | (W[i - 15] << 25)) ^ ((W[i - 15] >>> 18) | (W[i - 15] << 14)) ^ (W[i - 15] >>> 3);
      const s1 = ((W[i - 2] >>> 17) | (W[i - 2] << 15)) ^ ((W[i - 2] >>> 19) | (W[i - 2] << 13)) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map((v) => v.toString(16).padStart(8, "0")).join("");
}

export function normalizePin(pin) {
  if (pin === undefined || pin === null) return "";
  return String(pin).replace(/\D/g, "");
}

export function validatePinFormat(pin) {
  const digits = normalizePin(pin);
  if (digits.length < GOVERNANCE_CONFIG.pinMinLength || digits.length > GOVERNANCE_CONFIG.pinMaxLength) {
    return { ok: false, message: `PIN 은 숫자 ${GOVERNANCE_CONFIG.pinMinLength}~${GOVERNANCE_CONFIG.pinMaxLength}자리로 정해 주세요.` };
  }
  return { ok: true, pin: digits };
}

export function hashPin(pin, salt) {
  return sha256Hex(`${salt}:${normalizePin(pin)}:ar-space-platform-pin`);
}

function randomSalt(now = Date.now, random = Math.random) {
  return sha256Hex(`${now()}:${random()}:${random()}`).slice(0, 16);
}

// ===================== 보안/역할 관리자 =====================

export class SecurityManager {
  constructor(storage = null, { now = () => Date.now(), random = Math.random, storageKey = GOVERNANCE_CONFIG.securityKey } = {}) {
    this.storage = storage;
    this._now = now;
    this._random = random;
    this.storageKey = storageKey;
    this.state = this._defaults();
    this._lastSavedAt = 0;
    this._load();
  }

  _defaults() {
    return {
      version: 1,
      role: GOVERNANCE_CONFIG.defaultRole,
      pinHash: "",
      pinSalt: "",
      pinSet: false,
      locked: false,
      failedAttempts: 0,
      lockoutUntil: 0,
      sessionTimeoutSec: GOVERNANCE_CONFIG.defaultSessionTimeoutSec,
      lastActivityAt: this._now(),
      updatedAt: 0,
    };
  }

  _load() {
    if (!this.storage || typeof this.storage.getItem !== "function") return;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return;
      const next = this._defaults();
      next.role = normalizeRole(parsed.role);
      next.pinHash = typeof parsed.pinHash === "string" ? parsed.pinHash : "";
      next.pinSalt = typeof parsed.pinSalt === "string" ? parsed.pinSalt : "";
      next.pinSet = Boolean(parsed.pinSet && next.pinHash && next.pinSalt);
      next.locked = Boolean(next.pinSet && parsed.locked);
      next.failedAttempts = Number.isFinite(parsed.failedAttempts) ? Math.max(0, Math.floor(parsed.failedAttempts)) : 0;
      next.lockoutUntil = Number.isFinite(parsed.lockoutUntil) ? parsed.lockoutUntil : 0;
      next.sessionTimeoutSec = GOVERNANCE_CONFIG.sessionTimeoutOptions.includes(parsed.sessionTimeoutSec)
        ? parsed.sessionTimeoutSec
        : GOVERNANCE_CONFIG.defaultSessionTimeoutSec;
      next.lastActivityAt = Number.isFinite(parsed.lastActivityAt) ? parsed.lastActivityAt : this._now();
      next.updatedAt = Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : 0;
      this.state = next;
    } catch (_) {
      this.state = this._defaults();
    }
  }

  _save() {
    if (!this.storage || typeof this.storage.setItem !== "function") return false;
    try {
      this.state.updatedAt = this._now();
      this.storage.setItem(this.storageKey, JSON.stringify(this.state));
      this._lastSavedAt = this.state.updatedAt;
      return true;
    } catch (_) {
      return false;
    }
  }

  /** 현재 상태 요약(UI·스냅샷용) */
  getState(now = this._now()) {
    const meta = roleMeta(this.state.role);
    return {
      role: this.state.role,
      roleLabel: meta.label,
      roleIcon: meta.icon,
      roleDesc: meta.desc,
      consoleAccess: roleHasConsoleAccess(this.state.role),
      capabilities: roleCapabilities(this.state.role),
      pinSet: Boolean(this.state.pinSet),
      locked: Boolean(this.state.locked),
      lockedOut: now < this.state.lockoutUntil,
      lockoutRemainingMs: Math.max(0, this.state.lockoutUntil - now),
      failedAttempts: this.state.failedAttempts,
      sessionTimeoutSec: this.state.sessionTimeoutSec,
      lastActivityAt: this.state.lastActivityAt,
      roles: GOVERNANCE_CONFIG.roles.map((role) => ({ ...role })),
      timeoutOptions: [...GOVERNANCE_CONFIG.sessionTimeoutOptions],
    };
  }

  /** 권한 판단 단일 진입점. 잠긴 콘솔에서는 보기(view)를 뺀 모든 쓰기·관리 권한이 막힌다. */
  can(capability) {
    if (capability === "view") return { allowed: true, code: "ok", message: "" };
    if (this.state.locked) {
      return {
        allowed: false,
        code: "console_locked",
        message: "관리 콘솔이 잠겨 있습니다 — PIN으로 잠금을 풀어 주세요.",
      };
    }
    if (roleHasCapability(this.state.role, capability)) return { allowed: true, code: "ok", message: "" };
    const meta = roleMeta(this.state.role);
    return {
      allowed: false,
      code: "forbidden",
      message: `현재 역할(${meta.label})에는 이 작업 권한이 없습니다 — ${capabilityLabel(capability)}. 관리자에게 역할 변경을 요청하세요.`,
    };
  }

  setRole(roleId) {
    if (!ROLE_IDS.includes(roleId)) return { ok: false, message: "알 수 없는 역할입니다." };
    const changed = this.state.role !== roleId;
    this.state.role = roleId;
    this._save();
    return { ok: true, changed, role: roleId, label: roleMeta(roleId).label };
  }

  setSessionTimeoutSec(seconds) {
    const value = GOVERNANCE_CONFIG.sessionTimeoutOptions.includes(seconds) ? seconds : GOVERNANCE_CONFIG.defaultSessionTimeoutSec;
    this.state.sessionTimeoutSec = value;
    this.state.lastActivityAt = this._now();
    this._save();
    return { ok: true, sessionTimeoutSec: value };
  }

  /** PIN 설정 — 이미 PIN 이 있으면 기존 PIN 확인이 필요하다(호출자가 verifyPin 으로 먼저 확인) */
  setPin(newPin) {
    const check = validatePinFormat(newPin);
    if (!check.ok) return { ok: false, message: check.message };
    const salt = randomSalt(this._now, this._random);
    this.state.pinSalt = salt;
    this.state.pinHash = hashPin(check.pin, salt);
    this.state.pinSet = true;
    this.state.failedAttempts = 0;
    this.state.lockoutUntil = 0;
    this._save();
    return { ok: true, pinSet: true };
  }

  clearPin() {
    this.state.pinHash = "";
    this.state.pinSalt = "";
    this.state.pinSet = false;
    this.state.locked = false;
    this.state.failedAttempts = 0;
    this.state.lockoutUntil = 0;
    this._save();
    return { ok: true, pinSet: false };
  }

  verifyPin(pin) {
    if (!this.state.pinSet) return false;
    return hashPin(pin, this.state.pinSalt) === this.state.pinHash;
  }

  lock() {
    if (!this.state.pinSet) {
      return { ok: false, code: "no_pin", message: "먼저 콘솔 PIN 을 설정해야 잠글 수 있습니다." };
    }
    this.state.locked = true;
    this.state.lastActivityAt = this._now();
    this._save();
    return { ok: true, locked: true };
  }

  unlock(pin, now = this._now()) {
    if (!this.state.pinSet) return { ok: false, code: "no_pin", message: "설정된 PIN 이 없습니다." };
    if (now < this.state.lockoutUntil) {
      return {
        ok: false,
        code: "locked_out",
        message: `PIN 을 여러 번 잘못 입력했습니다 — ${Math.ceil((this.state.lockoutUntil - now) / 1000)}초 뒤 다시 시도하세요.`,
        lockoutRemainingMs: this.state.lockoutUntil - now,
      };
    }
    if (this.verifyPin(pin)) {
      this.state.locked = false;
      this.state.failedAttempts = 0;
      this.state.lockoutUntil = 0;
      this.state.lastActivityAt = now;
      this._save();
      return { ok: true, locked: false };
    }
    this.state.failedAttempts += 1;
    if (this.state.failedAttempts >= GOVERNANCE_CONFIG.maxFailedAttempts) {
      this.state.failedAttempts = 0;
      this.state.lockoutUntil = now + GOVERNANCE_CONFIG.lockoutMs;
      this._save();
      return {
        ok: false,
        code: "locked_out",
        message: `PIN 을 ${GOVERNANCE_CONFIG.maxFailedAttempts}번 잘못 입력했습니다 — ${Math.ceil(GOVERNANCE_CONFIG.lockoutMs / 1000)}초 동안 잠깁니다.`,
        lockoutRemainingMs: GOVERNANCE_CONFIG.lockoutMs,
      };
    }
    this._save();
    return {
      ok: false,
      code: "bad_pin",
      message: `PIN 이 맞지 않습니다 — 남은 시도 ${GOVERNANCE_CONFIG.maxFailedAttempts - this.state.failedAttempts}회.`,
      remainingAttempts: GOVERNANCE_CONFIG.maxFailedAttempts - this.state.failedAttempts,
    };
  }

  /** 사용자 활동 갱신 — PIN 이 있고 타임아웃이 지났으면 자동 잠금 */
  touch(now = this._now()) {
    if (this.state.pinSet && !this.state.locked && this.state.sessionTimeoutSec > 0) {
      if (now - this.state.lastActivityAt >= this.state.sessionTimeoutSec * 1000) {
        this.state.locked = true;
        this.state.lastActivityAt = now;
        this._save();
        return { autoLocked: true };
      }
    }
    this.state.lastActivityAt = now;
    if (now - this._lastSavedAt > 30000) this._save();
    return { autoLocked: false };
  }

  /** 세션 만료 확인(활동을 갱신하지 않음) — 자동 잠금이 일어나면 true */
  checkSession(now = this._now()) {
    if (this.state.pinSet && !this.state.locked && this.state.sessionTimeoutSec > 0) {
      if (now - this.state.lastActivityAt >= this.state.sessionTimeoutSec * 1000) {
        this.state.locked = true;
        this._save();
        return true;
      }
    }
    return false;
  }
}

// ===================== 감사 로그 =====================

function truncate(text, max) {
  const value = String(text ?? "");
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export function summarizeAuditValue(value) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value === "string") return truncate(value, 160);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const inner = value.slice(0, 3).map((item) => summarizeAuditValue(item));
    return truncate(`[${value.length}] ${inner.join(", ")}${value.length > 3 ? ", …" : ""}`, 160);
  }
  try {
    const pairs = Object.entries(value).slice(0, 6).map(([key, item]) => `${key}:${summarizeAuditValue(item)}`);
    return truncate(pairs.join(" "), 160);
  } catch (_) {
    return "";
  }
}

export function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export class AuditLog {
  constructor(storage = null, { maxEntries = GOVERNANCE_CONFIG.maxAuditEntries, now = () => Date.now(), storageKey = GOVERNANCE_CONFIG.auditKey } = {}) {
    this.storage = storage;
    this.maxEntries = maxEntries;
    this._now = now;
    this.storageKey = storageKey;
    this.entries = [];
    this._seq = 0;
    this._load();
  }

  _load() {
    if (!this.storage || typeof this.storage.getItem !== "function") return;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed && parsed.entries) ? parsed.entries : [];
      this.entries = list
        .filter((entry) => entry && typeof entry === "object" && typeof entry.action === "string")
        .slice(0, this.maxEntries)
        .map((entry, index) => ({
          id: typeof entry.id === "string" ? entry.id : `au_loaded_${index}`,
          at: Number.isFinite(entry.at) ? entry.at : 0,
          iso: typeof entry.iso === "string" ? entry.iso : "",
          role: typeof entry.role === "string" ? entry.role : "system",
          roleLabel: typeof entry.roleLabel === "string" ? entry.roleLabel : "",
          actor: typeof entry.actor === "string" ? entry.actor : "",
          action: entry.action,
          target: typeof entry.target === "string" ? entry.target : "",
          before: typeof entry.before === "string" ? entry.before : "",
          after: typeof entry.after === "string" ? entry.after : "",
          result: entry.result === "denied" || entry.result === "failed" ? entry.result : "ok",
          detail: typeof entry.detail === "string" ? entry.detail : "",
        }));
    } catch (_) {
      this.entries = [];
    }
  }

  _save() {
    if (!this.storage || typeof this.storage.setItem !== "function") return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.entries));
      return true;
    } catch (_) {
      return false;
    }
  }

  record({ role = "system", actor = "", action, target = "", before = null, after = null, result = "ok", detail = "" } = {}) {
    if (!action) return null;
    const at = this._now();
    this._seq += 1;
    const meta = role && ROLE_IDS.includes(role) ? roleMeta(role) : null;
    const entry = {
      id: `au_${at.toString(36)}_${this._seq.toString(36)}`,
      at,
      iso: new Date(at).toISOString(),
      role: meta ? role : role || "system",
      roleLabel: meta ? meta.label : role,
      actor: typeof actor === "string" ? truncate(actor, 24) : "",
      action,
      target: typeof target === "string" ? truncate(target, 60) : summarizeAuditValue(target),
      before: summarizeAuditValue(before),
      after: summarizeAuditValue(after),
      result: result === "denied" || result === "failed" ? result : "ok",
      detail: typeof detail === "string" ? truncate(detail, 200) : "",
    };
    this.entries.unshift(entry);
    if (this.entries.length > this.maxEntries) this.entries.length = this.maxEntries;
    this._save();
    return entry;
  }

  list({ query = "", action = "", role = "", result = "", limit = GOVERNANCE_CONFIG.auditUiLimit } = {}) {
    const q = String(query || "").trim().toLowerCase();
    const filtered = this.entries.filter((entry) => {
      if (action && entry.action !== action) return false;
      if (role && entry.role !== role) return false;
      if (result && entry.result !== result) return false;
      if (!q) return true;
      const haystack = `${entry.action} ${actionLabel(entry.action)} ${entry.target} ${entry.detail} ${entry.before} ${entry.after} ${entry.roleLabel} ${entry.actor}`.toLowerCase();
      return haystack.includes(q);
    });
    const max = Number.isFinite(limit) && limit > 0 ? limit : GOVERNANCE_CONFIG.auditUiLimit;
    return {
      total: filtered.length,
      allCount: this.entries.length,
      entries: filtered.slice(0, max).map((entry) => ({ ...entry, actionLabel: actionLabel(entry.action) })),
      actions: [...new Set(this.entries.map((entry) => entry.action))],
    };
  }

  clear() {
    const removed = this.entries.length;
    this.entries = [];
    this._save();
    return removed;
  }

  exportJson(now = this._now()) {
    return JSON.stringify(
      {
        format: "ar-space-audit",
        version: 1,
        exportedAt: new Date(now).toISOString(),
        count: this.entries.length,
        entries: this.entries.map((entry) => ({ ...entry, actionLabel: actionLabel(entry.action) })),
      },
      null,
      2
    );
  }

  exportCsv() {
    const header = ["시각(ISO)", "역할", "행위", "행위 코드", "대상", "결과", "변경 전", "변경 후", "메모"];
    const rows = this.entries.map((entry) =>
      [
        entry.iso,
        entry.roleLabel || entry.role,
        actionLabel(entry.action),
        entry.action,
        entry.target,
        entry.result,
        entry.before,
        entry.after,
        entry.detail,
      ]
        .map(csvEscape)
        .join(",")
    );
    return `\uFEFF${header.join(",")}\n${rows.join("\n")}`;
  }
}
