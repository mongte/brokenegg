# Graph Report - .  (2026-07-03)

## Corpus Check
- 3 files · ~10,524 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 176 nodes · 275 edges · 9 communities (8 shown, 1 thin omitted)
- Extraction: 84% EXTRACTED · 16% INFERRED · 0% AMBIGUOUS · INFERRED: 44 edges (avg confidence: 0.83)
- Token cost: 59,000 input · 3,756 output

## Community Hubs (Navigation)
- [[_COMMUNITY_디자인 시스템·컴포넌트|디자인 시스템·컴포넌트]]
- [[_COMMUNITY_회사·솔루션·제품|회사·솔루션·제품]]
- [[_COMMUNITY_3D 엔진·서비스 개요|3D 엔진·서비스 개요]]
- [[_COMMUNITY_3D 웹뷰어 배포 아키텍처|3D 웹뷰어 배포 아키텍처]]
- [[_COMMUNITY_어드민 업로드·인증|어드민 업로드·인증]]
- [[_COMMUNITY_위키 운영·카피|위키 운영·카피]]
- [[_COMMUNITY_서체 토큰 (Typography)|서체 토큰 (Typography)]]
- [[_COMMUNITY_위키 운영 가이드|위키 운영 가이드]]

## God Nodes (most connected - your core abstractions)
1. `인덱스 (MOC)` - 35 edges
2. `핵심 기술 - 3D 웹뷰어 배포 아키텍처` - 25 edges
3. `주식회사 브로큰에그 (Brokenegg Inc)` - 22 edges
4. `솔루션 - 산업안전위험 교육` - 18 edges
5. `디자인 시스템 - 컴포넌트` - 17 edges
6. `디자인 시스템 - 개요` - 15 edges
7. `회사 개요` - 14 edges
8. `디자인 시스템 - 디자인 토큰` - 13 edges
9. `디자인 시스템 - 페이지 레이아웃 패턴` - 13 edges
10. `핵심 기술 - 3D 인터랙션 시뮬레이션 엔진` - 12 edges

## Surprising Connections (you probably didn't know these)
- `Egg One — 반응형 3D 제품 시각화` --semantically_similar_to--> `솔루션 - 3D 디지털제품여권 (DPP)`  [INFERRED] [semantically similar]
  brokenegg-doc/wiki/랜딩 페이지 카피.md → brokenegg-doc/wiki/솔루션 - 3D 디지털제품여권 (DPP).md
- `XR 산업안전 교육 (VR/AR/MR)` --semantically_similar_to--> `솔루션 - 산업안전위험 교육`  [INFERRED] [semantically similar]
  brokenegg-doc/wiki/랜딩 페이지 카피.md → brokenegg-doc/wiki/솔루션 - 산업안전위험 교육.md
- `인덱스 (MOC)` --references--> `메인 카피`  [EXTRACTED]
  brokenegg-doc/wiki/인덱스 (MOC).md → wiki/디자인 시스템 - 페이지 레이아웃 패턴.md
- `회사 개요` --cites--> `브로큰에그 회사소개서`  [EXTRACTED]
  brokenegg-doc/wiki/회사 개요.md → brokenegg-doc/raw/브로큰에그 회사소개서.pdf
- `솔루션 - 산업안전위험 교육` --cites--> `산업안전위험 교육 프레젠테이션`  [EXTRACTED]
  brokenegg-doc/wiki/솔루션 - 산업안전위험 교육.md → brokenegg-doc/raw/산업안전위험 교육 프레젠테이션.pdf

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Godot 뷰어 에셋 파일 규약 (5종 + scene.zip 교체)** — arch_required_files, arch_scene_zip_swap, admin_filename_convention, admin_scene_zip_naming [INFERRED 0.85]
- **R2 직접 서빙 (egress $0) 파이프라인** — arch_r2_hosting, arch_r2_egress_free, arch_worker_r2, admin_r2_presigned [INFERRED 0.85]
- **재배포 없는 QR=뷰어 운영 흐름** — admin_dynamic_viewer, admin_no_redeploy, arch_scene_zip_swap, admin_feature [INFERRED 0.85]

## Communities (9 total, 1 thin omitted)

### Community 0 - "디자인 시스템·컴포넌트"
Cohesion: 0.08
Nodes (43): 디자인 시스템 - 컴포넌트, Badge 컴포넌트, Button 컴포넌트, FinalCta 위젯, 목적 기반 세그먼트 명명 규칙, Hero 위젯, Logo 컴포넌트, Problems 위젯 (+35 more)

