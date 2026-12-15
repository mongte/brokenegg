// 찾기: 순위 매기기(BM25F + 링크 그래프)와 bwiki 하위 명령의 순수 함수. SPEC 3·4절.
// 출력은 짧게 고정한다: 기본 결과 5개, 한 줄 220자 이하, 전체 2KB 이하(넘으면 줄이고 "… n개 더").
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { realInside, type IndexedNote, type WikiIndex } from './types.ts'
import {
  BODY_INDEX, FIELDS, POSTINGS_FORMAT, nfc, shardFileName, shardOf, tokenizeUnique, unpackTf,
  type PostingsDescriptor,
} from './tokenize.ts'

// ───────────────────────── 색인 폴더 등록 ─────────────────────────

const dirOf = new WeakMap<WikiIndex, string>()
/** build/load 가 부른다. 역색인 조각이 어느 폴더에 있는지 find 가 알게 한다 */
export function registerIndexDir(index: WikiIndex, dir: string): void { dirOf.set(index, dir) }
export function indexDirOf(index: WikiIndex): string | undefined { return dirOf.get(index) }

export class PostingsMissingError extends Error {
  constructor(msg: string) { super(msg); this.name = 'PostingsMissingError' }
}

const shardCache = new Map<string, Record<string, number[]>>()
function loadShard(dir: string, desc: PostingsDescriptor, s: number): Record<string, number[]> {
  const f = join(dir, desc.dir, shardFileName(s))
  const hit = shardCache.get(f)
  if (hit) return hit
  if (!existsSync(f)) throw new PostingsMissingError(`역색인 조각이 없다: ${f} (bwiki build 로 다시 만든다)`)
  let text: string
  try { text = readFileSync(f, 'utf8') } catch (e) {
    // existsSync 와 읽기 사이에 다른 빌드가 세대를 지울 수 있다
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new PostingsMissingError(`역색인 조각이 없다: ${f} (bwiki build 로 다시 만든다)`)
    throw e
  }
  const obj = JSON.parse(text) as Record<string, number[]>
  if (shardCache.size > 64) shardCache.clear()
  shardCache.set(f, obj)
  return obj
}

// ───────────────────────── 순위 변수(평가로 조정한다) ─────────────────────────

export interface RankParams {
  k1: number
  /** 필드 가중치(FIELDS 순서) */
  w: number[]
  /** 필드 길이 보정 b(FIELDS 순서) */
  b: number[]
  /** PageRank 사전 점수: 점수 × (1 + prAlpha × pr / 최대 pr) */
  prAlpha: number
  /** 상위 몇 개의 이웃에 점수를 나눠 줄까 */
  propTop: number
  /** 이웃에 나눠 주는 비율(상위 점수 × propGamma / sqrt(이웃 수)) */
  propGamma: number
  /** superseded·archived 노트에 곱하는 값 */
  stalePenalty: number
  /** 낱말 가중치(idf)에 거는 거듭제곱. 1 이면 BM25 그대로, 크면 흔한 낱말의 몫이 더 줄어든다 */
  idfPow: number
  /** 설명 문서(wiki/explain-diff/)에 곱하는 값. 이 노트들은 긴 본문에 낱말이 많아 지식 노트를 밀어내기 쉽다 */
  recordPenalty: number
  /** 질문 낱말 중 제목·별칭·요약에 든 몫(idf 가중 비율)에 곱해 더하는 값. 점수 × (1 + coverage × 몫) */
  coverage: number
  /** 같은 parent 를 가진 노트가 상위에 셋 이상 몰리면 둘째부터 곱하는 값(둘째 ×d, 셋째 ×d², …). 1 이면 끈다 */
  siblingDecay: number
  /** 1 이면 하위 노트가 결과에 들었을 때 그 parent 를 바로 뒤에 함께 보인다(n 안에서 맨 끝 결과를 밀어낸다). 0 이면 끈다 */
  showParent: number
}

// pinta 위키 평가(dev 문항, 2026-10-15)로 고른 값을 그대로 쓴다. 필드 가중치·길이 보정 b 는 출발점 그대로가 평탄한 꼭대기였다.
// 크게 움직인 것: 기록 문서 감점(recordPenalty), k1, idfPow, coverage. 이웃 전파는 있어도 없어도 비슷해 약하게만 둔다.
// keys 필드는 brokenegg 에서 비어 있다(이슈 키를 쓰지 않는다). 색인 형식을 pinta 판과 같게 두려고 자리만 남겼다.
export const DEFAULT_PARAMS: RankParams = {
  k1: 2.2,
  //     title aliases keys summary headings firstQuote tags body
  w: [4, 3, 5, 3, 1.5, 1.5, 1.5, 1],
  b: [0.5, 0.5, 0.3, 0.6, 0.5, 0.6, 0.3, 0.75],
  prAlpha: 0.15,
  propTop: 3,
  propGamma: 0.3,
  stalePenalty: 0.5,
  idfPow: 1.3,
  recordPenalty: 0.6,
  coverage: 2,
  siblingDecay: 0.9,
  showParent: 1,
}

