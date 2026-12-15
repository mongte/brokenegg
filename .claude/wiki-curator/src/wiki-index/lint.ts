// 결정적 점검(LLM 없음). 색인(WikiIndex)을 받아 규칙 위반을 찾는다.
// 쓰는 곳: bcur 사이클(바뀐 노트 몫만 정리 에이전트 프롬프트에 싣는다), bwiki 점검.
// pinta 판에서 뺀 규칙: progress(진행 문장), before-work-size(레포 노트 절 크기), example-missing(본보기 경로), incident-rule(사고 노트 rule).
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { MOC_FILE } from './build.ts'
import { bodyOf, isGeneralNote, listGenerated, renderPages } from './pages.ts'
import type { IndexedNote, WikiIndex } from './types.ts'

export { MOC_FILE }

export type LintRule = 'broken-link' | 'no-summary' | 'too-long' | 'moc-size' | 'stale-pages' | 'orphan' | 'frontmatter' | 'source-missing' | 'yaml-parse'

export interface Finding {
  /** 보관함(brokenegg-doc) 기준 상대 경로(전역 항목은 그 대상 파일) */
  path: string
  rule: LintRule
  message: string
}

export const MOC_MAX_BYTES = 12 * 1024
export const NOTE_MAX_LINES = 200
export const REQUIRED_FIELDS = ['title', 'type', 'status', 'tags', 'updated'] as const

export type GitRunner = (dir: string, args: string[]) => { code: number; stdout: string }

export interface LintOpts {
  /** 보관함 작업 트리(brokenegg-doc. MOC 크기, 생성 페이지, frontmatter, raw/ 확인에 쓴다) */
  wiki: string
  /** 워크스페이스(brokenegg 레포 루트). source 의 코드 경로를 푼다. sources 점검에만 필요 */
  workspace?: string
  /** 있으면 이 노트들 몫의 점검만 한다(전역 점검 moc-size·stale-pages 는 건너뛴다) */
  paths?: string[]
  /** `source:` 의 코드 경로(apps/·packages/·workers/·supabase/)가 있는지, raw/ 경로가 있는지 본다(로컬 git 만, 네트워크 없음) */
  sources?: boolean
  /** 테스트용: git 실행기 바꿔 끼우기 */
  git?: GitRunner
  /** 오늘(YYYY-MM-DD). stale-pages 판정에는 쓰이지 않지만 renderPages 에 넘긴다 */
  today?: string
  /** source 점검 상한(기본 200) */
  maxSourceChecks?: number
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

// ───────────── frontmatter ─────────────

/** 파일 맨 위 frontmatter 의 최상위 키 목록. frontmatter 가 없으면 undefined */
export function frontmatterKeys(text: string): string[] | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
  if (!m) return undefined
  const keys: string[] = []
  for (const line of m[1]!.split(/\r?\n/)) {
    const k = /^([A-Za-z_][\w-]*):/.exec(line)
    if (k) keys.push(k[1]!)
  }
  return keys
}

/** frontmatter 전체를 Bun.YAML 로 읽어 본다. 읽히면 undefined, 못 읽으면 오류 첫 줄. frontmatter 가 없으면 undefined(그건 frontmatter 규칙이 말한다) */
export function frontmatterYamlError(text: string): string | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
  if (!m) return undefined
  try { Bun.YAML.parse(m[1]!); return undefined } catch (e) {
    return String((e as Error).message ?? e).split('\n')[0]!.slice(0, 80)
  }
}

// ───────────── source 점검 ─────────────

/** 코드 경로로 보는 맨 앞 폴더(워크스페이스 기준) */
export const CODE_ROOTS = ['apps', 'packages', 'workers', 'supabase']

export interface SourceRef { kind: 'code' | 'raw'; path: string }

/**
 * `source:` 원문에서 경로를 뽑는다: `apps/…`·`packages/…`·`workers/…`·`supabase/…`(워크스페이스 기준 코드), `raw/…`(보관함 원본).
 * 색인은 목록 값을 ", " 로 이어 둔다. 그래서 먼저 `,`·`;`·` · `·` + `·` — ` 로 항목을 나눈다.
 * 항목 전체가 경로 모양이면 항목 전체를 경로로 본다(raw 원본 이름에는 빈칸·괄호가 있다: `raw/서비스 기획서 (정리본).md`).
 * 아니면 항목 안의 빈칸으로 나뉜 경로 토큰만 본다(`commit 3c91cc4 … apps/x/y.ts` 같은 글). 앞의 `./`·`../`·`brokenegg-doc/` 는 떼고,
 * 줄 번호(`:12`)·앵커(`#…`)·끝 구두점을 뗀다. 와일드카드·자리표시자·`..` 가 든 것, 경로 모양이 아닌 글은 건너뛴다.
 */
