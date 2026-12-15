// mkdir 락 + pid 파일. 사이클은 한 번에 하나만 돈다.
// pid 가 죽었거나 락이 너무 오래됐으면 회수한다. pidAlive 는 lib/pidalive.ts.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { ensureDir } from './lib/fsx.ts'
import { pidAlive } from './lib/pidalive.ts'

export type LockResult = { ok: true; release: () => void } | { ok: false; holderPid?: number; reason: string }

const PIDLESS_GRACE_MS = 30_000

export function readLockPid(pidFile: string): number | undefined {
  try {
    const n = Number(readFileSync(pidFile, 'utf8').trim())
    return Number.isInteger(n) && n > 0 ? n : undefined
  } catch { return undefined }
}

/** staleMs: 이보다 오래된 락은 pid 가 살아 있어도(pid 재사용) 회수한다 */
export function acquireLock(lockDir: string, pidFile: string, staleMs: number): LockResult {
  ensureDir(dirname(lockDir))
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      mkdirSync(lockDir)
      writeFileSync(pidFile, `${process.pid}\n`)
      let released = false
      return {
        ok: true,
        release: () => {
          if (released) return
          released = true
          if (readLockPid(pidFile) === process.pid) rmSync(lockDir, { recursive: true, force: true })
        },
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
    const holder = readLockPid(pidFile)
    let age = Infinity
    try { age = Date.now() - statSync(lockDir).mtimeMs } catch { /* 사라졌으면 재시도 */ }
    if (holder !== undefined && pidAlive(holder) && age < staleMs) return { ok: false, holderPid: holder, reason: `다른 사이클이 돌고 있다(pid ${holder})` }
    if (holder === undefined && age < PIDLESS_GRACE_MS) return { ok: false, reason: '락 생성 중(pid 파일 없음)' }
    rmSync(lockDir, { recursive: true, force: true })
  }
  return { ok: false, reason: '락 회수 후에도 획득 실패' }
}
