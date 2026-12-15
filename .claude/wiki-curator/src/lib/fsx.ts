// 파일 유틸(pinta pipeline/src/fsx.ts 에서 필요한 것만). 모든 쓰기는 임시 파일 + rename(원자적).
import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

export function ensureDir(dir: string): string {
  mkdirSync(dir, { recursive: true })
  return dir
}

export function readJson<T = unknown>(file: string): T {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (e) {
    throw new Error(`JSON 파일을 읽을 수 없다: ${file} (${(e as NodeJS.ErrnoException).code ?? e})`)
  }
  try {
    return JSON.parse(text) as T
  } catch (e) {
    throw new Error(`JSON 파싱 실패: ${file} (${(e as Error).message})`)
  }
}

/** 없으면 undefined. 파싱 실패는 throw */
export function readJsonIf<T = unknown>(file: string): T | undefined {
  if (!existsSync(file)) return undefined
  return readJson<T>(file)
}

export function writeFileAtomic(file: string, data: string | Uint8Array, opts: { mode?: number } = {}): void {
  ensureDir(dirname(file))
  const tmp = join(dirname(file), `.${basename(file)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`)
  try {
    writeFileSync(tmp, data)
    if (opts.mode !== undefined) chmodSync(tmp, opts.mode)
    renameSync(tmp, file)
  } catch (e) {
    rmSync(tmp, { force: true })
    throw e
  }
}

export function writeJsonAtomic(file: string, obj: unknown, opts: { mode?: number } = {}): void {
  writeFileAtomic(file, JSON.stringify(obj, null, 2) + '\n', opts)
}

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

export function nowIso(): string {
  return new Date().toISOString()
}
