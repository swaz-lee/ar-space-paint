# GEMINI.md — Gemini CLI 프로젝트 로컬 지침 (AR 공간 플랫폼)

> 이 파일은 Gemini CLI가 이 저장소에서 작업을 시작할 때 가장 먼저 읽는 **요약 지침**입니다.
> 상세 규칙·디렉터리 구조·알려진 공백은 루트 [`AGENTS.md`](../AGENTS.md)를 따릅니다.
> 기준 시점: `APP_VERSION 0.45.0` · `SCHEMA_VERSION 8` (`src/config.js`).

## 정체성 (한 줄)

현실 공간 위에 콘텐츠를 배치·관리·제작하고 일반 사용자가 보고 반응하는 **AR 공간 플랫폼**. `index.html` + `src/**/*.js`(네이티브 ES 모듈)뿐인 **빌드 없는 정적 웹 앱**이며, `main` 푸시가 곧 GitHub Pages 배포(`https://swaz-lee.github.io/ar-space-paint/`)입니다. `three@0.170.0`은 `index.html` importmap이 로컬 `vendor/three/`를 가리켜 고정합니다(외부 CDN 없음, 0.45.0).

## 절대 지키기 (Non-negotiables)

1. **범위 밖은 건드리지 않는다** — 요청받은 것만. 문서/지침만 요청받으면 `src/`, `index.html`, 버전, 배포 설정은 그대로 둔다.
2. **의존성·빌드 도구를 늘리지 않는다** — 번들러·npm 런타임 의존성·`eval`/`new Function` 금지. `src/config.js → src/core → src/render·input → src/ui` 단방향, `src/core/*`는 three·DOM 비의존 순수 로직으로 유지. `sw.js`의 `PRECACHE` 목록은 `src/**/*.js` 전체를 포함해야 한다.
3. **비밀값 하드코딩 금지** — 외부 LLM 키는 브라우저 `localStorage(ar_space_paint:v2:aiExternal)`에만, 비밀번호 입력 필드로. PIN은 평문 저장 금지(솔트+SHA-256). 키·PIN·토큰을 코드·커밋·장면 JSON·URL·오류 메시지에 남기지 않는다.
4. **경계에서 검증하고 이스케이프한다** — 장면 JSON 가져오기(`importSceneData`/`parseSceneJson`), Patch(`parseScenePatch`), 모델 업로드(`model-import.js`), 이미지 자산(`assets.js`), 외부 LLM 응답(스키마 엄격 검증, 위반 시 계획 전체 거부). 사용자 문자열을 `innerHTML`에 넣지 않고 `textContent`/`createElement`를 쓴다.
5. **권한·감사 우회 금지** — 모든 권한 판단은 `can(capability)`(`src/core/governance.js`). PIN 잠금·시도 제한·세션 자동 잠금·`AuditLog` 기록을 건너뛰지 않는다. 상태 변경은 반드시 검증된 경로로: AI는 `validateToolCall` → `previewPlan` → `executePlan`, 이동·배치는 `resolvePlacement` + OBB SAT, 되돌리기는 개별 항목 델타(`src/core/history.js` — 움직이는 개체의 `runtime` 필드는 제외).
6. **스키마 호환** — 장면 형식을 바꾸면 `SCHEMA_VERSION` 올림 + `migrateToVn` + 마이그레이션 테스트. 기존 v8 장면과 `ar_space_paint:v2:*` 저장분이 그대로 열려야 한다.
7. **커밋은 Conventional Commits** — `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `ci` (+ 한국어 요약, 버전 관련이면 `(v0.45.0)`). 외부 LLM 전송은 사용자가 [외부 AI로 해석]을 누를 때만.

## 검증 (완료 전 필수)

```bash
cd .dev && node test.mjs     # 헤드리스 동작 검사 — 2027-01-01 기준 2212개 통과, 0 실패
```

- `.dev/`는 `.gitignore` 대상 로컬 하네스라 저장소·배포에 없다(새 클론에는 없음). 하네스를 저장소에 커밋하지 않는다.
- 버그 수정·새 기능은 `.dev/test.mjs`에 같은 형식(`check("0.45.0 — …", …)`)의 회귀 체크를 **먼저** 추가한다.
- 완료 전 `git status`/`git diff`로 런타임 코드 무변경·범위 일치를 확인하고, UI 변경이면 **390×844 세로 화면**에서 확인한다. 검증용 임시 페이지는 남기지 않는다.
- README의 `work/verify/check-graph.mjs`는 저장소 밖 로컬 스크립트다 — v0.45.0에서 `0.45.0`/스키마 8로 올리고 telemetry·setup-wizard 순수성/마크업/배선, vendor·importmap·sw.js·폴백 검사 10건을 더해 2027-01-01 기준 97 통과 / 0 실패.

## 리뷰·설계 요청 때 체크할 프로젝트 고유 포인트

| 포인트 | 확인할 것 |
| --- | --- |
| **2축 화면 분리** | 일반 사용자 뷰(`#viewer-hud`, `viewer` 역할)에 관리·편집·AI·내부 id가 새지 않는가. 관리자 콘솔(`#hud`)과 모드 전환(`btn-platform-switch`)·역할 게이트가 일관적인가. |
| **체험 리포트(v0.45.0)** | `telemetry.js` 화이트리스트가 이름·전화번호·정확 GPS·카메라 프레임을 버리는가 · 이벤트 5종만 저장하는가 · 링버퍼/바이트 상한 · 완주 판정 최소 규칙 · `telemetryExport`/`telemetryClear` 권한·감사 · 초기화 2단계 확인 모달 · 뷰어에 리포트 UI가 새지 않는가. |
| **오프라인 안정화(v0.45.0)** | importmap이 로컬 `vendor/three/`만 가리키는가(외부 CDN 없음) · `sw.js` PRECACHE가 `src/**/*.js`·`vendor`·`index.html` 전체를 덮는가 · 구버전 캐시 정리 · 부팅 실패 폴백(`#boot-fallback`·`__arMarkBooted`). |
| **현장 5분 셋업 마법사(v0.45.0)** | 새 마커 경로 없이 `addMarkerAnchor`/`updateMarkerAnchor`/`startMarkerScan`/`applyMarkerCode` 재사용(RBAC·이력·감사) · `evaluateMarkerAnchorHealth` 결과를 쉬운 배지로 · 390px 단계 칩·이전/다음 48px+ · JSON 백업에 장면+마커+설정. |
| **QR·마커 현장 고정(v0.44.0)** | 마커 앵커는 장면 `anchor.markers` 에만(스키마 8 유지, 기본 `[]`) · 페이로드는 `encodeMarkerPayload`/`decodeMarkerPayload` 로 결정론적이고 잘못된 입력은 `{ok:false, code}` 로 거부 · `resolveAnchorTransform` 은 순수 함수(three·DOM 비의존) · 등록/수정/삭제/적용은 `_guardMarker`(viewer 모드 차단 + `can('anchor')`)와 감사 `anchor.marker.*` · 마커 목록 델타 undo/redo · viewer QR 맞춤은 세션 전용(`sessionOnly`) · 카메라 인식 자세는 근사(`estimateMarkerDetection`)이고 시뮬레이션은 `simulated:true` 로만 표시 · 뷰어에는 진입 버튼 1개(`btn-viewer-marker`)만, 설정은 관리 콘솔 `좌표 보정` 탭. |
| **드래그·방향키(v0.43.0)** | 드래그 중 꾹 누르기 인식이 끼어들지 않는가(`_cancelLongPress`) · 드래그 중 다른 개체 통과 후 놓을 때만 충돌 판정(`_finishEntityDrag`/`checkMove`) · 드래그 1단계 이력 · 방향키는 카메라 수평 기준·Y축·보폭·버스트 1단계·권한/소유권 가드(`_nudgeAvailability`) · `pick()` 선분 허용치·숨긴 개체 제외. |
| **개별 객체 델타 undo/redo** | 되돌리기가 그 동작이 만진 항목·필드만 되돌리는가. `runtime` 움직이는 개체(`ENTITY_RUNTIME_FIELDS`)가 휩쓸리지 않는가. 삭제 복구(`_removedTail`)·연쇄 규칙·획 되돌리기·AI 실행 되돌리기가 한 단계로 동작하는가. |
| **RBAC / PIN / 감사 로그** | 새 기능이 `can(capability)`를 거치는가. 잠긴 콘솔 우회 경로(허브 역할 선택·직접 호출)가 막혀 있는가. 민감 행위가 `AuditLog`에 남는가. 권한 없는 조회가 감사 항목을 쌓아 갱신 루프를 만들지 않는가. |
| **AI 도구 가드레일** | 도구 추가·수정 시 JSON Schema(`additionalProperties:false`)·`validateToolCall`·`executePlan` 재검증·권한(`aiWrite`)·뷰어 모드 차단·충돌/잠긴 구역/남의 구역 차단·이력 한 단계가 모두 유지되는가. 외부 LLM 응답은 계획 전체 거부 원칙인가. |
| **모바일 390px 가독성** | 390×844 세로에서 버튼·배지 줄바꿈/겹침 없음, 한 손으로 닿는 위치, 도크 라벨 규칙, `overflow`·스크롤 가능 영역. 가로 화면·데스크톱에서만 되는 배치가 아닌가. |
| **정직한 범위 표시** | 원격 서버·서버 인증·외부 LLM 실호출·실기기 AR/S펜이 **미연동/미검증**임을 전제로 코드를 쓰는가(`not_connected`, 앵커 신뢰도는 GPS 추정치). 없는 성공·가짜 데이터를 만들지 않는다. |