export function sourceRefs(source: string): SourceRef[] {
  const out: SourceRef[] = []
  const seen = new Set<string>()
  const roots = [...CODE_ROOTS, 'raw']
  const rootRe = new RegExp(`^(?:${roots.join('|')})/`)
  const tokenRe = new RegExp(String.raw`(?:^|\s)\(?((?:\.\.?\/)*(?:brokenegg-doc\/)?(?:${roots.join('|')})\/\S+)`, 'g')
  const strip = (x: string): string => x.trim().replace(/^["'`]+|["'`]+$/g, '').replace(/^(?:\.\.?\/)+/, '').replace(/^brokenegg-doc\//, '')
  const push = (raw: string): void => {
    let p = strip(raw).replace(/#.*$/, '').replace(/:\d+(-\d+)?$/, '').replace(/[.:,;)]+$/, (m) => (m.startsWith(')') ? m : '')).replace(/\/+$/, '')
    // 괄호 짝이 안 맞는 끝 괄호(글 속 "(… apps/x.ts)")는 뗀다
    while (p.endsWith(')') && (p.match(/\(/g)?.length ?? 0) < (p.match(/\)/g)?.length ?? 0)) p = p.slice(0, -1)
    if (!p || !rootRe.test(p) || p.split('/').includes('..') || /[*?{}<>|]/.test(p)) return
    const kind: SourceRef['kind'] = p.startsWith('raw/') ? 'raw' : 'code'
    const k = `${kind}\0${p}`
    if (seen.has(k)) return
    seen.add(k)
    out.push({ kind, path: p })
  }
  for (const item of source.split(/\s*[,;]\s+|\s*;\s*|\s+[·+—]\s+/)) {
    const it = strip(item)
    if (!it) continue
    if (rootRe.test(it)) { push(it); continue }
    let m: RegExpExecArray | null
    tokenRe.lastIndex = 0
    while ((m = tokenRe.exec(it))) push(m[1]!)
  }
  return out
}

function defaultGit(dir: string, args: string[]): { code: number; stdout: string } {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env, timeout: 15_000 })
  return { code: r.status ?? -1, stdout: r.stdout ?? '' }
}

/** 원격 기본 브랜치(origin/main 먼저, 없으면 origin/develop). 모르면 null */
function remoteBase(ws: string, git: GitRunner): string | null {
  for (const b of ['main', 'develop', 'master']) {
    if (git(ws, ['rev-parse', '--verify', '-q', `origin/${b}`]).code === 0) return `origin/${b}`
  }
  return null
}

function sourceFindings(index: WikiIndex, targets: string[], o: LintOpts): Finding[] {
  const ws = o.workspace
  const git = o.git ?? defaultGit
  let ref: string | null | undefined
  const found: Finding[] = []
  let budget = o.maxSourceChecks ?? 200
  for (const rel of targets) {
    const n = index.notes[rel]
    if (!n?.source) continue
    for (const r of sourceRefs(n.source)) {
      if (budget-- <= 0) return found
      if (r.kind === 'raw') {
        // raw/ 는 보관함 원본 폴더다(메인 레포에서 추적하지 않는다)
        if (!existsSync(join(o.wiki, r.path))) found.push({ path: rel, rule: 'source-missing', message: `source 의 ${r.path} 가 보관함 raw/ 에 없다(옮겨졌거나 이름이 바뀌었을 수 있다)` })
        continue
      }
      if (!ws) continue
      if (existsSync(join(ws, r.path))) continue // 작업 트리에 있으면 통과
      if (ref === undefined) ref = remoteBase(ws, git)
      if (ref && git(ws, ['cat-file', '-e', `${ref}:${r.path}`]).code === 0) continue
      found.push({ path: rel, rule: 'source-missing', message: `source 의 ${r.path} 가 작업 트리${ref ? `와 ${ref}` : ''}에 없다(옮겨졌거나 지워졌을 수 있다)` })
    }
  }
  return found
}

// ───────────── 본 함수 ─────────────

export function lintIndex(index: WikiIndex, o: LintOpts): Finding[] {
  const all = !o.paths
  const scope = all ? Object.keys(index.notes).sort(cmp) : o.paths!.map((p) => p.normalize('NFC')).filter((p) => index.notes[p]).sort(cmp)
  const found: Finding[] = []

  for (const rel of scope) {
    const n: IndexedNote = index.notes[rel]!
    // 색인은 깨진 링크를 `[[대상]]` 모양으로 담는다(build.ts). 이미 괄호가 있으면 다시 감싸지 않는다
    for (const b of n.brokenLinks) found.push({ path: rel, rule: 'broken-link', message: `깨진 위키링크 ${b.startsWith('[[') ? b : `[[${b}]]`}` })
    if (!isGeneralNote(rel, n)) continue // wiki/explain-diff/ 는 explain-diff 스킬 양식이다. 링크만 본다
    if (!n.summary || !n.summary.trim()) found.push({ path: rel, rule: 'no-summary', message: 'frontmatter summary 가 없다(이 노트가 답하는 것 + 찾는 말, 150자 안팎 한 줄)' })
    if (n.lines > NOTE_MAX_LINES) found.push({ path: rel, rule: 'too-long', message: `${n.lines}줄이다(상한 ${NOTE_MAX_LINES}줄). 허브 + 하위 노트로 나눈다` })
    if (n.linksIn.length === 0) found.push({ path: rel, rule: 'orphan', message: '다른 노트에서 들어오는 링크가 없다(관련 절에 넣을 노트를 찾는다)' })
    let text: string | undefined
    try { text = readFileSync(join(o.wiki, rel), 'utf8') } catch { text = undefined }
    if (text !== undefined) {
      const yamlErr = frontmatterYamlError(text)
      if (yamlErr) found.push({ path: rel, rule: 'yaml-parse', message: `frontmatter 를 YAML 로 읽지 못한다(${yamlErr}). 값에 ': ' 나 '#' 이 있으면 큰따옴표로 감싼다` })
      const keys = frontmatterKeys(text)
      const missing = keys === undefined ? [...REQUIRED_FIELDS] : REQUIRED_FIELDS.filter((f) => !keys.includes(f))
      if (missing.length) found.push({ path: rel, rule: 'frontmatter', message: keys === undefined ? 'frontmatter 가 없다' : `frontmatter 필수 필드가 없다: ${missing.join(', ')}` })
    }
  }

  if (o.sources) found.push(...sourceFindings(index, scope, o))

  if (all) {
    const moc = join(o.wiki, MOC_FILE)
    try {
      const size = statSync(moc).size
      if (size > MOC_MAX_BYTES) found.push({ path: MOC_FILE, rule: 'moc-size', message: `${(size / 1024).toFixed(1)}KB 다(상한 ${MOC_MAX_BYTES / 1024}KB). 노트 목록은 색인/ 생성 페이지에 맡기고 손 관리 절만 남긴다` })
    } catch { /* MOC 가 없으면 크기 점검은 건너뛴다 */ }

    const want = renderPages(index, { wiki: o.wiki, today: o.today })
    for (const [rel, content] of [...want].sort((a, b) => cmp(a[0], b[0]))) {
      let cur: string | undefined
      try { cur = readFileSync(join(o.wiki, rel), 'utf8') } catch { cur = undefined }
      if (cur === undefined) found.push({ path: rel, rule: 'stale-pages', message: '생성 페이지가 없다(색인을 다시 만든다)' })
      else if (bodyOf(cur) !== bodyOf(content)) found.push({ path: rel, rule: 'stale-pages', message: '생성 페이지가 낡았다(색인과 내용이 다르다)' })
    }
    for (const rel of listGenerated(o.wiki)) {
      if (!want.has(rel)) found.push({ path: rel, rule: 'stale-pages', message: '더 이상 만들지 않는 생성 페이지가 남아 있다' })
    }
  }

  return found.sort((a, b) => cmp(a.path, b.path) || cmp(a.rule, b.rule) || cmp(a.message, b.message))
}

export function formatFinding(f: Finding): string {
  return `${f.path} — [${f.rule}] ${f.message}`
}
