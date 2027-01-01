// [MODULE] src/core/setup-wizard.js — 현장 5분 셋업 마법사 순수 규칙 (0.45.0) — three·DOM 비의존
//
//  · 운영자 직원이 개발자 없이 1→5단계로 따라 하는 셋업 흐름의 '규칙·문구·판정'만 순수 함수로 담는다.
//    실제 스캔 루프·원점 보정·신뢰도 계산은 기존 markerAnchor.js 자산(resolveAnchorTransform,
//    evaluateMarkerAnchorHealth)을 그대로 재사용하고, UI(src/ui/setup-wizard.js)는 이 규칙을 그리기만 한다.
//  · 단계: 1 마커 실제 크기 → 2 QR/마커 스캔 → 3 보정량·신뢰도 확인 → 4 빠른 테스트 → 5 발행 준비 완료.

import { MARKER_CONFIG, SETUP_WIZARD_CONFIG } from "../config.js";

export const WIZARD_STEPS = SETUP_WIZARD_CONFIG.steps;
export const WIZARD_SIZE_PRESETS = SETUP_WIZARD_CONFIG.physicalSizePresets;

function toFinite(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

/** 단계 번호 1..stepCount 로 보정 */
export function clampWizardStep(step) {
  const n = Math.floor(Number(step));
  if (!Number.isFinite(n)) return 1;
  return clamp(n, 1, SETUP_WIZARD_CONFIG.stepCount);
}

/** 마커 실제 크기(m) 보정 — MARKER_CONFIG 범위(5cm~1m)로 자른다. 잘못된 값이면 기본값(20cm) */
export function clampWizardSizeMeters(value) {
  const n = toFinite(value);
  if (n === null) return SETUP_WIZARD_CONFIG.defaultPhysicalSizeM;
  return Math.round(clamp(n, MARKER_CONFIG.minPhysicalSizeM, MARKER_CONFIG.maxPhysicalSizeM) * 1000) / 1000;
}

/** cm 입력 → m (범위 밖이면 보정). UI 입력칸은 cm 로 받는다 */
export function centimetersToMeters(cm) {
  const n = toFinite(cm);
  if (n === null) return SETUP_WIZARD_CONFIG.defaultPhysicalSizeM;
  return clampWizardSizeMeters(n / 100);
}

export function metersToCentimeters(meters) {
  return Math.round(clampWizardSizeMeters(meters) * 1000) / 10;
}

/** "20cm (A4 가득)" 처럼 사람이 읽는 크기 문구 — 프리셋과 같으면 프리셋 라벨을 덧붙인다 */
export function describeWizardSize(meters) {
  const m = clampWizardSizeMeters(meters);
  const cm = Math.round(m * 100);
  const preset = WIZARD_SIZE_PRESETS.find((p) => Math.abs(p.meters - m) < 0.005);
  if (preset) return `${cm}cm (${preset.label.replace(/\s*\([^)]*\)\s*$/, "")} 기준)`;
  return `${cm}cm`;
}

/** 저장된 마법사 진행 상태 정규화 — 알 수 없는 값은 기본값으로 되돌린다 */
export function normalizeWizardState(raw = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const step = clampWizardStep(src.step);
  const physicalSizeM = clampWizardSizeMeters(src.physicalSizeM === undefined ? SETUP_WIZARD_CONFIG.defaultPhysicalSizeM : src.physicalSizeM);
  const markerId = typeof src.markerId === "string" && /^[A-Za-z0-9_-]{1,48}$/.test(src.markerId) ? src.markerId : "";
  const scanSource = typeof src.scanSource === "string" && /^[a-z_]{1,16}$/.test(src.scanSource) ? src.scanSource : "";
  return { step, physicalSizeM, markerId, scanSource };
}

/**
 * 단계 진행 가능 판정 + 막는 까닭(블로커)·안내 문구.
 * input: { step, wizard, marker(상태 스냅샷의 marker), scene:{zoneCount, entityCount}, telemetry:{totalEvents} }
 */
export function evaluateWizardStep({ step, wizard = null, marker = null, scene = null, telemetry = null } = {}) {
  const current = clampWizardStep(step);
  const wiz = normalizeWizardState(wizard || {});
  const m = marker && typeof marker === "object" ? marker : null;
  const blockers = [];
  let hint = "";

  if (current === 1) {
    const size = clampWizardSizeMeters(wiz.physicalSizeM);
    if (size < MARKER_CONFIG.minPhysicalSizeM || size > MARKER_CONFIG.maxPhysicalSizeM) {
      blockers.push(`마커 크기는 ${Math.round(MARKER_CONFIG.minPhysicalSizeM * 100)}~${Math.round(MARKER_CONFIG.maxPhysicalSizeM * 100)}cm 사이로 넣어 주세요.`);
    }
    if (m && m.canEdit === false) {
      blockers.push(m.canEditReason || "현재 역할에는 마커 앵커를 바꿀 권한이 없습니다 — 관리자·현장 기술자 역할에서 진행하세요.");
    }
    hint = `${describeWizardSize(size)} — 종이에 인쇄한 QR 한 변을 자로 재어 실제 크기를 넣으세요. A4 한 장에 크게 인쇄하면 보통 20cm 입니다.`;
  } else if (current === 2) {
    const applied = Boolean(m && m.applied);
    if (!applied) blockers.push("아직 마커를 인식하지 않았습니다 — 카메라 스캔·테스트 인식·코드 입력 중 하나로 마커를 맞춰 주세요.");
    hint = m && m.scanSupported
      ? "카메라로 현장 QR을 비추면 자동으로 인식됩니다. 카메라가 안 되면 테스트 인식이나 코드 입력으로도 진행할 수 있습니다."
      : "이 기기에서는 카메라 QR 인식(BarcodeDetector)을 쓸 수 없습니다 — [테스트 마커 인식] 또는 마커 코드 입력으로 진행하세요.";
  } else if (current === 3) {
    const health = m && m.health ? m.health : null;
    if (!health || !health.available) blockers.push("2단계에서 마커를 인식·적용하면 신뢰도가 계산됩니다.");
    else if (health.codeOk === false) blockers.push("마커 코드가 손상되었습니다 — QR을 다시 만들어 인쇄하세요.");
    else if (health.level === "poor") blockers.push("신뢰도가 '주의'입니다 — 안내를 확인하고 마커를 다시 비추거나 크기·위치를 고친 뒤 다시 오세요.");
    hint = health && health.available ? `점수 ${health.score}/100 · ${health.label}` : "아직 계산 전입니다.";
  } else if (current === 4) {
    const zones = scene && Number.isFinite(scene.zoneCount) ? scene.zoneCount : 0;
    const entities = scene && Number.isFinite(scene.entityCount) ? scene.entityCount : 0;
    if (zones === 0 && entities === 0) hint = "장면에 배치된 구역·개체가 없습니다 — [구역 추가]·[개체 배치]로 먼저 채운 뒤 미리보기로 확인하세요.";
    else hint = `배치된 구역 ${zones}개 · 개체 ${entities}개 — [미리보기로 확인]을 눌러 실제로 보이는지 확인하세요.`;
    if (telemetry && telemetry.totalEvents === 0) hint += " 체험 리포트에는 아직 기록이 없습니다(미리보기를 열면 세션 시작이 기록됩니다).";
  } else {
    hint = "발행 준비가 끝났습니다 — [현재 설정 저장]과 [JSON 백업]으로 오늘 설정을 남기세요.";
  }

  return { step: current, ready: blockers.length === 0, blockers, hint };
}

/** 앵커 신뢰도 → 운영자용 쉬운 배지·문구 (evaluateMarkerAnchorHealth 결과를 그대로 받는다) */
export function describeHealthBadge(health) {
  const h = health && typeof health === "object" ? health : null;
  if (!h || !h.available) {
    const advice = h && Array.isArray(h.advice) ? h.advice.filter(Boolean) : [];
    return {
      available: false,
      tone: "unknown",
      level: "unknown",
      label: "확인 전",
      scoreText: "점수 —",
      sentence: (h && h.label) || "아직 마커를 인식하지 않았습니다.",
      advice,
    };
  }
  const tone = h.level === "good" ? "good" : h.level === "fair" ? "fair" : "poor";
  const sentences = {
    good: "현장에 잘 맞춰져 있습니다 — 이대로 사용해도 좋습니다.",
    fair: "사용할 수 있지만 보정이 조금 있습니다 — 아래 안내를 확인해 주세요.",
    poor: "보정이 크거나 마커 상태가 좋지 않습니다 — 아래 안내를 확인하고 다시 비춰 주세요.",
  };
  return {
    available: true,
    tone,
    level: tone,
    label: tone === "good" ? "좋음" : tone === "fair" ? "보통" : "주의",
    scoreText: `점수 ${h.score}/100`,
    sentence: sentences[tone] + (h.simulated ? " (테스트 인식 결과입니다 — 실기기 카메라로 한 번 더 확인하세요.)" : ""),
    advice: Array.isArray(h.advice) ? h.advice.filter(Boolean) : [],
    score: h.score,
    simulated: Boolean(h.simulated),
    source: h.source || "",
  };
}

/** 스캔 방식 코드 → 한국어 라벨 */
export function describeScanSource(source) {
  if (source === "camera") return "카메라 QR 인식";
  if (source === "code") return "마커 코드 입력";
  if (source === "simulate") return "테스트(시뮬레이션) 인식";
  return "아직 인식 전";
}

/** 5단계 발행 준비 요약 — 라벨/값 줄 목록 */
export function buildWizardSummary({ wizard = null, marker = null, scene = null, telemetry = null } = {}) {
  const wiz = normalizeWizardState(wizard || {});
  const m = marker && typeof marker === "object" ? marker : null;
  const anchor = (m && (m.activeAnchor || m.selectedAnchor)) || null;
  const health = m && m.health ? describeHealthBadge(m.health) : describeHealthBadge(null);
  const zones = scene && Number.isFinite(scene.zoneCount) ? scene.zoneCount : 0;
  const entities = scene && Number.isFinite(scene.entityCount) ? scene.entityCount : 0;
  const events = telemetry && Number.isFinite(telemetry.totalEvents) ? telemetry.totalEvents : 0;
  const lines = [
    { label: "마커", value: anchor ? `${anchor.label} (${describeWizardSize(anchor.physicalSizeM)})` : "등록된 마커 없음" },
    { label: "연결 구역", value: anchor && anchor.zoneId ? anchor.zoneId : "연결 없음" },
    { label: "인식 방식", value: describeScanSource(m && m.source) + (m && m.simulated ? " · 실기기 재확인 권장" : "") },
    { label: "앵커 신뢰도", value: `${health.label} · ${health.scoreText}` },
    { label: "배치", value: `구역 ${zones}개 · 개체 ${entities}개` },
    { label: "체험 리포트", value: events > 0 ? `연동됨 · 기록 ${events}건` : "연동됨 · 아직 기록 없음" },
    { label: "마커 크기 입력", value: describeWizardSize(wiz.physicalSizeM) },
  ];
  return { lines, ready: Boolean(anchor && m && m.applied) };
}

/** 5단계 JSON 백업 페이로드 — 장면 JSON(마커 앵커 포함) + 셋업 설정 + 요약을 한 파일로 */
export function buildWizardBackup({ scene = null, wizard = null, marker = null, counts = null, telemetry = null, appVersion = "", schemaVersion = null, now = Date.now() } = {}) {
  const wiz = normalizeWizardState(wizard || {});
  const m = marker && typeof marker === "object" ? marker : null;
  const anchor = (m && (m.activeAnchor || m.selectedAnchor)) || null;
  const summary = buildWizardSummary({ wizard: wiz, marker: m, scene: counts, telemetry });
  let iso = "";
  try {
    iso = new Date(now).toISOString();
  } catch (_) {
    iso = "";
  }
  const payload = {
    format: SETUP_WIZARD_CONFIG.backupFormat,
    version: SETUP_WIZARD_CONFIG.backupVersion,
    exportedAt: iso,
    appVersion: appVersion || "",
    schemaVersion,
    wizard: wiz,
    marker: anchor
      ? {
          id: anchor.id,
          label: anchor.label,
          zoneId: anchor.zoneId || null,
          physicalSizeM: anchor.physicalSizeM,
          yawDeg: anchor.yawDeg,
          worldOffset: anchor.worldOffset ? { ...anchor.worldOffset } : null,
          codePayload: anchor.codePayload || "",
          applied: Boolean(m && m.applied),
          source: (m && m.source) || "",
          health: m && m.health && m.health.available ? { score: m.health.score, level: m.health.level, label: m.health.label } : null,
        }
      : null,
    summary: summary.lines,
    scene: scene || null,
  };
  const stamp = iso ? iso.slice(0, 19).replace(/[:T]/g, "-") : "setup";
  return { filename: `ar-space-setup-${stamp}.json`, data: JSON.stringify(payload, null, 2) };
}
