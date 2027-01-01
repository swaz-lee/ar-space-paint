// [MODULE] src/core/telemetry.js — 체험 리포트 계측 최소선 (0.45.0) — three·DOM 비의존 순수 모듈
//
//  · 방문자·세션 단위 이벤트를 이 브라우저 localStorage 에만 기록한다(서버·계정·쿠키·외부 전송 없음).
//  · 개인정보 최소화: 이름·전화번호·정확 GPS·카메라 프레임·UA 원문은 저장하지 않는다.
//    normalizeTelemetryEvent 가 허용한 키만 새 객체로 복사하고 나머지 필드는 전부 버린다.
//    남기는 필드: type · ts · sid(익명 세션 ID) · zoneId(구역 ID) · code(상태 코드) ·
//                 device(굵은 기기 유형 4종 enum, 세션 시작만) · ar(AR 지원 여부 boolean, 세션 시작만).
//  · 저장 상한: 최근 maxEvents 건 + 직렬화 길이 maxBytes(초과 시 오래된 이벤트부터 순환 제거).
//  · 체험 완주(experience_complete)는 evaluateExperienceCompletion 순수 판정으로 연결한다 —
//    세션 시작 후 (구역이 있으면 모든 구역 진입 + 개체 상호작용 1회, 구역이 없으면 개체 상호작용 1회).

import { TELEMETRY_CONFIG } from "../config.js";

export const TELEMETRY_TYPES = Object.values(TELEMETRY_CONFIG.types);
const DEVICE_KINDS = ["android", "ios", "desktop", "other"];
const SESSION_ID_RE = /^[A-Za-z0-9_-]{6,32}$/;
const ZONE_ID_RE = /^[A-Za-z0-9_-]{1,48}$/;
const CODE_RE = /^[A-Za-z0-9_.:-]{1,32}$/;

function clampText(value, max) {
  if (typeof value !== "string") return "";
  return value.length > max ? value.slice(0, max) : value;
}

/** 굵은 기기 유형 분류 — UA 원문은 저장하지 않고 android/ios/desktop/other 4종만 남긴다 */
export function classifyDevice(userAgent) {
  const ua = typeof userAgent === "string" ? userAgent : "";
  if (!ua) return "other";
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && /mobile/i.test(ua))) return "ios";
  if (/windows|macintosh|linux|cros/i.test(ua)) return "desktop";
  return "other";
}

/** 익명 세션 ID — 시간+난수 base36. 개인 식별 정보 없음(같은 입력 → 같은 값, 테스트 가능) */
export function createSessionId({ now = () => Date.now(), random = Math.random } = {}) {
  const t = Math.max(0, Math.floor(Number(now()) || 0));
  const r1 = Math.floor(Math.max(0, Math.min(0.999999999, Number(random()) || 0)) * 36 ** 6).toString(36);
  const r2 = Math.floor(Math.max(0, Math.min(0.999999999, Number(random()) || 0)) * 36 ** 4).toString(36);
  return `s_${t.toString(36)}_${r1}${r2}`.slice(0, TELEMETRY_CONFIG.maxSessionIdLength);
}

/**
 * 이벤트 정규화 — 허용 목록(화이트리스트) 밖의 필드는 전부 버린다(개인정보 최소화).
 * 잘못된 type·ts·sid 는 null 로 거부한다. zoneId·code 는 안전한 문자만 남기고 아니면 비운다.
 */
