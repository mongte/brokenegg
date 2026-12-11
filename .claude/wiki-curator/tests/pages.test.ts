// 생성 페이지(색인/): 내용(종류별·explain-diff), 쪽 나누기, 같은 내용이면 다시 쓰지 않기, 낡은 생성 페이지 지우기.
import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { bodyOf, GENERATED_MARK, isGeneralNote, listGenerated, PAGE_BUDGET, renderPages, TYPE_GROUPS, writePages } from '../src/wiki-index/pages.ts'
import { mkIndex } from './helpers.ts'

const dirs: string[] = []
const tmp = (): string => { const d = realpathSync(mkdtempSync(join(tmpdir(), 'bcur-pages-'))); dirs.push(d); return d }
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })

const base = () => mkIndex({
  'wiki/회사 개요.md': { summary: '브로큰에그가 무엇을 하는 회사인가', type: 'company' },
  'wiki/솔루션 - 3D 뷰어.md': { summary: 'QR 로 여는 3D 뷰어', type: 'solution', status: 'review' },
  'wiki/디자인 시스템 - 토큰.md': { summary: '색·간격 토큰', type: 'design' },
  'wiki/결정 - R2 호스팅.md': { summary: 'R2 를 고른 이유', type: 'decision', status: 'draft' },
  'wiki/세 평면.md': { summary: undefined, firstQuote: '제어 평면과 데이터 평면', title: '세 평면', type: 'tech' },
  'wiki/이상한 노트.md': { summary: 'type 이 표에 없다', type: 'memo' },
  'wiki/인덱스 (MOC).md': { summary: 'MOC 는 색인에서 빠지지만 들어와도 reference 로 둔다', type: 'reference' },
  'wiki/explain-diff/2026-11-20 뷰어 경로.md': { summary: '뷰어 경로를 바꾼 변경 설명', type: 'task' },
  'wiki/explain-diff/2026-12-01 어드민.md': { summary: '어드민 업로드 설명', type: 'task' },
  'raw/원본.md': { summary: 'raw 는 색인에 없지만 있어도 목록에 올리지 않는다' },
})

describe('일반 노트 판정', () => {
  test('wiki/ 아래이고 wiki/explain-diff/ 밖', () => {
    const idx = base()
    expect(isGeneralNote('wiki/회사 개요.md', idx.notes['wiki/회사 개요.md']!)).toBe(true)
    expect(isGeneralNote('wiki/explain-diff/2026-12-01 어드민.md', idx.notes['wiki/explain-diff/2026-12-01 어드민.md']!)).toBe(false)
    expect(isGeneralNote('raw/원본.md', idx.notes['raw/원본.md']!)).toBe(false)
  })
})

