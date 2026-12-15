// 로그 한 줄 추가. 실패해도 멈추지 않는다.
import { appendFileSync } from 'node:fs'
import { ensureDir, nowIso } from './lib/fsx.ts'
import { dirname } from 'node:path'

export type Logger = (msg: string) => void

export function fileLogger(file: string, also?: (line: string) => void): Logger {
  return (msg) => {
    const line = `${nowIso()} ${msg}`
    try {
      ensureDir(dirname(file))
      appendFileSync(file, line + '\n')
    } catch { /* 로그 실패는 무시 */ }
    also?.(line)
  }
}