export function normalizeTelemetryEvent(raw) {
  if (!raw || typeof raw !== "object") return null;
  const type = typeof raw.type === "string" ? raw.type : "";
  if (!TELEMETRY_TYPES.includes(type)) return null;
  const tsRaw = typeof raw.ts === "number" ? raw.ts : typeof raw.ts === "string" && raw.ts.trim() !== "" ? Number(raw.ts) : NaN;
  if (!Number.isFinite(tsRaw) || tsRaw <= 0) return null;
  const ts = Math.round(tsRaw);
  const sid = typeof raw.sid === "string" && SESSION_ID_RE.test(raw.sid) ? raw.sid : "";
  if (!sid) return null;
  const zoneRaw = typeof raw.zoneId === "string" ? raw.zoneId : "";
  const zoneId = ZONE_ID_RE.test(zoneRaw) && zoneRaw.length <= TELEMETRY_CONFIG.maxZoneIdLength ? zoneRaw : null;
  const codeRaw = typeof raw.code === "string" ? raw.code : "";
  const code = CODE_RE.test(codeRaw) ? clampText(codeRaw, TELEMETRY_CONFIG.maxCodeLength) : "";
  const device = DEVICE_KINDS.includes(raw.device) ? raw.device : null;
  const ar = typeof raw.ar === "boolean" ? raw.ar : null;
  // 화이트리스트 복사 — 이름·전화번호·GPS 좌표·카메라 프레임 등 어떤 추가 필드도 따라오지 않는다
  return { type, ts, sid, zoneId, code, device, ar };
}

/** 이벤트 배열 정규화 — 잘못된 항목 제거, 최근 max 건만 유지, 원본 배열은 건드리지 않는다 */
export function normalizeTelemetryEvents(list = [], { max = TELEMETRY_CONFIG.maxEvents } = {}) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const event = normalizeTelemetryEvent(raw);
    if (event) out.push(event);
  }
  const limit = Math.max(1, Math.floor(Number(max) || TELEMETRY_CONFIG.maxEvents));
  return out.length > limit ? out.slice(out.length - limit) : out;
}

/** 직렬화 길이(문자 수) — 저장 상한 판정용(보수적으로 UTF-16 코드 단위 기준) */
export function telemetryByteLength(value) {
  try {
    return JSON.stringify(value).length;
  } catch (_) {
    return 0;
  }
}

/** 순환 버퍼 append — maxEvents 건·maxBytes 길이를 넘으면 오래된 이벤트부터 덜어낸다 */
export function appendTelemetryEvent(events = [], raw, { maxEvents = TELEMETRY_CONFIG.maxEvents, maxBytes = TELEMETRY_CONFIG.maxBytes } = {}) {
  const event = normalizeTelemetryEvent(raw);
  if (!event) return { ok: false, code: "invalid_event", events: normalizeTelemetryEvents(events, { max: maxEvents }), dropped: 0 };
  const next = normalizeTelemetryEvents([...(Array.isArray(events) ? events : []), event], { max: maxEvents });
  let dropped = 0;
  const limit = Math.max(1, Math.floor(Number(maxEvents) || TELEMETRY_CONFIG.maxEvents));
  const byteCap = Math.max(128, Math.floor(Number(maxBytes) || TELEMETRY_CONFIG.maxBytes));
  // normalize 단계에서 이미 maxEvents 초과분이 잘렸을 수 있으므로 실제 잘린 수를 다시 센다
  const totalInput = (Array.isArray(events) ? events.length : 0) + 1;
  dropped += Math.max(0, totalInput - next.length);
  while (next.length > 1 && telemetryByteLength(next) > byteCap) {
    next.shift();
    dropped += 1;
  }
  if (next.length === 1 && telemetryByteLength(next) > byteCap) {
    // 한 건조차 상한을 넘는 극단(비정상적으로 긴 값) — 저장하지 않는다
    next.length = 0;
    dropped += 1;
  }
  return { ok: true, events: next, dropped, limit };
}

/** 저장 문자열 파싱 — 배열 또는 {version, events} 형태 모두 허용, 불량 항목은 버린다 */
export function parseTelemetry(raw, { max = TELEMETRY_CONFIG.maxEvents } = {}) {
  if (typeof raw !== "string" || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.events) ? parsed.events : [];
    return normalizeTelemetryEvents(list, { max });
  } catch (_) {
    return [];
  }
}

export function serializeTelemetry(events = []) {
  return JSON.stringify({ version: 1, events: normalizeTelemetryEvents(events) });
}

