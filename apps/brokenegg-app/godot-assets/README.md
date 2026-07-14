# Godot 웹뷰어 로컬 테스트 에셋

이 폴더는 **gitignore** 됩니다(대용량 바이너리). Godot export 원본을 둔다.
같은 오리진 라우트 핸들러(`src/app/godot/[...path]/route.ts`)가 여기서 파일을 읽어 서빙한다(**로컬 dev**).
**`/ko/viewer/poim` 에서 실제 렌더 검증 완료(헤드리스 Chrome 스크린샷).**

> **프로덕션(R2)**: 같은 로직을 Cloudflare Worker 로 포팅해 R2 에서 서빙한다(egress $0).
> 업로드 `node godot-assets/upload-r2.mjs <id>` · 배포/명령은 `workers/godot-viewer/README.md`.
> Next.js 는 `NEXT_PUBLIC_GODOT_CDN_BASE` 가 있으면 Worker, 없으면 이 로컬 핸들러로 폴백.

```
godot-assets/
├── compress.mjs        # .br 생성 + zip store 재포장 (교체 후 1회 실행)
├── upload-r2.mjs       # R2 업로드 (프로덕션)
├── _shared/            # 모델 간 공유 엔진 (익스포트끼리 동일함을 실측 확인)
│   ├── viewer.js           # 엔진 로더 (핸들러가 executable 치환)
│   └── viewer.wasm.br      # 엔진 (37.7MB → br 7.5MB)
└── <id>/               # QR id 별 폴더 (현재: poim) — 모델별 파일만
    ├── viewer_function.js  # ⭐ 필수! prograssbar/downloadFileLength 전역 + initSetting
    ├── viewer.pck.br       # 뷰어 앱 씬 (익스포트마다 달라 공유 불가, br 1.1MB)
    ├── poim_scene.zip      # 모델 데이터 store 판 (compress.mjs 가 재포장; 진행률 크기 산출용으로 보관)
    └── poim_scene.zip.br   # ⭐ 실제 서빙본 (store+br: 33.4MB → 21.0MB)
    # viewer.wasm/pck 원본은 .br 만든 뒤 삭제 가능(핸들러가 .br 즉석 해제 폴백).
```

**공유 규약**: 서빙(로컬 route.ts·프로덕션 Worker 동일)은 `<id>/<file>` 이 없으면 `_shared/<file>` 로
폴백한다. 모델별 파일이 있으면 그게 우선. 이 구조로 **모델당 저장 42.4MB → 22.1MB**.

**엔진이 다른 익스포트 대응(자동)**: 익스포트마다 viewer.js/viewer.wasm 이 다를 수 있다 →
**익스포트 전체를 모델 폴더에 넣고 compress + upload 만 돌리면 된다.** `upload-r2.mjs` 가
모델 폴더의 엔진·부속 파일(오디오 워클릿 등)을 발견하면 `<id>/` 로 올리되(우선 적용),
`_shared` 와 **바이트 동일하면 자동 생략**(중복 저장 방지). walker(mobilityWalker) 모델로 검증됨.

## ⚠️ 보관해야 할 파일
- `_shared/`: `viewer.js` · **`viewer.wasm.br`** (1벌).
- 모델별: **`viewer_function.js`** · **`viewer.pck.br`** · **`<scene>.zip(.br)`**.
- `viewer_function.js` 와 `<scene>.zip` 을 빠뜨리면 엔진은 떠도 **씬이 안 뜬다**(초기 실패 원인이었음).
- `viewer_function.js`: 씬이 호출하는 전역(`prograssbar` 인터페이스, `downloadFileLength`)과 `initSetting` 정의.
- `<scene>.zip`: 진짜 모델 데이터. `initSetting.url` + `file` + `.zip` 을 **Godot HTTPRequest** 로 받는다 → url 은 **scheme+host 포함 전체 URL** 이어야 파싱됨.

## ✅ brotli 는 Content-Length 없이(chunked) 서빙한다 (egress 절감)
Godot 로더는 `new Uint8Array(Content-Length)` 로 버퍼를 미리 잡는다. br 사전압축본을 **Content-Length(압축크기)와 함께** 주면 디코드크기와 안 맞아 오버플로 → "Failed loading file".
→ `route.ts` 는 br 을 **ReadableStream(Content-Length 생략 → chunked)** 으로 보낸다. 브라우저가 자동 해제하므로 **압축 전송 유지 + 로더 호환**:
- `viewer.wasm`: 37.7MB → **7.5MB** 전송, `viewer.pck`: 3.4MB → **1.1MB** 전송.
- `<scene>.zip`: deflate 그대로는 br 효과가 없어서, compress.mjs 가 **무압축(store)으로 재포장 후 통째로 br** 한다
  (poim 실측 33.4MB → **21.0MB**). 클라이언트는 브라우저가 br 해제한 store-zip 을 받는다(Godot unzip 호환).
