# AGENTS.md — AR 공간 플랫폼 저장소 작업 규칙

> 이 문서는 이 저장소에서 일하는 모든 AI 코딩 에이전트(Gemini CLI, Claude Code, Codex 등)를 위한 공통 운영 규칙입니다.
> Gemini CLI는 먼저 [`.gemini/GEMINI.md`](.gemini/GEMINI.md)를 읽고, 상세 규칙은 이 문서를 따릅니다.
> 기준 시점: `APP_VERSION 0.45.0` · `SCHEMA_VERSION 8` (`src/config.js`).

## 0. 먼저 알아둘 것 — 이 저장소는 무엇인가

- 저장소 `swaz-lee/ar-space-paint` — **AR 공간 플랫폼(AR Space Platform)**. 현실 공간 위에 광고·안내·위젯·아트를 배치하고, 관리·보정·제작하며, 일반 사용자가 보고 반응하는 웹 앱입니다.
- **빌드 단계가 없는 정적 웹 앱**입니다. `index.html` + `src/**/*.js`(네이티브 ES 모듈) + `vendor/three/`(로컬 벤더) + `sw.js`(서비스 워커)가 전부이고, `three@0.170.0`은 `index.html`의 importmap이 **로컬 `./vendor/three/`** 을 가리켜 불러옵니다(외부 CDN 의존 없음, 0.45.0). 번들러·트랜스파일러·npm 런타임 의존성이 없습니다.
- **`main`에 푸시하면 GitHub Pages(`https://swaz-lee.github.io/ar-space-paint/`)에 바로 배포**됩니다(`.nojekyll`, 루트 정적 서빙).
- 문서만 고치라는 요청에는 문서/지침 파일 외에 아무것도 바꾸지 않습니다. 앱 동작·런타임 코드·버전·배포 설정은 요청 범위 밖입니다.

## 1. 프로젝트 정체성과 아키텍처 핵심

### 1-1. 2축 구조 — 일반 사용자 뷰 vs 관리자·설계자·기술자 콘솔

| 축 | 모드 | 진입/영역 | 내용 |
| --- | --- | --- | --- |
| 일반 사용자 | `viewer` | `#app.platform-viewer`, `#viewer-hud` | 생활형 AR 뷰. 광고·안내·위젯·아트 **카테고리**와 설치물·그림·움직임 **레이어** 필터, 탭·근접·시선 반응. 관리·편집·AI UI가 없습니다. |
| 관리자·설계자·기술자 | `admin` | `#hud`의 관리 콘솔 | 공간 관리 콘솔. 도크 탭: 그리기 · 3D 모델 · 구역 · 개체 · 기준점 · 장면 · AI 명령 · 권한·감사 (`btn-edit-*`, `group-*`). 페인팅은 하위 도구입니다. |

- 모드 상수: `PLATFORM_CONFIG.modes` (`src/config.js`), 순수 규칙은 `src/core/platform.js`.
- 역할은 4종: `viewer`(일반 사용자) · `editor`(편집자) · `admin`(관리자) · `engineer`(현장 기술자) — `GOVERNANCE_CONFIG.roles`.
- **모든 권한 판단은 `can(capability)` 한 곳을 통과**합니다(`src/core/governance.js`, `roleCapabilities`). capability 예: `view`, `edit`, `aiWrite`, `security`, `auditView`, `auditExport`, `auditClear`, `sync`, `anchor`, `diagnostics`, `perf`.

### 1-2. 하이브리드 구조 — 결정론적 하단 엔진 + 상단 AI 도구 호출 계층