/**
 * 체험 완주 판정 — 순수 함수.
 *  - 세션이 시작(session_start)됐고,
 *  - 구역이 하나 이상 있으면: 모든 구역을 한 번 이상 enter 했고 개체를 한 번 이상 interact 했을 때,
 *  - 구역이 없으면: 개체를 한 번 이상 interact 했을 때 완주로 본다.
 */
export function evaluateExperienceCompletion({ events = [], sessionId = "", zoneIds = null } = {}) {
  const sid = typeof sessionId === "string" ? sessionId : "";
  if (!sid) return { complete: false, reason: "no_session", missingZones: [], interacted: false };
  const list = Array.isArray(events) ? events : [];
  const mine = list.filter((event) => event && event.sid === sid);
  const started = mine.some((event) => event.type === TELEMETRY_CONFIG.types.SESSION_START);
  if (!started) return { complete: false, reason: "not_started", missingZones: [], interacted: false };
  const interacted = mine.some((event) => event.type === TELEMETRY_CONFIG.types.OBJECT_INTERACT);
  const entered = new Set(
    mine.filter((event) => event.type === TELEMETRY_CONFIG.types.ZONE_ENTER && event.zoneId).map((event) => event.zoneId)
  );
  const zones = Array.isArray(zoneIds)
    ? zoneIds.filter((id) => typeof id === "string" && ZONE_ID_RE.test(id))
    : [];
  if (zones.length > 0) {
    const missingZones = zones.filter((id) => !entered.has(id));
    if (missingZones.length === 0 && interacted) {
      return { complete: true, reason: "zones_and_interaction", missingZones: [], interacted };
    }
    return {
      complete: false,
      reason: missingZones.length > 0 ? "zones_missing" : "no_interaction",
      missingZones,
      interacted,
    };
  }
  if (interacted) return { complete: true, reason: "interaction", missingZones: [], interacted };
  return { complete: false, reason: "no_interaction", missingZones: [], interacted };
}

/** 요약 집계 — 체험 리포트 패널의 모든 숫자는 이 함수 하나에서 나온다 */
export function summarizeTelemetry(events = []) {
  const list = normalizeTelemetryEvents(events);
  const byType = {};
  for (const type of TELEMETRY_TYPES) byType[type] = 0;
  const allSids = new Set();
  const startedSids = new Set();
  const completeSids = new Set();
  const zoneMap = new Map();
  const devices = { android: 0, ios: 0, desktop: 0, other: 0 };
  const sessionModes = {};
  const hourlyEvents = new Array(TELEMETRY_CONFIG.hourlyBuckets).fill(0);
  const hourlySessions = new Array(TELEMETRY_CONFIG.hourlyBuckets).fill(0);
  let markerScans = 0;
  let zoneEnters = 0;
  let objectInteracts = 0;
  let completeEvents = 0;
  let arSessions = 0;
  let previewSessions = 0;
  let arSupportedSessions = 0;
  let firstAt = 0;
  let lastAt = 0;

  const zoneEntry = (zoneId) => {
    if (!zoneMap.has(zoneId)) zoneMap.set(zoneId, { zoneId, enters: 0, interacts: 0 });
    return zoneMap.get(zoneId);
  };

  for (const event of list) {
    byType[event.type] = (byType[event.type] || 0) + 1;
    allSids.add(event.sid);
    const hour = new Date(event.ts).getHours();
    if (Number.isFinite(hour) && hour >= 0 && hour < hourlyEvents.length) hourlyEvents[hour] += 1;
    if (!firstAt || event.ts < firstAt) firstAt = event.ts;
    if (event.ts > lastAt) lastAt = event.ts;

    if (event.type === TELEMETRY_CONFIG.types.SESSION_START) {
      if (!startedSids.has(event.sid)) {
        startedSids.add(event.sid);
        if (Number.isFinite(hour) && hour >= 0 && hour < hourlySessions.length) hourlySessions[hour] += 1;
      }
      const mode = event.code || "";
      if (mode) sessionModes[mode] = (sessionModes[mode] || 0) + 1;
      if (event.code === "ar") arSessions += 1;
      else if (event.code === "preview") previewSessions += 1;
      if (event.ar === true) arSupportedSessions += 1;
      if (event.device && devices[event.device] !== undefined) devices[event.device] += 1;
    } else if (event.type === TELEMETRY_CONFIG.types.MARKER_SCAN) {
      markerScans += 1;
    } else if (event.type === TELEMETRY_CONFIG.types.ZONE_ENTER) {
      zoneEnters += 1;
      if (event.zoneId) zoneEntry(event.zoneId).enters += 1;
    } else if (event.type === TELEMETRY_CONFIG.types.OBJECT_INTERACT) {
      objectInteracts += 1;
      if (event.zoneId) zoneEntry(event.zoneId).interacts += 1;
    } else if (event.type === TELEMETRY_CONFIG.types.EXPERIENCE_COMPLETE) {
      completeEvents += 1;
      completeSids.add(event.sid);
    }
  }

  const sessions = allSids.size;
  const startedSessions = startedSids.size;
  const completedSessions = completeSids.size;
  const completionRate = startedSessions > 0 ? Math.round((completedSessions / startedSessions) * 1000) / 10 : 0;
  const zones = [...zoneMap.values()].sort((a, b) => b.enters - a.enters || b.interacts - a.interacts || a.zoneId.localeCompare(b.zoneId));
  return {
    totalEvents: list.length,
    sessions,
    startedSessions,
    completedSessions,
    completionRate, // % (0~100, 소수 1자리)
    arSessions,
    previewSessions,
    arSupportedSessions,
    devices,
    sessionModes,
    markerScans,
    zoneEnters,
    objectInteracts,
    completes: completeEvents,
    byType,
    zones,
    hourlyEvents,
    hourlySessions,
    firstAt,
    lastAt,
  };
}

