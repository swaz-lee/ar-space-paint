// [MODULE] src/core/pen.js — 삼성 S펜·스타일러스 인식 (three 비의존 순수 모듈)
//  0.25.0 — 브라우저 Pointer Events 의 pointerType "pen" 을 읽어 필압·기울기·호버·사이드 버튼·팜 리젝션을 다룬다.
//  - readPenSample(event): PointerEvent(또는 유사 객체) → { isPen, pressure, tiltX, tiltY, isBarrel ... }
//  - pressureWidthScale(pressure): 필압 → 선 굵기 배율 (0.35 ~ 1.9)
//  - tiltPointingOffset(sample): 기울기 → 정교 포인팅 보정(NDC)
//  - PenTracker: 인식 상태(감지·호버·사이드 버튼 동작·팜 리젝션·시뮬레이션)와 localStorage 설정

import { PEN_CONFIG } from "../config.js";

const clamp = (value, low, high) => Math.min(high, Math.max(low, Number.isFinite(value) ? value : low));
const DEG = 180 / Math.PI;

/** PointerEvent 유사 객체에서 펜 샘플을 뽑는다. 펜이 아니어도 같은 모양을 돌려준다 */
export function readPenSample(event, config = PEN_CONFIG) {
  const pointerType = String((event && event.pointerType) || "mouse");
  const isPen = pointerType === "pen";
  const rawPressure = Number(event && event.pressure);
  const pressure = isPen
    ? clamp(Number.isFinite(rawPressure) && rawPressure > 0 ? rawPressure : 0.5, 0, 1)
    : clamp(Number.isFinite(rawPressure) && rawPressure > 0 ? rawPressure : 1, 0, 1);
  const buttons = Number((event && event.buttons) || 0);
  const button = Number((event && event.button) || 0);
  const isBarrel = Boolean((buttons & config.barrelButtons) !== 0 || button === config.barrelButtonIndex);
  const tiltX = clamp(Number((event && event.tiltX) || 0), -90, 90);
  const tiltY = clamp(Number((event && event.tiltY) || 0), -90, 90);
  return {
    pointerType,
    isPen,
    pressure,
    tiltX,
    tiltY,
    buttons,
    button,
    isBarrel,
    width: Math.max(0, Number((event && event.width) || 0)),
    height: Math.max(0, Number((event && event.height) || 0)),
  };
}

/** 필압(0~1) → 선 굵기 배율. 가볍게 대면 얇게, 세게 누르면 굵게 (곡선으로 부드럽게) */
export function pressureWidthScale(pressure, config = PEN_CONFIG) {
  const p = clamp(Number(pressure), 0, 1);
  const curved = Math.pow(p, config.pressureCurve);
  return config.pressureMinScale + (config.pressureMaxScale - config.pressureMinScale) * curved;
}

/** 필압 → 네온 발광/투명도 배율 (세게 누를수록 밝고 진하게) */
export function pressureGlow(pressure, config = PEN_CONFIG) {
  const p = clamp(Number(pressure), 0, 1);
  return {
    haloScale: 0.75 + (config.pressureMaxScale - 0.75) * p,
    opacity: clamp(0.45 + config.neonOpacityBoost * p, 0, 1),
  };
}

/** 기울기 크기(도) — 0이면 화면에 수직으로 세운 펜 */
export function tiltDegrees(sample) {
  if (!sample) return 0;
  const tx = Number(sample.tiltX) || 0;
  const ty = Number(sample.tiltY) || 0;
  return clamp(Math.hypot(tx, ty), 0, 90);
}

/** 기울기 → 방위각(도, 오른쪽 0° · 아래 90°) */
export function tiltAzimuthDegrees(sample) {
  if (!sample) return 0;
  const tx = Number(sample.tiltX) || 0;
  const ty = Number(sample.tiltY) || 0;
  return ((Math.atan2(ty, tx) * DEG) + 360) % 360;
}

/**
 * 기울기 반영 — 펜을 화면 쪽으로 기울이면 붓끝을 그 방향으로 살짝 옮겨 "
 * "손이 화면에 가려도 붓끝이 가리키는 곳"을 정확히 찍게 한다(정교한 포인팅).
 * 반환: [dx, dy] NDC 오프셋(위 = +dy)
 */