- **하단 엔진(결정론적)**: 구역(OBB) · 충돌(`resolvePlacement` AABB + `obbIntersectInfo`/`obbPushOut` SAT) · 소유권(`foreign_owner`, 잠긴 구역) · RBAC/PIN/감사 · GPS 앵커 보정·신뢰도 · 성능 예산 · 델타 이력 · 렌더링.
- **상단 AI 계층**: `src/core/ai-tools.js` — Tool Registry **23개 도구**(`zone.*` 4, `entity.*` 6, `trigger.*` 2, `layer.visibility`, `scene.*` 5, `diagnostics.inspect`, `chain.*` 4). 흐름은 `validateToolCall`(dry-run) → `previewPlan`(Plan Preview) → `executePlan`(실행 직전 재검증, 쓰기 명령 하나 = 이력 한 단계).
- **기본은 키 없이 도는 내장 결정론적 한/영 명령 파서**(`parseBuiltinCommand`). 외부 LLM(`src/core/ai-llm.js`, BYO Gemini / OpenAI 호환)은 선택이며, 사용자가 **[외부 AI로 해석]**을 누를 때만 한 번 요청합니다. 자동 전송·자동 실행은 없습니다.

### 1-3. 상태·저장·동기화 계약

- 현재 상태는 브라우저 **`localStorage`**, 키 접두사 `ar_space_paint:v2:*` — autosave 장면, `places`, `slate`, `pen`, `dockFavorites`, `viewerFilter`, `aiExternal`, `security`, `auditlog`, `telemetry`(0.45.0 익명 체험 이벤트), `setupWizard`(0.45.0 셋업 진행) (정확한 키는 `src/config.js`).
- 장면 스키마 v8 — `src/core/scene-store.js`: `exportSceneData` / `importSceneData`, `migrateToV2`…`migrateToV8`, `saveToStorage` / `loadFromStorage`. v0.44.0에서 `anchor.markers[]`(QR·마커 현장 고정 앵커)를 **추가 필드**로 더했다 — 스키마 번호는 8 그대로이고, 이 필드가 없는 장면은 `[]` 로 열린다.
- 동기화 — `src/core/sync-adapter.js`: 어댑터 계약 `LocalSceneAdapter`(기본) / `RemoteSceneAdapter`(HTTP 계약만 구현, 서버 미연동 → endpoint 없으면 `not_connected`). 변경분(Patch) v1: `createScenePatch` / `parseScenePatch` / `previewPatchMerge` / `mergePatchIntoScene` (필드 단위 3-way 충돌 미리보기, 움직이는 개체 런타임 필드는 Patch 제외).

### 1-4. 의존 방향과 모듈 경계

- **`src/config.js` → `src/core/` → `src/render/` · `src/input/` → `src/ui/` 단방향.** 역방향 import 금지.
- `src/config.js`가 모든 상수의 단일 출처(버전, 제한값, 저장 키, 권한·도구 설정). `src/core/*` 대부분은 **three 비의존 순수 로직**(헤드리스 테스트 대상)입니다 — 새 core 로직도 three·DOM에 의존시키지 않습니다.
- `src/core/xr-session.js`가 세션·프레임·입력 분기·이력·공유를 조율하는 컨트롤러입니다(8천 줄대 — 변경은 특히 최소·격리해서).
- `src/render/*`만 three.js 메시·텍스처·WebGL을 다룹니다. `src/ui/hud.js` · `ai-command.js` · `security-console.js` · `sync-panel.js`는 DOM UI입니다.
- UI 문구는 한국어. **뷰어에는 내부 id(`e_pillar` 등)·개발 용어를 노출하지 않습니다**(`_viewerLabel`).

## 2. 디렉터리 구조 (요약)