export interface FindOpts {
  n?: number
  /** 역색인 폴더(index.json 이 있는 폴더). 없으면 build/load 가 등록한 값 */
  dir?: string
  params?: Partial<RankParams>
}

export interface FindHit {
  path: string
  score: number
  note: IndexedNote
  /** 점수로 오른 게 아니라, 이 하위 노트의 parent 라서 함께 보이는 노트. 값은 그 하위 노트의 경로 */
  parentOf?: string
}

// ───────────────────────── 색인에서 파생한 표(색인마다 한 번) ─────────────────────────

interface Derived {
  maxPr: number
  paths: string[]
  /** 폴더 허브: 파일 이름이 바로 위 폴더 이름과 같은 노트(wiki/explain-diff/explain-diff.md). 기록 문서 감점에서 뺀다 */
  hubs: Set<string>
}
const derivedCache = new WeakMap<WikiIndex, Derived>()
function derive(index: WikiIndex): Derived {
  const hit = derivedCache.get(index)
  if (hit) return hit
  let maxPr = 0
  for (const v of Object.values(index.pagerank)) if (v > maxPr) maxPr = v
  const paths = Object.keys(index.notes)
  const hubs = new Set<string>()
  for (const p of paths) {
    const segs = p.replace(/\.md$/, '').split('/')
    if (segs.length >= 2 && segs[segs.length - 1] === segs[segs.length - 2]) hubs.add(p)
  }
  const d: Derived = { maxPr: maxPr || 1, paths, hubs }
  derivedCache.set(index, d)
  return d
}

// ───────────────────────── find ─────────────────────────

