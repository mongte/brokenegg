// 가드 판정 로직(순수 함수). PreToolUse 훅(guard.ts, bin/guard-hook 이 띄운다)이 부른다. 테스트는 가짜 ctx 로 돈다.
//  - 읽기: 허용 목록. 워크스페이스(~/github/brokenegg) 안과 위키 분할 규약(~/.claude/skills/wiki-llm/references/)만 읽는다. 그 안에서도 .env·자격 증명 같은 비밀 경로는 거부.
//    Read·Grep·Glob 의 경로 인자와 Bash 명령의 경로 인자(옵션 값 포함) 모두에 적용한다.
//    (2026-10-15 재검토: 금지 목록이던 때 `~/.config/./gh`, `/x/../`, 대소문자 `.Aws`, glob `~/.ss?/`, `grep -r … ~` 가 비밀 판정을 비켜 갔다)
//  - Bash: 읽기 명령만. 셸 분석은 lib/shell.ts 의 parseShell(pinta pipeline 에서 옮김).
//  - Edit/Write/MultiEdit: apply 모드에서만, 실제 경로가 brokenegg-doc/wiki/ 아래의 .md(wiki/explain-diff/ 밖) 또는 brokenegg-doc/log.md 이고,
//    점으로 시작하는 파일·폴더 아래가 아니고, 이름이 claude.md·claude.local.md·agents.md 가 아닐 때만.
//  - 그 밖의 도구는 Read·Grep·Glob·TodoWrite·ToolSearch 만 허용한다(나머지는 거부, fail-closed).
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseShell, type ShCmd, type ShWord } from './lib/shell.ts'

export type GuardMode = 'preview' | 'apply'

export interface GuardCtx {
  mode: GuardMode
  /** 위키 작업 트리(Obsidian 보관함 루트, brokenegg-doc) 절대 경로 */
  wiki: string
  workspace: string
  /** vault git 디렉터리 */
  vaultGit: string
  /** 사용자 홈 */
  userHome: string
  /** 심링크를 끝까지 푼 실제 경로(없는 경로는 있는 조상까지) */
  realpath: (p: string) => string
}

export interface GuardDecision { decision: 'allow' | 'deny'; reason?: string }

const allow = (): GuardDecision => ({ decision: 'allow' })
const deny = (reason: string): GuardDecision => ({ decision: 'deny', reason })

/** 노트를 고칠 수 있는 곳: 보관함 루트 아래 wiki/ (그 안의 explain-diff/ 는 explain-diff 스킬 양식이라 뺀다) */
export const NOTES_TOP = 'wiki'
/** wiki/ 아래에서 모델이 쓸 수 없는 하위 폴더(첫 조각, 대소문자 구분 안 함) */
export const PROTECTED_IN_NOTES = ['explain-diff']
/** 보관함 루트에서 쓸 수 있는 파일(정리 에이전트가 끝에 한 줄 덧붙이는 로그). 색인/·log/ 는 코드가 만드는 생성물이고 raw/ 는 원본이다 */
export const ROOT_WRITABLE = ['log.md']
/** 모델이 쓸 수 없는 파일 이름(어느 깊이든, 대소문자 구분 안 함). 루트 CLAUDE.md 는 위키 운영 규칙이고(틀려 보이면 needsHuman),
 *  하위 폴더의 CLAUDE.md·CLAUDE.local.md·AGENTS.md 는 Claude Code·다른 에이전트가 그 폴더에서 일할 때 지시로 읽는다 */
export const INSTRUCTION_FILES = ['claude.md', 'claude.local.md', 'agents.md']

const READ_TOOLS = new Set(['Read', 'Grep', 'Glob'])
const NO_PATH_TOOLS = new Set(['TodoWrite', 'ToolSearch'])
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit'])

// ───────────── 경로 ─────────────

function expandHome(p: string, ctx: Pick<GuardCtx, 'userHome'>): string {
  if (p === '~') return ctx.userHome
  if (p.startsWith('~/')) return join(ctx.userHome, p.slice(2))
  if (p === '$HOME') return ctx.userHome
  if (p.startsWith('$HOME/')) return join(ctx.userHome, p.slice(6))
  return p
}

/** 경로 조각에 .. 가 있는지. 심링크 뒤의 .. 는 글자로 푼 것과 커널이 푼 것이 달라서 아예 받지 않는다 */
function hasDotDot(p: string): boolean {
  return p.split(/[\\/]+/).some((s) => s === '..')
}

/** 비교용 정규형: NFC + 소문자. 홈 볼륨(APFS)은 대소문자를 구분하지 않아 .Aws 와 .aws 가 같은 파일이다 */
const fold = (p: string): string => p.normalize('NFC').toLowerCase()

/** 절대 경로 → 실제 경로(심링크를 푼 뒤) → 정규형 */
function canonical(abs: string, ctx: GuardCtx): string {
  return fold(ctx.realpath(resolve(abs)))
}

function under(p: string, root: string): boolean {
  return p === root || p.startsWith(root.endsWith('/') ? root : root + '/')
}

/** 워크스페이스 밖에서 읽어도 되는 것: 위키 분할 규약(wiki-llm 스킬 references/). /dev/null 은 빈 입력 */
export const EXTRA_READ_DIRS = ['.claude/skills/wiki-llm/references']

function inWorkspace(real: string, ctx: GuardCtx): boolean {
  return under(real, canonical(ctx.workspace, ctx))
}