| 경로 | 역할 |
| --- | --- |
| `index.html` | 화면 골격·HUD·시작 허브·뷰어 HUD·importmap(로컬 vendor)·세로 화면 CSS·부팅 실패 폴백 `#boot-fallback`·서비스 워커 등록 (단일 HTML) |
| `src/config.js` | 버전(`APP_VERSION`, `SCHEMA_VERSION`), `PLATFORM_CONFIG`, `GOVERNANCE_CONFIG`, `AI_COMMAND_CONFIG`, `FIELD_CONFIG`, `SCENE_CONFIG` 등 상수 |
| `src/core/` | 순수 도메인 로직 — `telemetry.js`(0.45.0 체험 리포트 이벤트·요약·완주 판정·CSV/JSON·`TelemetryStore`), `setup-wizard.js`(0.45.0 5단계 셋업 규칙·신뢰도 배지·JSON 백업), `markerAnchor.js`(QR·마커 현장 고정 — 마커 레지스트리·페이로드·원점 보정·anchorHealth·QR), `governance.js`(RBAC·PIN·감사), `ai-tools.js`·`ai-llm.js`(AI 계층), `history.js`(델타 이력), `sync-adapter.js`(어댑터·Patch), `scene-store.js`(직렬화·마이그레이션), `entity.js`·`zone.js`·`collision.js`·`entity-obb.js`·`obb.js`, `motion.js`·`interaction.js`·`chain.js`, `field-health.js`(앵커 신뢰도·성능 예산), `model-*.js`(모델 가져오기·편집·경량화), `assets.js`, `geo-anchor.js`, `places.js`, `xr-session.js`(컨트롤러) 등 |
| `src/render/` | three.js 렌더링 — `scene.js`, `stroke.js`, `gizmo-view.js`, `model-loader.js`, `image-texture.js`, `text-texture.js` |
| `src/input/` | 포인터 입력 정규화 (`pointer.js`) |
| `src/ui/` | HUD·관리 콘솔·AI 명령·권한·감사·동기화·체험 리포트·셋업 마법사 패널 (`hud.js`, `ai-command.js`, `security-console.js`, `sync-panel.js`, `telemetry-report.js`, `setup-wizard.js`) |
| `sw.js` · `vendor/three/` | 서비스 워커(앱 셸 오프라인 캐시·버전 키 정리) · three@0.170.0 로컬 벤더(three.module.min.js + GLTFLoader/OBJLoader/BufferGeometryUtils + MIT LICENSE) (0.45.0) |
| `README.md` | 버전별 변경 기록·파일 구조·알려진 제한 |
| `.dev/` | 로컬 헤드리스 테스트 하네스 — **`.gitignore` 대상, 저장소에 추적되지 않음**(배포에도 미포함) |
| `AGENTS.md` · `.gemini/GEMINI.md` | AI 에이전트 공통 규칙 / Gemini CLI 프로젝트 로컬 지침 (런타임 미포함) |

## 3. 테스트·검증 명령어 (파일에서 직접 확인한 것만)

```bash
# 헤드리스 동작 검사 (three.js 실제 모듈 + WebGLRenderer 목) — 2027-01-01 기준 2212개 통과, 0 실패
cd .dev && node test.mjs
```

- `.dev/test.mjs`는 `../src`를 `.dev/src`로 복사해 실행하며, 각 버전의 단언을 `check("0.45.0 — …", 조건, 상세)` 형식으로 누적합니다. 새 동작을 추가하면 **같은 형식으로 회귀 체크를 덧붙인 뒤** 전체 통과를 확인합니다.
- `.dev/`는 `.gitignore`에 있고 저장소·배포에 포함되지 않습니다(로컬 하네스). 새 클론에는 없으므로, 없다고 해서 테스트 하네스를 저장소에 새로 커밋하지 않습니다.
- README의 `node ../work/verify/check-graph.mjs ..`는 **저장소 밖 로컬 스크립트**입니다. v0.45.0에서 버전 확인을 `0.45.0`/스키마 8로 올리고 telemetry·setup-wizard 순수성/마크업/배선, vendor·importmap·sw.js·폴백 검사 10건을 더해 **2027-01-01 실행 기준 97 통과 / 0 실패**입니다. 실행한다면 실패 원인이 내 변경인지 먼저 구분합니다.
- **모바일 확인**: 390×844 세로 화면에서 확인합니다. 검증용 임시 HTML·iframe 페이지는 확인 후 반드시 제거합니다(과거 `chore: ... 임시 iframe 페이지` → 제거 커밋 관례).
- **배포 확인**: `main` 푸시 후 GitHub Pages 배포 성공 여부와 라이브 URL `https://swaz-lee.github.io/ar-space-paint/` HTTP 200을 확인합니다.

## 4. 핵심 작업 규칙

