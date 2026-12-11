// 위키 찾기 색인: 낱말 쪼개기, frontmatter, 링크 해석, 제외 목록, 절 범위, PageRank, 증분, 낡음 확인.
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { buildIndex, lastBuildStats, pageRank, parseFrontmatter, parseNote, scanWiki } from '../src/wiki-index/build.ts'
import { checkStale, loadIndex } from '../src/wiki-index/load.ts'
import { SHARDS, packTf, shardFileName, shardOf, tokenize, unpackTf } from '../src/wiki-index/tokenize.ts'
import { INDEX_VERSION, type WikiIndex } from '../src/wiki-index/types.ts'

const dirs: string[] = []
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }) })

export function makeWiki(files: Record<string, string>): { root: string; wiki: string; out: string; write: (rel: string, text: string) => void } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bwiki-b-')))
  dirs.push(root)
  const wiki = join(root, 'brokenegg-doc')
  const write = (rel: string, text: string): void => {
    mkdirSync(dirname(join(wiki, rel)), { recursive: true })
    writeFileSync(join(wiki, rel), text)
  }
  mkdirSync(wiki, { recursive: true })
  for (const [rel, text] of Object.entries(files)) write(rel, text)
  return { root, wiki, out: join(root, 'home', 'index', 'index.json'), write }
}

const NOTE_A = `---
title: 가 결정
type: decision
status: active
tags: [결정, git]
summary: "브랜치 이름 규칙 \\"slug\\" 를 정한다"
aliases:
  - 브랜치를 어떻게 짓나
  - "branch, name"
keys: [PTA-510, PTA-511]
repos: [aware-backend]
created: 2026-09-21
updated: 2026-10-10
source: "../CLAUDE.md §4"
---

# 가

> 첫 인용 줄이다.
> 둘째 줄.

## 결정
본문 [[wiki/나]] [[나|별칭]] [[나#절]] \`[[코드 안]]\`
\`\`\`
[[펜스 안]]
## 펜스 안 제목
\`\`\`
[[없는노트]] [[x.base]] [[{{KEY}}]] [[raw/a.md]] [[a]] [[서비스 기획서 (정리본)]] [[인덱스 (MOC)]] [[색인/종류별]] ![[그림.png]]
PTA-999 는 본문에만 나온다. PTA-510 은 키다.

### 소절
내용

## 다음
끝
`

const NOTE_B = `---
title: 나 아키텍처
type: architecture
status: review
tags: [아키텍처]
created: 2026-09-01
updated: 2026-09-02
---

# 나

> [!info] 이 장의 기준
> 두 번째 줄

## 절
[[가]] 로 돌아간다.
`

const BASE: Record<string, string> = {
  'wiki/가.md': NOTE_A,
  'wiki/나.md': NOTE_B,
  'wiki/다.md': '# 다 사고\n\n본문만 있다. PTA-7 이 나온다.\n',
  'wiki/explain-diff/설명 · 장.md': '---\ntitle: "설명 · 장"\ntype: task\n---\n\n본문\n',
  // 제외 대상
  'raw/a.md': '# raw\n',
  'raw/서비스 기획서 (정리본).md': '# 기획\n',
  'raw/sub/b.html': '<p>x</p>',
  'graphify-out/x.md': '# g\n',
  '.obsidian/x.md': '# o\n',
  '색인/종류별.md': '# 생성\n',
  'log/2026-09.md': '# l\n',
  'log.md': '# log\n',
  'CLAUDE.md': '# c\n',
  'wiki/인덱스 (MOC).md': '# MOC\n\n[[가]] [[나]] [[다]]\n',
}

describe('tokenize', () => {
  test('영문은 소문자, 하이픈·밑줄 낱말은 통째와 조각 둘 다', () => {
    const t = tokenize('Guard-Runtime v0.7.0 snake_case PTA-554 a')
    expect(t).toContain('guard-runtime')
    expect(t).toContain('guard')
    expect(t).toContain('runtime')
    expect(t).toContain('snake_case')
    expect(t).toContain('snake')
    expect(t).toContain('pta-554')
    expect(t).toContain('554')
    expect(t).not.toContain('a')
  })
  test('한글은 글자 2-gram, 한 글자 구간은 1-gram, 조사는 떼지 않는다', () => {
    expect(tokenize('릴레이')).toEqual(['릴레', '레이'])
    expect(tokenize('릴레이가')).toEqual(['릴레', '레이', '이가'])
    expect(tokenize('guard는')).toEqual(['guard', '는'])
    expect(tokenize('가 나')).toEqual(['가', '나'])
  })
  test('분해된 한글(NFD)도 같은 낱말이 된다', () => {
    expect(tokenize('릴레이'.normalize('NFD'))).toEqual(tokenize('릴레이'))
  })
  test('shardOf 는 결정적이고 범위 안이다', () => {
    for (const w of ['guard', '릴레', 'pta-554', '']) {
      expect(shardOf(w)).toBe(shardOf(w))
      expect(shardOf(w)).toBeGreaterThanOrEqual(0)
      expect(shardOf(w)).toBeLessThan(SHARDS)
    }
  })
  test('packTf 와 unpackTf 는 서로 역이고 상한을 넘기지 않는다', () => {
    const tfs = [1, 0, 15, 2, 0, 7, 3, 300]
    expect(unpackTf(packTf(tfs), new Array(8).fill(0))).toEqual(tfs)
    expect(unpackTf(packTf([99, 0, 0, 0, 0, 0, 0, 99999]), new Array(8).fill(0))).toEqual([15, 0, 0, 0, 0, 0, 0, 4095])
  })
})

