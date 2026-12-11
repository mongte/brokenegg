// 감시 데몬. 정해진 시각이 아니라 파일이 바뀔 때만 사이클을 깨운다(LLM 은 쓰지 않는다).
// 대상: brokenegg-doc/ 전체(.obsidian·.DS_Store·색인/·log/·raw/ 의 PPTX·PDF·임시 파일 제외), .wiki-curator/inbox/
import { statSync, watch, writeFileSync, rmSync, type FSWatcher } from 'node:fs'
import { ensureDir } from './lib/fsx.ts'
import { killLiveGroups } from './lib/proc.ts'
import { loadConfig, type Config } from './config.ts'
import { runCycle } from './cycle.ts'
import { readLockPid } from './lock.ts'
import { Scheduler } from './debounce.ts'
import { fileLogger, type Logger } from './log.ts'
import { Maintainer, BUSY_RETRY_MS } from './maintain.ts'
import { osascriptNotifier, type Notifier } from './notify.ts'
import type { WcPaths } from './paths.ts'

// ───────────── 어떤 이벤트를 받나(순수) ─────────────

const TEMP_NAME = /(^\.#)|(~$)|(\.(tmp|temp|swp|swx|swo|bak|crdownload|part)$)|(^\.~lock\.)|(^\.sb-)|(^4913$)|(^\.goutputstream-)/i

function segments(rel: string): string[] {
  return rel.split(/[\\/]+/).filter(Boolean)
}

/** brokenegg-doc/ 기준 상대 경로 */
export function acceptWikiEvent(rel: string | null): boolean {
  if (rel === null || rel === '') return true // 파일 이름을 알 수 없는 이벤트는 받는다
  const segs = segments(rel)
  if (segs.length === 0) return true
  const top = segs[0]!.normalize('NFC').toLowerCase()
  if (top === '.obsidian') return false
  // raw/ 의 PPTX·PDF 원본은 vault 에 넣지 않는다(vault.ts EXCLUDES). raw/*.md(변환본)는 받는다
  if (top === 'raw' && /\.(pptx|pdf)$/i.test(segs[segs.length - 1]!)) return false
  // 색인/·log/ 는 코드가 만드는 생성물이다. 이벤트로 받으면 "색인 갱신" 이 스스로 사이클을 다시 깨운다(log.md 는 사람·에이전트가 덧붙이는 파일이라 받는다)
  if (top === '색인' || top === 'log') return false
  const base = segs[segs.length - 1]!
  if (base === '.DS_Store') return false
  if (segs.some((s) => TEMP_NAME.test(s))) return false
  return true
}

/** inbox/ 기준 상대 경로 */
export function acceptInboxEvent(rel: string | null): boolean {
  if (rel === null || rel === '') return true
  const segs = segments(rel)
  const base = segs[segs.length - 1] ?? ''
  if (base === '.DS_Store' || base.startsWith('.')) return false
  return !TEMP_NAME.test(base)
}

export interface WatchTarget {
  name: string
  dir: string
  accept: (rel: string | null) => boolean
}

export function watchTargets(p: Pick<WcPaths, 'wiki' | 'inbox'>): WatchTarget[] {
  return [
    { name: 'wiki', dir: p.wiki, accept: acceptWikiEvent },
    { name: 'inbox', dir: p.inbox, accept: acceptInboxEvent },
  ]
}

// ───────────── 감시 묶음 ─────────────

interface Live { watcher: FSWatcher; ino: number }

/** 감시를 걸고, 끊기면(폴더 재생성·오류) 점검 주기마다 다시 건다. 다시 걸 때는 놓친 변경이 있을 수 있어 이벤트를 한 번 낸다 */
export class WatchSet {
  private live = new Map<string, Live>()
  private timer: ReturnType<typeof setInterval> | null = null
  private stopped = false

  constructor(private targets: WatchTarget[], private onEvent: (name: string, rel: string | null) => void, private log: Logger = () => {}) {}

  start(healthMs: number): void {
    this.check(false)
    this.timer = setInterval(() => this.check(true), healthMs)
  }

  stop(): void {
    this.stopped = true
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    for (const l of this.live.values()) { try { l.watcher.close() } catch { /* 이미 닫힘 */ } }
    this.live.clear()
  }

  names(): string[] {
    return [...this.live.keys()]
  }

  /** 테스트용: 점검을 지금 한 번 한다 */
  check(notifyOnRewatch: boolean): void {
    if (this.stopped) return
    for (const t of this.targets) {
      const cur = this.live.get(t.name)
      let ino: number | undefined
      try { ino = statSync(t.dir).ino } catch { ino = undefined }
      if (cur && ino !== undefined && cur.ino === ino) continue
      if (cur) {
        try { cur.watcher.close() } catch { /* 이미 닫힘 */ }
        this.live.delete(t.name)
        this.log(`감시 끊김: ${t.name} (${t.dir}) — ${ino === undefined ? '폴더가 없다' : '폴더가 다시 만들어졌다'}`)
      }
      if (ino === undefined) continue
      try {
        const w = watch(t.dir, { recursive: true, persistent: true }, (_ev, filename) => {
          const rel = filename === null || filename === undefined ? null : String(filename)
          if (t.accept(rel)) this.onEvent(t.name, rel)
        })
        w.on('error', (e) => {
          this.log(`감시 오류: ${t.name}: ${(e as Error).message}`)
          try { w.close() } catch { /* 닫힘 */ }
          if (this.live.get(t.name)?.watcher === w) this.live.delete(t.name)
        })
        this.live.set(t.name, { watcher: w, ino })
        this.log(`감시 시작: ${t.name} (${t.dir})`)
        if (notifyOnRewatch) this.onEvent(t.name, null)
      } catch (e) {
        this.log(`감시 실패: ${t.name}: ${(e as Error).message}`)
      }
    }
  }
}

// ───────────── 데몬 ─────────────

export interface DaemonHandle { stop: () => void; scheduler: Scheduler; watchSet: WatchSet; maintainer?: Maintainer }

export interface DaemonOpts {
  log?: Logger
  cfg?: Config
  startupCycle?: boolean
  /** false 면 사이클 끝의 색인 갱신을 하지 않는다(테스트용) */
  index?: boolean
  /** false 면 심장 박동·알림을 하지 않는다(테스트용). 기본 true */
  maintenance?: boolean
  /** 시계. 기본 실제 시계 */
  now?: () => Date
  /** 알림 보내기. 기본 osascript */
  notifier?: Notifier
}

export function startDaemon(p: WcPaths, opts: DaemonOpts = {}): DaemonHandle {
  const log = opts.log ?? fileLogger(p.curatorLog, (l) => console.log(l))
  ensureDir(p.home)
  ensureDir(p.inbox)
  ensureDir(p.logs)
  writeFileSync(p.daemonPid, `${process.pid}\n`)
  let cfg = opts.cfg ?? loadConfig(p.configFile)
  log(`데몬 시작 pid=${process.pid} 모드=${cfg.mode} 조용한 시간=${cfg.quietSec}초 최대 대기=${cfg.maxWaitSec}초`)

  const scheduler = new Scheduler({
    quietMs: cfg.quietSec * 1000,
    maxWaitMs: cfg.maxWaitSec * 1000,
    onError: (e) => log(`사이클 예외: ${(e as Error).stack ?? e}`),
    run: async () => {
      // 사이클마다 설정을 다시 읽는다(모드 변경이 바로 적용된다). 잘못된 설정이면 이전 값으로 간다
      try { cfg = loadConfig(p.configFile) } catch (e) { log(`config.json 오류, 이전 설정을 쓴다: ${(e as Error).message}`) }
      const r = await runCycle({ paths: p, cfg, log, index: opts.index })
      // 다른 실행(run-once 등)이 잠금을 쥐고 있어 건너뛴 사이클은 잠시 뒤 다시 본다(새 이벤트가 없으면 영영 안 돈다)
      const retryAtMs = r.retryAtMs ?? (r.status === 'busy' ? Date.now() + BUSY_RETRY_MS : undefined)
      if (maintainer) { maintainer.heartbeat(); void maintainer.checkNotices().catch(() => {}) }
      return { retryAtMs }
    },
  })
  const loadCfgNow = (): Config => loadConfig(p.configFile)
  const maintainer = opts.maintenance === false ? undefined : new Maintainer({
    paths: p,
    loadCfg: () => { try { return loadCfgNow() } catch { return cfg } },
    now: opts.now,
    log,
    notifier: opts.notifier ?? osascriptNotifier,
  })
  const watchSet = new WatchSet(watchTargets(p), (name, rel) => {
    scheduler.touch()
    if (rel) log(`변경 감지: ${name}/${rel}`)
  }, log)
  watchSet.start(Math.max(1, cfg.healthCheckSec) * 1000)
  let tickTimer: ReturnType<typeof setInterval> | undefined
  if (maintainer) {
    // 박동을 먼저 쓴다(비정상 종료 알림 판단은 직전 status.json 을 보므로 startup 이 그 뒤에 덮어쓴다)
    void maintainer.startup().catch((e) => log(`시작 점검 예외: ${(e as Error).message}`))
    tickTimer = setInterval(() => { void maintainer.tick() }, Math.max(1, cfg.healthCheckSec) * 1000)
  }

  const stop = () => {
    if (tickTimer) clearInterval(tickTimer)
    maintainer?.stop()
    scheduler.stop()
    watchSet.stop()
    try { killLiveGroups(5000) } catch { /* 없음 */ }
    try { rmSync(p.daemonPid, { force: true }) } catch { /* 무시 */ }
    try { if (readLockPid(p.lockPid) === process.pid) rmSync(p.lockDir, { recursive: true, force: true }) } catch { /* 무시 */ }
    log('데몬 종료')
  }
  if (opts.startupCycle !== false) scheduler.runNow()
  return { stop, scheduler, watchSet, maintainer }
}
