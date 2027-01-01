# vendor/ — 로컬 벤더 파일 (v0.45.0 오프라인 안정화)

행사장 네트워크가 느리거나 끊겨도 앱이 뜨도록, `index.html` 의 importmap 이 외부 CDN(`esm.sh`) 대신
이 저장소 안의 파일을 가리킵니다. 빌드 도구는 여전히 없습니다(정적 파일 그대로 GitHub Pages 서빙).

| 경로 | 내용 | 크기 | 출처 |
| --- | --- | --- | --- |
| `three/three.module.min.js` | three.js 0.170.0 런타임 (MIT) | 약 676KB | `three@0.170.0/build/three.module.min.js` |
| `three/addons/loaders/GLTFLoader.js` | GLB/glTF 모델 불러오기 (MIT) | 약 108KB | `three@0.170.0/examples/jsm/loaders/GLTFLoader.js` |
| `three/addons/loaders/OBJLoader.js` | OBJ 모델 불러오기 (MIT) | 약 21KB | `three@0.170.0/examples/jsm/loaders/OBJLoader.js` |
| `three/addons/utils/BufferGeometryUtils.js` | GLTFLoader 가 쓰는 변환 유틸 (MIT) | 약 31KB | `three@0.170.0/examples/jsm/utils/BufferGeometryUtils.js` |
| `three/LICENSE` | three.js MIT 라이선스 고지 | 1KB | `three@0.170.0/LICENSE` |

- `index.html` importmap:
  - `"three": "./vendor/three/three.module.min.js"`
  - `"three/addons/": "./vendor/three/addons/"`
- `GLTFLoader.js` 는 `../utils/BufferGeometryUtils.js` 를 상대 경로로 import 하므로 폴더 구조를 그대로 유지합니다.
- `sw.js` 의 `PRECACHE` 목록에 이 파일들이 포함되어 있어 오프라인에서도 모델 불러오기까지 동작합니다.
- three.js 를 올릴 때는 같은 버전의 위 파일 4개 + LICENSE 를 교체하고 `sw.js` 의 `CACHE_VERSION` 을 올립니다.
- 모델 불러오기(3D 모델 편집)에 쓰는 addon 두 개만 포함합니다 — 쓰지 않는 addon 은 넣지 않습니다.