describe('frontmatter', () => {
  test('따옴표·이스케이프·인라인 목록·블록 목록·주석·블록 문자열', () => {
    const { fm, bodyStart } = parseFrontmatter(`---\ntitle: "a \\"b\\" c"\ntags: [x, "y, z", 'w']\nitems:\n  - 하나\n  - "둘"\nstatus: active # 주석\ndesc: >\n  여러\n  줄\nempty:\n---\n본문\n`)
    expect(fm.title).toBe('a "b" c')
    expect(fm.tags).toEqual(['x', 'y, z', 'w'])
    expect(fm.items).toEqual(['하나', '둘'])
    expect(fm.status).toBe('active')
    expect(fm.desc).toBe('여러 줄')
    expect(fm.empty).toBe('')
    expect(bodyStart).toBe(12)
  })
  test('frontmatter 가 없거나 닫히지 않으면 비어 있다', () => {
    expect(parseFrontmatter('# 제목\n').fm).toEqual({})
    expect(parseFrontmatter('---\ntitle: x\n').fm).toEqual({})
  })
})

describe('parseNote', () => {
  const pn = parseNote('wiki/가.md', NOTE_A, { size: NOTE_A.length, mtimeMs: 1 })
  test('필드. 이슈 키·레포는 brokenegg 에서 쓰지 않아 늘 빈 목록', () => {
    expect(pn.note.title).toBe('가 결정')
    expect(pn.note.summary).toBe('브랜치 이름 규칙 "slug" 를 정한다')
    expect(pn.note.aliases).toEqual(['브랜치를 어떻게 짓나', 'branch, name'])
    expect(pn.note.keys).toEqual([])
    expect(pn.note.bodyKeys).toEqual([])
    expect(pn.note.summaryKeys).toEqual([])
    expect(pn.note.repos).toEqual([])
    expect(pn.note.folder).toBe('')
    expect(parseNote('wiki/explain-diff/x.md', '# x\n', { size: 1, mtimeMs: 1 }).note.folder).toBe('explain-diff')
    expect(parseNote('raw/x.md', '# x\n', { size: 1, mtimeMs: 1 }).note.folder).toBe('raw')
    expect(pn.note.source).toBe('../CLAUDE.md §4')
    expect(pn.note.firstQuote).toBe('첫 인용 줄이다.')
  })
  test('parent: 위키링크·맨 경로 모두 대상 부분만 읽는다', () => {
    const a = parseNote('x.md', '---\ntitle: a\nparent: "[[작업/PTA-1/PTA-1|허브]]"\n---\n본문\n', { size: 1, mtimeMs: 1 })
    const b = parseNote('x.md', '---\ntitle: b\nparent: 프로젝트/가\n---\n본문\n', { size: 1, mtimeMs: 1 })
    expect(a.note.parentRaw).toBe('작업/PTA-1/PTA-1')
    expect(a.note.parent).toBeUndefined() // 해석은 buildIndex 가 매번 한다
    expect(b.note.parentRaw).toBe('프로젝트/가')
  })
  test('위키링크: 별칭·절 떼기, 코드·펜스·.base·{{}}·그림 무시', () => {
    expect([...pn.rawLinks].sort()).toEqual(['raw/a.md', 'a', '서비스 기획서 (정리본)', '나', '없는노트', 'wiki/나', '인덱스 (MOC)', '색인/종류별'].sort())
  })
  test('callout 인용은 표시를 떼고 본문 줄을 쓴다', () => {
    const b = parseNote('wiki/나.md', NOTE_B, { size: 1, mtimeMs: 1 })
    expect(b.note.firstQuote).toBe('이 장의 기준')
  })
  test('절 범위: 시작 줄과 같거나 높은 머리 직전까지, 펜스 안 머리는 무시', () => {
    const lines = NOTE_A.split('\n')
    const at = (s: string): number => lines.findIndex((l) => l === s) + 1
    expect(pn.note.headings).toEqual(['결정', '소절', '다음'])
    const sec = pn.note.sections!
    expect(sec['결정']).toEqual([at('## 결정'), at('## 다음') - 1])
    expect(sec['소절']).toEqual([at('### 소절'), at('## 다음') - 1])
    expect(sec['다음']![0]).toBe(at('## 다음'))
    expect(sec['다음']![1]).toBe(NOTE_A.split('\n').length - 1)
    expect(pn.note.lines).toBe(NOTE_A.split('\n').length - 1)
  })
  test('제목은 frontmatter → 첫 # 제목 → 파일 이름 순', () => {
    expect(parseNote('wiki/다.md', BASE['wiki/다.md']!, { size: 1, mtimeMs: 1 }).note.title).toBe('다 사고')
    expect(parseNote('사고/라.md', 'x\n', { size: 1, mtimeMs: 1 }).note.title).toBe('라')
  })
})