1. **계획 먼저** — 큰 기능·리팩터링은 건드릴 파일, 지켜야 할 계약, 검증 방법을 먼저 적고 시작합니다.
2. **테스트 우선** — 버그 수정은 재현 체크를 먼저, 새 기능은 계약 체크를 먼저 추가한 뒤 구현합니다. 특히 아래 회귀를 내지 않습니다.
   - **개별 객체 델타 되돌리기**(`src/core/history.js`): 이력에는 그 동작이 바꾼 항목·필드만 델타로 기록하고, 되돌리기/다시 실행은 그 항목·필드만 되돌립니다. 재생 중(`runtime`) 개체의 `center`·`motionTime`·회전·`scaleMul`·`billboard`(`ENTITY_RUNTIME_FIELDS`)는 비교·복원에서 제외 — 사용자가 건드리지 않은 움직이는 개체가 되감기면 안 됩니다. 삭제 복구는 `_removedTail`.
   - **개체 드래그·방향키 정밀 이동**(v0.43.0): 드래그를 시작하는 손짓은 꾹 누르기 인식(`_fireLongPress`)이 끼어들지 않아야 하고(`_cancelLongPress`), 드래그 중에는 선택 개체 ID 를 고정한 채 다른 개체 통과를 허용하되 **놓을 때** `checkMove` 로 충돌을 판정합니다(겹치면 마지막 유효 자리/원래 자리로). 드래그 시작~끝은 이력 1단계(`개체 드래그 이동`)이며, 실제로 움직인 드래그는 탭(`_handleTap`)으로 처리하지 않습니다. 방향키(`nudgeSelectedEntityDirection`)는 카메라 수평 기준 + Y축, 보폭 `NUDGE_CONFIG.steps`(0.05·0.15·0.5m), 꾹 누르기 버스트 1단계, `_nudgeAvailability`(viewer·권한 `can('edit')`·남의 구역) 가드를 지킵니다. 광선 `pick()` 은 선분 허용치(`HIT_TEST_CONFIG.pickLineThresholdMeters`)를 좁혀 윤곽선이 이웃 개체를 대신 고르지 않게 합니다.
   - **체험 리포트(0.45.0)**: `normalizeTelemetryEvent` 화이트리스트만 저장합니다 — 이름·전화번호·정확 GPS·카메라 프레임·UA 원문을 넣지 않고 익명 세션 ID·시각·구역 ID·상태 코드·굵은 기기 유형만 남깁니다. 읽기 `getTelemetryReport`는 감사 항목을 남기지 않고, 내보내기/초기화는 `telemetryExport`/`telemetryClear` capability와 감사(`telemetry.export/clear`)를 거칩니다. 저장 상한(`maxEvents`/`maxBytes`)을 우회하지 않습니다.
   - **오프라인 안정화(0.45.0)**: `three` 는 `vendor/three/` 로컬 파일만 importmap 으로 씁니다(외부 CDN 금지). `sw.js` 의 `PRECACHE` 목록은 `src/**/*.js`·`vendor`·`index.html` 전체를 포함해야 하며, 런타임 자원을 더하면 목록과 `CACHE_VERSION` 을 함께 올립니다. 부팅 폴백 UI(`#boot-fallback`)와 `__arMarkBooted` 를 깨지 않습니다.
   - **현장 5분 셋업(0.45.0)**: 마커 생성·크기 변경·스캔·적용은 새 경로를 만들지 않고 기존 `addMarkerAnchor`/`updateMarkerAnchor`/`startMarkerScan`/`applyMarkerCode`(RBAC `_guardMarker`·이력·감사)를 재사용합니다. 신뢰도 문구는 `evaluateMarkerAnchorHealth` 결과를 그대로 씁니다.
   - **QR·마커 현장 고정**(v0.44.0): 마커 앵커 레지스트리는 장면 `anchor.markers` 에만 저장하고, 페이로드(`arspace://anchor?v=1&scene=…&zone=…&id=…`)는 `encodeMarkerPayload`/`decodeMarkerPayload` 로 결정론적으로 다루며 잘못된 입력은 `{ok:false, code}` 로 거부합니다. `resolveAnchorTransform` 은 마커 인식→장면 원점 보정의 순수 함수(three·DOM 비의존)입니다. 등록·수정·삭제·적용은 `_guardMarker`(viewer 모드 차단 + `can('anchor')`)와 감사(`anchor.marker.*`), 마커 목록 델타 undo/redo(`applyMarkerListPatch`)를 지킵니다. viewer 모드의 QR 위치 맞춤은 **세션 전용**(`sessionOnly`, 장면 저장·감사 없음)입니다. 카메라 인식의 자세는 `estimateMarkerDetection` 의 **근사**이며(`BarcodeDetector` 는 3D 자세를 주지 않음), 시뮬레이션 인식은 `simulated:true` 로만 표시합니다.
   - **RBAC·PIN·감사**(`src/core/governance.js`): 권한은 `can(capability)` 단일 판단. PIN 실패 5회 → 30초 잠금, 세션 타임아웃 자동 잠금(잠기면 뷰어로 내려감), PIN은 솔트+SHA-256 해시만 저장. **권한 없는 읽기(예: `listAuditLog` 거부)가 감사 항목을 남겨 상태 갱신 루프를 만들지 않아야 합니다**(v0.42.0 회귀 수정).
   - **충돌 검사**: 이동·회전·배치·AI 도구는 `resolvePlacement`(AABB)와 회전 OBB SAT(`obbIntersectInfo`/`obbPushOut`, 구역 이탈 포함)를 거칩니다.
   - **AI 가드레일**: 모든 도구 호출은 `validateToolCall`을 통과해야 하고 `executePlan`은 실행 직전 전부 재검증합니다. unknown tool · invalid params · 구역/개체 충돌 · 잠긴 구역(`locked`) · 남의 구역/개체(`foreign_owner`) · 뷰어 모드(`viewer_mode`) · 세션 미실행(`not_running`)은 차단입니다.