## 알려진 공백 (과장 금지 — 상세는 `AGENTS.md` §7)

원격 동기화 서버 미연동(`RemoteSceneAdapter`는 계약만, Patch v1 비동기 교환) · 서버 인증/RBAC 미구현(PIN은 로컬 잠금 문) · 외부 LLM 실제 호출 미검증 · ARCore/ARKit/VPS/SLAM 앵커 미구현 · QR 마커 카메라 스캔은 `BarcodeDetector`(Android Chrome 등)에서만, 자세는 화면상 크기·위치 기반 근사(실기기 미검증) · iOS Safari는 미리보기만 · 실기기 S펜 미검증 · 오프라인 실전환(비행기 모드) 자동 QA 미검증(캐시 완전성·등록으로 검증) · 체험 리포트는 브라우저 localStorage 전용 · 자동 브라우저 회귀 테스트 없음(390×844 수동) · 자산(`assets`/`models`)은 이력 델타 제외, 템플릿·장면 불러오기는 이력 초기화.

## 출처

`affaan-m/ECC`(MIT, Copyright (c) 2026 Affaan Mustafa)의 공개 `.gemini/GEMINI.md` 핵심 지침 패턴(plan → test → implement → review → verify, 최소·불변 변경, 입력 경계 검증, 비밀값 금지, HTML 이스케이프/XSS 방지, 권한 확인, conventional commits)을 이 프로젝트에 맞게 경량 적응했습니다. 전체 라이선스 고지는 [`AGENTS.md`](../AGENTS.md) §8에 있습니다.
