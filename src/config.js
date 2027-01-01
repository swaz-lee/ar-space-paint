// [MODULE] src/config.js — 앱/스키마 버전, 플랫폼 2축(일반 사용자 뷰/관리 콘솔) 카테고리·레이어, 도구함(도크) 탭, 그리기 모드·스케치판·파일럿, 범용 모션(경로+레이어), 3D 모델·기즈모, 모델 편집·S펜·즐겨찾기·경량화·공간 실측, GPS 기준점·장면 저장, AI 명령 인터페이스 상수 정의

export const APP_VERSION = "0.45.0";
export const SCHEMA_VERSION = 8;

export const DRAW_MODES = {
  PHONE_BRUSH: "phoneBrush",
  SURFACE: "surface",
  AIR: "air",
  SLATE: "slate",
  ZONE_SNAP: "zoneSnap", // 0.13.0 — 선택한 구역의 벽면/바닥에 자석처럼 붙는 그리기
  PILOT: "pilot", // 0.23.0 — 조종사(파일럿) 모드: 핸들·스로틀로 공간을 주행하며 붓끝으로 그리기
};

// 상단 HUD 편집 탭 — 그리기(0.4.0 기능 유지) / 공간 구역 / 개체 제어 / 기준점(0.6.0) / 장면(0.7.0 저장·불러오기)
export const EDIT_MODES = {
  PAINT: "paint",
  ZONE: "zone",
  ENTITY: "entity",
  ANCHOR: "anchor",
  SCENE: "scene",
};

export const AIR_DISTANCE_OPTIONS = [1.0, 1.5, 2.0];

/**
 * AR 공간 플랫폼 2축 구조 (0.29.0) — 앱은 '그리기 툴'이 아니라 AR 공간 플랫폼으로 열린다.
 *  - 일반 사용자 모드(viewer): 생활형 AR 뷰. 광고·안내·위젯·아트를 카테고리·레이어로 켜고 끄며 보고 반응한다.
 *  - 관리자·설계자·기술자 모드(admin): 공간 관리 콘솔. ①공간·구역/권한·충돌 정책 ②개체·레이어 인벤토리
 *    ③좌표 보정 ④제작·수정 하위 도구 순으로 페인팅을 하위 도구로 둔다.
 * 기존에 개발한 구역·충돌·소유권·보정·그리기·3D 모델 편집·도구함은 전부 관리자·설계자 모드의 자산이다.
 */
export const PLATFORM_CONFIG = {
  modes: { VIEWER: "viewer", ADMIN: "admin" },
  modeLabels: { viewer: "일반 사용자", admin: "관리자·설계자·기술자" },
  modeIcons: { viewer: "👀", admin: "🛠" },
  defaultCategory: "art",
  viewerFilterStorageKey: "ar_space_paint:v2:viewerFilter", // 0.33.0 — 뷰어가 켜고 끈 카테고리·레이어 기억
  categories: [
    { id: "ad", label: "광고", icon: "📣", color: "#ffd166" },
    { id: "guide", label: "안내", icon: "🧭", color: "#5ce1e6" },
    { id: "widget", label: "위젯", icon: "🧩", color: "#7cf29c" },
    { id: "art", label: "아트", icon: "🎨", color: "#c084fc" },
  ],
  // 개체 종류별 기본 카테고리 — 관리자가 [카테고리] 칩으로 언제든 바꾼다
  defaultCategoryByKind: {
    cube: "art",
    sphere: "art",
    pillar: "art",
    panel: "widget",
    banner: "guide",
    sticker: "guide",
    image: "ad",
    model: "art",
  },
  // 뷰어의 레이어 필터 — 설치물(개체), 그림(획), 움직임(모션 진행)
  layers: [
    { id: "objects", label: "설치물", icon: "🧊" },
    { id: "strokes", label: "그림", icon: "🖍" },
    { id: "motion", label: "움직임", icon: "🌀" },
  ],
};

export const DRAW_CONFIG = {
  defaultMode: DRAW_MODES.PHONE_BRUSH,
  defaultAirDistanceMeters: 1.5,
  phoneBrushDistanceMeters: 0.45,
  phoneBrushStrokeWidth: 0.01, // 폰 붓은 눈앞 0.45m라 기본(0.02m)보다 얇은 펜 굵기
  smoothingAlpha: 0.42, // 0.35 ~ 0.5 사이 지수이동평균(EMA) 계수
  maxSurfaceRayDistanceMeters: 8.0,
  previewYawSpeed: 2.2,
  previewPitchSpeed: 1.8,
  previewMaxPitch: 1.25,
};

/**
 * 공간 가상 스케치판(Sketch Slate) — 0.8.0.
 * 눈앞에 세운 반투명 2D 판 위에서만 그려 2D 화면↔3D 공간 간극을 없앤다.
 * 판은 '따라오기(follow)'로 카메라 정면을 부드럽게 따라가거나, '고정(lock)'으로 월드 한 자리에 남는다.
 */
export const SLATE_CONFIG = {
  defaultDistanceMeters: 1.2,
  minDistanceMeters: 0.6,
  maxDistanceMeters: 2.6,
  distanceStepMeters: 0.2,
  defaultWidthMeters: 1.2,
  defaultHeightMeters: 0.8,
  followRatePerSecond: 5.5, // 따라오기 모드가 카메라 정면으로 수렴하는 속도(지수 감쇠)
  followMaxLagMeters: 2.4, // 이보다 멀어지면(시야 밖) 부드럽게가 아니라 바로 재배치
  minRayDistanceMeters: 0.12,
  maxRayDistanceMeters: 12.0,
  parallelEpsilon: 1e-4,
  strokeSplitGapMeters: 0.05, // 판 밖으로 나갔다 다시 들어올 때 이보다 벌어졌으면 획을 끊는다(인위적 직선 방지)
  gridDivisions: 8,
  color: 0x38bdf8,
  lockedColor: 0x7cf29c,
  hiddenFillOpacity: 0.0,
  fillOpacity: 0.12,
  gridOpacity: 0.28,
  borderOpacity: 0.9,
  onChangeCooldownMs: 120,
  storageKey: "ar_space_paint:v2:slate",
  maxPlacementHistory: 10,
};

/**
 * 되돌리기 이력(0.9.0, 0.36.0 델타 패치) — 단계마다 직전 기준 스냅샷과의 바뀐 항목·필드만 델타로 쌓는다.
 * 획 레코드는 구조 공유되어 점 배열이 복제되지 않는다.
 */
export const HISTORY_CONFIG = {
  maxSteps: 20,
  maxTotalPoints: 200000, // 20만 점을 넘으면 오래된 단계부터 버린다(메모리 안전)
  initialLabel: "시작",
};

/**
 * 붓 색·굵기(0.9.0) — 획마다 brush 로 저장되므로 스키마 변화 없음. 새 획부터 적용된다.
 */
export const BRUSH_CONFIG = {
  palette: [
    { id: "red", color: "#ff5a5f", label: "빨강" },
    { id: "amber", color: "#ffb703", label: "주황" },
    { id: "green", color: "#4ade80", label: "초록" },
    { id: "blue", color: "#38bdf8", label: "파랑" },
    { id: "violet", color: "#c084fc", label: "보라" },
  ],
  widths: [
    { id: "thin", meters: 0.008, label: "앀게" },
    { id: "mid", meters: 0.02, label: "보통" },
    { id: "thick", meters: 0.035, label: "굻게" },
  ],
  defaultColor: "#ff5a5f",
  defaultWidthMeters: 0.02,
  phoneBrushWidthMeters: 0.01, // 폰 붓 기본굵기(모드별 기본값)
  // 0.20.0 — 다른 방식의 페인팅: 네온(발광) 획. 획마다 brush.style 로 저장된다
  styles: [
    { id: "solid", label: "일반" },
    { id: "neon", label: "네온" },
  ],
  defaultStyle: "solid",
  neon: {
    haloPointsScale: 2.6, // 발광 점 크기 배율
    haloOpacity: 0.32,
    coreOpacity: 0.95,
  },
};

/** 지우개(0.9.0) — 탭한 지점에서 가장 가까운 획을 지운다 */
export const ERASER_CONFIG = {
  hitThresholdMeters: 0.045, // Line 기준 레이케스트 허용 거리(1px 선을 손가락 탭으로 맞히기 위한 여유)
  pointsThresholdFactor: 1.1, // Points(점 군집)는 조금 더 넓게
  maxHitDistanceMeters: 6.0,
};