/** 실제 경로(정규형)가 읽기 허용 목록 안인지 */
function isReadable(real: string, ctx: GuardCtx): boolean {
  if (real === '/dev/null') return true
  if (inWorkspace(real, ctx)) return true
  return EXTRA_READ_DIRS.some((d) => under(real, canonical(join(ctx.userHome, d), ctx)))
}

const READ_SCOPE = '워크스페이스(~/github/brokenegg) 안과 ~/.claude/skills/wiki-llm/references/ 만 읽는다'

/** 읽기 경로 하나 판정. 상대 경로는 bases(가능한 현재 폴더 전부) 각각에 붙여 모두 통과해야 한다. 거부 이유 또는 null */
export function readPathProblem(raw: string, bases: (string | null)[], ctx: GuardCtx): string | null {
  if (raw === '') return '빈 경로다'
  if (raw.includes('\0')) return '경로에 NUL 이 있어 거부한다'
  if (hasDotDot(raw)) return `경로에 .. 를 쓰지 않는다(절대 경로로 쓴다): ${raw}`
  const e = expandHome(raw, ctx)
  const targets = isAbsolute(e) ? [resolve(e)] : bases.map((b) => (b === null ? null : resolve(b, e)))
  if (targets.length === 0) return `상대 경로인데 현재 폴더를 알 수 없다: ${raw}. 절대 경로로 쓴다`
  for (const abs of targets) {
    if (abs === null) return `상대 경로인데 현재 폴더를 알 수 없다: ${raw}. 절대 경로로 쓴다`
    const real = canonical(abs, ctx)
    if (!isReadable(real, ctx)) return `읽을 수 있는 곳 밖이다: ${raw} (실제 경로 ${real}). ${READ_SCOPE}`
    if (isSensitivePath(abs, ctx) || isSensitivePath(real, ctx)) return `비밀이 있을 법한 경로는 읽을 수 없다: ${raw}`
  }
  return null
}

/** 쓰기 대상 경로 판정(apply 전용) */
export function decideWritePath(filePath: unknown, cwd: string | null, ctx: GuardCtx): GuardDecision {
  if (ctx.mode !== 'apply') return deny('preview 모드에서는 파일을 고칠 수 없다. 할 일을 structured output 에만 적는다')
  if (typeof filePath !== 'string' || filePath.trim() === '') return deny('쓰기 대상 경로를 알 수 없어 거부한다')
  if (filePath.includes('\0')) return deny('경로에 NUL 이 있어 거부한다')
  if (hasDotDot(filePath)) return deny(`경로에 .. 를 쓰지 않는다(절대 경로로 쓴다): ${filePath}`)
  const expanded = expandHome(filePath, ctx)
  const abs = isAbsolute(expanded) ? resolve(expanded) : resolve(cwd ?? ctx.workspace, expanded)
  const real = ctx.realpath(abs)
  const wikiReal = ctx.realpath(ctx.wiki)
  const rel = relative(wikiReal, real)
  if (rel === '' || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) {
    return deny(`brokenegg-doc/ 밖은 고칠 수 없다(실제 경로 ${real}). 심링크·.. 로 빠져나가는 경로도 막는다`)
  }
  const parts = rel.split(sep)
  const top = fold(parts[0]!)
  const name = fold(parts[parts.length - 1]!)
  if (INSTRUCTION_FILES.includes(name)) return deny(`brokenegg-doc/${rel} 는 에이전트 지시 파일 이름(CLAUDE.md·CLAUDE.local.md·AGENTS.md)이라 어느 폴더에서든 고치거나 만들지 않는다. 운영 규칙이 틀려 보이면 needsHuman 에 적는다`)
  // 노트(.md)만 쓴다. 위키 폴더에서 도는 프로그램(bun·bwiki·가드 훅)이 읽는 설정·코드 파일을 모델이 심지 못하게 한다
  // (pinta 2026-10-15 반박 검토: 위키에 bunfig.toml 의 preload 와 .env 를 쓰면 위키 폴더에서 부른 bun 이 임의 코드를 돌리거나 BCUR_HOME 을 바꿨다).
  if (parts.some((s) => s.startsWith('.'))) return deny(`brokenegg-doc/${rel} 는 점으로 시작하는 파일·폴더라 고치지 않는다(.env, .obsidian 등 설정)`)
  if (!name.endsWith('.md')) return deny(`brokenegg-doc/${rel} 는 노트(.md)가 아니라 고치지 않는다(bunfig.toml·package.json·.ts 같은 설정·코드 파일은 쓸 수 없다)`)
  if (parts.length === 1) {
    if (ROOT_WRITABLE.includes(name)) return allow()
    return deny(`brokenegg-doc/${rel} 는 보관함 루트 파일이라 고치지 않는다(루트에서는 log.md 만 덧붙인다. 노트는 wiki/ 아래에 둔다)`)
  }
  if (top !== NOTES_TOP) return deny(`brokenegg-doc/${parts[0]}/ 는 고치지 않는다(노트는 wiki/ 아래만. raw/ 는 원본, 색인/·log/ 는 코드가 만드는 생성물, .obsidian 은 설정)`)
  if (parts.length > 2 && PROTECTED_IN_NOTES.includes(fold(parts[1]!))) return deny(`brokenegg-doc/wiki/${parts[1]}/ 는 고치지 않는다(explain-diff 스킬 양식의 설명 문서. 깨진 링크·오타는 needsHuman 으로 보고만 한다)`)
  return allow()
}

