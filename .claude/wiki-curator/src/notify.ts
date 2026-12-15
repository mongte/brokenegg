// macOS 알림(osascript). 사람에게는 문제가 있을 때만 알린다: 연속 실패가 처음 2회에 닿을 때, 비정상 종료 뒤 다시 떴을 때, 회복했을 때.
// 같은 상태로 반복 알림하지 않는다 — 상태는 RT/notify-state.json 에 있고, 판단(evalFailure·evalCrash)은 순수 함수다.
import { execFile } from 'node:child_process'
import { readJsonIf, writeJsonAtomic } from './lib/fsx.ts'

/** 알림을 보내는 함수. 시험은 가짜를 끼운다. 던지지 않는다 */
export type Notifier = (title: string, body: string) => void | Promise<void>

export interface NotifyState {
  /** 지금 "실패 중" 알림을 보낸 상태인가 */
  failing: boolean
  failingSince?: string
  /** 비정상 종료 알림을 마지막으로 보낸 시각(ISO). 죽었다 살아나기를 반복해도 이 간격 안에서는 다시 알리지 않는다 */
  lastCrashNoticeAt?: string
}

export const FAILURE_THRESHOLD = 2
/** 비정상 종료 알림 사이 최소 간격 */
export const CRASH_NOTICE_GAP_MS = 3_600_000

/** AppleScript 문자열 리터럴 안에 넣을 수 있게: 줄바꿈·제어 문자 제거, \ 와 " 이스케이프, 길이 자름 */
export function escapeAppleScript(s: string, max = 200): string {
  const flat = s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  const cut = flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
  return cut.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

export function notificationScript(title: string, body: string): string {
  return `display notification "${escapeAppleScript(body)}" with title "${escapeAppleScript(title, 60)}"`
}

/** 실제 알림: osascript -e. 실패·시간 초과(5초)는 삼킨다(알림 때문에 데몬이 죽으면 안 된다) */
export const osascriptNotifier: Notifier = (title, body) =>
  new Promise<void>((resolve) => {
    try {
      const c = execFile('osascript', ['-e', notificationScript(title, body)], { timeout: 5000 }, () => resolve())
      c.on('error', () => resolve())
    } catch { resolve() }
  })

export function loadNotifyState(file: string): NotifyState {
  let j: Partial<NotifyState> | undefined
  try { j = readJsonIf<Partial<NotifyState>>(file) } catch { j = undefined }
  return { failing: j?.failing === true, failingSince: typeof j?.failingSince === 'string' ? j.failingSince : undefined, lastCrashNoticeAt: typeof j?.lastCrashNoticeAt === 'string' ? j.lastCrashNoticeAt : undefined }
}

export function saveNotifyState(file: string, s: NotifyState): void {
  try { writeJsonAtomic(file, s) } catch { /* 알림 상태 저장 실패는 무시(다음 틱에 다시 판단) */ }
}

export interface Notice { title: string; body: string }

/** 연속 실패 수가 임계에 처음 닿으면 한 번, 이미 알렸으면 침묵, 풀리면 회복 한 번 */
export function evalFailure(prev: NotifyState, failures: number, detail: string, nowIso: string): { state: NotifyState; notice?: Notice } {
  if (failures >= FAILURE_THRESHOLD) {
    if (prev.failing) return { state: prev }
    return {
      state: { ...prev, failing: true, failingSince: nowIso },
      notice: { title: '브로큰에그 위키 자동 정리 실패', body: `연속 ${failures}회 실패했다. ${detail || ''}`.trim() },
    }
  }
  if (prev.failing && failures === 0) {
    return { state: { ...prev, failing: false, failingSince: undefined }, notice: { title: '브로큰에그 위키 자동 정리', body: '다시 정상이다.' } }
  }
  // 1회 실패로 내려왔거나(아직 회복 아님) 처음부터 정상: 상태 유지
  return { state: prev }
}

/** 비정상 종료 뒤 다시 떴을 때 한 번. 최근에 이미 알렸으면(죽었다 살아나기 반복) 침묵 */
export function evalCrash(prev: NotifyState, previousRunCrashed: boolean, nowIso: string): { state: NotifyState; notice?: Notice } {
  if (!previousRunCrashed) return { state: prev }
  const last = prev.lastCrashNoticeAt ? Date.parse(prev.lastCrashNoticeAt) : NaN
  if (Number.isFinite(last) && Date.parse(nowIso) - last < CRASH_NOTICE_GAP_MS) return { state: prev }
  return {
    state: { ...prev, lastCrashNoticeAt: nowIso },
    notice: { title: '브로큰에그 위키 자동 정리 재시작', body: '정리 프로그램이 비정상 종료된 뒤 다시 시작했다. logs/curator.log 를 확인한다.' },
  }
}
