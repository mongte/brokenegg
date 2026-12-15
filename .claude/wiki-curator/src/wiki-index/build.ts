// 위키 찾기 색인 만들기(결정적, LLM 없음). SPEC 2절.
//   index.json  — 노트 메타데이터·링크 그래프·PageRank·역색인 서술자(작다)
//   postings.<세대>/NNN.json — 역색인 본문(낱말 해시로 256조각). 질문에 든 낱말의 조각만 읽는다
// 파일 mtime·size 가 같으면 이전 항목(메타데이터와 역색인 줄)을 재사용한다(증분).
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { writeFileAtomic } from '../lib/fsx.ts'
import { INDEX_VERSION, type IndexedNote, type WikiIndex } from './types.ts'
import {
  BODY_CAP, BODY_INDEX, FIELDS, META_CAP, POSTINGS_FORMAT, SHARDS,
  countTerms, nfc, shardFileName, shardOf, tokenize, type PostingsDescriptor,
} from './tokenize.ts'
import { PostingsMissingError, registerIndexDir } from './query.ts'

// ───────────────────────── 대상 파일 훑기 ─────────────────────────

// 보관함(brokenegg-doc) 모양: 노트는 wiki/ 아래(평평한 구조 + wiki/explain-diff/), 원본은 raw/, 운영 규칙은 루트 CLAUDE.md,
// 코드가 만드는 생성물은 루트의 색인/·log/·log.md.
/** 보관함 맨 위 폴더 중 색인에서 뺄 것. raw/ 는 경로 목록만 남긴다 */
const EXCLUDE_TOP_DIRS = new Set(['raw', '.obsidian', '색인', 'log', 'graphify-out'])
const EXCLUDE_ROOT_FILES = new Set(['log.md', 'CLAUDE.md'])
/** 색인에서 뺄 폴더(보관함 기준 경로) */
const EXCLUDE_PATHS = new Set<string>()
/** 색인에서 뺄 파일: MOC 는 사람이 관리하는 짧은 시작점이라 찾기 결과에 올리지 않고, 그 링크도 들어오는 링크로 세지 않는다 */
export const MOC_FILE = 'wiki/인덱스 (MOC).md'
const EXCLUDE_FILES = new Set([MOC_FILE])

/** 노트가 모이는 폴더(보관함 기준) */
export const NOTES_DIR = 'wiki'

/** 노트의 폴더: wiki/ 아래 첫 하위 폴더(예 wiki/explain-diff/x.md → 'explain-diff'). wiki/ 바로 아래 노트는 '' */
export function noteFolder(relPath: string): string {
  const segs = relPath.split('/')
  if (segs[0] === NOTES_DIR) return segs.length > 2 ? segs[1]! : ''
  return segs.length > 1 ? segs[0]! : ''
}

/** 링크가 가리켜도 깨진 링크로 치지 않는 곳(색인 대상은 아니지만 있는 파일) */
const KNOWN_NON_INDEXED_PREFIXES = ['raw/', '색인/', 'log/']
const KNOWN_NON_INDEXED_FILES = new Set(['log', 'claude', '인덱스 (moc)', 'wiki/인덱스 (moc)'])

export interface ScannedFile { abs: string; size: number; mtimeMs: number }
export interface ScanResult {
  /** 키: 위키 루트 기준 상대 경로(NFC, '/', '.md' 포함) */
  files: Map<string, ScannedFile>
  /** raw/ 아래 파일 경로 */
  listedOnly: string[]
}

