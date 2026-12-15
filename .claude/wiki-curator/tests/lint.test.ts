// 결정적 점검(LLM 없음). 보관함 모양: 노트는 wiki/ 아래, MOC 는 wiki/인덱스 (MOC).md, 생성 페이지는 색인/.
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { frontmatterKeys, lintIndex, MOC_FILE, MOC_MAX_BYTES, sourceRefs, formatFinding, REQUIRED_FIELDS } from '../src/wiki-index/lint.ts'
import { renderPages, writePages } from '../src/wiki-index/pages.ts'
import { mkIndex } from './helpers.ts'

const dirs: string[] = []
const tmp = (): string => { const d = realpathSync(mkdtempSync(join(tmpdir(), 'bcur-lint-'))); dirs.push(d); return d }
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })

const FM = '---\ntitle: t\ntype: decision\nstatus: done\ntags: []\nupdated: 2026-10-01\n---\n본문\n'
function wikiWith(files: Record<string, string>): string {
  const w = tmp()
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(w, rel)), { recursive: true })
    writeFileSync(join(w, rel), text)
  }
  return w
}
const rules = (fs: { rule: string }[]) => fs.map((f) => f.rule).sort()

describe('노트별 점검', () => {
  test('필수 필드는 title·type·status·tags·updated(created 는 선택)', () => {
    expect([...REQUIRED_FIELDS]).toEqual(['title', 'type', 'status', 'tags', 'updated'])
  })
  test('깨진 링크, summary 없음, 200줄 초과, 들어오는 링크 0, frontmatter 필드 없음', () => {
    const wiki = wikiWith({ 'wiki/a.md': FM, 'wiki/b.md': '---\ntitle: b\ntype: decision\n---\n본문\n', 'wiki/c.md': '본문만\n' })
    const idx = mkIndex({
      'wiki/a.md': { summary: 's', brokenLinks: ['없는 노트'] },
      'wiki/b.md': { summary: undefined, lines: 240, linksIn: [] },
      'wiki/c.md': { summary: ' ' },
    })
    const f = lintIndex(idx, { wiki, today: '2026-10-15' }).filter((x) => x.rule !== 'stale-pages')
    expect(f.filter((x) => x.path === 'wiki/a.md').map((x) => x.rule)).toEqual(['broken-link'])
    expect(f.find((x) => x.rule === 'broken-link')!.message).toBe('깨진 위키링크 [[없는 노트]]')
    // 진짜 색인은 `[[대상]]` 모양으로 담는다: 두 번 감싸지 않는다
    expect(lintIndex(mkIndex({ 'wiki/a.md': { summary: 's', brokenLinks: ['[[x]]'] } }), { wiki, paths: ['wiki/a.md'] })[0]!.message).toBe('깨진 위키링크 [[x]]')
    expect(rules(f.filter((x) => x.path === 'wiki/b.md'))).toEqual(['frontmatter', 'no-summary', 'orphan', 'too-long'])
    expect(f.find((x) => x.path === 'wiki/b.md' && x.rule === 'frontmatter')!.message).toBe('frontmatter 필수 필드가 없다: status, tags, updated')
    expect(f.find((x) => x.path === 'wiki/c.md' && x.rule === 'frontmatter')!.message).toBe('frontmatter 가 없다')
    expect(rules(f.filter((x) => x.path === 'wiki/c.md'))).toEqual(['frontmatter', 'no-summary'])
  })
  test('wiki/explain-diff/ 노트는 링크만 본다(explain-diff 스킬 양식)', () => {
    const wiki = wikiWith({})
    const idx = mkIndex({
      'wiki/explain-diff/설명.md': { summary: undefined, lines: 999, linksIn: [], brokenLinks: ['x'] },
      'wiki/explain-diff/둘.md': { summary: undefined, linksIn: [] },
    })
    expect(lintIndex(idx, { wiki }).filter((x) => x.rule !== 'stale-pages').map((x) => [x.path, x.rule])).toEqual([['wiki/explain-diff/설명.md', 'broken-link']])
  })
  test('paths 를 주면 그 노트 몫만, 전역 점검(MOC·생성 페이지)은 건너뛴다', () => {
    const wiki = wikiWith({ [MOC_FILE]: 'x'.repeat(MOC_MAX_BYTES + 1), 'wiki/a.md': FM, 'wiki/b.md': FM })
    const idx = mkIndex({ 'wiki/a.md': { summary: undefined }, 'wiki/b.md': { summary: undefined } })
    const f = lintIndex(idx, { wiki, paths: ['wiki/a.md', '없는/노트.md'] })
    expect(f.map((x) => x.path)).toEqual(['wiki/a.md'])
    expect(f[0]!.rule).toBe('no-summary')
  })
  test('NFD 경로로 물어도 같은 노트로 본다', () => {
    const wiki = wikiWith({})
    const idx = mkIndex({ 'wiki/회사 개요.md': { summary: undefined } })
    expect(lintIndex(idx, { wiki, paths: ['wiki/회사 개요.md'.normalize('NFD')] }).map((x) => x.rule)).toContain('no-summary')
  })
  test('formatFinding', () => {
    expect(formatFinding({ path: 'wiki/a.md', rule: 'orphan', message: 'm' })).toBe('wiki/a.md — [orphan] m')
  })
})