3. **최소·격리 변경** — 요청 범위 밖 리팩터링·이름 변경·버전 범프·포맷팅을 섞지 않습니다. 새 런타임 의존성·빌드 도구·번들러를 넣지 않습니다(three는 importmap 고정).
4. **스키마 호환** — 장면 형식을 바꾸면 `SCHEMA_VERSION` 올림 + `migrateToVn` 추가 + 마이그레이션 테스트. 기존 v8 장면과 `localStorage` 저장분이 그대로 열려야 합니다. 저장 키·형식을 이유 없이 바꾸지 않습니다.
5. **실패를 숨기지 않는다** — 예외를 조용히 삼키지 말고 `{ ok: false, code, message }`처럼 호출자가 판단할 수 있게 돌려줍니다. 사용자 메시지는 한국어로, 뷰어에는 내부 id·개발 용어를 노출하지 않습니다.
6. **완료 전 확인** — 전체 테스트 통과 → `git status`/`git diff`로 변경 범위 확인 → 390×844 확인 → (배포 시) 라이브 200 확인.

## 5. 보안 체크리스트 (커밋 전)

- [ ] **하드코딩된 비밀값 없음** — API 키·비밀번호·PIN·토큰을 코드·주석·테스트·커밋·장면 JSON·공유 URL에 넣지 않습니다. 외부 LLM 키는 브라우저 `localStorage(ar_space_paint:v2:aiExternal)`에만 저장하고 비밀번호 입력 필드로 받습니다. PIN은 평문 저장 금지(솔트+SHA-256, `governance.js`).
- [ ] **경계에서 입력 검증** — 마커 페이로드(`decodeMarkerPayload`: 버전·스키마·식별자·길이·깨진 인코딩 거부)와 마커 레코드(`normalizeMarkerAnchors`: 잘못된 항목·중복 id 제거, 오프셋·크기 범위 제한), 장면 가져오기(`importSceneData`/`parseSceneJson`), Patch 가져오기(`parseScenePatch`), 모델 업로드(`model-import.js`: 형식·크기·GLB 헤더·외부 참조 거부), 이미지 자산(`assets.js`: data URL 길이·SVG 스크립트 거부), 텍스트(`text-spec.js`), AI 도구 params(JSON Schema, `additionalProperties:false`), 외부 LLM 응답(깨진 JSON·미등록 도구·잘못된 params·개수 초과 → 계획 전체 거부).
- [ ] **HTML 이스케이프 / XSS 방지** — 사용자 입력·장면 문자열을 `innerHTML`로 넣지 않습니다. `textContent`/`createElement`를 씁니다. 현재 유일한 `innerHTML` 대입은 앱이 직접 만든 QR SVG(`xr-session.js`의 `qrToSvg`)뿐입니다. 부득이 HTML을 조립하면 `< > & " '`를 이스케이프합니다. `eval`/`new Function` 금지.
- [ ] **권한 확인** — `can(capability)` 우회, PIN/잠금/세션 타임아웃 우회, 감사 누락 금지. 민감 행위(역할 변경·PIN 설정/해제·잠금·삭제·가져오기·템플릿 적용·Patch 병합 적용·AI 실행·기준점 변경·성능 정리·감사 내보내기/비우기)는 `AuditLog`에 남깁니다.
- [ ] **외부 전송 최소화** — 외부 LLM 전송은 사용자가 [외부 AI로 해석]을 누를 때만 한 번. 자동 전송·자동 실행·백그라운드 호출·새 제3자 런타임 의존성 금지.
- [ ] **오류 메시지 정리** — 내부 경로·스택·키·토큰·내부 구현을 노출하지 않습니다.

