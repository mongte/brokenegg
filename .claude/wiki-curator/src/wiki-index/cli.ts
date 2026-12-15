#!/usr/bin/env bun
// bwiki — 브로큰에그 위키(brokenegg-doc) 찾기 명령. 출력은 짧게 고정한다(결과 5개, 한 줄 220자, 전체 2KB).
//   find <낱말...> [-n 5] [--file <질문 파일>] [--min-score <점수>] [--min-ratio <최고점 대비 비율>] | related <노트> [-n 8]
//   section <노트> <절 제목> | build [--check] | stats | lint [--all] [--no-sources]
// 공통: --json, --wiki <위키 폴더>, --index <index.json>. 기본 위치는 bcur 와 같다(BCUR_WORKSPACE·BCUR_HOME 이 바꾼다).
// 사용 기록: 찾기 명령(find·related·section)은 호출마다 RT/usage/bwiki-calls.jsonl 에 한 줄 남긴다(나중에 사용 집계를 붙일 자리. v1 은 쌓기만 한다).
//   쓰기 실패는 무시하고 출력·종료 코드에 영향이 없다. BWIKI_NO_LOG=1 이면 남기지 않는다.
import { appendFileSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { CURATOR_ROOT, resolvePaths } from '../paths.ts'
import { maskSecrets } from '../redact.ts'
import { buildIndex, lastBuildStats } from './build.ts'
import { checkStale, loadIndex, readIndexFile } from './load.ts'
import {
  PostingsMissingError, registerIndexDir, find, fitLines, lineItem, related, resolveNote, section,
  type LineItem,
} from './query.ts'
import { formatFinding, lintIndex } from './lint.ts'
import type { PostingsDescriptor } from './tokenize.ts'
import type { WikiIndex } from './types.ts'

const USAGE = `사용: bwiki <명령>
  find <낱말...> [-n 5] [--file <질문 파일>]   질문과 맞는 노트 (질문 낱말이 셸 검사에 걸리면 --file)
       [--min-score <점수>] [--min-ratio <0~1>]  점수·최고점 대비 비율이 모자라는 결과는 뺀다(--json 은 score·ratio·top 을 낸다)
  related <노트 경로 또는 제목> [-n 8]          링크 이웃
  section <노트> <절 제목>                      노트의 한 절만
  build [--check]                               색인 다시 만들기 / 낡았으면 exit 1
  stats                                         노트 수, 색인 크기, 만든 시각, 깨진 링크 수
  lint [--all] [--no-sources]                   결정적 점검(깨진 링크·summary·frontmatter·source 경로 등). 기본은 노트 몫만, --all 은 MOC 크기·생성 페이지 낡음까지
공통: --json  --wiki <보관함 폴더(brokenegg-doc)>  --index <index.json>  --no-build(색인을 다시 만들지 않고 있는 것을 쓴다)`

export interface Io { out: (s: string) => void; err: (s: string) => void }
const stdio: Io = { out: (s) => process.stdout.write(s + '\n'), err: (s) => process.stderr.write(s + '\n') }

interface Parsed { pos: string[]; flags: Map<string, string | true> }
const BOOL_FLAGS = new Set(['--json', '--check', '--help', '-h', '--no-build', '--all', '--no-sources'])
const VALUE_FLAGS = new Set(['-n', '--file', '--wiki', '--index', '--min-score', '--min-ratio'])

function parseArgs(args: string[]): Parsed {
  const pos: string[] = []
  const flags = new Map<string, string | true>()
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--') { pos.push(...args.slice(i + 1)); break }
    if (VALUE_FLAGS.has(a)) { flags.set(a, args[++i] ?? ''); continue }
    const eq = /^(--[a-z-]+)=(.*)$/.exec(a)
    if (eq && VALUE_FLAGS.has(eq[1]!)) { flags.set(eq[1]!, eq[2]!); continue }
    if (BOOL_FLAGS.has(a)) { flags.set(a, true); continue }
    pos.push(a)
  }
  return { pos, flags }
}

