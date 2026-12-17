// [MODULE] src/core/collab.js — 서버 없는 다인 협업: 같은 브라우저의 탭·창끼리 BroadcastChannel 로 장면을 맞춘다 (0.17.0)
//  - 구조(diff 아님, 전체 장면)를 보내고 받는 단순·견고한 방식. 초당 3회 이하로 묶는다.
//  - BroadcastChannel 이 없는 환경(일부 웹뷰)에서는 '사용할 수 없음'을 돌려주고 조용히 물러난다.

import { COLLAB_CONFIG } from "../config.js";

export class CollabSession {
  constructor({ roomId = COLLAB_CONFIG.defaultRoomId, channelFactory = null, onMessage = null, throttleMs = COLLAB_CONFIG.broadcastThrottleMs } = {}) {
    this.roomId = roomId;
    this.channelFactory =
      channelFactory ||
      (typeof BroadcastChannel === "function" ? (name) => new BroadcastChannel(name) : null);
    this.onMessage = onMessage || (() => {});
    this.throttleMs = throttleMs;
    this.channel = null;
    this.active = false;
    this.lastSentAt = 0;
    this.lastSceneAt = 0;
    this.peers = new Map(); // peerId → lastSeenMs
    this.peerId = `p_${Math.random().toString(36).slice(2, 8)}`;
    this._pending = null;
    this._timer = null;
    this._heartbeat = null;
  }

  static isSupported() {
    return typeof BroadcastChannel === "function";
  }

  start({ roomId = this.roomId } = {}) {
    if (this.active) return { ok: true, already: true };
    if (!this.channelFactory) return { ok: false, reason: "unsupported" };
    this.roomId = roomId || COLLAB_CONFIG.defaultRoomId;
    try {
      this.channel = this.channelFactory(`${COLLAB_CONFIG.channelPrefix}${this.roomId}`);
    } catch (err) {
      return { ok: false, reason: "error", message: err?.message || "채널을 열지 못했습니다." };
    }
    if (!this.channel || typeof this.channel.postMessage !== "function") {
      return { ok: false, reason: "unsupported" };
    }
    this.channel.onmessage = (event) => this._handle(event?.data);
    this.active = true;
    this.lastSentAt = 0;
    this._post({ type: "hello", peerId: this.peerId, at: Date.now() });
    if (typeof setInterval === "function") {
      this._heartbeat = setInterval(() => this._post({ type: "hello", peerId: this.peerId, at: Date.now() }), COLLAB_CONFIG.heartbeatMs);
    }
    return { ok: true, roomId: this.roomId, peerId: this.peerId };
  }

  stop() {
    if (this._timer !== null && typeof clearTimeout === "function") clearTimeout(this._timer);
    this._timer = null;
    this._pending = null;
    if (this._heartbeat !== null && typeof clearInterval === "function") clearInterval(this._heartbeat);
    this._heartbeat = null;
    if (this.channel) {
      try {
        this.channel.onmessage = null;
        this.channel.close();
      } catch (_) {}
    }
    this.channel = null;
    this.active = false;
    this.peers.clear();
    return true;
  }

  _post(message) {
    if (!this.active || !this.channel) return false;
    try {
      this.channel.postMessage(message);
      return true;
    } catch (_) {
      return false;
    }
  }

  _handle(data) {
    if (!data || typeof data !== "object" || data.peerId === this.peerId) return;
    const now = Date.now();
    if (data.peerId) this.peers.set(data.peerId, now);
    if (data.type === "hello") {
      // 새 참여자에게 지금 장면을 알려 준다(상대가 열리면 바로 같은 장면)
      this.onMessage({ type: "peer", peerId: data.peerId, now });
      return;
    }
    if (data.type === "scene" && data.scene) {
      this.lastSceneAt = now;
      this.onMessage({ type: "scene", peerId: data.peerId, scene: data.scene, now });
    }
  }

  /** 장면 브로드캐스트 — throttle 안에 여러 번 부르면 마지막 것만 보낸다 */
  sendScene(scene) {
    if (!this.active || !scene) return false;
    this._pending = scene;
    const now = Date.now();
    const wait = Math.max(0, this.throttleMs - (now - this.lastSentAt));
    if (wait === 0) return this._flush();
    if (this._timer === null && typeof setTimeout === "function") {
      this._timer = setTimeout(() => {
        this._timer = null;
        this._flush();
      }, wait);
    }
    return true;
  }

  _flush() {
    if (!this._pending) return false;
    const scene = this._pending;
    this._pending = null;
    this.lastSentAt = Date.now();
    return this._post({ type: "scene", peerId: this.peerId, scene });
  }

  /** 살아 있는 참여자 수(하트비트 기준) */
  peerCount(now = Date.now()) {
    for (const [id, seen] of this.peers) {
      if (now - seen > COLLAB_CONFIG.peerTimeoutMs) this.peers.delete(id);
    }
    return this.peers.size;
  }

  snapshot() {
    return {
      active: this.active,
      supported: CollabSession.isSupported(),
      roomId: this.roomId,
      peers: this.peerCount(),
      peerId: this.peerId,
    };
  }
}
