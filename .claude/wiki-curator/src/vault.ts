// vault git: 위키 폴더 안에 .git 을 만들지 않고 런타임 폴더의 vault.git 을 쓴다.
//   git --git-dir=<home>/vault.git --work-tree=<workspace>/brokenegg-doc
// 이유: brokenegg-doc/ 은 메인 레포(brokenegg)에서 .gitignore 대상이라 이력이 없다. 메인 레포 안에 중첩 .git 을 만들지 않고
// 런타임 폴더에 vault.git 을 두어 위키 변경 이력·되돌리기를 맡긴다.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WcPaths } from './paths.ts'

export const AUTHOR_NAME = 'wiki-curator'
export const AUTHOR_EMAIL = 'wiki-curator@local'
/** vault git 이 추적하지 않는 것 */
// raw/ 의 큰 바이너리(PPTX·PDF 원본)는 넣지 않는다. raw/*.md(원본 변환본)는 추적한다
export const EXCLUDES = ['.obsidian/', '.DS_Store', 'raw/*.pptx', 'raw/*.pdf']
/** 정리(apply) 커밋에서 빼는 경로. 모델이 건드릴 수 없는 곳이다 */
// raw/·wiki/explain-diff/·CLAUDE.md 는 모델이 고칠 수 없으니(guard-rules), 정리 도중 다른 세션이 거기 쓴 것이 정리 커밋에 섞이지 않게 뺀다
// 색인/·log/ 는 코드가 만드는 생성물이라(wiki-index) 정리 커밋에 섞지 않는다. 따로 "색인 갱신" 커밋이 된다
// .obsidian/ 은 info/exclude 로 이미 무시된다. 무시되는 경로를 여기 다시 적으면 git add 가 "ignored by one of your .gitignore files" 로 실패한다(2026-10-16 apply 첫 사이클)
export const CURATE_EXCLUDE_PATHSPECS = [':(exclude)raw', ':(exclude)wiki/explain-diff', ':(exclude)CLAUDE.md', ':(exclude)색인', ':(exclude)log']
/** 이것만 바뀌었으면 Claude 를 부르지 않는다: 생성물, 그리고 형식을 다른 도구가 맡는 폴더(wiki/explain-diff/ 는 explain-diff 스킬) */
// 색인/·log/ 도 생성물이다: 이것이 바뀐 것만으로 Claude 를 부르면 "색인 갱신" 커밋이 다시 사이클을 깨우는 순환이 된다
export const NO_TRIGGER_PATHSPECS = [':(exclude)wiki/explain-diff', ':(exclude)색인', ':(exclude)log']
/** 코드가 만드는 파일(색인 갱신 커밋이 담는 곳). log.md 는 로그 분리가 이번에 쓴 내용일 때만 담는다(commitIndexUpdate 의 logMd) */
export const INDEX_OUTPUT_PATHS = ['색인', 'log', 'log.md']

export interface GitResult { code: number; stdout: string; stderr: string }

function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const k of Object.keys(env)) if (k.startsWith('GIT_') && k !== 'GIT_TERMINAL_PROMPT') delete env[k]
  env.GIT_TERMINAL_PROMPT = '0'
  env.GIT_OPTIONAL_LOCKS = '0'
  return env
}

export function gitBase(p: Pick<WcPaths, 'vaultGit' | 'wiki'>): string[] {
  return [
    `--git-dir=${p.vaultGit}`, `--work-tree=${p.wiki}`,
    '-c', `user.name=${AUTHOR_NAME}`, '-c', `user.email=${AUTHOR_EMAIL}`,
    '-c', 'core.quotepath=false', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false',
    '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'gc.auto=0',
  ]
}

export function git(p: Pick<WcPaths, 'vaultGit' | 'wiki'>, args: string[], input?: string): GitResult {
  const env = cleanEnv()
  // 일반 읽기 명령이 아니라 쓰기(add/commit)에는 옵셔널 락 해제가 필요 없다
  const r = spawnSync('git', [...gitBase(p), ...args], { encoding: 'utf8', env, input, maxBuffer: 256 * 1024 * 1024, timeout: 120_000 })
  return { code: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? (r.error ? String(r.error) : '') }
}

function must(p: Pick<WcPaths, 'vaultGit' | 'wiki'>, args: string[], input?: string): string {
  const r = git(p, args, input)
  if (r.code !== 0) throw new Error(`vault git ${args.slice(0, 2).join(' ')} 실패(exit ${r.code}): ${r.stderr.trim() || r.stdout.trim()}`)
  return r.stdout
}

export function vaultExists(p: Pick<WcPaths, 'vaultGit'>): boolean {
  return existsSync(join(p.vaultGit, 'HEAD'))
}