function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function isoTime(ms) {
  try {
    return new Date(ms).toISOString();
  } catch (_) {
    return "";
  }
}

/** CSV 내보내기 — 엑셀에서 한글이 깨지지 않게 BOM 포함, 사람이 읽는 라벨과 원시 코드를 함께 둔다 */
export function telemetryToCsv(events = []) {
  const header = ["시각(ISO)", "시각(ms)", "이벤트", "이벤트 코드", "세션 ID", "구역 ID", "상태 코드", "기기 유형", "AR 지원"];
  const rows = normalizeTelemetryEvents(events).map((event) =>
    [
      isoTime(event.ts),
      event.ts,
      TELEMETRY_CONFIG.typeLabels[event.type] || event.type,
      event.type,
      event.sid,
      event.zoneId || "",
      event.code || "",
      event.device || "",
      event.ar === null ? "" : event.ar ? "true" : "false",
    ]
      .map(csvEscape)
      .join(",")
  );
  return `\uFEFF${header.join(",")}\n${rows.join("\n")}`;
}

/** JSON 내보내기 — 익명 이벤트 원본 + 요약. 개인정보 필드는 존재하지 않는다 */
export function telemetryToJson(events = [], { exportedAt = Date.now(), appVersion = "", schemaVersion = null } = {}) {
  const list = normalizeTelemetryEvents(events);
  return JSON.stringify(
    {
      version: 1,
      exportedAt: isoTime(exportedAt),
      appVersion: appVersion || "",
      schemaVersion,
      privacy: "익명 세션 ID·타임스탬프·구역 ID·상태 코드·굵은 기기 유형만 포함 — 이름·전화번호·정확 GPS·카메라 영상 없음",
      count: list.length,
      summary: summarizeTelemetry(list),
      events: list,
    },
    null,
    2
  );
}

/**
 * 로컬 저장소 래퍼 — localStorage 가 없거나 가득 차도 앱이 멈추지 않는다.
 *  - 저장 실패(QuotaExceeded 등) 시 오래된 절반을 덜어내고 재시도, 그래도 실패하면 메모리에만 유지(storageOk=false).
 */
