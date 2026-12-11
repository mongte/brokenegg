# wiki-curator (bcur) — 브로큰에그 위키 자동 정리 상주 시스템

`~/github/brokenegg/brokenegg-doc/` (Obsidian 보관함, 노트는 `wiki/`)을 운영 규칙(`brokenegg-doc/CLAUDE.md`)대로 정리한다.
**정해진 시각마다 도는 것이 아니라, 위키나 제안 파일이 바뀔 때만** Claude 를 깨운다. 바뀐 것이 없으면 Claude 를 부르지 않는다.
pinta 워크스페이스의 wiki-curator(wcur)를 옮겨 온 것이다. 옮기면서 뺀 기능은 맨 아래 「v1 에서 뺀 것」.

- 코드·설정: `~/github/brokenegg/.claude/wiki-curator/`
- 런타임(git 아님): `~/github/brokenegg/.wiki-curator/`
- 정리 에이전트 정의: `~/github/brokenegg/.claude/agents/brokenegg-wiki-curator.md`
- 읽고 쓰는 길(사람·메인 세션용 스킬): `~/github/brokenegg/.claude/skills/brokenegg-wiki/SKILL.md`
- 기본 모드는 **preview**(모델은 아무것도 고치지 않는다. 할 일만 보고서에 적는다). 코드가 만드는 `색인/` 생성 페이지, `log/` 분리, "색인 갱신" 커밋은 모드와 상관없이 한다(LLM 없이 결정적이고, vault 커밋이라 되돌릴 수 있다). 보고서를 며칠 보고 마음에 들면 `bcur mode apply`.

## 보관함 모양

```
brokenegg-doc/
  CLAUDE.md               운영 규칙(정본). 정리 에이전트는 고치지 않는다
  log.md                  작업 기록(덧붙이기). 정리 에이전트가 쓸 수 있는 유일한 루트 파일
  raw/                    원본(PPTX·PDF·변환본 md). 고치지 않는다. pptx·pdf 는 vault 에도 넣지 않는다
  wiki/                   노트(평평한 구조). 정리 에이전트가 고치는 곳
    인덱스 (MOC).md        사람이 관리하는 시작점(12KB 상한). 찾기 색인에서는 뺀다
    explain-diff/         explain-diff 스킬이 만드는 설명 문서. 정리 에이전트는 고치지 않는다
  색인/                    코드가 만드는 생성 페이지(종류별.md, explain-diff.md). 손으로 고치지 않는다
  log/                    코드가 log.md 에서 지난 달 항목을 옮겨 둔 곳
```

## 구조

```
 brokenegg-doc/ 변경 ─────┐
 .wiki-curator/inbox/*.md ─┴─ fs.watch ─▶ 조용한 시간 180초 (계속 바뀌어도 최대 30분) ─▶ 사이클
                                                        │
   ┌────────────────────────────────────────────────────┘
   ▼
 1 잠금(이미 돌고 있으면 끝)
 2 vault git 작업 트리가 더러우면 "변경 수집: 파일 n개" 커밋 (LLM 없이)
 3 입력 = (마지막으로 본 커밋 → HEAD 의 파일 변경. wiki/explain-diff/·색인/·log/ 제외) + (해시가 새로운 inbox 제안)
 4 입력이 없으면 끝 ─────────────────────────────▶ Claude 안 부름
 5 claude -p --agent brokenegg-wiki-curator  (sonnet, effort medium, 20분 상한, 비용 상한 3달러)
        │  settings/{preview,apply}.json  +  PreToolUse 가드 훅(bin/guard-hook → src/guard.ts)
        ▼  결과 JSON { summary, changes, proposalsHandled, needsHuman, lintFindings }
 6 apply: 모델이 바꾼 것을 안전장치(삭제·이름 바꾸기 금지) 뒤 "정리: <요약>" 커밋 (raw/·wiki/explain-diff/·CLAUDE.md·색인/·log/ 제외),
          처리한 inbox 파일은 processed/ 로
   preview: 모델은 고치지 않음. 제안 해시만 기록
 7 색인 갱신(idle 사이클 포함, 모드 무관): log.md 분리 → 찾기 색인 → 색인/ 생성 페이지 → "색인 갱신: …" 커밋(수집·정리와 따로)
 8 reports/<YYYYMMDD-HHMMSS>.md 보고서, logs/ 에 claude stdout/stderr
 9 실패(한도·인증·시간 초과): state.json 에 다음 시도 시각(120초부터 두 배씩, 최대 1시간)
```

