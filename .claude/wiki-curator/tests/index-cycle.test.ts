// 사이클 + 찾기 색인: 로그 분리·색인 만들기·생성 페이지·"색인 갱신" 커밋, 그리고 그 커밋이 사이클을 다시 깨우지 않는 것.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { appendFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { changedNotePaths, indexFileOf, runCycle, type BuildIndexFn } from '../src/cycle.ts'
import { indexStatusLine } from '../src/cli.ts'
import { loadState } from '../src/state.ts'
import { git, initVault, statusEntries } from '../src/vault.ts'
import { acceptWikiEvent } from '../src/watch.ts'
import { INDEX_VERSION } from '../src/wiki-index/types.ts'
import { fakeBuild, makeFixture, mkIndex, OK_RESULT, type Fixture } from './helpers.ts'

const pplHome = realpathSync(mkdtempSync(join(tmpdir(), 'bcur-ppl-ix-')))
const saved = process.env.PPL_HOME
beforeAll(() => { process.env.PPL_HOME = pplHome })
afterAll(() => { if (saved === undefined) delete process.env.PPL_HOME; else process.env.PPL_HOME = saved; rmSync(pplHome, { recursive: true, force: true }) })

const fixtures: Fixture[] = []
function fixture(over = {}): Fixture {
  const f = makeFixture(over)
  fixtures.push(f)
  return f
}
afterAll(() => { for (const f of fixtures) f.cleanup() })

const OCT15 = () => new Date(2026, 9, 15, 12, 0, 0)
const cycle = (f: Fixture, extra: Record<string, unknown> = {}) => runCycle({ paths: f.p, cfg: f.cfg, killGraceMs: 200, buildIndex: fakeBuild, now: OCT15, ...extra })
const NOTE = (extra = '') => `---\ntitle: a\ntype: tech\nsummary: 요약 a\nupdated: 2026-10-01\n---\n본문 ${extra}\n`