## 6. 커밋·배포 규칙

- **Conventional Commits**: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `ci`. 기존 이력처럼 한국어 요약을 쓰고, 버전 관련 변경이면 `(v0.45.0)`을 붙입니다. 예: `docs: add ECC-based AGENTS.md and .gemini/GEMINI.md guidelines`, `fix(v0.45.0): ...`.
- 한 커밋 = 한 목적. 테스트 통과 후 커밋합니다. 임시 검증 파일은 커밋 전에 제거합니다.
- **`main` 푸시 = 배포**입니다. 푸시 후 GitHub Pages 배포 성공과 라이브 URL을 확인합니다. GitHub Pages 캐시는 ~10분 남을 수 있습니다.
- `.nojekyll`이 있어 Jekyll을 거치지 않고 루트 파일을 정적으로 서빙합니다. `.gemini/`·`AGENTS.md` 같은 점 폴더/문서는 앱 런타임 자원(`index.html`, `src/`)에 포함되지 않으므로 서빙·동작에 영향이 없습니다. 다만 커밋·푸시되는 파일은 공개 저장소에 보이므로 민감정보를 넣지 않습니다.
- `.dev/`·`node_modules/`는 `.gitignore` 대상입니다. `.dev/`를 추적 대상에 추가하지 않습니다.

## 7. 알려진 공백 — 없는 기능을 있다고 가정하지 말 것

