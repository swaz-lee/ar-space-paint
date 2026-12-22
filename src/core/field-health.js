// [MODULE] src/core/field-health.js — 현장 안정성(0.40.0): 앵커 신뢰도·드리프트 진단, 성능 예산 가드, 세이프 모드 판단
//  three 비의존 순수 모듈 — 컨트롤러와 테스트가 같은 함수를 쓴다.
//
//  · 앵커 신뢰도: GPS fix 정확도 + 최근 fix 표본의 흔들림(드리프트) + 보정량 + 갱신 경과로 0~100 점을 추정한다.
//    웹 MVP 의 추정치이며 실제 SLAM/클라우드 앵커 신뢰도는 아니다(문서에 명시).
//  · 성능 예산: 개체·구역·획·점·모델·자산의 추정 메모리와 개수로 경고(warn)/초과(over)를 판단하고
//    세이프 모드·오래된 획 정리 같은 실행 가능한 대안을 제시한다.

import { FIELD_CONFIG } from "../config.js";

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function fmt(value) {
  return (Number(value) || 0).toFixed(1);
}

/** lat/lon 표본 → 미터 평면 근사(동·북) — 짧은 거리(수 m~수십 m)에서 오차 < 1% */
function sampleToLocalMeters(samples) {
  if (!Array.isArray(samples) || samples.length === 0) return [];
  const first = samples[0];
  const lat0 = Number(first.lat);
  const lon0 = Number(first.lon);
  if (!Number.isFinite(lat0) || !Number.isFinite(lon0)) return [];
  const mPerLat = 110540;
  const mPerLon = 111320 * Math.cos((lat0 * Math.PI) / 180);
  return samples
    .filter((s) => s && Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lon)))
    .map((s) => [(Number(s.lon) - lon0) * mPerLon, (Number(s.lat) - lat0) * mPerLat]);
}

/** 최근 fix 표본의 최대 흔들림 — 평균에서 가장 먼 표본 거리(± spread) */
export function estimateAnchorDrift(samples = []) {
  const pts = sampleToLocalMeters(samples);
  if (pts.length < 2) return { driftM: null, sampleCount: pts.length };
  let mx = 0;
  let my = 0;
  for (const [x, y] of pts) {
    mx += x;
    my += y;
  }
  mx /= pts.length;
  my /= pts.length;
  let maxDist = 0;
  for (const [x, y] of pts) maxDist = Math.max(maxDist, Math.hypot(x - mx, y - my));
  // 표본 흩어짐(평균에서 가장 먼 거리)의 2배를 흔들림 폭으로 본다
  return { driftM: round2(maxDist * 2), sampleCount: pts.length };
}

/**
 * 앵커 신뢰도 평가.
 * input: { snapshot (GeoAnchorManager.snapshot()), samples:[{lat,lon,at}], lastFixAt, nowMs }
 */
