# AR 공간 페인팅 툴 — 1단계 MVP (선 긋기)

폰 카메라(AR) 위에 3D 선을 긋고 지우는 최소 동작 버전입니다.
`APP_VERSION 0.2.1` · `SCHEMA_VERSION 1` · 저장/불러오기는 다음 단계(2단계) 범위입니다.

## 지금 되는 것

| 기능 | 상태 |
| --- | --- |
| `[AR 시작]` — immersive-ar 세션, 평면 감지 링(reticle) | 됨 (WebXR 지원 안드로이드 크롬 + ARCore) |
| 화면 터치·드래그로 공간 표면 위에 3D 선 긋기 | 됨 (hit-test 교점 기준, 평면 미인식 시 카메라 정면 1.5m 대체) |
| 손을 뗀 뒤 선이 월드 좌표에 고정 (폰을 움직여도 제자리) | 됨 |
| `[전체 지우기]` — 그린 선 전부 삭제 + GPU 리소스 해제 | 됨 |
| `[미리보기]` — WebXR 없는 PC/폰에서 가상 바닥에 드래그로 선 긋기 | 됨 (AR 없이 화면 확인용) |
| `[종료]` — 세션 정리, 재시작 가능 | 됨 |
| 저장·불러오기 / 브러시·색 선택 / 레이어 / 공유 | 아직 없음 (2~3단계) |

## 파일 구조 (의존 방향: `config → core → render/input → ui` 단방향)

| 파일 | 책임 |
| --- | --- |
| `index.html` | 화면 골격·HUD 버튼, importmap(`three@0.170.0` via esm.sh), 앱 진입점 |
| `src/config.js` | `APP_VERSION`·`SCHEMA_VERSION`·XR/hit-test/붓 기본 상수 |
| `src/core/xr-session.js` | AR·미리보기 세션 수명주기, 프레임 루프, 입력→hit-test→선 연결 |
| `src/core/hit-test.js` | WebXR hit-test 소스 관리, 터치 좌표→3D 교점, 미리보기 가상 평면 교점 |
| `src/core/anchor.js` | 기준 원점(position + rotationY) 관리, 월드↔로컬 좌표 변환 |
| `src/render/scene.js` | 씬·카메라·렌더러·조명·reticle·선 그룹 |
| `src/render/stroke.js` | 점 배열 → `THREE.Line`(+굵기용 `THREE.Points`), 전체 지우기·리소스 해제 |
| `src/input/pointer.js` | dom-overlay/캔버스 포인터 이벤트 → 정규화 좌표·드래그 상태 |
| `src/ui/hud.js` | 버전 배지, 상태 문구, 버튼 활성/비활성 |

## 폰에서 확인하는 절차

1. 이 폴더의 9개 파일을 저장소 경로 그대로 GitHub에 커밋·푸시합니다.
   (`index.html`이 루트, `src/...` 폴더 구조 유지 — 대소문자까지 동일하게)
2. 저장소 Settings → Pages → Source `Deploy from a branch` → `main` / `/(root)` 저장.
3. 배포 후 안드로이드 크롬에서 `https://<계정>.github.io/<저장소>/` 를 열고
   `[AR 시작]` → 바닥을 한 번 비추고 → 손가락으로 드래그해 선을 긋고 → 폰을 옆으로 움직여 선이 제자리에 남는지 확인
   → `[전체 지우기]` 로 지워지는지 확인. (PC에서는 `[미리보기]` 로 같은 확인)

AR이 안 열리면: HTTPS인지, ARCore(Google Play 서비스 for AR) 설치 기기인지, 크롬 카메라 권한을 허용했는지 확인합니다.

## 알려진 제한 (다음 단계 후보)

1. **선 굵기** — WebGL은 `LineBasicMaterial.linewidth`를 무시해 1px로만 그려집니다. 그래서 같은 점들을 `PointsMaterial`(지름 = `brush.width` 0.02m)로 겹쳐 그려 굵기를 보이게 했습니다. 더 매끈한 굵은 선은 2단계에서 `Line2`(three/addons)나 튜브 메시로 교체 예정.
2. **한 점만 찍으면 선이 안 남음** — `STROKE_DEFAULTS.minPointsForLine = 2` 라서 톡 치고 떼면 점이 그려지지 않습니다(드래그해야 선).
3. **공간 고정은 세션 안에서만** — 브라우저 AR 세션이 끝나면 트래킹 좌표계가 초기화됩니다. 같은 자리에 다시 남기려면 2단계의 원점 재정렬(1탭) 또는 저장/복원이 필요합니다.
4. **dom-overlay 미지원 기기** — immersive-ar에서 HUD 오버레이가 안 뜨는 기기에서는 버튼/터치 그리기가 동작하지 않습니다.
5. **미리보기 ↔ AR 전환** — 한 번에 한 모드만 실행되고, 모드를 바꾸려면 `[종료]` 후 다시 시작합니다.

## 검증 (로컬 자동 검사)

- 문법: 8개 모듈 + `index.html` 인라인 모듈 전부 `node --check` 통과
- 모듈 연결: import 상대 경로 9개 파일 전수 확인(누락 0), import 심볼/export 심볼 불일치 0, `index.html` 참조 DOM id 9개 전부 존재
- 동작(헤드리스, three.js 실제 모듈 + WebGLRenderer만 목): 미리보기 드래그로 선 생성→개수 증가→전체 지우기→종료→재시작, AR 프레임 경로의 hit-test 없음 시 1.5m 대체 좌표, 앵커 좌표 왕복 변환 등 **33개 항목 통과**
- 남은 확인: 실제 폰 크롬의 AR 세션·카메라 화면은 배포 후에만 확인 가능(자동 검사 범위 밖)

## 개발용 검사 실행 (선택)

```bash
cd .dev && npm install three@0.170.0 && node test.mjs
```
`.dev/test.mjs` 는 three.js를 `node_modules/three`(WebGLRenderer 목)로 불러와 미리보기·AR 프레임 경로를 흉내 냅니다. Pages 배포에는 영향이 없습니다(숨김 폴더 + `.nojekyll`).