describe('scanWiki', () => {
  test('제외 목록: raw(경로만), .obsidian, graphify-out, 색인, log, log.md, CLAUDE.md, wiki/인덱스 (MOC).md', () => {
    const w = makeWiki(BASE)
    const { files, listedOnly } = scanWiki(w.wiki, { listRaw: true })
    expect([...files.keys()].sort()).toEqual(['wiki/가.md', 'wiki/다.md', 'wiki/나.md', 'wiki/explain-diff/설명 · 장.md'].sort())
    expect(listedOnly).toEqual(['raw/a.md', 'raw/sub/b.html', 'raw/서비스 기획서 (정리본).md'])
  })
  test('파일 이름이 NFD 여도 경로는 NFC 로 둔다', () => {
    const w = makeWiki({})
    w.write('결정/한글.md'.normalize('NFD'), '# 한글\n')
    const { files } = scanWiki(w.wiki)
    expect([...files.keys()]).toEqual(['결정/한글.md'.normalize('NFC')])
  })
})

describe('buildIndex', () => {
  test('노트·링크·그래프·PageRank', () => {
    const w = makeWiki(BASE)
    const idx = buildIndex({ wiki: w.wiki, out: w.out })
    expect(idx.version).toBe(INDEX_VERSION)
    expect(idx.noteCount).toBe(4)
    expect(Object.keys(idx.notes).sort()).toEqual(['wiki/가.md', 'wiki/다.md', 'wiki/나.md', 'wiki/explain-diff/설명 · 장.md'].sort())
    const a = idx.notes['wiki/가.md']!
    const b = idx.notes['wiki/나.md']!
    // [[wiki/나]] [[나|별칭]] [[wiki/나#절]] 는 모두 나로
    expect(a.linksOut).toEqual(['wiki/나.md'])
    expect(b.linksOut).toEqual(['wiki/가.md'])
    expect(b.linksIn).toEqual(['wiki/가.md'])
    // 없는노트만 깨졌다. raw(경로·파일 이름만)·MOC·색인 링크는 깨진 링크가 아니다
    expect(a.brokenLinks).toEqual(['[[없는노트]]'])
    expect(idx.listedOnly).toEqual(['raw/a.md', 'raw/sub/b.html', 'raw/서비스 기획서 (정리본).md'])
    // 허브(MOC)가 링크 그래프에 들어가지 않는다
    expect(idx.notes['wiki/다.md']!.linksIn).toEqual([])
    const sum = Object.values(idx.pagerank).reduce((s, v) => s + v, 0)
    expect(sum).toBeCloseTo(1, 6)
    expect(idx.pagerank['wiki/가.md']!).toBeGreaterThan(idx.pagerank['wiki/다.md']!)
    expect(idx.wiki).toBe(w.wiki)
  })
  test('파일 이름만 쓴 링크는 이름이 유일할 때만 풀리고, 겹치면 같은 폴더를 고른다', () => {
    const w = makeWiki({
      '결정/동명.md': '# 결정쪽\n',
      '사고/동명.md': '# 사고쪽\n',
      '사고/링크.md': '# l\n[[동명]] [[없음]]\n',
      '아키텍처/링크2.md': '# l2\n[[동명]]\n',
      '아키텍처/유일한.md': '# u\n',
      '프로젝트/소문자.md': '# s\n[[아키텍처/유일한]] [[ARCHITECTURE/유일한]] [[유일한]]\n',
    })
    const idx = buildIndex({ wiki: w.wiki, out: w.out })
    expect(idx.notes['사고/링크.md']!.linksOut).toEqual(['사고/동명.md'])
    expect(idx.notes['사고/링크.md']!.brokenLinks).toEqual(['[[없음]]'])
    expect(idx.notes['아키텍처/링크2.md']!.linksOut).toEqual([])
    expect(idx.notes['아키텍처/링크2.md']!.brokenLinks).toEqual(['[[동명]]'])
    expect(idx.notes['프로젝트/소문자.md']!.linksOut).toEqual(['아키텍처/유일한.md'])
  })
  test('index.json 은 원자적으로 쓰고 임시 파일을 남기지 않는다', () => {
    const w = makeWiki(BASE)
    buildIndex({ wiki: w.wiki, out: w.out })
    const names = readdirSync(dirname(w.out))
    expect(names.filter((n) => n.endsWith('.tmp'))).toEqual([])
    expect(names).toContain('index.json')
    expect(JSON.parse(readFileSync(w.out, 'utf8')).noteCount).toBe(4)
  })
  test('두 번 만들어도 노트·링크·역색인 서술자가 같다(결정적)', () => {
    const w = makeWiki(BASE)
    const a = buildIndex({ wiki: w.wiki, out: w.out, fresh: true })
    const b = buildIndex({ wiki: w.wiki, out: w.out, fresh: true })
    expect(b.notes).toEqual(a.notes)
    expect(b.pagerank).toEqual(a.pagerank)
    const da = a.postings as { docs: unknown; lens: unknown; avg: unknown }
    const db = b.postings as { docs: unknown; lens: unknown; avg: unknown }
    expect(db.docs).toEqual(da.docs)
    expect(db.lens).toEqual(da.lens)
  })
})

