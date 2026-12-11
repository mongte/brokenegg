// 색인 읽기. 없거나 낡았으면 다시 만든다. 낡음 확인은 stat 만 한다(파일을 읽지 않는다). SPEC 2절.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildIndex, scanWiki } from './build.ts'
import { registerIndexDir } from './query.ts'
import { POSTINGS_FORMAT, type PostingsDescriptor } from './tokenize.ts'
import { INDEX_VERSION, type WikiIndex } from './types.ts'

export interface LoadOpts {
  wiki: string
  /** index.json 경로 */
  out: string
  /** 낡았는지 보지 않고 있으면 그대로 쓴다 */
  skipStale?: boolean
  /** 무조건 다시 만든다 */
  rebuild?: boolean
}

export interface Staleness { stale: boolean; reason?: string }

export function readIndexFile(out: string): WikiIndex | undefined {
  if (!existsSync(out)) return undefined
  try {
    const idx = JSON.parse(readFileSync(out, 'utf8')) as WikiIndex
    return idx && idx.version === INDEX_VERSION && idx.notes ? idx : undefined
  } catch { return undefined }
}

/**
 * 낡았나. 위키 .md 의 최대 mtime > builtAt, 파일 수가 다름, 파일 이름이 다름, 노트별 mtime·size 가 다름,
 * 역색인 폴더가 없음 중 하나라도 맞으면 낡았다.
 */
export function checkStale(wiki: string, out: string, idx: WikiIndex | undefined): Staleness {
  if (!idx) return { stale: true, reason: '색인이 없다' }
  const w = resolve(wiki)
  if (idx.wiki !== w) return { stale: true, reason: `다른 위키(${idx.wiki})` }
  const d = idx.postings as PostingsDescriptor | undefined
  if (!d || d.format !== POSTINGS_FORMAT) return { stale: true, reason: '역색인 형식이 다르다' }
  if (!existsSync(join(resolve(out, '..'), d.dir))) return { stale: true, reason: '역색인 폴더가 없다' }
  const { files } = scanWiki(w)
  if (files.size !== idx.noteCount) return { stale: true, reason: `파일 수가 다르다(${files.size} ≠ ${idx.noteCount})` }
  const builtMs = Date.parse(idx.builtAt)
  for (const [p, f] of files) {
    const n = idx.notes[p]
    if (!n) return { stale: true, reason: `새 파일: ${p}` }
    if (Math.floor(f.mtimeMs) > builtMs) return { stale: true, reason: `색인 뒤에 바뀐 파일: ${p}` }
    if (n.mtimeMs !== f.mtimeMs || n.bytes !== f.size) return { stale: true, reason: `바뀐 파일: ${p}` }
  }
  return { stale: false }
}

export function loadIndex(opts: LoadOpts): WikiIndex {
  const out = resolve(opts.out)
  const wiki = resolve(opts.wiki)
  const idx = opts.rebuild ? undefined : readIndexFile(out)
  if (idx && opts.skipStale) {
    registerIndexDir(idx, resolve(out, '..'))
    return idx
  }
  if (idx && !checkStale(wiki, out, idx).stale) {
    registerIndexDir(idx, resolve(out, '..'))
    return idx
  }
  return buildIndex({ wiki, out, prev: idx, fresh: opts.rebuild })
}