export class TelemetryStore {
  constructor(storage = null, { now = () => Date.now(), random = Math.random, storageKey = TELEMETRY_CONFIG.storageKey, maxEvents = TELEMETRY_CONFIG.maxEvents, maxBytes = TELEMETRY_CONFIG.maxBytes } = {}) {
    this.storage = storage;
    this.storageKey = storageKey;
    this.maxEvents = maxEvents;
    this.maxBytes = maxBytes;
    this._now = now;
    this._random = random;
    this.events = [];
    this.storageOk = true;
    this.lastDropped = 0;
    this.lastSavedAt = 0;
    this._load();
  }

  _load() {
    if (!this.storage || typeof this.storage.getItem !== "function") {
      this.storageOk = Boolean(this.storage);
      return;
    }
    try {
      const raw = this.storage.getItem(this.storageKey);
      this.events = parseTelemetry(raw, { max: this.maxEvents });
    } catch (_) {
      this.events = [];
      this.storageOk = false;
    }
  }

  _save() {
    if (!this.storage || typeof this.storage.setItem !== "function") {
      this.storageOk = false;
      return false;
    }
    try {
      this.storage.setItem(this.storageKey, serializeTelemetry(this.events));
      this.storageOk = true;
      this.lastSavedAt = this._now();
      return true;
    } catch (_) {
      // 용량 초과 등 — 저장할 목록을 절반씩 줄여 재시도한다(최소 마지막 1건까지)
    }
    let storageList = this.events.slice();
    while (storageList.length > 1) {
      storageList = storageList.slice(Math.ceil(storageList.length / 2));
      try {
        this.storage.setItem(this.storageKey, serializeTelemetry(storageList));
        this.lastDropped += this.events.length - storageList.length;
        this.events = storageList;
        this.storageOk = true;
        this.lastSavedAt = this._now();
        return true;
      } catch (_e) {
        // 계속 덜어낸다
      }
    }
    // 한 건조차 저장할 수 없으면 메모리의 최근 이벤트는 그대로 두고 저장 실패만 알린다
    this.storageOk = false;
    return false;
  }

  /** 이벤트 1건 기록 — sid 는 호출자가 세션 ID 를 넘긴다(없으면 익명 ID 생성) */
  record(type, { zoneId = null, code = "", sid = "", device = null, ar = null, ts = null } = {}) {
    const sessionId = typeof sid === "string" && sid ? sid : createSessionId({ now: this._now, random: this._random });
    const event = normalizeTelemetryEvent({
      type,
      ts: ts === null || ts === undefined ? this._now() : ts,
      sid: sessionId,
      zoneId,
      code,
      device,
      ar,
    });
    if (!event) return { ok: false, code: "invalid_event" };
    const appended = appendTelemetryEvent(this.events, event, { maxEvents: this.maxEvents, maxBytes: this.maxBytes });
    if (!appended.ok) return appended;
    this.events = appended.events;
    this.lastDropped += appended.dropped;
    const saved = this._save();
    return { ok: true, event, count: this.events.length, dropped: appended.dropped, saved };
  }

  summary() {
    return summarizeTelemetry(this.events);
  }

  /** 기록 초기화 — 지운 건수를 돌려준다. 저장소 값도 함께 지운다 */
  clear() {
    const removed = this.events.length;
    this.events = [];
    this.lastDropped = 0;
    if (this.storage && typeof this.storage.removeItem === "function") {
      try {
        this.storage.removeItem(this.storageKey);
      } catch (_) {
        // 저장소 접근 불가 — 메모리만 비운다
      }
    }
    return removed;
  }

  toCsv() {
    return telemetryToCsv(this.events);
  }

  toJson({ appVersion = "", schemaVersion = null } = {}) {
    return telemetryToJson(this.events, { exportedAt: this._now(), appVersion, schemaVersion });
  }
}