// .wrangler(로컬 Workers 상태·캐시), .vercel(배포 연결·내려받은 env)도 비밀이 섞일 수 있어 막는다
const SENSITIVE_SEGMENTS = ['.ssh', '.aws', '.gnupg', '.kube', '.docker', 'keychains', '.wrangler', '.vercel']
const SENSITIVE_BASENAMES = ['.npmrc', '.netrc', '.pypirc', '.git-credentials', '.credentials.json', 'credentials.json', 'id_rsa', 'id_ed25519',
  // 셸 설정·기록과 Claude 계정 파일: 토큰을 export 하거나 쳐 둔 기록이 남는다(2026-10-15 반박 검토에서 읽기가 통과했다)
  '.zshrc', '.zshenv', '.zprofile', '.zlogin', '.bashrc', '.bash_profile', '.profile', '.zsh_history', '.bash_history', '.claude.json',
  // Cloudflare Workers 로컬 비밀(workers/godot-viewer 등)
  '.dev.vars']

/** 비밀이 있을 법한 경로(대소문자 구분 안 함). 허용 목록 안(워크스페이스)에서도 이 판정은 따로 한다 */
export function isSensitivePath(raw: string, ctx: Pick<GuardCtx, 'userHome'>): boolean {
  const p = fold(expandHome(raw, ctx))
  const parts = p.split(/[\\/]+/).filter((s) => s !== '' && s !== '.')
  if (parts.some((s) => SENSITIVE_SEGMENTS.includes(s))) return true
  const base = parts[parts.length - 1] ?? ''
  if (SENSITIVE_BASENAMES.includes(base)) return true
  // .env.example 은 git 에 올리는 예시 파일(값 없이 이름만)이라 읽게 둔다. 운영 규칙이 "값이 사는 곳"으로 이 파일을 가리킨다(2026-12-06)
  if (base === '.env.example') return false
  if (base === '.env' || base.startsWith('.env.') || base.startsWith('.dev.vars.')) return true
  if (base.endsWith('.pem') || base.endsWith('.p12') || base.endsWith('.key')) return true
  const joined = parts.join('/')
  if (/(^|\/)\.config\/(gh|gcloud)(\/|$)/.test(joined)) return true
  return false
}

// ───────────── Bash ─────────────

const PATH_READERS = new Set(['ls', 'wc', 'head', 'tail', 'cat', 'stat'])
/** 파일을 읽지 않는 명령(인자 경로 검사 없음. 셸 펼침 검사는 한다) */
const NO_READ = new Set(['pwd', 'date', 'basename', 'dirname', 'echo', 'tr'])
/** 경로 대신 값을 받는 짧은 옵션(다음 낱말을 경로로 보지 않는다) */
const VALUE_OPTS: Record<string, string[]> = {
  head: ['-n', '-c'], tail: ['-n', '-c', '-b'], cut: ['-d', '-f', '-c', '-b'], sort: ['-k', '-t'], uniq: ['-f', '-s'], stat: ['-f', '-t'],
}
// ls-tree: source-missing 확인이 원격 기본 브랜치에 파일이 있는지 봐야 한다(읽기 전용)
const GIT_SUBCMDS = new Set(['show', 'log', 'diff', 'status', 'ls-files', 'ls-tree', 'rev-parse', 'cat-file', 'branch', 'grep'])
const GIT_BRANCH_FLAGS = /^(--list|-l|-a|--all|-r|--remotes|-v|-vv|--verbose|--show-current|--merged|--no-merged|--contains|--no-contains|--points-at|--sort=.*|--format=.*|--color|--no-color|--column|--no-column|--abbrev=.*|--no-abbrev)$/
const GIT_BRANCH_LISTING = /^(--list|-l|--show-current)$/
// --no-index: 저장소 밖 파일을 읽는다(git diff 는 경로가 작업 트리 밖이면 --no-index 없이도 그렇게 한다 → 경로 인자도 검사한다).
// --untracked: git grep 이 추적 안 되는 파일(.env 등)까지 읽는다
const GIT_FORBIDDEN_ARG = /^(--output(=.*)?|--ext-diff|--textconv|--open-files-in-pager.*|-O.*|--filters|--exec-path.*|--upload-pack.*|--receive-pack.*|--no-index|--untracked|--no-exclude-standard)$/
const FIND_FORBIDDEN = new Set(['-delete', '-exec', '-execdir', '-ok', '-okdir', '-fprint', '-fprint0', '-fprintf', '-fls', '-L', '-follow', '-files0-from'])
/** find 의 패턴 값 옵션(다음 낱말은 경로가 아니다) */
const FIND_PATTERN_OPTS = new Set(['-name', '-iname', '-path', '-ipath', '-wholename', '-iwholename', '-regex', '-iregex', '-lname', '-ilname'])

/** bwiki(위키 찾기 색인 CLI)의 읽기 하위 명령. build 는 색인 파일을 쓰므로 모델에게 주지 않는다(코드가 사이클 끝에 만든다) */
export const BWIKI_READ_SUBCMDS = ['find', 'related', 'section', 'stats']
/** bwiki 실행 파일 위치(워크스페이스 기준) */
export const BWIKI_BIN = '.claude/wiki-curator/bin/bwiki'

/** 경로가 현재 폴더에 기대지 않는지(절대 경로 또는 ~ 로 시작) */
function isAnchored(p: string, ctx: Pick<GuardCtx, 'userHome'>): boolean {
  return isAbsolute(expandHome(p, ctx))
}