vault git 은 보관함 안에 `.git` 을 만들지 않는다: `git --git-dir=~/github/brokenegg/.wiki-curator/vault.git --work-tree=~/github/brokenegg/brokenegg-doc`.
`brokenegg-doc/` 은 메인 레포에서 gitignore 라 이것이 위키의 유일한 이력이다. `.obsidian/`·`.DS_Store`·`raw/*.pptx`·`raw/*.pdf` 는 추적하지 않는다.
커밋 작성자는 `wiki-curator <wiki-curator@local>`.

## 명령

`~/.local/bin/bcur` 심링크를 만들면 어디서든 쓴다: `ln -s ~/github/brokenegg/.claude/wiki-curator/bin/bcur ~/.local/bin/bcur` (`bwiki` 도 같은 식). 아니면 `.claude/wiki-curator/bin/bcur` 로 부른다.

| 명령 | 하는 일 |
|---|---|
| `bcur init` | vault git 을 만들고 기준선 커밋을 한다. 여러 번 해도 안전하다 |
| `bcur install` | launchd 에 등록한다(`com.brokenegg.wiki-curator`, 상주, 로그인 때 시작, 죽으면 30초 간격으로 다시 띄움). `--print` 는 등록 없이 plist 만 출력 |
| `bcur uninstall` | 등록을 해제하고 plist 를 지운다 |
| `bcur status` | 데몬 실행 여부, 모드, 마지막 사이클·보고서, 심장 박동, 대기 중 제안 수, 다음 시도 제한, 찾기 색인 한 줄 |
| `bcur run-once [--lint]` | 감시 없이 사이클 한 번. 다음 시도 제한은 무시한다. `--lint` 는 24시간이 안 지났어도 lint 를 포함 |
| `bcur mode preview\|apply` | 모드 변경 |
| `bcur watch` | 감시 데몬 본체(launchd 가 부른다) |

pinta 의 wcur(`sh.pinta.wiki-curator`)와 라벨·런타임 폴더·명령 이름이 달라 한 맥에서 함께 돈다.

### 설치

```
bcur init          # 한 번
bcur install       # launchd 등록. 사용자가 직접 실행한다
bcur status
```

## 모드와 설정

`config.json`(코드 폴더). 데몬은 사이클마다 다시 읽는다(모드 변경이 바로 적용된다).

| 키 | 기본 | 뜻 |
|---|---|---|
| `mode` | `preview` | `preview` 는 쓰기 도구를 전부 막고 할 일만 적는다. `apply` 는 가드가 허용한 곳만 고친다 |
| `quietSec` / `maxWaitSec` | 180 / 1800 | 마지막 변경 뒤 조용한 시간 / 첫 변경부터 최대 대기 |
| `model` / `effort` | `sonnet` / `medium` | 정리 에이전트 모델 |
| `timeoutMin` / `maxBudgetUsd` | 20 / 3 | 한 사이클 시간·비용 상한 |
| `lintIntervalHours` | 24 | lint 를 프롬프트에 붙이는 간격 |
| `backoffBaseSec` / `backoffMaxSec` | 120 / 3600 | 실패 뒤 다시 시도 간격 |
| `healthCheckSec` | 30 | 감시 재설정 점검·심장 박동 간격 |
| `notify` | `true` | 연속 실패(2회)·회복·비정상 종료를 macOS 알림으로("브로큰에그 위키 …") |

환경변수(테스트·다른 위치용): `BCUR_WORKSPACE`, `BCUR_HOME`, `BCUR_CONFIG`, `BCUR_CLAUDE_BIN`, `BCUR_BUN_BIN`.

### 켜짐 표시(상태 표시줄)

`bin/statusline-segment` 를 `~/.claude/statusline-command.sh` 에서 부르면 한 조각을 낸다(bash 만, 20ms 안):
초록 `BE위키 ● 반영` · 청록 `BE위키 ● 미리보기` · 노랑 `BE위키 ● 실패 n`(연속 2회 이상) · 빨강 `BE위키 ✕ 멈춤`(박동 2분 넘게 없음 또는 정상 종료). status.json 이 없으면 아무것도 내지 않는다.