describe('YAML 점검', () => {
  test('따옴표 없는 ": " 가 있어 Bun.YAML 이 못 읽는 frontmatter 만 잡는다', () => {
    const bad = FM.replace('updated: 2026-10-01', 'updated: 2026-10-01\nsummary: 하나: 둘: 셋')
    const wiki = wikiWith({ 'wiki/bad.md': bad, 'wiki/ok.md': FM.replace('title: t', 'summary: "하나: 둘"\ntitle: t') })
    const idx = mkIndex({ 'wiki/bad.md': { summary: 's' }, 'wiki/ok.md': { summary: 's' } })
    const f = lintIndex(idx, { wiki }).filter((x) => x.rule === 'yaml-parse')
    expect(f.map((x) => x.path)).toEqual(['wiki/bad.md'])
    expect(f[0]!.message).toContain('큰따옴표')
  })
})

describe('전역 점검', () => {
  test('MOC(wiki/인덱스 (MOC).md) 12KB 초과', () => {
    expect(MOC_FILE).toBe('wiki/인덱스 (MOC).md')
    const idx = mkIndex({})
    const small = wikiWith({ [MOC_FILE]: 'x'.repeat(MOC_MAX_BYTES) })
    expect(lintIndex(idx, { wiki: small }).some((x) => x.rule === 'moc-size')).toBe(false)
    const big = wikiWith({ [MOC_FILE]: 'x'.repeat(MOC_MAX_BYTES + 1) })
    const f = lintIndex(idx, { wiki: big }).find((x) => x.rule === 'moc-size')!
    expect(f.path).toBe(MOC_FILE)
    expect(f.message).toContain('12.0KB')
  })
  test('생성 페이지: 없음 → 있음 → 색인이 바뀌면 낡음 → 더 안 만드는 페이지', () => {
    const wiki = wikiWith({})
    const idx = mkIndex({ 'wiki/a.md': { summary: 's' }, 'wiki/explain-diff/z.md': { summary: 'z', type: 'task' } })
    const stale = (i = idx) => lintIndex(i, { wiki, today: '2026-10-15' }).filter((x) => x.rule === 'stale-pages')
    expect(stale().map((x) => x.path)).toEqual(['색인/explain-diff.md', '색인/종류별.md'])
    expect(stale()[0]!.message).toContain('없다')
    writePages(wiki, renderPages(idx, { wiki, today: '2026-10-15' }))
    expect(stale()).toEqual([])
    const idx2 = mkIndex({ 'wiki/a.md': { summary: '바뀐 요약' } })
    expect(stale(idx2).map((x) => [x.path, x.message.includes('낡았다') ? '낡음' : x.message.includes('더 이상') ? '남음' : '?'])).toEqual([
      ['색인/explain-diff.md', '남음'], ['색인/종류별.md', '낡음'],
    ])
  })
  test('생성 페이지 날짜(updated)만 다른 것은 낡았다고 하지 않는다', () => {
    const wiki = wikiWith({})
    const idx = mkIndex({ 'wiki/a.md': { summary: 's' } })
    writePages(wiki, renderPages(idx, { wiki, today: '2026-01-01' }))
    expect(lintIndex(idx, { wiki, today: '2026-10-15' }).filter((x) => x.rule === 'stale-pages')).toEqual([])
  })
})

