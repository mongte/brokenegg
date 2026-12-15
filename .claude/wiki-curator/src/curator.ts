// headless claude 실행. 인자 조립·결과 분류·프로세스 실행은 lib/ 의 것을 쓰고(buildClaudeArgs, classifyClaude, runProc, modelEnv),
// 여기서는 이 시스템 고유의 것(에이전트·설정·환경·결과 모양)만 맞춘다.
import { join } from 'node:path'
import { buildClaudeArgs, classifyClaude, type ClaudeClass } from './lib/claude.ts'
import { ensureDir, writeFileAtomic } from './lib/fsx.ts'
import { modelEnv, runProc, type Env } from './lib/proc.ts'
import type { Config, Mode } from './config.ts'
import type { WcPaths } from './paths.ts'

export const AGENT_NAME = 'brokenegg-wiki-curator'

export interface CuratorChange { path: string; kind: string; why: string }
export interface CuratorIssue { path: string; issue: string }
export interface CuratorFinding { path: string; finding: string }
export interface CuratorResult {
  summary: string
  changes: CuratorChange[]
  proposalsHandled: string[]
  needsHuman: CuratorIssue[]
  lintFindings: CuratorFinding[]
}

const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v))
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})

/** 항목이 글(문자열)로 오면 그 글을 설명 칸에 넣는다(모델이 모양을 어길 때) */
const item = (c: unknown, textKey: string): Record<string, unknown> => (typeof c === 'string' ? { [textKey]: c } : obj(c))

/** 결과를 느슨하게 받아 모양을 맞춘다. 객체가 아니면 undefined */
export function normalizeResult(v: unknown): CuratorResult | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const o = v as Record<string, unknown>
  if (!('summary' in o) && !('changes' in o) && !('needsHuman' in o)) return undefined // 우리 결과 모양이 아니다
  return {
    summary: str(o.summary).trim(),
    changes: arr(o.changes).map((c) => ({ path: str(item(c, 'why').path), kind: str(item(c, 'why').kind), why: str(item(c, 'why').why) })),
    proposalsHandled: arr(o.proposalsHandled).map(str).filter(Boolean),
    needsHuman: arr(o.needsHuman).map((c) => ({ path: str(item(c, 'issue').path), issue: str(item(c, 'issue').issue) })),
    lintFindings: arr(o.lintFindings).map((c) => ({ path: str(item(c, 'finding').path), finding: str(item(c, 'finding').finding) })),
  }
}

/**
 * 결과 글(result)에서 JSON 객체 하나를 뽑는다.
 * `claude -p --agent` 모드는 --json-schema 를 structured_output 이 아니라 글로 돌려준다(2026-10-15 실측, 2026-10-10 기록과 같다).
 */
export function extractJsonObject(text: string): unknown | undefined {
  const t = text.trim()
  if (!t) return undefined
  const tryParse = (s: string): unknown | undefined => {
    try { const j = JSON.parse(s); return j && typeof j === 'object' && !Array.isArray(j) ? j : undefined } catch { return undefined }
  }
  const whole = tryParse(t)
  if (whole) return whole
  const fence = /```(?:json)?\s*\n([\s\S]*?)\n```/g
  for (const m of t.matchAll(fence)) { const j = tryParse(m[1]!); if (j) return j }
  // 첫 '{' 에서 시작해 짝이 맞는 '}' 까지(문자열 안의 괄호는 건너뛴다)
  for (let start = t.indexOf('{'); start >= 0; start = t.indexOf('{', start + 1)) {
    let depth = 0
    let inStr = false
    for (let i = start; i < t.length; i++) {
      const c = t[i]!
      if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue }
      if (c === '"') inStr = true
      else if (c === '{') depth++
      else if (c === '}' && --depth === 0) { const j = tryParse(t.slice(start, i + 1)); if (j) return j; break }
    }
  }
  return undefined
}

/**
 * 모델 프로세스 환경. lib/proc.ts 의 modelEnv(자격증명 제거, git 인증 차단)를 쓰되
 * - gh 는 읽기(pr view 등)에 쓰므로 빈 설정 폴더 덮어쓰기를 풀어 준다. 쓰기는 가드가 막는다(gh pr|issue view/list, gh api GET 만).
 * - 가드가 모드와 경로를 알 수 있게 BCUR_* 를 넘긴다.
 */
export function curatorEnv(p: WcPaths, mode: Mode): Env {
  const env = modelEnv({
    BCUR_MODE: mode,
    BCUR_WORKSPACE: p.workspace,
    BCUR_WIKI: p.wiki,
    BCUR_HOME: p.home,
    BCUR_VAULT_GIT: p.vaultGit,
    GIT_OPTIONAL_LOCKS: '0',
    GH_PROMPT_DISABLED: '1',
    GH_NO_UPDATE_NOTIFIER: '1',
  })
  delete env.GH_CONFIG_DIR
  return env
}

export function curatorArgs(p: WcPaths, cfg: Config, mode: Mode, prompt: string): string[] {
  const args = buildClaudeArgs({
    promptText: prompt,
    settingsFile: p.settingsFile(mode),
    schemaFile: p.schemaFile,
    effort: cfg.effort,
    model: cfg.model,
    agent: AGENT_NAME,
  })
  args.push('--no-session-persistence', '--strict-mcp-config')
  if (cfg.maxBudgetUsd > 0) args.push('--max-budget-usd', String(cfg.maxBudgetUsd))
  return args
}

export interface CuratorRun {
  classification: ClaudeClass
  detail: string
  result?: CuratorResult
  costUsd?: number
  numTurns?: number
  durationMs: number
  stdoutFile: string
  stderrFile: string
}

export async function runCurator(p: WcPaths, cfg: Config, mode: Mode, prompt: string, stamp: string, killGraceMs?: number): Promise<CuratorRun> {
  ensureDir(p.logs)
  const stdoutFile = join(p.logs, `claude-${stamp}.stdout.json`)
  const stderrFile = join(p.logs, `claude-${stamp}.stderr.log`)
  const r = await runProc(p.claudeBin, curatorArgs(p, cfg, mode, prompt), {
    cwd: p.workspace,
    env: curatorEnv(p, mode),
    timeoutMs: Math.round(cfg.timeoutMin * 60_000),
    pidFile: p.claudePid,
    killGraceMs,
  })
  writeFileAtomic(stdoutFile, r.stdout)
  writeFileAtomic(stderrFile, r.stderr + (r.error ? `\n[spawn] ${r.error}\n` : ''))
  const c = classifyClaude({ code: r.code, stdout: r.stdout, stderr: r.stderr, timedOut: r.timedOut, requireStructured: false })
  let result: CuratorResult | undefined
  let classification = c.classification
  let detail = c.detail
  if (classification === 'ok') {
    // structured_output 이 있으면 그것, 없으면(--agent 모드) result 글에서 JSON 을 뽑는다
    const text = typeof c.raw?.result === 'string' ? c.raw.result : ''
    result = normalizeResult(c.structured) ?? normalizeResult(extractJsonObject(text))
    if (!result) { classification = 'error'; detail = `결과 JSON 을 찾지 못했다(structured_output 없음, result 글 ${text.length}자) (${detail})` }
  }
  const raw = c.raw ?? {}
  const cost = Number(raw.total_cost_usd ?? raw.cost_usd ?? NaN)
  const turns = Number(raw.num_turns ?? NaN)
  return {
    classification,
    detail,
    result,
    costUsd: Number.isFinite(cost) ? cost : undefined,
    numTurns: Number.isFinite(turns) ? turns : undefined,
    durationMs: r.durationMs,
    stdoutFile,
    stderrFile,
  }
}
