// 커밋 전 안전장치(강제). 정리 에이전트가 바꾼 결과가 선을 넘으면 커밋하지 않고 그 변경을 되돌린 뒤 실패로 돌려준다.
// 경고만 하던 것(보고서 한 줄)을 막는 것으로 바꾼 이유: 사용 개선 사이클이 노트 상한을 넘기거나, 하지 않기로 한 삭제·이름 바꾸기를 하거나,
// 본문을 절반 넘게 지워도 이미 커밋된 뒤라 사람이 보고서를 읽어야만 알 수 있었다(사용자는 보고서를 읽지 않는다).
//
// 선 (옵션으로 켠다)
//   noteCap       고친 노트 수가 이 값을 넘는다
//   forbidDelete  삭제(D)·이름 바꾸기(R)가 있다
//   maxShrink     본문(frontmatter 뺀 바이트)이 원래의 이 비율 밑으로 줄어든 노트가 있다. 0.5 면 "절반 넘게 줄었다"
//
// 비교 기준은 사이클을 시작할 때의 커밋(base)이다. 사이클 시작 때 작업 트리가 깨끗했으므로(변경 수집이 먼저 커밋한다)
// base 와 다른 파일은 그 뒤에 바뀐 것이다. 정리 커밋에서 빠지는 경로(raw/·wiki/explain-diff/·색인/·log/ 등, vault.ts CURATE_EXCLUDE_PATHSPECS)는
// 보지도 되돌리지도 않는다. 되돌릴 때는 먼저 그 변경을 패치 파일로 남겨 두어 `git apply` 로 되살릴 수 있다
// (정리하는 동안 사람이 같은 파일을 고쳤어도 잃지 않는다. 실행 중의 변경은 git 만으로 에이전트의 것과 구별할 수 없다).
import { mkdirSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { WcPaths } from './paths.ts'
import { CURATE_EXCLUDE_PATHSPECS, git } from './vault.ts'

type P = Pick<WcPaths, 'vaultGit' | 'wiki'>

export interface SafetyOpts {
  /** 사이클 시작 시점의 커밋 */
  base: string
  noteCap?: number
  forbidDelete?: boolean
  /** 0 < x < 1. 본문이 원래의 x 배 밑으로 줄면 위반 */
  maxShrink?: number
  /** 되돌리기 전에 변경을 담아 두는 패치 파일. 없으면 남기지 않는다 */
  patchFile?: string
}

export interface SafetyResult {
  ok: boolean
  /** 정리 커밋에 들어갈 경로(새 경로 기준) */
  changed: string[]
  violations: string[]
  reverted: boolean
  patchFile?: string
}

interface Entry { status: string; path: string; oldPath?: string }

function must(p: P, args: string[], input?: string): string {
  const r = git(p, args, input)
  if (r.code !== 0) throw new Error(`vault git ${args.slice(0, 2).join(' ')} 실패(exit ${r.code}): ${r.stderr.trim() || r.stdout.trim()}`)
  return r.stdout
}

/** `git diff --name-status -z` 출력 해석: 이름 바꾸기·복사는 경로가 둘 */
export function parseNameStatusZ(out: string): Entry[] {
  const t = out.split('\0')
  const res: Entry[] = []
  for (let i = 0; i < t.length; i++) {
    const st = t[i]
    if (!st) continue
    if (st[0] === 'R' || st[0] === 'C') {
      const oldPath = t[i + 1] ?? ''
      const path = t[i + 2] ?? ''
      i += 2
      if (path) res.push({ status: st, path, oldPath })
    } else {
      const path = t[i + 1] ?? ''
      i += 1
      if (path) res.push({ status: st, path })
    }
  }
  return res
}

/** 본문 바이트: frontmatter 를 뗀 나머지의 바이트 수 */
export function bodyBytes(content: string): number {
  const body = content.replace(/^﻿?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '')
  return Buffer.byteLength(body.trim(), 'utf8')
}

const safeRel = (rel: string): boolean => !!rel && !rel.startsWith('/') && !rel.split('/').includes('..')
const literal = (rel: string): string => `:(literal)${rel}`

function inChunks<T>(a: T[], n: number, f: (c: T[]) => void): void {
  for (let i = 0; i < a.length; i += n) f(a.slice(i, i + n))
}

/** 노트 수 상한에 세는 경로: 노트(.md)만. 로그(log.md)와 색인/·log/ 아래, .md 가 아닌 파일은 노트가 아니라 세지 않는다 */
export function isNotePath(rel: string): boolean {
  if (!rel.endsWith('.md')) return false
  if (rel === 'log.md') return false
  const top = rel.split('/')[0]
  return top !== '색인' && top !== 'log'
}

/** 시험·진단용: 위반 검사만 한다(스테이지는 하지만 되돌리지 않는다) */
export function inspectCurated(p: P, o: SafetyOpts): { entries: Entry[]; violations: string[] } {
  must(p, ['add', '-A', '--', '.', ...CURATE_EXCLUDE_PATHSPECS])
  const entries = parseNameStatusZ(must(p, ['diff', '--cached', '--name-status', '-z', '-M', o.base]))
  const violations: string[] = []

  if (o.noteCap !== undefined) {
    const notes = entries.filter((e) => isNotePath(e.path)).length
    if (notes > o.noteCap) violations.push(`고친 노트 ${notes}개가 상한 ${o.noteCap}개를 넘었다`)
  }
  if (o.forbidDelete) {
    const del = entries.filter((e) => e.status[0] === 'D' || e.status[0] === 'R')
    if (del.length) {
      const names = del.slice(0, 5).map((e) => (e.status[0] === 'R' ? `이름 바꿈 ${e.oldPath} → ${e.path}` : `삭제 ${e.path}`))
      violations.push(`삭제·이름 바꾸기 ${del.length}건(이 사이클은 하지 않는 일이다): ${names.join(' | ')}${del.length > 5 ? ' …' : ''}`)
    }
  }
  if (o.maxShrink !== undefined) {
    const shrunk: string[] = []
    for (const e of entries) {
      if ((e.status[0] !== 'M' && e.status[0] !== 'R') || !e.path.endsWith('.md')) continue
      const before = git(p, ['cat-file', 'blob', `${o.base}:${e.oldPath ?? e.path}`])
      const after = git(p, ['cat-file', 'blob', `:0:${e.path}`])
      if (before.code !== 0 || after.code !== 0) continue
      const b = bodyBytes(before.stdout)
      const a = bodyBytes(after.stdout)
      if (b > 0 && a < b * o.maxShrink) shrunk.push(`${e.path} (본문 ${b}B → ${a}B)`)
    }
    if (shrunk.length) violations.push(`본문이 절반 넘게 줄어든 노트 ${shrunk.length}개: ${shrunk.slice(0, 5).join(' | ')}${shrunk.length > 5 ? ' …' : ''}`)
  }
  return { entries, violations }
}

/** base 와 다른 정리 대상 변경을 전부 되돌린다(추가된 파일은 지우고, 고친·지운 파일은 base 내용으로). 먼저 패치로 남긴다 */
export function revertCurated(p: P, base: string, entries: Entry[], patchFile?: string): string | undefined {
  let saved: string | undefined
  if (patchFile) {
    try {
      const patch = must(p, ['diff', '--cached', '--binary', '-M', base])
      mkdirSync(dirname(patchFile), { recursive: true })
      writeFileSync(patchFile, patch)
      saved = patchFile
    } catch { /* 패치를 못 남겨도 되돌리기는 계속한다 */ }
  }
  const added: string[] = []
  const restore: string[] = []
  for (const e of entries) {
    if (e.status[0] === 'A' || e.status[0] === 'C') { if (safeRel(e.path)) added.push(e.path) }
    else if (e.status[0] === 'R') {
      if (safeRel(e.path)) added.push(e.path)
      if (e.oldPath && safeRel(e.oldPath)) restore.push(e.oldPath)
    } else if (safeRel(e.path)) restore.push(e.path)
  }
  const all = [...added, ...restore]
  inChunks(all, 100, (c) => must(p, ['reset', '-q', base, '--', ...c.map(literal)]))
  for (const rel of added) {
    rmSync(join(p.wiki, rel), { force: true })
    // 비게 된 폴더 정리(위키 루트는 남긴다)
    let dir = dirname(join(p.wiki, rel))
    while (dir.length > p.wiki.length) {
      try { rmdirSync(dir) } catch { break }
      dir = dirname(dir)
    }
  }
  inChunks(restore, 100, (c) => must(p, ['checkout', base, '--', ...c.map(literal)]))
  return saved
}

/**
 * 검사하고, 위반이 있으면 되돌린다. 위반이 없으면 아무것도 되돌리지 않고 ok 를 돌려준다(커밋은 부르는 쪽이 한다).
 * git 오류는 던진다(부르는 쪽이 정리 커밋 실패와 같게 다룬다).
 */
export function enforceCuratedSafety(p: P, o: SafetyOpts): SafetyResult {
  const { entries, violations } = inspectCurated(p, o)
  const changed = entries.map((e) => e.path)
  if (violations.length === 0) return { ok: true, changed, violations, reverted: false }
  const patchFile = revertCurated(p, o.base, entries, o.patchFile)
  return { ok: false, changed, violations, reverted: true, ...(patchFile ? { patchFile } : {}) }
}

/** 실패 기록·알림에 쓸 한 줄 */
export function safetyFailureDetail(r: SafetyResult): string {
  return `안전장치로 정리 결과를 커밋하지 않고 되돌렸다 — ${r.violations.join('; ')}${r.patchFile ? ` (되돌린 변경은 패치로 남겼다: ${r.patchFile})` : ''}`
}
