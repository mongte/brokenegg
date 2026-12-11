# CLAUDE.md — 프로젝트 가이드

이 저장소는 브로큰에그 홈페이지 프로젝트입니다(Nx 모노레포: `apps/brokenegg-app` Next.js 16 · `workers/godot-viewer` Cloudflare Worker · `supabase/`).

## 지식 위키 (`brokenegg-doc/`) — 지식의 단일 출처
- 회사·솔루션 사실, 홈페이지 카피, 디자인 시스템, 핵심 기술(3D 뷰어·어드민)의 설계와 결정 이유는 `brokenegg-doc/`(Obsidian 보관함, 노트는 `wiki/`)에 있다. 운영 규칙의 정본은 `brokenegg-doc/CLAUDE.md`, 읽고 쓰는 길은 프로젝트 스킬 `brokenegg-wiki`.
- **읽기**: 찾기 명령 `bwiki` 로 시작한다 — `bwiki find <낱말이나 질문>`, `bwiki related <노트>`, `bwiki section <노트> <절>`. 나온 노트만 읽는다. `wiki/인덱스 (MOC).md` 를 통째로 읽고 시작하지 않고 보관함 전체를 grep 하지 않는다. 코드 한 곳의 질문은 평소대로 코드를 본다. (`bwiki` 가 PATH 에 없으면 `.claude/wiki-curator/bin/bwiki`.)
- **믿는 정도**: 결정의 이유·카피 원문·디자인 기준은 믿는다. 환경변수 값·URL·"설정됨/미설정" 같은 빨리 변하는 값은 코드로 다시 확인한다. 위키와 코드가 다르면 코드가 맞고, 그 차이를 위키에 반영한다.
- **쓰기**: 메인 세션은 새 결정, 사고에서 나온 규칙, 낡은 문장을 `brokenegg-doc/CLAUDE.md` 의 ingest 절차대로 직접 반영하거나, `### 위키 제안` 블록을 `.wiki-curator/inbox/<YYYYMMDD-HHMM-짧은영어>.md` 에 넣어 정리 에이전트에 맡긴다. 위키에 없는 사실은 추측하지 않고 사용자에게 확인하거나 `status: review` 로 둔다. 비밀 값은 쓰지 않는다.
- **하위 에이전트에게는 훅이 넣는다**: SubagentStart 훅(`.claude/hooks/agent-context.py`, 등록은 `.claude/settings.json`)이 모든 하위 에이전트 맥락에 「위키 쓰는 법」·작업 영역별로 먼저 읽을 노트·사고 규칙을 넣는다. 그래서 지시문에 위키 규칙을 붙여 넣지 않는다(무엇이 들어가는지는 `python3 .claude/hooks/agent-context.py --print-context`). 하위 에이전트는 위키 파일을 고치지 않고 보고 끝에 `### 위키 제안` 블록을 남기며, SubagentStop 훅이 그 블록을 inbox 로 옮긴다.
- **자동 정리**: 상주 프로그램 `bcur`(`.claude/wiki-curator/`, launchd)가 위키·inbox 가 바뀌면 정리 에이전트 `brokenegg-wiki-curator`(`.claude/agents/`)를 불러 규칙대로 정리하고, 위키 밖의 로컬 git(`.wiki-curator/vault.git`)에 커밋한다(`brokenegg-doc/` 은 메인 레포에서 gitignore 라 이것이 위키의 유일한 이력이다). 상태는 `bcur status`, 구조·되돌리기는 `.claude/wiki-curator/README.md`.
- 개념 그래프가 따로 필요할 때만 Graphify(`/graphify ./brokenegg-doc --update`, 결과 `graphify-out/`)를 쓴다. 찾는 길은 `bwiki` 가 맡는다.

## 작업 원칙
- 홈페이지 카피/문구는 `brokenegg-doc/wiki/` 의 카피 노트(`type: copy`)를 기준으로 사용합니다. 코드에서 문구를 바꿨으면 노트도 고칩니다.
- 설계·구조를 바꾸는 작업(뷰어 경로, 어드민 흐름, 디자인 토큰 등)을 끝낼 때는 관련 노트가 지금 코드와 맞는지 보고, 다르면 위 쓰기 규칙대로 반영합니다.
- 페이지 작업은 스킬 `/brokenegg-page`, 3D 뷰어는 `/godot-web-viewer`. 두 스킬은 위키 노트를 기준으로 동작합니다.