export function find(index: WikiIndex, query: string, o: FindOpts = {}): FindHit[] {
  const P: RankParams = { ...DEFAULT_PARAMS, ...(o.params ?? {}) }
  const n = o.n ?? 5
  const desc = index.postings as PostingsDescriptor
  if (!desc || desc.format !== POSTINGS_FORMAT) throw new Error('색인 역색인 형식을 알 수 없다. bwiki build 로 다시 만든다')
  const dir = o.dir ?? dirOf.get(index)
  if (!dir) throw new Error('역색인 폴더를 모른다(find 의 dir 옵션 또는 loadIndex/buildIndex 로 얻은 색인이 필요하다)')
  const D = derive(index)

  const terms = tokenizeUnique(query)

  const N = Math.max(1, desc.live)
  const scores = new Float64Array(desc.docs.length)
  const cov = new Float64Array(P.coverage > 0 ? desc.docs.length : 0)
  let idfSum = 0
  const touched: number[] = []
  const tf: number[] = new Array(FIELDS.length).fill(0)
  const nf = FIELDS.length
  for (const t of terms) {
    // 낱말이 'constructor' 여도 Object.prototype 의 것을 집지 않게 자기 키인지 본다
    const shard = loadShard(dir, desc, shardOf(t))
    const list = Object.hasOwn(shard, t) ? shard[t] : undefined
    if (!Array.isArray(list)) continue
    const df = list.length / 2
    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5)) ** P.idfPow
    idfSum += idf
    for (let i = 0; i < list.length; i += 2) {
      const id = list[i]!
      unpackTf(list[i + 1]!, tf)
      const len = desc.lens[id]!
      let wtf = 0
      for (let f = 0; f < nf; f++) {
        const c = tf[f]!
        if (c === 0) continue
        const avg = desc.avg[f]! || 1
        wtf += (P.w[f]! * c) / (1 - P.b[f]! + (P.b[f]! * (len[f] ?? 0)) / avg)
      }
      if (scores[id] === 0) touched.push(id)
      scores[id] += (idf * wtf) / (P.k1 + wtf)
      if (P.coverage > 0 && (tf[0]! > 0 || tf[1]! > 0 || tf[3]! > 0)) cov[id] += idf
    }
  }

  // 사전 점수(PageRank)와 상태 보정
  const cur = new Map<string, number>()
  for (const id of touched) {
    const path = desc.docs[id]
    if (path === null || path === undefined) continue
    const note = index.notes[path]
    if (!note) continue
    let s = scores[id]! * (1 + (P.prAlpha * (index.pagerank[path] ?? 0)) / D.maxPr)
    if (P.coverage > 0 && idfSum > 0) s *= 1 + (P.coverage * cov[id]!) / idfSum
    if (note.folder === 'explain-diff' && !D.hubs.has(path)) s *= P.recordPenalty
    if (note.status === 'superseded' || note.status === 'archived') s *= P.stalePenalty
    cur.set(path, s)
  }

  // 1단계 이웃에 감쇠 점수 전파(교차 질문용)
  const ranked = [...cur.entries()].sort((a, b) => b[1] - a[1])
  const top = ranked.slice(0, P.propTop)
  const add = new Map<string, number>()
  for (const [p, s] of top) {
    const note = index.notes[p]!
    const nb = new Set([...note.linksOut, ...note.linksIn])
    if (nb.size === 0) continue
    const share = (s * P.propGamma) / Math.sqrt(nb.size)
    for (const q of nb) add.set(q, (add.get(q) ?? 0) + share)
  }
  for (const [q, v] of add) {
    const qn = index.notes[q]
    if (!qn || v <= 0) continue
    const pen = qn.status === 'superseded' || qn.status === 'archived' ? P.stalePenalty : 1
    cur.set(q, (cur.get(q) ?? 0) + v * pen)
  }

  const byScore = (a: [string, number], b: [string, number]): number => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)
  let all = [...cur.entries()].sort(byScore)

  // 다양성: 같은 parent 를 가진 형제가 상위에 셋 이상 몰리면 둘째부터 조금씩 낮춘다(한 묶음이 결과를 다 차지하지 않게)
  if (P.siblingDecay < 1) {
    const win = Math.max(10, n * 2)
    const groups = new Map<string, number[]>()
    all.slice(0, win).forEach(([p], i) => {
      const par = index.notes[p]?.parent
      if (!par) return
      const g = groups.get(par)
      if (g) g.push(i); else groups.set(par, [i])
    })
    let changed = false
    for (const idxs of groups.values()) {
      if (idxs.length < 3) continue
      idxs.forEach((i, r) => {
        if (r === 0) return
        all[i] = [all[i]![0], all[i]![1] * P.siblingDecay ** r]
        changed = true
      })
    }
    if (changed) all = all.sort(byScore)
  }

  const toHit = ([path, score]: [string, number]): FindHit => ({ path, score, note: index.notes[path]! })
  if (!(P.showParent > 0)) return all.slice(0, n).map(toHit)

  // 하위 노트가 오르면 그 parent 를 바로 뒤에 함께 보인다. n 안에서 맨 끝 결과를 밀어낸다.
  // 하위 노트와 parent 는 둘 다 보이는 것이 원칙이다: 마지막 한 자리만 남았는데 그 자리의 후보가 하위 노트(parent 가 아직 안 보임)면
  // 하위 노트 하나만 남기지 않고, 그 앞의 (parent 와 짝이 아닌) 맨 끝 결과를 하나 비워 둘이 함께 들어가게 한다.
  const topSet = new Set(all.slice(0, n).map(([p]) => p))
  const used = new Set<string>()
  const result: FindHit[] = []
  for (const cand of all.slice(0, n)) {
    const [path] = cand
    if (result.length >= n) break
    if (used.has(path)) continue
    const par = index.notes[path]?.parent
    const needParent = !!par && !!index.notes[par] && !topSet.has(par) && !used.has(par) && par !== path
    if (needParent && result.length + 2 > n) {
      // 짝이 아닌 맨 끝 결과(점수 순으로 가장 낮은 것)를 비운다
      let k = -1
      for (let i = result.length - 1; i >= 0; i--) {
        const r = result[i]!
        if (r.parentOf || result[i + 1]?.parentOf === r.path) continue
        k = i
        break
      }
      if (k >= 0) { used.delete(result[k]!.path); result.splice(k, 1) }
    }
    used.add(path)
    result.push(toHit(cand))
    if (needParent && result.length < n) {
      used.add(par!)
      result.push({ path: par!, score: cand[1], note: index.notes[par!]!, parentOf: path })
    }
  }
  return result
}

// ───────────────────────── 노트 찾기(경로·제목·파일 이름) ─────────────────────────

export interface Resolved { path?: string; candidates: string[] }

