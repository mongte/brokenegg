// 생성 페이지 `색인/` (보관함 루트, 결정적 생성, 손편집 금지).
// 색인(WikiIndex)만 받아 종류(type)별 목록과 explain-diff 설명 문서 목록을 만든다. LLM 은 쓰지 않는다.
// 같은 색인이면 항상 같은 내용이고, 내용이 같으면 파일을 다시 쓰지 않는다(mtime 도 그대로).
// 이유: 이 폴더를 고치면 watch 이벤트가 사이클을 다시 깨운다. 바뀐 게 없는데 다시 쓰면 사이클이 끝나지 않는다.
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { writeFileAtomic } from '../lib/fsx.ts'
import { realInside, type IndexedNote, type WikiIndex } from './types.ts'

export const GENERATED_MARK = '<!-- 자동 생성: bwiki. 손으로 고치지 않는다 -->'
/** 생성 페이지가 사는 위키 하위 폴더 */
export const PAGES_DIR = '색인'
/**
 * renderPages 가 만들지 않지만 다른 코드가 같은 표식으로 만드는 생성 페이지(지금은 없다. pinta 판의 사용 현황 페이지 자리).
 * writePages 가 "이번에 안 만든 생성 페이지"로 보고 지우지 않게, listGenerated 도 이것을 돌려주지 않는다.
 */
export const EXTERNAL_GENERATED: ReadonlySet<string> = new Set<string>()
/** 한 페이지 상한(바이트). 넘으면 `-2` 처럼 나눈다 */
export const PAGE_BUDGET = 16 * 1024
/** 머리말·안내 줄이 차지할 몫. 본문 줄은 PAGE_BUDGET - 이 값 안에서 채운다 */
const HEADER_RESERVE = 1024

/** 노트 폴더(보관함 기준) */
const NOTES_PREFIX = 'wiki/'
/** wiki/ 아래에서 일반 노트가 아닌 하위 폴더(explain-diff 스킬 양식의 설명 문서) */
export const RECORD_FOLDER = 'explain-diff'

/**
 * type 표(생성 페이지의 절 순서). brokenegg-doc/CLAUDE.md 의 type 표와 같아야 한다.
 * 표에 없는 type(또는 type 없음)은 마지막 「기타」 절에 모은다.
 */
export const TYPE_GROUPS: ReadonlyArray<{ type: string; label: string }> = [
  { type: 'company', label: '회사·사업' },
  { type: 'solution', label: '솔루션·서비스' },
  { type: 'tech', label: '핵심 기술·아키텍처' },
  { type: 'design', label: '디자인 시스템' },
  { type: 'copy', label: '홈페이지 카피' },
  { type: 'decision', label: '결정과 이유' },
  { type: 'incident', label: '사고와 규칙' },
  { type: 'reference', label: '목록·허브' },
  { type: 'task', label: '설명 문서(explain-diff)' },
]
export const OTHER_LABEL = '기타'

