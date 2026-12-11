// RT/status.json: 데몬 심장 박동. 상태 표시줄 조각(bin/statusline-segment)과 `bcur status` 가 읽는다.
// 데몬이 healthCheckSec(기본 30초)마다 덮어쓴다. 2분 넘게 갱신이 없으면 표시줄이 "멈춤" 으로 바꾼다.
import { join } from 'node:path'
import { readJsonIf, writeJsonAtomic } from './lib/fsx.ts'
import type { Config } from './config.ts'
import type { WcPaths } from './paths.ts'
import type { State } from './state.ts'

export const statusFileOf = (p: Pick<WcPaths, 'home'>): string => join(p.home, 'status.json')
export const notifyStateFileOf = (p: Pick<WcPaths, 'home'>): string => join(p.home, 'notify-state.json')

export interface StatusFile {
  pid: number
  /** 마지막 심장 박동(ISO) */
  heartbeatAt: string
  /** heartbeatAt 의 epoch 초. 상태 표시줄 셸 조각이 날짜 파싱 없이 비교하려고 함께 둔다 */
  heartbeatEpoch: number
  mode: string
  lastCycle?: { at: string; outcome: string; detail: string }
  consecutiveFailures: number
  /** 정상 종료 때만 들어간다(stop). 없고 박동만 멈췄으면 비정상 종료 */
  stoppedAt?: string
}

export function buildStatus(o: { pid: number; now: Date; cfg: Pick<Config, 'mode'>; state: State }): StatusFile {
  const lc = o.state.lastCycle
  return {
    pid: o.pid,
    heartbeatAt: o.now.toISOString(),
    heartbeatEpoch: Math.floor(o.now.getTime() / 1000),
    mode: o.cfg.mode,
    lastCycle: lc ? { at: lc.at, outcome: lc.outcome, detail: lc.detail } : undefined,
    consecutiveFailures: o.state.failures,
  }
}

export function writeStatus(p: Pick<WcPaths, 'home'>, s: StatusFile): void {
  writeJsonAtomic(statusFileOf(p), s)
}

export function readStatus(p: Pick<WcPaths, 'home'>): StatusFile | undefined {
  try { return readJsonIf<StatusFile>(statusFileOf(p)) } catch { return undefined }
}
