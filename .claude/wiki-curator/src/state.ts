// state.json: 마지막 사이클, 다음 시도 시각, 이미 처리한 제안 파일의 해시.
// 모드는 여기 두지 않는다(config.json 이 정본).
import { readJsonIf, writeJsonAtomic } from './lib/fsx.ts'

export interface ProposalMark {
  /** 반영(apply)을 끝낸 내용의 해시 */
  applied?: string
  /** 미리보기(preview)로 본 내용의 해시 */
  previewed?: string
}

export interface LastCycle {
  at: string
  mode: string
  outcome: 'idle' | 'ok' | 'failed' | 'busy' | 'backoff'
  detail: string
  report?: string
  commit?: string
}

export interface State {
  version: 1
  /** claude 가 입력으로 본 마지막 vault 커밋. 다음 입력은 여기서 HEAD 까지다 */
  lastCuratedCommit?: string
  lastLintAt?: string
  lastCycle?: LastCycle
  /** 이 시각(ISO) 전에는 다시 시도하지 않는다 */
  nextAttemptAt?: string
  failures: number
  proposals: Record<string, ProposalMark>
}

export const emptyState = (): State => ({ version: 1, failures: 0, proposals: {} })

export function loadState(file: string): State {
  let j: Partial<State> | undefined
  try { j = readJsonIf<Partial<State>>(file) } catch { j = undefined } // 깨졌으면 새로 시작
  const s = emptyState()
  if (!j || typeof j !== 'object') return s
  return {
    ...s,
    ...j,
    version: 1,
    failures: typeof j.failures === 'number' ? j.failures : 0,
    proposals: j.proposals && typeof j.proposals === 'object' ? j.proposals : {},
  }
}

export function saveState(file: string, s: State): void {
  writeJsonAtomic(file, s)
}

/** 지수 대기: base * 2^(failures-1), 최대 max (초) */
export function backoffSec(failures: number, baseSec: number, maxSec: number): number {
  const n = Math.max(1, failures)
  return Math.min(maxSec, baseSec * 2 ** (n - 1))
}
