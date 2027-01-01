// [MODULE] src/ui/setup-wizard.js — 현장 5분 셋업 마법사 UI (0.45.0)
//  - 관리 콘솔 도크의 [🧭 현장 셋업] 탭: 1 크기 → 2 스캔 → 3 신뢰도 → 4 빠른 테스트 → 5 발행 준비.
//  - 기존 자산을 그대로 재사용한다: controller.addMarkerAnchor/updateMarkerAnchor(마커 레지스트리·이력·감사),
//    controller.startMarkerScan(카메라 스캔 루프), controller.simulateMarkerRecognition/applyMarkerCode(수동 폴백),
//    state.marker.health(evaluateMarkerAnchorHealth), state.telemetry(체험 리포트 연동).
//  - 단계 규칙·문구는 src/core/setup-wizard.js 순수 모듈. DOM 은 HTML 문자열 주입 없이 textContent/createElement 만 쓴다.

import { APP_VERSION, SCHEMA_VERSION, SETUP_WIZARD_CONFIG } from "../config.js";
import {
  normalizeWizardState,
  clampWizardStep,
  clampWizardSizeMeters,
  centimetersToMeters,
  metersToCentimeters,
  describeWizardSize,
  evaluateWizardStep,
  describeHealthBadge,
  describeScanSource,
  buildWizardSummary,
  buildWizardBackup,
} from "../core/setup-wizard.js";

function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

function setHidden(el, hidden) {
  if (el) el.hidden = Boolean(hidden);
}