function intFlag(p: Parsed, name: string, dflt: number): number {
  const v = p.flags.get(name)
  if (typeof v !== 'string') return dflt
  const n = Number.parseInt(v, 10)
  return Number.isFinite(n) && n > 0 ? Math.min(n, 50) : dflt
}

function dirBytes(dir: string): number {
  let sum = 0
  try { for (const f of readdirSync(dir)) sum += statSync(join(dir, f)).size } catch { /* 없으면 0 */ }
  return sum
}

/** score·ratio(최고점 대비)는 find 의 --json 에서 훅의 문턱 판단에 쓴다. top 은 이번 결과 중 최고점 */
function printItems(io: Io, json: boolean, index: WikiIndex, items: LineItem[], top?: number): void {
  const fit = fitLines(items)
  if (json) {
    const r3 = (x: number): number => Math.round(x * 1000) / 1000
    io.out(JSON.stringify({
      results: fit.items.map((it) => ({
        path: `${it.path}.md`, text: it.text, meta: it.meta,
        ...(it.mark ? { mark: it.mark } : {}),
        ...(it.score !== undefined ? { score: r3(it.score) } : {}),
        ...(it.score !== undefined && top !== undefined ? { ratio: top > 0 ? r3(it.score / top) : 0 } : {}),
      })),
      ...(top !== undefined ? { top: r3(top) } : {}),
      more: fit.more,
    }))
  } else io.out(fit.text)
  void index
}

/** 사용 기록 한 줄에 담는 호출 결과 */
interface CallRec { query: string; results: string[]; top: number | null; fromFile?: boolean }

/** 비밀 모양 토큰을 가린다(사용 기록에 비밀이 남지 않게). 규칙은 공용 모듈 redact.ts 하나다 */
export const redactQuery = maskSecrets