/**
 * 개체 반응(트리거) — 0.10.0. 승주 님 비전의 '현실 공간 속 개체 상호작용'.
 * 근접(proximity)과 탭(tap) 두 가지로 개체가 스스로 반응하게 한다.
 * 판정은 기기(카메라)의 '수평 거리'로 한다 — 폰 높이는 사람마다 달라 세로 거리를 섞으면 키에 따라 반응이 달라진다.
 */
export const TRIGGER_CONFIG = {
  KINDS: {
    PROXIMITY: "proximity",
    TAP: "tap",
    GAZE: "gaze", // 0.19.0 — 일정 시간 바라보면 반응(시선 트리거)
  },
  ACTIONS: {
    PLAY: "play", // 이동(모션) 재생
    PAUSE: "pause", // 이동 정지
    TOGGLE: "toggle", // 재생/정지 전환
    HIGHLIGHT: "highlight", // 강조 표시만
  },
  kindLabels: {
    proximity: "근접 반응",
    tap: "탭 반응",
    gaze: "시선 반응",
  },
  actionLabels: {
    play: "재생",
    pause: "정지",
    toggle: "재생/정지",
    highlight: "강조",
  },
  defaultRadiusMeters: 1.5,
  minRadiusMeters: 0.4,
  maxRadiusMeters: 5.0,
  hysteresisMeters: 0.25, // 들어올 때 r, 나갈 때 r+h — 경계에서 떨지 않게
  cooldownMs: 1200, // 같은 개체가 연속으로 반응하는 최소 간격
  evaluateIntervalSeconds: 0.1, // 10Hz — 매 프레임 검사하지 않는다
  maxActivePerFrame: 3, // 한 번에 반응하는 개체 수 상한(모션·소리 폭주 방지)
  highlightMs: 900,
  activeColor: 0xffd166,
};

/**
 * 시선(Gaze / Look-at) 트리거 (0.19.0) — 폰·AR 글래스로 개체나 간판을 dwellMs 이상 바라보면 반응한다.
 * 판정은 카메라 정면(화면 중심)과 개체 중심 사이의 각도 — 개체 크기에 따라 허용 각을 넓힌다.
 * 실행 상태(dwell 누적·발화 여부)는 GazeTracker 가 들고 있고 저장하지 않는다.
 */
export const GAZE_CONFIG = {
  dwellMs: 1200, // 기본 응시 시간
  minDwellMs: 300,
  maxDwellMs: 5000,
  maxDistanceMeters: 9.0,
  baseAngleDeg: 7.0, // 작은 개체도 바라보기 편한 최소 시선 폭(시선 반각)
  marginDeg: 2.5,
  maxAngleDeg: 24.0,
  decayFactor: 2.5, // 시선을 벗어나면 누적 dwell 을 이 배속으로 깎는다
  cooldownMs: 1500,
  evaluateIntervalSeconds: 0.1, // 기존 반응 판정(10Hz)과 같은 주기
  ringColor: 0x5ce1e6,
  ringActiveColor: 0x7cf29c,
  ringRadiusFactor: 0.62,
  ringThickness: 0.018,
  ringSegments: 48,
};

/**
 * 장면 공유 링크(0.11.0) — 서버 없이 장면을 URL 해시로 넘긴다.
 * 좌표는 mm로 반올림하고 LZW+base64url 로 압축해 링크 길이를 줄인다.
 */
export const SHARE_CONFIG = {
  hashKey: "scene",
  codePrefix: "S1",
  precisionMeters: 0.001,
  maxCodeLength: 12000, // 이보다 길면 메신저에서 잘릴 수 있다고 경고
  maxImportBytes: 4000000,
};

/**
 * 구역 회전(OBB)·스타일 (0.13.0) — 현실 벽·테이블은 축에 나란하지 않다.
 * 구역을 Y축으로 돌리고 이름·색·투명도·잠금을 갖게 한다. 겹침 판정은 회전 사각형(SAT)으로 한다.
 */
export const ZONE_OBB_CONFIG = {
  rotationStepRad: Math.PI / 12, // 15도씩 회전
  rotationStepFineRad: Math.PI / 60, // 3도 미세 회전
  palette: ["#59c3ff", "#7cf29c", "#ffd166", "#ff7ab6", "#b07cff", "#ff8a5c"],
  opacities: [1, 0.6, 0.3],
  nameMaxLength: 16,
  epsilonMeters: 0.004,
  maxRotationRad: Math.PI * 2,
};

/**
 * 구역 표면 스냅 그리기 (0.13.0) — 선택한 구역의 6개 면 중 화면 광선이 닿는 면에 획을 붙인다.
 * 벽면에 그래피티, 바닥에 안내선을 그릴 때 좌표를 손으로 맞추지 않아도 된다.
 */
export const SNAP_PAINT_CONFIG = {
  faceOffsetMeters: 0.008, // 면에서 살짝 띄워 z-파이팅 방지
  maxDistanceMeters: 7.0,
  splitGapMeters: 0.4,
  faceLabels: {
    px: "오른쪽 벽",
    nx: "왼쪽 벽",
    pz: "앞 벽",
    nz: "뒤 벽",
    top: "바닥",
    bottom: "천장",
  },
};

/**
 * 실사용 품질(0.12.0) — 세로 화면·되돌릴 수 없는 동작 보호·성능 경고 임계값.
 */
export const UX_CONFIG = {
  clearConfirmMs: 3000, // [전체 지우기] 첫 탭 뒤 이 시간 안에 다시 누르면 실행
  clearArmLabel: "한 번 더",
  strokeWarnThreshold: 500, // 이보다 많으면 성능 안내를 한 번 띄운다
  manualOverrideMs: 5000, // 사용자가 직접 재생/정지한 개체는 이 시간 동안 자동 반응이 건드리지 않는다
  triggerRingSegments: 48,
  triggerRingColor: 0xffd166,
  triggerRingActiveColor: 0x7cf29c,
  triggerRingOpacity: 0.55,
  distanceReadoutEnabled: true,
};

/**
 * 3D 텍스트 배너·스티커 (0.14.0) — 개체에 문구를 실어 공간에 세운다.
 * 글자는 캔버스 텍스처로 그리므로 폰트 로딩 실패·캔버스 없는 환경에서는 색판으로 대체한다.
 */
export const TEXT_CONFIG = {
  maxLength: 40,
  stickerMaxLength: 4,
  bannerSize: [0.9, 0.26, 0.02],
  stickerSize: [0.24, 0.24, 0.02],
  defaultColor: "#ffffff",
  background: "#0b1220",
  colors: ["#ffffff", "#ffd166", "#7cf29c", "#5ce1e6", "#ff7ab6"],
  glyphs: ["★", "→", "↑", "ⓘ", "☕", "🎨", "✓", "!", "♥", "◀"],
  textureWidth: 512,
  textureHeight: 160,
  stickerTextureSize: 192,
  fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  fontWeight: 800,
};

/**
 * 연쇄 트리거(미니 로직) (0.15.0) — "A 구역에 들어가면 → B 배너가 켜지고 → C 개체가 움직인다".
 * 규칙은 장면 데이터로 저장되고, 실행 상태(마지막 발화 시각·once 여부)는 저장하지 않는다.
 */
export const CHAIN_CONFIG = {
  EVENTS: {
    ZONE_ENTER: "zoneEnter",
    ZONE_EXIT: "zoneExit",
    ENTITY_ENTER: "entityEnter",
    ENTITY_EXIT: "entityExit",
    TAP: "tap",
    MANUAL: "manual",
    GAZE: "gaze", // 0.19.0 — 개체를 일정 시간 바라보면(시선 트리거)
  },
  ACTIONS: {
    PLAY: "play",
    PAUSE: "pause",
    TOGGLE: "toggle",
    SHOW: "show",
    HIDE: "hide",
    HIGHLIGHT: "highlight",
    SPEED: "speed",
    EMIT: "emit", // 다른 개체에 이벤트를 이어 보낸다(깊이 제한)
  },
  eventLabels: {
    zoneEnter: "구역 입장",
    zoneExit: "구역 퇴장",
    entityEnter: "개체 근접",
    entityExit: "개체 이탈",
    tap: "탭",
    manual: "직접 실행",
    gaze: "시선 응시",
  },
  actionLabels: {
    play: "재생",
    pause: "정지",
    toggle: "재생/정지",
    show: "보이기",
    hide: "숨기기",
    highlight: "강조",
    speed: "속도",
    emit: "이어 보내기",
  },
  maxRules: 24,
  maxActionsPerRule: 4,
  maxDepth: 3,
  defaultCooldownMs: 900,
  zoneHysteresisMeters: 0.06,
  maxRulesInQr: 6,
};