export function scanWiki(wiki: string, o: { listRaw?: boolean } = {}): ScanResult {
  const files = new Map<string, ScannedFile>()
  const listedOnly: string[] = []
  const walk = (absDir: string, rel: string, depth: number, inRaw: boolean): void => {
    let ents
    try { ents = readdirSync(absDir, { withFileTypes: true }) } catch { return }
    for (const e of ents) {
      if (e.name.startsWith('.')) continue
      const relPath = rel ? `${rel}/${e.name}` : e.name
      const relNfc = nfc(relPath)
      if (e.isDirectory()) {
        if (depth === 0 && EXCLUDE_TOP_DIRS.has(e.name)) {
          if (e.name === 'raw' && o.listRaw) walk(join(absDir, e.name), relPath, depth + 1, true)
          continue
        }
        if (EXCLUDE_PATHS.has(relNfc)) continue
        walk(join(absDir, e.name), relPath, depth + 1, inRaw)
      } else if (e.isFile()) {
        if (inRaw) { listedOnly.push(relNfc); continue }
        if (!e.name.endsWith('.md')) continue
        if (depth === 0 && EXCLUDE_ROOT_FILES.has(nfc(e.name))) continue
        if (EXCLUDE_FILES.has(relNfc)) continue
        const abs = join(absDir, e.name)
        let st
        try { st = statSync(abs) } catch { continue }
        files.set(relNfc, { abs, size: st.size, mtimeMs: st.mtimeMs })
      }
    }
  }
  walk(wiki, '', 0, false)
  listedOnly.sort()
  return { files, listedOnly }
}

// ───────────────────────── frontmatter ─────────────────────────

export type FmValue = string | string[]

function unquote(s: string): string {
  const t = s.trim()
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    return t.slice(1, -1).replace(/\\(["\\\/nt])/g, (_m, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c))
  }
  if (t.length >= 2 && t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1).replace(/''/g, "'")
  return t
}

function splitInlineList(inner: string): string[] {
  const items: string[] = []
  let cur = ''
  let q = ''
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i]!
    if (q) {
      cur += c
      if (c === '\\' && q === '"' && i + 1 < inner.length) { cur += inner[++i]; continue }
      if (c === q) q = ''
    } else if (c === '"' || c === "'") { q = c; cur += c }
    else if (c === ',') { items.push(cur); cur = '' }
    else cur += c
  }
  items.push(cur)
  return items.map(unquote).filter((x) => x !== '')
}

