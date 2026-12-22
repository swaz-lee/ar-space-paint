// [MODULE] src/ui/ai-command.js — AI 명령 패널 UI (0.35.0): 자연어 입력·예시 칩 → Plan Preview Card → [실행]/[취소] → 결과·실행 기록·되돌리기
//  - 읽기 전용 명령(장면 요약·진단·목록)은 실행 버튼 없이 결과를 바로 보여 준다.
//  - 접이식 [외부 AI 연결 설정]은 선택 사항 — 키는 브라우저 localStorage 에만 저장하고 [외부 AI로 해석]을 누를 때만 전송한다.
//  DOM 을 직접 만들고 이벤트를 위임 처리하므로 헤드리스 FakeEl 테스트와 실제 브라우저에서 같은 코드가 돈다.

import { AI_COMMAND_CONFIG } from "../config.js";

function providerMeta(providerId) {
  return AI_COMMAND_CONFIG.providers.find((item) => item.id === providerId) || AI_COMMAND_CONFIG.providers[0];
}

function formatTime(ms) {
  try {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  } catch (_) {
    return "";
  }
}

export class AICommandUI {
  constructor({ controller } = {}) {
    this.controller = controller || null;
    this.root = document.getElementById("group-ai");
    this.input = document.getElementById("ai-command-input");
    this.btnPlan = document.getElementById("btn-ai-plan");
    this.previewEl = document.getElementById("ai-preview");
    this.resultEl = document.getElementById("ai-result");
    this.logEl = document.getElementById("ai-log");
    this.btnUndo = document.getElementById("btn-ai-undo");
    this.plannerBadge = document.getElementById("ai-planner-badge");
    this.chips =
      typeof document.querySelectorAll === "function" ? Array.from(document.querySelectorAll("[data-ai-command]")) : [];
    // 외부 AI 연결 설정(접이식·선택 사항)
    this.external = document.getElementById("ai-external");
    this.externalNoticeEl = document.getElementById("ai-external-notice");
    this.providerSel = document.getElementById("ai-provider");
    this.endpointInput = document.getElementById("ai-endpoint");
    this.modelInput = document.getElementById("ai-model");
    this.apiKeyInput = document.getElementById("ai-api-key");
    this.btnSaveExternal = document.getElementById("btn-ai-save-external");
    this.btnClearExternal = document.getElementById("btn-ai-clear-external");
    this.btnExternalRun = document.getElementById("btn-ai-external-run");
    this.externalStatusEl = document.getElementById("ai-external-status");

    this._pending = null;
    this._lastLogSig = "";
    this._externalBusy = false;

    this._bind();
    if (this.externalNoticeEl) this.externalNoticeEl.textContent = AI_COMMAND_CONFIG.privacyNotice;
    this._applyProviderDefaults(true);
    if (this.controller && typeof this.controller.getExternalAIConfig === "function") {
      const info = this.controller.getExternalAIConfig();
      const cfg = info && info.config;
      if (cfg && cfg.provider) {
        if (this.providerSel) this.providerSel.value = cfg.provider;
        this._applyProviderDefaults(false);
        if (cfg.endpoint && this.endpointInput) this.endpointInput.value = cfg.endpoint;
        if (cfg.model && this.modelInput) this.modelInput.value = cfg.model;
      }
    }
    this._renderExternalStatus();
    this.renderLog();
    if (this.controller) this.syncState(this.controller.getStateSnapshot());
  }

  // ===================== 이벤트 연결 =====================