describe('증분 빌드', () => {
  test('아무것도 안 바뀌면 파일을 하나도 다시 읽지 않고 역색인도 그대로다', () => {
    const w = makeWiki(BASE)
    const a = buildIndex({ wiki: w.wiki, out: w.out })
    const b = buildIndex({ wiki: w.wiki, out: w.out })
    expect(lastBuildStats()).toMatchObject({ parsed: 0, reused: 4, removed: 0, fullPostings: false })
    expect((b.postings as { dir: string }).dir).toBe((a.postings as { dir: string }).dir)
    expect(b.notes).toEqual(a.notes)
  })
  test('mtime·size 가 같으면 이전 항목을 쓴다(내용을 읽지 않는다는 증거)', () => {
    const w = makeWiki(BASE)
    const f = join(w.wiki, 'wiki/다.md')
    utimesSync(f, 1_700_000_000, 1_700_000_000) // 정수 초로 고정(소수 ms 가 끼지 않게)
    buildIndex({ wiki: w.wiki, out: w.out })
    const same = BASE['wiki/다.md']!.replace('다 사고', '라 사고') // 같은 길이
    expect(same.length).toBe(BASE['wiki/다.md']!.length)
    writeFileSync(f, same)
    utimesSync(f, 1_700_000_000, 1_700_000_000)
    const idx = buildIndex({ wiki: w.wiki, out: w.out })
    expect(idx.notes['wiki/다.md']!.title).toBe('다 사고')
    expect(lastBuildStats()!.parsed).toBe(0)
  })
  test('바뀐 파일만 다시 읽고, 역색인에서 옛 줄이 빠진다', () => {
    const w = makeWiki(BASE)
    const first = buildIndex({ wiki: w.wiki, out: w.out })
    w.write('wiki/다.md', '---\ntitle: 새 제목\n---\n\n완전히 다른 본문 zebra 이다\n')
    const idx = buildIndex({ wiki: w.wiki, out: w.out })
    expect(lastBuildStats()).toMatchObject({ parsed: 1, reused: 3, removed: 0 })
    expect(idx.notes['wiki/다.md']!.title).toBe('새 제목')
    expect((idx.postings as { dir: string }).dir).not.toBe((first.postings as { dir: string }).dir)
    const dir = join(dirname(w.out), (idx.postings as { dir: string }).dir)
    const shardOfTerm = (t: string): Record<string, number[]> => JSON.parse(readFileSync(join(dir, shardFileName(shardOf(t))), 'utf8')) as Record<string, number[]>
    const docId = (idx.postings as { docs: (string | null)[] }).docs.indexOf('wiki/다.md')
    const shard = shardOfTerm('zebra')
    expect(shard['zebra']).toBeDefined()
    expect(shard['zebra']![0]).toBe(docId)
    // 옛 본문에만 있던 낱말은 그 문서 줄이 없다
    expect(shardOfTerm('나온')['나온'] ?? []).not.toContain(docId)
  })
  test('새 파일이 생기면 그것을 가리키던 깨진 링크가 풀린다(링크한 노트는 다시 읽지 않는다)', () => {
    const w = makeWiki(BASE)
    const first = buildIndex({ wiki: w.wiki, out: w.out })
    expect(first.notes['wiki/가.md']!.brokenLinks).toEqual(['[[없는노트]]'])
    w.write('사고/없는노트.md', '# 이제 있다\n')
    const idx = buildIndex({ wiki: w.wiki, out: w.out })
    expect(lastBuildStats()).toMatchObject({ parsed: 1, reused: 4 })
    expect(idx.notes['wiki/가.md']!.brokenLinks).toEqual([])
    expect(idx.notes['wiki/가.md']!.linksOut).toEqual(['wiki/나.md', '사고/없는노트.md'])
    expect(idx.notes['사고/없는노트.md']!.linksIn).toEqual(['wiki/가.md'])
  })
  test('파일을 지우면 노트와 역색인 줄이 사라진다', () => {
    const w = makeWiki(BASE)
    buildIndex({ wiki: w.wiki, out: w.out })
    rmSync(join(w.wiki, 'wiki/다.md'))
    const idx = buildIndex({ wiki: w.wiki, out: w.out })
    expect(lastBuildStats()).toMatchObject({ parsed: 0, reused: 3, removed: 1 })
    expect(idx.notes['wiki/다.md']).toBeUndefined()
    expect(idx.noteCount).toBe(3)
    const docs = (idx.postings as { docs: (string | null)[] }).docs
    expect(docs).toContain(null)
    expect(idx.pagerank['wiki/다.md']).toBeUndefined()
  })
  test('지운 자리(번호)는 새 문서가 채워도 옛 줄과 섞이지 않는다', () => {
    const w = makeWiki(BASE)
    buildIndex({ wiki: w.wiki, out: w.out })
    rmSync(join(w.wiki, 'wiki/다.md'))
    buildIndex({ wiki: w.wiki, out: w.out })
    w.write('사고/신규.md', '# 신규\n\nquokka 만 있다\n')
    const idx = buildIndex({ wiki: w.wiki, out: w.out })
    const d = idx.postings as { dir: string; docs: (string | null)[] }
    expect(d.docs.filter((x) => x === null)).toEqual([])
    const id = d.docs.indexOf('사고/신규.md')
    const dir = join(dirname(w.out), d.dir)
    for (const f of readdirSync(dir)) {
      const shard = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, number[]>
      // 옛 문서의 낱말('나온')이 새 문서 번호로 남아 있으면 안 된다
      if (shard['나온']) expect(shard['나온']).not.toContain(id)
    }
  })
  test('증분 결과의 노트 정보는 처음부터 다시 만든 것과 같다', () => {
    const w = makeWiki(BASE)
    buildIndex({ wiki: w.wiki, out: w.out })
    w.write('wiki/가.md', NOTE_A + '\n추가 줄\n')
    rmSync(join(w.wiki, 'wiki/explain-diff/설명 · 장.md'))
    w.write('프로젝트/새.md', '# 새\n[[wiki/가]]\n')
    const inc = buildIndex({ wiki: w.wiki, out: w.out })
    const full = buildIndex({ wiki: w.wiki, out: w.out, fresh: true })
    expect(inc.notes).toEqual(full.notes)
    expect(inc.pagerank).toEqual(full.pagerank)
  })
  test('다른 위키 폴더의 이전 색인은 쓰지 않는다', () => {
    const w1 = makeWiki(BASE)
    const w2 = makeWiki({ '결정/하나.md': '# 하나\n' })
    const prev = buildIndex({ wiki: w1.wiki, out: w1.out })
    const idx = buildIndex({ wiki: w2.wiki, out: w2.out, prev })
    expect(idx.noteCount).toBe(1)
    expect(lastBuildStats()!.fullPostings).toBe(true)
  })
})