/** bwiki 는 맨 이름, 워크스페이스의 bin/bwiki, ~/.local/bin/bwiki 만. bun 으로 cli.ts 를 직접 부르는 것은 받지 않는다
 *  (bun 은 현재 폴더의 bunfig.toml·.env 를 읽고, Bash 호출 사이에 cd 가 남는다. bin/bwiki 는 고정 폴더로 옮긴 뒤 --no-env-file 로 띄운다) */
function isBwikiBin(name: string, ctx: GuardCtx): boolean {
  if (name === 'bwiki') return true
  if (!name.includes('/') && !name.startsWith('~')) return false
  if (!isAnchored(name, ctx) || hasDotDot(name)) return false
  const abs = resolve(expandHome(name, ctx))
  return abs === resolve(ctx.workspace, BWIKI_BIN) || abs === resolve(ctx.userHome, '.local', 'bin', 'bwiki')
}

/** 위치 인자(옵션이 아닌 낱말)를 경로로 검사. valueOpts 에 든 옵션 뒤 낱말은 값이라 건너뛴다 */
function positionalPaths(args: ShWord[], bases: string[], ctx: GuardCtx, valueOpts: string[] = []): string | null {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!.text
    if (a.startsWith('-') && a !== '-') {
      if (valueOpts.includes(a)) i++
      continue
    }
    const why = readPathProblem(a, bases, ctx)
    if (why) return why
  }
  return null
}

function decideBwiki(args: ShWord[], ctx: GuardCtx, bases: string[]): string | null {
  const sub = args[0]?.text
  if (!sub) return 'bwiki 하위 명령이 없다(' + BWIKI_READ_SUBCMDS.join('|') + ')'
  if (!BWIKI_READ_SUBCMDS.includes(sub)) return `bwiki ${sub} 는 허용하지 않는다(읽기 하위 명령만: ${BWIKI_READ_SUBCMDS.join(', ')}. build 는 코드가 사이클 끝에 한다)`
  const rest = args.slice(1)
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!.text
    if (!a.startsWith('-')) {
      const why = readPathProblem(a, bases, ctx)
      if (why) return why
      continue
    }
    if (a === '--json') continue
    if (a === '-n') {
      if (!/^\d{1,3}$/.test(rest[i + 1]?.text ?? '')) return 'bwiki -n 뒤에는 숫자가 와야 한다'
      i++; continue
    }
    const f = /^--file(?:=(.*))?$/.exec(a)
    if (f) {
      const v = f[1] ?? rest[i + 1]?.text
      if (!v) return 'bwiki --file 에 경로가 없다'
      // 상대 경로는 cd 뒤의 폴더 기준으로 읽혀 검사를 비켜 간다. 다음 옵션(--index 등)을 값으로 삼키는 것도 막는다
      if (!isAnchored(v, ctx)) return `bwiki --file 은 절대 경로만 받는다: ${v}`
      const why = readPathProblem(v, bases, ctx)
      if (why) return why
      if (f[1] === undefined) i++
      continue
    }
    return `bwiki ${sub} 의 ${a} 옵션은 허용하지 않는다(-n, --json, --file 만)`
  }
  return null
}

const OUT_TO_NULL = new Set(['>', '>>', '>|', '&>', '&>>'])

function checkRedirs(cmd: ShCmd, ctx: GuardCtx, bases: string[]): string | null {
  for (const r of cmd.redirs) {
    const t = r.target
    if (r.op === '<') {
      if (!t || t.dyn) return '입력 리다이렉트 대상이 정해져 있지 않다'
      const why = readPathProblem(t.text, bases, ctx)
      if (why) return why
      continue
    }
    if (OUT_TO_NULL.has(r.op) && t && !t.dyn && t.text === '/dev/null') continue
    if (r.op === '>&' && t && !t.dyn && /^[12]$/.test(t.text)) continue
    return `출력 리다이렉트·heredoc 은 쓸 수 없다(${r.fd}${r.op} ${t?.text ?? ''})`
  }
  return null
}

function decideGit(args: ShWord[], ctx: GuardCtx, bases: string[]): string | null {
  let gitBases = bases
  let i = 0
  while (i < args.length) {
    const a = args[i]!.text
    if (a === '--no-pager' || a === '--no-optional-locks' || a === '--no-replace-objects') { i++; continue }
    if (a === '-C') {
      const v = args[i + 1]?.text
      if (!v) return 'git -C 에 경로가 없다'
      if (!isAnchored(v, ctx) || hasDotDot(v)) return `git -C 는 절대 경로만 받는다(.. 없이): ${v}`
      const dir = resolve(expandHome(v, ctx))
      if (!inWorkspace(canonical(dir, ctx), ctx)) return `git -C 는 워크스페이스 안만 허용한다: ${v}`
      gitBases = [dir]
      i += 2; continue
    }
    const gd = /^--git-dir(?:=(.*))?$/.exec(a)
    if (gd) {
      const v = gd[1] ?? args[i + 1]?.text
      if (v === undefined || resolve(expandHome(v, ctx)) !== ctx.vaultGit) return 'git --git-dir 는 vault.git 만 허용한다'
      i += gd[1] === undefined ? 2 : 1; continue
    }
    const wt = /^--work-tree(?:=(.*))?$/.exec(a)
    if (wt) {
      const v = wt[1] ?? args[i + 1]?.text
      if (v === undefined || resolve(expandHome(v, ctx)) !== ctx.wiki) return 'git --work-tree 는 brokenegg-doc(위키 보관함)만 허용한다'
      gitBases = [ctx.wiki]
      i += wt[1] === undefined ? 2 : 1; continue
    }
    break
  }
  const sub = args[i]?.text
  if (!sub) return 'git 하위 명령이 없다'
  if (!GIT_SUBCMDS.has(sub)) return `git ${sub} 는 허용하지 않는다(읽기 하위 명령만: ${[...GIT_SUBCMDS].join(', ')})`
  const rest = args.slice(i + 1)
  for (const w of rest) if (GIT_FORBIDDEN_ARG.test(w.text)) return `git ${sub} 의 ${w.text} 는 파일을 쓰거나, 외부 프로그램을 부르거나, 저장소 밖·추적 안 되는 파일을 읽어 거부한다`
  if (sub === 'branch') {
    if (!rest.some((w) => GIT_BRANCH_LISTING.test(w.text))) return 'git branch 는 --list 또는 --show-current 일 때만 허용한다'
    for (const w of rest) if (w.text.startsWith('-') && !GIT_BRANCH_FLAGS.test(w.text)) return `git branch ${w.text} 는 허용하지 않는다`
    return null // 나머지는 브랜치 이름 패턴이다(파일을 읽지 않는다)
  }
  if (sub === 'grep') return gitGrepPaths(rest, ctx, gitBases)
  // 위치 인자(리비전, 경로)는 경로로도 검사한다. 리비전(origin/develop:path)은 작업 폴더 안 경로가 되어 통과한다
  return positionalPaths(rest, gitBases, ctx)
}

