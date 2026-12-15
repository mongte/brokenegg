// 프로세스 실행과 모델 환경(pinta pipeline/src/proc.ts 에서 필요한 것만).
// detached 로 띄워 프로세스 그룹 단위로 죽인다(시간 초과 SIGTERM → 10초 뒤 SIGKILL).
// ppl 이 신호로 죽으면 살아 있는 자식 그룹을 함께 치운다(detached 자식은 부모가 죽어도 남고, 제한 시간 타이머는 부모 안에 있다).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createWriteStream, rmSync, writeFileSync, type WriteStream } from 'node:fs'
import { dirname } from 'node:path'
import { DEFAULT_PATH } from './defaults.ts'
import { ensureDir, nowIso } from './fsx.ts'

export type Env = Record<string, string>

export interface ProcOpts {
  cwd?: string
  env?: Env
  timeoutMs?: number
  /** stdout/stderr 를 이 파일에 이어 쓴다 */
  logFile?: string
  input?: string
  /** 실행 중 그룹 리더 pid 를 적어 둔다(ppl stop 용) */
  pidFile?: string
  /** SIGTERM 뒤 SIGKILL 까지 유예(기본 10초) */
  killGraceMs?: number
  /** 리더가 끝난 뒤 남은 그룹 프로세스 정리(기본 true) */
  killGroupOnExit?: boolean
  /** 메모리에 보관할 출력 상한(바이트, 넘으면 앞부분 버림) */
  maxBuffer?: number
}

export interface ProcResult {
  code: number | null
  signal: string | null
  stdout: string
  stderr: string
  timedOut: boolean
  durationMs: number
  /** spawn 자체 실패(ENOENT 등) */
  error?: string
}

class Tail {
  private chunks: Buffer[] = []
  private size = 0
  constructor(private cap: number) {}
  push(b: Buffer) {
    this.chunks.push(b)
    this.size += b.length
    while (this.size > this.cap && this.chunks.length > 1) this.size -= this.chunks.shift()!.length
  }
  toString() {
    return Buffer.concat(this.chunks).toString('utf8')
  }
}

function killGroup(pid: number | undefined, sig: NodeJS.Signals): void {
  if (!pid) return
  try {
    process.kill(-pid, sig)
  } catch {
    /* 이미 없음 */
  }
}

/** 이 프로세스가 띄운, 아직 끝나지 않은 자식 그룹(리더 pid) */
const liveGroups = new Set<number>()

