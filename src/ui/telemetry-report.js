// [MODULE] src/ui/telemetry-report.js — 체험 리포트 요약 패널 UI (0.45.0)
//  - 관리 콘솔 도크의 [📊 체험 리포트] 탭: 총 세션·마커 스캔 수·구역별 도달 수·완주 수/완주율·시간대별 분포,
//    JSON/CSV 내보내기, 로그 초기화(확인 모달 2단계).
//  - 상태는 controller 스냅샷의 state.telemetry 로만 그리고, HTML 문자열 주입 없이 createElement/textContent 만 쓴다.
//  - 개인정보 최소화 안내 문구를 패널 안에 항상 보인다(이름·전화번호·정확 GPS·카메라 영상 저장 안 함).

import { TELEMETRY_CONFIG } from "../config.js";

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatClock(ms) {
  try {
    const d = new Date(ms);
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  } catch (_) {
    return "";
  }
}

function downloadText(filename, text, mime) {
  try {
    if (typeof document === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) return false;
    const blob = new Blob([text], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    if (typeof link.click === "function") link.click();
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch (_) {}
    }, 1000);
    return true;
  } catch (_) {
    return false;
  }
}

function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

function clearChildren(el) {
  if (!el) return;
  if (Array.isArray(el.children)) {
    while (el.children.length > 0 && typeof el.removeChild === "function") el.removeChild(el.children[0]);
  } else {
    while (el.firstChild && typeof el.removeChild === "function") el.removeChild(el.firstChild);
  }
}

export class TelemetryReportUI {
  constructor({ controller } = {}) {
    this.controller = controller || null;
    this.group = document.getElementById("group-telemetry");
    this.body = document.getElementById("telemetry-body");
    this.permissionNote = document.getElementById("telemetry-permission");
    this.summaryEl = document.getElementById("telemetry-summary");
    this.kpiSessions = document.getElementById("telemetry-kpi-sessions");
    this.kpiScans = document.getElementById("telemetry-kpi-scans");
    this.kpiZones = document.getElementById("telemetry-kpi-zones");
    this.kpiCompletes = document.getElementById("telemetry-kpi-completes");
    this.kpiRate = document.getElementById("telemetry-kpi-rate");
    this.deviceLine = document.getElementById("telemetry-device-line");
    this.zoneList = document.getElementById("telemetry-zone-list");
    this.hourlyEl = document.getElementById("telemetry-hourly");
    this.hourlyCaption = document.getElementById("telemetry-hourly-caption");
    this.recentList = document.getElementById("telemetry-recent");
    this.statusEl = document.getElementById("telemetry-status");
    this.btnJson = document.getElementById("btn-telemetry-export-json");
    this.btnCsv = document.getElementById("btn-telemetry-export-csv");
    this.btnClear = document.getElementById("btn-telemetry-clear");
    this.clearModal = document.getElementById("telemetry-clear-modal");
    this.clearMessage = document.getElementById("telemetry-clear-message");
    this.btnClearConfirm = document.getElementById("btn-telemetry-clear-confirm");
    this.btnClearCancel = document.getElementById("btn-telemetry-clear-cancel");

    this._state = null;
    this._lastSig = "";
    this._lastStatus = "";
    this._bind();
    if (this.controller) this.syncState(this.controller.getStateSnapshot());
  }

  _bind() {
    const on = (el, type, handler) => {
      if (el && typeof el.addEventListener === "function") el.addEventListener(type, handler);
    };
    on(this.btnJson, "click", () => this._export("json"));
    on(this.btnCsv, "click", () => this._export("csv"));
    on(this.btnClear, "click", () => this.openClearModal());
    on(this.btnClearCancel, "click", () => this.closeClearModal());
    on(this.btnClearConfirm, "click", () => this._confirmClear());
  }