/**
 * 원탭 공간 템플릿 (0.16.0) — 처음 연 사람도 1초 만에 놀랄 수 있는 완성형 장면.
 * 템플릿은 '로컬 좌표 장면 JSON'을 그대로 만들어 기존 검증·마이그레이션 경로로 넣는다.
 */
export const TEMPLATE_CONFIG = {
  list: [
    { id: "popup", name: "팝업스토어", tagline: "회전 간판 + 입장 배너 + 근접 웰컴" },
    { id: "gallery", name: "갤러리 동선", tagline: "작품 패널 + 기둥 네온 트레일" },
    { id: "safety", name: "공사 안전구역", tagline: "빗금 경고존 + 출입금지 배너" },
    { id: "photozone", name: "포토존", tagline: "스티커 프레임 + 회전 별 + 축하 연출" },
  ],
};

/** 서버 없는 다인 협업 (0.17.0) — 같은 브라우저의 탭·창끼리 BroadcastChannel 로 장면을 맞춘다 */
export const COLLAB_CONFIG = {
  channelPrefix: "ar-space-paint:room:",
  defaultRoomId: "demo",
  broadcastThrottleMs: 350,
  heartbeatMs: 2500,
  peerTimeoutMs: 7000,
};

/** QR 즉시 공유 (0.17.0) — 장면 구조를 이진 포장(pack)해 한 장의 QR 에 담는다 */
export const QR_CONFIG = {
  eccLevel: "L",
  maxVersion: 20,
  quietZoneModules: 4,
  modulePixelSize: 4,
  maxPayloadBytes: 861, // 20-L 데이터 코드워드
  packHashKey: "pack",
  packPrefix: "P1",
};

/**
 * QR·마커 기반 현장 고정(Anchor) (0.44.0) — 비용 0원·외부 계정/유료 API 없이
 * 현장에 붙인 QR 마커로 장면 원점을 다시 맞춘다.
 *  - 페이로드: `arspace://anchor?v=1&scene=<projectId>&zone=<zoneId>&id=<anchorId>[&label=…]`
 *  - 마커 위치(worldOffset)·방향(yawDeg)은 장면 로컬 좌표계 기준이며 레지스트리(장면 JSON anchor.markers)에 저장한다.
 *    (QR 에는 식별자만 담아, 오프셋을 고쳐도 QR 을 다시 인쇄하지 않아도 된다)
 *  - 실제 카메라 인식은 브라우저 내장 BarcodeDetector(Android Chrome 등)만 쓰며, 3D 자세는 주지 않으므로
 *    화면상 위치·겉보기 크기로 근사 추정한다(정밀 SLAM/ARCore 앵커 아님 — 문서에 명시).
 */
export const MARKER_CONFIG = {
  payloadScheme: "arspace://anchor",
  payloadVersion: 1,
  payloadMaxLength: 256,
  sceneIdMaxLength: 64,
  zoneIdMaxLength: 48,
  anchorIdMaxLength: 48,
  labelMaxLength: 24,
  maxAnchors: 32,
  defaultPhysicalSizeM: 0.2,
  minPhysicalSizeM: 0.05,
  maxPhysicalSizeM: 1.0,
  sizeStepM: 0.05,
  yawStepDeg: 15,
  offsetStepM: 0.05,
  maxOffsetAbsM: 50,
  maxDetectionAbsM: 1000,
  maxDetectionDistanceM: 12,
  defaultFovDeg: 60,
  qrMaxVersion: 12,
  qrPixelSize: 6,
  qrQuietZoneModules: 4,
  scanIntervalMs: 250, // 카메라 QR 스캔 주기(BarcodeDetector.detect)
  staleMs: 10 * 60 * 1000, // 마지막 인식 후 이 시간이 지나면 신뢰도에 감점·안내
  health: { goodScore: 75, fairScore: 45 },
  simulateDriftM: { x: 0.3, y: 0, z: -0.2 }, // [테스트 마커 인식] 이 가정하는 인식 오차(시뮬레이션)
  simulateYawDriftDeg: 5,
  history: {
    addLabel: "마커 앵커 등록",
    updateLabel: "마커 앵커 수정",
    removeLabel: "마커 앵커 삭제",
    applyLabel: "마커 앵커 적용",
  },
};

/**
 * 체험 리포트 — 계측 최소선 (0.45.0) · 완전 0원·외부 전송 없음.
 *  - 방문자·세션 단위 이벤트를 이 브라우저 localStorage 에만 기록한다(서버·계정·쿠키 없음).
 *  - 개인정보 최소화: 이름·전화번호·정확 GPS·카메라 프레임·UA 원문은 저장하지 않는다.
 *    남기는 것은 익명 세션 ID·타임스탬프·이벤트 종류·구역 ID·상태 코드, 그리고 세션 시작의
 *    굵은 기기 유형(android/ios/desktop/other)과 AR 지원 여부(boolean)뿐이다.
 *  - 저장 상한: 최근 maxEvents 건 + 직렬화 바이트 maxBytes(초과 시 오래된 것부터 순환 제거).
 */
export const TELEMETRY_CONFIG = {
  tabMode: "telemetry", // 도크의 체험 리포트 탭(엔진 EDIT_MODES 와 분리된 HUD 전용 모드 값)
  storageKey: "ar_space_paint:v2:telemetry",
  maxEvents: 400,
  maxBytes: 120000, // localStorage 값 길이 상한(문자 수 기준 — 대략 120KB)
  maxSessionIdLength: 32,
  maxZoneIdLength: 48,
  maxCodeLength: 32,
  uiRecentLimit: 6,
  types: {
    SESSION_START: "session_start",
    MARKER_SCAN: "marker_scan",
    ZONE_ENTER: "zone_enter",
    OBJECT_INTERACT: "object_interact",
    EXPERIENCE_COMPLETE: "experience_complete",
  },
  typeLabels: {
    session_start: "세션 시작",
    marker_scan: "마커 스캔",
    zone_enter: "구역 진입",
    object_interact: "개체 상호작용",
    experience_complete: "체험 완주",
  },
  deviceLabels: {
    android: "Android",
    ios: "iPhone·iPad",
    desktop: "PC",
    other: "기타 기기",
  },
  sessionModeLabels: {
    ar: "AR 세션",
    preview: "미리보기 세션",
    admin: "관리 콘솔",
  },
  hourlyBuckets: 24,
  history: {
    clearLabel: "체험 리포트 초기화",
  },
};

/**
 * 현장 5분 셋업 마법사 (0.45.0) — 운영자 직원이 개발자 없이 마커 크기 입력 → 스캔 → 신뢰도 → 빠른 테스트 →
 * 발행 준비 요약까지 따라 하는 단계별 안내. 기존 markerAnchor 자산(스캔 루프·resolveAnchorTransform·
 * evaluateMarkerAnchorHealth)을 그대로 재사용하며, 이 모듈은 단계 규칙·문구·백업 페이로드만 순수하게 다룬다.
 */
export const SETUP_WIZARD_CONFIG = {
  tabMode: "setup",
  storageKey: "ar_space_paint:v2:setupWizard",
  stepCount: 5,
  steps: [
    { step: 1, id: "size", short: "크기", title: "마커 실제 크기 입력" },
    { step: 2, id: "scan", short: "스캔", title: "QR·마커 스캔" },
    { step: 3, id: "health", short: "신뢰도", title: "보정량·앵커 신뢰도 확인" },
    { step: 4, id: "test", short: "테스트", title: "빠른 테스트" },
    { step: 5, id: "publish", short: "완료", title: "발행 준비 완료" },
  ],
  defaultPhysicalSizeM: 0.2, // A4 한 장에 크게 인쇄한 QR 기준(≈20cm)
  physicalSizePresets: [
    { id: "a4", label: "A4 가득 (20cm)", meters: 0.2 },
    { id: "a5", label: "A5 (15cm)", meters: 0.15 },
    { id: "small", label: "A6 (10cm)", meters: 0.1 },
    { id: "large", label: "대형 (30cm)", meters: 0.3 },
  ],
  backupFormat: "ar-space-paint-setup-wizard",
  backupVersion: 1,
};