export function resolveNote(index: WikiIndex, ref: string): Resolved {
  const r = nfc(ref).trim().replace(/\.md$/, '')
  if (r === '') return { candidates: [] }
  const paths = Object.keys(index.notes)
  if (index.notes[`${r}.md`]) return { path: `${r}.md`, candidates: [] }
  const low = r.toLowerCase()
  const eq = (f: (p: string) => string): string[] => paths.filter((p) => f(p).toLowerCase() === low)
  for (const f of [(p: string) => p.replace(/\.md$/, ''), (p: string) => index.notes[p]!.title, (p: string) => p.replace(/^.*\//, '').replace(/\.md$/, '')]) {
    const c = eq(f)
    if (c.length === 1) return { path: c[0], candidates: [] }
    if (c.length > 1) return { candidates: c.slice(0, 8) }
  }
  const sub = paths.filter((p) => p.toLowerCase().includes(low) || index.notes[p]!.title.toLowerCase().includes(low))
  if (sub.length === 1) return { path: sub[0], candidates: [] }
  return { candidates: sub.slice(0, 8) }
}

// ───────────────────────── related / section ─────────────────────────

export interface RelatedHit { path: string; score: number; dir: 'out' | 'in' | 'both' }

export function related(index: WikiIndex, path: string, n = 8): RelatedHit[] {
  const note = index.notes[path]
  if (!note) return []
  const D = derive(index)
  const out = new Set(note.linksOut)
  const inn = new Set(note.linksIn)
  const res: RelatedHit[] = []
  for (const q of new Set([...out, ...inn])) {
    const both = out.has(q) && inn.has(q)
    const score = (out.has(q) ? 1 : 0) + (inn.has(q) ? 1 : 0) + (2 * (index.pagerank[q] ?? 0)) / D.maxPr
    res.push({ path: q, score, dir: both ? 'both' : out.has(q) ? 'out' : 'in' })
  }
  return res.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : 1)).slice(0, n)
}

export interface SectionResult {
  path: string
  heading: string
  startLine: number
  endLine: number
  text: string
  truncated: boolean
}

export const SECTION_MAX_BYTES = 6 * 1024
const byteLen = (s: string): number => Buffer.byteLength(s, 'utf8')

/** 줄 단위로 maxBytes 안에 자른다. 잘리면 안내 한 줄을 붙인다 */
function cutLines(lines: string[], maxBytes: number, hint: (rest: number) => string): { text: string; truncated: boolean } {
  let used = 0
  const kept: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const add = byteLen(lines[i]!) + 1
    if (used + add > maxBytes) {
      const rest = lines.length - i
      return { text: [...kept, hint(rest)].join('\n'), truncated: true }
    }
    kept.push(lines[i]!)
    used += add
  }
  return { text: kept.join('\n'), truncated: false }
}

export function findHeading(note: IndexedNote, heading: string): string | undefined {
  if (!note.sections) return undefined
  const h = nfc(heading).trim().toLowerCase()
  const names = Object.keys(note.sections)
  return names.find((x) => x.toLowerCase() === h)
    ?? names.find((x) => x.toLowerCase().startsWith(h))
    ?? names.find((x) => x.toLowerCase().includes(h))
}

export function readNoteLines(index: WikiIndex, path: string): string[] {
  const file = join(index.wiki, path)
  // 색인 파일이 손상됐거나 위키 안에 심링크가 있어도 위키 밖 파일은 읽지 않는다
  if (!realInside(index.wiki, file)) throw new Error(`위키 밖의 파일은 읽지 않는다: ${path}`)
  const text = readFileSync(file, 'utf8')
  const lines = text.split('\n')
  if (text.endsWith('\n')) lines.pop()
  return lines.map((l) => l.replace(/\r$/, ''))
}

export function section(index: WikiIndex, path: string, heading: string, maxBytes = SECTION_MAX_BYTES): SectionResult | undefined {
  const note = index.notes[path]
  if (!note) return undefined
  const name = findHeading(note, heading)
  if (!name) return undefined
  const [s, e] = note.sections![name]!
  const lines = readNoteLines(index, path).slice(s - 1, e)
  while (lines.length > 1 && lines[lines.length - 1]!.trim() === '') lines.pop() // 절 끝의 빈 줄은 뺀다
  const { text, truncated } = cutLines(lines, maxBytes, (rest) => `… (${rest}줄 더. ${path} ${s}~${e}줄)`)
  return { path, heading: name, startLine: s, endLine: e, text, truncated }
}

// ───────────────────────── 출력 줄 만들기 ─────────────────────────

export const LINE_MAX_CHARS = 220
export const OUTPUT_MAX_BYTES = 2000
const MIN_TEXT_BYTES = 24

