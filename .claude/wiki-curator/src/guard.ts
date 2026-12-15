// PreToolUse 훅 진입점. settings/*.json 이 matcher "*" 로 부른다.
// 입력: stdin JSON(tool_name, tool_input, cwd) + env(BCUR_MODE, BCUR_WIKI, BCUR_WORKSPACE, BCUR_VAULT_GIT, BCUR_HOME).
// 거부: stdout 에 hookSpecificOutput JSON, 허용: `{}`(효과 없는 빈 결정) 후 exit 0. 어떤 오류든 거부한다(fail-closed).
// 허용도 출력을 내는 이유: 훅 실행 파일(bin/guard-hook)이 "bun 이 죽어 출력이 없음"과 "허용"을 구분해 앞의 것을 거부로 바꾼다.
// 허용을 permissionDecision "allow" 로 내지 않는다(그 값은 권한 확인을 건너뛰게 한다). 빈 객체는 settings 의 allow/deny 를 그대로 따른다.
import { appendFileSync, lstatSync, mkdirSync, readlinkSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { decide, type GuardCtx, type GuardDecision, type GuardMode } from './guard-rules.ts'

const MSG_ENV = '정리 에이전트 환경(BCUR_MODE/BCUR_WIKI/BCUR_WORKSPACE/BCUR_VAULT_GIT)이 없어 모든 도구를 거부한다. bcur 가 띄운 세션에서만 동작한다'
const MSG_STDIN = '훅 입력(JSON)을 읽지 못해 거부한다'
const MSG_INTERNAL = '가드 내부 오류로 거부했다. 더 단순한 방법을 쓰거나 needsHuman 으로 넘긴다'

const envOf = (n: string): string | undefined => {
  const v = process.env[n]
  return v && v.trim() !== '' ? v : undefined
}

/** 심링크를 끝까지 푼다. 없는 경로는 있는 조상까지 풀고, 대상이 없는 심링크(dangling)도 따라간다. 던지지 않는다.
 *  (pinta pipeline/src/guard.ts 의 realpathLoose 와 같은 로직이다) */
export function realpathLoose(p: string, depth = 0): string {
  const abs = resolve(p)
  try { return realpathSync.native(abs) } catch { /* 없는 경로 */ }
  if (depth < 40) {
    try {
      if (lstatSync(abs).isSymbolicLink()) return realpathLoose(resolve(dirname(abs), readlinkSync(abs)), depth + 1)
    } catch { /* 없음 */ }
  }
  const parent = dirname(abs)
  if (parent === abs) return abs
  return join(realpathLoose(parent, depth), basename(abs))
}

/** 허용 표시. bin/guard-hook 이 글자 그대로 비교한다 */
export const ALLOW_OUTPUT = '{}'

function emit(d: GuardDecision) {
  if (d.decision === 'deny') {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: d.reason ?? MSG_INTERNAL },
    }))
  } else {
    process.stdout.write(ALLOW_OUTPUT)
  }
}

function log(home: string | undefined, line: Record<string, unknown>) {
  try {
    if (!home || !isAbsolute(home)) return
    const dir = join(home, 'logs')
    mkdirSync(dir, { recursive: true })
    appendFileSync(join(dir, 'guard.log'), JSON.stringify(line) + '\n')
  } catch { /* 로그 실패는 판정을 바꾸지 않는다 */ }
}

async function main() {
  const mode = envOf('BCUR_MODE')
  const wiki = envOf('BCUR_WIKI')
  const workspace = envOf('BCUR_WORKSPACE')
  const vaultGit = envOf('BCUR_VAULT_GIT')
  const home = envOf('BCUR_HOME')
  let tool = ''
  let input: Record<string, unknown> = {}
  let decision: GuardDecision
  try {
    let payload: { tool_name?: unknown; tool_input?: unknown; cwd?: unknown } | null = null
    try { payload = JSON.parse(await Bun.stdin.text()) } catch { payload = null }
    if (payload && typeof payload === 'object') {
      tool = typeof payload.tool_name === 'string' ? payload.tool_name : ''
      input = payload.tool_input && typeof payload.tool_input === 'object' ? (payload.tool_input as Record<string, unknown>) : {}
    }
    if ((mode !== 'preview' && mode !== 'apply') || !wiki || !workspace || !vaultGit || ![wiki, workspace, vaultGit].every(isAbsolute)) decision = { decision: 'deny', reason: MSG_ENV }
    else if (!payload || typeof payload !== 'object' || !tool) decision = { decision: 'deny', reason: MSG_STDIN }
    else {
      const ctx: GuardCtx = {
        mode: mode as GuardMode,
        wiki: resolve(wiki),
        workspace: resolve(workspace),
        vaultGit: resolve(vaultGit),
        userHome: homedir(),
        realpath: realpathLoose,
      }
      decision = decide({ tool_name: tool, tool_input: input, cwd: typeof payload.cwd === 'string' ? payload.cwd : null, ctx })
    }
  } catch {
    decision = { decision: 'deny', reason: MSG_INTERNAL }
  }
  const summary = typeof input.command === 'string' ? input.command : typeof input.file_path === 'string' ? input.file_path : ''
  log(home, { at: new Date().toISOString(), mode: mode ?? null, tool, decision: decision.decision, reason: decision.reason, input: summary.slice(0, 400) })
  emit(decision)
}

if (import.meta.main) {
  try { await main() } catch { emit({ decision: 'deny', reason: MSG_INTERNAL }) }
}