/** 1인칭 워크스루 시뮬레이터 (0.17.0) — WebXR 없이도 걸어 다니며 구역·반응을 체험 */
export const WALK_CONFIG = {
  eyeHeightMeters: 1.55,
  walkSpeedMPS: 1.25,
  runSpeedMPS: 2.4,
  turnSpeedRadPerSec: 1.9,
  lookSensitivity: 2.1,
  maxPitchRad: 1.15,
  boundsMeters: 6.0,
  stepSmoothingPerSecond: 12,
  headBobMeters: 0.012,
  headBobHz: 1.8,
};

/** 격자 스냅·정렬 (0.16.0) — 손으로 놓아도 딱 맞게 */
export const GRID_CONFIG = {
  stepMeters: 0.1,
  minY: -2.0,
  maxY: 3.0,
};

/**
 * 이미지 포스터·로고 (0.20.0) — 기본 도형을 넘어 실제 광고물·작품을 공간에 세운다.
 * 이미지는 장면의 assets[] 에 data URL 로 저장되고 개체(imageId)가 참조한다.
 * QR 이진 포장에는 원본이 담기지 않으므로 QR 로 받은 쪽은 색판(자리표시)으로 보인다 — 전체는 링크/JSON.
 */
export const ASSET_CONFIG = {
  maxAssets: 8,
  maxDataUrlLength: 800000, // data URL 길이 상한(약 600KB 원본)
  maxFileBytes: 600000,
  allowedMime: ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"],
  nameMaxLength: 24,
  maxDimension: 2048,
  defaultWidth: 600,
  defaultHeight: 800,
  posterSize: [0.7, 0.9, 0.02],
  fallbackColor: 0x1b2230,
  presets: [
    { id: "sale", name: "SALE 50%", label: "세일" },
    { id: "open", name: "GRAND OPEN", label: "오픈" },
    { id: "art", name: "ART SPACE", label: "작품" },
    { id: "arrow", name: "→ NEXT", label: "안내" },
    { id: "neon", name: "NEON LOGO", label: "네온" },
    { id: "safe", name: "KEEP CLEAR", label: "안전" },
  ],
};

/**
 * 현실 공간 레이어 — 장소(Place)별로 등록된 장면을 GPS 로 자동 매칭·전환한다 (0.21.0).
 * 장소 목록은 장면 파일과 분리해 localStorage 에 두고, 각 장소의 scene 은 검증된 장면 JSON 이다.
 */
export const PLACE_CONFIG = {
  storageKey: "ar_space_paint:v2:places",
  maxPlaces: 12,
  nameMaxLength: 24,
  defaultRadiusMeters: 30,
  minRadiusMeters: 5,
  maxRadiusMeters: 200,
  hysteresisMeters: 3,
  switchCooldownMs: 2500, // 같은 장소가 연달아 재진입하지 않게
  autoSwitch: true,
  demoSpacingMeters: 60, // 데모 장소 3곳 간 거리
  creatorNameMaxLength: 16,
  defaultCreatorName: "나",
};

/** 무대 테마 (0.22.0) — 조명·안개·바닥·글로우로 공간 분위기를 바꾼다 */
export const STAGE_CONFIG = {
  defaultTheme: "midnight",
  themes: [
    { id: "midnight", label: "미드나잇", fog: 0x0a0f18, fogDensity: 0.035, sky: 0x2a3a55, ground: 0x0b0e15, ambient: 0.55, sun: 0xdbeafe, sunIntensity: 0.9, rim: 0x5ce1e6, rimIntensity: 0.35, floor: 0x1b2a44, glow: 0x5ce1e6, exposure: 1.05 },
    { id: "neon", label: "네온", fog: 0x12081f, fogDensity: 0.05, sky: 0x4a2a7a, ground: 0x140a20, ambient: 0.5, sun: 0xff7ab6, sunIntensity: 0.75, rim: 0xb07cff, rimIntensity: 0.6, floor: 0x2a1648, glow: 0xff7ab6, exposure: 1.15 },
    { id: "daylight", label: "자연광", fog: 0xdce8f2, fogDensity: 0.014, sky: 0xeaf4ff, ground: 0x8a8f96, ambient: 0.85, sun: 0xfff6e0, sunIntensity: 1.15, rim: 0x9bd0ff, rimIntensity: 0.2, floor: 0xb9c7d6, glow: 0x38bdf8, exposure: 1.0 },
  ],
  glowSpriteSizeFactor: 2.4,
  shadowOpacity: 0.32,
  shadowRadiusFactor: 1.1,
};

export const XR_CONFIG = {
  sessionMode: "immersive-ar",
  requiredFeatures: ["hit-test"],
  optionalFeatures: ["dom-overlay", "plane-detection"], // 0.28.0 — 평면 감지로 방 크기 자동 실측
  referenceSpaceType: "local",
  viewerSpaceType: "viewer",
};

export const HIT_TEST_CONFIG = {
  reticleInnerRadius: 0.055,
  reticleOuterRadius: 0.08,
  reticleColor: 0x5ce1e6,
  reticleAirColor: 0xffb703,
  // 0.43.0 — 개체 탭·드래그 광선이 윤곽선(LineSegments)을 맞히는 허용 거리(m). three 기본 1m 는 가까운 다른 개체의 윤곽선까지 잡았다
  pickLineThresholdMeters: 0.02,
  brushTipSphereRadius: 0.012,
  brushTipRingInnerRadius: 0.018,
  brushTipRingOuterRadius: 0.025,
  brushTipColor: 0x7cf29c,
  fallbackDistanceMeters: 1.5,
  fallbackFloorHeightMeters: -1.1,
};

export const STROKE_DEFAULTS = {
  minPointDistanceMeters: 0.01,
  minPointsForLine: 2,
  maxUndoSteps: 20,
  brush: {
    type: "solid",
    color: "#ff5a5f",
    width: 0.02,
    opacity: 1.0,
  },
};

// 간섭(충돌) 판정 공통 — 접촉면만 닿은 것은 겹침으로 보지 않는다
export const COLLISION_CONFIG = {
  epsilon: 0.002,
  maxPushAttempts: 8,
};

// 공간 구역(Zone) — 바닥에 세워 두는 반투명 바운딩 박스
export const ZONE_CONFIG = {
  defaultSize: [1.2, 1.4, 1.2], // [너비, 높이, 깊이] m — 기본 기둥(1.0m)이 여유 있게 들어가는 높이
  minSize: 0.4,
  maxSize: 4.0,
  resizeStepMeters: 0.2,
  floorOffsetMeters: 0.02, // 구역 바닥이 감지 평면에 살짝 떠 보이게
  placeDistanceMeters: 1.4, // 평면이 없을 때 카메라 정면 거리
  color: 0x59c3ff,
  selectedColor: 0x5ce1e6,
  warningColor: 0xff4d5e,
  fillOpacity: 0.1,
  selectedFillOpacity: 0.2,
  edgeOpacity: 0.85,
  labelPrefix: "구역",
};

// 개체(Entity) — 구역 안/공간에 배치하는 기본 3D 도형
export const ENTITY_CONFIG = {
  KINDS: {
    CUBE: "cube",
    SPHERE: "sphere",
    PILLAR: "pillar",
    PANEL: "panel",
    BANNER: "banner", // 0.14.0 — 공간에 세우는 3D 문자 배너
    STICKER: "sticker", // 0.14.0 — 글리프(이모지·기호) 스티커 스탬프
    IMAGE: "image", // 0.20.0 — 이미지 포스터·로고 패널(자산 참조 imageId)
    MODEL: "model", // 0.23.0 — 외부/프리셋 3D 모델(자산 참조 modelId)
  },
  labels: {
    cube: "큐브",
    sphere: "구체",
    pillar: "기둥",
    panel: "패널",
    banner: "배너",
    sticker: "스티커",
    image: "포스터",
    model: "3D모델",
  },
  defaultSizes: {
    cube: [0.25, 0.25, 0.25],
    sphere: [0.25, 0.25, 0.25],
    pillar: [0.2, 1.0, 0.2],
    panel: [0.6, 0.4, 0.03],
    banner: [0.9, 0.26, 0.02],
    sticker: [0.24, 0.24, 0.02],
    image: [0.7, 0.9, 0.02],
    model: [0.6, 0.6, 0.6],
  },
  colors: {
    cube: 0x6ea8ff,
    sphere: 0xffb703,
    pillar: 0xb07cff,
    panel: 0x7cf29c,
    banner: 0x0b1220,
    sticker: 0x38bdf8,
    image: 0x1b2230,
    model: 0x9fb4c9,
  },
  placeDistanceMeters: 1.2,
  placeLiftMeters: 0.02,
  zoneMarginMeters: 0.03, // 개체가 구역 벽에 닿지 않게 두는 여유
  scaleStep: 1.25,
  minScale: 0.25,
  maxScale: 4.0,
  selectedColor: 0x5ce1e6,
  warningColor: 0xff4d5e,
};

