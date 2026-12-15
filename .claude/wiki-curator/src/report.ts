// 사람이 읽는 보고서(reports/<YYYYMMDD-HHMMSS>.md). 순수 함수.
import type { Mode } from './config.ts'
import type { CuratorResult } from './curator.ts'
import type { ProposalFile } from './proposals.ts'

export function stampOf(d: Date): string {
  const z = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`
}

export function localTime(d: Date): string {
  const z = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`
}

export interface IndexReport {
  commit?: string
  noteCount?: number
  pagesWritten: number
  pagesRemoved: number
  /** 달 → 옮긴 항목 수 */
  rotated: Record<string, number>
  /** 정리 에이전트에 준 점검 결과 수 */
  checkCount?: number
  error?: string
}

export interface ReportInput {
  mode: Mode
  startedAt: Date
  durationMs: number
  base: string
  head: string
  collectCommit?: string
  collectFiles: number
  changedFiles: string[]
  proposals: ProposalFile[]
  lint: boolean
  result: CuratorResult
  costUsd?: number
  numTurns?: number
  /** apply: 정리 커밋 */
  curateCommit?: string
  curateFiles?: string[]
  movedInbox: string[]
  /** 모델에게 줬지만 proposalsHandled 에 없는 제안 */
  unhandled: ProposalFile[]
  warnings: string[]
  stdoutFile: string
  index?: IndexReport
}

const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')

export function buildReport(r: ReportInput): string {
  const L: string[] = []
  const apply = r.mode === 'apply'
  L.push(`# 위키 정리 보고서 ${localTime(r.startedAt)}`)
  L.push('')
  L.push(`- 모드: **${apply ? 'apply (실제로 고침)' : 'preview (고치지 않고 할 일만 적음)'}**`)
  L.push(`- 요약: ${r.result.summary || '(요약 없음)'}`)
  L.push(`- 걸린 시간: ${Math.round(r.durationMs / 1000)}초${r.numTurns !== undefined ? `, 턴 ${r.numTurns}` : ''}${r.costUsd !== undefined ? `, 비용 약 $${r.costUsd.toFixed(3)}` : ''}`)
  if (apply) L.push(`- 정리 커밋: ${r.curateCommit ? `\`${r.curateCommit.slice(0, 7)}\` (파일 ${r.curateFiles?.length ?? 0}개)` : '없음(바뀐 파일 없음)'}`)
  L.push(`- lint: ${r.lint ? '이번에 포함' : '이번에는 안 함'}`)
  L.push('')
  L.push('## 입력')
  L.push(`- vault 범위: \`${r.base.slice(0, 7)}..${r.head.slice(0, 7)}\`${r.collectCommit ? `, 이번 수집 커밋 \`${r.collectCommit.slice(0, 7)}\` (파일 ${r.collectFiles}개)` : ', 이번에 새로 수집한 변경 없음'}`)
  L.push(`- 바뀐 파일 ${r.changedFiles.length}개`)
  for (const f of r.changedFiles.slice(0, 40)) L.push(`  - \`${f}\``)
  if (r.changedFiles.length > 40) L.push(`  - … 외 ${r.changedFiles.length - 40}개`)
  L.push(`- 제안 파일 ${r.proposals.length}개`)
  for (const f of r.proposals) L.push(`  - \`${f.path}\` (inbox)`)
  L.push('')
  L.push(apply ? '## 고친 것' : '## 고칠 것 (아직 고치지 않았다)')
  if (r.result.changes.length === 0) L.push('- 없음')
  else {
    L.push('| 노트 | 종류 | 이유 |')
    L.push('|---|---|---|')
    for (const c of r.result.changes) L.push(`| \`${esc(c.path)}\` | ${esc(c.kind)} | ${esc(c.why)} |`)
  }
  L.push('')
  L.push('## 사람이 볼 것')
  const human: string[] = []
  for (const h of r.result.needsHuman) human.push(`- \`${h.path}\`: ${h.issue}`)
  for (const f of r.unhandled) human.push(`- \`${f.path}\`: 제안 파일을 모델에 넘겼지만 처리 목록에 없다.${f.kind === 'inbox' && apply ? ' inbox 에 그대로 두었다(같은 내용은 다시 처리하지 않는다).' : ''}`)
  for (const w of r.warnings) human.push(`- 경고: ${w}`)
  if (human.length === 0) L.push('- 없음')
  else L.push(...human)
  L.push('')
  if (r.lint || r.result.lintFindings.length) {
    L.push('## lint 발견')
    if (r.result.lintFindings.length === 0) L.push('- 없음')
    for (const f of r.result.lintFindings) L.push(`- \`${f.path}\`: ${f.finding}`)
    L.push('')
  }
  if (r.result.proposalsHandled.length || r.movedInbox.length) {
    L.push('## 처리한 제안')
    for (const h of r.result.proposalsHandled) L.push(`- \`${h}\``)
    for (const m of r.movedInbox) L.push(`- processed/ 로 옮김: \`${m}\``)
    L.push('')
  }
  if (r.index) {
    const x = r.index
    L.push('## 찾기 색인')
    if (x.error) L.push(`- 색인 갱신 실패(사이클은 계속했다): ${x.error}`)
    else {
      L.push(`- 노트 ${x.noteCount ?? '?'}개, 생성 페이지 ${x.pagesWritten}개 갱신·${x.pagesRemoved}개 삭제${x.commit ? `, 커밋 \`${x.commit.slice(0, 7)}\`` : ', 바뀐 것 없음'}`)
      const mv = Object.entries(x.rotated).filter(([, n]) => n > 0)
      if (mv.length) L.push(`- 로그 분리: ${mv.map(([m, n]) => `${m} ${n}개`).join(', ')}를 log/ 로 옮김`)
    }
    if (x.checkCount !== undefined) L.push(`- 정리 에이전트에 준 결정적 점검 결과: ${x.checkCount}개`)
    L.push('')
  }
  L.push('## 되돌리기 · 로그')
  if (apply && r.curateCommit) L.push(`- 되돌리기: \`git --git-dir=<.wiki-curator>/vault.git revert ${r.curateCommit.slice(0, 7)}\``)
  L.push(`- claude 출력: \`${r.stdoutFile}\``)
  L.push('')
  return L.join('\n')
}

// ───────────── 사용 개선 사이클 보고서 (reports/<stamp>-review.md) ─────────────