/** git grep: 첫 위치 인자(또는 -e 값)는 패턴이라 건너뛰고, -f <파일>·리비전·경로만 검사한다 */
function gitGrepPaths(rest: ShWord[], ctx: GuardCtx, bases: string[]): string | null {
  let patternGiven = false
  let endOpts = false
  for (let k = 0; k < rest.length; k++) {
    const t = rest[k]!.text
    if (!endOpts && t === '--') { endOpts = true; continue }
    if (!endOpts && t.startsWith('-')) {
      if (t === '-e') { patternGiven = true; k++; continue }
      if (t === '-f') {
        patternGiven = true
        const why = readPathProblem(rest[k + 1]?.text ?? '', bases, ctx)
        if (why) return why
        k++; continue
      }
      if (['-A', '-B', '-C', '-m', '--max-count', '--max-depth', '--threads', '--context', '--after-context', '--before-context'].includes(t)) k++
      continue
    }
    if (!endOpts && !patternGiven) { patternGiven = true; continue }
    const why = readPathProblem(t, bases, ctx)
    if (why) return why
  }
  return null
}

function decideGh(args: ShWord[]): string | null {
  const a = args.map((w) => w.text)
  const [c1, c2] = a
  if ((c1 === 'pr' || c1 === 'issue') && (c2 === 'view' || c2 === 'list')) {
    const bad = a.find((x) => x === '-w' || x === '--web')
    return bad ? `gh ${c1} ${c2} ${bad} 는 브라우저를 연다` : null
  }
  if (c1 === 'api') {
    for (let i = 1; i < a.length; i++) {
      const x = a[i]!
      if (x === '-X' || x === '--method') {
        if ((a[i + 1] ?? '').toUpperCase() !== 'GET') return 'gh api 는 GET 만 허용한다'
        i++; continue
      }
      const m = /^(?:-X|--method=)(.*)$/.exec(x)
      if (m && m[1]!.toUpperCase() !== 'GET') return 'gh api 는 GET 만 허용한다'
      if (/^(-f|-F|--field|--raw-field|--input)(=.*)?$/.test(x) || /^-[fF]./.test(x)) return 'gh api 에 본문 필드(-f/-F/--input)를 주면 POST 가 되어 거부한다'
      if (x === 'graphql') return 'gh api graphql 은 POST 라 거부한다'
    }
    return null
  }
  return `gh ${a.slice(0, 2).join(' ')} 는 허용하지 않는다(gh pr|issue view|list, gh api GET 만)`
}

/** grep: 패턴과 경로를 나눠 경로만 검사한다. 재귀(-r)는 brokenegg-doc/ 아래에서만(레포 폴더를 재귀로 읽으면 추적 안 되는 .env 까지 읽는다.
 *  코드 검색은 git -C <워크스페이스> grep 이나 Grep 도구). 심링크를 따라가는 -R·-S 는 거부 */