export function evaluateAnchorConfidence(input = {}, config = FIELD_CONFIG.anchor) {
  const snapshot = input.snapshot || null;
  const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const lastFixAt = Number.isFinite(input.lastFixAt) ? input.lastFixAt : Number.isFinite(input.sampleAt) ? input.sampleAt : null;
  const hasFix = Boolean(snapshot && Number.isFinite(snapshot.latitude) && Number.isFinite(snapshot.longitude) && snapshot.status !== "off" && snapshot.status !== "denied" && snapshot.status !== "unavailable");
  if (!hasFix) {
    return {
      available: false,
      status: snapshot ? snapshot.status : "off",
      simulated: false,
      score: 0,
      level: "unknown",
      label: "위치 꺼짐",
      confidenceLabel: "기준점 고정(위치 보정 꺼짐)",
      accuracyM: null,
      driftM: null,
      sampleCount: 0,
      ageMs: null,
      correctionMeters: Number.isFinite(snapshot && snapshot.correctionMeters) ? snapshot.correctionMeters : 0,
      manualOffsetMeters: 0,
      advice: [],
      viewerBrief: "",
      detail: "앵커 신뢰도 — 위치 꺼짐 · 수동 기준점/로컬 원점으로 동작 중",
    };
  }
  const accuracyM = Number.isFinite(snapshot.accuracyM) ? snapshot.accuracyM : null;
  const correctionMeters = Number.isFinite(snapshot.correctionMeters) ? snapshot.correctionMeters : 0;
  const manual = Array.isArray(snapshot.manualOffset) ? snapshot.manualOffset : [0, 0, 0];
  const manualOffsetMeters = Math.hypot(Number(manual[0]) || 0, Number(manual[1]) || 0, Number(manual[2]) || 0);
  const simulated = Boolean(snapshot.simulated || snapshot.status === "simulated");
  const { driftM, sampleCount } = estimateAnchorDrift(input.samples || []);
  const ageMs = lastFixAt !== null ? Math.max(0, nowMs - lastFixAt) : null;

  let score = 100;
  const advice = [];
  if (accuracyM === null) {
    score -= 25;
  } else if (accuracyM <= config.accuracyGoodM) {
    // 만점 유지
  } else if (accuracyM <= config.accuracyFairM) {
    score -= 15;
    advice.push({ code: "inaccurate", text: config.advice.inaccurate.replace("{acc}", fmt(accuracyM)) });
  } else if (accuracyM <= config.accuracyPoorM) {
    score -= 35;
    advice.push({ code: "inaccurate", text: config.advice.inaccurate.replace("{acc}", fmt(accuracyM)) });
  } else {
    score -= 55;
    advice.push({ code: "inaccurate", text: config.advice.inaccurate.replace("{acc}", fmt(accuracyM)) });
  }
  if (driftM !== null) {
    if (driftM > config.driftPoorM) {
      score -= 40;
      advice.push({ code: "drift", text: config.advice.drift.replace("{drift}", fmt(driftM)) });
    } else if (driftM > config.driftFairM) {
      score -= 25;
      advice.push({ code: "drift", text: config.advice.drift.replace("{drift}", fmt(driftM)) });
    } else if (driftM > config.driftGoodM) {
      score -= 10;
    }
  }
  const [c1, c2, c3] = config.correctionPenaltyM;
  if (correctionMeters > c3) {
    score -= 30;
    advice.push({ code: "correctionHigh", text: config.advice.correctionHigh.replace("{corr}", fmt(correctionMeters)) });
  } else if (correctionMeters > c2) {
    score -= 20;
  } else if (correctionMeters > c1) {
    score -= 10;
  }
  if (ageMs !== null) {
    if (ageMs > config.fixLostMs) {
      score -= 25;
      advice.push({ code: "stale", text: config.advice.stale.replace("{age}", String(Math.round(ageMs / 1000))) });
    } else if (ageMs > config.fixStaleMs) {
      score -= 10;
    }
  }
  if (simulated) advice.unshift({ code: "simulated", text: config.advice.simulated });
  score = Math.round(clamp(score, 0, 100));

  let level = score >= config.goodScore ? "good" : score >= config.fairScore ? "fair" : "poor";
  if (simulated && level === "good") level = "fair"; // 시뮬레이션은 실측 양호로 올려 말하지 않는다
  const label = level === "good" ? "양호" : level === "fair" ? "보통" : "주의";
  const confidenceLabel = simulated ? `시뮬레이션 (점수 ${score}/100)` : `앵커 신뢰도 ${score}/100 · ${label}`;

  let viewerBrief = "";
  if (simulated) viewerBrief = "📡 시뮬레이션 기준";
  else if (level === "good") viewerBrief = `📡 위치 기준 양호${accuracyM !== null ? ` ±${fmt(accuracyM)}m` : ""}`;
  else if (level === "fair") viewerBrief = `📡 위치 기준 보통${accuracyM !== null ? ` ±${fmt(accuracyM)}m` : ""} · 자동 보정 중`;
  else viewerBrief = "📡 위치 주의 · 재보정 권장";

  const detailParts = [
    confidenceLabel,
    accuracyM !== null ? `정확도 ±${fmt(accuracyM)}m` : "정확도 ?",
    driftM !== null ? `흔들림 ${fmt(driftM)}m (${sampleCount}표본)` : "흔들림 표본 부족",
    `보정 ${fmt(correctionMeters)}m`,
    ageMs !== null ? `갱신 ${Math.round(ageMs / 1000)}초 전` : "갱신 시각 ?",
  ];
  if (advice.length > 0) detailParts.push(`안내: ${advice.map((a) => a.text).join(" ")}`);

  return {
    available: true,
    status: snapshot.status,
    simulated,
    score,
    level,
    label,
    confidenceLabel,
    accuracyM,
    driftM,
    sampleCount,
    ageMs,
    correctionMeters: round2(correctionMeters),
    manualOffsetMeters: round2(manualOffsetMeters),
    advice,
    viewerBrief,
    detail: `앵커 ${detailParts.join(" · ")}`,
    driftWarning: driftM !== null && driftM > config.driftFairM,
  };
}

function dataUrlBytes(item) {
  if (!item || typeof item.dataUrl !== "string" || item.dataUrl.length === 0) return 0;
  return Math.round(item.dataUrl.length * 0.75);
}

/**
 * 성능 예산 평가 — 개수·추정 메모리·프레임으로 warn/over 를 판단한다.
 * input: { zones, entities, strokes, strokePoints, models:[{dataUrl...}], assets:[{dataUrl...}], fps, safeMode }
 */
