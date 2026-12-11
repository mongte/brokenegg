// config.json 읽기·검증. 모드·조용한 시간·최대 대기·모델·시간 상한이 여기 있다(state.json 이 아니다).
import { existsSync, readFileSync } from 'node:fs'
import { writeJsonAtomic } from './lib/fsx.ts'

export type Mode = 'preview' | 'apply'

export interface Config {
  mode: Mode
  /** 마지막 이벤트 뒤 이만큼 조용하면 사이클을 돈다 */
  quietSec: number
  /** 계속 바뀌어도 첫 이벤트 뒤 이만큼이면 돈다 */
  maxWaitSec: number
  model: string
  effort: string
  /** claude 실행 시간 상한(분). 넘으면 끈다 */
  timeoutMin: number
  /** claude 한 번의 비용 상한(USD). 0 이하면 플래그를 걸지 않는다 */
  maxBudgetUsd: number
  lintIntervalHours: number
  backoffBaseSec: number
  backoffMaxSec: number
  /** 감시 상태 점검 주기. 데몬 심장 박동(status.json)도 이 주기로 쓴다 */
  healthCheckSec: number
  /** false 면 macOS 알림을 보내지 않는다(실패·비정상 종료·회복) */
  notify: boolean
}

export const DEFAULT_CONFIG: Config = {
  mode: 'preview',
  quietSec: 180,
  maxWaitSec: 1800,
  model: 'sonnet',
  effort: 'medium',
  timeoutMin: 20,
  maxBudgetUsd: 3,
  lintIntervalHours: 24,
  backoffBaseSec: 120,
  backoffMaxSec: 3600,
  healthCheckSec: 30,
  notify: true,
}

const NUM_KEYS = ['quietSec', 'maxWaitSec', 'timeoutMin', 'maxBudgetUsd', 'lintIntervalHours', 'backoffBaseSec', 'backoffMaxSec', 'healthCheckSec'] as const
const BOOL_KEYS = ['notify'] as const

export function readRawConfig(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {}
  let j: unknown
  try { j = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { throw new Error(`config.json 파싱 실패: ${file} (${(e as Error).message})`) }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error(`config.json 이 객체가 아니다: ${file}`)
  return j as Record<string, unknown>
}

/** 읽어서 기본값과 합치고 검증한다. 모르는 값이면 던진다(조용히 기본값으로 바꾸지 않는다) */
export function loadConfig(file: string): Config {
  const raw = readRawConfig(file)
  const cfg: Config = { ...DEFAULT_CONFIG }
  if (raw.mode !== undefined) {
    if (raw.mode !== 'preview' && raw.mode !== 'apply') throw new Error(`config.json mode 는 preview 또는 apply 여야 한다(지금 ${JSON.stringify(raw.mode)})`)
    cfg.mode = raw.mode
  }
  for (const k of NUM_KEYS) {
    if (raw[k] === undefined) continue
    const v = raw[k]
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new Error(`config.json ${k} 는 0 이상의 숫자여야 한다(지금 ${JSON.stringify(v)})`)
    cfg[k] = v
  }
  for (const k of BOOL_KEYS) {
    if (raw[k] === undefined) continue
    if (typeof raw[k] !== 'boolean') throw new Error(`config.json ${k} 는 true 또는 false 여야 한다(지금 ${JSON.stringify(raw[k])})`)
    cfg[k] = raw[k] as boolean
  }
  for (const k of ['model', 'effort'] as const) {
    if (raw[k] === undefined) continue
    if (typeof raw[k] !== 'string' || !(raw[k] as string).trim()) throw new Error(`config.json ${k} 는 비어 있지 않은 문자열이어야 한다`)
    cfg[k] = raw[k] as string
  }
  return cfg
}

/** mode 만 바꿔 쓴다(다른 키는 그대로) */
export function setMode(file: string, mode: Mode): void {
  const raw = readRawConfig(file)
  writeJsonAtomic(file, { ...raw, mode })
}
