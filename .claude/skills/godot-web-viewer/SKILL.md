---
name: godot-web-viewer
description: brokenegg-app(Next.js 16, Vercel)에서 Godot 4 웹 익스포트(HTML5/WASM) 3D 뷰어를 QR별 개별 라우트(/[locale]/viewer/[id])로 서빙하는 작업. 사용자가 `/godot-web-viewer`를 호출하거나 "godot/3d 뷰어 라우트 만들어줘, QR 3d 렌더 붙여줘, viewer.wasm/pck 임베드, 3d 뷰어 R2/CDN 호스팅"이라고 할 때 사용. 아키텍처 단일 출처는 brokenegg-doc/wiki "핵심 기술 - 3D 웹뷰어 배포 아키텍처". 일반 페이지(디자인/카피)는 /brokenegg-page, 일반 3D 콘텐츠 개념은 위키 "핵심 기술 - 3D 인터랙션" 담당.
---

# godot-web-viewer — Godot 3D 웹뷰어 QR 라우트 서빙

Godot 4 웹 익스포트(viewer.wasm/pck/js)를 brokenegg-app에 QR별 라우트로 붙이는 스킬.
**추측 금지** — 아키텍처 결정은 항상 단일 출처 위키 노트와 실제 export 파일을 먼저 읽는다.

> ✅ **구현·R2 실배포 검증 완료**(로컬 2026-06-24 · R2 Worker 실배포+저장 최적화 2026-07-14, 임시 계정 `test-mongte`). 정답은 위키 "✅ 검증된 구현"~"저장 최적화" 섹션 + `godot-assets/README.md`. 새 사실이 나오면 위키·이 스킬·README 를 함께 갱신.

## 호출 형태
```
/godot-web-viewer <무엇을>
예) /godot-web-viewer 새 모델(QR) 추가
    /godot-web-viewer Worker/핸들러 서빙 로직 수정
    /godot-web-viewer 프로덕션 CDN 스위치 점검
```
인자가 모호하면(어느 단계인지·export가 준비됐는지·어드민 업로드 경로인지 로컬 스크립트인지) 먼저 1줄 확인.

## 0. 기준 읽기 (매번, 토큰 절약 순서)
1. **아키텍처 단일 출처**: `brokenegg-doc/wiki/핵심 기술 - 3D 웹뷰어 배포 아키텍처.md` → **"✅ 검증된 구현" + "프로덕션(R2)" + "저장 최적화"** 섹션부터. (§1~§8 은 초기 가설, 정정 있음)
2. **어드민 업로드 흐름**: `brokenegg-doc/wiki/핵심 기술 - 어드민 (업로드·인증).md` — presigned PUT·파일명 규약·env 체크리스트.
3. **운영 상세**: `apps/brokenegg-app/godot-assets/README.md` — 폴더 구조·`_shared` 규약·교체 절차.
4. **실제 구현 코드**: `src/app/godot/[...path]/route.ts`(로컬), `workers/godot-viewer/src/index.js`(프로덕션 Worker), `src/widgets/godot-viewer/`, `src/app/[locale]/viewer/[id]/page.tsx`, `src/features/admin-upload/`.
5. **새 export**: viewer.js 의 `GODOT_THREADS_ENABLED`(true/false)로 멀티스레드 여부 확인.
6. 디자인 셸이 필요하면 `/brokenegg-page` 기준.

## 1. 핵심 사실 (실측 — 위키 "검증된 구현"+"저장 최적화" 요약)
- **저장 구조 (2026-07-14 개편, 모델당 42.4→22.1MB)**:
  - `_shared/` = 모델 간 공유 엔진: `viewer.js` · `viewer.wasm.br`.
  - `<id>/` = 모델별: **`viewer_function.js`** · **`viewer.pck(.br)`** · **`<id>_scene.zip(.br)`**. — **`viewer.pck` 는 익스포트마다 달라 항상 모델별**(종전 "pck 공유"는 정정됨).
  - 서빙 우선순위(로컬 route.ts·Worker 동일): `<id>/<file>.br` > `<id>/<file>` > `_shared/<file>.br` > `_shared/<file>`. 익스포트 엔진이 다르면 `<id>/` 에 두면 자동 우선.