export interface LineItem {
  path: string
  text: string
  meta: string
  /** 줄 머리 표시(related 의 방향 등) */
  mark?: string
  score?: number
}

/** 화면용 한 줄 글: 링크·강조 기호를 걷어 낸다 */
export function plain(s: string): string {
  return s
    .replace(/\[\[([^\]|]*?)\|([^\]]*?)\]\]/g, '$2')
    .replace(/\[\[([^\]]*?)\]\]/g, (_m, t: string) => t.replace(/#.*$/, '').replace(/^.*\//, ''))
    .replace(/[`*]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function metaOf(note: IndexedNote, nowMs: number): string {
  const old = note.updated ? nowMs - Date.parse(note.updated) > 30 * 86400_000 : false
  // brokenegg 노트 status: draft | review | done. done 이 아닌 것(검토 전·초안)은 찾기 결과에 표시한다
  const notActive = note.status !== undefined && note.status !== 'done' && note.status !== 'active'
  if (!notActive && !old) return ''
  return [note.status, note.updated].filter(Boolean).join('·')
}

export function lineItem(index: WikiIndex, path: string, nowMs = Date.now(), extra: Partial<LineItem> = {}): LineItem {
  const n = index.notes[path]!
  return {
    path: path.replace(/\.md$/, ''),
    text: plain(n.summary ?? n.firstQuote ?? n.title),
    meta: metaOf(n, nowMs),
    ...extra,
  }
}

const chars = (s: string): string[] => Array.from(s)
function truncChars(s: string, max: number): string {
  const a = chars(s)
  return a.length <= max ? s : a.slice(0, Math.max(0, max - 1)).join('') + '…'
}
function truncBytes(s: string, max: number): string {
  if (byteLen(s) <= max) return s
  const a = chars(s)
  let out = ''
  let used = 0
  for (const c of a) {
    const b = byteLen(c)
    if (used + b + 3 > max) break
    out += c
    used += b
  }
  return out + '…'
}

export interface FittedLines { items: LineItem[]; lines: string[]; more: number; text: string }

/** 한 줄 220자, 전체 maxBytes 안으로 줄인다. 모자라면 뒤 줄부터 빼고 "… n개 더" 를 붙인다 */
export function fitLines(items: LineItem[], maxBytes = OUTPUT_MAX_BYTES): FittedLines {
  const prepared = items.map((it) => {
    const head = `${it.mark ? it.mark + ' ' : ''}${it.path}`
    const tail = it.meta ? `  [${it.meta}]` : ''
    const sep = it.text ? ' — ' : ''
    const textMax = Math.max(8, LINE_MAX_CHARS - chars(head + sep + tail).length)
    return { it, head, tail, sep, text: truncChars(it.text, textMax) }
  })
  const compose = (p: (typeof prepared)[number], text: string): string => `${p.head}${text ? p.sep + text : ''}${p.tail}`
  let k = prepared.length
  let texts: string[] = prepared.map((p) => p.text)
  const total = (): number => prepared.slice(0, k).reduce((s, p, i) => s + byteLen(compose(p, texts[i]!)) + 1, 0)
  if (total() > maxBytes) {
    for (; k > 0; k--) {
      const moreBytes = k < prepared.length ? byteLen(`… ${prepared.length - k}개 더`) + 1 : 0
      const fixed = prepared.slice(0, k).reduce((s, p) => s + byteLen(p.head + p.sep + p.tail) + 1, 0)
      let budget = maxBytes - moreBytes - fixed
      if (budget < MIN_TEXT_BYTES * k) continue
      // 물 채우기: 짧은 글은 그대로 두고 남은 몫을 긴 글에 나눈다
      const order = prepared.slice(0, k).map((p, i) => i).sort((a, b) => byteLen(prepared[a]!.text) - byteLen(prepared[b]!.text))
      const next = prepared.map((p) => p.text)
      let left = budget
      order.forEach((i, rank) => {
        const share = Math.floor(left / (order.length - rank))
        const sz = byteLen(prepared[i]!.text)
        if (sz <= share) { left -= sz; return }
        next[i] = truncBytes(prepared[i]!.text, share)
        left -= byteLen(next[i]!)
      })
      texts = next
      budget = 0
      break
    }
  }
  const more = prepared.length - k
  const lines = prepared.slice(0, k).map((p, i) => compose(p, texts[i]!))
  if (more > 0) lines.push(`… ${more}개 더`)
  return { items: items.slice(0, k), lines, more, text: lines.join('\n') }
}
