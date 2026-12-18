// [MODULE] src/render/image-resize.js — 내장 텍스처(data URL) 리사이즈·압축 (브라우저 전용, 0.27.0)
//  경량화 파이프라인(model-optimize.js)이 콜백으로 쓴다. 캔버스를 못 쓰는 환경에서는 null 을 돌려주고 원본을 유지한다.

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    try {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("image-load"));
      img.src = dataUrl;
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * 이미지 data URL 을 최대 변 maxDimension 이하로 줄이고 가능하면 WebP/JPEG 로 압축한다.
 * 줄이지 않아도 되거나 압축이 원본보다 크면 null.
 */
export async function resizeImageDataUrl(dataUrl, { maxDimension = 1024, quality = 0.82 } = {}) {
  if (!dataUrl || typeof dataUrl !== "string") return null;
  if (typeof document === "undefined" || typeof Image === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  try {
    const img = await loadImage(dataUrl);
    const width = Number(img.naturalWidth || img.width) || 0;
    const height = Number(img.naturalHeight || img.height) || 0;
    if (width <= 0 || height <= 0) return null;
    const longest = Math.max(width, height);
    const scale = Math.min(1, maxDimension / longest);
    // 이미 작고 가벼우면 그냥 둔다
    if (scale >= 1 && dataUrl.length < 160000) return null;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetW, targetH);
    let best = null;
    for (const [mime, q] of [
      ["image/webp", quality],
      ["image/jpeg", quality],
    ]) {
      let out = null;
      try {
        out = canvas.toDataURL(mime, q);
      } catch (_) {
        out = null;
      }
      if (typeof out === "string" && out.startsWith(`data:${mime}`) && out.length < dataUrl.length) {
        if (!best || out.length < best.length) best = out;
      }
    }
    return best;
  } catch (_) {
    return null;
  }
}
