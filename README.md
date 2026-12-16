# AR 공간 페인팅 툴 — 장면 저장·불러오기 + 안정성 보완 (0.7.0)

폰 카메라(AR) 위에 3D 선을 긋고, 공간을 **구역(존)** 으로 나눠 3D 개체를 서로 겹치지 않게 배치하며, 개체에 **경로 1개 + 동작 레이어 최대 3개**를 조합해 움직임을 만들고, **GPS(위·경도·고도) + 사용자 구역/수동 오프셋으로 위치를 2중 보정**하고, 이제 **작업한 장면(구역·개체·모션·선·기준점)을 자동 저장하고 JSON으로 내보내기/가져오기**할 수 있는 버전입니다.
`APP_VERSION 0.7.0` · `SCHEMA_VERSION 2`

## 0.7.0에서 달라진 점

### ① 장면(Scene) 자동 저장 · 불러오기 — 새 `[장면]` 탭

새로고침하면 구역·개체·모션·선·기준점이 모두 날아가던 문제를 해결했습니다. 이제 바뀔 때마다(획 종료·구역/개체/모션/기준점 변경 뒤 600ms 디바운스) `localStorage`에 자동 저장되고, 앱을 다시 열면 마지막 장면이 그대로 복원됩니다.

| 버튼 | 하는 일 |
| --- | --- |
| **지금 저장** | 기다리지 않고 바로 저장 (상태줄에 `저장됨 HH:MM r번호 · 구역 N · 개체 N · 선 N`) |
| **JSON 내보내기** | `ar-space-paint-<projectId>-r<revision>.json` 파일로 내려받기 (백업·다른 기기로 전달) |
| **JSON 가져오기** | 고른 JSON 파일을 검증·복구해 현재 장면을 통째로 교체 (바로 저장됨) |
| **기준점 놓기** | AR/미리보기에서 바닥을 한 번 탭하면 그 자리에 장면의 기준점(원점)을 다시 놓아요 — 같은 공간에서 다시 열었을 때 위치 맞추기 |

- **저장 형식 `SCHEMA_VERSION 2`**: 모든 좌표는 **로컬 앵커 원점 기준 미터(m)** 로 저장합니다(기기 절대좌표·화면 픽셀·Three.js 객체는 섞지 않음). 최상위에 `schemaVersion / appVersion / projectId / revision / savedAt / coordinateSpace` 를 고정해 추후 **다인 공유**의 기초를 마련했습니다.
  - `anchor.localOrigin {position, rotationY}` — 저장 당시 앵커 원점(다시 열 때 기본 배치 위치)
  - `anchor.geoHint {enabled, simulated, reference{lat, lon, alt, yawRad, arOrigin, marker, altitudeUsed}, manualOffset}` — GPS 기준점 힌트
  - `zones[{id, label, center, size}]` / `entities[{id, kind, center, size, zoneId, motion, motionPlaying, motionTime, pose}]` / `strokes[{id, brush, points}]`
  - 모션은 `rig {rigVersion, path, layers, speedScale}` 그대로 저장하되 파생값(`samples`·`lengths`·`up`)은 빼고 복원 때 다시 계산합니다.
- **v1 → v2 마이그레이션**: 예전 스키마(`schemaVersion 1`, `anchor{position, rotationY}`, `layers[].strokes[]`)로 저장된 파일도 불러오면 자동으로 v2로 승격합니다. 더 높은 스키마(v3+)는 "지원하지 않는 상위 스키마 — 앱을 업데이트해 주세요"로 명확히 거절합니다.
- **가져오기 검증·복구**: NaN·문자열 좌표, 음수/과대 크기(구역 0.4~4m, 개체 0.02~8m로 클램프), 알 수 없는 개체 종류·경로·레이어, 없는 `zoneId`(자유 배치로 복구)를 경고로 남기고 안전한 값으로 고칩니다.
- **손상·용량 초과 안전장치**: 저장 JSON이 깨졌으면 `ar_space_paint:corrupt:<시각>` 백업 키로 격리하고 빈 장면으로 시작합니다. `localStorage` 용량(5MB)이 가득 차면 앱이 멈추지 않고 "용량 초과 — JSON 내보내기로 백업하세요"를 상태줄에 표시합니다.
- 세션 종료·화면 끔·페이지 이탈 시 대기 중인 저장을 즉시 밀어 넣습니다.

### ② 안정성·사용성 보완 (제미나이 리뷰 반영)