function clearChildren(el) {
  if (!el) return;
  if (Array.isArray(el.children)) {
    while (el.children.length > 0 && typeof el.removeChild === "function") el.removeChild(el.children[0]);
  } else {
    while (el.firstChild && typeof el.removeChild === "function") el.removeChild(el.firstChild);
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

export class SetupWizardUI {
  constructor({ controller, onPreview = null } = {}) {
    this.controller = controller || null;
    this.onPreview = onPreview;
    this.group = document.getElementById("group-setup");
    this.drawerBody = document.getElementById("drawer-body");
    this.stepsEl = document.getElementById("setup-steps");
    this.stepTitle = document.getElementById("setup-step-title");
    this.panels = [1, 2, 3, 4, 5].map((n) => document.getElementById(`setup-panel-${n}`));
    this.presetsEl = document.getElementById("setup-size-presets");
    this.sizeInput = document.getElementById("setup-size-input");
    this.sizeSummary = document.getElementById("setup-size-summary");
    this.sizeStatus = document.getElementById("setup-size-status");
    this.btnSizeApply = document.getElementById("btn-setup-size-apply");
    this.scanSummary = document.getElementById("setup-scan-summary");
    this.btnScan = document.getElementById("btn-setup-scan");
    this.btnSimulate = document.getElementById("btn-setup-simulate");
    this.codeInput = document.getElementById("setup-code-input");
    this.btnCodeApply = document.getElementById("btn-setup-code-apply");
    this.scanStatus = document.getElementById("setup-scan-status");
    this.healthBadge = document.getElementById("setup-health-badge");
    this.healthScore = document.getElementById("setup-health-score");
    this.healthSentence = document.getElementById("setup-health-sentence");
    this.healthAdvice = document.getElementById("setup-health-advice");
    this.healthTransform = document.getElementById("setup-health-transform");
    this.testSummary = document.getElementById("setup-test-summary");
    this.testList = document.getElementById("setup-test-list");
    this.btnPreview = document.getElementById("btn-setup-preview");
    this.testStatus = document.getElementById("setup-test-status");
    this.telemetryStatus = document.getElementById("setup-telemetry-status");
    this.summaryEl = document.getElementById("setup-summary");
    this.btnSave = document.getElementById("btn-setup-save");
    this.btnBackup = document.getElementById("btn-setup-backup");
    this.publishStatus = document.getElementById("setup-publish-status");
    this.stepNote = document.getElementById("setup-step-note");
    this.btnPrev = document.getElementById("btn-setup-prev");
    this.btnNext = document.getElementById("btn-setup-next");

    this._state = null;
    this._lastSig = "";
    this._status = { size: "", scan: "", test: "", publish: "" };
    this.wizard = this._loadState();
    this._bind();
    this._render();
    if (this.controller) this.syncState(this.controller.getStateSnapshot());
  }

  _loadState() {
    let raw = null;
    try {
      if (typeof window !== "undefined" && window.localStorage && typeof window.localStorage.getItem === "function") {
        const text = window.localStorage.getItem(SETUP_WIZARD_CONFIG.storageKey);
        if (text) raw = JSON.parse(text);
      }
    } catch (_) {
      raw = null;
    }
    return normalizeWizardState(raw || {});
  }

  _saveState() {
    try {
      if (typeof window !== "undefined" && window.localStorage && typeof window.localStorage.setItem === "function") {
        window.localStorage.setItem(SETUP_WIZARD_CONFIG.storageKey, JSON.stringify(this.wizard));
      }
    } catch (_) {}
  }

  _bind() {
    const on = (el, type, handler) => {
      if (el && typeof el.addEventListener === "function") el.addEventListener(type, handler);
    };
    if (this.stepsEl) {
      this.stepsEl.addEventListener("click", (event) => {
        const target = event && event.target && event.target.closest ? event.target.closest("[data-setup-step]") : null;
        if (!target) return;
        this.goToStep(Number(target.dataset.setupStep));
      });
    }
    if (this.presetsEl) {
      this.presetsEl.addEventListener("click", (event) => {
        const target = event && event.target && event.target.closest ? event.target.closest("[data-setup-size]") : null;
        if (!target) return;
        this.applySizeMeters(Number(target.dataset.setupSize));
      });
    }
    on(this.btnSizeApply, "click", () => {
      const cm = this.sizeInput ? this.sizeInput.value : "";
      this.applySizeMeters(centimetersToMeters(cm));
    });
    if (this.sizeInput) {
      this.sizeInput.addEventListener("keydown", (event) => {
        if (event && event.key === "Enter") {
          if (typeof event.preventDefault === "function") event.preventDefault();
          this.applySizeMeters(centimetersToMeters(this.sizeInput.value));
        }
      });
    }
    on(this.btnScan, "click", () => {
      if (!this.controller) return;
      const marker = this._state && this._state.marker ? this._state.marker : null;
      if (marker && marker.scanning) {
        this.controller.stopMarkerScan();
        this._status.scan = "카메라 스캔을 멈췄습니다.";
      } else {
        const res = this.controller.startMarkerScan();
        if (res && typeof res.then === "function") {
          res.then((r) => {
            if (r && r.ok === false && r.code !== "stopped") {
              this._status.scan = r.message || "카메라 QR 스캔을 시작하지 못했습니다 — 테스트 인식이나 코드 입력을 쓰세요.";
              this._render();
            }
          });
        }
      }
      this._render();
    });
    on(this.btnSimulate, "click", () => {
      if (!this.controller) return;
      this._ensureAnchor(false);
      const res = this.controller.simulateMarkerRecognition(this.wizard.markerId || null);
      if (res && res.ok) this._status.scan = "테스트(시뮬레이션) 인식으로 마커를 맞췄습니다 — 실기기에서는 카메라 스캔으로 한 번 더 확인하세요.";
      else this._status.scan = (res && res.message) || "마커를 인식하지 못했습니다 — 1단계에서 마커를 먼저 만들어 주세요.";
      this._render();
      if (this.controller) this.syncState(this.controller.getStateSnapshot());
    });
    on(this.btnCodeApply, "click", () => {
      if (!this.controller) return;
      const text = this.codeInput ? this.codeInput.value : "";
      const res = this.controller.applyMarkerCode(text);
      if (res && res.ok) {
        this._status.scan = "마커 코드로 위치를 맞췄습니다 — 자세는 테스트(시뮬레이션) 인식입니다.";
        if (this.codeInput) this.codeInput.value = "";
      } else {
        this._status.scan = (res && res.message) || "마커 코드를 찾을 수 없습니다.";
      }
      this._render();
      if (this.controller) this.syncState(this.controller.getStateSnapshot());
    });
    on(this.btnPreview, "click", () => {
      if (!this.controller) return;
      if (this.onPreview && typeof this.onPreview === "function") this.onPreview();
      else this.controller.startPreview();
      this._status.test = "미리보기를 열었습니다 — 배치된 구역·개체가 보이는지 확인하고, 체험 리포트에도 기록되는지 보세요.";
      this._render();
    });
    on(this.btnSave, "click", () => {
      if (!this.controller) return;
      const res = this.controller.saveScene();
      this._status.publish = res && res.ok ? "현재 설정을 이 브라우저에 저장했습니다 — [JSON 백업]으로 파일도 남겨 두세요." : "저장하지 못했습니다 — [JSON 백업]으로 파일을 남겨 주세요.";
      this._render();
    });
    on(this.btnBackup, "click", () => {
      if (!this.controller) return;
      const exported = this.controller.exportSceneJson();
      const st = this._state || {};
      const backup = buildWizardBackup({
        scene: exported.scene,
        wizard: this.wizard,
        marker: st.marker || null,
        counts: { zoneCount: st.zoneCount || 0, entityCount: st.entityCount || 0 },
        telemetry: st.telemetry && st.telemetry.summary ? st.telemetry.summary : null,
        appVersion: APP_VERSION,
        schemaVersion: SCHEMA_VERSION,
        now: Date.now(),
      });
      const downloaded = downloadText(backup.filename, backup.data, "application/json");
      this._status.publish = downloaded
        ? `JSON 백업을 내보냈습니다 — ${backup.filename}`
        : `백업 파일을 만들었습니다 — ${backup.filename} (이 환경에서는 파일 저장을 열 수 없음)`;
      this._render();
    });
    on(this.btnPrev, "click", () => this.goToStep(this.wizard.step - 1));
    on(this.btnNext, "click", () => this._next());
  }

  /** 마커 앵커 확보 — 선택된 마커가 있으면 크기를 반영하고, 없으면 새로 등록한다(기존 컨트롤러 경로·이력·감사 그대로) */
  _ensureAnchor(announce = true) {
    if (!this.controller) return null;
    const state = this.controller.getStateSnapshot();
    const marker = state.marker || {};
    const size = clampWizardSizeMeters(this.wizard.physicalSizeM);
    const anchors = Array.isArray(marker.anchors) ? marker.anchors : [];
    const selected = marker.selectedAnchor || null;
    const target = selected || anchors[0] || null;
    let res = null;
    if (target) {
      if (marker.selectedId !== target.id) this.controller.selectMarkerAnchor(target.id);
      if (Math.abs(Number(target.physicalSizeM) - size) > 0.0005) {
        res = this.controller.updateMarkerAnchor(target.id, { physicalSizeM: size });
        if (res && res.ok === false) {
          this._status.size = res.message || "마커 크기를 바꾸지 못했습니다.";
          return null;
        }
      }
      this.wizard.markerId = target.id;
    } else {
      res = this.controller.addMarkerAnchor({ label: `현장 마커 ${anchors.length + 1}`, physicalSizeM: size });
      if (!res || res.ok === false) {
        this._status.size = (res && res.message) || "마커 앵커를 만들지 못했습니다 — 역할·권한을 확인하세요.";
        return null;
      }
      this.wizard.markerId = res.anchor.id;
      if (announce) this._status.size = `마커 앵커를 만들었습니다 — '${res.anchor.label}' (${describeWizardSize(size)})`;
    }
    this._saveState();
    return res;
  }

  applySizeMeters(meters) {
    const size = clampWizardSizeMeters(meters);
    this.wizard.physicalSizeM = size;
    if (this.sizeInput) this.sizeInput.value = String(metersToCentimeters(size));
    const res = this._ensureAnchor(false);
    if (!this._status.size || (res && res.ok !== false)) {
      this._status.size = `마커 크기를 ${describeWizardSize(size)} 로 맞췄습니다.`;
    }
    this._saveState();
    this._render();
    if (this.controller) this.syncState(this.controller.getStateSnapshot());
  }

  goToStep(step) {
    const next = clampWizardStep(step);
    if (next === this.wizard.step) return;
    if (next > this.wizard.step) {
      // 앞 단계 블로커를 건너뛰지 않는다 — 현재 단계가 막혀 있으면 안내만 남기고 멈춘다
      const st = this._state || {};
      const verdict = evaluateWizardStep({
        step: this.wizard.step,
        wizard: this.wizard,
        marker: st.marker || null,
        scene: { zoneCount: st.zoneCount || 0, entityCount: st.entityCount || 0 },
        telemetry: st.telemetry && st.telemetry.summary ? st.telemetry.summary : null,
      });
      if (this.wizard.step === 1 && verdict.ready) this._ensureAnchor(false);
      if (!verdict.ready) {
        this._status.scan = verdict.blockers.join(" ");
        this._render();
        return;
      }
    }
    this.wizard.step = next;
    this._saveState();
    this._render();
    // 단계를 바꾸면 도구함 스크롤을 맨 위로 — 새 단계의 제목·안내가 가려지지 않게
    if (this.drawerBody) this.drawerBody.scrollTop = 0;
    if (this.controller) this.syncState(this.controller.getStateSnapshot());
  }

  _next() {
    if (this.wizard.step >= SETUP_WIZARD_CONFIG.stepCount) return;
    if (this.wizard.step === 1) {
      const pre = evaluateWizardStep({
        step: 1,
        wizard: this.wizard,
        marker: (this._state && this._state.marker) || null,
        scene: { zoneCount: (this._state && this._state.zoneCount) || 0, entityCount: (this._state && this._state.entityCount) || 0 },
      });
      if (pre.ready) this._ensureAnchor(true);
      if (this.controller) this.syncState(this.controller.getStateSnapshot());
    }
    this.goToStep(this.wizard.step + 1);
  }

  _renderSteps() {
    if (!this.stepsEl) return;
    const chips = Array.isArray(this.stepsEl.children) ? Array.from(this.stepsEl.children) : [];
    for (const chip of chips) {
      const step = Number(chip.dataset && chip.dataset.setupStep);
      if (!step) continue;
      if (chip.classList) {
        chip.classList.toggle("active", step === this.wizard.step);
        chip.classList.toggle("done", step < this.wizard.step);
      }
      if (typeof chip.setAttribute === "function") chip.setAttribute("aria-selected", step === this.wizard.step ? "true" : "false");
    }
  }

  _render() {
    const step = clampWizardStep(this.wizard.step);
    const st = this._state || {};
    const marker = st.marker || null;
    const scene = { zoneCount: st.zoneCount || 0, entityCount: st.entityCount || 0 };
    const telemetry = st.telemetry && st.telemetry.summary ? st.telemetry.summary : null;
    const verdict = evaluateWizardStep({ step, wizard: this.wizard, marker, scene, telemetry });

    this._renderSteps();
    const meta = SETUP_WIZARD_CONFIG.steps.find((s) => s.step === step) || SETUP_WIZARD_CONFIG.steps[0];
    setText(this.stepTitle, `${step}단계 · ${meta.title}`);
    this.panels.forEach((panel, index) => setHidden(panel, index + 1 !== step));

    // 1단계 — 크기
    const size = clampWizardSizeMeters(this.wizard.physicalSizeM);
    setText(this.sizeSummary, `지금 크기 · ${describeWizardSize(size)} — QR 한 변을 자로 잰 실제 길이(cm)로 넣으세요.`);
    if (this.sizeInput && (typeof document === "undefined" || document.activeElement !== this.sizeInput)) {
      this.sizeInput.value = String(metersToCentimeters(size));
    }
    const presetChips = this.presetsEl && Array.isArray(this.presetsEl.children) ? Array.from(this.presetsEl.children) : [];
    for (const chip of presetChips) {
      if (chip.classList) chip.classList.toggle("active", Math.abs(Number(chip.dataset && chip.dataset.setupSize) - size) < 0.005);
    }
    setText(this.sizeStatus, this._status.size);

    // 2단계 — 스캔
    const activeAnchor = marker && marker.activeAnchor ? marker.activeAnchor : null;
    const selectedAnchor = marker && marker.selectedAnchor ? marker.selectedAnchor : null;
    const anchor = activeAnchor || selectedAnchor;
    setText(
      this.scanSummary,
      marker && marker.applied
        ? `인식됨 — '${anchor ? anchor.label : ""}' · ${describeScanSource(marker.source)}${marker.sessionOnly ? " · 이 세션에서만 적용" : ""}`
        : anchor
          ? `준비된 마커 — '${anchor.label}' (${describeWizardSize(anchor.physicalSizeM)}). 아직 인식하지 않았습니다.`
          : "등록된 마커가 없습니다 — 1단계에서 크기를 정하면 마커를 만들어 드립니다."
    );
    if (this.btnScan) {
      const scanning = Boolean(marker && marker.scanning);
      setText(this.btnScan, scanning ? "⏹ 카메라 스캔 멈추기" : "📷 카메라로 QR 스캔");
      const supported = Boolean(marker && marker.scanSupported);
      this.btnScan.disabled = !scanning && !supported;
      this.btnScan.title = supported ? "카메라로 현장 QR 마커를 비춰 인식합니다" : "이 브라우저는 카메라 QR 인식(BarcodeDetector)을 지원하지 않습니다 — 테스트 인식·코드 입력을 쓰세요";
    }
    if (this.btnSimulate) this.btnSimulate.disabled = !marker || marker.canEdit === false && marker.count === 0;
    setText(this.scanStatus, this._status.scan || (marker && marker.scanning ? "QR 마커 스캔 중 — 현장에 붙인 QR을 카메라에 비춰 주세요." : ""));

    // 3단계 — 신뢰도
    const badge = describeHealthBadge(marker ? marker.health : null);
    if (this.healthBadge) {
      setText(this.healthBadge, badge.label);
      if (this.healthBadge.classList) {
        for (const tone of ["good", "fair", "poor", "unknown"]) this.healthBadge.classList.toggle(tone, tone === badge.tone);
      }
    }
    setText(this.healthScore, badge.scoreText);
    setText(this.healthSentence, badge.sentence);
    setText(this.healthAdvice, badge.advice && badge.advice.length ? `안내 · ${badge.advice.join(" ")}` : "");
    setText(this.healthTransform, marker && marker.transformSummary ? marker.transformSummary : "");

    // 4단계 — 빠른 테스트
    setText(this.testSummary, `배치된 구역 ${scene.zoneCount}개 · 개체 ${scene.entityCount}개`);
    if (this.testList) {
      const sig = `${scene.zoneCount}:${scene.entityCount}:${(st.inventory && st.inventory.summary) || ""}`;
      if (this.testList._sig !== sig) {
        this.testList._sig = sig;
        clearChildren(this.testList);
        const zones = (st.zoneCount || 0) > 0 ? `구역 ${scene.zoneCount}개` : "구역 없음";
        const entities = (st.entityCount || 0) > 0 ? `개체 ${scene.entityCount}개` : "개체 없음";
        for (const line of [zones, entities]) {
          const row = document.createElement("div");
          row.className = "telemetry-recent-row";
          row.textContent = line;
          this.testList.appendChild(row);
        }
      }
    }
    setText(
      this.telemetryStatus,
      telemetry
        ? `체험 리포트 연동됨 — 기록 ${telemetry.totalEvents}건 · 세션 ${telemetry.sessions} · 마커 스캔 ${telemetry.markerScans} · 완주 ${telemetry.completedSessions}${st.telemetry && st.telemetry.canView === false ? " (보기 권한 없음)" : ""}`
        : "체험 리포트 상태를 읽지 못했습니다."
    );
    setText(this.testStatus, this._status.test);

    // 5단계 — 발행 준비 요약
    const summary = buildWizardSummary({ wizard: this.wizard, marker, scene, telemetry });
    if (this.summaryEl) {
      const sig = JSON.stringify(summary.lines) + (summary.ready ? "1" : "0");
      if (this.summaryEl._sig !== sig) {
        this.summaryEl._sig = sig;
        clearChildren(this.summaryEl);
        for (const line of summary.lines) {
          const row = document.createElement("div");
          row.className = "setup-summary-row";
          const label = document.createElement("span");
          label.className = "setup-summary-label";
          label.textContent = line.label;
          const value = document.createElement("span");
          value.className = "setup-summary-value";
          value.textContent = line.value;
          row.appendChild(label);
          row.appendChild(value);
          this.summaryEl.appendChild(row);
        }
      }
    }
    setText(this.publishStatus, this._status.publish);
    if (this.btnSave) this.btnSave.disabled = !(marker && marker.canEdit);
    if (this.btnBackup) this.btnBackup.disabled = false;

    // 하단 안내 + 이전/다음
    setText(this.stepNote, verdict.blockers.length ? `⚠ ${verdict.blockers.join(" ")}` : verdict.hint);
    if (this.stepNote && this.stepNote.classList) this.stepNote.classList.toggle("blocked", verdict.blockers.length > 0);
    if (this.btnPrev) this.btnPrev.disabled = step <= 1;
    if (this.btnNext) {
      const last = step >= SETUP_WIZARD_CONFIG.stepCount;
      this.btnNext.disabled = last || !verdict.ready;
      setText(this.btnNext, last ? "준비 완료" : "다음 ▶");
    }
    this._lastSig = "";
  }

  syncState(state) {
    if (!state) return;
    this._state = state;
    this._render();
  }
}