const bytes = (s: string): number => Buffer.byteLength(s, 'utf8')
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()
const stem = (rel: string): string => rel.replace(/\.md$/, '')
const baseName = (rel: string): string => stem(rel).replace(/^.*\//, '')

/** 일반 노트인가: wiki/ 아래이고 wiki/explain-diff/ 밖(정리·lint 의 대상) */
export function isGeneralNote(rel: string, n: Pick<IndexedNote, 'folder'>): boolean {
  return rel.startsWith(NOTES_PREFIX) && n.folder !== RECORD_FOLDER
}

/** 링크 글: 파일 이름이 보관함에서 하나뿐이면 `[[이름]]`(Obsidian 최단 경로), 겹치면 보관함 기준 경로 */
function linker(index: WikiIndex): (rel: string) => string {
  const count = new Map<string, number>()
  for (const r of Object.keys(index.notes)) count.set(baseName(r), (count.get(baseName(r)) ?? 0) + 1)
  return (rel) => `[[${(count.get(baseName(rel)) ?? 0) > 1 ? stem(rel) : baseName(rel)}]]`
}

// ───────────── 페이지 조립 ─────────────

interface Logical {
  /** 위키 기준 상대 경로에서 `.md` 를 뺀 것(예: `색인/결정`) */
  base: string
  title: string
  intro: string[]
  /** 본문 조각(줄 하나 또는 절 하나). 쪽 나누기 단위 */
  blocks: string[]
}

function today(): string {
  const d = new Date()
  const z = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`
}

/** 조각을 상한 안에서 쪽으로 나눈다. 조각 하나가 상한보다 커도 혼자 한 쪽을 차지한다 */
function chunk(blocks: string[], budget: number): string[][] {
  const pages: string[][] = []
  let cur: string[] = []
  let size = 0
  for (const b of blocks) {
    const add = bytes(b) + 1
    if (cur.length && size + add > budget) { pages.push(cur); cur = []; size = 0 }
    cur.push(b)
    size += add
  }
  if (cur.length || pages.length === 0) pages.push(cur)
  return pages
}

/** 쪽 이름: 첫 쪽은 base, 둘째부터 `base-2` */
const pageName = (base: string, i: number): string => (i === 0 ? base : `${base}-${i + 1}`)

interface Rendered { path: string; body: string }

function renderLogical(l: Logical): Rendered[] {
  const parts = chunk(l.blocks, PAGE_BUDGET - HEADER_RESERVE - bytes(l.intro.join('\n')))
  return parts.map((blocks, i) => {
    const nav: string[] = []
    if (parts.length > 1) {
      if (i === 0) nav.push(`쪽이 나뉘어 있다: ${parts.slice(1).map((_, j) => `[[${pageName(l.base, j + 1)}]]`).join(' · ')}`)
      else nav.push(`처음 쪽: [[${l.base}]] (${i + 1}/${parts.length})`)
    }
    const head = [GENERATED_MARK, '', `# ${l.title}`, '', ...(i === 0 ? l.intro : []), ...(i === 0 && l.intro.length ? [''] : []), ...nav, ...(nav.length ? [''] : [])]
    return { path: `${pageName(l.base, i)}.md`, body: [...head, ...blocks].join('\n') + '\n' }
  })
}

// ───────────── 쪽 내용 ─────────────

function noteLine(rel: string, n: IndexedNote, link: (rel: string) => string): string {
  const text = oneLine(n.summary ?? n.firstQuote ?? n.title)
  const st = n.status && n.status !== 'done' && n.status !== 'active' ? `(${n.status}) ` : ''
  return `- ${st}${link(rel)} — ${text}`
}

