// 디바운스(조용한 시간·최대 대기), 이벤트 필터, 감시 재설정.
import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { computeDue, Scheduler } from '../src/debounce.ts'
import { acceptInboxEvent, acceptWikiEvent, WatchSet, watchTargets } from '../src/watch.ts'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('computeDue (순수)', () => {
  test('마지막 이벤트 + 조용한 시간', () => {
    expect(computeDue(1000, 1000, 180_000, 1_800_000)).toBe(181_000)
    expect(computeDue(1000, 50_000, 180_000, 1_800_000)).toBe(230_000)
  })
  test('계속 바뀌어도 첫 이벤트 + 최대 대기(30분)를 넘기지 않는다', () => {
    const first = 0
    const last = 29 * 60_000
    expect(computeDue(first, last, 180_000, 1_800_000)).toBe(1_800_000)
  })
  test('기본값 180초·30분', () => {
    expect(computeDue(0, 0, 180 * 1000, 30 * 60 * 1000)).toBe(180_000)
  })
})

describe('Scheduler', () => {
  test('이벤트가 이어지는 동안은 기다리고, 조용해진 뒤 한 번만 돈다', async () => {
    const runs: number[] = []
    const t0 = Date.now()
    const s = new Scheduler({ quietMs: 120, maxWaitMs: 5000, run: async () => { runs.push(Date.now() - t0) } })
    s.touch(); await sleep(60); s.touch(); await sleep(60); s.touch()
    await sleep(60)
    expect(runs.length).toBe(0) // 마지막 이벤트 뒤 120ms 전
    await s.whenIdle()
    expect(runs.length).toBe(1)
    expect(runs[0]!).toBeGreaterThanOrEqual(120 + 120 - 15) // 마지막 touch(~120ms) + 120ms
    s.stop()
  })
  test('계속 바뀌어도 최대 대기에서 돈다', async () => {
    const runs: number[] = []
    const t0 = Date.now()
    const s = new Scheduler({ quietMs: 100, maxWaitMs: 300, run: async () => { runs.push(Date.now() - t0) } })
    for (let i = 0; i < 12; i++) { s.touch(); await sleep(50) } // 600ms 동안 50ms 마다
    expect(runs.length).toBeGreaterThanOrEqual(1)
    expect(runs[0]!).toBeGreaterThanOrEqual(280)
    expect(runs[0]!).toBeLessThan(420)
    s.stop()
  })
  test('사이클이 도는 동안 생긴 이벤트는 끝난 뒤 다시 판단한다(겹쳐 돌지 않는다)', async () => {
    let active = 0
    let maxActive = 0
    let n = 0
    const s = new Scheduler({ quietMs: 40, maxWaitMs: 1000, run: async () => {
      n++; active++; maxActive = Math.max(maxActive, active)
      if (n === 1) { s.touch(); await sleep(80); s.touch() } // 도는 중 이벤트
      active--
    } })
    s.touch()
    await sleep(30)
    await s.whenIdle()
    expect(n).toBe(2)
    expect(maxActive).toBe(1)
    s.stop()
  })
  test('이벤트가 없으면 돌지 않는다. runNow 는 즉시 돈다', async () => {
    let n = 0
    const s = new Scheduler({ quietMs: 30, maxWaitMs: 100, run: async () => { n++ } })
    await sleep(80)
    expect(n).toBe(0)
    s.runNow()
    await sleep(10)
    expect(n).toBe(1)
    s.stop()
  })
  test('실패 뒤 재시도 시각을 주면 이벤트가 없어도 그 시각에 한 번 더 돈다', async () => {
    const times: number[] = []
    const t0 = Date.now()
    const s = new Scheduler({ quietMs: 20, maxWaitMs: 100, run: async () => {
      times.push(Date.now() - t0)
      return times.length === 1 ? { retryAtMs: Date.now() + 200 } : undefined
    } })
    s.runNow()
    await sleep(100)
    expect(times.length).toBe(1)
    await s.whenIdle()
    expect(times.length).toBe(2)
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(190)
    s.stop()
  })
  test('재시도 대기 중 새 이벤트가 와도 재시도 시각 전에는 돌지 않는다', async () => {
    const times: number[] = []
    const s = new Scheduler({ quietMs: 20, maxWaitMs: 50, run: async () => {
      times.push(Date.now())
      return times.length === 1 ? { retryAtMs: Date.now() + 250 } : undefined
    } })
    s.runNow(); await sleep(30)
    s.touch(); await sleep(120)
    expect(times.length).toBe(1)
    await s.whenIdle()
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(240)
    s.stop()
  })
  test('run 이 던져도 스케줄러는 살아 있다', async () => {
    let n = 0
    const errs: unknown[] = []
    const s = new Scheduler({ quietMs: 10, maxWaitMs: 50, onError: (e) => errs.push(e), run: async () => { n++; if (n === 1) throw new Error('boom') } })
    s.runNow(); await sleep(30)
    s.touch(); await s.whenIdle()
    expect(errs.length).toBe(1)
    expect(n).toBe(2)
    s.stop()
  })
})