## 되돌리는 법

정리 커밋은 `정리: ...`, 사람 변경 수집은 `변경 수집: ...`, 코드의 색인 갱신은 `색인 갱신: ...` 로 따로 있다.

```
G="git --git-dir=$HOME/github/brokenegg/.wiki-curator/vault.git"
$G log --oneline                       # 커밋 확인
$G show --stat <정리 커밋>             # 무엇을 고쳤나
$G revert <정리 커밋>                  # 보관함에 그 정리만 되돌려진다 (core.worktree 가 brokenegg-doc 으로 지정돼 있다)
```

되돌린 내용은 다음 사이클이 "변경 수집"으로 다루고 입력으로 보고 다시 정리할 수 있으니, 되돌린 뒤에는 `bcur mode preview` 로 두고 원인을 보는 편이 안전하다.
한 파일만 되돌리려면 `$G checkout <정리 커밋>^ -- <파일>`.
apply 에서 모델이 노트를 지우거나 이름을 바꾸면 커밋하지 않고 되돌린 뒤 실패로 기록한다(되돌린 변경은 `reports/<시각>-reverted.patch` 로 남는다).

## 로그와 보고서

| 위치 | 내용 |
|---|---|
| `.wiki-curator/reports/<YYYYMMDD-HHMMSS>.md` | 사이클마다 한국어 보고서(모드, 입력, 고친 것/고칠 것, 사람이 볼 것, lint 발견, 찾기 색인) |
| `.wiki-curator/logs/curator.log` | 데몬·사이클 한 줄 로그 |
| `.wiki-curator/logs/claude-<시각>.stdout.json`, `.stderr.log` | claude 원본 출력(비용·턴 수 포함) |
| `.wiki-curator/logs/guard.log` | 가드가 허용/거부한 도구 호출 |
| `.wiki-curator/logs/launchd.out`, `launchd.err` | launchd 표준 출력/오류 |
| `.wiki-curator/state.json` | 마지막으로 본 커밋, 마지막 lint, 다음 시도 시각, 연속 실패, 처리한 제안 해시 |
| `.wiki-curator/status.json` | 데몬 심장 박동(30초마다). 상태 표시줄 조각과 `bcur status` 가 읽는다 |
| `.wiki-curator/notify-state.json` | 알림 상태(실패 알림을 보냈나, 마지막 비정상 종료 알림 시각) |
| `.wiki-curator/index/` | 찾기 색인(index.json + 역색인 조각) |
| `.wiki-curator/usage/bwiki-calls.jsonl` | `bwiki` 찾기 호출 기록(쌓기만 한다. `BWIKI_NO_LOG=1` 이면 남기지 않는다) |
| `.wiki-curator/processed/` | apply 로 처리한 inbox 제안 |

## 찾기 색인 (`bwiki`)

BM25F(제목·요약·별칭·절 제목·본문 가중) + 링크 PageRank + 이웃 전파로 노트를 고른다. 색인은 증분으로 만들고(mtime·크기가 같으면 다시 읽지 않는다) 낡았으면 찾기 명령이 알아서 다시 만든다.
색인 대상: 보관함의 `.md` 전부. 단 `raw/`(경로 목록만), `색인/`, `log/`, `.obsidian/`, 점 파일, 루트 `CLAUDE.md`·`log.md`, `wiki/인덱스 (MOC).md` 는 뺀다.
링크는 Obsidian 처럼 파일 이름(`[[회사 개요]]`)으로 푼다. raw 원본·MOC·색인/·log/ 로 가는 링크는 깨진 링크로 치지 않는다. 설명 문서(`wiki/explain-diff/`)는 같은 글이어도 지식 노트 뒤로 가게 점수를 낮춘다.