  _bind() {
    if (this.btnPlan && typeof this.btnPlan.addEventListener === "function") {
      this.btnPlan.addEventListener("click", () => this.submit());
    }
    if (this.input && typeof this.input.addEventListener === "function") {
      this.input.addEventListener("keydown", (event) => {
        if (event && event.key === "Enter") {
          if (typeof event.preventDefault === "function") event.preventDefault();
          this.submit();
        }
      });
    }
    for (const chip of this.chips) {
      if (!chip || typeof chip.addEventListener !== "function") continue;
      chip.addEventListener("click", () => {
        const command = chip.dataset && chip.dataset.aiCommand ? chip.dataset.aiCommand : chip.textContent;
        if (this.input) this.input.value = command;
        this.submit(command);
      });
    }
    if (this.previewEl && typeof this.previewEl.addEventListener === "function") {
      this.previewEl.addEventListener("click", (event) => {
        const target = event && event.target ? event.target : null;
        const action = target && target.dataset ? target.dataset.aiAction : null;
        if (action === "run") this.confirm();
        else if (action === "cancel") this.cancel();
        else if (target && target.dataset && target.dataset.aiCommand) {
          if (this.input) this.input.value = target.dataset.aiCommand;
          this.submit(target.dataset.aiCommand);
        }
      });
    }
    if (this.btnUndo && typeof this.btnUndo.addEventListener === "function") {
      this.btnUndo.addEventListener("click", () => this.undoLast());
    }
    if (this.providerSel && typeof this.providerSel.addEventListener === "function") {
      this.providerSel.addEventListener("change", () => this._applyProviderDefaults(false));
    }
    if (this.btnSaveExternal && typeof this.btnSaveExternal.addEventListener === "function") {
      this.btnSaveExternal.addEventListener("click", () => this.saveExternal());
    }
    if (this.btnClearExternal && typeof this.btnClearExternal.addEventListener === "function") {
      this.btnClearExternal.addEventListener("click", () => this.clearExternal());
    }
    if (this.btnExternalRun && typeof this.btnExternalRun.addEventListener === "function") {
      this.btnExternalRun.addEventListener("click", () => this.submitExternal());
    }
  }

  // ===================== 명령 해석 → 미리보기/실행 =====================

  submit(explicitText = null) {
    if (!this.controller) return null;
    const text = String(explicitText !== null ? explicitText : this.input && this.input.value ? this.input.value : "").trim();
    if (!text) {
      this.showNote("명령을 입력해 주세요 — 예: 안내 위젯 추가해줘");
      return null;
    }
    const plan = this.controller.planAICommand(text);
    return this.handlePlan(plan);
  }

  handlePlan(plan) {
    if (!this.controller) return null;
    if (!plan || !plan.ok) {
      this._pending = null;
      this.showPlanResult(plan);
      return plan;
    }
    const preview = this.controller.previewAIPlan(plan);
    if (preview.readOnly) {
      // 읽기 전용 질의는 결과를 바로 보여 준다
      const outcome = this.controller.executeAIPlan(plan, { preview });
      this._pending = null;
      this.hidePreview();
      this.renderResult(outcome);
      this.renderLog();
      this.syncState(this.controller.getStateSnapshot());
      return outcome;
    }
    this._pending = { plan, preview };
    this.hideResult();
    this.showPreviewCard(plan, preview);
    return preview;
  }

  confirm() {
    if (!this.controller || !this._pending) return null;
    const { plan, preview } = this._pending;
    if (!preview.canExecute) {
      this.showNote("충돌/오류가 있어 실행할 수 없습니다 — [취소] 후 명령을 고쳐 주세요.");
      return null;
    }
    const outcome = this.controller.executeAIPlan(plan, { preview });
    this._pending = null;
    this.hidePreview();
    this.renderResult(outcome);
    this.renderLog();
    this.syncState(this.controller.getStateSnapshot());
    return outcome;
  }

  cancel() {
    this._pending = null;
    this.hidePreview();
    this.showNote("취소했습니다 — 장면은 바뀌지 않았습니다.");
    return true;
  }

  undoLast() {
    if (!this.controller) return false;
    const snapshot = this.controller.getStateSnapshot();
    if (!snapshot.history || !snapshot.history.canUndo) {
      this.showNote("되돌릴 작업이 없습니다.");
      return false;
    }
    const label = snapshot.history.undoLabel || "직전 작업";
    const ok = this.controller.undoHistory();
    if (ok) {
      this.hidePreview();
      this.renderResult({ ok: true, results: [], message: `되돌렸습니다 — ${label} 취소`, undoRecorded: false, readOnly: false });
      this.renderLog();
    }
    this.syncState(this.controller.getStateSnapshot());
    return ok;
  }

