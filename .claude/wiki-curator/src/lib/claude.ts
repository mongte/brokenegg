// headless claude 인자 조립과 결과 분류(pinta pipeline/src/claude.ts 에서 필요한 것만).
import { readFileSync } from 'node:fs'

export type ClaudeClass = 'ok' | 'rate' | 'auth' | 'timeout' | 'error'

export interface ClaudeArgsOpts {
  promptText: string
  settingsFile: string
  schemaFile?: string
  effort?: string
  model?: string | null
  sessionId?: string
  resume?: string
  agent?: string
}

export interface ClaudeResult {
  classification: ClaudeClass
  structured?: unknown
  raw?: Record<string, unknown>
  sessionId?: string
  permissionDenials?: number
  detail: string
  exitCode?: number | null
}

/** argv. --json-schema 에는 파일 내용을 문자열로 넘긴다 */
export function buildClaudeArgs(o: ClaudeArgsOpts): string[] {
  const args = [
    '-p', o.promptText,
    '--output-format', 'json',
    '--permission-mode', 'auto',
    '--permission-prompts', 'none',
    '--settings', o.settingsFile,
  ]
  if (o.schemaFile) {
    const text = readFileSync(o.schemaFile, 'utf8')
    let compact: string
    try { compact = JSON.stringify(JSON.parse(text)) } catch (e) {
      throw new Error(`json-schema 파일 파싱 실패: ${o.schemaFile} (${(e as Error).message})`)
    }
    args.push('--json-schema', compact)
  }
  if (o.effort) args.push('--effort', o.effort)
  if (o.model) args.push('--model', o.model)
  if (o.sessionId && o.resume) throw new Error('sessionId 와 resume 은 함께 쓸 수 없다')
  if (o.sessionId) args.push('--session-id', o.sessionId)
  if (o.resume) args.push('--resume', o.resume)
  if (o.agent) args.push('--agent', o.agent)
  return args
}

/** stdout 에서 결과 JSON 객체를 찾는다(전체 → 마지막 줄부터 거꾸로) */
export function parseClaudeStdout(stdout: string): Record<string, unknown> | undefined {
  const t = stdout.trim()
  if (!t) return undefined
  try {
    const j = JSON.parse(t)
    if (j && typeof j === 'object' && !Array.isArray(j)) return j
    // stream 형식 배열이면 마지막 result 항목
    if (Array.isArray(j)) {
      for (let i = j.length - 1; i >= 0; i--) if (j[i]?.type === 'result') return j[i]
    }
  } catch { /* 아래로 */ }
  const lines = t.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].trim()
    if (!l.startsWith('{')) continue
    try {
      const j = JSON.parse(l)
      if (j && typeof j === 'object') return j
    } catch { /* 계속 */ }
  }
  return undefined
}

const RATE_RE = /rate limit|usage limit|overloaded/i
const AUTH_RE = /authentication|not logged in|login|OAuth/i

/** DESIGN §7.8 분류(순수 함수) */
export function classifyClaude(input: {
  code: number | null; stdout: string; stderr: string; timedOut: boolean; requireStructured: boolean
}): ClaudeResult {
  const raw = parseClaudeStdout(input.stdout)
  const sessionId = typeof raw?.session_id === 'string' ? raw.session_id : undefined
  const denials = Array.isArray(raw?.permission_denials) ? (raw!.permission_denials as unknown[]).length : undefined
  const base = { raw, sessionId, permissionDenials: denials, exitCode: input.code }
  const isError = raw?.is_error === true
  const apiStatus = Number(raw?.api_error_status ?? NaN)
  const structured = raw?.structured_output
  const hasStructured = structured !== undefined && structured !== null
  const tag = `exit=${input.code ?? 'null'} subtype=${raw?.subtype ?? '-'} is_error=${raw?.is_error ?? '-'}` +
    `${Number.isFinite(apiStatus) ? ` api_error_status=${apiStatus}` : ''}${raw?.terminal_reason ? ` terminal_reason=${raw.terminal_reason}` : ''}`

  if (input.timedOut) return { ...base, classification: 'timeout', detail: `제한 시간 초과 (${tag})` }

  if (input.code === 0 && raw && !isError && (hasStructured || !input.requireStructured))
    return { ...base, classification: 'ok', structured: hasStructured ? structured : undefined, detail: `성공 (${tag})` }

  // 실패 텍스트: stderr + (오류일 때만) result. 정상 결과 본문의 'login' 같은 단어로 오분류하지 않게
  const resultText = typeof raw?.result === 'string' && (isError || input.code !== 0) ? raw.result : ''
  const text = `${input.stderr}\n${resultText}\n${raw ? '' : input.stdout.slice(-2000)}`
  if (apiStatus === 429 || apiStatus === 529 || RATE_RE.test(text))
    return { ...base, classification: 'rate', detail: `사용 한도·과부하 (${tag})` }
  if (apiStatus === 401 || apiStatus === 403 || AUTH_RE.test(text))
    return { ...base, classification: 'auth', detail: `인증 필요 (${tag})` }
  if (!raw) return { ...base, classification: 'error', detail: `결과 JSON 없음 (${tag}) ${input.stderr.trim().split('\n').slice(-2).join(' / ')}`.trim() }
  if (!hasStructured && input.requireStructured && !isError && input.code === 0)
    return { ...base, classification: 'error', detail: `structured_output 없음 (${tag})` }
  return { ...base, classification: 'error', detail: `실패 (${tag})` }
}