| 명령 | 하는 일 |
|---|---|
| `bwiki find <낱말...> [-n 5] [--file <질문 파일>] [--min-score x] [--min-ratio r]` | 질문과 맞는 노트. 한 줄 `경로 — 요약 [상태·날짜]` |
| `bwiki related <노트> [-n 8]` | 링크 이웃(↔ 양쪽, → 나감, ← 들어옴) |
| `bwiki section <노트> <절 제목>` | 노트의 한 절만(6KB 안) |
| `bwiki stats` | 노트 수, 만든 시각, 깨진 링크 수, 색인 크기 |
| `bwiki build [--check]` | 색인 다시 만들기 / 낡았으면 exit 1 |
| `bwiki lint [--all] [--no-sources]` | 결정적 점검. 기본은 노트 몫만, `--all` 은 MOC 크기·생성 페이지 낡음까지 |

공통 `--json`, `--wiki <보관함>`, `--index <index.json>`, `--no-build`. 출력은 결과 5개, 한 줄 220자, 전체 2KB 로 고정한다.
정리 에이전트는 가드가 `find`·`related`·`section`·`stats` 만 허용한다(`build` 는 쓰기라 막는다. 색인은 사이클 끝에 코드가 다시 만든다).

### 생성 페이지 (`색인/`)

- `색인/종류별.md`: 일반 노트(`wiki/` 아래, `wiki/explain-diff/` 밖)를 frontmatter `type` 표 순서(company · solution · tech · design · copy · decision · incident · reference · task)의 절로. 표에 없는 type 은 마지막 「기타」. 한 줄 `- [[파일 이름]] — summary`, `done` 이 아니면 줄 머리에 `(draft)`·`(review)`. `parent:` 가 같은 절에 있으면 한 단계 들여쓴다.
- `색인/explain-diff.md`: 설명 문서 목록(새 것부터).
- 16KB 를 넘으면 `-2`, `-3` 쪽으로 나눈다. 내용이 같으면 파일을 다시 쓰지 않는다(mtime 도 그대로. 감시가 사이클을 다시 깨우지 않게). 머리 표식(`<!-- 자동 생성: bwiki … -->`)이 없는 파일은 사람이 둔 것이라 덮어쓰지도 지우지도 않는다.

### 결정적 점검 (lint, LLM 없음)

사이클은 바뀐 노트 몫의 발견을 정리 에이전트 프롬프트에 「입력 3」으로 싣는다.

| 규칙 | 뜻 |
|---|---|
| `broken-link` | 풀리지 않는 위키링크 |
| `no-summary` | frontmatter `summary` 없음(일반 노트만) |
| `frontmatter` | 필수 필드 `title`·`type`·`status`·`tags`·`updated` 중 빠진 것 |
| `yaml-parse` | frontmatter 를 YAML 로 못 읽음(값에 `: `·`#` 이 있으면 큰따옴표) |
| `too-long` | 200줄 초과(허브 + 하위 노트로 나눈다) |
| `orphan` | 들어오는 링크 0 |
| `source-missing` | `source:` 의 경로가 없다. `apps/`·`packages/`·`workers/`·`supabase/` 경로는 워크스페이스 작업 트리 또는 `origin/main` 에 있으면 통과, `raw/` 경로는 `brokenegg-doc/raw/` 에 있으면 통과. 경로 모양이 아닌 글은 보지 않는다 |
| `moc-size` | `wiki/인덱스 (MOC).md` 12KB 초과(`--all`·전체 점검만) |
| `stale-pages` | 생성 페이지가 없거나 낡았거나 더 안 만드는 페이지가 남음(`--all`·전체 점검만) |

## 제안을 넣는 법

메인 세션이나 하위 에이전트는 위키를 직접 고치지 않고 `### 위키 제안` 블록을 `.wiki-curator/inbox/<YYYYMMDD-HHMM-짧은영어>.md` 에 둔다(SubagentStop 훅이 하위 에이전트 보고의 블록을 옮긴다). 다음 사이클이 해시로 한 번만 정리 에이전트에 준다. apply 에서 처리한 파일은 `processed/` 로 옮기고, 처리 목록에 없는 제안은 inbox 에 남기고 보고서 「사람이 볼 것」에 적는다.

```
### 위키 제안
- 종류: 빠진 내용 | 낡은 값 | 모순 | 새 결정
- 노트: wiki/<노트>.md
- 내용: 무엇을
- 근거: 코드 경로·커밋·대화
```

## 권한(가드)