describe('source 점검', () => {
  test('sourceRefs: 코드 경로(apps/·packages/·workers/·supabase/)와 raw/ 경로만, 줄 번호·앵커·끝 구두점은 뗀다', () => {
    expect(sourceRefs('apps/brokenegg-app/src/a.ts:12, workers/godot-viewer/wrangler.toml#r2., ../supabase/migrations/, apps/x/*.ts, raw/서비스 기획서 (정리본).md')).toEqual([
      { kind: 'code', path: 'apps/brokenegg-app/src/a.ts' }, { kind: 'code', path: 'workers/godot-viewer/wrangler.toml' },
      { kind: 'code', path: 'supabase/migrations' }, { kind: 'raw', path: 'raw/서비스 기획서 (정리본).md' },
    ])
    // 색인이 목록 값을 ", " 로 이은 모양(대괄호 든 Next.js 경로 포함)
    expect(sourceRefs('workers/godot-viewer/wrangler.toml, apps/brokenegg-app/src/app/[locale]/viewer/[id]/page.tsx')).toEqual([
      { kind: 'code', path: 'workers/godot-viewer/wrangler.toml' }, { kind: 'code', path: 'apps/brokenegg-app/src/app/[locale]/viewer/[id]/page.tsx' },
    ])
    // 글 속 경로: 경로 토큰만 뽑고, 루트가 아닌 상대 경로(features/…, shared/…)는 건너뛴다
    expect(sourceRefs('아키텍처 학습 세션 + Production env 점검 + apps/brokenegg-app/src/app/[locale]/viewer/[id]/page.tsx · features/admin-upload · shared/api/r2.ts · workers/godot-viewer')).toEqual([
      { kind: 'code', path: 'apps/brokenegg-app/src/app/[locale]/viewer/[id]/page.tsx' }, { kind: 'code', path: 'workers/godot-viewer' },
    ])
    expect(sourceRefs('brokenegg-doc/raw/소개.md · 2026-11 회의')).toEqual([{ kind: 'raw', path: 'raw/소개.md' }])
    expect(sourceRefs('대표 인터뷰(apps/web/src/a.ts)')).toEqual([])
    expect(sourceRefs('설명 (apps/web/src/a.ts)')).toEqual([{ kind: 'code', path: 'apps/web/src/a.ts' }])
    // 경로 모양이 아닌 글은 무시한다
    expect(sourceRefs('PR #12, 대표 인터뷰(2026-10), src/a.ts, docs/x.md, commit 3c91cc4 (main) — feat: 관리자 R2 스토어 목록')).toEqual([])
  })
  test('raw/ 는 보관함 raw/ 에 있으면 통과, 없으면 발견', () => {
    const wiki = wikiWith({ 'raw/서비스 기획서.md': '원본', 'wiki/a.md': FM })
    const idx = mkIndex({ 'wiki/a.md': { summary: 's', source: 'raw/서비스 기획서.md, raw/없는 원본.md' } })
    const f = lintIndex(idx, { wiki, sources: true, paths: ['wiki/a.md'] })
    expect(f.filter((x) => x.rule === 'source-missing').map((x) => x.message)).toEqual(['source 의 raw/없는 원본.md 가 보관함 raw/ 에 없다(옮겨졌거나 이름이 바뀌었을 수 있다)'])
  })
  test('가짜 git: 작업 트리에 있으면 git 을 부르지 않고, 없으면 origin/main 에서 찾는다. 원격 브랜치는 한 번만 찾는다', () => {
    const ws = tmp()
    mkdirSync(join(ws, 'apps/web/src'), { recursive: true })
    writeFileSync(join(ws, 'apps/web/src/있다.ts'), 'x')
    const calls: string[] = []
    const git = (_dir: string, args: string[]) => {
      calls.push(args.join(' '))
      if (args[0] === 'rev-parse') return { code: args[3] === 'origin/main' ? 0 : 1, stdout: '' }
      return { code: args[2] === 'origin/main:apps/web/src/원격에만.ts' ? 0 : 1, stdout: '' }
    }
    const idx = mkIndex({ 'wiki/a.md': { summary: 's', source: 'apps/web/src/있다.ts:3, apps/web/src/원격에만.ts, apps/web/src/없다.ts' } })
    const f = lintIndex(idx, { wiki: ws, workspace: ws, sources: true, paths: ['wiki/a.md'], git })
    expect(f.filter((x) => x.rule === 'source-missing').map((x) => x.message)).toEqual(['source 의 apps/web/src/없다.ts 가 작업 트리와 origin/main에 없다(옮겨졌거나 지워졌을 수 있다)'])
    expect(calls.filter((c) => c.startsWith('rev-parse')).length).toBe(1)
    expect(calls.some((c) => c.includes('있다.ts'))).toBe(false)
    // sources 를 켜지 않으면 안 본다
    calls.length = 0
    expect(lintIndex(idx, { wiki: ws, workspace: ws, paths: ['wiki/a.md'], git }).some((x) => x.rule === 'source-missing')).toBe(false)
    expect(calls).toEqual([])
  })
  test('진짜 git: 작업 트리에서 지워졌어도 origin/main 에 있으면 통과', () => {
    const ws = tmp()
    const g = (...a: string[]) => spawnSync('git', ['-C', ws, ...a], { encoding: 'utf8' })
    g('init', '-q', '-b', 'main')
    mkdirSync(join(ws, 'workers/v'), { recursive: true })
    writeFileSync(join(ws, 'workers/v/index.ts'), 'x')
    g('add', '-A'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'c')
    g('update-ref', 'refs/remotes/origin/main', 'HEAD')
    rmSync(join(ws, 'workers/v/index.ts'))
    const idx = mkIndex({ 'wiki/a.md': { summary: 's', source: 'workers/v/index.ts, workers/v/gone.ts' } })
    const f = lintIndex(idx, { wiki: ws, workspace: ws, sources: true, paths: ['wiki/a.md'] })
    expect(f.filter((x) => x.rule === 'source-missing').map((x) => x.message)).toEqual(['source 의 workers/v/gone.ts 가 작업 트리와 origin/main에 없다(옮겨졌거나 지워졌을 수 있다)'])
  })
})

describe('frontmatterKeys', () => {
  test('최상위 키만(들여쓴 줄·목록 항목은 제외)', () => {
    expect(frontmatterKeys('---\ntitle: a\ntags:\n  - x\naliases: [a]\n---\n본문 key: v\n')).toEqual(['title', 'tags', 'aliases'])
    expect(frontmatterKeys('본문\n')).toBeUndefined()
  })
})