- **모델 존재 판정은 모델별 파일 `viewer_function.js` HEAD** — `_shared` 폴백 때문에 `viewer.js` 는 모든 id 에서 200 이 뜬다 (`page.tsx` `assetExists`).
- **뷰어 라우트는 코드 하드코딩 없음**: 폴더=id 규약 + `export const dynamic = 'force-dynamic'` + R2 HEAD 확인 → **어드민 업로드만으로 새 id 즉시 동작(재배포 0)**. `ASSET_FOLDER_ALIASES` 는 폴더명≠id 예외용(현재 비어있음).
- **임베드 = canvas auto-start**: viewer.js 가 `#canvas`/`#status` DOM 찾아 자동 부팅. canvas override·`--main-pack` 안 씀.
- **서버가 viewer.js/viewer_function.js 를 치환**해 서빙: `executable`→절대경로(모델별 엔진 없으면 `/_shared/viewer` 공유 URL — 브라우저 캐시 공유), pck 는 `mainPack` 으로 모델별 URL, 엔진→`window.__godotEngine` 노출, `initSetting.url`→전체 URL(scheme+host).
- **brotli 는 `Content-Length` 없이 chunked(ReadableStream)** 로만 동작(아니면 "Failed loading file"). wasm 37.7→7.5MB, pck 3.4→1.1MB.
- **scene zip 은 store 재포장 + 통째 br**: deflate zip 은 br 이 안 먹혀서 `compress.mjs` 가 무압축(store)으로 재포장 후 br (poim 33.4→21.0MB). 진행률용 `downloadFileLength` 는 실측 크기 상수로 덮어써 **zip 이중 다운로드 제거**.
- **Worker 전용 함정**: 사전압축 응답은 반드시 `new Response(body, { headers, encodeBody: 'manual' })` — 없으면 workerd 가 br 을 한 번 더 입혀 이중 인코딩("Failed loading file"). 로컬 Node route.ts 엔 없는 이슈.
- **이 export 는 single-thread** → COOP/COEP 불필요(헤더 제거됨). 멀티스레드 export면 헤더 필요(§아래).
- **teardown**: 언마운트 시 `requestQuit()`+`loseContext()`+스크립트 제거(한 탭 다중 전환 대비).

## 2. 작업 분기

### A. 새 모델(QR) 추가 — 가장 흔함, 코드 수정·재배포 불필요
**경로 1 — 어드민 업로드(프로덕션 기본)**:
1. `/[locale]/admin/dashboard/upload` 에서 모델별 파일 업로드(브라우저 → R2 presigned PUT). scene zip 은 어떤 이름이든 **`<id>_scene.zip` 으로 강제 저장**. 엔진 교체는 `upload/shared`(공통 `_shared/` 키, 화이트리스트).
2. 끝 — `/ko/viewer/<id>` 즉시 동작(페이지가 매 요청 R2 HEAD 확인). QR 도 업로드 폼이 생성.
3. 주의: 어드민 업로드는 `.br` 을 못 만든다(무압축 업로드). 같은 파일의 무압축↔`.br` 짝이 어긋나면 stale 변형본 자동 정리 로직이 이전 짝을 삭제(안 지우면 옛 `.br` 이 우선 서빙돼 새 파일이 가려짐).

**경로 2 — 로컬 스크립트(dev·대량·br 압축 필요 시)**:
1. `godot-assets/<id>/` 에 모델별 파일(viewer_function.js / viewer.pck / `<scene>.zip`) 복사. 엔진이 바뀐 익스포트면 export 전체를 넣어도 됨(`upload-r2.mjs` 가 `_shared` 와 바이트 동일하면 자동 생략).
2. `node godot-assets/compress.mjs <id>` — pck `.br` + zip store 재포장 + zip `.br`.
3. (프로덕션) `node godot-assets/upload-r2.mjs <id>` — 엔진 갱신 시 `--shared` 도 실행.
4. dev 새로고침 → `/ko/viewer/<id>`. 데이터 파일명이 `<id>_scene` 규약과 다르면 `viewer_function.js` 의 `file:` 확인.

### B. 새 export 가 멀티스레드일 때 (`GODOT_THREADS_ENABLED=true`)
- 권장: **Godot에서 Thread Support 끄고 재익스포트**(single-thread) → 헤더 불필요.
- 유지 시: `next.config.js` `headers()` 에 **뷰어 경로만** `COOP: same-origin`+`COEP: require-corp` 추가. 전체 사이트 금지. (README "단일스레드 원복" 의 역순)

### C. 서빙 로직(핸들러/Worker/위젯) 수정
- **로컬과 프로덕션 두 곳을 같이 고친다**: `src/app/godot/[...path]/route.ts`(Node) ↔ `workers/godot-viewer/src/index.js`(R2 버전, 동일 로직 + `encodeBody: 'manual'`). 새 파일 확장자는 양쪽 `CONTENT_TYPES` 에 추가.
- 임베드: `src/widgets/godot-viewer/` (DOM·스크립트 주입·teardown).
- 어드민 업로드/목록: `src/features/admin-upload/` (presign·stale 정리·스토어 목록), R2 서명은 `src/shared/api/r2.ts`.

### D. 프로덕션(R2) 상태 — 배포 완료, 정식 전환만 남음
- ✅ Worker(`workers/godot-viewer/`, 버킷 `brokenegg-godot`) **임시 Cloudflare 계정(`test-mongte`)에 실배포·렌더 검증 완료**(2026-07-14).
- 남은 액션(위키 2026-07-30 점검 기준):
  1. 정식 Cloudflare 계정으로 Worker·버킷 이전.
  2. Vercel Production 에 **`NEXT_PUBLIC_GODOT_CDN_BASE=<Worker URL>` 설정 + 재배포** — 현재 **미설정**이라 뷰어 에셋은 `/godot` 폴백(같은 오리진) 경로.