function decideGrep(args: ShWord[], ctx: GuardCtx, bases: string[]): string | null {
  let patternGiven = false
  let recursive = false
  const paths: string[] = []
  let endOpts = false
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!.text
    if (!endOpts && a === '--') { endOpts = true; continue }
    if (!endOpts && a.startsWith('--')) {
      const eq = a.indexOf('=')
      const name = eq < 0 ? a : a.slice(0, eq)
      const val = eq < 0 ? undefined : a.slice(eq + 1)
      if (name === '--recursive') { recursive = true; continue }
      if (name === '--dereference-recursive') return 'grep --dereference-recursive 는 심링크를 따라가 거부한다(-r 을 쓴다)'
      if (name === '--directories') {
        const v = val ?? args[++i]?.text
        if (v === 'recurse') recursive = true
        continue
      }
      if (name === '--file' || name === '--exclude-from' || name === '--include-from') {
        const v = val ?? args[++i]?.text ?? ''
        const why = readPathProblem(v, bases, ctx)
        if (why) return why
        if (name === '--file') patternGiven = true
        continue
      }
      if (name === '--regexp') { patternGiven = true; if (val === undefined) i++; continue }
      if (['--context', '--after-context', '--before-context', '--max-count', '--include', '--exclude', '--exclude-dir', '--label', '--binary-files', '--devices'].includes(name)) {
        if (val === undefined) i++
        continue
      }
      continue
    }
    if (!endOpts && a.startsWith('-') && a !== '-') {
      const letters = a.slice(1)
      for (let k = 0; k < letters.length; k++) {
        const ch = letters[k]!
        if (ch === 'R' || ch === 'S') return `grep -${ch} 는 심링크를 따라가 거부한다(-r 을 쓴다)`
        if (ch === 'r') { recursive = true; continue }
        if ('efABCmdD'.includes(ch)) {
          const v = k + 1 < letters.length ? letters.slice(k + 1) : args[++i]?.text ?? ''
          if (ch === 'e') patternGiven = true
          if (ch === 'f') {
            patternGiven = true
            const why = readPathProblem(v, bases, ctx)
            if (why) return why
          }
          if (ch === 'd' && v === 'recurse') recursive = true
          break
        }
      }
      continue
    }
    if (!patternGiven) { patternGiven = true; continue } // 첫 위치 인자는 패턴
    paths.push(a)
  }
  for (const p of paths) {
    const why = readPathProblem(p, bases, ctx)
    if (why) return why
  }
  if (recursive) {
    const wiki = canonical(ctx.wiki, ctx)
    const targets = paths.length
      ? paths.flatMap((p) => { const e = expandHome(p, ctx); return isAbsolute(e) ? [resolve(e)] : bases.map((b) => resolve(b, e)) })
      : bases
    for (const t of targets) {
      if (!under(canonical(t, ctx), wiki)) return `grep -r 는 brokenegg-doc/ 아래에서만 쓴다(${t}). 코드는 \`git -C ${ctx.workspace} grep <낱말> origin/main\` 나 Grep 도구로 찾는다`
    }
  }
  return null
}

function decideFind(args: ShWord[], ctx: GuardCtx, bases: string[]): string | null {
  let i = 0
  const paths: string[] = []
  // 앞 옵션(-H -P, BSD 의 -E -X -s -x -d, -f <경로>) 다음 경로들, 그다음 표현식
  for (; i < args.length; i++) {
    const a = args[i]!.text
    if (a === '-H' || a === '-P' || a === '-E' || a === '-X' || a === '-s' || a === '-x' || a === '-d') continue
    if (a === '-f') { paths.push(args[++i]?.text ?? ''); continue }
    if (a === '-L') return 'find -L 은 심링크를 따라가 거부한다'
    break
  }
  for (; i < args.length; i++) {
    const a = args[i]!.text
    if (a.startsWith('-') || a === '!' || a === '(' || a === ')') break
    paths.push(a)
  }
  for (; i < args.length; i++) {
    const a = args[i]!.text
    if (FIND_FORBIDDEN.has(a)) return `find ${a} 는 쓰기·실행·심링크 따라가기라 거부한다`
    if (FIND_PATTERN_OPTS.has(a)) { i++; continue }
    if (/^-(newer|anewer|cnewer|samefile)$/.test(a) || /^-newer[a-zA-Z]{2}$/.test(a)) {
      const why = readPathProblem(args[i + 1]?.text ?? '', bases, ctx)
      if (why) return why
      i++; continue
    }
  }
  for (const p of paths) {
    const why = readPathProblem(p, bases, ctx)
    if (why) return why
  }
  return null
}

/** 옵션에 붙은 경로 값(--file=/x, --x=~/y)과 파일 목록을 파일에서 읽는 옵션 */
function optionValueProblem(args: ShWord[], ctx: GuardCtx, bases: string[]): string | null {
  for (const w of args) {
    const t = w.text
    if (/^--?files0-from(=.*)?$/.test(t)) return `${t} 는 읽을 파일 목록을 파일에서 가져와 경로 검사를 비켜 간다`
    if (!t.startsWith('-')) continue
    const eq = t.indexOf('=')
    if (eq < 0) continue
    const v = t.slice(eq + 1)
    if (v.startsWith('/') || v.startsWith('~')) {
      const why = readPathProblem(v, bases, ctx)
      if (why) return why
    }
  }
  return null
}

const ALLOWED_LIST = `읽기 명령만: ls wc head tail cat stat find grep echo sort uniq cut tr git gh pwd date basename dirname cd, bwiki ${BWIKI_READ_SUBCMDS.join('|')}`