### Community 1 - "회사·솔루션·제품"
Cohesion: 0.08
Nodes (33): 브로큰에그 회사소개서, 회사 개요, 솔루션 - 3D 디지털제품여권 (DPP), 핵심 기술 - 3D 인터랙션 시뮬레이션 엔진, 솔루션 - 산업안전위험 교육, 벤처기업확인서, 3D 디지털제품여권(DPP), 3D 반응형 미디어 (+25 more)

### Community 2 - "3D 엔진·서비스 개요"
Cohesion: 0.11
Nodes (28): 산업안전위험 교육 프레젠테이션, 3D 인터랙션 시뮬레이션 엔진, 서비스 소개서 (원본 슬라이드 변환), 서비스 기획서 (정리본), 핵심 기술 - 3D 인터랙션 시뮬레이션 엔진, 솔루션 - 산업안전위험 교육, 회사 개요 (브로큰에그), Core-to-Edge 사업 구조 (+20 more)

### Community 3 - "3D 웹뷰어 배포 아키텍처"
Cohesion: 0.11
Nodes (25): Canvas 직접 마운트 (iframe 미사용), COOP/COEP cross-origin isolation, Godot 4 웹(HTML5/WASM) 익스포트, QR별 개별 라우트 서빙 (Next.js 16), Single-thread 웹 익스포트 (COOP/COEP 불필요), 핵심 기술 - 3D 웹뷰어 배포 아키텍처, 솔루션 - 3D 디지털제품여권 (DPP), canvas 직접 마운트 임베드 (iframe 미사용) (+17 more)

### Community 4 - "어드민 업로드·인증"
Cohesion: 0.11
Nodes (22): aws4fetch SigV4 서명, 동적 뷰어 (folder=id + HEAD 존재확인), 어드민 (업로드·인증) 내부 관리자 도구, 파일명 규약 (viewer.js·viewer_function.js·viewer.wasm·viewer.pck), 다중 파일/폴더 업로드 (webkitdirectory), 재배포 없는 새 id 대응, proxy.ts 세션 갱신 (어드민 경로 한정), R2 presigned PUT 업로드 (브라우저 → R2 직접) (+14 more)

### Community 5 - "위키 운영·카피"
Cohesion: 0.12
Nodes (19): LLM Wiki + Graphify 운영 방식, 메인 카피, 회사 개요, 디자인 시스템 - 개요, 디자인 시스템 - 디자인 토큰, 솔루션 - 산업안전위험 교육, 디자인 시스템 - 페이지 레이아웃 패턴, 데모 요청 모달 (demo-request) (+11 more)

### Community 6 - "서체 토큰 (Typography)"
Cohesion: 0.67
Nodes (4): 두 서체의 역할 분담 원칙, Noto Serif KR (세리프), Pretendard (산세리프), 서체 토큰 (Typography)

## Knowledge Gaps
- **62 isolated node(s):** `brokenegg-doc CLAUDE.md (LLM Wiki 운영 가이드)`, `네이티브 XR 확장성`, `다각도 시점 제어 (Global View / Detail View)`, `물리 엔진 기반 능동적 사고 시뮬레이션`, `체화형 반복 훈련 (Muscle Memory)` (+57 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `인덱스 (MOC)` connect `위키 운영·카피` to `디자인 시스템·컴포넌트`, `회사·솔루션·제품`, `3D 엔진·서비스 개요`, `3D 웹뷰어 배포 아키텍처`, `어드민 업로드·인증`?**
  _High betweenness centrality (0.660) - this node is a cross-community bridge._
- **Why does `메인 카피` connect `디자인 시스템·컴포넌트` to `위키 운영·카피`?**
  _High betweenness centrality (0.384) - this node is a cross-community bridge._
- **Why does `핵심 기술 - 3D 웹뷰어 배포 아키텍처` connect `3D 웹뷰어 배포 아키텍처` to `3D 엔진·서비스 개요`, `어드민 업로드·인증`, `위키 운영·카피`?**
  _High betweenness centrality (0.303) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `솔루션 - 산업안전위험 교육` (e.g. with `서비스 소개서 (원본 슬라이드 변환)` and `특허: 실시간 위험예측 및 유지보수 조정 3D 시뮬레이션 시스템`) actually correct?**
  _`솔루션 - 산업안전위험 교육` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `brokenegg-doc CLAUDE.md (LLM Wiki 운영 가이드)`, `네이티브 XR 확장성`, `다각도 시점 제어 (Global View / Detail View)` to the rest of the system?**
  _64 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `디자인 시스템·컴포넌트` be split into smaller, more focused modules?**
  _Cohesion score 0.08416389811738649 - nodes in this community are weakly interconnected._
- **Should `회사·솔루션·제품` be split into smaller, more focused modules?**
  _Cohesion score 0.07575757575757576 - nodes in this community are weakly interconnected._