// plist 생성, config, CLI, 데몬 end-to-end(스텁 claude).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { DEFAULT_CONFIG, loadConfig, setMode } from '../src/config.ts'
import { buildPlist, LABEL, plistFor } from '../src/launchd.ts'
import { startDaemon } from '../src/watch.ts'
import { extractJsonObject, normalizeResult } from '../src/curator.ts'
import { initVault } from '../src/vault.ts'
import { loadState } from '../src/state.ts'
import { makeFixture, OK_RESULT } from './helpers.ts'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
// CLI 를 부를 때 실제 런타임 폴더(.wiki-curator)를 건드리지 않게 BCUR_HOME 을 임시 폴더로 둔다
const bcurHome = realpathSync(mkdtempSync(join(tmpdir(), 'bcur-home-')))
const saved = process.env.BCUR_HOME
beforeAll(() => { process.env.BCUR_HOME = bcurHome })
afterAll(() => { if (saved === undefined) delete process.env.BCUR_HOME; else process.env.BCUR_HOME = saved; rmSync(bcurHome, { recursive: true, force: true }) })

describe('plist', () => {
  const xml = buildPlist({ bun: '/opt/homebrew/bin/bun', cliTs: '/w/.claude/wiki-curator/src/cli.ts', workspace: '/w', stdoutPath: '/w/.wiki-curator/logs/launchd.out', stderrPath: '/w/.wiki-curator/logs/launchd.err', homeDir: '/Users/x', path: '/opt/homebrew/bin:/usr/bin' })
  test('라벨·상주 키·ThrottleInterval·로그 경로', () => {
    expect(LABEL).toBe('com.brokenegg.wiki-curator')
    expect(xml).toContain('<string>com.brokenegg.wiki-curator</string>')
    expect(xml).toMatch(/<key>KeepAlive<\/key>\s*<true\/>/)
    expect(xml).toMatch(/<key>RunAtLoad<\/key>\s*<true\/>/)
    expect(xml).toMatch(/<key>ThrottleInterval<\/key>\s*<integer>30<\/integer>/)
    expect(xml).toContain('<string>/w/.wiki-curator/logs/launchd.out</string>')
    expect(xml).toContain('<string>/w/.wiki-curator/logs/launchd.err</string>')
  })
  test('실행 인자는 bun cli.ts watch, 시각 기반(StartInterval)·WatchPaths 는 없다', () => {
    expect(xml).toMatch(/<string>\/opt\/homebrew\/bin\/bun<\/string>\s*<string>\/w\/\.claude\/wiki-curator\/src\/cli\.ts<\/string>\s*<string>watch<\/string>/)
    expect(xml).not.toContain('StartInterval')
    expect(xml).not.toContain('WatchPaths')
    expect(xml).not.toContain('StartCalendarInterval')
  })
  test('PATH/HOME 환경변수, XML 이스케이프', () => {
    expect(xml).toContain('<key>PATH</key>\n      <string>/opt/homebrew/bin:/usr/bin</string>')
    expect(xml).toContain('<key>HOME</key>\n      <string>/Users/x</string>')
    expect(buildPlist({ bun: 'b', cliTs: 'c', workspace: '/a&b', stdoutPath: 'o', stderrPath: 'e', extraEnv: { K: '<v>' } })).toContain('/a&amp;b')
  })
  test('plistFor: 기본 경로의 PATH 는 lib/defaults 의 DEFAULT_PATH(.local/bin, homebrew 포함)', () => {
    const f = makeFixture()
    const x = plistFor(f.p)
    expect(x).toContain('/opt/homebrew/bin')
    expect(x).toContain('.local/bin')
    expect(x).toContain(`<string>${f.p.home}/logs/launchd.out</string>`)
    f.cleanup()
  })
})