  // ===================== 외부 AI 연결 설정 =====================

  _applyProviderDefaults(force) {
    const provider = this.providerSel && this.providerSel.value ? this.providerSel.value : "gemini";
    const meta = providerMeta(provider);
    if (this.endpointInput) {
      if (force || !this.endpointInput.value) this.endpointInput.value = meta.defaultEndpoint;
      this.endpointInput.placeholder = meta.defaultEndpoint;
    }
    if (this.modelInput) {
      if (force || !this.modelInput.value) this.modelInput.value = meta.defaultModel;
      this.modelInput.placeholder = meta.defaultModel;
    }
    if (this.apiKeyInput) this.apiKeyInput.placeholder = "비워 두면 저장된 키 유지";
  }

  saveExternal() {
    if (!this.controller) return null;
    const provider = this.providerSel && this.providerSel.value ? this.providerSel.value : "gemini";
    const meta = providerMeta(provider);
    const endpoint = this.endpointInput && this.endpointInput.value ? this.endpointInput.value.trim() : meta.defaultEndpoint;
    const model = this.modelInput && this.modelInput.value ? this.modelInput.value.trim() : meta.defaultModel;
    const apiKey = this.apiKeyInput && this.apiKeyInput.value ? this.apiKeyInput.value.trim() : "";
    const result = this.controller.saveExternalAIConfig({ provider, endpoint, model, apiKey });
    if (this.apiKeyInput) this.apiKeyInput.value = "";
    this._renderExternalStatus(result && result.saved ? "저장됨" : "저장하지 못했습니다 — 브라우저 저장소를 쓸 수 없습니다");
    this.syncState(this.controller.getStateSnapshot());
    return result;
  }

  clearExternal() {
    if (!this.controller) return null;
    const result = this.controller.clearExternalAIConfig();
    if (this.apiKeyInput) this.apiKeyInput.value = "";
    this._renderExternalStatus("키를 삭제했습니다");
    this.syncState(this.controller.getStateSnapshot());
    return result;
  }

  async submitExternal() {
    if (!this.controller || this._externalBusy) return null;
    const text = this.input && this.input.value ? this.input.value.trim() : "";
    if (!text) {
      this.showNote("명령을 입력해 주세요 — 예: 안내 위젯 추가해줘");
      return null;
    }
    this._externalBusy = true;
    if (this.btnExternalRun) this.btnExternalRun.textContent = "해석 중…";
    let plan = null;
    try {
      plan = await this.controller.planAICommandExternal(text);
    } catch (err) {
      plan = {
        ok: false,
        source: "external",
        input: text,
        clarify: `외부 AI 요청 중 오류: ${err && err.message ? err.message : "알 수 없는 오류"}`,
        errors: [{ code: "network_error", message: `외부 AI 요청 중 오류: ${err && err.message ? err.message : "알 수 없는 오류"}` }],
        suggestions: [],
      };
    }
    this._externalBusy = false;
    if (this.btnExternalRun) this.btnExternalRun.textContent = "외부 AI로 해석";
    return this.handlePlan(plan);
  }

  _renderExternalStatus(prefix = "") {
    if (!this.externalStatusEl || !this.controller) return;
    const info = this.controller.getExternalAIConfig();
    const head = prefix ? `${prefix} — ` : "";
    this.externalStatusEl.textContent = `${head}${info.summary}`;
  }

  // ===================== 렌더링 =====================

  _clear(el) {
    if (!el || typeof document === "undefined" || typeof document.createElement !== "function") return;
    if (Array.isArray(el.children)) {
      while (el.children.length > 0 && typeof el.removeChild === "function") el.removeChild(el.children[0]);
      return;
    }
    while (el.firstChild && typeof el.removeChild === "function") el.removeChild(el.firstChild);
  }

  _make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  hidePreview() {
    if (this.previewEl) {
      this.previewEl.hidden = true;
      this._clear(this.previewEl);
    }
  }

  hideResult() {
    if (this.resultEl) {
      this.resultEl.hidden = true;
      this._clear(this.resultEl);
    }
  }