/** `parent:` 값(따옴표·위키링크·별칭·`.md` 가 섞여 있다)에서 노트 경로를 찾는다. 못 찾으면 undefined */
function resolveParent(index: WikiIndex, raw: string, self: string): string | undefined {
  const t = raw.trim().replace(/^["']|["']$/g, '').replace(/^\[\[|\]\]$/g, '').replace(/[|#].*$/, '').trim().normalize('NFC')
  if (!t) return undefined
  const rel = t.endsWith('.md') ? t : `${t}.md`
  if (index.notes[rel]) return rel === self ? undefined : rel
  const hits = Object.keys(index.notes).filter((k) => k.endsWith(`/${rel}`) || k === rel)
  return hits.length === 1 && hits[0] !== self ? hits[0] : undefined
}

/** 노트의 parent. 색인에 parent 필드가 있으면 그것, 없으면 노트 파일 frontmatter 의 `parent:` 한 줄을 직접 읽는다(YAML 전체를 읽지 못하는 노트도 있어 줄만 본다) */
function parentOf(index: WikiIndex, rel: string, n: IndexedNote, wiki?: string): string | undefined {
  let raw = (n as IndexedNote & { parent?: string }).parent
  if (raw === undefined && wiki) {
    try {
      const f = join(wiki, rel)
      raw = realInside(wiki, f) ? fmValue(readFileSync(f, 'utf8'), 'parent') : undefined // 위키 밖을 가리키는 심링크는 읽지 않는다
    } catch { raw = undefined }
  }
  return raw ? resolveParent(index, raw, rel) : undefined
}

/** 목록 블록: parent 가 같은 폴더에 있는 최상위 노트면 그 줄 아래에 한 단계 들여쓴다. 부모 줄과 자식 줄은 한 블록(쪽이 중간에서 나뉘지 않는다) */
function nestedBlocks(index: WikiIndex, list: [string, IndexedNote][], wiki: string | undefined, link: (rel: string) => string): string[] {
  const inList = new Set(list.map(([r]) => r))
  const par = new Map<string, string>()
  for (const [rel, n] of list) {
    const p = parentOf(index, rel, n, wiki)
    if (p && inList.has(p)) par.set(rel, p)
  }
  // 한 단계만: 부모도 자식이면(손자·순환) 그 노트는 최상위로 둔다
  for (const [rel, p] of [...par]) if (par.has(p)) par.delete(rel)
  const kids = new Map<string, [string, IndexedNote][]>()
  for (const e of list) {
    const p = par.get(e[0])
    if (p) { if (!kids.has(p)) kids.set(p, []); kids.get(p)!.push(e) }
  }
  return list.filter(([r]) => !par.has(r)).map(([rel, n]) =>
    [noteLine(rel, n, link), ...(kids.get(rel) ?? []).map(([r, k]) => `  ${noteLine(r, k, link)}`)].join('\n'))
}

/** 「색인/종류별」: 일반 노트를 type 표 순서의 절로 나눈다. 절 하나가 한 블록이라 쪽은 절 단위로 나뉜다 */
function typePages(index: WikiIndex, wiki: string | undefined, link: (rel: string) => string): Logical[] {
  const known = new Set(TYPE_GROUPS.map((g) => g.type))
  const groups = new Map<string, [string, IndexedNote][]>()
  for (const [rel, n] of Object.entries(index.notes)) {
    if (!isGeneralNote(rel, n)) continue
    const t = n.type && known.has(n.type) ? n.type : OTHER_LABEL
    if (!groups.has(t)) groups.set(t, [])
    groups.get(t)!.push([rel, n])
  }
  const order = [...TYPE_GROUPS.map((g) => ({ key: g.type, title: `${g.label} (${g.type})` })), { key: OTHER_LABEL, title: `${OTHER_LABEL} (표에 없는 type 또는 type 없음)` }]
  const blocks: string[] = []
  let total = 0
  for (const g of order) {
    const list = groups.get(g.key)
    if (!list?.length) continue
    list.sort((a, b) => cmp(a[0], b[0]))
    total += list.length
    const lines = nestedBlocks(index, list, wiki, link)
    blocks.push([...(blocks.length ? [''] : []), `## ${g.title}`, ...lines].join('\n')) // 절 사이에 빈 줄
  }
  if (total === 0) return []
  return [{
    base: `${PAGES_DIR}/종류별`,
    title: '색인 — 종류별',
    intro: [`wiki/ 의 노트 ${total}개(설명 문서 제외)를 frontmatter type 으로 나눈 목록. 한 줄은 그 노트가 답하는 것(summary)이고, (draft)·(review) 는 아직 확정되지 않은 노트다. 위로: [[인덱스 (MOC)]]`],
    blocks,
  }]
}

/** 「색인/explain-diff」: wiki/explain-diff/ 의 설명 문서(새 것부터) */
function recordPages(index: WikiIndex, link: (rel: string) => string): Logical[] {
  const list = Object.entries(index.notes).filter(([rel, n]) => rel.startsWith(NOTES_PREFIX) && n.folder === RECORD_FOLDER)
  if (list.length === 0) return []
  list.sort((a, b) => cmp(b[0], a[0]))
  return [{
    base: `${PAGES_DIR}/explain-diff`,
    title: '색인 — 설명 문서(explain-diff)',
    intro: [`코드 변경을 풀어 쓴 설명 문서 ${list.length}개(explain-diff 스킬이 만든다. 새 것부터). 위로: [[인덱스 (MOC)]]`],
    blocks: list.map(([rel, n]) => `- ${link(rel)} — ${oneLine(n.summary ?? n.title)}`),
  }]
}

// ───────────── frontmatter ─────────────

/** 생성 페이지의 frontmatter 를 뗀 본문 */
export function bodyOf(content: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(content)
  return m ? content.slice(m[0].length) : content
}

function fmValue(content: string, key: string): string | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)
  if (!m) return undefined
  const line = new RegExp(`^${key}:\\s*(.+?)\\s*$`, 'm').exec(m[1]!)
  return line?.[1]
}