describe('낡음 확인과 loadIndex', () => {
  test('색인이 없으면 만들고, 그대로면 다시 만들지 않는다', () => {
    const w = makeWiki(BASE)
    expect(checkStale(w.wiki, w.out, undefined)).toEqual({ stale: true, reason: '색인이 없다' })
    const a = loadIndex({ wiki: w.wiki, out: w.out })
    expect(existsSync(w.out)).toBe(true)
    const b = loadIndex({ wiki: w.wiki, out: w.out })
    expect(b.builtAt).toBe(a.builtAt)
  })
  test('파일이 바뀌면 낡았다고 보고 다시 만든다', () => {
    const w = makeWiki(BASE)
    const a = loadIndex({ wiki: w.wiki, out: w.out })
    w.write('wiki/다.md', '# 다\n\n다른 내용으로 바뀜 ' + 'x'.repeat(10) + '\n')
    const st = checkStale(w.wiki, w.out, JSON.parse(readFileSync(w.out, 'utf8')) as WikiIndex)
    expect(st.stale).toBe(true)
    const b = loadIndex({ wiki: w.wiki, out: w.out })
    expect(b.builtAt >= a.builtAt).toBe(true)
    expect(b.notes['wiki/다.md']!.bytes).toBe(statSync(join(w.wiki, 'wiki/다.md')).size)
    expect(checkStale(w.wiki, w.out, JSON.parse(readFileSync(w.out, 'utf8')) as WikiIndex).stale).toBe(false)
  })
  test('파일 수가 다르면(추가·삭제) 낡았다', () => {
    const w = makeWiki(BASE)
    loadIndex({ wiki: w.wiki, out: w.out })
    const read = (): WikiIndex => JSON.parse(readFileSync(w.out, 'utf8')) as WikiIndex
    w.write('사고/추가.md', '# 추가\n')
    expect(checkStale(w.wiki, w.out, read()).reason).toContain('파일 수')
    loadIndex({ wiki: w.wiki, out: w.out })
    rmSync(join(w.wiki, '사고/추가.md'))
    expect(checkStale(w.wiki, w.out, read()).reason).toContain('파일 수')
  })
  test('파일 수가 같아도 이름이 바뀌면 낡았다, 역색인 폴더가 사라져도 낡았다', () => {
    const w = makeWiki(BASE)
    loadIndex({ wiki: w.wiki, out: w.out })
    const read = (): WikiIndex => JSON.parse(readFileSync(w.out, 'utf8')) as WikiIndex
    rmSync(join(w.wiki, 'wiki/다.md'))
    w.write('사고/라.md', '# 라\n')
    expect(checkStale(w.wiki, w.out, read()).reason).toContain('새 파일')
    loadIndex({ wiki: w.wiki, out: w.out })
    const idx = read()
    rmSync(join(dirname(w.out), (idx.postings as { dir: string }).dir), { recursive: true })
    expect(checkStale(w.wiki, w.out, idx).reason).toContain('역색인 폴더')
    // 폴더가 없어져도 loadIndex 가 다시 만든다
    expect(loadIndex({ wiki: w.wiki, out: w.out }).noteCount).toBe(4)
  })
  test('깨진 index.json 은 다시 만든다', () => {
    const w = makeWiki(BASE)
    loadIndex({ wiki: w.wiki, out: w.out })
    writeFileSync(w.out, '{ 깨짐')
    expect(loadIndex({ wiki: w.wiki, out: w.out }).noteCount).toBe(4)
  })
})