- **백그라운드 복귀 dt 폭주 방지** — 프레임 간 시간 상한을 `0.05s`로 낮추고(`SESSION_CONFIG.maxFrameDtSeconds`), 화면이 꺼지면 진행 중인 획을 정리·저장한 뒤 복귀 때 프레임 시계를 리셋합니다.
- **GPS 보정 10Hz 스로틀** — `_updateGeoFrame` 재계산을 매 프레임에서 0.1초 간격으로 제한(발열·배터리). 기준점 잠금·재보정·시뮬레이션 직후에는 즉시 한 번 계산합니다.
- **다중 터치·마우스 오른쪽 버튼 방어** — 첫 손가락(primary)만 추적하고 두 번째 손가락·오른쪽 버튼은 무시합니다. 탭 판정은 이동량(`0.025` NDC)과 누름 시간(`≤700ms`)을 함께 봅니다.
- **수치 안전 가드** — 모션 결과에 NaN/Infinity가 섞이면 그 프레임을 건너뛰고, 가져오기 단계에서 모든 숫자를 검증합니다.
- **장면 탭 추가** — 상단 편집 탭이 `그리기 / 구역 / 개체 / 기준점 / 장면` 5개가 되었습니다.

## 지금 되는 것

| 기능 | 상태 |
| --- | --- |
| `[AR 시작]` — immersive-ar 세션, 평면 감지(reticle) | 됨 (WebXR 지원 안드로이드 크롬 + ARCore) |
| **[폰 붓]/[표면]/[공중]** 그리기 + `[전체 지우기]` | 됨 (0.4.0 그대로) |
| **[구역] 탭** — 생성·선택·넓게/좁게/높게/낮게·삭제, 겹침 차단 | 됨 |
| **[개체] 탭** — 큐브·구체·기둥·패널 배치·선택·크기·삭제, 겹침 차단 | 됨 |
| **경로** — 왕복(2점) / 경유지 경로(2~8점, 경로 완성) / 벽면 / 기둥 + 순환·곡선·속도 | 됨 |
| **동작 레이어** — 자전·공전·부유·바운스·흔들림·맥동·빌보드, 최대 3개 조합 | 됨 |
| 재생·일시정지·초기화, 재생 중 구역 이탈 차단·충돌 시 그 프레임 정지 | 됨 |
| **[기준점] 탭** — GPS 켜기/끄기, 시뮬레이션, 기준점 잠금/재보정, X·Y·Z 수동 0.1m 보정 | 됨 |
| **[장면] 탭** — 자동 저장, 지금 저장, JSON 내보내기/가져오기, 기준점 놓기, 상태줄 | **0.7.0 신규** |
| 브러시·색 선택 / 레이어 / 기기 간 실시간 공유 | 아직 없음 (2~3단계) |

## 폰에서 확인하는 순서 (3줄)

1. **[구역] → `+ 구역`**, **[개체] → `큐브`** → 탭해 선택 → `경유지 경로`로 2~3점 찍고 `경로 완성` → `자전`·`부유`를 눌러 조합 재생을 봅니다. **[그리기]** 에서 선도 하나 그어 둡니다.
2. **[장면] 탭** 에서 상태줄이 `저장됨 … 구역 1 · 개체 1 · 선 1` 로 바뀌는지 봅니다. → 브라우저 새로고침(또는 탭 닫고 다시 열기) → **[미리보기]** 를 누르면 구역·개체·모션·선이 그대로 복원됩니다.
3. **[장면] → `JSON 내보내기`** 로 파일을 받아 두고, **[장면] → `JSON 가져오기`** 로 그 파일을 다시 골라 같은 장면이 복원되는지 확인합니다. AR 세션을 새로 열었을 때는 `기준점 놓기` → 바닥 탭으로 저장된 장면을 원하는 자리에 놓습니다.

## 파일 구조 (의존 방향: `config → core → render/input → ui` 단방향)