function frontmatter(title: string, created: string, updated: string): string {
  return ['---', `title: ${JSON.stringify(title)}`, 'type: reference', 'status: done', 'tags: [색인, 자동생성]', `created: ${created}`, `updated: ${updated}`, '---', ''].join('\n')
}

// ───────────── 공개 함수 ─────────────

export interface RenderOpts {
  /** 지금 있는 파일을 읽어 updated 를 유지한다(내용이 같으면 날짜를 바꾸지 않는다). 없으면 모두 새 페이지로 본다 */
  wiki?: string
  /** YYYY-MM-DD. 기본은 오늘 */
  today?: string
}

/** 생성 페이지 전체. 키는 보관함 기준 상대 경로(`색인/종류별.md`) */
export function renderPages(index: WikiIndex, opts: RenderOpts = {}): Map<string, string> {
  const day = opts.today ?? today()
  const link = linker(index)
  const logicals = [...typePages(index, opts.wiki, link), ...recordPages(index, link)]
  const out = new Map<string, string>()
  for (const l of logicals) {
    const rendered = renderLogical(l)
    rendered.forEach((r, i) => {
      const title = rendered.length > 1 ? `${l.title} (${i + 1}/${rendered.length})` : l.title
      let prev: string | undefined
      if (opts.wiki) {
        const f = join(opts.wiki, r.path)
        try { if (existsSync(f)) prev = readFileSync(f, 'utf8') } catch { prev = undefined }
      }
      const same = prev !== undefined && bodyOf(prev) === r.body
      const created = (prev && fmValue(prev, 'created')) || day
      const updated = same ? (fmValue(prev!, 'updated') || day) : day
      out.set(r.path, frontmatter(title, created, updated) + r.body)
    })
  }
  return out
}

/**
 * 생성 페이지인가: frontmatter 를 뗀 뒤 첫 비어 있지 않은 줄이 표식과 같을 때만.
 * (본문 중간이나 사람이 쓴 글 안에 표식 문장이 들어 있다고 해서 생성 페이지로 보지 않는다 — 덮어쓰기·지우기의 근거가 된다)
 */
export function isGeneratedContent(content: string): boolean {
  const first = bodyOf(content.charCodeAt(0) === 0xfeff ? content.slice(1) : content).split(/\r?\n/).find((l) => l.trim() !== '')
  return first !== undefined && first.trimEnd() === GENERATED_MARK
}

/** `색인/` 아래 지금 있는 생성 페이지(머리 표식이 있는 .md). 표식 없는 파일은 사람이 둔 것이라 건드리지 않는다. 심링크는 따라가지 않는다 */
export function listGenerated(wiki: string): string[] {
  const root = join(wiki, PAGES_DIR)
  const found: string[] = []
  const walk = (dir: string, rel: string): void => {
    let names: string[]
    try { names = readdirSync(dir) } catch { return }
    for (const name of names) {
      const full = join(dir, name)
      const r = `${rel}/${name}`
      let st: ReturnType<typeof lstatSync>
      try { st = lstatSync(full) } catch { continue }
      if (st.isSymbolicLink()) continue
      if (st.isDirectory()) { walk(full, r); continue }
      if (!st.isFile() || !name.endsWith('.md')) continue
      if (EXTERNAL_GENERATED.has(r)) continue
      try { if (isGeneratedContent(readFileSync(full, 'utf8'))) found.push(r) } catch { /* 읽지 못하면 건너뜀 */ }
    }
  }
  try { if (lstatSync(root).isSymbolicLink()) return [] } catch { return [] }
  walk(root, PAGES_DIR)
  return found.sort(cmp)
}