  _export(format) {
    if (!this.controller) return;
    const res = this.controller.exportTelemetry(format);
    if (res && res.ok) {
      const downloaded = downloadText(res.filename, res.data, res.mime);
      this._lastStatus = downloaded
        ? `내보냄 — ${res.filename} (${res.count}건)`
        : `내보내기 준비됨 — ${res.filename} (${res.count}건 · 이 환경에서는 파일 저장을 열 수 없음)`;
      setText(this.statusEl, this._lastStatus);
    } else if (res && res.code === "forbidden") {
      this._lastStatus = "내보낼 권한이 없습니다 — 관리자·현장 기술자 역할에서 하세요.";
      setText(this.statusEl, this._lastStatus);
    }
  }

  openClearModal() {
    const telemetry = this._state && this._state.telemetry ? this._state.telemetry : null;
    const count = telemetry && telemetry.summary ? telemetry.summary.totalEvents : 0;
    if (this.clearMessage) {
      this.clearMessage.textContent =
        count > 0
          ? `기록 ${count}건을 모두 지웁니다. 지운 기록은 되돌릴 수 없습니다 — 필요하면 먼저 JSON/CSV로 내보내세요.`
          : "지울 기록이 없습니다.";
    }
    if (this.clearModal) this.clearModal.hidden = false;
  }

  closeClearModal() {
    if (this.clearModal) this.clearModal.hidden = true;
  }

  _confirmClear() {
    if (!this.controller) return;
    this.closeClearModal();
    const res = this.controller.clearTelemetryLog();
    if (res && res.ok) this._lastStatus = `기록을 초기화했습니다 (${res.removed}건).`;
    else if (res && res.code === "forbidden") this._lastStatus = "초기화할 권한이 없습니다 — 관리자 역할에서 하세요.";
    setText(this.statusEl, this._lastStatus);
  }

  _renderHourly(summary) {
    if (!this.hourlyEl) return;
    clearChildren(this.hourlyEl);
    const counts = Array.isArray(summary.hourlyEvents) ? summary.hourlyEvents : [];
    const max = Math.max(1, ...counts);
    if (typeof document !== "undefined" && typeof document.createElement === "function") {
      for (let hour = 0; hour < TELEMETRY_CONFIG.hourlyBuckets; hour += 1) {
        const count = Number(counts[hour]) || 0;
        const bar = document.createElement("div");
        bar.className = `telemetry-bar${count > 0 ? " has-data" : ""}`;
        bar.dataset.hour = String(hour);
        const heightPct = count > 0 ? Math.max(6, Math.round((count / max) * 100)) : 0;
        if (bar.style) bar.style.height = `${heightPct}%`;
        if (typeof bar.setAttribute === "function") {
          bar.setAttribute("title", `${hour}시 · ${count}건`);
          bar.setAttribute("aria-label", `${hour}시 ${count}건`);
        }
        this.hourlyEl.appendChild(bar);
      }
    }
    const total = counts.reduce((sum, n) => sum + (Number(n) || 0), 0);
    setText(this.hourlyCaption, total > 0 ? `0~23시 · 기록 ${total}건 · 가장 많은 시간 ${max}건` : "아직 시간대 기록이 없습니다.");
  }

  _renderZones(summary) {
    if (!this.zoneList) return;
    clearChildren(this.zoneList);
    const zones = Array.isArray(summary.zones) ? summary.zones : [];
    if (zones.length === 0) {
      const empty = document.createElement("div");
      empty.className = "telemetry-empty";
      empty.textContent = "구역 진입 기록이 없습니다 — 미리보기·AR에서 구역 안으로 들어오면 여기에 쌓입니다.";
      this.zoneList.appendChild(empty);
      return;
    }
    for (const zone of zones) {
      const row = document.createElement("div");
      row.className = "telemetry-zone-row";
      const name = document.createElement("span");
      name.className = "telemetry-zone-name";
      name.textContent = zone.label || zone.zoneId;
      const meta = document.createElement("span");
      meta.className = "telemetry-zone-meta";
      meta.textContent = `도달 ${zone.enters} · 상호작용 ${zone.interacts}${zone.exists === false ? " · 장면에 없음" : ""}`;
      row.appendChild(name);
      row.appendChild(meta);
      this.zoneList.appendChild(row);
    }
  }