/**
 * 범용 모션 — 0.5.0의 고정 프리셋 3종을 "경로 1개 + 변형 레이어(최대 3개)" 조합으로 일반화한다.
 * 평가 순서는 항상 같다: 경로 위치 → 레이어 오프셋 → 회전/스케일 → 구역·충돌 해소(spatial-solver).
 */
export const MOTION_CONFIG = {
  // 이동 경로(위치의 기준선) — 한 개체에 하나만 붙는다
  PATHS: {
    WAYPOINTS: "waypoints", // 자유 경유지(직선/곡선, 왕복/순환/편도)
    WALL_FOLLOW: "wallFollow", // 벽면 따라가기(0.5.0 기능)
    SPIRAL: "spiral", // 기둥 휘감기(0.5.0 기능)
  },
  // 동작/변형 레이어 — 여러 개를 조합할 수 있다
  LAYERS: {
    SPIN: "spin", // 제자리 자전
    ORBIT: "orbit", // 궤도 공전
    BOB: "bob", // 상하 부유
    BOUNCE: "bounce", // 바운스(위로 튀었다 내려옴)
    SWAY: "sway", // 좌우 흔들림
    PULSE: "pulse", // 크기 맥동
    BILLBOARD: "billboard", // 카메라 바라보기
  },
  MODES: {
    PINGPONG: "pingpong",
    LOOP: "loop",
    ONCE: "once",
  },
  CURVES: {
    LINEAR: "linear",
    SPLINE: "spline", // Catmull-Rom
  },
  pathLabels: {
    waypoints: "경유지 경로",
    wallFollow: "벽면 따라가기",
    spiral: "기둥 휘감기",
  },
  layerLabels: {
    spin: "자전",
    orbit: "공전",
    bob: "부유",
    bounce: "바운스",
    sway: "흔들림",
    pulse: "맥동",
    billboard: "빌보드",
  },
  pointSpeedMPS: 0.3,
  wallSpeedHz: 0.18, // 벽면 좌우 왕복 주기(초당)
  wallSpanMeters: 1.2,
  wallBobMeters: 0.18,
  wallOffsetMeters: 0.08, // 벽면에서 띄우는 거리
  spiralTurns: 2,
  spiralDurationSeconds: 14,
  spiralDefaultRadius: 0.45,
  spiralRiseMeters: 0.9,
  minDurationSeconds: 0.6,
  maxFrameStepSeconds: 0.1, // 프레임이 튈 때 이동이 순간이동하지 않게
  maxWaypoints: 8,
  splineSamplesPerSegment: 12,
  maxLayers: 3, // 예측 가능성·성능을 위해 조합 수를 제한한다
  speedScaleStep: 0.25,
  minSpeedScale: 0.25,
  maxSpeedScale: 3.0,
  layerDefaults: {
    spin: { rateHz: 0.25, direction: 1 },
    orbit: { radius: 0.3, hz: 0.12, phase: 0 },
    bob: { amplitude: 0.08, hz: 0.25, phase: 0 },
    bounce: { amplitude: 0.12, hz: 0.3, phase: 0 },
    sway: { amplitude: 0.06, hz: 0.2, phase: 0 },
    pulse: { amplitude: 0.12, hz: 0.35, phase: 0 },
    billboard: {},
  },
  // 이동 중 간섭이 났을 때: 경계에서 떨지 않게 '그 프레임은 멈춘다'
  conflictPolicy: "clampAndHold",
  // 개체별로 고를 수 있는 간섭 정책 (0.15.0)
  POLICIES: {
    HOLD: "clampAndHold", // 정지 — 부딪히면 그 프레임을 멈춘다
    REFLECT: "reflect", // 반사 — 부딪힌 방향을 되돌려 살짝 튕긴다
    DETOUR: "detour", // 우회 — 막힌 축을 빼고 다른 축으로 미끄러진다
    ALLOW: "allow", // 통과
  },
  policyLabels: {
    clampAndHold: "정지",
    reflect: "반사",
    detour: "우회",
    allow: "통과",
  },
  maxStepMeters: 0.35, // 한 프레임 이동 상한 — 터널링 방지용 세분화 기준
};

/**
 * 기준점(GeoAnchor) — GPS는 정밀 3D 좌표가 아니라 '광역 힌트'로만 쓴다.
 * 1차 정합 기준은 로컬 앵커 원점 + 사용자 수동 오프셋이며, GPS는 보조 보정으로만 합성한다.
 */
export const GEO_CONFIG = {
  enabledByDefault: false,
  updateIntervalSeconds: 0.1, // 보정 재계산 주기 — 매 프레임 대신 10Hz로 제한(발열·배터리)
  // 정확도(m) 임계값 — 좋음/보통/나쁨 판정과 보정 가중치
  accuracyGoodM: 10,
  accuracyFairM: 30,
  accuracyPoorM: 100,
  weightGood: 1.0,
  weightFair: 0.5,
  weightPoor: 0.15,
  weightUnusable: 0,
  // 고도(altitude)는 이 값보다 나쁘면 아예 쓰지 않는다
  maxUsableAltitudeAccuracyM: 5.0,
  // 실제 보정에 반영하는 최대 이동량(한 번에) — 급격한 순간이동 방지
  maxCorrectionStepMeters: 0.25,
  maxCorrectionRadiusMeters: 2.0, // 누적 보정 상한
  correctionSmoothing: 0.35, // EMA
  manualStepMeters: 0.1,
  manualFineStepMeters: 0.05, // 0.33.0 — 미세 보정 스텝
  maxManualOffsetMeters: 5.0,
  // 시뮬레이션(권한 없음·데스크톱·미리보기) 기본값
  simulatedAccuracyM: 8,
  simulatedAltitudeAccuracyM: 3,
  simulatedDriftMeters: 0.4,
  simulatedDriftHz: 0.05,
  // HUD 표시
  errorRingColor: 0x59c3ff,
  correctedRingColor: 0xffb703,
  anchorMarkerRadiusM: 0.05,
  errorRingMinRadiusM: 0.25,
  errorRingMaxRadiusM: 0.9, // 화면에 보이도록 그리는 링의 최대 반경(실제 오차 수치는 HUD 에 표시)
  watchTimeoutMs: 10000,
  watchMaximumAgeMs: 1000,
};

/**
 * 장면(Scene) 저장·불러오기 (0.7.0) — SCHEMA_VERSION 2.
 * 모든 좌표는 로컬 앵커 원점 기준 미터(m) 좌표로 저장하고, 기기 절대좌표·Three.js 객체는 섞지 않는다.
 */
export const SCENE_CONFIG = {
  schemaVersion: 8,
  storageKey: "ar_space_paint:v2:autosave",
  metaKey: "ar_space_paint:v2:meta",
  corruptKeyPrefix: "ar_space_paint:corrupt:",
  autosaveDebounceMs: 600, // 획 종료·구역/개체/모션 변경 뒤 잠시 모았다가 저장
  exportFilePrefix: "ar-space-paint",
  maxStrokes: 2000,
  maxPointsPerStroke: 20000,
  maxZones: 200,
  maxEntities: 500,
  maxCoordinateAbs: 5000, // 비정상적으로 먼 좌표(미터) 상한 — NaN/폭주 값 방어
  minEntitySize: 0.02,
  maxEntitySize: 8.0,
  corruptBackupLimit: 3,
};

/** 세션·입력 안정성 상수 (0.7.0 — 백그라운드 복귀 dt 폭주 방지, 탭/드래그 판정) */
export const SESSION_CONFIG = {
  maxFrameDtSeconds: 0.05, // 프레임 간 시간 상한 — 화면 복귀 때 모션이 순간이동하지 않게
  tapMoveThresholdNdc: 0.025, // NDC 기준 — 이보다 적게 움직이면 '탭'
  tapMaxDurationMs: 700, // 탭으로 볼 최대 누름 시간 — 길게 누른 뒤 떼면 탭으로 보지 않는다
};