export function evaluatePerfBudget(input = {}, config = FIELD_CONFIG.perf) {
  const zones = Math.max(0, Number(input.zones) || 0);
  const entities = Math.max(0, Number(input.entities) || 0);
  const strokes = Math.max(0, Number(input.strokes) || 0);
  const strokePoints = Math.max(0, Number(input.strokePoints) || 0);
  const models = Array.isArray(input.models) ? input.models : [];
  const assets = Array.isArray(input.assets) ? input.assets : [];
  const fps = Number.isFinite(input.fps) ? input.fps : 0;
  const safeMode = Boolean(input.safeMode);

  let modelBytes = 0;
  for (const model of models) modelBytes += dataUrlBytes(model);
  let assetBytes = 0;
  for (const asset of assets) assetBytes += dataUrlBytes(asset);

  // 거친 추정 — 획 점 1개 ≈ 250바이트(위치·버퍼 포함), 개체 0.06MB, 모델/자산 데이터 URL 은 디코드·GPU 사본까지 2배
  const estMemoryMB = round1(strokePoints * 0.00025 + entities * 0.06 + zones * 0.004 + (modelBytes * 2 + assetBytes * 2) / (1024 * 1024));

  const warnings = [];
  let level = "ok";
  const raise = (next) => {
    if (next === "over") level = "over";
    else if (next === "warn" && level === "ok") level = "warn";
  };
  const check = (value, warnAt, maxAt, label, unit = "") => {
    if (value > maxAt) {
      warnings.push(`${label} ${value}${unit} — 상한(${maxAt}${unit})을 넘었습니다.`);
      raise("over");
    } else if (value > warnAt) {
      warnings.push(`${label} ${value}${unit} — 권장(${warnAt}${unit})을 넘었습니다.`);
      raise("warn");
    }
  };
  check(entities, config.entitiesWarn, config.entitiesMax, "개체");
  check(zones, config.zonesWarn, config.zonesMax, "구역");
  check(strokes, config.strokesWarn, config.strokesMax, "그린 획", "개");
  check(strokePoints, config.strokePointsWarn, config.strokePointsMax, "획 점");
  check(models.length, config.modelsWarn, config.modelsMax, "3D 모델", "개");
  check(assets.length, config.assetsWarn, config.assetsMax, "이미지 자산", "개");
  check(estMemoryMB, config.estMemoryWarnMB, config.estMemoryMaxMB, "추정 메모리", "MB");
  if (fps > 0 && fps < config.fpsCritical) {
    warnings.push(`프레임 저하 — 약 ${Math.round(fps)}fps (기준 ${config.fpsWarn}fps 미만)`);
    raise("warn");
  } else if (fps > 0 && fps < config.fpsWarn) {
    warnings.push(`프레임이 낮아지고 있습니다 — 약 ${Math.round(fps)}fps`);
    raise("warn");
  }
  if (safeMode) warnings.push("세이프 모드 켜짐 — 그림·모델·포스터를 가려 두었습니다.");

  const keepRatio = config.trimKeepRatio;
  const suggestions = [];
  suggestions.push(
    strokes > 0
      ? { id: "trimStrokes", label: `오래된 획 ${Math.round((1 - keepRatio) * 100)}% 덜어내기`, available: strokes >= config.trimMinStrokes }
      : { id: "trimStrokes", label: "덜어낼 획이 없습니다", available: false }
  );
  suggestions.push({ id: "safeMode", label: safeMode ? "세이프 모드 끄기" : "세이프 모드 켜기 (그림·모델 잠시 숨김)", available: true });
  suggestions.push({
    id: "modelHint",
    label: models.length > config.modelsWarn ? "모델이 많습니다 — 안 쓰는 모델 개체를 삭제하고 업로드 시 자동 경량화를 쓰세요" : "모델 경량화는 업로드 시 자동으로 시도됩니다",
    available: false,
  });

  const levelLabel = level === "over" ? "🔴 초과" : level === "warn" ? "🟠 주의" : "🟢 여유";
  const summary = `성능 예산 ${levelLabel} — 추정 ${fmt(estMemoryMB)}MB · 구역 ${zones} · 개체 ${entities} · 획 ${strokes}(${strokePoints.toLocaleString("ko-KR")}점) · 모델 ${models.length} · 자산 ${assets.length}${fps > 0 ? ` · ${Math.round(fps)}fps` : ""}`;
  return {
    level,
    levelLabel,
    estMemoryMB,
    counts: { zones, entities, strokes, strokePoints, models: models.length, assets: assets.length },
    warnings,
    suggestions,
    fps: Math.round(fps),
    safeMode,
    summary,
    detail: warnings.length > 0 ? `${summary} · ⚠ ${warnings.slice(0, 3).join(" / ")}` : summary,
  };
}