export function tiltPointingOffset(sample, config = PEN_CONFIG) {
  if (!sample) return [0, 0];
  const tx = clamp(Number(sample.tiltX) || 0, -config.tiltMaxDegrees, config.tiltMaxDegrees);
  const ty = clamp(Number(sample.tiltY) || 0, -config.tiltMaxDegrees, config.tiltMaxDegrees);
  return [(tx / config.tiltMaxDegrees) * config.tiltPositionFactor, (-ty / config.tiltMaxDegrees) * config.tiltPositionFactor];
}

export function describePen(snapshot) {
  if (!snapshot || !snapshot.active) return PEN_CONFIG.badgeIdle;
  // 실제 S펜 입력이 한 번이라도 들어왔으면 시뮬레이션 설정보다 "S펜 인식"을 먼저 보여 준다
  const bits = [snapshot.detected ? "S펜 인식" : snapshot.simulated ? "펜 시뮬" : "펜 대기"];
  if (snapshot.hovering) bits.push("호버");
  bits.push(`필압 ${Math.round((snapshot.pressure || 0) * 100)}%`);
  bits.push(`기울기 ${Math.round(snapshot.tiltDeg || 0)}°`);
  if (snapshot.barrelHeld) bits.push("사이드 버튼");
  return bits.join(" · ");
}

/**
 * 펜 인식 상태·설정 — 컨트롤러가 하나만 들고 입력(pointer.js)과 HUD 가 함께 본다.
 * 저장(localStorage)은 sideButtonAction·palmRejection·simulation 만. 실행 상태(필압·호버)는 저장하지 않는다.
 */
export class PenTracker {
  constructor(config = PEN_CONFIG, { storage = null, now = () => Date.now() } = {}) {
    this.config = config;
    this.storage = storage;
    this.now = now;
    this.detected = false;
    this.detectedAt = 0;
    this.lastPenAt = 0;
    this.simulated = false;
    this.down = false;
    this.hovering = false;
    this.hoverPointer = null;
    this.hoverAt = 0;
    this.pressure = 0;
    this.tiltX = 0;
    this.tiltY = 0;
    this.barrelHeld = false;
    this.sideButtonAction = config.defaultBarrelAction;
    this.palmRejection = Boolean(config.defaultPalmRejection);
    this.simulation = false;
    this._lastBarrelAt = 0;
    this.load();
  }

  /** 저장된 설정 불러오기 — 알 수 없는 값은 기본값 유지 */
  load(storage = this.storage) {
    this.storage = storage || this.storage;
    if (!this.storage || typeof this.storage.getItem !== "function") return;
    try {
      const raw = JSON.parse(this.storage.getItem(this.config.storageKey) || "null");
      if (raw && typeof raw === "object") {
        if (this.config.barrelActions.some((action) => action.id === raw.sideButtonAction)) {
          this.sideButtonAction = raw.sideButtonAction;
        }
        if (typeof raw.palmRejection === "boolean") this.palmRejection = raw.palmRejection;
        if (typeof raw.simulation === "boolean") this.simulation = raw.simulation;
      }
    } catch (_) {}
  }

