// 데몬의 시계로 도는 일: 알림 판단(순수), status.json·상태 표시줄 조각, Maintainer(박동·실패/회복·비정상 종료 알림), 데몬 박동.
// (pinta 판의 사용 데이터 수집·주간 개선 시험은 기능과 함께 v1 에서 뺐다)
import { afterAll, describe, expect, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { heartbeatStatusLine } from '../src/cli.ts'
import { ensureDir, writeJsonAtomic } from '../src/lib/fsx.ts'
import { Maintainer } from '../src/maintain.ts'
import { CRASH_NOTICE_GAP_MS, escapeAppleScript, evalCrash, evalFailure, loadNotifyState, notificationScript, type NotifyState } from '../src/notify.ts'
import { buildStatus, notifyStateFileOf, readStatus, statusFileOf, writeStatus } from '../src/status.ts'
import { loadState, saveState } from '../src/state.ts'
import { acquireLock } from '../src/lock.ts'
import { initVault } from '../src/vault.ts'
import { startDaemon } from '../src/watch.ts'
import { makeFixture, type Fixture } from './helpers.ts'

const fixtures: Fixture[] = []
function fixture(over = {}): Fixture {
  const f = makeFixture(over)
  ensureDir(f.p.home)
  fixtures.push(f)
  return f
}
afterAll(() => { for (const f of fixtures) f.cleanup() })

const T0 = Date.parse('2026-12-01T00:00:00.000Z')
const MIN = 60_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ───────────── 알림 판단 ─────────────

describe('notify: 판단은 순수 함수', () => {
  const s0: NotifyState = { failing: false }
  test('연속 실패는 2회에 처음 닿을 때 한 번, 같은 상태에서는 반복하지 않고, 회복하면 한 번', () => {
    let st = s0
    const seq: string[] = []
    for (const n of [0, 1, 2, 3, 4, 3, 0, 0, 1, 2, 0]) {
      const r = evalFailure(st, n, '실패 사유', '2026-12-01T00:00:00Z')
      st = r.state
      seq.push(r.notice ? (r.notice.title.includes('실패') ? 'FAIL' : 'OK') : '.')
    }
    expect(seq).toEqual(['.', '.', 'FAIL', '.', '.', '.', 'OK', '.', '.', 'FAIL', 'OK'])
  })
  test('처음부터 정상이면 회복 알림도 없다', () => {
    expect(evalFailure(s0, 0, '', 'x').notice).toBeUndefined()
  })
  test('알림 제목은 브로큰에그 위키로 시작한다(pinta 위키 알림과 구별)', () => {
    expect(evalFailure(s0, 2, '이유', 'x').notice?.title).toContain('브로큰에그')
    expect(evalCrash(s0, true, new Date(T0).toISOString()).notice?.title).toContain('브로큰에그')
  })
  test('비정상 종료: 알리고, 한 시간 안에 또 죽었다 살아나도 알리지 않고, 정상 종료 뒤엔 알리지 않는다', () => {
    const t = (ms: number) => new Date(T0 + ms).toISOString()
    const a = evalCrash(s0, true, t(0))
    expect(a.notice?.title).toContain('재시작')
    expect(evalCrash(a.state, true, t(CRASH_NOTICE_GAP_MS - 1)).notice).toBeUndefined()
    expect(evalCrash(a.state, true, t(CRASH_NOTICE_GAP_MS + 1)).notice).toBeDefined()
    expect(evalCrash(s0, false, t(0)).notice).toBeUndefined()
  })
  test('osascript 문자열: 따옴표·역슬래시·줄바꿈을 이스케이프하고 길이를 자른다', () => {
    expect(escapeAppleScript('a"b\\c\nd')).toBe('a\\"b\\\\c d')
    expect(escapeAppleScript('x'.repeat(500)).length).toBeLessThanOrEqual(205)
    const sc = notificationScript('제목 "t"', '본문 "b"\n둘째 줄')
    expect(sc).toBe('display notification "본문 \\"b\\" 둘째 줄" with title "제목 \\"t\\""')
  })
})

// ───────────── 상태 파일 · 표시줄 조각 ─────────────

describe('status.json · 상태 표시줄 조각', () => {
  const seg = join(import.meta.dir, '..', 'bin', 'statusline-segment')
  const runSeg = (home: string) => {
    const r = spawnSync(seg, [], { env: { PATH: process.env.PATH ?? '', BCUR_HOME: home }, encoding: 'utf8' })
    return { out: r.stdout, code: r.status }
  }
  const ESC = '\u001b'
  const writeStat = (f: Fixture, o: { ageSec?: number; mode?: 'preview' | 'apply'; failures?: number; stopped?: boolean } = {}) => {
    const now = new Date(Date.now() - (o.ageSec ?? 0) * 1000)
    const st = loadState(f.p.stateFile)
    st.failures = o.failures ?? 0
    const s = buildStatus({ pid: process.pid, now, cfg: { mode: o.mode ?? 'apply' }, state: st })
    writeStatus(f.p, o.stopped ? { ...s, stoppedAt: now.toISOString() } : s)
  }

  test('buildStatus: 계약 필드와 epoch 초', () => {
    const st = { version: 1 as const, failures: 3, proposals: {}, lastCycle: { at: 'a', mode: 'apply', outcome: 'ok' as const, detail: 'd' } }
    const s = buildStatus({ pid: 42, now: new Date(T0), cfg: { mode: 'apply' }, state: st })
    expect(s).toMatchObject({ pid: 42, heartbeatAt: new Date(T0).toISOString(), heartbeatEpoch: T0 / 1000, mode: 'apply', consecutiveFailures: 3 })
    expect(s.lastCycle).toEqual({ at: 'a', outcome: 'ok', detail: 'd' })
  })
  test('조각: 파일이 없으면 아무것도 출력하지 않는다', () => {
    const f = fixture()
    expect(runSeg(f.p.home)).toEqual({ out: '', code: 0 })
  })
  test('조각: 초록 반영 / 청록 미리보기 / 노랑 실패 n / 빨강 멈춤(박동 2분 초과·정상 종료 표시)', () => {
    const f = fixture()
    writeStat(f)
    expect(runSeg(f.p.home).out).toBe(`${ESC}[32mBE위키 ● 반영${ESC}[0m\n`)
    writeStat(f, { mode: 'preview' })
    expect(runSeg(f.p.home).out).toBe(`${ESC}[36mBE위키 ● 미리보기${ESC}[0m\n`)
    writeStat(f, { failures: 3 })
    expect(runSeg(f.p.home).out).toBe(`${ESC}[33mBE위키 ● 실패 3${ESC}[0m\n`)
    writeStat(f, { failures: 1 })
    expect(runSeg(f.p.home).out).toContain('반영') // 1회 실패는 아직 경고가 아니다
    writeStat(f, { ageSec: 100 })
    expect(runSeg(f.p.home).out).toContain('반영')
    writeStat(f, { ageSec: 130 })
    expect(runSeg(f.p.home).out).toBe(`${ESC}[31mBE위키 ✕ 멈춤${ESC}[0m\n`)
    writeStat(f, { failures: 5, ageSec: 400 }) // 멈춤이 실패보다 앞선다
    expect(runSeg(f.p.home).out).toContain('멈춤')
    writeStat(f, { stopped: true })
    expect(runSeg(f.p.home).out).toContain('멈춤')
  })
  test('조각: 깨진 파일은 아무것도 출력하지 않는다. 한 번 부르는 데 평균 20ms 안(프로세스 띄우는 비용 포함)', () => {
    const f = fixture()
    writeFileSync(statusFileOf(f.p), '{깨짐')
    expect(runSeg(f.p.home).out).toBe('')
    writeStat(f)
    runSeg(f.p.home) // 데우기
    const t = performance.now()
    for (let i = 0; i < 10; i++) runSeg(f.p.home)
    expect((performance.now() - t) / 10).toBeLessThan(20)
  })
  test('bcur status 의 심장 박동 줄', () => {
    const f = fixture()
    expect(heartbeatStatusLine(f.p)).toContain('없음')
    writeStat(f)
    expect(heartbeatStatusLine(f.p)).toContain('살아 있음')
    writeStat(f, { ageSec: 300 })
    expect(heartbeatStatusLine(f.p)).toContain('멈춤')
    writeStat(f, { stopped: true })
    expect(heartbeatStatusLine(f.p)).toContain('정상 종료')
  })
})

// ───────────── Maintainer: 시계 주입 ─────────────

interface Rig { f: Fixture; m: Maintainer; clock: { t: number }; notices: string[] }
function rig(over = {}, pid = process.pid): Rig {
  const f = fixture(over)
  const clock = { t: T0 }
  const notices: string[] = []
  const m = new Maintainer({ paths: f.p, loadCfg: () => f.cfg, now: () => new Date(clock.t), notifier: (t, b) => { notices.push(`${t}|${b}`) }, pid })
  return { f, m, clock, notices }
}
const setFailures = (f: Fixture, n: number, detail = '한도 초과') => {
  const st = loadState(f.p.stateFile)
  st.failures = n
  st.lastCycle = { at: 'a', mode: 'apply', outcome: n > 0 ? 'failed' : 'ok', detail }
  saveState(f.p.stateFile, st)
}

describe('Maintainer: 실패 · 회복 알림 (반복 금지)', () => {
  test('일반 사이클의 연속 실패(state.failures)는 2회에 한 번 알리고, 회복하면 한 번', async () => {
    const r = rig()
    setFailures(r.f, 1)
    await r.m.tick()
    expect(r.notices).toEqual([])
    setFailures(r.f, 2)
    await r.m.tick()
    await r.m.tick()
    setFailures(r.f, 3)
    await r.m.tick()
    expect(r.notices.length).toBe(1)
    expect(r.notices[0]).toContain('한도 초과')
    expect(readStatus(r.f.p)?.consecutiveFailures).toBe(3)
    setFailures(r.f, 0)
    await r.m.tick()
    await r.m.tick()
    expect(r.notices.length).toBe(2)
    expect(r.notices[1]).toContain('다시 정상')
    expect(loadNotifyState(notifyStateFileOf(r.f.p)).failing).toBe(false)
    expect(readStatus(r.f.p)?.consecutiveFailures).toBe(0)
  })
  test('notify=false 면 알림이 없고 상태 표시줄 값은 그대로 갱신된다', async () => {
    const r = rig({ notify: false })
    setFailures(r.f, 4)
    await r.m.tick()
    expect(r.notices).toEqual([])
    expect(readStatus(r.f.p)?.consecutiveFailures).toBe(4)
  })
  test('알림 함수가 던져도 점검은 계속된다', async () => {
    const r = rig()
    setFailures(r.f, 2)
    const m = new Maintainer({ paths: r.f.p, loadCfg: () => r.f.cfg, now: () => new Date(T0), notifier: () => { throw new Error('osascript 없음') } })
    await m.tick()
    expect(readStatus(r.f.p)).toBeDefined()
  })
})

describe('Maintainer: 비정상 종료 감지', () => {
  test('직전 status.json 에 정상 종료 표시가 없고 그 프로세스가 없으면 알린다. 한 시간 안에 반복해도 한 번', async () => {
    const r = rig()
    const dead = 2_147_483_000 // 없는 pid
    writeJsonAtomic(statusFileOf(r.f.p), { pid: dead, heartbeatAt: new Date(T0 - 5 * MIN).toISOString(), heartbeatEpoch: (T0 - 5 * MIN) / 1000, mode: 'apply', consecutiveFailures: 0 })
    await r.m.startup()
    expect(r.notices.length).toBe(1)
    expect(r.notices[0]).toContain('비정상 종료')
    expect(readStatus(r.f.p)?.pid).toBe(process.pid) // 새 박동으로 덮였다
    writeJsonAtomic(statusFileOf(r.f.p), { pid: dead, heartbeatAt: 'x', heartbeatEpoch: 1, mode: 'apply', consecutiveFailures: 0 })
    r.clock.t = T0 + 10 * MIN
    await r.m.startup()
    expect(r.notices.length).toBe(1)
  })
  test('정상 종료(stop)한 뒤 켜지면 알리지 않는다. 처음 켜질 때(파일 없음)도 마찬가지', async () => {
    const r = rig()
    await r.m.startup()
    expect(r.notices).toEqual([])
    r.m.stop()
    expect(readStatus(r.f.p)?.stoppedAt).toBeDefined()
    const m2 = new Maintainer({ paths: r.f.p, loadCfg: () => r.f.cfg, now: () => new Date(T0), notifier: (t, b) => { r.notices.push(`${t}|${b}`) }, pid: process.pid + 1 })
    await m2.startup()
    expect(r.notices).toEqual([])
  })
  test('직전 박동의 프로세스가 아직 살아 있으면(다른 데몬) 비정상 종료로 보지 않는다', async () => {
    const r = rig()
    writeJsonAtomic(statusFileOf(r.f.p), { pid: process.ppid, heartbeatAt: 'x', heartbeatEpoch: 1, mode: 'apply', consecutiveFailures: 0 })
    await r.m.startup()
    expect(r.notices).toEqual([])
  })
})

describe('데몬: 박동·알림', () => {
  test('시작하면 박동을 쓰고 healthCheckSec 마다 갱신하며, 끄면 정상 종료 표시를 남긴다', async () => {
    const f = fixture({ healthCheckSec: 1, quietSec: 60, maxWaitSec: 120 })
    initVault(f.p)
    const notices: string[] = []
    const d = startDaemon(f.p, { cfg: f.cfg, log: () => {}, index: false, startupCycle: false, notifier: (t, b) => { notices.push(`${t}|${b}`) } })
    try {
      for (let i = 0; i < 40 && !readStatus(f.p); i++) await sleep(50)
      expect(readStatus(f.p)?.pid).toBe(process.pid)
      expect(readStatus(f.p)?.stoppedAt).toBeUndefined()
      const h1 = readStatus(f.p)!.heartbeatAt
      await sleep(1300)
      expect(readStatus(f.p)!.heartbeatAt >= h1).toBe(true)
    } finally {
      d.stop()
    }
    expect(readStatus(f.p)?.stoppedAt).toBeDefined()
    expect(notices).toEqual([])
  }, 30_000)

  test('일반 사이클이 잠금 중(busy)이라 건너뛰어도 잠시 뒤 다시 돈다', async () => {
    const f = fixture({ healthCheckSec: 60, quietSec: 0.2, maxWaitSec: 2 })
    initVault(f.p)
    const lock = acquireLock(f.p.lockDir, f.p.lockPid, 600_000)
    f.write('wiki/a.md', '바뀜\n')
    const d = startDaemon(f.p, { cfg: f.cfg, log: () => {}, index: false, maintenance: false })
    try {
      await sleep(900)
      expect(f.claudeCalls().length).toBe(0)
      expect(d.scheduler.pending).toBe(true)
    } finally {
      d.stop()
      if (lock.ok) lock.release()
    }
  }, 20_000)
})
