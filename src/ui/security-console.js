// [MODULE] src/ui/security-console.js — 권한·잠금·감사 로그 패널 UI (0.37.0)
//  - 관리 콘솔 도크의 [🔐 권한·감사] 탭: 현재 역할(RBAC) 선택, 콘솔 PIN 설정·잠금·세션 타임아웃,
//    감사 로그(검색·행위 필터·JSON/CSV 내보내기·비우기).
//  - 일반 사용자 뷰 상단의 [🔒 콘솔 잠금 해제] 칩 → PIN 입력 모달.
//  - DOM 이벤트는 모두 위임/바인딩으로 처리하고, 상태는 controller 의 state.security · state.audit 로만 그린다.

import { GOVERNANCE_CONFIG } from "../config.js";
import { actionLabel, roleMeta } from "../core/governance.js";

function formatTime(ms) {
  try {
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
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

const TIMEOUT_LABELS = {
  0: "자동 잠금 없음",
  300: "5분",
  900: "15분",
  1800: "30분",
  3600: "1시간",
};

export class SecurityConsoleUI {
  constructor({ controller } = {}) {
    this.controller = controller || null;
    this.group = document.getElementById("group-security");
    this.roleSummary = document.getElementById("security-role-summary");
    this.roleChips = document.getElementById("security-role-chips");
    this.roleNote = document.getElementById("security-role-note");
    this.pinCurrent = document.getElementById("security-pin-current");
    this.pinInput = document.getElementById("security-pin-input");
    this.btnPinSet = document.getElementById("btn-security-pin-set");
    this.btnPinClear = document.getElementById("btn-security-pin-clear");
    this.pinStatus = document.getElementById("security-pin-status");
    this.btnLock = document.getElementById("btn-security-lock");
    this.timeoutSelect = document.getElementById("security-timeout-select");
    this.auditFilter = document.getElementById("audit-filter-input");
    this.auditAction = document.getElementById("audit-filter-action");
    this.auditSummary = document.getElementById("audit-summary");
    this.auditList = document.getElementById("audit-list");
    this.btnAuditJson = document.getElementById("btn-audit-export-json");
    this.btnAuditCsv = document.getElementById("btn-audit-export-csv");
    this.btnAuditClear = document.getElementById("btn-audit-clear");
    this.viewerUnlockChip = document.getElementById("btn-viewer-unlock");
    this.lockModal = document.getElementById("lock-modal");
    this.lockPinInput = document.getElementById("lock-pin-input");
    this.lockMessage = document.getElementById("lock-message");
    this.btnLockUnlock = document.getElementById("btn-lock-unlock");
    this.btnLockCancel = document.getElementById("btn-lock-cancel");

    this._state = null;
    this._pendingRole = null;
    this._lastAuditKey = "";
    this._clearArmedUntil = 0;
    this._lastAuditResult = null;
    this._bind();
    this._fillStatic();
    if (this.controller) this.syncState(this.controller.getStateSnapshot());
  }

  _fillStatic() {
    if (this.timeoutSelect && this.timeoutSelect.options && this.timeoutSelect.options.length === 0) {
      for (const sec of GOVERNANCE_CONFIG.sessionTimeoutOptions) {
        const opt = document.createElement("option");
        opt.value = String(sec);
        opt.textContent = TIMEOUT_LABELS[sec] || `${Math.round(sec / 60)}분`;
        this.timeoutSelect.appendChild(opt);
      }
    }
    if (this.roleChips && this.roleChips.children && this.roleChips.children.length === 0) {
      for (const role of GOVERNANCE_CONFIG.roles) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn";
        btn.dataset.role = role.id;
        btn.textContent = `${role.icon} ${role.label}`;
        btn.title = role.desc;
        this.roleChips.appendChild(btn);
      }
    }
  }

  _bind() {
    const on = (el, type, handler) => {
      if (el && typeof el.addEventListener === "function") el.addEventListener(type, handler);
    };
    if (this.roleChips) {
      this.roleChips.addEventListener("click", (event) => {
        const target = event && event.target && event.target.closest ? event.target.closest("[data-role]") : null;
        if (!target || !this.controller) return;
        const role = target.dataset.role;
        const res = this.controller.selectRoleForDevice(role);
        if (res && res.code === "need_pin") {
          this._pendingRole = role;
          this.openLockModal("역할을 바꾸려면 콘솔 PIN 을 입력해 주세요.");
        }
        this.syncState(this.controller.getStateSnapshot());
      });
    }
    on(this.btnPinSet, "click", () => {
      if (!this.controller) return;
      const current = this.pinCurrent ? this.pinCurrent.value : "";
      const pin = this.pinInput ? this.pinInput.value : "";
      const res = this.controller.setConsolePin(pin, current || null);
      if (res && res.ok) {
        if (this.pinInput) this.pinInput.value = "";
        if (this.pinCurrent) this.pinCurrent.value = "";
      }
      this.syncState(this.controller.getStateSnapshot());
    });
    on(this.btnPinClear, "click", () => {
      if (!this.controller) return;
      const current = this.pinCurrent ? this.pinCurrent.value : "";
      this.controller.clearConsolePin(current || null);
      this.syncState(this.controller.getStateSnapshot());
    });
    on(this.btnLock, "click", () => {
      if (!this.controller) return;
      this.controller.lockConsole();
      this.syncState(this.controller.getStateSnapshot());
    });
    on(this.timeoutSelect, "change", () => {
      if (!this.controller) return;
      this.controller.setConsoleSessionTimeout(Number(this.timeoutSelect.value));
      this.syncState(this.controller.getStateSnapshot());
    });
    const refreshAudit = () => this._refreshAudit();
    on(this.auditFilter, "input", refreshAudit);
    on(this.auditAction, "change", refreshAudit);
    on(this.btnAuditJson, "click", () => this._export("json"));
    on(this.btnAuditCsv, "click", () => this._export("csv"));
    on(this.btnAuditClear, "click", () => {
      if (!this.controller) return;
      const now = Date.now();
      if (now > this._clearArmedUntil) {
        this._clearArmedUntil = now + 3000;
        if (this.btnAuditClear) this.btnAuditClear.textContent = "정말 비우기(3초)";
        return;
      }
      this._clearArmedUntil = 0;
      if (this.btnAuditClear) this.btnAuditClear.textContent = "기록 비우기";
      this.controller.clearAuditLog();
      this._lastAuditKey = "";
      this.syncState(this.controller.getStateSnapshot());
    });
    // 일반 사용자 뷰 상단 [🔒 콘솔 잠금 해제] → PIN 모달
    on(this.viewerUnlockChip, "click", () => this.openLockModal());
    // 잠긴 상태이거나 일반 사용자 역할에서 시작 허브로 관리자 모드를 고르려 하면 PIN/역할 전환으로 막다른 길을 없앤다
    on(document.getElementById("btn-hub-mode-admin"), "click", () => {
      if (!this.controller) return;
      const snap = this.controller.getStateSnapshot();
      if (snap.security && snap.security.locked) {
        this.openLockModal();
        return;
      }
      if (snap.security && snap.security.role === "viewer") {
        const res = this.controller.selectRoleForDevice("admin");
        if (res && res.code === "need_pin") {
          this._pendingRole = "admin";
          this.openLockModal("관리자 역할로 돌아가려면 콘솔 PIN 을 입력해 주세요.");
        }
        this.syncState(this.controller.getStateSnapshot());
      }
    });
    on(document.getElementById("btn-hub-preview"), "click", () => {
      const snap = this.controller ? this.controller.getStateSnapshot() : null;
      if (snap && snap.security && snap.security.locked && this._state && this._state.platformMode === "viewer") {
        // 허브에서 관리자 역할을 고른 채 시작하려는 경우에만
        const adminCard = document.getElementById("btn-hub-mode-admin");
        if (adminCard && adminCard.classList && adminCard.classList.contains("active")) this.openLockModal();
      }
    });
    on(this.btnLockCancel, "click", () => this.closeLockModal());
    on(this.btnLockUnlock, "click", () => this._tryUnlock());
    on(this.lockPinInput, "keydown", (event) => {
      if (event && event.key === "Enter") {
        if (typeof event.preventDefault === "function") event.preventDefault();
        this._tryUnlock();
      }
    });
  }

  _export(format) {
    if (!this.controller) return;
    const res = this.controller.exportAuditLog(format);
    if (res && res.ok) {
      const downloaded = downloadText(res.filename, res.data, res.mime);
      if (this.auditSummary) {
        this.auditSummary.textContent = downloaded
          ? `내보냄 — ${res.filename} (${res.count}건)`
          : `내보내기 준비됨 — ${res.filename} (${res.count}건 · 이 환경에서는 파일 저장을 열 수 없음)`;
      }
    }
  }

  openLockModal(message = null) {
    if (this.lockModal) this.lockModal.hidden = false;
    if (this.lockMessage) this.lockMessage.textContent = message || "관리 콘솔이 잠겨 있습니다 — PIN 을 입력해 잠금을 풀어 주세요.";
    if (this.lockPinInput) {
      this.lockPinInput.value = "";
      if (typeof this.lockPinInput.focus === "function") this.lockPinInput.focus();
    }
  }

  closeLockModal() {
    if (this.lockModal) this.lockModal.hidden = true;
    this._pendingRole = null;
  }

  _tryUnlock() {
    if (!this.controller) return;
    const pin = this.lockPinInput ? this.lockPinInput.value : "";
    if (this._pendingRole) {
      // 역할 전환용 PIN 확인 — 맞으면 역할을 바꾸고(잠겨 있었으면 함께 해제) 요청한 모드로 들어간다
      const target = this._pendingRole;
      const res = this.controller.selectRoleForDevice(target, { pin });
      if (res && res.ok) {
        if (this.controller.getStateSnapshot().security.locked) this.controller.unlockConsole(pin);
        this._pendingRole = null;
        this.closeLockModal();
        this.controller.setPlatformMode(target === "viewer" ? "viewer" : "admin");
      } else if (this.lockMessage) {
        this.lockMessage.textContent = (res && res.message) || "PIN 이 맞지 않습니다.";
      }
      this.syncState(this.controller.getStateSnapshot());
      return;
    }
    const res = this.controller.unlockConsole(pin);
    if (res && res.ok) {
      this.closeLockModal();
      this.controller.setPlatformMode("admin");
    } else if (this.lockMessage) {
      this.lockMessage.textContent = (res && res.message) || "PIN 이 맞지 않습니다.";
    }
    this.syncState(this.controller.getStateSnapshot());
  }

  _refreshAudit() {
    if (!this.controller) return;
    const res = this.controller.listAuditLog({
      query: this.auditFilter ? this.auditFilter.value : "",
      action: this.auditAction ? this.auditAction.value : "",
    });
    this._renderAudit(res);
  }

  _renderAudit(res) {
    this._lastAuditResult = res;
    if (!res || res.denied) {
      if (this.auditSummary) this.auditSummary.textContent = "감사 로그를 볼 권한이 없습니다.";
      if (this.auditList) this.auditList.textContent = "";
      return;
    }
    if (this.auditSummary) this.auditSummary.textContent = `총 ${res.allCount}건 · 표시 ${res.total}건 (최근 ${res.entries.length}건)`;
    if (this.auditList) {
      this.auditList.textContent = "";
      if (res.entries.length === 0) {
        const empty = document.createElement("div");
        empty.className = "audit-empty";
        empty.textContent = "기록이 없습니다 — 구역·개체·역할·잠금 같은 주요 동작이 여기에 남습니다.";
        this.auditList.appendChild(empty);
      }
      for (const entry of res.entries) {
        const row = document.createElement("div");
        row.className = `audit-row audit-${entry.result}`;
        const head = document.createElement("div");
        head.className = "audit-row-head";
        const badge = document.createElement("span");
        badge.className = "audit-action";
        badge.textContent = `${entry.actionLabel || actionLabel(entry.action)}${entry.result === "denied" ? " · 거부" : ""}`;
        const when = document.createElement("span");
        when.className = "audit-time";
        when.textContent = `${formatTime(entry.at)} · ${entry.roleLabel || entry.role}`;
        head.appendChild(badge);
        head.appendChild(when);
        const body = document.createElement("div");
        body.className = "audit-row-body";
        const parts = [];
        if (entry.target) parts.push(`대상 ${entry.target}`);
        if (entry.before || entry.after) parts.push(`${entry.before || "—"} → ${entry.after || "—"}`);
        if (entry.detail) parts.push(entry.detail);
        body.textContent = parts.join(" · ") || entry.action;
        row.appendChild(head);
        row.appendChild(body);
        this.auditList.appendChild(row);
      }
    }
    // 행위 필터 옵션 갱신
    if (this.auditAction) {
      const current = this.auditAction.value;
      const wanted = ["", ...(res.actions || [])];
      const have = Array.from(this.auditAction.options || []).map((o) => o.value);
      if (wanted.length !== have.length || wanted.some((v, i) => v !== have[i])) {
        this.auditAction.textContent = "";
        const all = document.createElement("option");
        all.value = "";
        all.textContent = "모든 행위";
        this.auditAction.appendChild(all);
        for (const action of res.actions || []) {
          const opt = document.createElement("option");
          opt.value = action;
          opt.textContent = actionLabel(action);
          this.auditAction.appendChild(opt);
        }
        this.auditAction.value = have.includes(current) ? current : "";
      }
    }
  }

  syncState(state) {
    if (!state) return;
    this._state = state;
    const security = state.security || null;
    const audit = state.audit || null;
    if (security) {
      const meta = roleMeta(security.role);
      if (this.roleSummary) {
        this.roleSummary.textContent = `현재 역할 · ${meta.icon} ${meta.label}${security.pinSet ? (security.locked ? " · 🔒 잠김" : " · PIN 잠금 준비됨") : " · PIN 없음"}`;
      }
      if (this.roleNote) this.roleNote.textContent = meta.desc;
      if (this.roleChips) {
        for (const chip of Array.from(this.roleChips.children || [])) {
          if (chip && chip.classList) chip.classList.toggle("active", chip.dataset.role === security.role);
        }
      }
      if (this.pinStatus) {
        if (!security.pinSet) this.pinStatus.textContent = "PIN 없음 — 누구나 관리 콘솔에 들어올 수 있습니다. 현장에서는 PIN 을 설정해 [잠그기]로 잠그세요.";
        else if (security.locked) this.pinStatus.textContent = "🔒 잠김 — [잠금 해제]로 PIN 을 넣어 주세요.";
        else this.pinStatus.textContent = `PIN 설정됨 (${GOVERNANCE_CONFIG.pinMinLength}~${GOVERNANCE_CONFIG.pinMaxLength}자리) · 세션 자동 잠금 ${TIMEOUT_LABELS[security.sessionTimeoutSec] || "—"}`;
      }
      if (this.btnLock) this.btnLock.disabled = !security.pinSet;
      if (this.pinCurrent) this.pinCurrent.hidden = !security.pinSet;
      if (this.timeoutSelect && document.activeElement !== this.timeoutSelect) {
        this.timeoutSelect.value = String(security.sessionTimeoutSec);
      }
      if (this.viewerUnlockChip) this.viewerUnlockChip.hidden = !security.locked;
    }
    if (audit) {
      const key = `${audit.count}|${(audit.entries || []).map((e) => e.id).join(",")}`;
      if (audit.count > 0 && (key !== this._lastAuditKey || !this._lastAuditResult)) {
        this._lastAuditKey = key;
        this._refreshAudit();
      } else if (audit.count === 0 && !this._lastAuditResult) {
        this._renderAudit({ allCount: 0, total: 0, entries: [], actions: [] });
      }
    }
  }
}