export function parseFrontmatter(text: string): { fm: Record<string, FmValue>; bodyStart: number; lines: string[] } {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const lines = src.split('\n')
  const none = { fm: Object.create(null) as Record<string, FmValue>, bodyStart: 0, lines }
  if ((lines[0] ?? '').trimEnd() !== '---') return none
  let end = -1
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i]!.trimEnd()
    if (l === '---' || l === '...') { end = i; break }
  }
  if (end < 0) return none
  // 프로토타입이 없는 객체: 'constructor'·'__proto__' 같은 키가 Object.prototype 과 섞이지 않게 한다
  const fm: Record<string, FmValue> = Object.create(null)
  for (let i = 1; i < end; i++) {
    const line = lines[i]!.replace(/\r$/, '')
    const m = /^([^\s:#\-][^:]*?):\s*(.*)$/.exec(line)
    if (!m) continue
    const key = m[1]!.trim()
    const rest = m[2]!.trim()
    if (rest === '') {
      const items: string[] = []
      let j = i + 1
      while (j < end && /^\s+-(\s|$)/.test(lines[j]!)) {
        items.push(unquote(lines[j]!.replace(/^\s+-\s*/, '').replace(/\r$/, '')))
        j++
      }
      if (items.length) { fm[key] = items; i = j - 1 } else fm[key] = ''
    } else if (rest.startsWith('[')) {
      let buf = rest
      let j = i
      while (!buf.includes(']') && j + 1 < end) { j++; buf += ' ' + lines[j]!.trim() }
      const close = buf.lastIndexOf(']')
      fm[key] = splitInlineList(buf.slice(1, close >= 0 ? close : undefined))
      i = j
    } else if (/^[>|][+-]?$/.test(rest)) {
      const parts: string[] = []
      let j = i + 1
      while (j < end && (/^\s/.test(lines[j]!) || lines[j]!.trim() === '')) { parts.push(lines[j]!.trim()); j++ }
      fm[key] = parts.filter(Boolean).join(' ')
      i = j - 1
    } else if (rest.startsWith('"') || rest.startsWith("'")) {
      fm[key] = unquote(rest)
    } else {
      fm[key] = rest.replace(/\s+#.*$/, '').trim()
    }
  }
  return { fm, bodyStart: end + 1, lines }
}

/** 줄바꿈·제어 문자(C0·DEL·C1·줄/문단 구분자)는 공백으로. 큰따옴표 안의 \\n 이스케이프가 생성 페이지의 줄 구조를 깨지 못하게 한다 */
// eslint-disable-next-line no-control-regex
const CTRL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g
const clean = (x: string): string => nfc(x).replace(CTRL_RE, ' ').trim()
function asList(v: FmValue | undefined): string[] {
  if (v === undefined) return []
  const arr = Array.isArray(v) ? v : [v]
  return arr.map((x) => clean(String(x))).filter(Boolean)
}
function asStr(v: FmValue | undefined): string | undefined {
  if (v === undefined) return undefined
  const s = Array.isArray(v) ? v.join(', ') : v
  const t = clean(s)
  return t === '' ? undefined : t
}

// ───────────────────────── 노트 하나 읽기 ─────────────────────────

const ASSET_EXT = /\.(png|jpe?g|gif|svg|webp|pdf|html?|json|csv|txt|mp4|base|canvas)$/i
const QUOTE_CAP = 300
const SUMMARY_CAP = 600

export interface ParsedNote {
  note: IndexedNote
  rawLinks: string[]
  /** 낱말 → 묶은 필드별 빈도(packTf) */
  terms: Array<[string, number]>
  /** 필드별 길이(낱말 수) 8개 */
  lens: number[]
}


/** frontmatter parent 값("[[경로|별칭]]" 또는 맨 경로)에서 대상 부분만 */
function parseParentRef(v: string | undefined): string | undefined {
  if (!v) return undefined
  const m = /\[\[([^\]\n]+?)\]\]/.exec(v)
  const t = (m ? m[1]! : v).split('|')[0]!.split('#')[0]!.trim()
  return t === '' || t.includes('{{') ? undefined : nfc(t)
}

export function parseNote(relPath: string, text: string, st: { size: number; mtimeMs: number }): ParsedNote {
  const { fm, bodyStart, lines } = parseFrontmatter(text)
  const folder = noteFolder(relPath)
  const base = basename(relPath, '.md')

  const headings: string[] = []
  const hl: Array<{ level: number; text: string; line: number }> = []
  const rawLinks = new Set<string>()
  let firstQuote: string | undefined
  let inFence = false
  let fenceCh = ''
  let fenceLen = 0
  for (let li = bodyStart; li < lines.length; li++) {
    const raw = lines[li]!.replace(/\r$/, '')
    const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(raw)
    if (fence) {
      const ch = fence[1]![0]!
      const len = fence[1]!.length
      if (!inFence) { inFence = true; fenceCh = ch; fenceLen = len; continue }
      if (ch === fenceCh && len >= fenceLen && /^\s{0,3}[`~]+\s*$/.test(raw)) { inFence = false; continue }
    }
    if (inFence) continue
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(raw)
    if (h && h[1]!.length <= 3) {
      const t = nfc(h[2]!.trim())
      hl.push({ level: h[1]!.length, text: t, line: li + 1 })
      if (h[1]!.length >= 2) headings.push(t)
    }
    if (firstQuote === undefined) {
      const q = /^\s*>+\s?(.*)$/.exec(raw)
      if (q) {
        let t = q[1]!.trim()
        const callout = /^\[![^\]]+\][+-]?\s*(.*)$/.exec(t)
        if (callout) t = callout[1]!.trim()
        if (t !== '') firstQuote = nfc(t).slice(0, QUOTE_CAP)
      }
    }
    const noCode = raw.replace(/`[^`]*`/g, '')
    if (noCode.includes('[[')) {
      for (const m of noCode.matchAll(/\[\[([^\]\n]+?)\]\]/g)) {
        const target = m[1]!.split('|')[0]!.split('#')[0]!.trim()
        if (target === '' || target.includes('{{') || ASSET_EXT.test(target)) continue
        rawLinks.add(nfc(target))
      }
    }
  }

  // 절 범위
  const total = lines.length - (text.endsWith('\n') ? 1 : 0)
  const sections: Record<string, [number, number]> = Object.create(null)
  for (let i = 0; i < hl.length; i++) {
    const cur = hl[i]!
    if (cur.level < 2) continue
    let end = total
    for (let j = i + 1; j < hl.length; j++) {
      if (hl[j]!.level <= cur.level) { end = hl[j]!.line - 1; break }
    }
    let name = cur.text
    for (let n = 2; Object.hasOwn(sections, name); n++) name = `${cur.text} (${n})`
    sections[name] = [cur.line, Math.max(cur.line, end)]
  }

  const bodyText = lines.slice(bodyStart).join('\n')
  const title = asStr(fm.title) ?? hl.find((x) => x.level === 1)?.text ?? nfc(base)
  const summaryRaw = asStr(fm.summary)
  // brokenegg 는 이슈 키(keys)·레포(repos)를 쓰지 않는다. 색인 형식을 pinta 판과 같게 두려고 빈 목록으로 둔다
  const keys: string[] = []
  const bodyKeys: string[] = []
  const summaryKeys: string[] = []
  const repos: string[] = []
  const parentRaw = parseParentRef(asStr(fm.parent))

  const note: IndexedNote = {
    title,
    folder,
    ...(asStr(fm.type) ? { type: asStr(fm.type)! } : {}),
    ...(asStr(fm.status) ? { status: asStr(fm.status)! } : {}),
    ...(asStr(fm.updated) ? { updated: asStr(fm.updated)! } : {}),
    ...(summaryRaw ? { summary: summaryRaw.slice(0, SUMMARY_CAP) } : {}),
    aliases: asList(fm.aliases),
    keys,
    summaryKeys,
    bodyKeys,
    repos,
    tags: asList(fm.tags),
    headings,
    ...(firstQuote ? { firstQuote } : {}),
    linksOut: [],
    linksIn: [],
    brokenLinks: [],
    bytes: st.size,
    lines: total,
    mtimeMs: st.mtimeMs,
    ...(Object.keys(sections).length ? { sections } : {}),
    ...(asStr(fm.source) ? { source: asStr(fm.source)! } : {}),
    // 해석 전 값. buildIndex 의 링크 해석 단계가 매번 다시 풀어 parent 에 넣는다
    ...(parentRaw ? { parentRaw } : {}),
  }

  // 필드별 낱말. 제목 필드에는 파일 이름도 넣는다(제목과 파일 이름이 다른 노트가 많다)
  const fieldText: string[] = [
    `${title}\n${base}`,
    note.aliases.join('\n'),
    note.keys.join(' '),
    note.summary ?? '',
    headings.join('\n'),
    note.firstQuote ?? '',
    [...note.tags, ...note.repos].join(' '),
    bodyText,
  ]
  const lens: number[] = new Array(FIELDS.length).fill(0)
  const meta = new Map<string, number>()
  let bodyCounts = new Map<string, number>()
  for (let f = 0; f < FIELDS.length; f++) {
    const toks = tokenize(fieldText[f]!)
    lens[f] = toks.length
    const counts = countTerms(toks)
    if (f === BODY_INDEX) { bodyCounts = counts; continue }
    const mul = 16 ** f
    for (const [t, c] of counts) meta.set(t, (meta.get(t) ?? 0) + Math.min(META_CAP, c) * mul)
  }
  const terms: Array<[string, number]> = []
  for (const [t, c] of bodyCounts) terms.push([t, (meta.get(t) ?? 0) * (BODY_CAP + 1) + Math.min(BODY_CAP, c)])
  for (const [t, m] of meta) if (!bodyCounts.has(t)) terms.push([t, m * (BODY_CAP + 1)])

  return { note, rawLinks: [...rawLinks], terms, lens }
}

// ───────────────────────── 링크 해석 ─────────────────────────

function isKnownNonIndexed(tNoMd: string): boolean {
  const lower = tNoMd.toLowerCase()
  if (KNOWN_NON_INDEXED_FILES.has(lower)) return true
  return KNOWN_NON_INDEXED_PREFIXES.some((p) => lower.startsWith(p))
}

interface Resolver { resolve: (target: string, fromFolder: string) => string | 'ignore' | undefined }

function makeResolver(paths: string[], listedOnly: string[] = []): Resolver {
  const exact = new Set(paths)
  // raw/ 의 원본(색인 대상 아님)을 파일 이름만으로 가리키는 링크([[서비스 기획서 (정리본)]])는 깨진 링크가 아니다
  const rawBases = new Set(listedOnly.map((p) => basename(p).replace(/\.[^.]+$/, '').toLowerCase()))
  const lowerMap = new Map<string, string>()
  const byBase = new Map<string, string[]>()
  const byBaseLower = new Map<string, string[]>()
  const push = (m: Map<string, string[]>, k: string, v: string): void => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]) }
  for (const p of paths) {
    lowerMap.set(p.toLowerCase(), p)
    const b = basename(p, '.md')
    push(byBase, b, p)
    push(byBaseLower, b.toLowerCase(), p)
  }
  const pick = (cands: string[] | undefined, fromFolder: string): string | undefined => {
    if (!cands || cands.length === 0) return undefined
    if (cands.length === 1) return cands[0]
    const same = cands.filter((c) => noteFolder(c) === fromFolder)
    return same.length === 1 ? same[0] : undefined
  }
  return {
    resolve(target, fromFolder) {
      const t = target.replace(/\\/g, '/').replace(/^\.?\//, '').trim()
      if (t === '' || t.endsWith('.base') || t.includes('{{')) return 'ignore'
      const noMd = t.replace(/\.md$/, '')
      const cand = `${noMd}.md`
      if (exact.has(cand)) return cand
      const low = lowerMap.get(cand.toLowerCase())
      if (low) return low
      if (isKnownNonIndexed(noMd)) return 'ignore'
      const lastSeg = noMd.includes('/') ? noMd.slice(noMd.lastIndexOf('/') + 1) : noMd
      const hit = pick(byBase.get(lastSeg), fromFolder) ?? pick(byBaseLower.get(lastSeg.toLowerCase()), fromFolder)
      if (hit) return hit
      // Obsidian 은 [[이름]] 을 보관함 어디서든 최단 경로로 푼다: 색인에서 뺀 MOC·raw 원본도 그렇게 찾는다
      if (isKnownNonIndexed(lastSeg) || rawBases.has(lastSeg.toLowerCase())) return 'ignore'
      return undefined
    },
  }
}

// ───────────────────────── PageRank ─────────────────────────

export function pageRank(order: string[], out: Map<string, string[]>, d = 0.85, iters = 60, eps = 1e-10): Record<string, number> {
  const n = order.length
  if (n === 0) return {}
  const idx = new Map(order.map((p, i) => [p, i]))
  const outIdx: Int32Array[] = order.map((p) => Int32Array.from((out.get(p) ?? []).map((t) => idx.get(t)!).filter((x) => x !== undefined)))
  let pr = new Float64Array(n).fill(1 / n)
  for (let it = 0; it < iters; it++) {
    const next = new Float64Array(n).fill((1 - d) / n)
    let dangling = 0
    for (let i = 0; i < n; i++) {
      const o = outIdx[i]!
      if (o.length === 0) dangling += pr[i]!
      else { const share = (d * pr[i]!) / o.length; for (let k = 0; k < o.length; k++) next[o[k]!] += share }
    }
    const add = (d * dangling) / n
    let diff = 0
    for (let i = 0; i < n; i++) { next[i] += add; diff += Math.abs(next[i]! - pr[i]!) }
    pr = next
    if (diff < eps) break
  }
  const res: Record<string, number> = {}
  for (let i = 0; i < n; i++) res[order[i]!] = pr[i]!
  return res
}

// ───────────────────────── 역색인 조각 ─────────────────────────

type ShardMap = Map<string, number[]>

/** 조각 하나를 Map 으로 읽는다(낱말이 'constructor' 여도 Object.prototype 과 섞이지 않는다). 파일이 없거나 읽다가 사라지면 PostingsMissingError */
function readShardFile(dir: string, s: number): ShardMap {
  const f = join(dir, shardFileName(s))
  let text: string
  try { text = readFileSync(f, 'utf8') } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new PostingsMissingError(`역색인 조각이 없다: ${f}`)
    throw e
  }
  const m: ShardMap = new Map()
  for (const [t, list] of Object.entries(JSON.parse(text) as Record<string, number[]>)) if (Array.isArray(list)) m.set(t, list)
  return m
}