function numFlag(p: Parsed, name: string): number | undefined {
  const v = p.flags.get(name)
  if (typeof v !== 'string' || v.trim() === '') return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

/** bin/bwiki 는 고정 폴더(CURATOR_ROOT)로 cd 한 뒤 실행하므로 부른 쪽 폴더는 bash 가 내보낸 OLDPWD 에 있다 */
function callerCwd(env: NodeJS.ProcessEnv): string {
  const here = process.cwd()
  if (env.BWIKI_CALLER_CWD) return env.BWIKI_CALLER_CWD
  return here === CURATOR_ROOT && env.OLDPWD ? env.OLDPWD : here
}

const LOGGED = new Set(['find', 'related', 'section'])

/** RT/usage/bwiki-calls.jsonl 에 한 줄. 어떤 실패도 삼킨다 */
function logCall(env: NodeJS.ProcessEnv, cmd: string, rec: CallRec, ms: number, n: number): void {
  try {
    if (env.BWIKI_NO_LOG === '1') return
    const dir = join(resolvePaths({}, env).home, 'usage')
    mkdirSync(dir, { recursive: true })
    const session = env.CLAUDE_SESSION_ID || env.CLAUDE_CODE_SESSION_ID || undefined
    const line = JSON.stringify({
      ts: new Date().toISOString(), cmd, query: rec.fromFile ? '(--file)' : Array.from(redactQuery(rec.query)).slice(0, 200).join(''), n,
      results: rec.results.slice(0, 50), top: rec.top, ms, cwd: callerCwd(env), ...(session ? { session } : {}),
    })
    appendFileSync(join(dir, 'bwiki-calls.jsonl'), line + '\n')
  } catch { /* 기록 실패는 찾기에 영향을 주지 않는다 */ }
}

/** 테스트에서 직접 부를 수 있게 분리한 실행기. exit code 를 돌려준다. 찾기 명령은 사용 기록을 남긴다 */
export function run(argv: string[], env: NodeJS.ProcessEnv = process.env, io: Io = stdio): number {
  const t0 = performance.now()
  const rec: CallRec = { query: '', results: [], top: null }
  const code = dispatch(argv, env, io, rec)
  const cmd = argv[0]
  if (cmd && LOGGED.has(cmd)) logCall(env, cmd, rec, Math.round(performance.now() - t0), rec.results.length)
  return code
}

function dispatch(argv: string[], env: NodeJS.ProcessEnv, io: Io, rec: CallRec): number {
  const [cmd, ...rest] = argv
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') { io.out(USAGE); return cmd ? 0 : 2 }
  const p = parseArgs(rest)
  const json = p.flags.has('--json')
  const paths = resolvePaths({}, env)
  const wiki = resolve(typeof p.flags.get('--wiki') === 'string' ? (p.flags.get('--wiki') as string) : paths.wiki)
  const out = resolve(typeof p.flags.get('--index') === 'string' ? (p.flags.get('--index') as string) : join(paths.home, 'index', 'index.json'))

  const noBuild = p.flags.has('--no-build')
  const withIndex = <T>(f: (idx: WikiIndex) => T): T => {
    if (noBuild) {
      // 색인이 없으면 만들지 않고 실패한다(낡았어도 있는 걸 쓴다). 다시 만드는 일은 bcur 가 한다
      const idx = readIndexFile(out)
      if (!idx) throw new Error('색인이 없다(--no-build)')
      registerIndexDir(idx, resolve(out, '..'))
      return f(idx)
    }
    try {
      return f(loadIndex({ wiki, out }))
    } catch (e) {
      if (e instanceof PostingsMissingError) return f(loadIndex({ wiki, out, rebuild: true }))
      throw e
    }
  }

  try {
    switch (cmd) {
      case 'find': {
        let q = p.pos.join(' ')
        const file = p.flags.get('--file')
        if (typeof file === 'string' && file !== '') { q = [q, readFileSync(file, 'utf8')].filter(Boolean).join(' '); rec.fromFile = true }
        if (q.trim() === '') { io.err('bwiki find: 찾을 낱말이 없다'); return 2 }
        const n = intFlag(p, '-n', 5)
        const minScore = numFlag(p, '--min-score')
        const minRatio = numFlag(p, '--min-ratio')
        rec.query = q
        return withIndex((idx) => {
          let hits = find(idx, q, { n })
          // 문턱: 점수와 최고점 대비 비율. 최고점은 문턱을 적용하기 전 결과 중의 최고점이다
          const top = hits.reduce((m, h) => Math.max(m, h.score), 0)
          if (minScore !== undefined || minRatio !== undefined) {
            hits = hits.filter((h) => (minScore === undefined || h.score >= minScore) && (minRatio === undefined || (top > 0 && h.score / top >= minRatio)))
          }
          rec.top = hits.length ? Math.round(top * 1000) / 1000 : null
          if (hits.length === 0) { io.out(json ? JSON.stringify({ results: [], top: Math.round(top * 1000) / 1000, more: 0 }) : '결과 없음'); return 0 }
          rec.results = hits.map((h) => h.path)
          const now = Date.now()
          printItems(io, json, idx, hits.map((h) => lineItem(idx, h.path, now, { score: h.score })).map((it, i) => {
            if (!hits[i]!.parentOf) return it
            return { ...it, meta: ['상위', it.meta].filter(Boolean).join('·') }
          }), top)
          return 0
        })
      }
      case 'related': {
        const ref = p.pos.join(' ').trim()
        if (!ref) { io.err('bwiki related: 노트 경로나 제목을 준다'); return 2 }
        const n = intFlag(p, '-n', 8)
        rec.query = ref
        return withIndex((idx) => {
          const r = resolveNote(idx, ref)
          if (!r.path) {
            io.err(r.candidates.length ? `bwiki related: 노트를 하나로 못 정했다: ${r.candidates.map((c) => c.replace(/\.md$/, '')).join(' · ')}` : `bwiki related: 노트가 없다: ${ref}`)
            return 1
          }
          const hits = related(idx, r.path, n)
          rec.results = hits.map((h) => h.path)
          if (hits.length === 0) { io.out(json ? JSON.stringify({ results: [], more: 0 }) : '이웃 없음'); return 0 }
          const now = Date.now()
          const mark = { out: '→', in: '←', both: '↔' } as const
          printItems(io, json, idx, hits.map((h) => lineItem(idx, h.path, now, { mark: mark[h.dir], score: h.score })))
          return 0
        })
      }
      case 'section': {
        const [ref, ...hw] = p.pos
        const heading = hw.join(' ').trim()
        if (!ref || !heading) { io.err('bwiki section: <노트> <절 제목> 을 준다'); return 2 }
        rec.query = `${ref} ${heading}`
        return withIndex((idx) => {
          const r = resolveNote(idx, ref)
          if (!r.path) {
            io.err(r.candidates.length ? `bwiki section: 노트를 하나로 못 정했다: ${r.candidates.map((c) => c.replace(/\.md$/, '')).join(' · ')}` : `bwiki section: 노트가 없다: ${ref}`)
            return 1
          }
          rec.results = [r.path]
          const sec = section(idx, r.path, heading)
          if (!sec) {
            const names = Object.keys(idx.notes[r.path]!.sections ?? {})
            io.err(`bwiki section: 절이 없다: ${heading}. 있는 절: ${names.slice(0, 15).join(' · ') || '(없음)'}`)
            return 1
          }
          io.out(json ? JSON.stringify(sec) : sec.text)
          return 0
        })
      }
      case 'build': {
        if (p.flags.has('--check')) {
          const idx = readIndexFile(out)
          const st = checkStale(wiki, out, idx)
          if (st.stale) { io.out(`낡음: ${st.reason}`); return 1 }
          io.out(`최신: 노트 ${idx!.noteCount}개`)
          return 0
        }
        const t0 = performance.now()
        const idx = buildIndex({ wiki, out })
        const s = lastBuildStats()
        const ms = Math.round(performance.now() - t0)
        io.out(`색인 갱신: 노트 ${idx.noteCount}개${s ? ` (읽음 ${s.parsed} · 재사용 ${s.reused} · 삭제 ${s.removed})` : ''}, ${ms}ms`)
        return 0
      }
      case 'stats': {
        return withIndex((idx) => {
          const broken = Object.values(idx.notes).reduce((a, n) => a + n.brokenLinks.length, 0)
          const d = idx.postings as PostingsDescriptor
          const fileBytes = statSync(out).size
          const postBytes = dirBytes(join(resolve(out, '..'), d.dir))
          if (json) { io.out(JSON.stringify({ notes: idx.noteCount, builtAt: idx.builtAt, brokenLinks: broken, indexBytes: fileBytes, postingsBytes: postBytes, listedOnly: idx.listedOnly.length })); return 0 }
          io.out(`노트 ${idx.noteCount}개 · 만든 시각 ${idx.builtAt} · 깨진 링크 ${broken}개 · 색인 ${(fileBytes / 1024).toFixed(0)}KB + 역색인 ${(postBytes / 1024).toFixed(0)}KB`)
          return 0
        })
      }
      case 'lint': {
        return withIndex((idx) => {
          const findings = lintIndex(idx, { wiki, workspace: paths.workspace, sources: !p.flags.has('--no-sources'), ...(p.flags.has('--all') ? {} : { paths: Object.keys(idx.notes) }) })
          if (json) { io.out(JSON.stringify({ findings })); return findings.length ? 1 : 0 }
          if (findings.length === 0) { io.out('발견 없음'); return 0 }
          const byRule = new Map<string, number>()
          for (const f of findings) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1)
          io.out(findings.map(formatFinding).join('\n'))
          io.out(`발견 ${findings.length}개: ${[...byRule].map(([r, c]) => `${r} ${c}`).join(', ')}`)
          return 1
        })
      }
      default:
        io.err(`bwiki: 모르는 명령: ${cmd}\n${USAGE}`)
        return 2
    }
  } catch (e) {
    io.err(`bwiki: ${(e as Error).message}`)
    return 2
  }
}

if (import.meta.main) process.exit(run(process.argv.slice(2)))
