// 한 사이클 (잠금 → 변경 수집 → 제안 찾기 → 필요하면 claude → 반영·기록 → 보고서).
// Claude 를 부르는 조건은 "입력이 있을 때"뿐이다: 입력 = 마지막으로 본 커밋 이후의 파일 변경 또는 아직 처리 안 한 제안.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ensureDir, nowIso, writeFileAtomic } from './lib/fsx.ts'
import type { Config } from './config.ts'
import { runCurator, type CuratorRun } from './curator.ts'
import { acquireLock } from './lock.ts'
import type { Logger } from './log.ts'
import type { WcPaths } from './paths.ts'
import { buildPrompt } from './prompt.ts'
import { markProposals, moveToProcessed, pendingProposals, pruneProposalMarks, scanProposals, type ProposalFile } from './proposals.ts'
import { buildReport, stampOf, type IndexReport } from './report.ts'
import { enforceCuratedSafety, safetyFailureDetail, type SafetyResult } from './safety.ts'
import { backoffSec, loadState, saveState, type State } from './state.ts'
import { collectChanges, commitCurated, commitExists, commitIndexUpdate, diffStat, head, rootCommit, shortHash, statusEntries, vaultExists, hasCommits } from './vault.ts'
import { formatFinding, lintIndex } from './wiki-index/lint.ts'
import { rotateLog } from './wiki-index/logrotate.ts'
import { renderPages, writePages } from './wiki-index/pages.ts'
import { INDEX_VERSION, type WikiIndex } from './wiki-index/types.ts'

/** 색인 만들기(build.ts 의 buildIndex). 테스트는 손으로 만든 함수를 끼운다 */
export type BuildIndexFn = (o: { wiki: string; out: string; prev?: WikiIndex }) => WikiIndex | Promise<WikiIndex>

/** 색인 파일 위치. bwiki 의 기본 위치와 같다(`<런타임>/index/index.json`) */
export function indexFileOf(p: Pick<WcPaths, 'home'>): string {
  return join(p.home, 'index', 'index.json')
}

/** 저장된 색인을 읽는다. 없거나 깨졌거나 버전이 다르면 undefined */
export function readStoredIndex(file: string): WikiIndex | undefined {
  try {
    if (!existsSync(file)) return undefined
    const j = JSON.parse(readFileSync(file, 'utf8')) as Partial<WikiIndex>
    return j && j.version === INDEX_VERSION && j.notes && typeof j.notes === 'object' ? (j as WikiIndex) : undefined
  } catch { return undefined }
}

export interface CycleOpts {
  paths: WcPaths
  cfg: Config
  now?: () => Date
  /** 다음 시도 시각 제한을 무시한다(run-once) */
  force?: boolean
  /** 24시간이 안 지났어도 lint 를 포함한다 */
  forceLint?: boolean
  log?: Logger
  killGraceMs?: number
  /** false 면 사이클 끝의 색인 갱신(로그 분리·색인 만들기·생성 페이지·"색인 갱신" 커밋)을 하지 않는다. 기본 true */
  index?: boolean
  /** 색인 만들기 함수. 기본은 wiki-index/build.ts 의 buildIndex */
  buildIndex?: BuildIndexFn
}

export interface CycleOutcome {
  status: 'idle' | 'ok' | 'failed' | 'busy' | 'backoff'
  detail: string
  claudeCalled: boolean
  report?: string
  curateCommit?: string
  collectCommit?: string
  /** 이 시각(epoch ms) 뒤에 다시 시도해야 한다 */
  retryAtMs?: number
  /** 이번 사이클 끝에 만든 "색인 갱신" 커밋 */
  indexCommit?: string
  /** 색인 갱신 결과(`index: false` 면 없음) */
  index?: IndexReport
}

const HOUR = 3_600_000

function sameProposal(a: string, b: string): boolean {
  return a === b
}