function writeShardFile(dir: string, s: number, m: ShardMap): void {
  const entries = [...m.entries()]
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const obj: Record<string, number[]> = Object.create(null) // 프로토타입 없음: '__proto__' 키도 그냥 키다
  for (const [k, v] of entries) obj[k] = v
  writeFileSync(join(dir, shardFileName(s)), JSON.stringify(obj))
}

const newGen = (): string => `postings.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

function avgOf(lens: number[][], docs: (string | null)[]): number[] {
  const sum = new Array(FIELDS.length).fill(0)
  let live = 0
  for (let i = 0; i < docs.length; i++) {
    if (docs[i] === null) continue
    live++
    const l = lens[i]!
    for (let f = 0; f < FIELDS.length; f++) sum[f] += l[f] ?? 0
  }
  return sum.map((s) => (live ? s / live : 0))
}

/** 세대 폴더를 얼마나 오래 남기나. 다른 빌드가 이 세대를 읽는 중일 수 있다(빌드는 수 초, 여유를 크게) */
export const GENERATION_GRACE_MS = 10 * 60_000

/**
 * 오래된 세대 폴더를 지운다. 남기는 것: 지금 index.json 이 가리키는 세대(다른 빌드가 방금 덮었을 수 있어 다시 읽는다),
 * 이번 빌드가 쓴 세대, 그 직전 세대 하나(keep), 10분 안에 만든 세대.
 */
function cleanOldGenerations(outDir: string, out: string, keep: string[]): void {
  let ents
  try { ents = readdirSync(outDir, { withFileTypes: true }) } catch { return }
  const live = [...keep]
  const cur = readPrev(out)?.postings as PostingsDescriptor | undefined
  if (cur?.dir) live.push(cur.dir)
  const now = Date.now()
  for (const e of ents) {
    if (!e.isDirectory() || !e.name.startsWith('postings.') || live.includes(e.name)) continue
    try {
      if (now - statSync(join(outDir, e.name)).mtimeMs > GENERATION_GRACE_MS) rmSync(join(outDir, e.name), { recursive: true, force: true })
    } catch { /* 지우기 실패는 다음 빌드에서 다시 */ }
  }
}

// ───────────────────────── 빌드 ─────────────────────────

export interface BuildOpts {
  wiki: string
  /** index.json 경로. 역색인 조각은 같은 폴더에 둔다 */
  out: string
  /** 이전 색인. 없으면 out 에 있는 것을 읽어 본다 */
  prev?: WikiIndex
  /** true 면 이전 색인을 쓰지 않고 전부 다시 만든다 */
  fresh?: boolean
}

export interface BuildStats { parsed: number; reused: number; removed: number; fullPostings: boolean }
let lastStats: BuildStats | undefined
/** 마지막 buildIndex 호출의 통계(시험·측정용) */
export function lastBuildStats(): BuildStats | undefined { return lastStats }

function readPrev(out: string): WikiIndex | undefined {
  try {
    const idx = JSON.parse(readFileSync(out, 'utf8')) as WikiIndex
    return idx && idx.version === INDEX_VERSION ? idx : undefined
  } catch { return undefined }
}

function usablePostings(prev: WikiIndex | undefined, wiki: string, outDir: string): PostingsDescriptor | undefined {
  if (!prev || prev.version !== INDEX_VERSION || prev.wiki !== wiki) return undefined
  const d = prev.postings as PostingsDescriptor | undefined
  if (!d || d.format !== POSTINGS_FORMAT || d.shards !== SHARDS || !Array.isArray(d.docs) || !Array.isArray(d.lens)) return undefined
  if (!existsSync(join(outDir, d.dir))) return undefined
  return d
}

/**
 * 색인 만들기. 증분 병합 중 이전 세대의 조각이 사라졌으면(다른 빌드가 그 세대를 지웠다) 이전 색인을 버리고
 * 전부 다시 읽는 빌드로 한 번 넘어간다.
 */
export function buildIndex(opts: BuildOpts): WikiIndex {
  try {
    return buildIndexOnce(opts)
  } catch (e) {
    if (!(e instanceof PostingsMissingError) || opts.fresh) throw e
    return buildIndexOnce({ ...opts, prev: undefined, fresh: true })
  }
}

function buildIndexOnce(opts: BuildOpts): WikiIndex {
  const startedAt = new Date()
  const wiki = resolve(opts.wiki)
  const out = resolve(opts.out)
  const outDir = dirname(out)
  const prev = opts.fresh ? undefined : (opts.prev ?? readPrev(out))
  const prevDesc = usablePostings(prev, wiki, outDir)

  const { files, listedOnly } = scanWiki(wiki, { listRaw: true })
  const paths = [...files.keys()].sort()

  // 1) 읽을 것과 재사용할 것
  const prevDocId = new Map<string, number>()
  if (prevDesc) prevDesc.docs.forEach((p, i) => { if (p !== null) prevDocId.set(p, i) })
  const parsed = new Map<string, ParsedNote>()
  const reusedNotes = new Map<string, IndexedNote>()
  for (const p of paths) {
    const f = files.get(p)!
    const pn = prev?.notes[p]
    if (prevDesc && pn && prevDocId.has(p) && pn.mtimeMs === f.mtimeMs && pn.bytes === f.size && pn.rawLinks) {
      reusedNotes.set(p, pn)
      continue
    }
    parsed.set(p, parseNote(p, readFileSync(f.abs, 'utf8'), f))
  }
  const removed = prevDesc ? [...prevDocId.keys()].filter((p) => !files.has(p)) : []

  // 2) 문서 번호표. 증분이면 지난번 번호를 그대로 쓰고 새 문서는 빈 자리 → 끝에 붙인다
  let docs: (string | null)[]
  let lens: number[][]
  let incremental = !!prevDesc
  if (incremental) {
    docs = prevDesc!.docs.slice()
    lens = prevDesc!.lens.map((l) => l.slice())
    for (const p of removed) { const id = prevDocId.get(p)!; docs[id] = null; lens[id] = new Array(FIELDS.length).fill(0) }
    const holes: number[] = []
    docs.forEach((d, i) => { if (d === null) holes.push(i) })
    for (const p of [...parsed.keys()].sort()) {
      if (prevDocId.has(p)) continue
      const id = holes.length ? holes.shift()! : docs.length
      docs[id] = p
      lens[id] = []
    }
    const holeCount = docs.filter((d) => d === null).length
    if (docs.length > 64 && holeCount / docs.length > 0.25) incremental = false
  }
  if (!incremental) {
    // 전부 다시 읽는다
    for (const p of paths) if (!parsed.has(p)) { const f = files.get(p)!; parsed.set(p, parseNote(p, readFileSync(f.abs, 'utf8'), f)) }
    reusedNotes.clear()
    docs = paths.slice()
    lens = docs.map(() => [])
  }
  const docIdOf = new Map<string, number>()
  docs!.forEach((p, i) => { if (p !== null) docIdOf.set(p, i) })

  // 3) 역색인 조각
  const gen = newGen()
  let descDir: string
  const changedIds = new Set<number>()
  for (const p of parsed.keys()) changedIds.add(docIdOf.get(p)!)
  const purge = new Set<number>(changedIds)
  for (const p of removed) purge.add(prevDocId.get(p)!)
  for (const [p, pn] of parsed) lens![docIdOf.get(p)!] = pn.lens

  if (incremental && purge.size === 0) {
    descDir = prevDesc!.dir
  } else {
    descDir = gen
    const genDir = join(outDir, gen)
    mkdirSync(genDir, { recursive: true })
    const add: ShardMap[] = Array.from({ length: SHARDS }, () => new Map())
    try {
      for (const [p, pn] of parsed) {
        const id = docIdOf.get(p)!
        for (const [t, packed] of pn.terms) {
          const m = add[shardOf(t)]!
          const a = m.get(t)
          if (a) a.push(id, packed)
          else m.set(t, [id, packed])
        }
      }
      for (let s = 0; s < SHARDS; s++) {
        if (!incremental) { writeShardFile(genDir, s, add[s]!); continue }
        const old = readShardFile(join(outDir, prevDesc!.dir), s)
        const merged: ShardMap = new Map()
        for (const [t, list] of old) {
          let kept = list
          if (purge.size) {
            kept = []
            for (let i = 0; i < list.length; i += 2) if (!purge.has(list[i]!)) kept.push(list[i]!, list[i + 1]!)
          }
          if (kept.length) merged.set(t, kept)
        }
        for (const [t, list] of add[s]!) { const m = merged.get(t); merged.set(t, m ? m.concat(list) : list) }
        writeShardFile(genDir, s, merged)
      }
    } catch (e) {
      // 이전 세대 조각이 사라졌다: 반쯤 쓴 새 세대를 치우고 바깥(buildIndex)이 전체 빌드로 넘어가게 한다
      rmSync(genDir, { recursive: true, force: true })
      throw e
    }
  }

  // 4) 링크 해석과 그래프
  const resolver = makeResolver(paths, listedOnly)
  const notes: Record<string, IndexedNote> = {}
  for (const p of paths) {
    const base = parsed.get(p)?.note ?? reusedNotes.get(p)!
    const rawLinks = parsed.get(p)?.rawLinks ?? base.rawLinks ?? []
    const folder = noteFolder(p) // 재사용한 항목의 folder 도 믿지 않고 경로에서 다시 계산한다
    const out_ = new Set<string>()
    const broken = new Set<string>()
    for (const t of rawLinks) {
      const r = resolver.resolve(t, folder)
      if (r === 'ignore') continue
      if (r === undefined) broken.add(`[[${t}]]`)
      else if (r !== p) out_.add(r)
    }
    // parent 는 해석 전 원문(parentRaw)에서 매 빌드 다시 푼다: 재사용한 노트도 부모가 나중에 생기거나 사라지면 달라진다
    const { parent: _staleParent, ...rest } = base
    let parent: string | undefined
    if (base.parentRaw) {
      const r = resolver.resolve(base.parentRaw, folder)
      if (typeof r === 'string' && r !== 'ignore' && r !== p) parent = r
    }
    notes[p] = { ...rest, folder, ...(parent ? { parent } : {}), rawLinks, linksOut: [...out_].sort(), linksIn: [], brokenLinks: [...broken].sort() }
  }
  for (const p of paths) for (const t of notes[p]!.linksOut) notes[t]!.linksIn.push(p)
  for (const p of paths) notes[p]!.linksIn.sort()
  const outMap = new Map(paths.map((p) => [p, notes[p]!.linksOut]))
  const pagerank = pageRank(paths, outMap)

  const desc: PostingsDescriptor = {
    format: POSTINGS_FORMAT,
    dir: descDir,
    shards: SHARDS,
    docs: docs!,
    lens: lens!,
    avg: avgOf(lens!, docs!),
    live: docs!.filter((d) => d !== null).length,
  }
  const index: WikiIndex = {
    version: INDEX_VERSION,
    builtAt: startedAt.toISOString(),
    wiki,
    noteCount: paths.length,
    notes,
    listedOnly,
    postings: desc,
    pagerank,
  }
  writeFileAtomic(out, JSON.stringify(index))
  cleanOldGenerations(outDir, out, [descDir, gen, prevDesc?.dir ?? ''])
  registerIndexDir(index, outDir)
  lastStats = { parsed: parsed.size, reused: reusedNotes.size, removed: removed.length, fullPostings: !incremental }
  return index
}
