// sw.js — AR 공간 플랫폼 서비스 워커 (0.45.0, 오프라인 안정화)
//
//  · 행사장 네트워크가 느리거나 끊겨도 앱이 뜨도록 앱 셸(index.html · src/ · 로컬 vendor/three)을
//    Cache Storage 에 미리 캐시하고 cache-first 로 응답한다. 외부 CDN 의존은 없다.
//  · 배포를 갱신하면 CACHE_VERSION 을 올린다 — activate 에서 접두사가 같은 구버전 캐시를 지운다.
//  · 같은 출처(GitHub Pages 저장소 경로 아래)의 GET 요청만 다룬다. 외부 LLM 등 교차 출처 요청·비GET 은 건드리지 않는다.
//  · sw.js 자신은 캐시하지 않는다(브라우저가 갱신 확인).

const CACHE_PREFIX = "ar-space-paint-shell-";
const CACHE_VERSION = "v0.45.0-3";
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

const PRECACHE = [
  "./",
  "./index.html",
  "./vendor/three/three.module.min.js",
  "./vendor/three/addons/loaders/GLTFLoader.js",
  "./vendor/three/addons/loaders/OBJLoader.js",
  "./vendor/three/addons/utils/BufferGeometryUtils.js",
  "./src/config.js",
  "./src/core/ai-llm.js",
  "./src/core/ai-tools.js",
  "./src/core/anchor.js",
  "./src/core/asset-presets.js",
  "./src/core/assets.js",
  "./src/core/chain.js",
  "./src/core/collab.js",
  "./src/core/collision.js",
  "./src/core/dock-favorites.js",
  "./src/core/entity-obb.js",
  "./src/core/entity.js",
  "./src/core/field-health.js",
  "./src/core/gaze.js",
  "./src/core/geo-anchor.js",
  "./src/core/gizmo.js",
  "./src/core/governance.js",
  "./src/core/history.js",
  "./src/core/hit-test.js",
  "./src/core/interaction.js",
  "./src/core/long-press.js",
  "./src/core/markerAnchor.js",
  "./src/core/model-edit.js",
  "./src/core/model-import.js",
  "./src/core/model-optimize.js",
  "./src/core/model-presets.js",
  "./src/core/models.js",
  "./src/core/motion.js",
  "./src/core/nudge.js",
  "./src/core/obb.js",
  "./src/core/pen.js",
  "./src/core/pilot.js",
  "./src/core/places.js",
  "./src/core/platform.js",
  "./src/core/qr.js",
  "./src/core/room.js",
  "./src/core/scene-pack.js",
  "./src/core/scene-store.js",
  "./src/core/setup-wizard.js",
  "./src/core/share.js",
  "./src/core/slate.js",
  "./src/core/spatial-solver.js",
  "./src/core/surface-snap.js",
  "./src/core/sync-adapter.js",
  "./src/core/telemetry.js",
  "./src/core/templates.js",
  "./src/core/text-spec.js",
  "./src/core/walkthrough.js",
  "./src/core/xr-session.js",
  "./src/core/zone.js",
  "./src/input/pointer.js",
  "./src/render/gizmo-view.js",
  "./src/render/image-resize.js",
  "./src/render/image-texture.js",
  "./src/render/model-loader.js",
  "./src/render/scene.js",
  "./src/render/stroke.js",
  "./src/render/text-texture.js",
  "./src/ui/ai-command.js",
  "./src/ui/hud.js",
  "./src/ui/security-console.js",
  "./src/ui/setup-wizard.js",
  "./src/ui/sync-panel.js",
  "./src/ui/telemetry-report.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          PRECACHE.map((url) =>
            fetch(new Request(url, { cache: "reload" })).then((res) => {
              if (!res || !res.ok) throw new Error(`precache failed: ${url}`);
              return cache.put(url, res);
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (!req || req.method !== "GET") return;
  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }
  if (url.origin !== self.location.origin) return;
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return;
  if (url.pathname.endsWith("/sw.js")) return; // 워커 스크립트 자체는 캐시하지 않는다

  const isNavigation = req.mode === "navigate";
  const scopeUrl = new URL(self.registration.scope);
  // 앱 셸 내비게이션(저장소 루트 또는 index.html)만 캐시된 셸로 응답한다 — 같은 범위의 다른 HTML 은 네트워크로 보낸다
  const isShellNavigation = isNavigation && (url.pathname === scopeUrl.pathname || url.pathname.endsWith("/index.html"));
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const shellUrl = new URL("./index.html", self.registration.scope).href;
      if (isShellNavigation) {
        const shell = await cache.match(shellUrl);
        if (shell) return shell;
      }
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
      try {
        return await fetch(req);
      } catch (err) {
        // 오프라인 fallback — 내비게이션이면 앱 셸을 돌려 폴백 UI 라도 뜨게 한다
        if (isNavigation) {
          const shell = await cache.match(shellUrl);
          if (shell) return shell;
        }
        throw err;
      }
    })()
  );
});