function decideSimple(cmd: ShCmd, ctx: GuardCtx, bases: string[], hasCd: boolean): string | null {
  const name = cmd.words[0]!.text
  const args = cmd.words.slice(1)
  if (cmd.words[0]!.dyn) return '명령 이름이 실행 때 정해져 거부한다'
  // bwiki 는 같은 줄에서 폴더를 옮기면 상대 경로 검사가 어긋난다
  if (hasCd && (isBwikiBin(name, ctx) || basename(name) === 'bwiki')) return `${name} 는 cd·pushd 와 같은 명령 줄에서 쓸 수 없다. 폴더를 옮기지 않고 부른다`
  if (isBwikiBin(name, ctx)) return decideBwiki(args, ctx, bases)
  if (name === 'git') return decideGit(args, ctx, bases)
  if (name === 'gh') return decideGh(args)
  // 파일을 읽는 명령은 옵션에 붙은 경로 값(--file=/x)도 본다. git·gh 의 --grep=/api 같은 값은 파일이 아니라 따로 본다
  const ov = NO_READ.has(name) ? null : optionValueProblem(args, ctx, bases)
  if (ov) return ov
  if (name === 'grep' || name === 'egrep' || name === 'fgrep') return decideGrep(args, ctx, bases)
  if (name === 'find') return decideFind(args, ctx, bases)
  if (name === 'cd') return null // decideBash 가 대상 폴더를 따로 본다
  if (NO_READ.has(name)) {
    if (name === 'date' && args.some((w) => /^(-s|--set(=.*)?)$/.test(w.text))) return 'date 로 시각을 바꿀 수 없다'
    return null
  }
  if (PATH_READERS.has(name) || name === 'sort' || name === 'uniq' || name === 'cut') {
    if (name === 'tail' && args.some((w) => /^(-f|-F|--follow(=.*)?|--retry)$/.test(w.text) || /^-[A-Za-z0-9]*[fF]/.test(w.text))) return 'tail -f 는 끝나지 않아 거부한다'
    if (name === 'sort' && args.some((w) => /^(-o.*|--output(=.*)?|-T.*|--temporary-directory(=.*)?|--compress-program(=.*)?)$/.test(w.text) || /^-[A-Za-z]*o/.test(w.text))) return 'sort 의 출력 파일 옵션은 쓸 수 없다'
    if (name === 'uniq') {
      // uniq <입력> <출력> 은 두 번째 인자 파일을 쓴다
      let positional = 0
      for (let i = 0; i < args.length; i++) {
        const a = args[i]!.text
        if (a.startsWith('-') && a !== '-') { if (VALUE_OPTS.uniq!.includes(a)) i++; continue }
        positional++
      }
      if (positional > 1) return 'uniq 의 두 번째 인자는 출력 파일이라 쓸 수 없다'
    }
    return positionalPaths(args, bases, ctx, VALUE_OPTS[name] ?? [])
  }
  if (basename(name) === 'bun') return `bun 직접 호출은 허용하지 않는다. 찾기 색인은 bwiki <${BWIKI_READ_SUBCMDS.join('|')}> 로 부른다`
  return `${name} 는 허용 목록에 없다(${ALLOWED_LIST})`
}

/** 따옴표 밖의 셸 펼침 문자. zsh 는 * ? [ ] { } 말고도 ( ) 글롭 한정자(e:…: 는 명령을 돌린다), 낱말 머리·/ 뒤의 ^(extendedglob 부정), # 반복을 쓴다.
 *  펼침 결과는 가드가 볼 수 없다(`cat ~/.ss?/id_ed2551*`, `cd ~/.conf*`). 찾은 문자 또는 null */
export function unquotedExpansion(src: string): string | null {
  let st: 'n' | 's' | 'd' = 'n'
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!
    const prev = i > 0 ? src[i - 1]! : ''
    if (st === 's') { if (c === "'") st = 'n'; continue }
    if (st === 'd') {
      if (c === '\\') { i++; continue }
      if (c === '"') st = 'n'
      continue
    }
    if (c === '\\') { i++; continue }
    if (c === "'") { st = 's'; continue }
    if (c === '"') { st = 'd'; continue }
    if ('*?[]{}()'.includes(c)) return c
    const wordStart = prev === '' || /[\s;|&<>]/.test(prev)
    if (c === '^' && (wordStart || prev === '/')) return c
    if (c === '#' && !wordStart) return c
  }
  return null
}

/** 낱말 머리의 셸 펼침: ~이름(다른 사용자 홈)·~+·~-(이전 폴더), zsh 의 =명령(명령 경로). ~ 와 ~/ 만 받는다 */
function wordExpansionProblem(w: ShWord): string | null {
  const t = w.text
  if (t.startsWith('~') && t !== '~' && !t.startsWith('~/')) return `${t} 는 셸이 다른 폴더로 펼쳐 거부한다(~ 와 ~/ 만 쓴다)`
  if (t.startsWith('=') && !w.quoted) return `${t} 는 zsh 가 명령 경로로 펼쳐 거부한다`
  return null
}

/** cd 대상 폴더(절대 경로, 워크스페이스 안). 거부 이유 또는 [폴더] */
function cdTarget(cmd: ShCmd, ctx: GuardCtx): string | [string] {
  const targets = cmd.words.slice(1).filter((w) => !w.text.startsWith('-'))
  if (cmd.words.slice(1).some((w) => w.text === '-')) return 'cd - 는 옮겨 갈 폴더를 알 수 없어 거부한다'
  if (targets.length !== 1) return 'cd 는 폴더 하나를 절대 경로로 준다(cd 만 쓰면 홈으로 가 거부한다)'
  const t = targets[0]!.text
  if (!isAnchored(t, ctx) || hasDotDot(t)) return `cd 는 절대 경로만 받는다(.. 없이): ${t}`
  const abs = resolve(expandHome(t, ctx))
  if (!inWorkspace(canonical(abs, ctx), ctx)) return `cd 는 워크스페이스(${ctx.workspace}) 안으로만 옮긴다: ${t}`
  if (isSensitivePath(abs, ctx)) return `비밀이 있을 법한 폴더로 옮길 수 없다: ${t}`
  return [abs]
}