| 파일 | 책임 |
| --- | --- |
| `index.html` | 화면 골격·HUD(편집 탭 5개 — 그리기/구역/개체/기준점/장면), importmap(`three@0.170.0` via esm.sh), 앱 진입점 |
| `src/config.js` | `APP_VERSION 0.7.0`·`SCHEMA_VERSION 2`·`EDIT_MODES(+scene)`·`MOTION_CONFIG`·`GEO_CONFIG`·**`SCENE_CONFIG`**(저장 키·디바운스·상한)·**`SESSION_CONFIG`**(dt 상한·탭 판정) |
| `src/core/scene-store.js` | **신규** 장면 직렬화(`exportSceneData`)·검증/복구(`importSceneData`)·v1→v2(`migrateToV2`)·월드↔로컬 좌표·모션 rig 로컬화/복원(`materializeScene`)·`localStorage` 어댑터(`saveToStorage`/`loadFromStorage`) — three 비의존 |
| `src/core/motion.js` | 경로 생성기·`createMotionRig`·`evaluateMotion` — 순수 계산 (변경 없음) |
| `src/core/spatial-solver.js` | 이동 결과의 구역 클램프·간섭 해소 (변경 없음) |
| `src/core/geo-anchor.js` | GPS 2중 보정 + **`restoreHint`/`clearRestored`**(장면 복원용 기준점 힌트) |
| `src/core/entity.js` | 개체 CRUD·모션 재생 + **`restore`**(복원), NaN 가드 |
| `src/core/zone.js` | 구역 CRUD + **`restore`**(복원) |
| `src/core/anchor.js` | 기준 원점·월드↔로컬 + 배열 위치 허용 |
| `src/core/xr-session.js` | 세션 수명주기 + **장면 자동 저장/수동 저장/내보내기/가져오기/기준점 놓기**, 화면 끔·이탈 시 저장, dt 상한, geo 스로틀, 탭 판정 보강 |
| `src/render/scene.js` | 씬·구역/개체 메시·오차 링·붓끝 (변경 없음) |
| `src/render/stroke.js` | 선 렌더링 + **`exportStrokes`/`restoreStrokes`** |
| `src/input/pointer.js` | 포인터 정규화 + 보조 손가락·마우스 오른쪽 버튼 무시 |
| `src/ui/hud.js` | 탭 5개 전환, 장면 버튼·상태줄(`setSceneInfo`) |

## 알려진 제한 (다음 단계 후보)

1. **다인 실시간 동기화 없음** — 저장 포맷에 `projectId`·`revision`·로컬 앵커 좌표를 넣어 두었으므로, 3단계에서 서버 동기화를 붙일 때 원점만 맞추면 같은 장면을 재사용할 수 있습니다.
2. **AR 세션의 기준점은 자동 복원되지 않습니다** — WebXR 트래킹 원점은 세션마다 새로 시작하므로, 저장된 장면을 AR에서 다시 열면 `[장면] → [기준점 놓기]`로 바닥을 한 번 탭해 자리를 잡아야 합니다(미리보기는 저장된 원점 그대로 복원).
3. **localStorage 단일 슬롯** — 자동 저장 슬롯 1개만 씁니다. 여러 작품 관리는 JSON 파일 내보내기로 합니다(프로젝트 목록·IndexedDB는 2단계 후보).
4. **GPS 고도는 여전히 믿지 않습니다** — `altitudeAccuracy ≤ 5m`일 때만 높이 반영, 그 외 수동 Y.
5. **구역은 축 정렬 박스(AABB)** — 회전 구역·곡면 벽은 아직 없습니다.
6. **재생 중 개체끼리의 회피 없음** — 부딪히면 그 프레임 멈춤(`clampAndHold`).
7. **iOS Safari** — `immersive-ar` 미지원, 미리보기만 가능.
8. **`xr-session.js` 비대화** — 0.7.0에서 장면 저장 로직은 `scene-store.js`로 분리했지만, 컨트롤러 자체는 아직 큽니다(다음 리팩터링 후보).

## 검증 (로컬 자동 검사)

- 문법·모듈 연결(`work/verify/check-graph.mjs`): 상대 import 30개, 명명 import 111개, DOM id 73개 전부 일치 — **6/6 통과**
- 동작(헤드리스, three.js 실제 모듈 + WebGLRenderer만 목): **434/434 통과**
  - 신규(0.7.0): scene-store 단위(앵커 좌표 왕복·v1→v2·라운드트립·회전 앵커 wall/spiral·불량 데이터 복구·손상 JSON 격리·용량 초과·상위 스키마 거절) 37건, 컨트롤러 통합(자동 저장·복원·장면 탭·기준점 놓기·내보내기/가져오기·파일 위젯·v1 저장본 부팅·손상/용량 초과 폴백·dt 상한·다중 포인터·geo 스로틀) 47건
  - 회귀: 0.4.0 페인팅, 0.5.0 구역/개체/이동, 0.6.0 범용 모션·GPS 2중 보정 350건 전부 통과
- 남은 확인: 실제 폰 크롬의 localStorage 자동 저장·파일 다운로드/선택·AR 세션 재개방 시 기준점 놓기 체감, 실제 GPS 실측 오차

## 개발용 검사 실행 (선택)

```bash
cd .dev && npm install three@0.170.0 && node test.mjs
node ../work/verify/check-graph.mjs ..   # 작업 공간 루트 기준: node work/verify/check-graph.mjs ar-painting-tool
```

`.dev/test.mjs` 는 three.js를 `node_modules/three`(WebGLRenderer 목)로 불러와 미리보기·AR 프레임 경로와 구역/개체/모션/GPS 보정/장면 저장 로직을 흉내 냅니다. Pages 배포에는 영향이 없습니다(숨김 폴더 + `.nojekyll`).