- **원격 동기화 서버 미연동**: `RemoteSceneAdapter`는 HTTP 계약과 요청 코드만 있으며 endpoint가 없으면 항상 `not_connected`입니다. 실시간 동시 편집(CRDT/프레즌스)은 아닙니다 — 리비전 기반 비동기 Patch 교환입니다.
- **서버측 인증·RBAC 미구현**: PIN 잠금은 이 브라우저(`localStorage`)의 로컬 잠금 문입니다. 실제 계정 인증·권한 발급(OAuth + 서버 RBAC)은 아직 없습니다.
- **외부 LLM 실제 호출 미검증**: 계약·요청 코드·JSON 스키마·검증 파이프라인만 준비되어 있고, 실제 Gemini/OpenAI 호출 품질은 사용자 키가 있어야 확인됩니다.
- **실공간 AR 앵커링**: GPS 정확도·표본 흔들림·보정량·갱신 경과로 추정한 신뢰도 점수(0~100)뿐입니다. ARCore/ARKit 앵커·클라우드 VPS/SLAM 신뢰도는 미구현. `immersive-ar`는 WebXR를 지원하는 안드로이드 크롬 + ARCore에서만, iOS Safari는 미리보기만 됩니다.
- **QR·마커 현장 고정(v0.44.0)**: 카메라 스캔은 브라우저 내장 `BarcodeDetector`(Android Chrome 등)에서만 동작하며, 데스크톱·iOS Safari는 미지원(테스트 인식·코드 입력만). `BarcodeDetector` 가 3D 자세를 주지 않으므로 마커 위치·방향은 화면상 상자 위치·겉보기 크기(가정 화각 60°, `physicalSizeM`)로 구한 **근사**입니다 — 정밀 SLAM/ARCore 앵커가 아니며 실기기 카메라에서의 거리 정확도·인쇄 크기 보정은 미검증입니다. 마커 방향은 카메라를 바라보는 쪽으로 가정합니다. `[테스트 마커 인식]` 은 시뮬레이션이며 성공을 실제 인식처럼 표시하지 않습니다.
- **실기기 S펜 미검증**: 필압·기울기·호버·사이드 버튼·팜 리젝션은 Pointer Events 표준과 데스크톱 [펜 시뮬] 기준으로만 확인되었습니다. 갤럭시 S펜 실기기 값은 미검증입니다.
- **오프라인 검증 한계(0.45.0)**: 서비스 워커는 https(GitHub Pages)·localhost 에서만 등록되고, 실제 비행기 모드 전환은 자동 QA 에서 흉내내지 못해 **캐시 완전성·등록·cache-first 응답**으로 검증했습니다. 실기기 비행기 모드 확인이 남아 있습니다. 체험 리포트는 이 브라우저 `localStorage` 에만 쌓입니다(서버 수집·기기 간 집계 없음). 미리보기 카메라가 고정된 동안에는 `zone_enter` 가 쌓이지 않습니다(걸어 들어오는 AR·워크스루에서 발생).
- **자동 브라우저/시각 회귀 테스트 없음**: 390×844 확인은 수동입니다. 저장소에 CI 워크플로·테스트 파일이 커밋되어 있지 않습니다(`.dev/` 로컬 하네스).
- **되돌리기 한계**: 이미지/모델 자산(`assets`/`models`)은 이력 델타에 포함되지 않고(구역·개체 참조만 되돌아감), 템플릿·장면 JSON 불러오기는 이력을 새로 시작합니다. `layer.visibility`·`scene.switchMode`는 장면 데이터가 아니라 이력에 남지 않습니다. `scene.applyTemplate`은 되돌리기 불가(preview 경고로 안내).
- **공유·협업 한계**: 공유 링크는 읽기 스냅샷, 함께 보기(BroadcastChannel)는 같은 브라우저 탭 안에서만, QR에는 선(strokes)·이미지/모델 원본이 빠집니다. 장소 목록은 이 기기 `localStorage`에만 있습니다.
- **스토리지 한계**: 자동 저장·공유 크기 보호 상한(모델 원본 8MB, 최종 1.5MB 등)과 성능 예산(`FIELD_CONFIG.perf`, warn/over)이 있습니다. 상한을 우회하지 않습니다.

## 8. 출처

이 문서의 작업·보안·커밋 규칙 골격은 **`affaan-m/ECC`**(MIT 라이선스)의 공개 `.gemini/GEMINI.md`가 제시하는 핵심 지침 패턴(plan → test → implement → review → verify, 불변·최소 변경, 경계 입력 검증, 비밀값 하드코딩 금지, HTML 이스케이프/XSS 방지, 권한 확인, conventional commits)을 이 프로젝트의 구조와 현재 상태(`v0.45.0`, 스키마 8, 2축 플랫폼, RBAC/PIN/감사, Patch 병합, AI 도구 계층, 앵커 신뢰도/성능 예산, QR·마커 현장 고정, 체험 리포트·오프라인 안정화·5분 셋업)에 맞게 **경량 적응**한 것입니다. ECC의 전체 에이전트·스킬·훅·명령은 컨텍스트 비대화를 막기 위해 가져오지 않았습니다.

```text
MIT License — Copyright (c) 2026 Affaan Mustafa

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