- `viewer.js`/`viewer_function.js`: 패치본을 무압축 서빙(작음).

**진행률(%)과 이중 다운로드**: 원본 `downloadFileLength` 는 총량을 얻으려고 zip 을 GET 으로 한 번 더
받는다(= 이중 다운로드). 사전압축 서빙은 Content-Length 도 없으므로, 서빙 시(route.ts)·업로드 시
(upload-r2.mjs) **store-zip 실측 크기를 상수로 덮어써** 진행률을 유지하고 중복 요청을 없앤다.

`compress.mjs <id|_shared>` 가 .br 생성과 zip 재포장을 전부 처리한다(교체 후 1회 실행).

## 핸들러가 자동으로 하는 치환 (route.ts)
- `viewer.js`:
  - `"executable":"viewer"` → `"executable":"/godot/<id>/viewer"` (동적 주입 시 currentScript 가 null 이라 경로 해석이 깨지는 것 방지).
  - `const engine = new Engine(...)` → `window.__godotEngine = ...` (위젯 언마운트 teardown 에서 `requestQuit()` 호출용).
- `viewer_function.js`: `url: ""` → `url: "http://<host>/godot/<id>/"` (HTTPRequest 가 전체 URL 요구).

## 메모리 teardown (한 탭 다중 전환 대비)
`GodotViewer` 언마운트 시: `__godotEngine.requestQuit()`(메인루프 종료) + `WEBGL_lose_context`(GPU 해제) + 주입 스크립트 제거.
다음 뷰어 로드 때 `var Godot` 재할당으로 이전 wasm 힙이 GC 대상이 됨. (QR=매 스캔 새 페이지면 전체 리로드로 자동 해제 → teardown 불필요. teardown 은 "한 탭에서 모델 여러 개 SPA 전환" 시나리오 대비.)

## 새 export로 교체 / 모델 추가

1. `godot-assets/<id>/` 에 모델별 파일(viewer_function.js / viewer.pck / <scene>.zip)을 덮어쓰기/추가.
   (엔진이 바뀐 익스포트면 viewer.js/viewer.wasm 을 `_shared/` 에 갱신 — 또는 이 모델만 다르면 `<id>/` 에.)
2. **`node godot-assets/compress.mjs <id>`** — pck `.br` 생성 + zip store 재포장 + zip `.br` 생성.
3. (프로덕션) **`node godot-assets/upload-r2.mjs <id>`** — R2 업로드. 엔진 갱신 시엔 `--shared` 도 실행.
4. (선택) 용량 줄이려면 `viewer.wasm`·`viewer.pck` **원본 삭제** — `.br` 만 있으면 동작.
5. dev 서버 새로고침. (`route.ts` 변경 아니면 재시작 불필요) — 새 id 는 코드 수정 없이 즉시 동작.
   - 데이터 파일명이 `poim_scene` 이 아니면 `viewer_function.js` 의 `file:` 값 확인.

## ⭐ 단일스레드 export로 원복 (멀티스레드 → 단일스레드)

단일스레드 재익스포트본을 받으면 **딱 한 곳만 되돌리면 된다.**

1. `godot-assets/<id>/` 파일을 단일스레드 export로 교체 → `node godot-assets/compress.mjs <id>`.
2. **`next.config.js` 의 `[멀티스레드 export 전용]` 마커로 감싼 `headers()` 블록 전체 삭제.**
   - 단일스레드는 SharedArrayBuffer 를 안 쓰므로 COOP/COEP cross-origin isolation 이 불필요.
   - 이걸 지우면 뷰어 페이지가 더 이상 cross-origin isolated 가 아니게 되고, 레이아웃의
     Google Fonts COEP 차단 경고도 사라진다.
3. dev 서버 **재시작**(`next.config.js` 변경은 HMR 미반영): `npm run dev`.

**그대로 두는 것(코드 변경 불필요):**
- `src/app/godot/[...path]/route.ts` — 에셋 서버. CORP 헤더는 단일스레드에서도 무해.
- `src/widgets/godot-viewer/*` — canvas 직접 마운트. 단일스레드 viewer.js 도 동일하게 자동 부팅.
- `src/app/[locale]/viewer/[id]/page.tsx` — 라우트.
- brotli 압축 파이프라인.

## 검증 빠른 체크 (교체/원복 후)

```bash
# 에셋 brotli + 타입
curl -sI -H "Accept-Encoding: br" http://localhost:3000/godot/<id>/viewer.wasm | grep -iE "content-encoding|content-type"
# 멀티스레드일 때만 떠야 함 / 단일스레드면 안 떠야 정상
curl -sI http://localhost:3000/ko/viewer/<id> | grep -iE "cross-origin-(opener|embedder)"
```

> 아키텍처 단일 출처: `brokenegg-doc/wiki/핵심 기술 - 3D 웹뷰어 배포 아키텍처.md` (§2 단일스레드, §5 COOP/COEP, §9 로컬 테스트). 스킬: `/godot-web-viewer`.