export interface WriteResult {
  written: string[]
  removed: string[]
  unchanged: number
  /** 쓰지 않고 건너뛴 이유(표식 없는 기존 파일, 위키 밖을 가리키는 경로, 색인/ 이 심링크). 호출하는 쪽이 보고서에 남긴다 */
  warnings: string[]
}

/** 바뀐 파일만 쓰고, 더 이상 만들지 않는 생성 페이지는 지운다. 사람이 둔 파일(표식 없음)은 덮어쓰지 않고 경고를 돌려준다 */
export function writePages(wiki: string, pages: Map<string, string>): WriteResult {
  const written: string[] = []
  const removed: string[] = []
  const warnings: string[] = []
  let unchanged = 0

  // 색인/ 이 심링크이면 아무것도 쓰거나 지우지 않는다(링크 너머 위키 밖에 쓰게 된다)
  const pagesRoot = join(wiki, PAGES_DIR)
  try {
    if (lstatSync(pagesRoot).isSymbolicLink()) {
      warnings.push(`${PAGES_DIR}/ 가 심링크라 생성 페이지를 쓰지 않았다`)
      return { written, removed, unchanged, warnings }
    }
  } catch { /* 아직 없으면 아래에서 만든다 */ }

  for (const [rel, content] of [...pages].sort((a, b) => cmp(a[0], b[0]))) {
    const f = join(wiki, rel)
    if (!rel.startsWith(`${PAGES_DIR}/`) || rel.split('/').includes('..')) { warnings.push(`${rel}: ${PAGES_DIR}/ 밖의 경로라 쓰지 않았다`); continue }
    let cur: string | undefined
    try { if (existsSync(f)) cur = readFileSync(f, 'utf8') } catch { cur = undefined }
    if (cur === content) { unchanged++; continue }
    if (cur !== undefined && !isGeneratedContent(cur)) { warnings.push(`${rel}: 생성 표식이 없는 기존 파일이라 덮어쓰지 않았다`); continue }
    mkdirSync(dirname(f), { recursive: true })
    // 실제 경로가 위키/색인 아래인지(중간 폴더가 심링크가 아닌지), 대상 파일 자체가 심링크가 아닌지
    let ok = false
    try {
      const root = realpathSync(pagesRoot)
      const dir = realpathSync(dirname(f))
      ok = (dir === root || dir.startsWith(root + sep)) && root === join(realpathSync(wiki), PAGES_DIR)
      if (ok && existsSync(f) && lstatSync(f).isSymbolicLink()) ok = false
    } catch { ok = false }
    if (!ok) { warnings.push(`${rel}: 쓰기 대상의 실제 경로가 ${PAGES_DIR}/ 밖이라 쓰지 않았다`); continue }
    writeFileAtomic(f, content)
    written.push(rel)
  }
  for (const rel of listGenerated(wiki)) {
    if (pages.has(rel)) continue
    rmSync(join(wiki, rel), { force: true })
    removed.push(rel)
  }
  // 비게 된 하위 폴더 정리(색인/ 자신은 남긴다). 심링크 폴더는 따라가지 않는다
  const prune = (dir: string): void => {
    let names: string[]
    try { names = readdirSync(dir) } catch { return }
    for (const name of names) {
      const full = join(dir, name)
      try { if (lstatSync(full).isDirectory()) { prune(full); if (readdirSync(full).length === 0) rmSync(full, { recursive: true, force: true }) } } catch { /* 무시 */ }
    }
  }
  prune(pagesRoot)
  return { written, removed, unchanged, warnings }
}