describe('이벤트 필터 (순수)', () => {
  test('위키: 노트는 받고 .obsidian·raw 의 pptx/pdf·.DS_Store·임시 파일은 거른다', () => {
    for (const r of ['wiki/a.md', 'log.md', 'wiki/인덱스 (MOC).md', 'raw/x.md', 'wiki/explain-diff/x.md', 'CLAUDE.md', '새폴더']) expect(acceptWikiEvent(r)).toBe(true)
    for (const r of ['.obsidian/workspace.json', '.obsidian', 'raw/소개서.pdf', 'raw/발표.PPTX', '.DS_Store', 'wiki/.DS_Store', 'wiki/a.md~', 'wiki/.a.md.swp', 'wiki/a.md.tmp', '.#a.md', 'wiki/.sb-1234-abc/x', '4913', 'wiki/.~lock.a.md#']) expect(acceptWikiEvent(r)).toBe(false)
    expect(acceptWikiEvent(null)).toBe(true) // 이름을 모르는 이벤트는 받는다
  })
  test('inbox: .md 제안만, 숨김·임시는 거른다', () => {
    expect(acceptInboxEvent('20261015-1030-x.md')).toBe(true)
    expect(acceptInboxEvent('.20261015-1030-x.md.123.tmp')).toBe(false)
    expect(acceptInboxEvent('a.md.tmp')).toBe(false)
    expect(acceptInboxEvent('.DS_Store')).toBe(false)
  })
})

describe('WatchSet (실제 파일 시스템)', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bcur-watch-')))
  const p = { wiki: join(root, 'brokenegg-doc'), inbox: join(root, 'inbox') }
  mkdirSync(join(p.wiki, 'wiki'), { recursive: true })
  mkdirSync(join(p.wiki, '.obsidian'), { recursive: true })
  mkdirSync(join(p.wiki, '색인'), { recursive: true })
  mkdirSync(p.inbox, { recursive: true })
  const events: string[] = []
  const ws = new WatchSet(watchTargets(p), (name, rel) => { events.push(`${name}:${rel ?? ''}`) })

  test('wiki·inbox 변경을 받고, 무시 대상은 받지 않는다', async () => {
    ws.start(100_000)
    expect(ws.names().sort()).toEqual(['inbox', 'wiki'])
    await sleep(150)
    events.length = 0
    writeFileSync(join(p.wiki, 'wiki', 'new.md'), 'x')
    writeFileSync(join(p.inbox, 'a.md'), 'x')
    await sleep(400)
    expect(events.some((e) => e.startsWith('wiki:') && e.includes('new.md'))).toBe(true)
    expect(events.some((e) => e.startsWith('inbox:') && e.includes('a.md'))).toBe(true)
    events.length = 0
    writeFileSync(join(p.wiki, '.obsidian', 'workspace.json'), 'x')
    writeFileSync(join(p.wiki, '색인', '종류별.md'), 'x')
    await sleep(400)
    expect(events).toEqual([])
  })

  test('폴더가 지워졌다 다시 만들어지면 점검에서 다시 걸고 이벤트를 한 번 낸다', async () => {
    events.length = 0
    rmSync(p.inbox, { recursive: true })
    ws.check(true)
    expect(ws.names()).not.toContain('inbox')
    mkdirSync(p.inbox)
    ws.check(true)
    expect(ws.names()).toContain('inbox')
    expect(events.some((e) => e.startsWith('inbox:'))).toBe(true)
    events.length = 0
    writeFileSync(join(p.inbox, 'b.md'), 'x')
    await sleep(400)
    expect(events.some((e) => e.includes('b.md'))).toBe(true)
  })

  test('처음에 없던 폴더가 나중에 생기면 걸린다', async () => {
    const late = join(root, 'late')
    const w2 = new WatchSet([{ name: 'late', dir: late, accept: () => true }], (n, r) => events.push(`${n}:${r ?? ''}`))
    w2.start(100_000)
    expect(w2.names()).toEqual([])
    mkdirSync(late)
    events.length = 0
    w2.check(true)
    expect(w2.names()).toEqual(['late'])
    w2.stop()
  })

  test('같은 이름으로 폴더가 통째로 교체돼도(inode 변경) 다시 건다', async () => {
    const old = p.inbox + '.old'
    renameSync(p.inbox, old)
    mkdirSync(p.inbox)
    events.length = 0
    ws.check(true)
    writeFileSync(join(p.inbox, 'c.md'), 'x')
    await sleep(400)
    expect(events.some((e) => e.includes('c.md'))).toBe(true)
  })

  test('정리', () => { ws.stop(); rmSync(root, { recursive: true, force: true }) })
})

describe('색인/·log/ 는 감시에서 뺀다(순환 방지)', () => {
  test('색인/ 와 log/ 아래·폴더 자신의 이벤트는 받지 않는다. log.md 는 받는다', () => {
    for (const r of ['색인', '색인/종류별.md', '색인/종류별-2.md', '색인'.normalize('NFD') + '/종류별.md', 'log', 'log/2026-09.md', 'LOG/2026-09.md']) expect(acceptWikiEvent(r)).toBe(false)
    for (const r of ['log.md', 'wiki/log/a.md', 'wiki/색인.md', '색인.md']) expect(acceptWikiEvent(r)).toBe(true)
  })
})
