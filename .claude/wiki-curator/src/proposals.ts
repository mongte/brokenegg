// 제안 파일 찾기: 런타임 폴더의 inbox/*.md.
// 같은 내용(해시)은 다시 처리하지 않는다. preview 로 본 해시와 apply 로 끝낸 해시를 따로 기록한다
// (preview 로 본 제안도 apply 로 바꾸면 한 번 반영돼야 하기 때문이다).
import { existsSync, readdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { ensureDir, sha256 } from './lib/fsx.ts'
import type { Mode } from './config.ts'
import type { State } from './state.ts'
import type { WcPaths } from './paths.ts'

export interface ProposalFile {
  path: string
  kind: 'inbox'
  hash: string
}

function hashOf(path: string): string | undefined {
  try {
    if (!statSync(path).isFile()) return undefined
    const buf = readFileSync(path)
    if (buf.toString('utf8').trim() === '') return undefined // 빈 파일은 제안이 아니다
    return sha256(buf)
  } catch { return undefined }
}

/** 지금 있는 제안 파일 전부(처리 여부와 무관) */
export function scanProposals(p: Pick<WcPaths, 'inbox'>): ProposalFile[] {
  const out: ProposalFile[] = []
  if (existsSync(p.inbox)) {
    for (const name of readdirSync(p.inbox).sort()) {
      if (name.startsWith('.') || !name.endsWith('.md')) continue
      const path = join(p.inbox, name)
      const hash = hashOf(path)
      if (hash) out.push({ path, kind: 'inbox', hash })
    }
  }
  return out
}

/** 이번 모드에서 아직 처리하지 않은 것 */
export function pendingProposals(files: ProposalFile[], state: Pick<State, 'proposals'>, mode: Mode): ProposalFile[] {
  return files.filter((f) => {
    const m = state.proposals[f.path]
    if (m?.applied === f.hash) return false
    if (mode === 'preview' && m?.previewed === f.hash) return false
    return true
  })
}

/** 처리한 제안의 해시를 state 에 기록한다(변경 전 state 를 고친다) */
export function markProposals(state: Pick<State, 'proposals'>, files: ProposalFile[], mode: Mode): void {
  for (const f of files) {
    const m = (state.proposals[f.path] ??= {})
    if (mode === 'apply') m.applied = f.hash
    else m.previewed = f.hash
  }
}

/** 없어진 파일의 기록을 지운다(state 가 커지지 않게) */
export function pruneProposalMarks(state: Pick<State, 'proposals'>): void {
  for (const path of Object.keys(state.proposals)) if (!existsSync(path)) delete state.proposals[path]
}

/** 처리한 inbox 파일을 processed/ 로 옮긴다. 옮긴 새 경로 목록 */
export function moveToProcessed(p: Pick<WcPaths, 'processed'>, files: ProposalFile[], stamp: string): string[] {
  const moved: string[] = []
  ensureDir(p.processed)
  for (const f of files) {
    if (f.kind !== 'inbox' || !existsSync(f.path)) continue
    let dest = join(p.processed, basename(f.path))
    if (existsSync(dest)) dest = join(p.processed, `${stamp}-${basename(f.path)}`)
    renameSync(f.path, dest)
    moved.push(dest)
  }
  return moved
}
