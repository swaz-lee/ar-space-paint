// [MODULE] src/core/text-spec.js — 3D 텍스트 배너·스티커의 문구 스펙 정규화 (순수, three 비의존)
//  0.14.0 — 개체에 실리는 글자는 저장·공유되는 데이터이므로 길이·색을 여기서 한 번만 검증한다.

import { TEXT_CONFIG } from "../config.js";

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function clampText(text, maxLength) {
  const raw = String(text ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(raw).slice(0, maxLength).join("");
}

/**
 * 문구 스펙 정규화.
 * 반환: { content, color, background, kind } 또는 문구가 비면 null
 */
export function normalizeTextSpec(raw, kind = "banner") {
  if (raw === null || raw === undefined) return null;
  const source = typeof raw === "string" ? { content: raw } : raw;
  if (!source || typeof source !== "object") return null;
  const maxLength = kind === "sticker" ? TEXT_CONFIG.stickerMaxLength : TEXT_CONFIG.maxLength;
  const content = clampText(source.content ?? source.text ?? "", maxLength);
  if (!content) return null;
  return {
    content,
    color: typeof source.color === "string" && HEX_RE.test(source.color) ? source.color.toLowerCase() : TEXT_CONFIG.defaultColor,
    background:
      typeof source.background === "string" && HEX_RE.test(source.background) ? source.background.toLowerCase() : TEXT_CONFIG.background,
  };
}

/** HUD·상태 문구용 짧은 설명 */
export function describeTextSpec(spec, kind = "banner") {
  if (!spec || !spec.content) return kind === "sticker" ? "빈 스티커" : "빈 배너";
  const label = spec.content.length > 12 ? `${spec.content.slice(0, 12)}…` : spec.content;
  return kind === "sticker" ? `스티커 ${label}` : `배너 “${label}”`;
}

/** 다음 색으로 순환(문구 색 칩) */
export function cycleTextColor(current) {
  const colors = TEXT_CONFIG.colors;
  const index = Math.max(0, colors.indexOf(String(current || "").toLowerCase()));
  return colors[(index + 1) % colors.length];
}