- 비용 원칙: 큰 파일은 **브라우저 → Worker 직행**(R2 egress $0). Vercel 프록시 금지(Vercel egress 과금).

## 3. 검증 (필수)
- `cd apps/brokenegg-app && npx tsc --noEmit -p tsconfig.json`
- 단위: `npm run test:unit` (tsx — presign/list/URL resolve 등)
- **Playwright e2e**: `pnpm --filter @brokenegg/brokenegg-app test:e2e` (dev 서버 :3000 필요) — 렌더·WebGL2·씬 로드 단언. 스크린샷 `e2e/*.png`.
  - ⚠️ 엔진 브라우저 캐시 공유 검증은 기본 컨텍스트(시크릿)론 안 보임 — `launchPersistentContext` 로 측정.
- 빌드에 40MB 에셋이 안 들어갔는지(`godot-assets/` gitignore) 확인.

## 4. 마무리 — 위키 동기화 (지속 업데이트)
- 새로 검증/확정된 사실 → `핵심 기술 - 3D 웹뷰어 배포 아키텍처.md`(어드민 흐름이면 `핵심 기술 - 어드민 (업로드·인증).md`)의 해당 섹션·체크박스 갱신, `updated` 날짜 수정.
- 결정이 바뀌면 이 SKILL.md의 §1·§2도 함께 수정(둘이 어긋나지 않게).
- 찾기는 `bwiki find 뷰어 <낱말>` · `bwiki section "핵심 기술 - 3D 웹뷰어 배포 아키텍처" <절 제목>`(허브 노트를 통째로 읽지 않는다. 초기 가설·비용 모델은 하위 노트 `… - 초기 리서치 가설`·`… - 비용 모델과 용어`). 하위 에이전트로 돌 때는 노트를 직접 고치지 않고 보고 끝 `### 위키 제안` 블록에 남긴다 — SubagentStop 훅이 상주 정리 에이전트(bcur) inbox 로 옮긴다(스킬 `brokenegg-wiki` 4절).
- 그래프 재인덱싱은 **선택**. 정식 지식 지도는 **repo 루트의 `graphify-out/`**(프로젝트 모드 컨벤션)이며, 갱신은 **반드시 repo 루트에서** `/graphify ./brokenegg-doc --update`(루트 CLAUDE.md "운영" 참조 — doc 시맨틱 추출이라 API 키 필요).
  - ⚠️ 키 없는 `graphify update ./brokenegg-doc`는 `brokenegg-doc/graphify-out`에 **별도 stray를 만들 뿐 정식 루트 그래프를 갱신하지 않는다** → 쓰지 말 것.
  - 안 돌려도 됨: 노트 찾기는 `bwiki` 색인이 맡는다(bcur 가 사이클마다 다시 만든다).

## 하지 말 것 (실측 함정)
- **사전압축 `.br` 을 `Content-Length` 와 함께 서빙** → Godot 로더 버퍼 오버플로("Failed loading file"). 반드시 chunked(Content-Length 생략).
- **Worker 에서 사전압축 응답에 `encodeBody: 'manual'` 누락** → workerd 자동 재압축으로 `br(br(wasm))` 이중 인코딩 → 같은 에러. (로컬 Node 핸들러엔 없는 함정)
- **같은 파일의 무압축↔`.br` 짝 중 한쪽만 남기고 갱신** → 서빙 우선순위상 옛 `.br` 이 새 파일을 가림. stale 정리 로직을 우회하지 말 것.
- **deflate zip 에 그대로 br** → 효과 없음(1.4%). 반드시 `compress.mjs` 의 store 재포장 경로 사용. 재포장은 zip 바이트 직접 변환 — CLI unzip/zip 왕복은 CP949 한글 파일명 깨져서 금지.
- **`<id>_scene.zip` 삭제** — 모델 데이터 본체(대체본 없음). wasm/pck 원본은 `.br` 있으면 삭제 OK, zip 은 ❌.
- **`viewer_function.js` 누락** → prograssbar/downloadFileLength 미정의 + zip url 빈값 → 씬 안 뜸.
- **뷰어 페이지에 `ASSET_FOLDERS` 식 id 하드코딩 재도입** — 동적 대응(재배포 0)이 설계 핵심. 별칭은 `ASSET_FOLDER_ALIASES` 예외만.
- 40MB 에셋을 `public/`·빌드 번들·메인 청크에 포함.
- 큰 에셋을 Vercel(Next) 경유로 프록시(egress 과금) — 브라우저가 Worker 직행이어야 함.
- iframe + `credentialless` 의존(Chromium 전용 → 모바일 QR 깨짐).
- COOP/COEP 를 사이트 전체에 적용. (애초에 single-thread 면 불필요)
- 디자인 셸이 필요한 페이지를 `/brokenegg-page` 기준 무시하고 임의 스타일로 작성.