export function liveChildGroups(): number[] {
  return [...liveGroups]
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** 그룹에 좀비가 아닌 프로세스가 남았나. kill(-pgid, 0) 은 거두지 않은 좀비 리더도 살아 있다고 본다 */
export function groupAlive(pgid: number): boolean {
  const r = spawnSync('/bin/ps', ['-A', '-o', 'pgid=,stat='], { encoding: 'utf8', timeout: 10_000 })
  if (r.status !== 0) {
    try { process.kill(-pgid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' }
  }
  return r.stdout.split('\n').some((l) => {
    const [pg, st] = l.trim().split(/\s+/)
    return Number(pg) === pgid && !!st && !st.startsWith('Z')
  })
}

/** 그룹들에 SIGTERM → 최대 graceMs 기다린 뒤 남은 그룹 SIGKILL. 동기(신호 처리 중 다른 코드가 끼어들지 않게) */
export function killGroupsSync(pids: number[], graceMs: number): void {
  for (const p of pids) killGroup(p, 'SIGTERM')
  const until = Date.now() + graceMs
  let left = pids.filter(groupAlive)
  while (left.length && Date.now() < until) {
    sleepSync(100)
    left = left.filter(groupAlive)
  }
  for (const p of left) killGroup(p, 'SIGKILL')
}

/** ppl 이 신호로 끝날 때: 살아 있는 자식 그룹을 모두 끝낸다. 끝낸 리더 pid 목록 */
export function killLiveGroups(graceMs = 5_000): number[] {
  const pids = [...liveGroups]
  killGroupsSync(pids, graceMs)
  liveGroups.clear()
  return pids
}

export function runProc(cmd: string, args: string[], opts: ProcOpts = {}): Promise<ProcResult> {
  const started = Date.now()
  const grace = opts.killGraceMs ?? 10_000
  const out = new Tail(opts.maxBuffer ?? 32 * 1024 * 1024)
  const err = new Tail(opts.maxBuffer ?? 32 * 1024 * 1024)
  let log: WriteStream | undefined
  if (opts.logFile) {
    ensureDir(dirname(opts.logFile))
    log = createWriteStream(opts.logFile, { flags: 'a' })
    log.write(`# ${nowIso()} $ ${[cmd, ...args].map(shq).join(' ')}${opts.cwd ? `  (cwd ${opts.cwd})` : ''}\n`)
  }

  return new Promise<ProcResult>((resolvePromise) => {
    let timedOut = false
    let exitCode: number | null = null
    let exitSignal: string | null = null
    let spawnError: string | undefined
    let settled = false
    const timers: ReturnType<typeof setTimeout>[] = []

    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: opts.env ?? pplEnv(),
      detached: true,
      stdio: [opts.input !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    })
    const pid = child.pid
    if (pid) liveGroups.add(pid)

    if (pid && opts.pidFile) {
      try {
        ensureDir(dirname(opts.pidFile))
        writeFileSync(opts.pidFile, `${pid}\n`)
      } catch { /* 무시 */ }
    }

    child.stdout?.on('data', (b: Buffer) => { out.push(b); log?.write(b) })
    child.stderr?.on('data', (b: Buffer) => { err.push(b); log?.write(b) })
    if (opts.input !== undefined && child.stdin) {
      child.stdin.on('error', () => { /* 조기 종료한 자식의 EPIPE 무시 */ })
      child.stdin.end(opts.input)
    }

    if (opts.timeoutMs && opts.timeoutMs > 0) {
      timers.push(setTimeout(() => {
        timedOut = true
        log?.write(`\n# ${nowIso()} 제한 시간 초과(${opts.timeoutMs}ms) → 프로세스 그룹 SIGTERM\n`)
        killGroup(pid, 'SIGTERM')
        timers.push(setTimeout(() => killGroup(pid, 'SIGKILL'), grace))
      }, opts.timeoutMs))
    }

    const finish = () => {
      if (settled) return
      settled = true
      for (const t of timers) clearTimeout(t)
      if (pid) liveGroups.delete(pid)
      if (opts.pidFile) rmSync(opts.pidFile, { force: true })
      const result: ProcResult = {
        code: exitCode,
        signal: exitSignal,
        stdout: out.toString(),
        stderr: err.toString(),
        timedOut,
        durationMs: Date.now() - started,
        ...(spawnError ? { error: spawnError } : {}),
      }
      if (log) {
        log.end(`\n# ${nowIso()} exit=${exitCode ?? 'null'} signal=${exitSignal ?? '-'}${timedOut ? ' timedOut' : ''} ${result.durationMs}ms\n`, () => resolvePromise(result))
      } else resolvePromise(result)
    }

    child.on('error', (e) => {
      spawnError = `${e.message}`
      err.push(Buffer.from(`${e.message}\n`))
      exitCode = null
      finish()
    })
    child.on('exit', (code, signal) => {
      exitCode = code
      exitSignal = signal
      if (opts.killGroupOnExit !== false) killGroup(pid, 'SIGTERM')
      // 손자 프로세스가 파이프를 붙잡고 있으면 close 가 안 온다 → 잠깐 기다린 뒤 강제 종료
      timers.push(setTimeout(() => {
        killGroup(pid, 'SIGKILL')
        child.stdout?.destroy()
        child.stderr?.destroy()
        finish()
      }, 3_000))
    })
    child.on('close', () => finish())
  })
}

/** ppl 자체 환경: process.env + PATH 보강(launchd 에서도 bun/git/gh 를 찾게) */
export function pplEnv(extra: Env = {}): Env {
  const env: Env = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v
  const have = (env.PATH ?? '').split(':').filter(Boolean)
  for (const p of DEFAULT_PATH.split(':')) if (!have.includes(p)) have.push(p)
  env.PATH = have.join(':')
  return { ...env, ...extra }
}

// DESIGN §9.1 제거 목록(+ SLACK_* 접두). 모델 환경은 아래 허용 목록으로 만들므로 이 이름들은 애초에 들어가지 않는다(문서·테스트용)
export const MODEL_ENV_STRIP = [
  'GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'NODE_AUTH_TOKEN', 'NPM_TOKEN',
  'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID',
  'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_PROFILE',
  'SSH_AUTH_SOCK',
]

/**
 * 모델 환경에 넘기는 부모 env(허용 목록). 제거 목록 방식이면 사람이 대화형 셸에서 `ppl run` 할 때
 * ANTHROPIC_API_KEY·DATABASE_URL·npm_config_*_authToken 같은 다른 비밀이 모델로 넘어간다(2026-09-28 리뷰).
 * launchd 환경(PATH·HOME + 경로 덮어쓰기)과 비슷하게 맞춘다. 값이 경로·로케일·프록시뿐인 이름만 둔다.
 */
export const MODEL_ENV_PASS: readonly string[] = [
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'TERM', 'LANG', 'TZ', '__CF_USER_TEXT_ENCODING',
  'CLAUDE_CONFIG_DIR', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'all_proxy',
  'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'SSL_CERT_DIR',
  'CARGO_HOME', 'RUSTUP_HOME', 'GOPATH', 'GOROOT', 'JAVA_HOME',
]
const MODEL_ENV_PASS_PREFIX = ['LC_', 'BCUR_']

/** 모델 프로세스 환경(구현·수정·검증·Linear 단계와 V1 체인 공통). git/gh 자격증명이 닿지 않는다 */
export function modelEnv(extra: Env = {}): Env {
  const parent = pplEnv()
  const env: Env = {}
  for (const [k, v] of Object.entries(parent)) {
    if (MODEL_ENV_PASS.includes(k) || MODEL_ENV_PASS_PREFIX.some((p) => k.startsWith(p))) env[k] = v
  }
  // 이중 방어: 허용 목록이 넓어져도 자격증명 이름은 빠진다
  for (const k of MODEL_ENV_STRIP) delete env[k]
  for (const k of Object.keys(env)) if (k.startsWith('SLACK_')) delete env[k]
  env.GIT_CONFIG_COUNT = '3'
  env.GIT_CONFIG_KEY_0 = 'credential.helper'
  env.GIT_CONFIG_VALUE_0 = ''
  env.GIT_CONFIG_KEY_1 = 'credential.https://github.com.helper'
  env.GIT_CONFIG_VALUE_1 = ''
  env.GIT_CONFIG_KEY_2 = 'credential.https://gist.github.com.helper'
  env.GIT_CONFIG_VALUE_2 = ''
  env.GIT_TERMINAL_PROMPT = '0'
  env.GCM_INTERACTIVE = 'never'
  env.GIT_ASKPASS = '/usr/bin/false'
  env.SSH_ASKPASS = '/usr/bin/false'
  // gh 는 읽기(pr view 등)에 쓴다. 쓰기는 가드가 막는다(pinta 판은 빈 GH_CONFIG_DIR 를 넣고 curatorEnv 가 다시 지웠다)
  env.AWS_CONFIG_FILE = '/dev/null'
  env.AWS_SHARED_CREDENTIALS_FILE = '/dev/null'
  env.NO_COLOR = '1'
  return { ...env, ...extra }
}

/** 로그·스크립트용 셸 인용 */
export function shq(s: string): string {
  return /^[A-Za-z0-9_\-./:=@%+,]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`
}