  _renderRecent(recent) {
    if (!this.recentList) return;
    clearChildren(this.recentList);
    const list = Array.isArray(recent) ? recent : [];
    if (list.length === 0) {
      const empty = document.createElement("div");
      empty.className = "telemetry-empty";
      empty.textContent = "아직 기록이 없습니다 — [미리보기]나 AR을 열면 세션 시작부터 쌓입니다.";
      this.recentList.appendChild(empty);
      return;
    }
    for (const event of list) {
      const row = document.createElement("div");
      row.className = "telemetry-recent-row";
      const parts = [formatClock(event.ts), event.typeLabel || event.type];
      if (event.zoneId) parts.push(`구역 ${event.zoneId}`);
      if (event.code) parts.push(event.code);
      row.textContent = parts.join(" · ");
      this.recentList.appendChild(row);
    }
  }

  syncState(state) {
    if (!state || !state.telemetry) return;
    this._state = state;
    const tm = state.telemetry;
    const canView = tm.canView !== false;
    if (this.permissionNote) this.permissionNote.hidden = canView;
    if (this.body) this.body.hidden = !canView;
    if (!canView || !tm.summary) return;

    const summary = tm.summary;
    const sig = JSON.stringify([
      summary.totalEvents, summary.sessions, summary.startedSessions, summary.completedSessions, summary.completionRate,
      summary.markerScans, summary.zoneEnters, summary.objectInteracts, summary.arSessions, summary.previewSessions,
      summary.zones.map((z) => `${z.zoneId}:${z.enters}:${z.interacts}:${z.exists}`),
      summary.hourlyEvents.join(","),
      (tm.recent || []).map((e) => `${e.ts}:${e.type}:${e.zoneId || ""}:${e.code || ""}`).join("|"),
      tm.storageOk, tm.canExport, tm.canClear,
    ]);
    if (sig !== this._lastSig) {
      this._lastSig = sig;
      const modeParts = [];
      if (summary.arSessions) modeParts.push(`AR ${summary.arSessions}`);
      if (summary.previewSessions) modeParts.push(`미리보기 ${summary.previewSessions}`);
      setText(
        this.summaryEl,
        `총 세션 ${summary.sessions} · 체험 시작 ${summary.startedSessions}${modeParts.length ? ` (${modeParts.join(" · ")})` : ""} · 완주 ${summary.completedSessions}`
      );
      setText(this.kpiSessions, String(summary.sessions));
      setText(this.kpiScans, String(summary.markerScans));
      setText(this.kpiZones, String(summary.zones.length));
      setText(this.kpiCompletes, String(summary.completedSessions));
      setText(this.kpiRate, `${summary.completionRate}%`);
      const d = summary.devices || {};
      setText(
        this.deviceLine,
        `기기 — Android ${d.android || 0} · iPhone·iPad ${d.ios || 0} · PC ${d.desktop || 0} · 기타 ${d.other || 0} · AR 지원 ${summary.arSupportedSessions || 0}`
      );
      this._renderZones(summary);
      this._renderHourly(summary);
      this._renderRecent(tm.recent);
      if (this.btnJson) this.btnJson.disabled = tm.canExport === false;
      if (this.btnCsv) this.btnCsv.disabled = tm.canExport === false;
      if (this.btnClear) this.btnClear.disabled = tm.canClear === false;
    }
    if (this.statusEl && !this._lastStatus) {
      setText(
        this.statusEl,
        tm.storageOk === false
          ? "이 브라우저에서는 기록을 저장하지 못해 화면을 닫으면 사라집니다 — [JSON/CSV 내보내기]로 남기세요."
          : `이 브라우저에만 저장됩니다(localStorage · 최근 ${TELEMETRY_CONFIG.maxEvents}건) — 외부로 전송하지 않습니다.`
      );
    } else if (this.statusEl && tm.storageOk === false) {
      setText(this.statusEl, "이 브라우저에서는 기록을 저장하지 못해 화면을 닫으면 사라집니다 — [JSON/CSV 내보내기]로 남기세요.");
    }
  }
}
