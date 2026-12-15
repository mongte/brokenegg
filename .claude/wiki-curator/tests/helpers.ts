// 테스트 공용: 임시 워크스페이스(가짜 보관함 brokenegg-doc/), claude 스텁, 설정.
// 보관함 모양: 노트는 wiki/ 아래(평평 + wiki/explain-diff/), MOC 는 wiki/인덱스 (MOC).md, 루트에 CLAUDE.md·log.md·raw/.
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import { DEFAULT_CONFIG, type Config } from '../src/config.ts'
import { resolvePaths, type WcPaths } from '../src/paths.ts'
import { git } from '../src/vault.ts'
import { noteFolder } from '../src/wiki-index/build.ts'
import { INDEX_VERSION, type IndexedNote, type WikiIndex } from '../src/wiki-index/types.ts'

export interface Fixture {
  root: string
  p: WcPaths
  stubDir: string
  cfg: Config
  /** 위키 파일 쓰기(상대 경로) */
  write: (rel: string, text: string) => void
  read: (rel: string) => string
  /** 스텁이 다음에 낼 structured output */
  respond: (structured: unknown, extra?: Record<string, unknown>) => void
  /** 스텁이 실행할 셸(워크스페이스에서 돈다). 위키를 고치는 흉내 */
  editScript: (sh: string | null) => void
  rawResponse: (stdout: string, exitCode: number) => void
  claudeCalls: () => string[]
  lastArgs: () => string[]
  lastEnv: () => Record<string, string>
  subjects: () => string[]
  cleanup: () => void
}

const STUB = `#!/bin/bash
D="$(dirname "$0")"
printf '%s\\0' "$@" > "$D/args.bin"
echo "call" >> "$D/calls.log"
env | grep -E '^(BCUR_|GH_|GIT_OPTIONAL)' > "$D/env.txt"
if [ -f "$D/sleep.txt" ]; then sleep "$(cat "$D/sleep.txt")"; fi
if [ -f "$D/edit.sh" ]; then bash "$D/edit.sh" >> "$D/edit.log" 2>&1; fi
cat "$D/response.txt"
exit "$(cat "$D/exit.txt" 2>/dev/null || echo 0)"
`

export const OK_RESULT = {
  summary: '시험: 바꿀 것 없음',
  changes: [] as unknown[],
  proposalsHandled: [] as string[],
  needsHuman: [] as unknown[],
  lintFindings: [] as unknown[],
}

export function makeFixture(over: Partial<Config> = {}): Fixture {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bcur-test-')))
  const stubDir = join(root, 'stub')
  mkdirSync(stubDir, { recursive: true })
  const claudeBin = join(stubDir, 'claude')
  writeFileSync(claudeBin, STUB)
  chmodSync(claudeBin, 0o755)
  const workspace = join(root, 'ws')
  mkdirSync(join(workspace, 'brokenegg-doc', 'wiki'), { recursive: true })
  const p = resolvePaths({ workspace, claudeBin, configFile: join(root, 'config.json') }, {})
  const cfg: Config = { ...DEFAULT_CONFIG, mode: 'preview', timeoutMin: 1, backoffBaseSec: 120, ...over }
  const fx: Fixture = {
    root, p, stubDir, cfg,
    write(rel, text) {
      const f = join(p.wiki, rel)
      mkdirSync(dirname(f), { recursive: true })
      writeFileSync(f, text)
    },
    read: (rel) => readFileSync(join(p.wiki, rel), 'utf8'),
    respond(structured, extra = {}) {
      writeFileSync(join(stubDir, 'response.txt'), JSON.stringify({
        type: 'result', subtype: 'success', is_error: false, session_id: 'sess-1', num_turns: 4, total_cost_usd: 0.0123,
        structured_output: structured, ...extra,
      }))
      writeFileSync(join(stubDir, 'exit.txt'), '0')
    },
    editScript(sh) {
      const f = join(stubDir, 'edit.sh')
      if (sh === null) rmSync(f, { force: true })
      else writeFileSync(f, sh)
    },
    rawResponse(stdout, exitCode) {
      writeFileSync(join(stubDir, 'response.txt'), stdout)
      writeFileSync(join(stubDir, 'exit.txt'), String(exitCode))
    },
    claudeCalls: () => (existsSync(join(stubDir, 'calls.log')) ? readFileSync(join(stubDir, 'calls.log'), 'utf8').split('\n').filter(Boolean) : []),
    lastArgs: () => readFileSync(join(stubDir, 'args.bin'), 'utf8').split('\0').slice(0, -1),
    lastEnv: () => Object.fromEntries(readFileSync(join(stubDir, 'env.txt'), 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])),
    subjects: () => git(p, ['log', '--format=%s']).stdout.split('\n').filter(Boolean),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
  writeFileSync(p.configFile, JSON.stringify(cfg))
  fx.respond(OK_RESULT)
  fx.write('wiki/인덱스 (MOC).md', '---\ntitle: 인덱스\n---\n# MOC\n')
  fx.write('wiki/a.md', '---\ntitle: a\nupdated: 2026-10-01\n---\n본문 a\n')
  fx.write('log.md', '# log\n')
  return fx
}