/**
 * 외부 3D 모델 (0.23.0) — 다른 곳에서 만든 .glb/.gltf/.obj 를 공간에 세우고 다듬는다.
 * 모델은 장면 models[] 에 data URL 로 담고 개체(modelId)가 참조한다.
 * 자체 완결형 파일만 받는다(.gltf 의 외부 .bin/텍스처 참조 거부) — 공유·저장이 한 파일로 끝나게.
 */
export const MODEL_CONFIG = {
  MAX_COUNT: 8,
  maxFileBytes: 1500000, // 원본 기준 1.5MB — localStorage 자동 저장·공유 링크 크기를 지키는 현실적 상한
  maxSourceBytes: 8000000, // 0.27.0 — 경량화 파이프라인으로 통과시킬 원본 상한
  maxDataUrlLength: 2200000,
  nameMaxLength: 24,
  formats: [
    { id: "glb", label: "GLB", ext: [".glb"], mime: ["model/gltf-binary", "application/octet-stream"] },
    { id: "gltf", label: "glTF", ext: [".gltf"], mime: ["model/gltf+json", "application/json", "text/plain"] },
    { id: "obj", label: "OBJ", ext: [".obj"], mime: ["text/plain", "application/octet-stream", ""] },
  ],
  accept: ".glb,.gltf,.obj",
  defaultHeightMeters: 0.6, // 놓을 때 모델이 차지하는 기본 높이
  presets: [
    { id: "rocket", name: "로켓", label: "로켓" },
    { id: "chair", name: "의자", label: "의자" },
    { id: "sign", name: "이정표", label: "이정표" },
  ],
  maxPlacementHistory: 8,
};

/**
 * 3D 편집 기즈모 (0.23.0) — Blender/Unity 식 이동·회전·스케일 핸들.
 * 화면 좌표 광선과 핸들 축의 최근접점으로 이동량을 계산해 손가락 드래그로 다룬다.
 */
export const GIZMO_CONFIG = {
  MODES: { MOVE: "move", ROTATE: "rotate", SCALE: "scale" },
  modeLabels: { move: "이동", rotate: "회전", scale: "크기" },
  axisColors: { x: 0xff5a5f, y: 0x4ade80, z: 0x38bdf8, uniform: 0xffd166 },
  lengthMeters: 0.38, // 개체 크기에 맞춰 늘어난다(아래 factor)
  lengthFactor: 0.9,
  minLengthMeters: 0.16,
  handleRadiusMeters: 0.02,
  pickTolerance: 0.055, // 광선–핸들 거리 허용치(손가락 두께)
  ringRadiusFactor: 0.62,
  ringTolerance: 0.07,
  snapMeters: 0.05,
  snapDegrees: 15,
  fineSnapMeters: 0.01, // 0.32.0 — 정밀 스냅(이동 1cm)
  fineSnapDegrees: 5,
  maxRotationRad: Math.PI * 2,
  scaleSensitivity: 1.0,
  minAxisScale: 0.05,
};

/**
 * 모델 편집 심화 (0.24.0) — 배치한 3D 모델의 재질·색 틴트, 파츠 분리/숨김, 클리핑 컷.
 * 편집값은 개체(entity)에 붙어 장면과 함께 저장된다(스키마 v7).
 */
export const MODEL_EDIT_CONFIG = {
  stylePresets: [
    { id: "original", label: "원본", roughness: null, metalness: null, emissive: 0 },
    { id: "metal", label: "메탈", roughness: 0.25, metalness: 0.9, emissive: 0 },
    { id: "matte", label: "매트", roughness: 0.95, metalness: 0.02, emissive: 0 },
    { id: "plastic", label: "플라스틱", roughness: 0.4, metalness: 0.05, emissive: 0 },
    { id: "glow", label: "발광", roughness: 0.5, metalness: 0.1, emissive: 0.55 },
  ],
  tints: [
    { id: "white", hex: "#ffffff", label: "원색" },
    { id: "red", hex: "#ff5a5f", label: "빨강" },
    { id: "amber", hex: "#ffb703", label: "주황" },
    { id: "green", hex: "#4ade80", label: "초록" },
    { id: "blue", hex: "#38bdf8", label: "파랑" },
    { id: "violet", hex: "#c084fc", label: "보라" },
  ],
  maxParts: 64,
  explodeStep: 0.22,
  maxPartOffset: 1.2,
  clipAxes: ["x", "y", "z"],
  clipMin: -0.5,
  clipMax: 0.5,
  clipStep: 0.08,
  defaultStyle: { preset: "original", tint: null, roughness: null, metalness: null, emissive: 0 },
  defaultParts: { selected: 0, hidden: [], offsets: {} },
  defaultClip: { enabled: false, axis: "y", offset: 0, flip: false },
};

/**
 * 삼성 S펜·스타일러스 인식 연동 (0.25.0) — 브라우저 Pointer Events 의 pointerType "pen" 을 쓴다.
 * 필압(pressure)·기울기(tiltX/tiltY)·호버·사이드 버튼(buttons & 32 / button 5)·팜 리젝션을 다룬다.
 * 설정은 장면과 분리해 localStorage 에 둔다.
 */
export const PEN_CONFIG = {
  storageKey: "ar_space_paint:v2:pen",
  pressureMinScale: 0.35,
  pressureMaxScale: 1.9,
  pressureCurve: 0.75,
  minWidthScale: 0.3,
  maxWidthScale: 2.2,
  neonOpacityBoost: 0.45,
  tiltMaxDegrees: 60,
  tiltPositionFactor: 0.025,
  hoverRadiusMeters: 0.055,
  hoverColor: 0x5ce1e6,
  hoverBarrelColor: 0xffd166,
  hoverRingThickness: 0.012,
  hoverSegments: 40,
  palmRejectionWindowMs: 1500,
  barrelButtons: 32,
  barrelButtonIndex: 5,
  barrelActions: [
    { id: "pick", label: "객체 선택·지우개" },
    { id: "eraser", label: "지우개" },
    { id: "snap", label: "스냅 전환" },
  ],
  defaultBarrelAction: "pick",
  defaultPalmRejection: true,
  simPressure: 0.72,
  simTilt: { tiltX: 14, tiltY: -10 },
  hoverTimeoutMs: 1500,
  badgeIdle: "펜 대기",
};

/**
 * 도구함 즐겨찾기 — 도크에 자주 쓰는 도구를 고정 (0.26.0).
 * 즐겨찾기 목록은 localStorage 에 따로 저장한다(장면 JSON 을 무겁게 하지 않는다).
 */
export const DOCK_FAVORITE_CONFIG = {
  storageKey: "ar_space_paint:v2:dockFavorites",
  maxFavorites: 6,
  mobileVisibleSlots: 4,
  defaults: ["eraser", "neon", "undo", "entity-cube"],
  catalog: [
    { id: "undo", label: "되돌리기", icon: "↩" },
    { id: "redo", label: "다시 실행", icon: "↪" },
    { id: "eraser", label: "지우개", icon: "🧽" },
    { id: "neon", label: "네온 붓", icon: "✨" },
    { id: "mode-slate", label: "스케치판", icon: "▦" },
    { id: "mode-pilot", label: "파일럿", icon: "🛩" },
    { id: "entity-cube", label: "큐브", icon: "🧊" },
    { id: "entity-model", label: "3D 모델", icon: "🗿" },
    { id: "zone-add", label: "구역 추가", icon: "▭" },
    { id: "trigger-gaze", label: "시선 반응", icon: "👁" },
    { id: "scene-save", label: "지금 저장", icon: "💾" },
    { id: "scene-share", label: "공유 링크", icon: "🔗" },
    { id: "stage-theme", label: "무대 테마", icon: "🎭" },
  ],
};

/**
 * 모델 경량화 파이프라인 (0.27.0) — 큰 .glb/.gltf/.obj 를 받아 감면(버텍스 클러스터링)·
 * 내장 텍스처 리사이즈·압축을 거쳐 기존 1.5MB 상한 안으로 넣는다. 원본 vs 경량화 수치를 안내한다.
 */