describe('사이클 끝의 색인 갱신', () => {
  test('Claude 를 부른 사이클: 생성 페이지가 생기고 "색인 갱신" 커밋이 수집·정리와 따로 생긴다', async () => {
    const f = fixture()
    initVault(f.p)
    f.write('wiki/a.md', NOTE('v2'))
    const r = await cycle(f)
    expect(r.status).toBe('ok')
    expect(r.claudeCalled).toBe(true)
    expect(f.read('색인/종류별.md')).toContain('## 핵심 기술·아키텍처 (tech)\n- [[a]] — 요약 a')
    const subs = f.subjects()
    expect(subs[0]).toMatch(/^색인 갱신: 생성 페이지 \d+개 갱신$/)
    expect(subs[1]).toBe('변경 수집: 파일 1개')
    expect(r.indexCommit).toBe(git(f.p, ['rev-parse', 'HEAD']).stdout.trim())
    expect(git(f.p, ['show', '--name-only', '--format=', 'HEAD']).stdout.split('\n').filter(Boolean).every((x) => x.startsWith('색인/'))).toBe(true)
    expect(statusEntries(f.p)).toEqual([])
    expect(loadState(f.p.stateFile).lastCuratedCommit).toBe(r.indexCommit)
    const report = readFileSync(r.report!, 'utf8')
    expect(report).toContain('## 찾기 색인')
    expect(report).toContain('커밋')
  })

  test('순환 방지: 색인 갱신 커밋 뒤 다음 사이클은 Claude 를 부르지 않고 파일도 다시 쓰지 않는다', async () => {
    const f = fixture()
    initVault(f.p)
    f.write('wiki/a.md', NOTE('v2'))
    await cycle(f)
    expect(f.claudeCalls().length).toBe(1)
    const commitsBefore = f.subjects().length
    const pages = ['색인/종류별.md', '색인/explain-diff.md']
    const mtimes = pages.filter((x) => existsSync(join(f.p.wiki, x))).map((x) => [x, statSync(join(f.p.wiki, x)).mtimeMs] as const)
    await new Promise((r) => setTimeout(r, 30))
    for (let i = 0; i < 3; i++) {
      const r = await cycle(f)
      expect(r.status).toBe('idle')
      expect(r.claudeCalled).toBe(false)
      expect(r.indexCommit).toBeUndefined()
    }
    expect(f.claudeCalls().length).toBe(1)
    expect(f.subjects().length).toBe(commitsBefore)
    for (const [x, m] of mtimes) expect(statSync(join(f.p.wiki, x)).mtimeMs).toBe(m)
  })

  test('색인 갱신 커밋이 담은 파일은 watch 이벤트가 되지 않는다(log.md 만 예외지만 입력으로 보지 않는다)', async () => {
    const f = fixture()
    initVault(f.p)
    f.write('log.md', '# log\n\n## [2026-09-13] ingest | 옛\n- x\n\n## [2026-10-02] ingest | 이번 달\n- y\n')
    f.write('wiki/a.md', NOTE())
    await cycle(f)
    const files = git(f.p, ['show', '--name-only', '--format=', 'HEAD']).stdout.split('\n').filter(Boolean)
    expect(files).toContain('log/2026-09.md')
    expect(files).toContain('log.md')
    for (const x of files.filter((n) => n !== 'log.md')) expect(acceptWikiEvent(x)).toBe(false)
    // log.md 변경은 이벤트를 깨우지만(덧붙이는 파일이므로) 그 커밋은 입력이 아니다
    const r = await cycle(f)
    expect(r.status).toBe('idle')
    expect(f.claudeCalls().length).toBe(1)
  })

  test('색인/·log/ 만 사람이 건드린 사이클은 Claude 를 부르지 않는다', async () => {
    const f = fixture()
    initVault(f.p)
    await cycle(f) // 처음: 입력 없음 → 색인 갱신만
    f.write('색인/손.md', '손으로 고침\n')
    f.write('log/2026-08.md', '# log 2026-08\n')
    const r = await cycle(f)
    expect(r.status).toBe('idle')
    expect(r.claudeCalled).toBe(false)
    expect(f.subjects()[0]).toMatch(/^변경 수집: 파일 2개$/) // 수집은 하되
    expect(f.claudeCalls().length).toBe(0)
    // 표식이 없는 파일은 사람이 둔 것이라 덮어쓰지 않는다(10-15 반박 검토: 표식 없는 기존 파일은 쓰지 않고 경고)
    expect(f.read('색인/손.md')).toBe('손으로 고침\n')
  })

  test('입력이 없는 사이클(idle)도 색인을 만든다. wiki/explain-diff/ 만 바뀌어도 색인 갱신 커밋이 생기고 Claude 는 안 부른다', async () => {
    const f = fixture()
    initVault(f.p)
    f.write('wiki/explain-diff/허브.md', '---\ntitle: 허브\nsummary: 설명 문서\n---\n')
    const r = await cycle(f)
    expect(r.status).toBe('idle')
    expect(r.claudeCalled).toBe(false)
    expect(r.indexCommit).toBeTruthy()
    expect(f.read('색인/explain-diff.md')).toContain('- [[허브]] — 설명 문서')
    expect(f.subjects().slice(0, 2)).toEqual([expect.stringMatching(/^색인 갱신:/), '변경 수집: 파일 1개'])
    expect((await cycle(f)).indexCommit).toBeUndefined()
  })

  test('로그 분리: 10월에 9월 항목이 log/2026-09.md 로 가고, 같은 커밋에 들어간다', async () => {
    const f = fixture()
    initVault(f.p)
    f.write('log.md', '# log\n\n## [2026-09-13] ingest | 옛 항목\n- x\n\n## [2026-10-02] ingest | 이번 달\n- y\n')
    const r = await cycle(f)
    expect(r.index?.rotated).toEqual({ '2026-09': 1 })
    expect(f.read('log/2026-09.md')).toContain('2026-09-13')
    expect(f.read('log.md')).not.toContain('2026-09-13')
    expect(f.read('log.md')).toContain('2026-10-02')
    expect(f.subjects()[0]).toMatch(/log 항목 1개를 log\/ 로 이동/)
  })

  test('log.md 에 수집 안 된 변경이 있으면(수집 뒤에 사람이 덧붙임) 분리를 미룬다', async () => {
    const f = fixture()
    initVault(f.p)
    f.write('log.md', '# log\n\n## [2026-09-13] ingest | 옛\n- x\n')
    // Claude 실행 중 사람이 덧붙인 것을 흉내: 스텁이 log.md 를 고친다
    f.editScript(`echo '## [2026-10-15] 사람이 덧붙임' >> "${f.p.wiki}/log.md"\n`)
    f.write('wiki/a.md', NOTE('x'))
    const r = await cycle(f)
    expect(r.index?.rotated).toEqual({})
    expect(f.read('log.md')).toContain('2026-09-13')
    f.editScript(null)
    const r2 = await cycle(f) // 다음 사이클: 수집 → 옮김
    expect(f.read('log.md')).not.toContain('2026-09-13')
    expect(r2.index?.rotated).toEqual({ '2026-09': 1 })
  })

  test('preview: Claude 실행 중 log.md 에 덧붙으면 "색인 갱신" 커밋에 섞이지 않고, 다음 사이클이 그 덧붙임을 입력으로 본다', async () => {
    const f = fixture()
    initVault(f.p)
    f.write('wiki/a.md', NOTE('v2'))
    f.editScript(`printf '\\n## [2026-10-15] ingest | 다른 세션\\n- wiki/b: 새 노트\\n' >> "${f.p.wiki}/log.md"\n`)
    const r = await cycle(f)
    f.editScript(null)
    expect(r.status).toBe('ok')
    const files = git(f.p, ['show', '--name-only', '--format=', r.indexCommit ?? 'HEAD']).stdout.split('\n').filter(Boolean)
    expect(r.indexCommit).toBeTruthy()
    expect(files).not.toContain('log.md')
    expect(f.read('log.md')).toContain('다른 세션') // 작업 트리에는 그대로
    expect(statusEntries(f.p).map((e) => e.path)).toEqual(['log.md']) // 아직 수집 전
    const r2 = await cycle(f)
    expect(r2.collectCommit).toBeTruthy()
    expect(r2.claudeCalled).toBe(true) // 덧붙임이 입력으로 보인다
    expect(f.claudeCalls().length).toBe(2)
  })

  test('색인을 만드는 사이(분리 뒤) log.md 에 덧붙으면: 분리한 내용만 커밋되고 덧붙임은 작업 트리에 남아 다음 사이클이 수집한다', async () => {
    const f = fixture()
    initVault(f.p)
    await cycle(f, { force: true }) // 기준
    f.write('log.md', '# log\n\n## [2026-09-13] ingest | 옛\n- x\n\n## [2026-10-02] ingest | 이번 달\n- y\n')
    await cycle(f, { force: true, index: false }) // 수집만 하고 분리는 아직(색인 단계 끔) → log.md 는 깨끗
    expect(statusEntries(f.p)).toEqual([])
    const racing: BuildIndexFn = (o) => {
      appendFileSync(join(f.p.wiki, 'log.md'), '\n## [2026-10-15] ingest | 경쟁\n- wiki/c\n')
      return fakeBuild(o)
    }
    const r = await cycle(f, { force: true, buildIndex: racing })
    expect(r.index?.rotated).toEqual({ '2026-09': 1 })
    const show = git(f.p, ['show', 'HEAD:log.md']).stdout
    expect(show).not.toContain('2026-09-13') // 분리한 내용
    expect(show).not.toContain('경쟁') // 덧붙임은 아직 커밋 안 됨
    expect(f.read('log.md')).toContain('경쟁')
    expect(f.read('log.md')).not.toContain('2026-09-13')
    expect(statusEntries(f.p).map((e) => e.path)).toEqual(['log.md'])
    const r2 = await cycle(f, { force: true })
    expect(r2.collectCommit).toBeTruthy()
    expect(git(f.p, ['show', `${r2.collectCommit}:log.md`]).stdout).toContain('경쟁')
  })

  test('분리하지 않는 사이클(바꿀 항목 없음)에서 log.md 에 덧붙은 것은 색인 갱신 커밋에 들어가지 않는다', async () => {
    const f = fixture()
    initVault(f.p)
    await cycle(f, { force: true })
    const racing: BuildIndexFn = (o) => {
      appendFileSync(join(f.p.wiki, 'log.md'), '\n## [2026-10-15] ingest | 경쟁\n- wiki/c: 새 노트\n')
      return fakeBuild(o)
    }
    f.write('wiki/z.md', NOTE('z')) // 생성 페이지가 바뀌어 색인 갱신 커밋이 생기게
    const r = await cycle(f, { force: true, buildIndex: racing })
    const files = git(f.p, ['show', '--name-only', '--format=', 'HEAD']).stdout.split('\n').filter(Boolean)
    expect(r.indexCommit).toBeTruthy()
    expect(files).not.toContain('log.md')
    expect(statusEntries(f.p).map((e) => e.path)).toContain('log.md')
    const r2 = await cycle(f, { force: true })
    expect(r2.collectCommit).toBeTruthy()
  })

  test('색인 갱신 커밋은 미리 스테이지된 색인/·log/ 밖 파일을 담지 않는다', async () => {
    const f = fixture()
    initVault(f.p)
    await cycle(f, { force: true })
    f.write('wiki/stray.md', NOTE('stray'))
    git(f.p, ['add', '--', 'wiki/stray.md'])
    f.write('wiki/explain-diff/허브.md', '---\ntitle: 허브\nsummary: 설명 문서\n---\n')
    git(f.p, ['add', '--', 'wiki/explain-diff/허브.md'])
    const { commitIndexUpdate } = await import('../src/vault.ts')
    f.write('색인/새.md', '생성\n')
    const c = commitIndexUpdate(f.p, '색인 갱신: 시험', 'x')
    expect(c?.paths).toEqual(['색인/새.md'])
    expect(statusEntries(f.p).map((e) => e.path).sort()).toEqual(['wiki/explain-diff/허브.md', 'wiki/stray.md'])
  })

  test('정리(apply) 커밋에는 색인/·log/ 가 들어가지 않는다', async () => {
    const f = fixture({ mode: 'apply' })
    initVault(f.p)
    f.write('wiki/a.md', NOTE('v2'))
    f.editScript(`mkdir -p "${f.p.wiki}/색인" "${f.p.wiki}/log"; echo x > "${f.p.wiki}/색인/모델이-쓴것.md"; echo x > "${f.p.wiki}/log/2020-01.md"; echo 고침 >> "${f.p.wiki}/wiki/a.md"\n`)
    f.respond({ ...OK_RESULT, summary: '고침', changes: [{ path: 'wiki/a.md', kind: 'updated', why: 'x' }] })
    const r = await cycle(f)
    expect(r.curateCommit).toBeTruthy()
    const files = git(f.p, ['show', '--name-only', '--format=', r.curateCommit!]).stdout.split('\n').filter(Boolean)
    expect(files).toEqual(['wiki/a.md'])
  })

  test('index: false 면 색인 단계를 건너뛴다', async () => {
    const f = fixture()
    initVault(f.p)
    f.write('wiki/a.md', NOTE('v2'))
    const r = await cycle(f, { index: false })
    expect(r.index).toBeUndefined()
    expect(existsSync(join(f.p.wiki, '색인'))).toBe(false)
    expect(f.subjects()[0]).not.toMatch(/^색인 갱신/)
  })

  test('색인을 못 만들어도 사이클은 계속하고, 프롬프트에는 점검 못 했다고 적고, 보고서에 오류가 남는다', async () => {
    const f = fixture()
    initVault(f.p)
    f.write('wiki/a.md', NOTE('v2'))
    const boom: BuildIndexFn = () => { throw new Error('색인 폭발') }
    const r = await cycle(f, { buildIndex: boom })
    expect(r.status).toBe('ok')
    expect(r.index?.error).toBe('색인 폭발')
    expect(f.lastArgs()[1]).toContain('색인을 만들지 못해 점검하지 못했다')
    expect(readFileSync(r.report!, 'utf8')).toContain('색인 갱신 실패(사이클은 계속했다): 색인 폭발')
    expect(loadState(f.p.stateFile).failures).toBe(0)
  })
})

