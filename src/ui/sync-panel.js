// [MODULE] src/ui/sync-panel.js — 동기화·변경분(Patch) 패널 UI (0.38.0)
//  - 장면·공유 탭 안의 [동기화·변경분(Patch)] 접이식 블록.
//  - 저장 어댑터 상태(로컬 / 원격 계약·미연동), [변경분 내보내기], [변경분 가져오기](파일),
//    받은 패치의 충돌 미리보기 + 충돌 정책(로컬 유지 / 들어오는 값) + [병합 적용]/[취소].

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

function brief(value, max = 34) {
  if (value === null || value === undefined) return "—";
  let text;
  if (typeof value === "string") text = value;
  else if (typeof value === "number" || typeof value === "boolean") text = String(value);
  else {
    try {
      text = JSON.stringify(value);
    } catch (_) {
      text = String(value);
    }
  }
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function opLabel(op) {
  return op === "add" ? "추가" : op === "remove" ? "삭제" : "수정";
}

export class SyncPanelUI {
  constructor({ controller } = {}) {
    this.controller = controller || null;
    this.syncStatus = document.getElementById("sync-status");
    this.adapterSelect = document.getElementById("sync-adapter-select");
    this.btnExport = document.getElementById("btn-patch-export");
    this.btnImport = document.getElementById("btn-patch-import");
    this.importFile = document.getElementById("patch-import-file");
    this.previewEl = document.getElementById("patch-preview");
    this._lastPreviewKey = "";
    this._busy = false;
    this._bind();
    if (this.controller) this.syncState(this.controller.getStateSnapshot());
  }

  _bind() {
    const on = (el, type, handler) => {
      if (el && typeof el.addEventListener === "function") el.addEventListener(type, handler);
    };
    on(this.btnExport, "click", () => {
      if (!this.controller) return;
      const res = this.controller.exportScenePatch();
      this.syncState(this.controller.getStateSnapshot());
      if (res && res.ok) {
        const downloaded = downloadText(res.filename, res.json, "application/json");
        if (this.syncStatus) {
          this.syncStatus.textContent = downloaded
            ? `변경분 내보냄 — ${res.filename} (${res.json.length.toLocaleString()}바이트)`
            : `변경분 준비됨 — ${res.filename} (이 환경에서는 파일 저장을 열 수 없음)`;
        }
      }
    });
    on(this.btnImport, "click", () => {
      if (this.importFile && typeof this.importFile.click === "function") this.importFile.click();
    });
    on(this.importFile, "change", async (event) => {
      const input = event && event.target ? event.target : this.importFile;
      const file = input && input.files && input.files[0] ? input.files[0] : null;
      if (!file || !this.controller) return;
      try {
        const text = typeof file.text === "function" ? await file.text() : "";
        if (!text) {
          if (this.syncStatus) this.syncStatus.textContent = "파일을 읽지 못했습니다.";
        } else {
          this.controller.importScenePatch(text);
        }
      } catch (err) {
        if (this.syncStatus) this.syncStatus.textContent = `패치 파일을 읽지 못했습니다 (${err && err.message ? err.message : "오류"}).`;
      }
      try {
        input.value = "";
      } catch (_) {}
      this.syncState(this.controller.getStateSnapshot());
    });
    on(this.adapterSelect, "change", async () => {
      if (!this.controller) return;
      const wanted = this.adapterSelect.value;
      this._busy = true;
      const res = await this.controller.setSyncAdapter(wanted);
      this._busy = false;
      if (!res || !res.ok) {
        this.adapterSelect.value = "local";
        if (this.syncStatus) this.syncStatus.textContent = (res && res.message) || "원격 동기화 서버가 아직 연동되지 않았습니다 — 어댑터 계약만 준비됨.";
      }
      this.syncState(this.controller.getStateSnapshot());
    });
    on(this.previewEl, "click", (event) => {
      const target = event && event.target && event.target.closest ? event.target.closest("[data-patch-action]") : null;
      if (!target || !this.controller) return;
      const action = target.dataset.patchAction;
      if (action === "apply") {
        const select = this.previewEl.querySelector ? this.previewEl.querySelector("#patch-conflict-policy") : null;
        const policy = select ? select.value : "local";
        const res = this.controller.applyScenePatchMerge({ conflictPolicy: policy });
        this._lastPreviewKey = "";
        this.syncState(this.controller.getStateSnapshot());
        if (res && res.ok && this.syncStatus) {
          this.syncStatus.textContent = `병합 완료 — 적용 ${res.applied.length}건 · 충돌 ${res.conflicts.length}건(${res.policy === "incoming" ? "들어오는 값" : "로컬 유지"}) · r${res.revision}`;
        }
        return;
      } else if (action === "cancel") {
        this.controller.discardScenePatch();
      }
      this._lastPreviewKey = "";
      this.syncState(this.controller.getStateSnapshot());
    });
  }

  _make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }

  _renderPreview(preview) {
    if (!this.previewEl) return;
    this.previewEl.textContent = "";
    if (!preview) {
      this.previewEl.hidden = true;
      return;
    }
    this.previewEl.hidden = false;
    const c = preview.counts || { add: 0, update: 0, remove: 0, conflicts: 0, changes: 0 };
    this.previewEl.appendChild(this._make("div", "patch-title", `받은 변경분 — r${preview.baseRevision ?? "?"} → r${preview.targetRevision ?? "?"}${preview.sameProject ? "" : " · 다른 프로젝트의 패치"}`));
    this.previewEl.appendChild(
      this._make(
        "div",
        "hud-note",
        `적용 가능 ${c.changes}건 (추가 ${c.add} · 수정 ${c.update} · 삭제 ${c.remove})${c.conflicts > 0 ? ` · ⚠ 충돌 ${c.conflicts}건` : " · 충돌 없음"}`
      )
    );
    const changesEl = this._make("div", "patch-changes");
    for (const ch of (preview.changes || []).slice(0, 10)) {
      const row = this._make("div", "patch-change", `+ ${opLabel(ch.op)} · ${ch.typeLabel || ch.type} · ${ch.label || ch.id}${ch.fields && ch.fields.length ? ` (${ch.fields.join(", ")})` : ""}`);
      changesEl.appendChild(row);
    }
    if ((preview.changes || []).length > 10) changesEl.appendChild(this._make("div", "patch-change", `… 외 ${preview.changes.length - 10}건`));
    this.previewEl.appendChild(changesEl);

    if ((preview.conflicts || []).length > 0) {
      const conflictsEl = this._make("div", "patch-conflicts");
      conflictsEl.appendChild(this._make("div", "patch-conflicts-title", `⚠ 충돌 ${preview.conflicts.length}건 — 양쪽이 같은 필드를 다르게 바꿨습니다`));
      for (const cf of preview.conflicts.slice(0, 12)) {
        const row = this._make("div", "patch-conflict");
        row.appendChild(this._make("div", "patch-conflict-head", `${cf.typeLabel || cf.type} · ${cf.label || cf.id} · ${cf.field}`));
        row.appendChild(this._make("div", "patch-conflict-values", `로컬 ${brief(cf.local)} / 들어오는 값 ${brief(cf.incoming)}`));
        conflictsEl.appendChild(row);
      }
      if (preview.conflicts.length > 12) conflictsEl.appendChild(this._make("div", "patch-conflict", `… 외 ${preview.conflicts.length - 12}건`));
      this.previewEl.appendChild(conflictsEl);

      const policyLabel = this._make("label", "ctx-field");
      policyLabel.appendChild(this._make("span", "", "충돌 처리"));
      const select = document.createElement("select");
      select.id = "patch-conflict-policy";
      select.className = "text-input";
      for (const [value, text] of [
        ["local", "로컬 값 유지 (안전·기본)"],
        ["incoming", "들어오는 값으로 덮기"],
      ]) {
        const opt = document.createElement("option");
        opt.value = value;
        opt.textContent = text;
        select.appendChild(opt);
      }
      policyLabel.appendChild(select);
      this.previewEl.appendChild(policyLabel);
    }

    const row = this._make("div", "chip-group");
    const apply = this._make("button", "chip-btn patch-apply", "병합 적용");
    apply.type = "button";
    apply.dataset.patchAction = "apply";
    const cancel = this._make("button", "chip-btn", "취소");
    cancel.type = "button";
    cancel.dataset.patchAction = "cancel";
    row.appendChild(apply);
    row.appendChild(cancel);
    this.previewEl.appendChild(row);
  }

  syncState(state) {
    if (!state || !state.sync) return;
    const sync = state.sync;
    if (this.adapterSelect && !this._busy && document.activeElement !== this.adapterSelect) {
      this.adapterSelect.value = sync.adapterId || "local";
    }
    const adapter = sync.adapter || {};
    const base = sync.base || {};
    const pending = sync.pendingPatch || null;
    if (this.syncStatus && !pending) {
      const last = sync.lastExport || null;
      const lastText = last ? ` · 최근 내보냄 r${last.baseRevision ?? "?"}→r${last.targetRevision ?? "?"}` : "";
      this.syncStatus.textContent = `${adapter.label || "로컬 저장소"}${adapter.connected === false ? " (연결 안 됨)" : ""} · 변경분 기준 r${base.revision ?? "?"} · 원격 서버 미연동(어댑터 계약 준비됨)${lastText}`;
    }
    if (pending) {
      const key = `${pending.createdAt}|${pending.counts ? pending.counts.changes : 0}|${pending.counts ? pending.counts.conflicts : 0}|${pending.targetRevision}`;
      if (key !== this._lastPreviewKey) {
        this._lastPreviewKey = key;
        this._renderPreview(pending);
      }
    } else if (this.previewEl && !this.previewEl.hidden) {
      this._lastPreviewKey = "";
      this._renderPreview(null);
    }
  }
}