/** cwd: 훅 입력의 현재 폴더. 워크스페이스 밖이거나 모르면 `cd <워크스페이스 안 절대 경로>` 한 줄만 받는다 */
export function decideBash(command: unknown, ctx: GuardCtx, cwd: string | null): GuardDecision {
  if (typeof command !== 'string' || command.trim() === '') return deny('빈 명령이다')
  let cmds: ShCmd[]
  try { cmds = parseShell(command) } catch { return deny('셸 명령을 해석하지 못해 거부한다(따옴표·괄호 짝 등)') }
  if (cmds.length === 0) return deny('실행할 명령이 없다')
  const ex = unquotedExpansion(command)
  if (ex) return deny(`따옴표 밖의 ${ex} 는 셸이 파일 이름 등으로 펼쳐 가드가 결과를 볼 수 없어 거부한다. 따옴표로 감싸거나 경로를 풀어 쓴다(파일 찾기는 Glob 도구)`)
  const cwdOk = cwd !== null && isAbsolute(cwd) && inWorkspace(canonical(cwd, ctx), ctx)
  if (!cwdOk) {
    const only = cmds.length === 1 && cmds[0]!.words[0]?.text === 'cd' && cmds[0]!.redirs.length === 0 && cmds[0]!.subs.length === 0 && !cmds[0]!.words.some((w) => w.dyn)
    if (only) {
      const t = cdTarget(cmds[0]!, ctx)
      return typeof t === 'string' ? deny(t) : allow()
    }
    return deny(`Bash 의 현재 폴더(${cwd ?? '알 수 없음'})가 워크스페이스 밖이다. 먼저 \`cd ${ctx.workspace}\` 한 줄만 따로 실행한다`)
  }
  // 같은 줄에 폴더를 옮기는 명령이 있는지(어느 자리든). 있으면 bwiki 를 거부한다
  const hasCd = cmds.some((c) => ['cd', 'pushd', 'popd'].includes(c.words[0]?.text ?? ''))
  // 가능한 현재 폴더 전부: 처음 폴더 + 앞선 cd 대상. cd 가 실패하거나 서브셸 안이면 실제 폴더는 그 앞의 것이라, 상대 경로는 전부에 붙여 검사한다
  const bases: string[] = [resolve(cwd!)]
  for (const c of cmds) {
    if (c.subs.length) return deny('명령 치환($( ), 백틱, 프로세스 치환)은 쓸 수 없다')
    const rd = checkRedirs(c, ctx, bases)
    if (rd) return deny(rd)
    if (c.words.length === 0) continue // 리다이렉트만 있는 경우는 위에서 걸렀다
    if (c.words.some((w) => w.dyn)) return deny('실행 때 값이 정해지는 단어(변수·치환)가 있어 거부한다. 경로를 풀어서 쓴다')
    for (const w of c.words) {
      const wx = wordExpansionProblem(w)
      if (wx) return deny(wx)
    }
    const why = decideSimple(c, ctx, bases, hasCd)
    if (why) return deny(why)
    if (c.words[0]!.text === 'cd') {
      const t = cdTarget(c, ctx)
      if (typeof t === 'string') return deny(t)
      bases.push(t[0])
    }
  }
  return allow()
}

// ───────────── 읽기 도구 ─────────────

/** Glob 패턴·Grep 의 glob 값: 기준 폴더 밖으로 나가는 모양(절대 경로, ~, ..)은 거부 */
function globPatternProblem(p: string): string | null {
  if (/(^|[{,])\s*[/~]/.test(p)) return `glob 패턴은 기준 폴더(path) 안의 상대 패턴만 쓴다: ${p}`
  if (/(^|[\\/{,])\.\.([\\/},]|$)/.test(p)) return `glob 패턴에 .. 를 쓰지 않는다: ${p}`
  return null
}

function decideReadTool(tool: string, ti: Record<string, unknown>, cwd: string | null, ctx: GuardCtx): GuardDecision {
  const bases = [cwd !== null && isAbsolute(cwd) ? cwd : null]
  if (tool === 'Read') {
    const fp = ti.file_path
    if (typeof fp !== 'string' || fp === '') return deny('Read 경로를 알 수 없어 거부한다')
    const why = readPathProblem(fp, bases, ctx)
    return why ? deny(why) : allow()
  }
  // Grep·Glob: path 가 없으면 현재 폴더를 찾는다
  const p = ti.path
  if (p !== undefined && p !== null && typeof p !== 'string') return deny(`${tool} path 가 문자열이 아니다`)
  const target = typeof p === 'string' && p !== '' ? p : cwd
  if (target === null) return deny(`${tool} 의 기준 폴더(path 또는 현재 폴더)를 알 수 없어 거부한다`)
  const why = readPathProblem(target, bases, ctx)
  if (why) return deny(why)
  if (tool === 'Glob' && typeof ti.pattern === 'string') {
    const g = globPatternProblem(ti.pattern)
    if (g) return deny(g)
  }
  if (tool === 'Grep' && typeof ti.glob === 'string') {
    const g = globPatternProblem(ti.glob)
    if (g) return deny(g)
  }
  return allow()
}

// ───────────── 진입 ─────────────

export function decide(input: { tool_name: string; tool_input: Record<string, unknown>; cwd: string | null; ctx: GuardCtx }): GuardDecision {
  const { tool_name: tool, tool_input: ti, cwd, ctx } = input
  if (NO_PATH_TOOLS.has(tool)) return allow()
  if (READ_TOOLS.has(tool)) return decideReadTool(tool, ti, cwd, ctx)
  if (WRITE_TOOLS.has(tool)) return decideWritePath(ti.file_path, cwd, ctx)
  if (tool === 'NotebookEdit') return deny('노트북은 고치지 않는다')
  if (tool === 'Bash') return decideBash(ti.command, ctx, cwd)
  return deny(`${tool || '(이름 없음)'} 도구는 이 작업에서 쓰지 않는다`)
}

// 보조: 테스트·guard.ts 가 쓴다
export { basename, dirname }