describe('정리 에이전트 프롬프트: 바뀐 노트의 결정적 점검', () => {
  test('바뀐 노트 몫만 싣는다(안 바뀐 노트의 문제는 싣지 않는다)', async () => {
    const f = fixture()
    f.write('wiki/안바뀜.md', '---\ntitle: 안바뀜\n---\n본문\n') // summary 없음이지만 기준선에 들어간다
    initVault(f.p)
    f.write('wiki/a.md', '---\ntitle: a\nupdated: 2026-10-01\n---\n본문 고침\n') // summary 없음
    await cycle(f)
    const prompt = f.lastArgs()[1]!
    expect(prompt).toContain('## 입력 3. 결정적 점검 결과')
    expect(prompt).toContain('wiki/a.md — [no-summary]')
    expect(prompt).toContain('wiki/a.md — [frontmatter] frontmatter 필수 필드가 없다')
    expect(prompt).not.toContain('wiki/안바뀜.md —')
    expect(prompt).toContain('bwiki find')
    expect(prompt).toContain('bwiki build')
  })
  test('문제가 없으면 없다고 적는다', async () => {
    const f = fixture()
    initVault(f.p)
    const ok = '---\ntitle: a\ntype: decision\nstatus: done\ntags: []\ncreated: 2026-10-01\nupdated: 2026-10-01\nsummary: 요약\n---\n본문\n'
    f.write('wiki/a.md', ok)
    f.write('wiki/b.md', ok.replace('title: a', 'title: b') + '\n[[a]]\n')
    const linked = (rel: string, other: string): BuildIndexFn => () => mkIndex({ [rel]: { summary: '요약', linksIn: [other] } })
    await cycle(f, { buildIndex: linked('wiki/a.md', 'wiki/b.md') })
    expect(f.lastArgs()[1]).toContain('바뀐 노트에서 찾은 문제가 없다')
  })
})