  save(storage = this.storage) {
    if (!storage) return false;
    try {
      storage.setItem(
        this.config.storageKey,
        JSON.stringify({ sideButtonAction: this.sideButtonAction, palmRejection: this.palmRejection, simulation: this.simulation })
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  /** 펜 이벤트 하나를 기록 — 처음 만난 진짜 펜이면 detected=true (한 번 감지하면 유지) */
  registerSample(sample, now = this.now()) {
    if (!sample) return;
    const penLike = sample.isPen || sample.simulated === true;
    if (!penLike) {
      this.pressure = sample.pressure;
      return;
    }
    this.lastPenAt = now;
    if (sample.isPen) {
      this.detected = true;
      this.detectedAt = this.detectedAt || now;
    }
    this.pressure = sample.pressure;
    this.tiltX = sample.tiltX || 0;
    this.tiltY = sample.tiltY || 0;
    this.barrelHeld = Boolean(sample.isBarrel);
  }

  /** 호버(접촉 없이 펜을 화면 위에 띄움) — 붓끝 미리보기 링의 위치 */
  setHover(pointer, sample, now = this.now()) {
    if (!sample || !(sample.isPen || sample.simulated)) return false;
    this.hovering = true;
    this.hoverAt = now;
    this.hoverPointer = pointer ? { ndcX: pointer.ndcX, ndcY: pointer.ndcY } : null;
    this.registerSample(sample, now);
    return true;
  }

  endHover() {
    this.hovering = false;
    this.hoverPointer = null;
    return true;
  }

  /** 호버가 오래 멈췄으면(펜을 화면 밖으로 뗐을 때 pointerleave 가 안 올 수 있음) 숨긴다 */
  pruneHover(now = this.now()) {
    if (!this.hovering) return false;
    if (now - this.hoverAt > this.config.hoverTimeoutMs) {
      this.endHover();
      return true;
    }
    return false;
  }

  isHoverActive(now = this.now()) {
    this.pruneHover(now);
    return this.hovering;
  }

  startContact(sample, now = this.now()) {
    this.down = true;
    this.lastPenAt = now;
    this.registerSample(sample, now);
    if (sample && sample.isBarrel) this.barrelHeld = true;
    return this.down;
  }

  endContact() {
    this.down = false;
    this.barrelHeld = false;
    return true;
  }

  /** 팜 리젝션 — 진짜 펜이 최근에(또는 지금) 활동하면 손바닥·손가락 터치를 무시한다 */
  shouldIgnoreTouch(event, now = this.now()) {
    if (!this.palmRejection) return false;
    if (!event || event.pointerType !== "touch") return false;
    if (!this.detected && !this.simulation) return false;
    if (this.down) return true;
    return now - this.lastPenAt < this.config.palmRejectionWindowMs;
  }

  setSimulation(on) {
    this.simulation = Boolean(on);
    if (!this.simulation) this.endHover();
    this.save();
    return this.simulation;
  }

  toggleSimulation() {
    return this.setSimulation(!this.simulation);
  }

  setPalmRejection(on) {
    this.palmRejection = Boolean(on);
    this.save();
    return this.palmRejection;
  }

  togglePalmRejection() {
    return this.setPalmRejection(!this.palmRejection);
  }

  setSideButtonAction(id) {
    if (!this.config.barrelActions.some((action) => action.id === id)) return this.sideButtonAction;
    this.sideButtonAction = id;
    this.save();
    return this.sideButtonAction;
  }

  cycleSideButtonAction(direction = 1) {
    const list = this.config.barrelActions;
    const index = Math.max(0, list.findIndex((action) => action.id === this.sideButtonAction));
    const step = direction < 0 ? -1 : 1;
    return this.setSideButtonAction(list[(index + step + list.length) % list.length].id);
  }

  sideButtonLabel() {
    const action = this.config.barrelActions.find((item) => item.id === this.sideButtonAction);
    return action ? action.label : this.sideButtonAction;
  }

  /** 한 줄 요약 (설정 탭) */
  summary() {
    return `S펜 ${this.detected ? "인식됨" : "대기"}${this.simulation ? " · 시뮬 켜짐" : ""} · 필압 ${Math.round(this.pressure * 100)}% · 기울기 ${Math.round(tiltDegrees(this))}° · 사이드 버튼 ${this.sideButtonLabel()} · 팜 리젝션 ${this.palmRejection ? "켜짐" : "꺼짐"}`;
  }

  snapshot() {
    const active = this.detected || this.simulation || this.hovering || this.down;
    const snapshot = {
      active,
      detected: this.detected,
      simulated: this.simulation,
      down: this.down,
      hovering: this.hovering,
      pressure: Math.round(this.pressure * 100) / 100,
      tiltX: this.tiltX,
      tiltY: this.tiltY,
      tiltDeg: Math.round(tiltDegrees(this) * 10) / 10,
      barrelHeld: this.barrelHeld,
      sideButtonAction: this.sideButtonAction,
      sideButtonLabel: this.sideButtonLabel(),
      palmRejection: this.palmRejection,
      widthScale: Math.round(pressureWidthScale(this.pressure) * 100) / 100,
    };
    snapshot.label = describePen(snapshot);
    return snapshot;
  }
}