describe('결과 글 해석', () => {
  test('extractJsonObject: 순수 JSON, 코드펜스, 앞뒤 글, 문자열 안의 중괄호', () => {
    expect(extractJsonObject('{"summary":"a"}')).toEqual({ summary: 'a' })
    expect(extractJsonObject('설명\n```json\n{"summary":"b"}\n```')).toEqual({ summary: 'b' })
    expect(extractJsonObject('앞 {"summary":"c } 괄호","changes":[]} 뒤')).toEqual({ summary: 'c } 괄호', changes: [] })
    expect(extractJsonObject('{깨짐 {"summary":"d"}')).toEqual({ summary: 'd' })
    expect(extractJsonObject('그냥 글')).toBeUndefined()
    expect(extractJsonObject('')).toBeUndefined()
    expect(extractJsonObject('[1,2]')).toBeUndefined()
  })
  test('normalizeResult: 우리 모양이 아닌 객체는 거부, 빠진 배열은 빈 배열, 문자열 항목은 보정', () => {
    expect(normalizeResult({ foo: 1 })).toBeUndefined()
    expect(normalizeResult({ summary: 'x' })).toEqual({ summary: 'x', changes: [], proposalsHandled: [], needsHuman: [], lintFindings: [] })
    const r = normalizeResult({ summary: 'x', needsHuman: ['문제'], lintFindings: ['발견'], changes: ['고침'] })!
    expect(r.needsHuman).toEqual([{ path: '', issue: '문제' }])
    expect(r.lintFindings).toEqual([{ path: '', finding: '발견' }])
    expect(r.changes).toEqual([{ path: '', kind: '', why: '고침' }])
  })
})

describe('config', () => {
  test('기본값: preview, 180초, 30분, sonnet, 20분', () => {
    expect(DEFAULT_CONFIG).toMatchObject({ mode: 'preview', quietSec: 180, maxWaitSec: 1800, model: 'sonnet', effort: 'medium', timeoutMin: 20 })
    const real = loadConfig(join(import.meta.dir, '..', 'config.json'))
    // 실제 config.json 의 모드는 사람이 `bcur mode` 로 바꾼다(2026-10-15 밤 apply). 값이 둘 중 하나인지만 본다
    expect(['preview', 'apply']).toContain(real.mode)
    expect(real.quietSec).toBe(180)
    expect(real.maxWaitSec).toBe(1800)
  })
  test('잘못된 값은 던지고, setMode 는 다른 키를 지키며 모드만 바꾼다', () => {
    const d = mkdtempSync(join(tmpdir(), 'bcur-cfg-'))
    const file = join(d, 'config.json')
    writeFileSync(file, JSON.stringify({ mode: 'preview', quietSec: 5, extra: 'keep' }))
    setMode(file, 'apply')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ mode: 'apply', quietSec: 5, extra: 'keep' })
    expect(loadConfig(file).mode).toBe('apply')
    writeFileSync(file, JSON.stringify({ mode: 'yolo' }))
    expect(() => loadConfig(file)).toThrow('mode')
    writeFileSync(file, JSON.stringify({ quietSec: 'x' }))
    expect(() => loadConfig(file)).toThrow('quietSec')
    writeFileSync(file, '{깨짐')
    expect(() => loadConfig(file)).toThrow('파싱')
    rmSync(d, { recursive: true, force: true })
  })
})

describe('CLI', () => {
  const cli = join(import.meta.dir, '..', 'src', 'cli.ts')
  const run = (args: string[], env: Record<string, string>) => {
    const r = spawnSync(process.execPath, [cli, ...args], { env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...env }, encoding: 'utf8' })
    return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') }
  }
  test('init → mode → status → install --print → run-once (스텁)', () => {
    const f = makeFixture()
    const env = { BCUR_WORKSPACE: f.p.workspace, BCUR_CONFIG: f.p.configFile, BCUR_CLAUDE_BIN: f.p.claudeBin }
    const i = run(['init'], env)
    expect(i.code).toBe(0)
    expect(i.out).toContain('기준선 커밋')
    expect(existsSync(join(f.p.wiki, '.git'))).toBe(false)
    expect(loadState(f.p.stateFile).lastCuratedCommit).toBeTruthy()

    expect(run(['mode', 'apply'], env).code).toBe(0)
    expect(JSON.parse(readFileSync(f.p.configFile, 'utf8')).mode).toBe('apply')
    expect(run(['mode', 'bad'], env).code).toBe(1)
    run(['mode', 'preview'], env)

    const s = run(['status'], env)
    expect(s.code).toBe(0)
    expect(s.out).toContain('모드: preview')
    expect(s.out).toContain('대기 중 제안: 0개')
    expect(s.out).toContain('vault: HEAD')

    const plist = run(['install', '--print'], env)
    expect(plist.out).toContain('com.brokenegg.wiki-curator')
    expect(plist.out).toContain('BCUR_WORKSPACE')

    writeFileSync(join(f.p.wiki, 'wiki', 'a.md'), '바뀜\n')
    f.respond({ ...OK_RESULT, summary: 'CLI 시험' })
    const o = run(['run-once'], env)
    expect(o.code).toBe(0)
    expect(o.out).toContain('결과: ok')
    expect(o.out).toMatch(/보고서: .*\/reports\/\d{8}-\d{6}\.md/)
    expect(run(['status'], env).out).toContain('마지막 사이클:')
    expect(run(['bogus'], env).code).toBe(1)
    f.cleanup()
  })
})