export function hasCommits(p: Pick<WcPaths, 'vaultGit' | 'wiki'>): boolean {
  return vaultExists(p) && git(p, ['rev-parse', '--verify', '-q', 'HEAD']).code === 0
}

export function head(p: Pick<WcPaths, 'vaultGit' | 'wiki'>): string {
  return must(p, ['rev-parse', 'HEAD']).trim()
}

export function rootCommit(p: Pick<WcPaths, 'vaultGit' | 'wiki'>): string {
  const out = must(p, ['rev-list', '--max-parents=0', 'HEAD']).trim().split('\n')
  return out[out.length - 1]!
}

export function noteCount(wiki: string): number {
  const r = spawnSync('find', [join(wiki, 'wiki'), '-name', '*.md', '-not', '-path', '*/.obsidian/*'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return (r.stdout ?? '').split('\n').filter(Boolean).length
}

export interface InitResult { created: boolean; commit: string; message: string }

/** 멱등. 없으면 만들고 기준선 커밋을 한다. 있으면 제외 규칙만 맞춘다 */
export function initVault(p: Pick<WcPaths, 'vaultGit' | 'wiki'>): InitResult {
  if (!existsSync(p.wiki)) throw new Error(`위키 폴더가 없다: ${p.wiki}`)
  if (existsSync(join(p.wiki, '.git'))) throw new Error(`${p.wiki}/.git 이 있다. 위키 폴더 안의 .git 은 쓰지 않는다. 확인 후 지운다`)
  let created = false
  if (!vaultExists(p)) {
    mkdirSync(p.vaultGit, { recursive: true })
    const r = spawnSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', p.vaultGit], { encoding: 'utf8', env: cleanEnv() })
    if (r.status !== 0) throw new Error(`git init 실패: ${r.stderr}`)
    must(p, ['config', 'core.bare', 'false'])
    must(p, ['config', 'core.worktree', p.wiki])
    created = true
  }
  // info/exclude
  const exFile = join(p.vaultGit, 'info', 'exclude')
  mkdirSync(join(p.vaultGit, 'info'), { recursive: true })
  const cur = existsSync(exFile) ? readFileSync(exFile, 'utf8') : ''
  const have = new Set(cur.split('\n').map((l) => l.trim()))
  const add = EXCLUDES.filter((e) => !have.has(e))
  if (add.length) writeFileSync(exFile, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n')

  if (hasCommits(p)) return { created, commit: head(p), message: '이미 기준선이 있다' }
  must(p, ['add', '-A'])
  const n = noteCount(p.wiki)
  const msg = `기준선: 위키 초기 상태 (노트 ${n}개)`
  must(p, ['commit', '--allow-empty', '-q', '-F', '-'], `${msg}\n\n정리 에이전트(bcur)가 만든 첫 커밋이다. 이후 변경은 이 기준으로 본다.\n`)
  return { created, commit: head(p), message: msg }
}

export interface StatusEntry { xy: string; path: string }

export function statusEntries(p: Pick<WcPaths, 'vaultGit' | 'wiki'>): StatusEntry[] {
  const out = must(p, ['status', '--porcelain=v1', '-z', '-uall'])
  const parts = out.split('\0').filter(Boolean)
  const res: StatusEntry[] = []
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i]!
    const xy = e.slice(0, 2)
    const path = e.slice(3)
    res.push({ xy, path })
    if (xy[0] === 'R' || xy[0] === 'C') i++ // 이름 바꾸기는 원래 경로가 다음 항목
  }
  return res
}

/** 사람·세션 변경 수집: 작업 트리가 더러우면 커밋한다(LLM 없이). 커밋 해시와 파일 수, 없으면 undefined */
export function collectChanges(p: Pick<WcPaths, 'vaultGit' | 'wiki'>): { commit: string; files: number; paths: string[] } | undefined {
  const entries = statusEntries(p)
  if (entries.length === 0) return undefined
  must(p, ['add', '-A'])
  const staged = must(p, ['diff', '--cached', '--name-only', '-z']).split('\0').filter(Boolean)
  if (staged.length === 0) return undefined
  const sample = staged.slice(0, 30).map((f) => `- ${f}`).join('\n') + (staged.length > 30 ? `\n- … 외 ${staged.length - 30}개` : '')
  must(p, ['commit', '-q', '-F', '-'], `변경 수집: 파일 ${staged.length}개\n\n${sample}\n`)
  return { commit: head(p), files: staged.length, paths: staged }
}

/** 정리 커밋: 모델이 바꾼 것을 커밋한다. raw/·wiki/explain-diff/·CLAUDE.md·.obsidian 은 뺀다. 커밋 해시와 파일 수, 바뀐 게 없으면 undefined */
export function commitCurated(p: Pick<WcPaths, 'vaultGit' | 'wiki'>, summary: string, body: string): { commit: string; files: number; paths: string[] } | undefined {
  must(p, ['add', '-A', '--', '.', ...CURATE_EXCLUDE_PATHSPECS])
  const staged = must(p, ['diff', '--cached', '--name-only', '-z']).split('\0').filter(Boolean)
  if (staged.length === 0) return undefined
  const first = summary.replace(/\s+/g, ' ').trim().slice(0, 100) || '위키 정리'
  must(p, ['commit', '-q', '-F', '-'], `정리: ${first}\n\n${body}\n`)
  return { commit: head(p), files: staged.length, paths: staged }
}

/** 색인 갱신 커밋이 작업 트리에서 통째로 담는 곳(log.md 는 따로, 아래 logMd) */
const INDEX_DIR_PATHS = INDEX_OUTPUT_PATHS.filter((x) => x !== 'log.md')

/**
 * 색인 갱신 커밋: 생성 페이지(색인/)와 로그 분리(log/, log.md)만 담는다. 바뀐 게 없으면 undefined.
 * logMd: 이번 단계에서 rotateLog 가 log.md 에 쓴 내용. 이것이 있을 때만 log.md 를 담고, 작업 트리의 log.md 를 다시 읽지 않고
 * 이 내용 그대로 스테이지한다(hash-object + update-index --cacheinfo). 그 뒤 다른 세션이 log.md 에 덧붙였어도 그 덧붙임은
 * 이 커밋에 섞이지 않고 작업 트리에 남아 다음 사이클의 "변경 수집"이 입력으로 본다. logMd 가 없으면 log.md 는 절대 담지 않는다.
 */
export function commitIndexUpdate(p: Pick<WcPaths, 'vaultGit' | 'wiki'>, subject: string, body: string, opts: { logMd?: string } = {}): { commit: string; files: number; paths: string[] } | undefined {
  // 다른 곳에 미리 스테이지된 게 있어도 색인 산출물만 커밋한다: 색인/·log/ 밖의 스테이지는 내리고(작업 트리는 그대로), 나머지만 커밋한다
  const pre = must(p, ['diff', '--cached', '--name-only', '-z']).split('\0').filter(Boolean)
  const stray = pre.filter((f) => !INDEX_DIR_PATHS.some((d) => f === d || f.startsWith(`${d}/`)))
  if (stray.length) must(p, ['reset', '-q', 'HEAD', '--', ...stray.map((f) => `:(literal)${f}`)])
  // 없는 경로를 pathspec 에 주면 git add 가 실패한다. 작업 트리에 있거나 이미 추적 중인 것만 준다
  const specs = INDEX_DIR_PATHS.filter((x) => existsSync(join(p.wiki, x)) || must(p, ['ls-files', '--', x]).trim() !== '')
  if (specs.length) must(p, ['add', '-A', '--', ...specs])
  if (opts.logMd !== undefined) {
    const blob = must(p, ['hash-object', '-w', '--stdin'], opts.logMd).trim()
    must(p, ['update-index', '--add', '--cacheinfo', `100644,${blob},log.md`])
  }
  const staged = must(p, ['diff', '--cached', '--name-only', '-z']).split('\0').filter(Boolean)
  if (staged.length === 0) return undefined
  must(p, ['commit', '-q', '-F', '-'], `${subject}\n\n${body}\n`)
  return { commit: head(p), files: staged.length, paths: staged }
}

export function diffStat(p: Pick<WcPaths, 'vaultGit' | 'wiki'>, base: string, to: string, maxLines = 120): { stat: string; files: string[] } {
  const spec = ['--', '.', ...NO_TRIGGER_PATHSPECS]
  const files = must(p, ['diff', '--name-status', base, to, ...spec]).split('\n').filter(Boolean)
  const lines = must(p, ['diff', '--stat=120', base, to, ...spec]).split('\n')
  const stat = lines.length > maxLines ? [...lines.slice(0, maxLines - 1), `… (${lines.length - maxLines + 1}줄 생략)`, lines[lines.length - 1]!].join('\n') : lines.join('\n')
  return { stat: stat.trim(), files }
}

/** 커밋 base 가 vault 에 있는 커밋인가 */
export function commitExists(p: Pick<WcPaths, 'vaultGit' | 'wiki'>, h: string): boolean {
  return git(p, ['cat-file', '-e', `${h}^{commit}`]).code === 0
}

export function shortHash(h: string | undefined): string {
  return h ? h.slice(0, 7) : '-'
}