describe('renderPages 내용', () => {
  const pages = renderPages(base(), { today: '2026-10-15' })
  test('페이지는 색인/종류별.md 와 색인/explain-diff.md 둘', () => {
    expect([...pages.keys()].sort()).toEqual(['색인/explain-diff.md', '색인/종류별.md'])
  })
  test('머리말: frontmatter 필드(type reference·status done), 자동 생성 표식', () => {
    const t = pages.get('색인/종류별.md')!
    expect(t).toStartWith('---\ntitle: "색인 — 종류별"\ntype: reference\nstatus: done\ntags: [색인, 자동생성]\ncreated: 2026-10-15\nupdated: 2026-10-15\n---\n')
    expect(t).toContain(GENERATED_MARK)
  })
  test('절은 type 표 순서, 표에 없는 type 은 마지막 「기타」. 빈 절은 만들지 않는다', () => {
    expect(TYPE_GROUPS.map((g) => g.type)).toEqual(['company', 'solution', 'tech', 'design', 'copy', 'decision', 'incident', 'reference', 'task'])
    const t = pages.get('색인/종류별.md')!
    const heads = [...t.matchAll(/^## (.+)$/gm)].map((m) => m[1]!)
    expect(heads).toEqual(['회사·사업 (company)', '솔루션·서비스 (solution)', '핵심 기술·아키텍처 (tech)', '디자인 시스템 (design)', '결정과 이유 (decision)', '목록·허브 (reference)', '기타 (표에 없는 type 또는 type 없음)'])
    expect(t).toContain('## 기타 (표에 없는 type 또는 type 없음)\n- [[이상한 노트]] — type 이 표에 없다')
  })
  test('한 줄은 [[파일 이름]] + summary, done 이 아니면 상태가 줄 머리에, summary 가 없으면 첫 인용', () => {
    const t = pages.get('색인/종류별.md')!
    expect(t).toContain('- [[회사 개요]] — 브로큰에그가 무엇을 하는 회사인가')
    expect(t).toContain('- (review) [[솔루션 - 3D 뷰어]] — QR 로 여는 3D 뷰어')
    expect(t).toContain('- (draft) [[결정 - R2 호스팅]] — R2 를 고른 이유')
    expect(t).toContain('- [[세 평면]] — 제어 평면과 데이터 평면')
    expect(t).not.toContain('explain-diff/')
    expect(t).not.toContain('원본')
    expect(t).toContain('위로: [[인덱스 (MOC)]]')
  })
  test('파일 이름이 겹치면 보관함 기준 경로로 링크한다', () => {
    const t = renderPages(mkIndex({ 'wiki/a.md': { summary: '위' }, 'wiki/explain-diff/a.md': { summary: '아래' } }), { today: '2026-10-15' })
    expect(t.get('색인/종류별.md')!).toContain('- [[wiki/a]] — 위')
    expect(t.get('색인/explain-diff.md')!).toContain('- [[wiki/explain-diff/a]] — 아래')
  })
  test('explain-diff: 설명 문서만, 새 것(이름 역순)부터', () => {
    const t = pages.get('색인/explain-diff.md')!
    expect(t).toContain('설명 문서 2개')
    expect(t.indexOf('2026-12-01 어드민')).toBeLessThan(t.indexOf('2026-11-20 뷰어 경로'))
    expect(t).toContain('- [[2026-12-01 어드민]] — 어드민 업로드 설명')
  })
  test('노트가 없으면 페이지도 없다', () => {
    expect(renderPages(mkIndex({}), { today: '2026-10-15' }).size).toBe(0)
    expect([...renderPages(mkIndex({ 'wiki/a.md': {} }), { today: '2026-10-15' }).keys()]).toEqual(['색인/종류별.md'])
  })
  test('같은 색인이면 항상 같은 내용(삽입 순서와 무관)', () => {
    const a = base()
    const b = mkIndex(Object.fromEntries(Object.entries(a.notes).reverse()))
    expect([...renderPages(b, { today: '2026-10-15' })]).toEqual([...renderPages(a, { today: '2026-10-15' })])
  })
})

describe('쪽 나누기 (16KB)', () => {
  test('종류별 페이지가 넘으면 -2 로 나누고, 첫 쪽이 링크한다. 모든 쪽이 상한 안이고 한 줄도 빠지지 않는다', () => {
    const notes: Record<string, object> = {}
    const types = ['company', 'solution', 'tech', 'design', 'copy', 'decision']
    for (let i = 0; i < 300; i++) notes[`wiki/노트-${String(i).padStart(3, '0')}.md`] = { summary: `요약 ${'가나다라마바사 '.repeat(12)}${i}`, type: types[i % types.length] }
    const pages = renderPages(mkIndex(notes), { today: '2026-10-15' })
    const names = [...pages.keys()].filter((k) => k.startsWith('색인/종류별'))
    expect(names.length).toBeGreaterThan(1)
    expect(pages.get('색인/종류별.md')!).toContain('[[색인/종류별-2]]')
    expect(pages.get('색인/종류별-2.md')!).toContain('처음 쪽: [[색인/종류별]]')
    let lines = 0
    for (const n of names) {
      expect(Buffer.byteLength(pages.get(n)!)).toBeLessThanOrEqual(PAGE_BUDGET)
      lines += [...pages.get(n)!.matchAll(/^- \[\[노트-/gm)].length
    }
    expect(lines).toBe(300)
  })
})

describe('writePages: 바뀐 것만 쓴다', () => {
  test('두 번째 쓰기는 아무 파일도 다시 쓰지 않는다(mtime·내용 그대로)', async () => {
    const wiki = tmp()
    const idx = base()
    const r1 = writePages(wiki, renderPages(idx, { wiki, today: '2026-10-15' }))
    expect(r1.written.length).toBe(2)
    const before = new Map(r1.written.map((r) => [r, statSync(join(wiki, r)).mtimeMs]))
    await new Promise((r) => setTimeout(r, 30))
    const r2 = writePages(wiki, renderPages(idx, { wiki, today: '2026-10-20' }))
    expect(r2.written).toEqual([])
    expect(r2.unchanged).toBe(2)
    for (const [r, m] of before) expect(statSync(join(wiki, r)).mtimeMs).toBe(m)
    expect(readFileSync(join(wiki, '색인/종류별.md'), 'utf8')).toContain('updated: 2026-10-15')
  })
  test('내용이 바뀐 페이지만 쓰고 updated 를 그날로 바꾼다(created 는 유지)', () => {
    const wiki = tmp()
    writePages(wiki, renderPages(base(), { wiki, today: '2026-10-15' }))
    const idx2 = base()
    idx2.notes['wiki/회사 개요.md']!.summary = '고친 요약'
    const r = writePages(wiki, renderPages(idx2, { wiki, today: '2026-10-20' }))
    expect(r.written).toEqual(['색인/종류별.md'])
    const t = readFileSync(join(wiki, '색인/종류별.md'), 'utf8')
    expect(t).toContain('created: 2026-10-15')
    expect(t).toContain('updated: 2026-10-20')
    expect(t).toContain('고친 요약')
  })
  test('더 이상 만들지 않는 생성 페이지는 지운다. 표식 없는 파일은 사람이 둔 것이라 둔다. 빈 하위 폴더도 치운다', () => {
    const wiki = tmp()
    const idx = base()
    writePages(wiki, renderPages(idx, { wiki }))
    mkdirSync(join(wiki, '색인/옛'), { recursive: true })
    writeFileSync(join(wiki, '색인/옛/쪽.md'), `---\ntitle: x\n---\n${GENERATED_MARK}\n옛 쪽\n`)
    writeFileSync(join(wiki, '색인/내 메모.md'), '# 손으로 쓴 것\n')
    expect(listGenerated(wiki)).toContain('색인/옛/쪽.md')
    for (const k of Object.keys(idx.notes)) if (k.startsWith('wiki/explain-diff/')) delete idx.notes[k]
    const r = writePages(wiki, renderPages(idx, { wiki }))
    expect(r.removed.sort()).toEqual(['색인/explain-diff.md', '색인/옛/쪽.md'])
    expect(existsSync(join(wiki, '색인/옛'))).toBe(false)
    expect(existsSync(join(wiki, '색인/내 메모.md'))).toBe(true)
  })
  test('bodyOf: frontmatter 를 뗀 본문', () => {
    expect(bodyOf('---\na: 1\n---\n본문\n')).toBe('본문\n')
    expect(bodyOf('본문만\n')).toBe('본문만\n')
  })
  test('보관함 폴더가 비어 있어도 쓰기는 폴더를 만든다', () => {
    const wiki = tmp()
    const r = writePages(wiki, renderPages(base(), { wiki }))
    expect(existsSync(dirname(join(wiki, r.written[0]!)))).toBe(true)
  })
})

describe('parent 들여쓰기', () => {
  const fm = (parent: string) => `---\ntitle: t\nparent: ${parent}\n---\n`
  test('색인에 parent 가 없으면 노트 파일 frontmatter 에서 읽어 같은 절의 부모 줄 아래 한 단계 들여쓴다', () => {
    const wiki = tmp()
    mkdirSync(join(wiki, 'wiki'), { recursive: true })
    writeFileSync(join(wiki, 'wiki/가-하위.md'), fm('나-부모'))
    writeFileSync(join(wiki, 'wiki/다-하위.md'), fm('"[[나-부모]]"'))
    const idx = mkIndex({ 'wiki/가-하위.md': { summary: 'g' }, 'wiki/나-부모.md': { summary: 'p' }, 'wiki/다-하위.md': { summary: 'd' }, 'wiki/라-따로.md': { summary: 'r' } })
    const t = renderPages(idx, { wiki, today: '2026-10-15' }).get('색인/종류별.md')!
    expect(t).toContain('- [[나-부모]] — p\n  - [[가-하위]] — g\n  - [[다-하위]] — d\n- [[라-따로]] — r')
    expect(t.match(/^- \[\[가-하위/m)).toBeNull()
  })
  test('다른 절(type)의 부모·없는 부모·순환은 최상위로 둔다', () => {
    const idx = mkIndex({
      'wiki/a.md': { summary: 'a', parent: 'wiki/b' } as never,
      'wiki/b.md': { summary: 'b', parent: 'wiki/a' } as never,
      'wiki/c.md': { summary: 'c', parent: 'wiki/x' } as never,
      'wiki/d.md': { summary: 'd', parent: '없는/노트' } as never,
      'wiki/x.md': { summary: 'x', type: 'tech' },
    })
    const t = renderPages(idx, { today: '2026-10-15' }).get('색인/종류별.md')!
    expect(t).not.toMatch(/^ {2}- \[\[[cd]\]\]/m)
    expect(t).toContain('- [[c]] — c')
    expect(t).toContain('- [[d]] — d')
    expect(t).toContain('- [[a]] — a\n  - [[b]] — b')
  })
})

describe('10-15 마지막 반박 검토 보강', () => {
  test('5. 표식 없는 기존 파일은 덮어쓰지 않고 경고를 돌려준다(나머지 페이지는 쓴다)', () => {
    const wiki = tmp()
    mkdirSync(join(wiki, '색인'), { recursive: true })
    writeFileSync(join(wiki, '색인/종류별.md'), '# 내가 쓴 목록\n')
    const r = writePages(wiki, renderPages(base(), { wiki, today: '2026-10-15' }))
    expect(readFileSync(join(wiki, '색인/종류별.md'), 'utf8')).toBe('# 내가 쓴 목록\n')
    expect(r.written).not.toContain('색인/종류별.md')
    expect(r.written).toContain('색인/explain-diff.md')
    expect(r.warnings).toHaveLength(1)
    expect(r.warnings[0]).toContain('색인/종류별.md')
    // 경고가 없을 때는 빈 배열
    expect(writePages(tmp(), renderPages(base(), { today: '2026-10-15' })).warnings).toEqual([])
  })

  test('5. 표식은 frontmatter 뒤 첫 비어 있지 않은 줄일 때만 인정한다(본문 중간·인용 속 표식은 아니다)', () => {
    const wiki = tmp()
    mkdirSync(join(wiki, '색인'), { recursive: true })
    const mid = `---\ntitle: x\n---\n# 내 글\n\n예시: ${GENERATED_MARK}\n\n${GENERATED_MARK}\n`
    writeFileSync(join(wiki, '색인/가운데.md'), mid)
    writeFileSync(join(wiki, '색인/앞.md'), `---\ntitle: x\n---\n\n\n${GENERATED_MARK}\n옛 쪽\n`)
    writeFileSync(join(wiki, '색인/표식없는-머리.md'), `${GENERATED_MARK} 뒤에 글이 붙음\n`)
    expect(listGenerated(wiki)).toEqual(['색인/앞.md'])
    // 지우기도 표식 있는 쪽만: 사람 글은 남는다
    const r = writePages(wiki, new Map())
    expect(r.removed).toEqual(['색인/앞.md'])
    expect(readFileSync(join(wiki, '색인/가운데.md'), 'utf8')).toBe(mid)
    // 같은 이름을 만들려 하면 거부
    const w2 = writePages(wiki, new Map([['색인/가운데.md', `---\ntitle: y\n---\n${GENERATED_MARK}\n새\n`]]))
    expect(w2.written).toEqual([])
    expect(w2.warnings[0]).toContain('색인/가운데.md')
    expect(readFileSync(join(wiki, '색인/가운데.md'), 'utf8')).toBe(mid)
  })

  test('7. 색인/ 이 심링크면 쓰지도 지우지도 않고 경고한다(링크 너머 위키 밖은 그대로)', () => {
    const root = tmp()
    const wiki = join(root, 'wiki')
    const outside = join(root, 'outside')
    mkdirSync(wiki, { recursive: true })
    mkdirSync(outside, { recursive: true })
    writeFileSync(join(outside, '남의파일.md'), `${GENERATED_MARK}\n내 것이 아니다\n`)
    symlinkSync(outside, join(wiki, '색인'))
    const r = writePages(wiki, renderPages(base(), { wiki, today: '2026-10-15' }))
    expect(r.written).toEqual([])
    expect(r.removed).toEqual([])
    expect(r.warnings[0]).toContain('심링크')
    expect(readdirSync(outside)).toEqual(['남의파일.md'])
    expect(listGenerated(wiki)).toEqual([])
  })

  test('7. 색인/ 안의 하위 폴더가 위키 밖을 가리키는 심링크이면 그 폴더에는 쓰지 않는다. 지우기·정리도 링크를 따라가지 않는다', () => {
    const root = tmp()
    const wiki = join(root, 'wiki')
    const outside = join(root, 'outside')
    mkdirSync(join(wiki, '색인'), { recursive: true })
    mkdirSync(outside, { recursive: true })
    writeFileSync(join(outside, 'x.md'), `${GENERATED_MARK}\n밖\n`)
    mkdirSync(join(outside, '빈폴더'))
    symlinkSync(outside, join(wiki, '색인/하위'))
    const pages = new Map([['색인/하위/쪽.md', `---\ntitle: x\n---\n${GENERATED_MARK}\n쪽\n`]])
    const r = writePages(wiki, pages)
    expect(r.written).toEqual([])
    expect(r.warnings.some((w) => w.includes('색인/하위/쪽.md'))).toBe(true)
    expect(readdirSync(outside).sort()).toEqual(['x.md', '빈폴더'])
    // 만들지 않는 페이지 정리(removed)도 링크 너머의 x.md 를 지우지 않는다
    writePages(wiki, new Map())
    expect(existsSync(join(outside, 'x.md'))).toBe(true)
    expect(existsSync(join(outside, '빈폴더'))).toBe(true)
  })

  test('7. 색인에 parent 가 없어 노트 파일에서 읽을 때, 위키 밖을 가리키는 심링크 노트는 읽지 않는다', () => {
    const root = tmp()
    const wiki = join(root, 'vault')
    mkdirSync(join(wiki, 'wiki'), { recursive: true })
    writeFileSync(join(root, 'outside.md'), '---\nparent: 나-부모\n---\n')
    symlinkSync(join(root, 'outside.md'), join(wiki, 'wiki/가-하위.md'))
    const idx = mkIndex({ 'wiki/가-하위.md': { summary: 'g' }, 'wiki/나-부모.md': { summary: 'p' } })
    const t = renderPages(idx, { wiki, today: '2026-10-15' }).get('색인/종류별.md')!
    expect(t).not.toMatch(/^ {2}- \[\[가-하위/m)
    expect(t).toContain('- [[가-하위]] — g')
  })
})