정리 에이전트의 모든 도구 호출은 PreToolUse 훅 `bin/guard-hook` → `src/guard.ts`(규칙은 순수 함수 `src/guard-rules.ts`)를 거친다. 훅이 실패하거나(bun 경로·구문 오류·시간 초과 20초) 판정이 이상하면 **거부 + 종료 코드 2** 로 바꾼다(Claude Code 는 종료 코드 2 만 차단으로 본다).

- **읽기**: 워크스페이스(`~/github/brokenegg`) 안, `~/.claude/skills/wiki-llm/references/`, `/dev/null` 만. 그 안에서도 비밀 경로(`.env*`, `.dev.vars*`, `.wrangler/`, `.vercel/`, `*.pem`·`*.p12`·`*.key`, ssh·aws·gh 설정 등)는 거부. 심링크는 실제 경로로 본다.
- **쓰기(apply)**: `brokenegg-doc/wiki/**.md`(단 `wiki/explain-diff/` 밖)와 `brokenegg-doc/log.md` 만. 점 파일·`CLAUDE.md`·`AGENTS.md` 같은 지시 파일 이름은 어느 깊이든 거부. **preview 는 쓰기 전부 거부**(settings 에서도 Edit/Write/MultiEdit/NotebookEdit deny).
- **Bash**: 읽기 명령만. `ls`·`cat`·`head`·`tail`·`wc`·`stat`·`sort`·`uniq`·`cut`·`tr`·`echo`·`pwd`·`date`·`basename`·`dirname`·`cd`·`find`(-delete·-exec 류 금지)·`grep`(재귀는 `brokenegg-doc/` 아래만, 코드는 `git grep`)·`git` 읽기 하위 명령(log·show·diff·status·ls-files·ls-tree·rev-parse·cat-file·branch 목록·grep)·`gh` 읽기(pr/issue view·list, api GET)·`bwiki find|related|section|stats`. 명령 치환·변수 인자·쓰기 리다이렉트·`python3` 는 거부.
- **그 밖의 도구**: 웹·MCP(Notion·Gmail·Drive·Slack·Supabase·Vercel 등)·Agent·Skill·Workflow 는 settings 에서 deny, 가드도 모르는 도구는 거부.

## 테스트

```
cd ~/github/brokenegg/.claude/wiki-curator && bun test
```

claude 는 스텁(`tests/helpers.ts`)으로 바꿔 끼운다. 실제 claude·launchd·보관함은 건드리지 않는다(임시 폴더). 타입 검사 설정(tsconfig)은 없다(pinta 판과 같다).

## v1 에서 뺀 것

pinta 판(wcur)에 있던 다음 기능은 옮기지 않았다. 필요해지면 pinta 코드에서 가져온다.

- 사용 데이터 수집·집계(`usage/*`, `wcur usage`, `색인/사용-현황.md`)와 주 1회 사용 개선 사이클(`wcur review`, `usage-cycle`). `bwiki` 호출 기록만 쌓는다
- 매일 구조 정리(`structure`)
- 파이프라인 실행 기록(`.pinta-pipeline/runs/*/notes/wiki-proposals.md`) 감시·제안. 제안은 inbox 하나뿐
- 이슈 키·레포 색인(`pwiki key`·`pwiki repo`, `색인/이슈-키.md`·`색인/레포별.md`, frontmatter `keys`·`repos`). 색인 형식에는 빈 목록으로 자리만 남았다
- 지시문 자동 첨부(`pwiki find --inject`, 훅 주입)
- `작업/`(PTA 태스크) 폴더 규칙, explain-diff 스킬의 `wiki-index.py --check` 허용
- lint 규칙 `progress`(진행 문장)·`before-work-size`·`example-missing`·`incident-rule`
- 데몬의 시계 일은 심장 박동과 실패·회복·비정상 종료 알림만 남겼다

## 알려진 한계

- 링크 해석은 Obsidian 과 완전히 같지 않다: 같은 파일 이름이 여러 폴더에 있으면 링크한 노트와 같은 폴더를 고르고, 못 고르면 깨진 링크로 본다.
- `source-missing` 은 원격을 가져오지 않는다(로컬 `origin/main` 기준). 오래 fetch 하지 않았으면 새 파일을 없다고 할 수 있다.
- 다른 보관함(second-brain 등)으로 가는 링크(`[[fsd-…]]`)는 이 보관함에서는 깨진 링크로 나온다.