describe('보조 함수', () => {
  test('changedNotePaths: .md 만, 삭제 제외, 이름 바꾸기는 새 경로', () => {
    expect(changedNotePaths(['M\twiki/a.md', 'A\twiki/b.md', 'D\twiki/c.md', 'R100\twiki/old.md\twiki/new.md', 'M\t그림.png'])).toEqual(['wiki/a.md', 'wiki/b.md', 'wiki/new.md'])
  })
  test('bcur status 색인 줄: 없을 때 / 있을 때(노트 수, 시각, 깨진 링크 수)', () => {
    const f = fixture()
    const file = indexFileOf(f.p)
    expect(indexStatusLine(file)).toContain('찾기 색인: 없음')
    mkdirSync(dirname(file), { recursive: true })
    const idx = mkIndex({ 'wiki/a.md': { brokenLinks: ['x', 'y'] }, 'wiki/b.md': { brokenLinks: ['z'] } })
    writeFileSync(file, JSON.stringify(idx))
    const line = indexStatusLine(file)
    expect(line).toContain('노트 2개')
    expect(line).toContain('깨진 링크 3개')
    expect(line).toContain('만든 시각')
    writeFileSync(file, JSON.stringify({ ...idx, version: INDEX_VERSION + 1 }))
    expect(indexStatusLine(file)).toContain('없음')
  })
})

describe('진짜 buildIndex 와 함께', () => {
  test('진짜 색인으로 한 바퀴: 생성 페이지가 생기고, 다음 사이클은 조용하다', async () => {
    const f = fixture()
    initVault(f.p)
    f.write('wiki/a.md', '---\ntitle: a\ntype: decision\nstatus: done\ntags: []\ncreated: 2026-10-01\nupdated: 2026-10-01\nsummary: 진짜 요약\n---\n본문\n')
    const real = (await import('../src/wiki-index/build.ts')).buildIndex as BuildIndexFn
    const r = await cycle(f, { buildIndex: real })
    expect(r.index?.error).toBeUndefined()
    expect(f.read('색인/종류별.md')).toContain('[[a]] — 진짜 요약')
    expect(existsSync(indexFileOf(f.p))).toBe(true)
    const n = f.subjects().length
    const r2 = await cycle(f, { buildIndex: real })
    expect(r2.status).toBe('idle')
    expect(f.claudeCalls().length).toBe(1)
    expect(f.subjects().length).toBe(n)
  })
})