export const localDay = (d: Date): string => {
  const z = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`
}

export async function resolveBuild(o: Pick<CycleOpts, 'buildIndex'>): Promise<BuildIndexFn> {
  if (o.buildIndex) return o.buildIndex
  return (await import('./wiki-index/build.ts')).buildIndex as BuildIndexFn
}

/** `--name-status` 줄에서 .md 노트의 새 경로만(삭제 제외). wiki/explain-diff/ 도 색인에는 있으나 점검은 링크만 본다 */
export function changedNotePaths(files: string[]): string[] {
  const out: string[] = []
  for (const ln of files) {
    const parts = ln.split('\t')
    if (parts.length < 2 || parts[0]!.startsWith('D')) continue
    const path = parts[parts.length - 1]!
    if (path.endsWith('.md')) out.push(path)
  }
  return out
}

/** Claude 를 부르기 전: 바뀐 노트 몫의 결정적 점검. 실패하면 checks 없이 돌려준다(점검 못 했다고 프롬프트에 적힌다) */
async function precheck(o: CycleOpts, files: string[], log: Logger): Promise<{ checks?: string[]; idx?: WikiIndex }> {
  const { paths: p } = o
  try {
    const build = await resolveBuild(o)
    const out = indexFileOf(p)
    ensureDir(dirname(out))
    const idx = await build({ wiki: p.wiki, out, prev: readStoredIndex(out) })
    const findings = lintIndex(idx, { wiki: p.wiki, workspace: p.workspace, paths: changedNotePaths(files), sources: true })
    return { checks: findings.map(formatFinding), idx }
  } catch (e) {
    log(`색인 점검 건너뜀: ${(e as Error).message}`)
    return {}
  }
}

/**
 * 정리 커밋 직전 공용 안전장치 + 커밋. 위반이면 커밋하지 않고 되돌린 결과(SafetyResult)를, 통과하면 커밋을 돌려준다.
 * git 오류는 그대로 던진다(부르는 쪽이 실패로 기록한다). 이때 에이전트의 변경은 작업 트리에 남지만 이어받기 기록은 남기지 않는다:
 * 다음 사이클의 "변경 수집" 커밋이 그 변경을 담고 정리 에이전트가 한 번 더 본다. 이어받기는 안전장치를 거치지 않고
 * 그 사이 사람이 고친 파일(과 에이전트의 삭제)까지 정리 커밋에 섞어 넣었기 때문에 없앴다.
 */
export function guardedCommitCurated(
  p: WcPaths,
  o: { base: string; subject: string; body: string; noteCap?: number; maxShrink?: number; patchFile?: string },
): { safety: SafetyResult; commit?: ReturnType<typeof commitCurated> } {
  const safety = enforceCuratedSafety(p, { base: o.base, forbidDelete: true, noteCap: o.noteCap, maxShrink: o.maxShrink, patchFile: o.patchFile })
  if (!safety.ok) return { safety }
  return { safety, commit: commitCurated(p, o.subject, o.body) }
}

export interface IndexStep { commit?: string; report: IndexReport }

/** 사이클 끝의 색인 갱신: 로그 분리 → 색인 만들기 → 생성 페이지 → 바뀐 게 있으면 "색인 갱신" 커밋. 실패해도 사이클은 계속한다 */
export async function indexStep(o: CycleOpts, today: string, log: Logger, prev?: WikiIndex): Promise<IndexStep> {
  const { paths: p } = o
  const report: IndexReport = { pagesWritten: 0, pagesRemoved: 0, rotated: {} }
  try {
    // 수집 안 된 사람 변경이 log.md 에 있으면 옮기지 않는다(그 변경이 색인 갱신 커밋에 섞여 Claude 가 못 보게 된다)
    // 커밋에 log.md 를 넣는 것은 이번 단계의 rotateLog 가 실제로 log.md 를 쓴 경우뿐이다(그 내용 그대로 스테이지한다)
    let logMd: string | undefined
    if (statusEntries(p).some((e) => e.path === 'log.md')) log('log.md 에 수집 안 된 변경이 있어 로그 분리를 다음 사이클로 미룬다')
    else {
      const rot = rotateLog(p.wiki, today)
      report.rotated = rot.moved
      logMd = rot.logContent
      if (rot.deferred) log('분리하는 사이 log.md 가 바뀌어 log.md 는 고치지 않고 다음 사이클로 미룬다')
    }
    const build = await resolveBuild(o)
    const out = indexFileOf(p)
    ensureDir(dirname(out))
    const idx = await build({ wiki: p.wiki, out, prev: prev ?? readStoredIndex(out) })
    report.noteCount = idx.noteCount
    const w = writePages(p.wiki, renderPages(idx, { wiki: p.wiki, today }))
    report.pagesWritten = w.written.length
    report.pagesRemoved = w.removed.length
    const moved = Object.values(report.rotated).reduce((a, b) => a + b, 0)
    const bits = [`생성 페이지 ${w.written.length}개 갱신${w.removed.length ? `·${w.removed.length}개 삭제` : ''}`]
    if (moved) bits.push(`log 항목 ${moved}개를 log/ 로 이동`)
    const body = [...w.written.map((f) => `- ${f}`), ...w.removed.map((f) => `- ${f} (삭제)`), ...Object.entries(report.rotated).filter(([, n]) => n > 0).map(([m, n]) => `- log/${m}.md: 항목 ${n}개`)].slice(0, 60).join('\n')
    const c = commitIndexUpdate(p, `색인 갱신: ${bits.join(', ')}`, body || '(생성 페이지 변경 없음)', { logMd })
    if (c) { report.commit = c.commit; log(`색인 갱신 커밋: ${shortHash(c.commit)} (파일 ${c.files}개)`) }
  } catch (e) {
    report.error = (e as Error).message
    log(`색인 갱신 실패(사이클은 계속한다): ${report.error}`)
  }
  return { commit: report.commit, report }
}

export async function runCycle(o: CycleOpts): Promise<CycleOutcome> {
  const { paths: p, cfg } = o
  const nowFn = o.now ?? (() => new Date())
  const log: Logger = o.log ?? (() => {})
  ensureDir(p.home)

  const staleMs = (cfg.timeoutMin * 2 + 5) * 60_000
  const lock = acquireLock(p.lockDir, p.lockPid, staleMs)
  if (!lock.ok) {
    log(`사이클 건너뜀: ${lock.reason}`)
    return { status: 'busy', detail: lock.reason, claudeCalled: false }
  }
  try {
    return await cycleLocked(o, nowFn, log)
  } finally {
    lock.release()
  }
}

async function cycleLocked(o: CycleOpts, nowFn: () => Date, log: Logger): Promise<CycleOutcome> {
  const { paths: p, cfg } = o
  const started = nowFn()
  const state = loadState(p.stateFile)
  const record = (outcome: State['lastCycle'] & {}): void => {
    state.lastCycle = outcome
    saveState(p.stateFile, state)
  }
  const mode = cfg.mode

  if (!o.force && state.nextAttemptAt && Date.parse(state.nextAttemptAt) > started.getTime()) {
    const detail = `다음 시도 시각 전이라 건너뜀(${state.nextAttemptAt})`
    log(`사이클 ${detail}`)
    return { status: 'backoff', detail, claudeCalled: false, retryAtMs: Date.parse(state.nextAttemptAt) }
  }

  if (!vaultExists(p) || !hasCommits(p)) {
    const detail = 'vault git 이 없거나 기준선 커밋이 없다. `bcur init` 을 먼저 실행한다'
    log(`사이클 실패: ${detail}`)
    record({ at: nowIso(), mode, outcome: 'failed', detail })
    return { status: 'failed', detail, claudeCalled: false }
  }

  try {
    // 옛 버전이 남긴 커밋 이어받기 기록은 쓰지 않는다(loadState 가 지운다). 커밋이 실패해 남은 변경은 아래 변경 수집이 담는다

    // b. 사람·세션 변경 수집
    const collected = collectChanges(p)
    if (collected) log(`변경 수집: 커밋 ${shortHash(collected.commit)}, 파일 ${collected.files}개`)

    const headNow = head(p)
    let base = state.lastCuratedCommit
    if (!base || !commitExists(p, base)) base = rootCommit(p)
    const range = base === headNow ? { stat: '', files: [] as string[] } : diffStat(p, base, headNow)

    // c. 새 제안
    pruneProposalMarks(state)
    const proposals: ProposalFile[] = pendingProposals(scanProposals(p), state, mode)

    // e. 입력이 없으면 끝(Claude 안 부름)
    if (range.files.length === 0 && proposals.length === 0) {
      state.lastCuratedCommit = headNow // wiki/explain-diff·색인/·log/ 만 바뀐 범위 등
      let idleStep: IndexStep | undefined
      if (o.index !== false) {
        idleStep = await indexStep(o, localDay(started), log)
        // 색인 갱신 커밋은 코드가 만든 것이라 다음 입력에 넣지 않는다(순환 방지)
        if (idleStep.commit) state.lastCuratedCommit = idleStep.commit
      }
      const detail = '입력 없음(새 변경도 새 제안도 없다)'
      log(`사이클 ${detail}`)
      record({ at: nowIso(), mode, outcome: 'idle', detail })
      return { status: 'idle', detail, claudeCalled: false, collectCommit: collected?.commit, indexCommit: idleStep?.commit, index: idleStep?.report }
    }

    // d. 무거운 점검 시기
    const lastLint = state.lastLintAt ? Date.parse(state.lastLintAt) : NaN
    const lint = !!o.forceLint || !Number.isFinite(lastLint) || started.getTime() - lastLint > cfg.lintIntervalHours * HOUR

    // f. claude
    const stamp = stampOf(started)
    const pre = o.index !== false ? await precheck(o, range.files, log) : {}
    const prompt = buildPrompt({
      mode, wiki: p.wiki, base, head: headNow, collectCommit: collected?.commit,
      diffStat: range.stat, changedFiles: range.files, proposals, lint, vaultGit: p.vaultGit, checks: pre.checks, workspace: p.workspace,
    })
    log(`claude 실행: 모드 ${mode}, 파일 ${range.files.length}개, 제안 ${proposals.length}개, lint ${lint ? '예' : '아니오'}`)
    const run: CuratorRun = await runCurator(p, cfg, mode, prompt, stamp, o.killGraceMs)
    log(`claude 종료: ${run.classification} (${run.detail}), ${Math.round(run.durationMs / 1000)}초${run.costUsd !== undefined ? `, $${run.costUsd.toFixed(3)}` : ''}`)

    // i. 실패
    if (run.classification !== 'ok' || !run.result) {
      state.failures += 1
      const wait = backoffSec(state.failures, cfg.backoffBaseSec, cfg.backoffMaxSec)
      const retryAtMs = started.getTime() + wait * 1000
      state.nextAttemptAt = new Date(retryAtMs).toISOString()
      const detail = `${run.classification}: ${run.detail} — ${wait}초 뒤 다시 시도(연속 실패 ${state.failures}회)`
      log(`사이클 실패: ${detail}`)
      record({ at: nowIso(), mode, outcome: 'failed', detail })
      return { status: 'failed', detail, claudeCalled: true, collectCommit: collected?.commit, retryAtMs }
    }

    // g. 반영
    const result = run.result
    const warnings: string[] = []
    const handled = proposals.filter((f) => result.proposalsHandled.some((h) => sameProposal(h, f.path)))
    const unhandled = proposals.filter((f) => !handled.includes(f))
    let curateCommit: string | undefined
    let curateFiles: string[] | undefined
    const movedInbox: string[] = []

    if (mode === 'apply') {
      const body = result.changes.length
        ? result.changes.map((c) => `- ${c.path} (${c.kind}): ${c.why}`).join('\n')
        : '(보고된 변경 없음)'
      // 커밋 전 안전장치(강제): 삭제·이름 바꾸기는 이 사이클도 하지 않는 일이다. 본문 축소는 분할(허브로 남김)에서 정상으로 생기므로 여기서는 보지 않는다
      const g = guardedCommitCurated(p, {
        base: headNow, subject: result.summary || '위키 정리', body,
        patchFile: join(p.reports, `${stamp}-reverted.patch`),
      })
      if (!g.safety.ok) {
        state.failures += 1
        const wait = backoffSec(state.failures, cfg.backoffBaseSec, cfg.backoffMaxSec)
        const retryAtMs = started.getTime() + wait * 1000
        state.nextAttemptAt = new Date(retryAtMs).toISOString()
        const detail = `${safetyFailureDetail(g.safety)} — ${wait}초 뒤 다시 시도(연속 실패 ${state.failures}회)`
        log(`사이클 실패: ${detail}`)
        record({ at: nowIso(), mode, outcome: 'failed', detail })
        return { status: 'failed', detail, claudeCalled: true, collectCommit: collected?.commit, retryAtMs }
      }
      const c = g.commit
      if (c) {
        curateCommit = c.commit
        curateFiles = c.paths
        const reported = new Set(result.changes.map((x) => x.path.replace(/^.*brokenegg-doc\//, '')))
        const extra = c.paths.filter((f) => !reported.has(f))
        if (extra.length) warnings.push(`보고되지 않은 변경이 정리 커밋에 들어갔다(그 사이 사람이 고쳤을 수 있음): ${extra.slice(0, 10).join(', ')}${extra.length > 10 ? ` 외 ${extra.length - 10}개` : ''}`)
        log(`정리 커밋: ${shortHash(c.commit)} (파일 ${c.files}개)`)
      } else if (result.changes.length) {
        warnings.push('고쳤다고 보고한 항목이 있지만 작업 트리에 바뀐 파일이 없다')
      }
      const left = statusEntries(p)
      if (left.length) warnings.push(`정리 커밋 뒤에도 작업 트리가 더럽다(raw/·wiki/explain-diff/ 변경이거나 그 사이 사람이 고침): ${left.slice(0, 8).map((e) => e.path).join(', ')}${left.length > 8 ? ` 외 ${left.length - 8}개` : ''}. 다음 사이클이 "변경 수집"으로 다룬다`)
      movedInbox.push(...moveToProcessed(p, handled, stamp))
      markProposals(state, proposals, 'apply')
      state.lastCuratedCommit = head(p)
    } else {
      const left = statusEntries(p)
      if (left.length) {
        warnings.push(`preview 인데 실행 뒤 작업 트리가 더럽다(${left.length}개 파일). 그 사이 사람이 고쳤을 수 있어 되돌리지 않았다: ${left.slice(0, 8).map((e) => e.path).join(', ')}`)
        log(`경고: preview 뒤 작업 트리가 더럽다(${left.length}개 파일). 되돌리지 않음`)
      }
      markProposals(state, proposals, 'preview')
      state.lastCuratedCommit = headNow
    }
    if (lint) state.lastLintAt = nowIso()
    state.failures = 0
    delete state.nextAttemptAt

    // 색인 갱신(정리 커밋과 따로). 이 커밋은 다음 입력으로 보지 않는다
    let step: IndexStep | undefined
    if (o.index !== false) {
      const before = head(p)
      step = await indexStep(o, localDay(started), log, pre.idx)
      step.report.checkCount = pre.checks?.length
      if (step.commit && state.lastCuratedCommit === before) state.lastCuratedCommit = step.commit
    }

    // h. 보고서
    const reportPath = join(p.reports, `${stamp}.md`)
    writeFileAtomic(reportPath, buildReport({
      mode, startedAt: started, durationMs: run.durationMs, base, head: headNow,
      collectCommit: collected?.commit, collectFiles: collected?.files ?? 0, changedFiles: range.files,
      proposals, lint, result, costUsd: run.costUsd, numTurns: run.numTurns,
      curateCommit, curateFiles, movedInbox, unhandled, warnings, stdoutFile: run.stdoutFile, index: step?.report,
    }))
    record({ at: nowIso(), mode, outcome: 'ok', detail: result.summary || '완료', report: reportPath, commit: curateCommit })
    log(`사이클 완료: ${result.summary || '(요약 없음)'} → ${reportPath}`)
    return { status: 'ok', detail: result.summary, claudeCalled: true, report: reportPath, curateCommit, collectCommit: collected?.commit, indexCommit: step?.commit, index: step?.report }
  } catch (e) {
    // 예기치 못한 오류(디스크·git). 반복해도 소용없을 수 있으니 같은 지수 대기를 쓴다
    state.failures += 1
    const wait = backoffSec(state.failures, cfg.backoffBaseSec, cfg.backoffMaxSec)
    const retryAtMs = started.getTime() + wait * 1000
    state.nextAttemptAt = new Date(retryAtMs).toISOString()
    const detail = `내부 오류: ${(e as Error).message} — ${wait}초 뒤 다시 시도`
    log(`사이클 실패: ${detail}`)
    try { record({ at: nowIso(), mode, outcome: 'failed', detail }) } catch { /* 기록 실패는 무시 */ }
    return { status: 'failed', detail, claudeCalled: false, retryAtMs }
  }
}