export const MODEL_OPTIMIZE_CONFIG = {
  maxSourceBytes: 8000000, // 원본 파일 상한(이 아래는 경량화 시도)
  targetBytes: 1500000, // 경량화 후 목표(장면·공유 크기 보호)
  targetTriangles: 12000,
  minTriangles: 400,
  decimationRatio: 0.5,
  maxTextureDimension: 1024,
  textureJpegQuality: 0.82,
  clusterCellsPerAxis: 48,
  maxReportLength: 22,
};

/**
 * 공간 실측 (0.28.0) — 파일럿 주행 경계와 미리보기 무대를 실제 방 크기에 맞춘다.
 * WebXR plane-detection 평면에서 자동 추정하거나, 수동으로 방 크기를 입력·프리셋으로 고른다.
 * 방 크기는 장면 settings.room 에 저장된다(스키마 v7).
 */
export const ROOM_CONFIG = {
  defaultPreset: "default",
  defaultWidth: 12.0,
  defaultDepth: 12.0,
  defaultHeight: 2.6,
  minSize: 2.0,
  maxSize: 20.0,
  step: 0.5,
  presets: [
    { id: "default", label: "기본 12×12m(반경 6m)", width: 12, depth: 12 },
    { id: "small", label: "작은방 3×3", width: 3, depth: 3 },
    { id: "studio", label: "원룸·오피스 5×4", width: 5, depth: 4 },
    { id: "living", label: "거실 6×5", width: 6, depth: 5 },
    { id: "meeting", label: "회의실 8×6", width: 8, depth: 6 },
    { id: "hall", label: "강당 12×9", width: 12, depth: 9 },
    { id: "custom", label: "직접 입력", width: 6, depth: 6 },
  ],
  sourceLabels: { preset: "프리셋", manual: "직접 입력", xr: "WebXR 평면 감지" },
  xrPlaneFeature: "plane-detection",
  pilotBoundaryPaddingMeters: 0.15,
  previewGridMarginMeters: 4.0,
  minPreviewGridSizeMeters: 10.0,
};

/**
 * 조종사(파일럿) 그리기 모드 (0.23.0) — 핸들로 방향을 잡고 페달·스로틀로 전진/후진하며 붓끝으로 그린다.
 * 미리보기에서는 시점 자체가 공간을 주행한다. AR 에서는 사용자가 직접 걷기 때문에 '그리는 붓대'(리그)가 주행한다.
 */
export const PILOT_CONFIG = {
  defaultMaxSpeedMPS: 1.1,
  minSpeedMPS: 0.1,
  maxSpeedMPS: 4.0,
  reverseRatio: 0.6, // 후진 최고 속도 = 전진의 60%
  accelerationMPS2: 1.8,
  brakeMPS2: 3.2,
  coastMPS2: 0.6, // 스로틀 0 일 때 자연 감속
  yawRateRadPerSec: 1.5,
  pitchRateRadPerSec: 1.1,
  maxPitchRad: 1.05,
  steerSmoothingPerSecond: 7.5,
  steerReturnPerSecond: 4.0,
  altitudeStepMeters: 0.15,
  altitudeHoldStepMeters: 0.2,
  minAltitudeMeters: -1.0,
  maxAltitudeMeters: 6.0,
  brushTipDistanceMeters: 1.0,
  eyeLiftMeters: 0.12,
  boundsRadiusMeters: 6.0,
  previewGridSizeMeters: 30.0, // 파일럿 주행 중 미리보기에서 움직임이 보이도록 까는 넓은 바닥 격자
  previewGridDivisions: 120,
  previewGridColor: 0x3a4f6b,
  boundaryRingColor: 0x5ce1e6,
  maxFrameStepSeconds: 0.05,
  hudUpdateIntervalSeconds: 0.1,
  resetMessage: "파일럿 리그를 제자리로 되돌렸습니다",
};

/**
 * 꾹 누르기 객체 인식 (0.23.0) — 눈앞의 개체를 450ms 누르면 인식해 즉시 편집으로 들어간다.
 * 이동 허용치는 NDC 기준이며, 그리기 중 눌렀어도 움직이지 않았으면 획은 버려진다(1점 획).
 */
export const LONG_PRESS_CONFIG = {
  holdMs: 450,
  moveToleranceNdc: 0.022,
  ringSizePx: 68,
  strokePickThresholdMeters: 0.05,
  strokePickMaxDistanceMeters: 6.0,
  cancelMessage: "",
};

/** 선택 상태·컨텍스트 패널 (0.23.0) — 꾹 눌러 인식한 대상의 이름·위치·크기·동작을 한 패널에서 다룬다 */
export const SELECTION_CONFIG = {
  kinds: { ENTITY: "entity", ZONE: "zone", STROKE: "stroke" },
  kindLabels: { entity: "개체", zone: "구역", stroke: "그린 선" },
  positionStepMeters: 0.05,
  sizeStepMeters: 0.05,
};

/**
 * 선택 개체 정밀 이동 — 방향키(D-pad) (0.43.0)
 *  - 빠르게 크게 옮길 때는 손가락 드래그, cm 단위 미세 조정은 방향키.
 *  - 방향은 지금 카메라가 바라보는 수평 기준(앞·뒤·좌·우) + 높이(Y) 위·아래.
 *  - 꾹 누르면 연속 이동하되 손을 떼거나 포인터가 취소되면 즉시 멈춘다(한 번의 누름 = 이력 한 단계).
 */
export const NUDGE_CONFIG = {
  steps: [
    { id: "fine", meters: 0.05, label: "정밀 0.05m" },
    { id: "normal", meters: 0.15, label: "보통 0.15m" },
    { id: "large", meters: 0.5, label: "크게 0.5m" },
  ],
  defaultStepMeters: 0.15,
  repeatDelayMs: 380, // 꾹 누르고 있으면 첫 연속 이동까지 기다리는 시간
  repeatIntervalMs: 110, // 연속 이동 간격
  historyLabel: "방향키 이동",
  dragHistoryLabel: "개체 드래그 이동",
};

/**
 * AI 명령 인터페이스 (0.35.0) — 하이브리드 AI-네이티브 구조.
 *  - 결정론적 하단 엔진(구역·충돌·권한·이력·렌더링)은 그대로. AI 는 반드시 Tool Registry 의
 *    검증된 도구 호출(toolCalls)을 통해서만 상태를 바꾼다.
 *  - 기본은 키 없이 동작하는 내장 결정론적 파서. 외부 LLM(Gemini / OpenAI 호환)은 선택 사항이며
 *    설정(키 포함)은 이 브라우저 localStorage 에만 저장하고 자동으로 아무 곳에도 보내지 않는다.
 */
export const AI_COMMAND_CONFIG = {
  tabMode: "ai", // 도크의 AI 명령 탭(엔진 EDIT_MODES 와 분리된 HUD 전용 모드 값)
  storageKey: "ar_space_paint:v2:aiExternal", // 브라우저 localStorage 전용 — 장면 JSON·저장소에 넣지 않는다
  maxCommandLength: 240,
  maxPlanTools: 4,
  maxLogEntries: 8,
  maxPromptChars: 12000,
  builtinLabel: "내장 파서 · 키 없이 동작",
  externalLabel: "외부 AI 연결됨",
  notice: "나중에 Gemini API 연결 가능 · 기본 내장 파서로 키 없이 동작",
  privacyNotice:
    "키는 이 브라우저(localStorage)에만 저장되며 저장소·서버로 자동 전송하지 않습니다. [외부 AI로 해석]을 누를 때만 입력한 명령과 도구 스키마가 설정한 엔드포인트로 전송됩니다.",
  providers: [
    {
      id: "gemini",
      label: "Google Gemini",
      defaultEndpoint: "https://generativelanguage.googleapis.com/v1beta",
      defaultModel: "gemini-2.0-flash",
    },
    {
      id: "openai-compatible",
      label: "OpenAI 호환 JSON 엔드포인트",
      defaultEndpoint: "https://api.openai.com/v1",
      defaultModel: "gpt-4o-mini",
    },
  ],
  exampleChips: [
    { id: "guideWidget", label: "안내 위젯 추가", command: "안내 위젯 추가해줘" },
    { id: "hideAd", label: "광고 숨기기", command: "광고 레이어 숨겨줘" },
    { id: "summary", label: "장면 요약", command: "현재 장면 요약해줘" },
    { id: "diagnostics", label: "진단 확인", command: "진단 정보 보여줘" },
  ],
};


