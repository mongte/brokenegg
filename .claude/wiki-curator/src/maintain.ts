// 데몬의 "시계로 도는 일": 심장 박동(status.json)과 실패·비정상 종료·회복 알림.
// (pinta 판에 있던 사용 데이터 수집·주간 개선·매일 구조 정리는 v1 에서 뺐다. README 「v1 에서 뺀 것」)
// 시계(now)와 알림(notifier)을 주입받아 시험에서 시간을 건너뛸 수 있다.
import { pidAlive } from './lib/pidalive.ts'
import { loadState } from './state.ts'
import { loadConfig, type Config } from './config.ts'
import type { Logger } from './log.ts'
import { evalCrash, evalFailure, loadNotifyState, saveNotifyState, type Notifier } from './notify.ts'
import type { WcPaths } from './paths.ts'
import { buildStatus, notifyStateFileOf, readStatus, writeStatus } from './status.ts'

/** 다른 일이 잠금을 쥐고 있어(busy) 못 돌았을 때 다시 보는 간격 */
export const BUSY_RETRY_MS = 60_000

export interface MaintainDeps {
  paths: WcPaths
  /** 점검마다 설정을 다시 읽는다. 읽기 실패면 직전 설정을 쓴다 */
  loadCfg?: () => Config
  now?: () => Date
  log?: Logger
  notifier: Notifier
  pid?: number
}

export class Maintainer {
  private stopped = false
  private cfgCache: Config | undefined
  private readonly pid: number

  constructor(private d: MaintainDeps) {
    this.pid = d.pid ?? process.pid
  }

  private now(): Date { return this.d.now ? this.d.now() : new Date() }
  private log(m: string): void { (this.d.log ?? (() => {}))(m) }

  private cfg(): Config {
    try { this.cfgCache = this.d.loadCfg ? this.d.loadCfg() : loadConfig(this.d.paths.configFile) } catch (e) { this.log(`config.json 오류, 이전 설정을 쓴다: ${(e as Error).message}`) }
    return this.cfgCache ?? loadConfig(this.d.paths.configFile)
  }

  /** 켜질 때 한 번: 직전 실행이 정상 종료가 아니었으면(박동이 멈췄는데 stoppedAt 이 없고 그 프로세스가 없다) 알린다 */
  async startup(): Promise<void> {
    const prev = readStatus(this.d.paths)
    const crashed = !!prev && !prev.stoppedAt && prev.pid !== this.pid && !(typeof prev.pid === 'number' && pidAlive(prev.pid))
    if (crashed) this.log(`직전 실행(pid ${prev!.pid}, 마지막 박동 ${prev!.heartbeatAt})이 정상 종료 없이 끝났다`)
    await this.notify((st, nowIso) => evalCrash(st, crashed, nowIso))
    this.heartbeat()
  }

  failureCount(): number {
    return loadState(this.d.paths.stateFile).failures
  }

  heartbeat(): void {
    if (this.stopped) return
    try {
      const st = loadState(this.d.paths.stateFile)
      writeStatus(this.d.paths, buildStatus({ pid: this.pid, now: this.now(), cfg: this.cfg(), state: st }))
    } catch (e) { this.log(`status.json 쓰기 실패: ${(e as Error).message}`) }
  }

  /** 정상 종료 표시를 남긴다(다음에 켜질 때 비정상 종료로 보지 않는다) */
  stop(): void {
    if (this.stopped) return
    this.stopped = true
    try {
      const st = loadState(this.d.paths.stateFile)
      writeStatus(this.d.paths, { ...buildStatus({ pid: this.pid, now: this.now(), cfg: this.cfg(), state: st }), stoppedAt: this.now().toISOString() })
    } catch { /* 무시 */ }
  }

  private async notify(f: (st: ReturnType<typeof loadNotifyState>, nowIso: string) => { state: ReturnType<typeof loadNotifyState>; notice?: { title: string; body: string } }): Promise<void> {
    const cfg = this.cfg()
    if (!cfg.notify) return
    const file = notifyStateFileOf(this.d.paths)
    const r = f(loadNotifyState(file), this.now().toISOString())
    saveNotifyState(file, r.state)
    if (r.notice) {
      this.log(`알림: ${r.notice.title} — ${r.notice.body}`)
      try { await this.d.notifier(r.notice.title, r.notice.body) } catch { /* 알림 실패는 무시 */ }
    }
  }

  /** 연속 실패가 처음 2회에 닿으면 한 번, 정상으로 돌아오면 한 번 */
  async checkNotices(): Promise<void> {
    const st = loadState(this.d.paths.stateFile)
    const detail = st.lastCycle?.outcome === 'failed' ? `정리 사이클: ${st.lastCycle.detail}` : ''
    await this.notify((n, nowIso) => evalFailure(n, st.failures, detail, nowIso))
  }

  /** healthCheckSec 마다 부른다: 박동 → 알림 판단 */
  async tick(): Promise<void> {
    this.heartbeat()
    try { await this.checkNotices() } catch (e) { this.log(`점검 예외: ${(e as Error).stack ?? e}`) }
  }
}