/** git 이 실제로 쓰는 hidden dir 가 위키에 없는지 */
export function hasDotGit(wiki: string): boolean {
  return existsSync(join(wiki, '.git'))
}

export function sh(cmd: string, cwd?: string): string {
  const r = spawnSync('bash', ['-c', cmd], { cwd, encoding: 'utf8' })
  return (r.stdout ?? '') + (r.stderr ?? '')
}

// ───────────── 색인 시험용: 손으로 만든 WikiIndex ─────────────

export function mkNote(rel: string, over: Partial<IndexedNote> = {}): IndexedNote {
  const folder = noteFolder(rel)
  return {
    title: rel.replace(/^.*\//, '').replace(/\.md$/, ''), folder, type: 'decision', status: 'done', updated: '2026-10-01',
    summary: `${rel} 요약`, aliases: [], keys: [], summaryKeys: [], bodyKeys: [], repos: [], tags: [], headings: [], linksOut: [], linksIn: ['x.md'], brokenLinks: [],
    bytes: 100, lines: 10, mtimeMs: 1, ...over,
  }
}

export function mkIndex(notes: Record<string, Partial<IndexedNote>>): WikiIndex {
  const full: Record<string, IndexedNote> = {}
  for (const [rel, over] of Object.entries(notes)) full[rel] = mkNote(rel, over)
  return { version: INDEX_VERSION, builtAt: '2026-10-15T00:00:00.000Z', wiki: '/w', noteCount: Object.keys(full).length, notes: full, listedOnly: [], postings: {}, pagerank: {} }
}

/** 보관함을 훑어 최소 색인을 만드는 가짜 buildIndex(색인/·log/·raw/ 등은 진짜처럼 제외). frontmatter 의 summary·keys·status·type 만 읽는다 */
export function fakeBuild(o: { wiki: string; out: string; prev?: WikiIndex }): WikiIndex {
  const skipTop = new Set(['색인', 'log', 'raw', 'graphify-out', '.obsidian'])
  const notes: Record<string, Partial<IndexedNote>> = {}
  const walk = (dir: string, rel: string) => {
    for (const name of readdirSync(dir)) {
      const r = rel ? `${rel}/${name}` : name
      const full = join(dir, name)
      if (statSync(full).isDirectory()) { if (!(rel === '' && skipTop.has(name))) walk(full, r); continue }
      if (!name.endsWith('.md') || r === 'log.md' || r === 'CLAUDE.md' || r === 'wiki/인덱스 (MOC).md') continue
      const text = readFileSync(full, 'utf8')
      const summary = /^summary:\s*(.+)$/m.exec(text)?.[1]
      const keys = /^keys:\s*\[(.*)\]$/m.exec(text)?.[1]?.split(',').map((x) => x.trim()).filter(Boolean) ?? []
      const type = /^type:\s*(\S+)/m.exec(text)?.[1]
      notes[r] = { summary, keys, title: name.replace(/\.md$/, ''), status: /^status:\s*(\S+)/m.exec(text)?.[1] ?? 'done', ...(type ? { type } : {}) }
    }
  }
  walk(o.wiki, '')
  return mkIndex(notes)
}