/**
 * 거버넌스 (0.37.0) — 역할 기반 접근 제어(RBAC), 관리 콘솔 잠금(PIN·세션 타임아웃), 감사 로그(Audit Log).
 *  - 저장소·서버와 분리된 브라우저 localStorage 전용(장면 JSON·저장소에 넣지 않는다).
 *  - 기본값: 역할 admin · 잠금 없음 → 키·서버·PIN 없이 바로 체험. 현장에서는 PIN 을 걸어 즉시 잠글 수 있다.
 *  - PIN 잠금은 로컬 기기에서의 오조작·무단 진입을 막는 잠금 문(문지기)이며, 실제 계정 인증·권한 부여는
 *    상용 서버(OAuth + RBAC)가 맡는다 — 이 모듈은 같은 계약(can(capability))을 미리 갖춘 클라이언트 계층이다.
 */
export const GOVERNANCE_CONFIG = {
  tabMode: "security", // 도크의 권한·감사 탭(엔진 EDIT_MODES 와 분리된 HUD 전용 모드 값)
  securityKey: "ar_space_paint:v2:security",
  auditKey: "ar_space_paint:v2:auditlog",
  defaultRole: "admin",
  defaultSessionTimeoutSec: 900,
  sessionTimeoutOptions: [0, 300, 900, 1800, 3600], // 0 = 자동 잠금 없음
  maxFailedAttempts: 5,
  lockoutMs: 30000,
  pinMinLength: 4,
  pinMaxLength: 8,
  maxAuditEntries: 300,
  auditUiLimit: 30,
  roles: [
    { id: "viewer", label: "일반 사용자", icon: "👀", consoleAccess: false, desc: "광고·안내·위젯·아트를 보고 반응합니다 (편집 도구 없음)" },
    { id: "editor", label: "편집자", icon: "✏️", consoleAccess: true, desc: "공간·개체·그림·AI 명령으로 콘텐츠 편집 (역할·잠금·동기화·좌표 보정은 불가)" },
    { id: "admin", label: "관리자", icon: "🛡", consoleAccess: true, desc: "편집 + 역할·잠금·감사 로그·동기화·좌표 보정 전체 권한" },
    { id: "engineer", label: "현장 기술자", icon: "🧰", consoleAccess: true, desc: "현장 좌표 보정·진단·성능 예산·동기화 + 편집 (역할·잠금·감사 삭제는 불가)" },
  ],
  capabilities: {
    view: "일반 사용자 뷰 보기",
    edit: "장면 편집(구역·개체·그림·반응·되돌리기)",
    aiWrite: "AI 명령으로 상태 변경",
    security: "역할 변경·PIN 잠금 설정",
    auditView: "감사 로그 보기",
    auditExport: "감사 로그 내보내기(JSON·CSV)",
    auditClear: "감사 로그 비우기",
    telemetryView: "체험 리포트 보기",
    telemetryExport: "체험 리포트 내보내기(JSON·CSV)",
    telemetryClear: "체험 리포트 기록 초기화",
    sync: "동기화 어댑터·변경분(Patch) 병합 적용",
    anchor: "기준점·좌표 보정(세션·잠금·수동 보정·좌표 놓기)",
    diagnostics: "진단 리포트·앵커 신뢰도 상세",
    perf: "성능 예산 가드·세이프 모드·정리 실행",
  },
  roleCapabilities: {
    viewer: ["view"],
    editor: ["view", "edit", "aiWrite", "diagnostics", "telemetryView"],
    admin: ["view", "edit", "aiWrite", "security", "auditView", "auditExport", "auditClear", "telemetryView", "telemetryExport", "telemetryClear", "sync", "anchor", "diagnostics", "perf"],
    engineer: ["view", "edit", "aiWrite", "sync", "anchor", "diagnostics", "perf", "auditView", "auditExport", "telemetryView", "telemetryExport"],
  },
  actionLabels: {
    "role.change": "역할 변경",
    "security.pin.set": "콘솔 PIN 설정",
    "security.pin.clear": "콘솔 PIN 해제",
    "security.lock": "콘솔 잠금",
    "security.unlock": "콘솔 잠금 해제",
    "security.unlock.failed": "잠금 해제 실패",
    "security.autolock": "세션 만료 자동 잠금",
    "security.timeout": "세션 타임아웃 변경",
    "zone.add": "구역 추가",
    "zone.delete": "구역 삭제",
    "zone.update": "구역 수정",
    "zone.clear": "구역 전체 삭제",
    "entity.place": "개체 배치",
    "entity.delete": "개체 삭제",
    "entity.update": "개체 수정",
    "entity.hideAll": "전체 개체 숨김/표시",
    "category.hide": "카테고리 숨김/표시",
    "chain.change": "연쇄 규칙 변경",
    "template.apply": "템플릿 적용",
    "scene.save": "장면 저장",
    "scene.import": "장면 JSON 가져오기",
    "scene.place": "기준점 놓기",
    "history.undo": "되돌리기",
    "history.redo": "다시 실행",
    "ai.plan.execute": "AI 명령 실행",
    "ai.plan.denied": "AI 명령 차단",
    "sync.patch.export": "변경분(Patch) 내보내기",
    "sync.patch.apply": "변경분(Patch) 병합 적용",
    "sync.patch.denied": "변경분 병합 차단",
    "anchor.lock": "기준점 고정",
    "anchor.recalibrate": "기준점 재보정",
    "anchor.move": "기준점 수동 이동",
    "anchor.marker.add": "마커 앵커 등록",
    "anchor.marker.update": "마커 앵커 수정",
    "anchor.marker.remove": "마커 앵커 삭제",
    "anchor.marker.apply": "마커 앵커 적용",
    "anchor.marker.clear": "마커 보정 해제",
    "perf.action": "성능 정리·세이프 모드",
    "audit.export": "감사 로그 내보내기",
    "audit.clear": "감사 로그 비우기",
    "telemetry.export": "체험 리포트 내보내기",
    "telemetry.clear": "체험 리포트 초기화",
  },
};

/**
 * 현장 안정성 (0.40.0) — 실공간 앵커 신뢰도·드리프트 경고, 개체/모델/획 성능 예산 가드, 세이프 모드.
 *  - 웹 기반 MVP 의 정직한 범위: GPS 정확도·최근 fix 흔들림·보정량·갱신 경과로 '신뢰도 점수'를 추정한다.
 *    실제 SLAM/ARCore 앵커 신뢰도(클라우드 앵커·VPS)는 WebXR 기기 계층 과제다.
 */
export const FIELD_CONFIG = {
  anchor: {
    sampleWindow: 8, // 최근 fix 표본 수(드리프트 추정)
    accuracyGoodM: 4,
    accuracyFairM: 10,
    accuracyPoorM: 25,
    correctionPenaltyM: [1, 3, 6], // 보정량 구간(m) — 0 / -10 / -20 / -30
    driftGoodM: 0.5,
    driftFairM: 1.2,
    driftPoorM: 2.5,
    fixStaleMs: 5000,
    fixLostMs: 15000,
    goodScore: 75,
    fairScore: 45,
    advice: {
      inaccurate: "정확도가 낮습니다(±{acc}m) — 개방된 곳에서 [재보정]하거나 수동 미세 보정으로 맞추세요.",
      drift: "GPS 위치가 {drift}m 흔들립니다 — [기준점 잠금] 뒤 수동 보정으로 고정하는 것이 안전합니다.",
      stale: "위치 갱신이 {age}초째 없습니다 — GPS 신호·권한을 확인하세요.",
      correctionHigh: "자동 보정량이 {corr}m 로 큽니다 — 기준점을 다시 잡는 것을 권장합니다.",
      simulated: "시뮬레이션 위치입니다 — 실기기에서는 실제 GPS 로 확인하세요.",
    },
  },
  perf: {
    entitiesWarn: 120,
    entitiesMax: 200,
    zonesWarn: 40,
    zonesMax: 80,
    strokesWarn: 500,
    strokesMax: 900,
    strokePointsWarn: 80000,
    strokePointsMax: 150000,
    modelsWarn: 4,
    modelsMax: 8,
    assetsWarn: 12,
    assetsMax: 24,
    estMemoryWarnMB: 24,
    estMemoryMaxMB: 48,
    fpsWarn: 24,
    fpsCritical: 18,
    trimKeepRatio: 0.75,
    trimMinStrokes: 20,
  },
};