describe('pageRank', () => {
  test('합이 1이고 많이 가리켜진 노드가 높다. 나가는 링크가 없는 노드는 고르게 나눈다', () => {
    const order = ['a', 'b', 'c', 'd']
    const pr = pageRank(order, new Map([['a', ['c']], ['b', ['c']], ['c', ['d']], ['d', []]]))
    expect(Object.values(pr).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 6)
    expect(pr.c!).toBeGreaterThan(pr.a!)
    expect(pr.d!).toBeGreaterThan(pr.b!)
  })
})

// ───────────── 10-15 마지막 반박 검토 보강 ─────────────

describe('반박 검토: 프로토타입 키·parent 재해석·조각 소실·세대 지우기·frontmatter 정리', () => {
  const lineOf = (n: number): string => `---\ntitle: n${n}\n---\n본문 ${n} 낱말\n`

  test('1. 새 문서가 constructor 낱말을 처음 들여와도 증분 빌드가 깨지지 않고 역색인에 정상 줄로 남는다', () => {
    const w = makeWiki({ '결정/a.md': lineOf(1), '결정/b.md': lineOf(2) })
    buildIndex({ wiki: w.wiki, out: w.out })
    // 이전 조각에 없는 낱말: 옛 코드는 merged['constructor'] 가 Object 생성자 함수라 .concat 에서 던졌다
    w.write('결정/b.md', lineOf(2) + '\nconstructor 를 쓰는 글 hasownproperty valueof tostring\n')
    const inc = buildIndex({ wiki: w.wiki, out: w.out })
    expect(lastBuildStats()).toMatchObject({ parsed: 1, reused: 1, fullPostings: false })
    const shardOfTerm = (idx: WikiIndex, t: string): Record<string, number[]> =>
      JSON.parse(readFileSync(join(dirname(w.out), (idx.postings as { dir: string }).dir, shardFileName(shardOf(t))), 'utf8'))
    expect(Object.hasOwn(shardOfTerm(inc, 'constructor'), 'constructor')).toBe(true)
    expect(shardOfTerm(inc, 'constructor').constructor).toEqual([1, expect.any(Number)])
    // 두 번째 증분: 이미 있는 constructor 줄에 다른 문서가 더해진다
    w.write('결정/a.md', lineOf(1) + '\nconstructor 또\n')
    const inc2 = buildIndex({ wiki: w.wiki, out: w.out })
    expect(shardOfTerm(inc2, 'constructor').constructor!.length).toBe(4) // 문서 둘의 [번호, 빈도]
    expect(buildIndex({ wiki: w.wiki, out: w.out, fresh: true }).notes).toEqual(inc2.notes)
  })

  test('1. frontmatter 키가 __proto__·constructor·keys 여도 객체 프로토타입이 섞이지 않는다', () => {
    const { fm } = parseFrontmatter('---\n__proto__: [a, b]\nconstructor: x\ntitle: t\n---\n본문\n')
    expect(Object.getPrototypeOf(fm)).toBeNull()
    expect(fm.title).toBe('t')
    expect((fm as Record<string, unknown>).keys).toBeUndefined()
    const n = parseNote('결정/a.md', '---\n__proto__: [PTA-1]\ntitle: t\n---\n본문\n', { size: 1, mtimeMs: 1 }).note
    expect(n.keys).toEqual([])
  })

  test('1. 절 제목이 constructor·__proto__ 여도 절이 이름 그대로 잡힌다', () => {
    const n = parseNote('결정/a.md', '# t\n## constructor\n가\n## __proto__\n나\n## constructor\n다\n', { size: 1, mtimeMs: 1 }).note
    expect(Object.keys(n.sections ?? {})).toEqual(['constructor', '__proto__', 'constructor (2)'])
  })

  test('2. 부모 노트가 나중에 생기면 증분 빌드가 자식의 parent 를 채우고, 사라지면 지운다(처음부터 만든 것과 같다)', () => {
    const w = makeWiki({
      '결정/child.md': '---\ntitle: child\nparent: "[[hub]]"\n---\n본문\n',
      '결정/other.md': '---\ntitle: other\n---\n[[child]]\n',
    })
    const a = buildIndex({ wiki: w.wiki, out: w.out })
    expect(a.notes['결정/child.md']!.parent).toBeUndefined()
    expect(a.notes['결정/child.md']!.parentRaw).toBe('hub')
    w.write('결정/hub.md', '---\ntitle: hub\n---\n허브 [[child]]\n')
    const inc = buildIndex({ wiki: w.wiki, out: w.out })
    expect(lastBuildStats()).toMatchObject({ parsed: 1, reused: 2 }) // child 는 다시 읽지 않았다
    expect(inc.notes['결정/child.md']!.parent).toBe('결정/hub.md')
    expect(buildIndex({ wiki: w.wiki, out: w.out, fresh: true }).notes).toEqual(inc.notes)
    rmSync(join(w.wiki, '결정/hub.md'))
    expect(buildIndex({ wiki: w.wiki, out: w.out }).notes['결정/child.md']!.parent).toBeUndefined()
  })

  test('2. 색인 형식 번호를 올렸다: 옛 형식(2) 색인은 이전 색인으로 쓰지 않고 전부 다시 읽는다', () => {
    const w = makeWiki({ '결정/a.md': lineOf(1), '결정/b.md': lineOf(2) })
    buildIndex({ wiki: w.wiki, out: w.out })
    const old = JSON.parse(readFileSync(w.out, 'utf8')) as WikiIndex & { version: number }
    expect(INDEX_VERSION).toBeGreaterThanOrEqual(3)
    old.version = 2
    writeFileSync(w.out, JSON.stringify(old))
    buildIndex({ wiki: w.wiki, out: w.out })
    expect(lastBuildStats()).toMatchObject({ parsed: 2, reused: 0, fullPostings: true })
  })

  test('3. 증분 병합 중 이전 세대 조각이 없으면 전체 빌드로 한 번 넘어가 성공한다', () => {
    const w = makeWiki({})
    for (let i = 0; i < 12; i++) w.write(`결정/n${i}.md`, lineOf(i))
    const first = buildIndex({ wiki: w.wiki, out: w.out })
    const g0 = (first.postings as { dir: string }).dir
    rmSync(join(dirname(w.out), g0, shardFileName(200)))
    w.write('결정/n3.md', lineOf(3) + '바뀜\n')
    const next = buildIndex({ wiki: w.wiki, out: w.out }) // 던지지 않는다
    expect(lastBuildStats()).toMatchObject({ fullPostings: true })
    expect(next.noteCount).toBe(12)
    expect(existsSync(join(dirname(w.out), (next.postings as { dir: string }).dir, shardFileName(200)))).toBe(true)
    // 반쯤 쓴 새 세대가 남지 않는다: 폴더는 새 세대와 (직전 g0) 뿐
    const gens = readdirSync(dirname(w.out)).filter((n) => n.startsWith('postings.'))
    expect(gens.length).toBeLessThanOrEqual(2)
  })

  test('3. 다른 빌드가 끝나며 이전 세대를 지워도, 그 세대를 읽던 증분 빌드는 실패하지 않는다', () => {
    const w = makeWiki({})
    for (let i = 0; i < 12; i++) w.write(`결정/n${i}.md`, lineOf(i))
    buildIndex({ wiki: w.wiki, out: w.out })
    const prev = JSON.parse(readFileSync(w.out, 'utf8')) as WikiIndex // B 가 시작할 때 읽은 색인
    const g0 = (prev.postings as { dir: string }).dir
    const long = new Date(Date.now() - 60 * 60_000)
    utimesSync(join(dirname(w.out), g0), long, long)
    w.write('결정/n3.md', lineOf(3) + 'A\n')
    buildIndex({ wiki: w.wiki, out: w.out }) // A
    w.write('결정/n4.md', lineOf(4) + 'C\n')
    buildIndex({ wiki: w.wiki, out: w.out }) // C: G0 는 이제 두 세대 전이라 지워진다
    expect(existsSync(join(dirname(w.out), g0))).toBe(false)
    const b = buildIndex({ wiki: w.wiki, out: w.out, prev }) // B
    expect(b.noteCount).toBe(12)
    expect(lastBuildStats()!.fullPostings).toBe(true)
  })

  test('3. 세대 지우기: 지금 색인이 가리키는 세대·그 직전 하나·10분 안에 만든 세대는 남기고 나머지만 지운다', () => {
    const w = makeWiki({})
    for (let i = 0; i < 6; i++) w.write(`결정/n${i}.md`, lineOf(i))
    const dir = dirname(w.out)
    buildIndex({ wiki: w.wiki, out: w.out })
    const mkGen = (name: string, ageMin: number): void => {
      mkdirSync(join(dir, name), { recursive: true })
      writeFileSync(join(dir, name, '000.json'), '{}')
      const t = new Date(Date.now() - ageMin * 60_000)
      utimesSync(join(dir, name), t, t)
    }
    mkGen('postings.zold', 30) // 오래됨 → 지움
    mkGen('postings.zfresh', 5) // 5분 전 → 남김(다른 빌드가 읽는 중일 수 있다)
    const prevDir = ((JSON.parse(readFileSync(w.out, 'utf8')) as WikiIndex).postings as { dir: string }).dir
    const old = new Date(Date.now() - 30 * 60_000)
    utimesSync(join(dir, prevDir), old, old) // 직전 세대는 오래됐어도 남아야 한다
    w.write('결정/n1.md', lineOf(1) + '바뀜\n')
    const cur = buildIndex({ wiki: w.wiki, out: w.out })
    const names = readdirSync(dir).filter((n) => n.startsWith('postings.'))
    expect(names).toContain((cur.postings as { dir: string }).dir)
    expect(names).toContain(prevDir)
    expect(names).toContain('postings.zfresh')
    expect(names).not.toContain('postings.zold')
  })

  test('6. frontmatter 값의 줄바꿈·제어 문자는 공백이 된다. repos·keys 는 brokenegg 에서 읽지 않는다', () => {
    const text = [
      '---',
      'title: "제목\\n# 가짜 머리"',
      'summary: "한 줄\\n- [[가짜]] — 둘째\u0007끝"',
      'aliases: ["별칭\\t하나", "줄\\n바꿈"]',
      'status: "active\\nx"',
      'repos: [aware-backend, "bad repo", "x]]\\n- [[y", "a/b", pinta-core.v2_x]',
      'keys: [PTA-12, "PTA-3\\n- [[z", ABC-1]',
      '---',
      '본문',
    ].join('\n')
    const n = parseNote('결정/a.md', text, { size: 1, mtimeMs: 1 }).note
    expect(n.title).toBe('제목 # 가짜 머리')
    expect(n.summary).toBe('한 줄 - [[가짜]] — 둘째 끝')
    expect(n.aliases).toEqual(['별칭 하나', '줄 바꿈'])
    expect(n.status).toBe('active x')
    expect(n.repos).toEqual([])
    expect(n.keys).toEqual([])
    for (const v of [n.title, n.summary!, ...n.aliases, n.status!]) expect(v).not.toMatch(/[\n\r\t\u0000-\u001f]/)
  })

  test('7. 재사용한 노트의 folder 도 경로에서 다시 계산한다(wiki/ 아래 첫 하위 폴더. 색인 파일을 고쳐도 믿지 않는다)', () => {
    const w = makeWiki({ 'wiki/explain-diff/a.md': lineOf(1), 'wiki/루트.md': lineOf(2) })
    buildIndex({ wiki: w.wiki, out: w.out })
    const tampered = JSON.parse(readFileSync(w.out, 'utf8')) as WikiIndex
    tampered.notes['wiki/explain-diff/a.md']!.folder = ''
    tampered.notes['wiki/루트.md']!.folder = 'explain-diff'
    writeFileSync(w.out, JSON.stringify(tampered))
    const idx = buildIndex({ wiki: w.wiki, out: w.out })
    expect(lastBuildStats()).toMatchObject({ parsed: 0, reused: 2 })
    expect(idx.notes['wiki/explain-diff/a.md']!.folder).toBe('explain-diff')
    expect(idx.notes['wiki/루트.md']!.folder).toBe('')
  })
})
