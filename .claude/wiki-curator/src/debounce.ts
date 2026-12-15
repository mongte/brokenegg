// 조용한 시간(quiet)과 최대 대기(maxWait)로 "언제 사이클을 돌리나"를 정한다.
// 순수 함수 computeDue + 타이머를 쥔 Scheduler. 테스트는 짧은 ms 로 실제 타이머를 쓴다.

/** 이벤트 묶음의 실행 예정 시각(ms). 마지막 이벤트 뒤 quiet 이 지나거나, 첫 이벤트 뒤 maxWait 이 지나면 */
export function computeDue(firstAt: number, lastAt: number, quietMs: number, maxWaitMs: number): number {
  return Math.min(lastAt + quietMs, firstAt + maxWaitMs)
}

export interface SchedulerOpts {
  quietMs: number
  maxWaitMs: number
  /** 사이클을 돌린다. retryAtMs 를 돌려주면 그 시각 전에는 다시 돌지 않고, 그 시각에 한 번 더 돈다 */
  run: () => Promise<{ retryAtMs?: number } | void>
  now?: () => number
  onError?: (e: unknown) => void
}

export class Scheduler {
  private first: number | null = null
  private last: number | null = null
  private retryAt: number | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private running = false
  private stopped = false
  private idle: Array<() => void> = []
  private readonly now: () => number

  constructor(private o: SchedulerOpts) {
    this.now = o.now ?? Date.now
  }

  /** 변경 이벤트가 왔다 */
  touch(): void {
    if (this.stopped) return
    const t = this.now()
    if (this.first === null) this.first = t
    this.last = t
    if (!this.running) this.arm()
  }

  /** 지금 바로 한 번 돈다(시작 시 수집용). 도는 중이면 끝난 뒤 조용한 시간을 기다린다 */
  runNow(): void {
    if (this.stopped) return
    if (this.running) { this.touch(); return }
    this.fire()
  }

  stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  /** 테스트용: 도는 중이 아니고 예약도 없을 때까지 기다린다 */
  whenIdle(): Promise<void> {
    if (!this.running && this.first === null && this.retryAt === null) return Promise.resolve()
    return new Promise((res) => this.idle.push(res))
  }

  get pending(): boolean {
    return this.first !== null || this.retryAt !== null
  }

  private arm(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.stopped || this.first === null || this.last === null) return
    let due = computeDue(this.first, this.last, this.o.quietMs, this.o.maxWaitMs)
    if (this.retryAt !== null) due = Math.max(due, this.retryAt)
    this.timer = setTimeout(() => this.fire(), Math.max(0, due - this.now()))
  }

  private fire(): void {
    if (this.stopped) return
    this.timer = null
    this.running = true
    this.first = null
    this.last = null
    this.retryAt = null
    this.o.run()
      .then((r) => {
        const retry = r && typeof r === 'object' ? r.retryAtMs : undefined
        if (retry !== undefined && retry > this.now()) {
          // 실패 뒤 재시도: 새 이벤트가 없어도 그 시각에 한 번 더 돈다
          this.retryAt = retry
          const t = this.now()
          if (this.first === null) this.first = t
          if (this.last === null) this.last = t
        }
      })
      .catch((e) => this.o.onError?.(e))
      .finally(() => {
        this.running = false
        if (this.first !== null) this.arm() // 도는 동안 생긴 이벤트(또는 재시도)를 다시 판단한다
        else this.flushIdle()
      })
  }

  private flushIdle(): void {
    const waiters = this.idle
    this.idle = []
    for (const w of waiters) w()
  }
}