  showNote(text) {
    if (!this.resultEl) return;
    this._clear(this.resultEl);
    this.resultEl.hidden = false;
    this.resultEl.appendChild(this._make("div", "ai-result-note", text));
  }

  /** 해석 실패·모호한 입력 — 질문과 예시 명령 버튼을 보여 준다 */
  showPlanResult(plan) {
    if (!this.previewEl) return;
    this.hidePreview();
    this.hideResult();
    this.previewEl.hidden = false;
    const card = this._make("div", "ai-card ai-card-muted");
    const clarify = (plan && plan.clarify) || "명령을 이해하지 못했습니다.";
    card.appendChild(this._make("div", "ai-card-title", plan && plan.ambiguous ? "확인이 필요합니다" : "명령을 해석하지 못했습니다"));
    card.appendChild(this._make("div", "ai-card-summary", clarify));
    const errors = (plan && Array.isArray(plan.errors) ? plan.errors : []).filter(
      (error) => error && error.message && error.message !== clarify
    );
    for (const error of errors) {
      card.appendChild(this._make("div", "ai-conflict", `⛔ ${error.message}`));
    }
    const suggestions = (plan && Array.isArray(plan.suggestions) ? plan.suggestions : []).slice(0, 6);
    if (suggestions.length > 0) {
      const row = this._make("div", "chip-group ai-suggestions");
      for (const item of suggestions) {
        const btn = this._make("button", "chip-btn ai-suggestion-btn", item.label || item.command);
        btn.type = "button";
        btn.dataset.aiCommand = item.command;
        row.appendChild(btn);
      }
      card.appendChild(row);
    }
    this.previewEl.appendChild(card);
    if (typeof this.previewEl.scrollIntoView === "function") {
      try {
        this.previewEl.scrollIntoView({ block: "nearest" });
      } catch (_) {}
    }
  }

  /** Plan Preview Card — 정확한 구조화 도구 호출(toolCalls)·대상·경고·충돌 + [실행]/[취소] */
  showPreviewCard(plan, preview) {
    if (!this.previewEl) return;
    this._clear(this.previewEl);
    this.previewEl.hidden = false;
    const card = this._make("div", "ai-card");
    const head = this._make("div", "ai-card-head");
    head.appendChild(
      this._make("div", "ai-card-title", `계획 미리보기 · ${plan.title || "명령"}`)
    );
    head.appendChild(
      this._make("span", "ai-badge", plan.source === "external" ? "외부 AI" : "내장 파서")
    );
    card.appendChild(head);
    const summary = preview.summary || plan.summary || "";
    if (summary) card.appendChild(this._make("div", "ai-card-summary", summary));

    // 모바일 세로 화면에서 스크롤 없이 바로 누를 수 있게 [실행]/[취소]를 카드 위쪽에 둔다
    const actions = this._make("div", "ai-actions");
    if (preview.canExecute) {
      const runBtn = this._make("button", "chip-btn ai-run-btn", "실행");
      runBtn.type = "button";
      runBtn.dataset.aiAction = "run";
      actions.appendChild(runBtn);
    }
    const cancelBtn = this._make("button", "chip-btn", "취소");
    cancelBtn.type = "button";
    cancelBtn.dataset.aiAction = "cancel";
    actions.appendChild(cancelBtn);
    if (preview.canExecute) {
      actions.appendChild(this._make("span", "ai-hint", "실행 후 [되돌리기]로 되돌릴 수 있습니다"));
    }
    card.appendChild(actions);
    if (!preview.canExecute) {
      card.appendChild(this._make("div", "ai-conflict", "⛔ 충돌/오류가 있어 실행할 수 없습니다 — [취소] 후 명령을 고쳐 주세요."));
    }

    const steps = Array.isArray(preview.steps) ? preview.steps : [];
    steps.forEach((step, index) => {
      const block = this._make("div", `ai-step${step.ok ? "" : " ai-step-blocked"}`);
      block.appendChild(
        this._make("div", "ai-step-title", `${index + 1}. ${step.tool} · ${step.title || ""}${step.write ? " (쓰기)" : " (읽기)"}`)
      );
      if (step.preview) block.appendChild(this._make("div", "ai-step-preview", step.preview));
      if (step.targetLabel) block.appendChild(this._make("div", "ai-step-target", `대상: ${step.targetLabel}`));
      for (const warning of step.warnings || []) {
        block.appendChild(this._make("div", "ai-warning", `⚠ ${warning}`));
      }
      for (const conflict of step.conflicts || []) {
        block.appendChild(this._make("div", "ai-conflict", `⛔ ${conflict}`));
      }
      if (step.error && (!step.conflicts || step.conflicts.length === 0)) {
        block.appendChild(this._make("div", "ai-conflict", `⛔ ${step.error.message}`));
      }
      block.appendChild(this._make("pre", "ai-code", JSON.stringify({ tool: step.tool, params: step.params }, null, 2)));
      card.appendChild(block);
    });
    this.previewEl.appendChild(card);
    if (typeof this.previewEl.scrollIntoView === "function") {
      try {
        this.previewEl.scrollIntoView({ block: "nearest" });
      } catch (_) {}
    }
  }