describe('데몬 end-to-end (실제 감시 + 스텁 claude)', () => {
  test('시작 때 꺼져 있던 동안의 변경을 수집하고, 이후 변경은 조용한 시간 뒤 한 번만 처리한다', async () => {
    const f = makeFixture({ quietSec: 0.4, maxWaitSec: 3, healthCheckSec: 60 })
    initVault(f.p)
    // 꺼져 있던 동안의 변경
    f.write('wiki/a.md', '꺼진 동안 바뀜\n')
    f.respond({ ...OK_RESULT, summary: '시작 수집' })
    const logs: string[] = []
    const d = startDaemon(f.p, { cfg: f.cfg, log: (m) => logs.push(m), index: false, maintenance: false })
    try {
      await d.scheduler.whenIdle()
      expect(f.claudeCalls().length).toBe(1)
      expect(f.subjects()[0]).toBe('변경 수집: 파일 1개')
      expect(existsSync(f.p.daemonPid)).toBe(true)
      await sleep(300) // 감시 안정화

      // 연속 변경: 조용해진 뒤 한 번
      f.write('wiki/b.md', '1\n'); await sleep(150)
      f.write('wiki/b.md', '2\n'); await sleep(150)
      f.write('wiki/b.md', '3\n')
      await sleep(250)
      expect(f.claudeCalls().length).toBe(1) // 아직 조용한 시간 전
      for (let i = 0; i < 40 && f.claudeCalls().length < 2; i++) await sleep(100)
      await d.scheduler.whenIdle()
      expect(f.claudeCalls().length).toBe(2)

      // 무시 대상(.obsidian, 색인/, raw 의 pdf)은 깨우지 않는다
      f.write('.obsidian/workspace.json', '{}')
      f.write('색인/종류별.md', 'x')
      f.write('raw/소개서.pdf', 'bin')
      await sleep(900)
      expect(f.claudeCalls().length).toBe(2)

      // inbox 제안
      writeFileSync(join(f.p.inbox, '20261015-1030-x.md'), '### 위키 제안\n- 종류: 빠진 내용\n')
      for (let i = 0; i < 40 && f.claudeCalls().length < 3; i++) await sleep(100)
      await d.scheduler.whenIdle()
      expect(f.claudeCalls().length).toBe(3)
      expect(f.lastArgs()[1]).toContain('20261015-1030-x.md')
      expect(readdirSync(f.p.reports).length).toBe(3)
    } finally {
      d.stop()
    }
    expect(existsSync(f.p.daemonPid)).toBe(false)
    expect(logs.some((l) => l.includes('데몬 시작'))).toBe(true)
    f.cleanup()
  }, 60_000)

  test('실패하면 새 이벤트가 없어도 다음 시도 시각에 스스로 다시 시도한다', async () => {
    const f = makeFixture({ quietSec: 0.2, maxWaitSec: 2, backoffBaseSec: 1, backoffMaxSec: 1, healthCheckSec: 60 })
    initVault(f.p)
    f.write('wiki/a.md', '바뀜\n')
    f.rawResponse(JSON.stringify({ type: 'result', is_error: true, api_error_status: 529, result: 'overloaded' }), 1)
    const d = startDaemon(f.p, { cfg: f.cfg, log: () => {}, index: false, maintenance: false })
    try {
      for (let i = 0; i < 30 && f.claudeCalls().length < 1; i++) await sleep(100)
      expect(f.claudeCalls().length).toBe(1)
      f.respond(OK_RESULT) // 다음 시도부터 성공
      for (let i = 0; i < 60 && f.claudeCalls().length < 2; i++) await sleep(100)
      await d.scheduler.whenIdle()
      expect(f.claudeCalls().length).toBe(2)
      expect(loadState(f.p.stateFile).lastCycle?.outcome).toBe('ok')
    } finally {
      d.stop()
    }
    f.cleanup()
  }, 60_000)
})