  /** 실행 결과 카드 — 읽기 전용 질의의 답도 여기에 나온다 */
  renderResult(outcome) {
    if (!this.resultEl || !outcome) return;
    this._clear(this.resultEl);
    this.resultEl.hidden = false;
    const card = this._make("div", `ai-card ai-result-card${outcome.ok ? "" : " ai-card-blocked"}`);
    card.appendChild(this._make("div", "ai-card-title", outcome.ok ? "실행 결과" : "실행하지 못했습니다"));
    if (outcome.ok && Array.isArray(outcome.results) && outcome.results.length > 0) {
      for (const item of outcome.results) {
        card.appendChild(this._make("div", "ai-result-line", `✓ ${item.message}`));
      }
      if (!outcome.readOnly && outcome.undoRecorded) {
        card.appendChild(this._make("div", "ai-hint", "이력에 기록됨 — [되돌리기]로 되돌릴 수 있습니다."));
      }
      if (outcome.readOnly) card.appendChild(this._make("div", "ai-hint", "읽기 전용 — 장면은 바뀌지 않았습니다."));
    } else {
      card.appendChild(this._make("div", "ai-result-line", outcome.message || "실행하지 못했습니다."));
    }
    this.resultEl.appendChild(card);
  }

  renderLog() {
    if (!this.logEl || !this.controller) return;
    const log = typeof this.controller.getAILog === "function" ? this.controller.getAILog() : [];
    const signature = JSON.stringify(log.map((entry) => `${entry.id}:${entry.summary}`));
    if (signature === this._lastLogSig) return;
    this._lastLogSig = signature;
    this._clear(this.logEl);
    if (log.length === 0) {
      this.logEl.appendChild(this._make("div", "hud-note ai-log-empty", "아직 실행 기록이 없습니다."));
      return;
    }
    for (const entry of log) {
      const row = this._make("div", "ai-log-row");
      const source = entry.source === "external" ? "외부 AI" : "내장";
      row.appendChild(
        this._make(
          "div",
          "ai-log-line",
          `[${formatTime(entry.at)}] ${source} · “${entry.input}” → ${entry.readOnly ? "조회" : "실행"} · ${entry.summary}`
        )
      );
      this.logEl.appendChild(row);
    }
  }

  /** 컨트롤러 상태 변화 반영 — [되돌리기] 활성 상태·배지·기록 */
  syncState(state) {
    if (state && state.ai) {
      if (this.plannerBadge) {
        this.plannerBadge.textContent = state.ai.externalConfigured
          ? `${AI_COMMAND_CONFIG.externalLabel} · 기본 ${AI_COMMAND_CONFIG.builtinLabel}`
          : AI_COMMAND_CONFIG.builtinLabel;
      }
    }
    if (this.btnUndo) {
      const canUndo = Boolean(state && state.history && state.history.canUndo);
      this.btnUndo.disabled = !canUndo;
      if (this.btnUndo.title !== undefined) {
        this.btnUndo.title = canUndo && state.history.undoLabel ? `되돌리기: ${state.history.undoLabel}` : "되돌리기";
      }
    }
    this.renderLog();
  }
}
