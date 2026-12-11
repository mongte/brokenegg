// 위키 찾기: 순위, 출력 크기 고정, bwiki 하위 명령(run 과 실제 bin/bwiki).
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { buildIndex } from '../src/wiki-index/build.ts'
import { run } from '../src/wiki-index/cli.ts'
import { loadIndex } from '../src/wiki-index/load.ts'
import { mkIndex } from './helpers.ts'
import {
  DEFAULT_PARAMS, OUTPUT_MAX_BYTES, find, fitLines, lineItem, related, resolveNote, section,
  type LineItem,
} from '../src/wiki-index/query.ts'

const dirs: string[] = []
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }) })

interface W { root: string; ws: string; wiki: string; out: string; write: (rel: string, text: string) => void; env: NodeJS.ProcessEnv }
function makeWiki(files: Record<string, string>): W {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bwiki-q-')))
  dirs.push(root)
  const ws = join(root, 'ws')
  const wiki = join(ws, 'brokenegg-doc')
  const write = (rel: string, text: string): void => {
    mkdirSync(dirname(join(wiki, rel)), { recursive: true })
    writeFileSync(join(wiki, rel), text)
  }
  mkdirSync(wiki, { recursive: true })
  for (const [rel, text] of Object.entries(files)) write(rel, text)
  const home = join(root, 'home')
  return { root, ws, wiki, out: join(home, 'index', 'index.json'), write, env: { BCUR_WORKSPACE: ws, BCUR_HOME: home, PATH: process.env.PATH } }
}

const fm = (o: Record<string, string>, body: string): string =>
  `---\n${Object.entries(o).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\n${body}\n`

const today = new Date().toISOString().slice(0, 10)

const REPO_NOTE = fm(
  { title: 'aware-backend 한 장 요약', type: 'entity', status: 'active', repos: '[aware-backend]', updated: today },
  `> 서버 레포 한 장 요약.\n\n## 이 레포에서 일하기 전에 (2026-10-10)\n- 맡는 에이전트: pinta-backend\n- 먼저 읽을 노트: [[결정/마이그레이션-순서]]\n\n## 구조\n폴더 설명\n`,
)

const FILES: Record<string, string> = {
  '결정/마이그레이션-순서.md': fm(
    { title: '마이그레이션 배포 순서', type: 'decision', status: 'active', summary: '"표를 바꾸는 배포는 코드보다 마이그레이션이 먼저다"', aliases: '["배포했더니 컬럼이 없다고 나온다"]', updated: today },
    '# 마이그레이션 배포 순서\n\n표를 바꾸는 배포 순서를 적는다. [[레포/aware-backend]]\n',
  ),
  '결정/무관한-결정.md': fm(
    { title: '무관한 결정', type: 'decision', status: 'active', updated: today },
    '# 무관한 결정\n\n마이그레이션 이라는 말이 본문 끝에 한 번 나온다.\n',
  ),
  '결정/옛-결정.md': fm(
    { title: '옛 마이그레이션 순서', type: 'decision', status: 'superseded', summary: '"마이그레이션 배포 순서 옛 안"', updated: '2026-01-01' },
    '# 옛 결정\n\n마이그레이션 배포 순서 옛 안.\n',
  ),
  '레포/aware-backend.md': REPO_NOTE,
  '레포/aware-frontend.md': fm({ title: 'aware-frontend 한 장 요약', type: 'entity', status: 'active', repos: '[aware-frontend]', updated: today }, '# 프론트\n\n## 이 레포에서 일하기 전에\n화면 레포.\n'),
  '프로젝트/pta-510-작업.md': fm(
    { title: '브랜치 이름 정리 작업', type: 'project', status: 'review', keys: '[PTA-510]', summary: '"브랜치 규칙을 고친 작업"', updated: '2026-08-01' },
    '# 작업\n\n브랜치.\n',
  ),
  '사고/문서-번호-언급.md': fm(
    { title: '번호를 언급만 하는 사고', type: 'incident', status: 'active', updated: today },
    '# 사고\n\nPTA-510 이 잠깐 언급된다. 브랜치 브랜치 브랜치 이름 이름 이름 규칙 규칙.\n',
  ),
  '아키텍처/렌더-캐시.md': fm(
    { title: '렌더 캐시 구조', type: 'architecture', status: 'active', updated: today },
    '# 렌더 캐시 구조\n\n캐시 무효화 전략과 quokka 설정을 설명한다. 이웃 노트는 [[아키텍처/영구-저장소]].\n',
  ),
  '아키텍처/영구-저장소.md': fm(
    { title: '영구 저장소', type: 'architecture', status: 'active', updated: today },
    '# 영구 저장소\n\n디스크에 쓰는 방식. 돌아가는 링크 [[아키텍처/렌더-캐시]].\n',
  ),
  '아키텍처/외톨이.md': fm({ title: '외톨이', type: 'architecture', status: 'active', updated: today }, '# 외톨이\n\n디스크에 쓰는 방식 이야기도 조금.\n'),
  '작업/PTA-510/PTA-510.md': fm({ title: '"PTA-510 허브"', type: 'work', key: 'PTA-510', stage: '설계' }, '# 허브\n'),
  'explain-diff/PTA-510 설명.md': fm({ title: '"PTA-510 설명"', type: 'task', key: 'PTA-510', summary: '"브랜치 규칙 설명 문서"' }, '# 설명\n'),
}

function idxOf(files: Record<string, string> = FILES): { w: W; idx: ReturnType<typeof buildIndex> } {
  const w = makeWiki(files)
  return { w, idx: buildIndex({ wiki: w.wiki, out: w.out }) }
}

const paths = (hits: ReturnType<typeof find>): string[] => hits.map((h) => h.path)

describe('find 순위', () => {
  test('summary·aliases(찾는 말)에 있는 증상 문구로 노트를 찾는다', () => {
    const { idx } = idxOf()
    expect(find(idx, '배포했더니 컬럼이 없다고 나온다', { n: 3 })[0]!.path).toBe('결정/마이그레이션-순서.md')
  })
  test('제목에 있는 말이 본문에만 있는 말보다 앞선다', () => {
    const { idx } = idxOf()
    const r = paths(find(idx, '마이그레이션', { n: 5 }))
    expect(r.indexOf('결정/마이그레이션-순서.md')).toBeLessThan(r.indexOf('결정/무관한-결정.md'))
  })
  test('superseded 는 점수가 절반이라 같은 글이어도 뒤로 간다', () => {
    const { idx } = idxOf()
    const r = paths(find(idx, '마이그레이션 배포 순서 옛 안', { n: 5 }))
    expect(r.indexOf('결정/마이그레이션-순서.md')).toBeLessThan(r.indexOf('결정/옛-결정.md'))
    const hit = find(idx, '마이그레이션 배포 순서 옛 안', { n: 5 }).find((h) => h.path === '결정/옛-결정.md')!
    const noPenalty = find(idx, '마이그레이션 배포 순서 옛 안', { n: 5, params: { stalePenalty: 1 } }).find((h) => h.path === '결정/옛-결정.md')!
    expect(hit.score).toBeLessThan(noPenalty.score)
  })
  test('상위 결과의 이웃에 점수가 번져 글자가 안 겹치는 이웃 노트도 나온다', () => {
    const { idx } = idxOf()
    // 'quokka' 는 렌더-캐시에만 있다. 영구-저장소는 링크로만 이어진다
    const withProp = paths(find(idx, 'quokka', { n: 5 }))
    expect(withProp[0]).toBe('아키텍처/렌더-캐시.md')
    expect(withProp).toContain('아키텍처/영구-저장소.md')
    const none = paths(find(idx, 'quokka', { n: 5, params: { propGamma: 0 } }))
    expect(none).toEqual(['아키텍처/렌더-캐시.md'])
    // 링크 없는 외톨이는 번지지 않는다
    expect(withProp).not.toContain('아키텍처/외톨이.md')
  })
  test('결과 수 n 을 지키고, 아무것도 안 맞으면 빈 배열', () => {
    const { idx } = idxOf()
    expect(find(idx, '마이그레이션 배포 순서', { n: 2 })).toHaveLength(2)
    expect(find(idx, 'zzzqqq', { n: 5 })).toEqual([])
    expect(find(idx, '', { n: 5 })).toEqual([])
  })
  test('지운 노트는 결과에 없다(증분 빌드 뒤)', () => {
    const { w, idx } = idxOf()
    expect(paths(find(idx, 'quokka'))).toContain('아키텍처/렌더-캐시.md')
    rmSync(join(w.wiki, '아키텍처/렌더-캐시.md'))
    const idx2 = buildIndex({ wiki: w.wiki, out: w.out })
    expect(paths(find(idx2, 'quokka'))).not.toContain('아키텍처/렌더-캐시.md')
  })
  test('loadIndex 로 읽은 색인으로도 find 가 된다(역색인 폴더가 등록된다)', () => {
    const { w } = idxOf()
    const idx = loadIndex({ wiki: w.wiki, out: w.out })
    expect(find(idx, 'quokka')[0]!.path).toBe('아키텍처/렌더-캐시.md')
  })
  test('설명 문서(wiki/explain-diff/)는 같은 글이어도 지식 노트 뒤로 간다. recordPenalty 1 이면 점수 그대로', () => {
    const body = '# 글\n\n흰수염고래 보존 계획의 단계별 순서를 적는다. 흰수염고래 흰수염고래.\n'
    const files: Record<string, string> = {
      'wiki/고래-결정.md': fm({ title: '고래 결정', type: 'decision', status: 'done', updated: today }, body),
      'wiki/explain-diff/고래-설명.md': fm({ title: '고래 설명', type: 'task', status: 'done', updated: today }, body + '흰수염고래 흰수염고래 추가.\n'),
    }
    const { idx } = idxOf(files)
    const r = paths(find(idx, '흰수염고래 보존 계획 순서', { n: 3 }))
    expect(r[0]).toBe('wiki/고래-결정.md')
    const raw = find(idx, '흰수염고래 보존 계획 순서', { n: 3, params: { recordPenalty: 1 } }).find((h) => h.path === 'wiki/explain-diff/고래-설명.md')!
    const cut = find(idx, '흰수염고래 보존 계획 순서', { n: 3 }).find((h) => h.path === 'wiki/explain-diff/고래-설명.md')!
    expect(cut.score).toBeLessThan(raw.score)
  })
  test('폴더 허브(파일 이름 = 폴더 이름)는 기록 감점에서 빼고, wiki/ 의 다른 하위 폴더는 감점하지 않는다', () => {
    const body = '# 글\n\n흰수염고래 보존 계획의 단계별 순서를 적는다. 흰수염고래 흰수염고래.\n'
    const files: Record<string, string> = {
      'wiki/explain-diff/explain-diff.md': fm({ title: '설명 허브', type: 'reference', status: 'done', updated: today }, body),
      'wiki/explain-diff/고래-설계.md': fm({ title: '고래 설계', type: 'task', status: 'done', updated: today }, body),
      'wiki/고래/고래-노트.md': fm({ title: '고래 노트', type: 'tech', status: 'done', updated: today }, body),
    }
    const { idx } = idxOf(files)
    const q = '흰수염고래 보존 계획 순서'
    const score = (path: string, params = {}): number => find(idx, q, { n: 5, params, ...{} }).find((h) => h.path === path)!.score
    const off = (path: string): number => find(idx, q, { n: 5, params: { recordPenalty: 1 } }).find((h) => h.path === path)!.score
    expect(score('wiki/explain-diff/explain-diff.md')).toBeCloseTo(off('wiki/explain-diff/explain-diff.md'), 10)
    expect(score('wiki/고래/고래-노트.md')).toBeCloseTo(off('wiki/고래/고래-노트.md'), 10)
    expect(score('wiki/explain-diff/고래-설계.md')).toBeLessThan(off('wiki/explain-diff/고래-설계.md'))
  })
  test('하위 노트가 상위에 오르면 parent 를 바로 뒤에 함께 보인다(n 은 그대로, 맨 끝을 밀어낸다)', () => {
    const files: Record<string, string> = {
      '프로젝트/큰-작업.md': fm({ title: '큰 작업 한 장', type: 'project', status: 'active', updated: today }, '# 큰 작업\n\n전체 개요만 적는다.\n'),
      '프로젝트/큰-작업-세부.md': fm({ title: '펭귄 방류 세부', type: 'project', status: 'active', parent: '"[[프로젝트/큰-작업]]"', updated: today }, '# 세부\n\n펭귄 방류 절차 펭귄.\n'),
      '결정/펭귄-a.md': fm({ title: '펭귄 a', type: 'decision', status: 'active', updated: today }, '# a\n\n펭귄 방류.\n'),
      '결정/펭귄-b.md': fm({ title: '펭귄 b', type: 'decision', status: 'active', updated: today }, '# b\n\n펭귄 방류.\n'),
      '결정/펭귄-c.md': fm({ title: '펭귄 c', type: 'decision', status: 'active', updated: today }, '# c\n\n펭귄 방류.\n'),
    }
    const { idx } = idxOf(files)
    expect(idx.notes['프로젝트/큰-작업-세부.md']!.parent).toBe('프로젝트/큰-작업.md')
    const on = find(idx, '펭귄 방류 절차', { n: 3 })
    expect(on.length).toBe(3)
    const i = on.findIndex((h) => h.path === '프로젝트/큰-작업-세부.md')
    expect(i).toBeGreaterThanOrEqual(0)
    expect(on[i + 1]!.path).toBe('프로젝트/큰-작업.md')
    expect(on[i + 1]!.parentOf).toBe('프로젝트/큰-작업-세부.md')
    const off = find(idx, '펭귄 방류 절차', { n: 3, params: { showParent: 0 } })
    expect(paths(off)).not.toContain('프로젝트/큰-작업.md')
    // 이미 결과에 있으면 다시 넣지 않는다
    const all = paths(find(idx, '펭귄 방류 절차 큰 작업 한 장', { n: 5 }))
    expect(new Set(all).size).toBe(all.length)
  })
  test('하위 노트가 마지막(n번째) 자리면 parent 없이 혼자 남지 않는다: 앞의 맨 끝 결과를 비워 둘 다 보인다', () => {
    const files: Record<string, string> = {
      '프로젝트/허브.md': fm({ title: '허브 한 장', type: 'project', status: 'active', updated: today }, '# 허브\n\n전체 개요만.\n'),
      '프로젝트/허브-세부.md': fm({ title: '수달 구조 세부', type: 'project', status: 'active', parent: '"[[프로젝트/허브]]"', updated: today }, '# 세부\n\n수달 구조 한 번.\n'),
    }
    for (const k of ['a', 'b', 'c']) files[`결정/수달-${k}.md`] = fm({ title: `수달 구조 ${k} 수달 구조`, type: 'decision', status: 'active', summary: '"수달 구조 수달 구조"', updated: today }, `# ${k}\n\n수달 구조 수달 구조 수달 구조.\n`)
    const { idx } = idxOf(files)
    const ranked = find(idx, '수달 구조', { n: 10, params: { showParent: 0 } }).map((h) => h.path)
    const r = ranked.indexOf('프로젝트/허브-세부.md')
    expect(r).toBeGreaterThanOrEqual(1) // 마지막 자리 후보가 하위 노트인 상황을 만든다
    const n = r + 1
    const got = find(idx, '수달 구조', { n })
    const gp = paths(got)
    expect(got.length).toBeLessThanOrEqual(n)
    expect(gp).toContain('프로젝트/허브-세부.md')
    expect(gp[gp.indexOf('프로젝트/허브-세부.md') + 1]).toBe('프로젝트/허브.md') // 하위 바로 뒤에 상위
    expect(got[gp.indexOf('프로젝트/허브.md')]!.parentOf).toBe('프로젝트/허브-세부.md')
    expect(gp[0]).toBe(ranked[0]!) // 맨 위 결과는 그대로
    expect(new Set(gp).size).toBe(gp.length)
    // 어떤 n 이든 n 을 넘지 않고, 하위 노트가 있으면 상위도 같이 있다(n=1 은 상위를 붙일 자리가 없어 하위만)
    for (let m = 2; m <= 6; m++) {
      const g = paths(find(idx, '수달 구조', { n: m }))
      expect(g.length).toBeLessThanOrEqual(m)
      if (g.includes('프로젝트/허브-세부.md')) expect(g).toContain('프로젝트/허브.md')
    }
  })
  test('같은 parent 형제가 셋 이상 몰리면 둘째부터 점수를 낮춘다(siblingDecay 1 이면 꺼짐)', () => {
    const files: Record<string, string> = {
      '프로젝트/묶음.md': fm({ title: '묶음 허브', type: 'project', status: 'active', updated: today }, '# 허브\n'),
      '결정/해달-독립.md': fm({ title: '해달 독립 노트', type: 'decision', status: 'active', updated: today }, '# 독립\n\n해달 보호 구역 해달.\n'),
    }
    for (const k of ['a', 'b', 'c']) {
      files[`프로젝트/묶음-${k}.md`] = fm({ title: `해달 보호 구역 ${k}`, type: 'project', status: 'active', parent: '"[[프로젝트/묶음]]"', updated: today }, `# ${k}\n\n해달 보호 구역 해달 해달.\n`)
    }
    const { idx } = idxOf(files)
    const on = find(idx, '해달 보호 구역', { n: 6, params: { showParent: 0 } })
    const off = find(idx, '해달 보호 구역', { n: 6, params: { showParent: 0, siblingDecay: 1 } })
    const sc = (hits: typeof on, p: string): number => hits.find((h) => h.path === p)!.score
    const sibs = ['프로젝트/묶음-a.md', '프로젝트/묶음-b.md', '프로젝트/묶음-c.md']
    const offOrder = sibs.slice().sort((x, y) => sc(off, y) - sc(off, x))
    expect(sc(on, offOrder[0]!)).toBeCloseTo(sc(off, offOrder[0]!), 10)
    expect(sc(on, offOrder[1]!)).toBeLessThan(sc(off, offOrder[1]!))
    expect(sc(on, offOrder[2]!)).toBeLessThan(sc(on, offOrder[1]!) + 1e-12)
  })
  test('coverage: 질문 낱말이 제목·요약에 두루 든 노트가 올라온다(0 이면 꺼짐)', () => {
    const { idx } = idxOf()
    const on = find(idx, '마이그레이션 배포 순서', { n: 5 }).find((h) => h.path === '결정/마이그레이션-순서.md')!
    const off = find(idx, '마이그레이션 배포 순서', { n: 5, params: { coverage: 0 } }).find((h) => h.path === '결정/마이그레이션-순서.md')!
    expect(on.score).toBeGreaterThan(off.score)
  })
  test('기본 변수의 필드 가중치는 SPEC 출발점이다', () => {
    // title 4, aliases 3, keys 5, summary 3, headings 1.5, firstQuote 1.5, body 1
    expect(DEFAULT_PARAMS.w[0]).toBe(4)
    expect(DEFAULT_PARAMS.w[1]).toBe(3)
    expect(DEFAULT_PARAMS.w[2]).toBe(5)
    expect(DEFAULT_PARAMS.w[3]).toBe(3)
    expect(DEFAULT_PARAMS.w[4]).toBe(1.5)
    expect(DEFAULT_PARAMS.w[5]).toBe(1.5)
    expect(DEFAULT_PARAMS.w[7]).toBe(1)
  })
})

describe('related·section 순수 함수', () => {
  test('related: 링크 이웃, 양쪽 링크가 먼저', () => {
    const { idx } = idxOf()
    const r = related(idx, '아키텍처/렌더-캐시.md')
    expect(r).toEqual([{ path: '아키텍처/영구-저장소.md', score: expect.any(Number), dir: 'both' }])
    const r2 = related(idx, '레포/aware-backend.md')
    expect(r2.map((x) => x.path)).toEqual(['결정/마이그레이션-순서.md'])
    expect(r2[0]!.dir).toBe('both')
  })
  test('section: 절 제목은 정확히, 앞부분, 포함 순으로 맞춘다. 6KB 안', () => {
    const { idx } = idxOf()
    expect(section(idx, '레포/aware-backend.md', '구조')!.text).toBe('## 구조\n폴더 설명')
    expect(section(idx, '레포/aware-backend.md', '이 레포에서')!.heading).toStartWith('이 레포에서 일하기 전에')
    expect(section(idx, '레포/aware-backend.md', '일하기 전에')!.heading).toStartWith('이 레포에서')
    expect(section(idx, '레포/aware-backend.md', '없는 절')).toBeUndefined()
  })
  test('resolveNote: 경로(.md 유무)·제목·파일 이름·부분 문자열, 모호하면 후보', () => {
    const { idx } = idxOf()
    expect(resolveNote(idx, '레포/aware-backend.md').path).toBe('레포/aware-backend.md')
    expect(resolveNote(idx, '레포/aware-backend').path).toBe('레포/aware-backend.md')
    expect(resolveNote(idx, 'aware-backend 한 장 요약').path).toBe('레포/aware-backend.md')
    expect(resolveNote(idx, '렌더-캐시').path).toBe('아키텍처/렌더-캐시.md')
    expect(resolveNote(idx, '외톨').path).toBe('아키텍처/외톨이.md')
    const amb = resolveNote(idx, 'aware')
    expect(amb.path).toBeUndefined()
    expect(amb.candidates.length).toBeGreaterThan(1)
  })
})

describe('출력 크기 고정', () => {
  const longText = '가나다라마바사아자차카타파하'.repeat(30)
  const mk = (n: number): LineItem[] => Array.from({ length: n }, (_v, i) => ({ path: `결정/아주-긴-경로-이름-${i}-${'가'.repeat(20)}`, text: longText, meta: i % 2 ? 'review·2026-09-01' : '' }))
  test('한 줄은 220자 이하, 전체는 2KB 이하', () => {
    const f = fitLines(mk(5))
    for (const l of f.lines) expect(Array.from(l).length).toBeLessThanOrEqual(220)
    expect(Buffer.byteLength(f.text)).toBeLessThanOrEqual(OUTPUT_MAX_BYTES)
    expect(f.more).toBe(0)
    expect(f.lines).toHaveLength(5)
  })
  test('줄이 너무 많으면 뒤를 빼고 "… n개 더" 한 줄', () => {
    const f = fitLines(mk(40))
    expect(Buffer.byteLength(f.text)).toBeLessThanOrEqual(OUTPUT_MAX_BYTES)
    expect(f.more).toBeGreaterThan(0)
    expect(f.lines[f.lines.length - 1]).toBe(`… ${f.more}개 더`)
    expect(f.items.length + f.more).toBe(40)
  })
  test('짧은 글은 줄이지 않는다', () => {
    const items: LineItem[] = [{ path: 'a/b', text: '짧다', meta: '' }, { path: 'a/c', text: '짧다 둘', meta: 'review·2026-01-01' }]
    expect(fitLines(items).lines).toEqual(['a/b — 짧다', 'a/c — 짧다 둘  [review·2026-01-01]'])
  })
  test('lineItem: summary → firstQuote → 제목 순으로 쓰고, active 가 아니거나 30일 넘은 노트에만 상태를 붙인다', () => {
    const { idx } = idxOf()
    expect(lineItem(idx, '결정/마이그레이션-순서.md')).toMatchObject({ path: '결정/마이그레이션-순서', text: '표를 바꾸는 배포는 코드보다 마이그레이션이 먼저다', meta: '' })
    expect(lineItem(idx, '레포/aware-backend.md').text).toBe('서버 레포 한 장 요약.')
    expect(lineItem(idx, '결정/무관한-결정.md').text).toBe('무관한 결정')
    expect(lineItem(idx, '프로젝트/pta-510-작업.md').meta).toBe('review·2026-08-01')
    expect(lineItem(idx, '결정/옛-결정.md').meta).toBe('superseded·2026-01-01')
  })
})

describe('bwiki 하위 명령(run)', () => {
  function cap(w: W, argv: string[]): { code: number; out: string; err: string } {
    let out = ''
    let err = ''
    const code = run(argv, w.env, { out: (s) => { out += s + '\n' }, err: (s) => { err += s + '\n' } })
    return { code, out: out.trimEnd(), err: err.trimEnd() }
  }
  test('find: 한 줄 모양 "경로 — 요약", 군더더기 없음, 색인이 없으면 알아서 만든다', () => {
    const w = makeWiki(FILES)
    const r = cap(w, ['find', '배포했더니', '컬럼이', '없다고'])
    expect(r.code).toBe(0)
    const first = r.out.split('\n')[0]!
    expect(first).toBe('결정/마이그레이션-순서 — 표를 바꾸는 배포는 코드보다 마이그레이션이 먼저다')
    expect(Buffer.byteLength(r.out)).toBeLessThanOrEqual(2048)
  })
  test('find: 상태가 active 가 아니거나 오래된 노트는 줄 끝에 [상태·날짜]', () => {
    const w = makeWiki(FILES)
    const r = cap(w, ['find', '브랜치 규칙을 고친 작업'])
    expect(r.out.split('\n')[0]).toBe('프로젝트/pta-510-작업 — 브랜치 규칙을 고친 작업  [review·2026-08-01]')
  })
  test('find --file: 질문을 파일에서 읽는다. -n 으로 개수. 결과가 없으면 한 줄', () => {
    const w = makeWiki(FILES)
    const qf = join(w.root, 'q.txt')
    writeFileSync(qf, 'quokka 설정은 어디서 보나\n')
    const r = cap(w, ['find', '--file', qf, '-n', '1'])
    expect(r.out.split('\n')).toHaveLength(1)
    expect(r.out).toStartWith('아키텍처/렌더-캐시')
    expect(cap(w, ['find', 'zzzqqq']).out).toBe('결과 없음')
    expect(cap(w, ['find']).code).toBe(2)
  })
  test('find --json: 같은 내용을 JSON 으로', () => {
    const w = makeWiki(FILES)
    const j = JSON.parse(cap(w, ['find', 'quokka', '--json']).out) as { results: Array<{ path: string; text: string; meta: string }>; more: number }
    expect(j.results[0]!.path).toBe('아키텍처/렌더-캐시.md')
    expect(j.more).toBe(0)
  })
  test('find: parent 로 끼워 넣은 줄에 [상위] 표시', () => {
    const w = makeWiki({
      '프로젝트/큰-작업.md': '---\ntitle: 큰 작업 한 장\ntype: project\nstatus: active\nupdated: 2099-01-01\n---\n# 큰 작업\n\n전체 개요만 적는다.\n',
      '프로젝트/큰-작업-세부.md': '---\ntitle: 펭귄 방류 세부\ntype: project\nstatus: active\nparent: "[[프로젝트/큰-작업]]"\nupdated: 2099-01-01\n---\n# 세부\n\n펭귄 방류 절차 펭귄.\n',
    })
    const lines = cap(w, ['find', '펭귄', '방류', '절차']).out.split('\n')
    expect(lines.some((l) => l.startsWith('프로젝트/큰-작업 ') && l.includes('[상위]'))).toBe(true)
    expect(lines.some((l) => l.startsWith('프로젝트/큰-작업-세부') && l.includes('[상위]'))).toBe(false)
  })
  test('related: 방향 표시와 함께 이웃', () => {
    const w = makeWiki(FILES)
    const r = cap(w, ['related', '렌더-캐시'])
    expect(r.out).toStartWith('↔ 아키텍처/영구-저장소')
    expect(cap(w, ['related', '없는노트이름zzz']).code).toBe(1)
    expect(cap(w, ['related', 'aware']).err).toContain('하나로 못 정했다')
  })
  test('section: 한 절만. 절이 없으면 있는 절을 알려 준다', () => {
    const w = makeWiki(FILES)
    expect(cap(w, ['section', '레포/aware-backend', '구조']).out).toBe('## 구조\n폴더 설명')
    const miss = cap(w, ['section', '레포/aware-backend', '없는 절'])
    expect(miss.code).toBe(1)
    expect(miss.err).toContain('있는 절:')
    expect(miss.err).toContain('구조')
  })
  test('section 은 6KB 를 넘기지 않는다', () => {
    const w = makeWiki({ '결정/큰.md': fm({ title: '큰' }, '## 큼\n' + Array.from({ length: 400 }, (_v, i) => `줄 ${i} ` + '가나다라마바사'.repeat(6)).join('\n')) })
    const r = cap(w, ['section', '큰', '큼'])
    expect(Buffer.byteLength(r.out)).toBeLessThanOrEqual(6 * 1024 + 200)
    expect(r.out.split('\n').pop()).toMatch(/^… \(\d+줄 더\./)
  })
  test('build --check: 없으면 1, 만들면 0, 파일이 바뀌면 다시 1. stats 한 줄', () => {
    const w = makeWiki(FILES)
    expect(cap(w, ['build', '--check']).code).toBe(1)
    const b = cap(w, ['build'])
    expect(b.out).toMatch(/^색인 갱신: 노트 \d+개 \(읽음 \d+ · 재사용 0 · 삭제 0\), \d+ms$/)
    expect(cap(w, ['build', '--check']).code).toBe(0)
    w.write('결정/새로.md', '# 새로\n')
    const st = cap(w, ['build', '--check'])
    expect(st.code).toBe(1)
    expect(st.out).toStartWith('낡음:')
    expect(cap(w, ['build']).out).toContain('재사용 12')
    const stats = cap(w, ['stats'])
    expect(stats.out).toMatch(/^노트 13개 · 만든 시각 \S+ · 깨진 링크 0개 · 색인 \d+KB \+ 역색인 \d+KB$/)
    expect(JSON.parse(cap(w, ['stats', '--json']).out)).toMatchObject({ notes: 13, brokenLinks: 0 })
  })
  test('알 수 없는 명령은 exit 2', () => {
    const w = makeWiki(FILES)
    expect(cap(w, ['zzz']).code).toBe(2)
    expect(cap(w, []).code).toBe(2)
  })
})

describe('bin/bwiki 실행 파일', () => {
  const BIN = resolve(import.meta.dir, '..', 'bin', 'bwiki')
  function sh(w: W, args: string[]): { code: number; out: string; err: string } {
    const r = spawnSync(BIN, args, { encoding: 'utf8', env: { ...w.env, BCUR_BUN_BIN: process.execPath } })
    return { code: r.status ?? -1, out: r.stdout.trimEnd(), err: r.stderr.trimEnd() }
  }
  test('새 프로세스로 find·section·stats. key·repo 는 v1 에서 뺐다(exit 2)', () => {
    const w = makeWiki(FILES)
    expect(sh(w, ['find', 'quokka']).out).toStartWith('아키텍처/렌더-캐시 — ')
    expect(sh(w, ['key', 'PTA-510']).code).toBe(2)
    expect(sh(w, ['repo', 'aware-backend']).code).toBe(2)
    expect(sh(w, ['section', '레포/aware-backend', '구조']).out).toBe('## 구조\n폴더 설명')
    expect(sh(w, ['stats']).out).toMatch(/^노트 12개/)
    expect(sh(w, ['nope']).code).toBe(2)
  })
  test('심링크로 불러도 제 위치를 찾는다', () => {
    const w = makeWiki(FILES)
    const link = join(w.root, 'bwiki-link')
    require('node:fs').symlinkSync(BIN, link)
    const r = spawnSync(link, ['find', 'quokka'], { encoding: 'utf8', env: { ...w.env, BCUR_BUN_BIN: process.execPath } })
    expect(r.stdout).toStartWith('아키텍처/렌더-캐시')
  })
})

describe('10-15 마지막 반박 검토 보강', () => {
  function cap(w: W, argv: string[]): { code: number; out: string; err: string } {
    let out = ''
    let err = ''
    const code = run(argv, w.env, { out: (s) => { out += s + '\n' }, err: (s) => { err += s + '\n' } })
    return { code, out: out.trimEnd(), err: err.trimEnd() }
  }
  const note = (t: string, body: string): string => fm({ title: t, type: 'decision', status: 'active', updated: today }, `# ${t}\n\n${body}\n`)

  test('1. 질문에 constructor 가 있어도 find 가 맞게 답한다: 그 낱말이 어느 노트에도 없으면 빈 결과, 증분 빌드로 들어오면 찾는다', () => {
    const { w, idx } = idxOf({
      '결정/클래스.md': note('클래스 설계', '초기화를 한다'),
      '결정/다른.md': note('다른 이야기', '아무 상관 없는 글'),
    })
    // 옛 코드: 조각['constructor'] 가 Object 생성자 함수라 "있는 낱말"로 취급돼 쓰레기 점수가 난다
    expect(find(idx, 'constructor')).toEqual([])
    w.write('결정/다른.md', note('다른 이야기', '아무 상관 없는 글 바뀜 constructor 한 번'))
    const inc = buildIndex({ wiki: w.wiki, out: w.out })
    expect(paths(find(inc, 'constructor'))).toEqual(['결정/다른.md'])
    expect(find(inc, 'hasownproperty tostring valueof')).toEqual([])
  })

  test('3. 색인이 낡아 증분 빌드를 하는데 이전 세대 조각이 사라져 있어도 bwiki find 는 정상 종료한다', () => {
    const w = makeWiki({ '결정/a.md': note('가', '낱말 하나'), '결정/b.md': note('나', '낱말 둘') })
    expect(cap(w, ['build']).code).toBe(0)
    const d = JSON.parse(readFileSync(w.out, 'utf8')) as { postings: { dir: string } }
    rmSync(join(dirname(w.out), d.postings.dir, '200.json'))
    w.write('결정/b.md', note('나', '낱말 둘 바뀜')) // 낡음 → 증분 빌드가 사라진 조각을 읽으려 한다
    const r = cap(w, ['find', '낱말'])
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toContain('결정/a')
  })

  test('3. 색인이 낡지 않았어도 질의 중 조각이 사라지면 다시 만들어 답한다', () => {
    const w = makeWiki({ '결정/a.md': note('가', '낱말 하나') })
    cap(w, ['build'])
    const d = JSON.parse(readFileSync(w.out, 'utf8')) as { postings: { dir: string } }
    const dir = join(dirname(w.out), d.postings.dir)
    for (const f of readdirSync(dir)) rmSync(join(dir, f))
    const r = cap(w, ['find', '낱말'])
    expect(r.code).toBe(0)
    expect(r.out).toContain('결정/a')
  })

  test('7. 노트 파일이 위키 밖을 가리키는 심링크면 section 이 읽지 않는다', () => {
    const { w, idx } = idxOf({ '결정/a.md': note('가', '본문\n\n## 절\n안쪽 내용') })
    const outside = join(w.root, 'secret.md')
    writeFileSync(outside, '# s\n\n## 절\n비밀 내용\n')
    rmSync(join(w.wiki, '결정/a.md'))
    symlinkSync(outside, join(w.wiki, '결정/a.md'))
    expect(() => section(idx, '결정/a.md', '절')).toThrow('위키 밖')
    // 심링크가 아니면 평소처럼 읽힌다
    rmSync(join(w.wiki, '결정/a.md'))
    w.write('결정/a.md', note('가', '본문\n\n## 절\n안쪽 내용'))
    expect(section(idx, '결정/a.md', '절')!.text).toContain('안쪽 내용')
    // 손상된 색인 경로(../)도 읽지 않는다
    idx.notes['../secret.md'] = { ...idx.notes['결정/a.md']!, sections: { 절: [3, 4] } }
    expect(() => section(idx, '../secret.md', '절')).toThrow('위키 밖')
  })
})

describe('SPEC-usage 5절: 점수·문턱 옵션과 사용 기록', () => {
  function cap(w: W, argv: string[], env: NodeJS.ProcessEnv = w.env): { code: number; out: string; err: string } {
    let out = ''
    let err = ''
    const code = run(argv, env, { out: (s) => { out += s + '\n' }, err: (s) => { err += s + '\n' } })
    return { code, out: out.trimEnd(), err: err.trimEnd() }
  }
  const logOf = (w: W): Array<Record<string, any>> => {
    const f = join(w.root, 'home', 'usage', 'bwiki-calls.jsonl')
    return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
  }

  test('find --json: 결과마다 score 와 최고점 대비 ratio, 맨 위에 top', () => {
    const w = makeWiki(FILES)
    const j = JSON.parse(cap(w, ['find', '마이그레이션 배포 순서', '--json']).out) as { results: Array<{ path: string; score: number; ratio: number }>; top: number }
    expect(j.results.length).toBeGreaterThan(1)
    expect(j.top).toBe(Math.max(...j.results.map((r) => r.score)))
    for (const r of j.results) {
      expect(r.score).toBeGreaterThan(0)
      expect(r.ratio).toBeGreaterThan(0)
      expect(r.ratio).toBeLessThanOrEqual(1)
      expect(Math.abs(r.ratio - r.score / j.top)).toBeLessThan(0.002)
    }
    expect(Math.max(...j.results.map((r) => r.ratio))).toBe(1)
  })

  test('--min-score·--min-ratio: 모자라는 결과를 빼고, 다 빠져도 top 은 알려 준다', () => {
    const w = makeWiki(FILES)
    const all = JSON.parse(cap(w, ['find', '마이그레이션 배포 순서', '--json']).out) as { results: Array<{ path: string; score: number; ratio: number }>; top: number }
    const mid = all.results[1]!.score
    const ms = JSON.parse(cap(w, ['find', '마이그레이션 배포 순서', '--json', '--min-score', String(mid)]).out) as typeof all
    expect(ms.results.every((r) => r.score >= mid)).toBe(true)
    expect(ms.results.length).toBeLessThan(all.results.length + 1)
    const mr = JSON.parse(cap(w, ['find', '마이그레이션 배포 순서', '--json', '--min-ratio', '0.99']).out) as typeof all
    expect(mr.results.map((r) => r.path)).toEqual([all.results[0]!.path])
    const none = JSON.parse(cap(w, ['find', '마이그레이션 배포 순서', '--json', '--min-score', '9999']).out) as typeof all
    expect(none.results).toEqual([])
    expect(none.top).toBe(all.top)
    expect(cap(w, ['find', '마이그레이션 배포 순서', '--min-score', '9999']).out).toBe('결과 없음')
  })

  test('찾기 명령은 호출마다 bwiki-calls.jsonl 한 줄: 계약의 필드', () => {
    const w = makeWiki(FILES)
    cap(w, ['find', '배포했더니', '컬럼이', '없다고'])
    cap(w, ['key', 'PTA-510']) // v1 에서 뺀 명령: exit 2, 기록 없음
    cap(w, ['related', '렌더-캐시'])
    cap(w, ['section', '레포/aware-backend', '구조'])
    cap(w, ['build'])
    cap(w, ['stats'])
    const rows = logOf(w)
    expect(rows.map((r) => r.cmd)).toEqual(['find', 'related', 'section']) // build·stats 는 찾기가 아니다
    for (const r of rows) {
      expect(typeof r.ts).toBe('string')
      expect(Number.isNaN(Date.parse(r.ts))).toBe(false)
      expect(typeof r.query).toBe('string')
      expect(Array.isArray(r.results)).toBe(true)
      expect(typeof r.n).toBe('number')
      expect(r.n).toBe(r.results.length)
      expect(typeof r.ms).toBe('number')
      expect(typeof r.cwd).toBe('string')
    }
    expect(rows[0]).toMatchObject({ cmd: 'find', query: '배포했더니 컬럼이 없다고' })
    expect(rows[0]!.results[0]).toBe('결정/마이그레이션-순서.md')
    expect(rows[0]!.top).toBeGreaterThan(0)
    expect(rows[1]!.results).toContain('아키텍처/영구-저장소.md')
    expect(rows[2]).toMatchObject({ cmd: 'section', top: null })
    expect(rows[2]!.results).toEqual(['레포/aware-backend.md'])
  })

  test('세션 id 는 환경변수에 있을 때만 남기고, 질문은 200자에서 자른다', () => {
    const w = makeWiki(FILES)
    cap(w, ['find', 'quokka'], { ...w.env, CLAUDE_SESSION_ID: 'sess-abc' })
    cap(w, ['find', 'quokka'])
    cap(w, ['find', '가'.repeat(500)])
    const rows = logOf(w)
    expect(rows[0]!.session).toBe('sess-abc')
    expect('session' in rows[1]!).toBe(false)
    expect(Array.from(rows[2]!.query)).toHaveLength(200)
  })

  test('질문 기록: --file 은 (--file) 만, 비밀 모양 토큰은 가린다', () => {
    const w = makeWiki(FILES)
    const qf = join(w.root, 'q.txt')
    writeFileSync(qf, 'quokka ghp_abcdefghijklmnop')
    cap(w, ['find', '--file', qf])
    cap(w, ['find', 'quokka', 'sk-ant-api03-abcdefghijklmnop12345', 'AKIAIOSFODNN7EXAMPLE', 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4', 'xoxb-123456789012-abcdefghij'])
    cap(w, ['find', 'wiki-curator/src/wiki-index/query.ts', 'sk-learn', 'password=hunter2'])
    const rows = logOf(w)
    expect(rows[0]!.query).toBe('(--file)')
    // 표식은 사용 기록 수집(usage/collect.ts)과 같은 *** 하나다
    expect(rows[1]!.query).toBe('quokka *** *** *** ***')
    // 경로 같은 긴 낱말은 가리지 않는다
    expect(rows[2]!.query).toBe('wiki-curator/src/wiki-index/query.ts sk-learn password=***')
  })

  test('기록을 끄거나(BWIKI_NO_LOG=1) 쓸 수 없어도 출력·종료 코드는 그대로', () => {
    const w = makeWiki(FILES)
    const base = cap(w, ['find', 'quokka'])
    rmSync(join(w.root, 'home', 'usage'), { recursive: true, force: true })
    const off = cap(w, ['find', 'quokka'], { ...w.env, BWIKI_NO_LOG: '1' })
    expect(off).toEqual(base)
    expect(logOf(w)).toHaveLength(0)
    // usage 자리가 파일이면 mkdir 이 실패한다
    writeFileSync(join(w.root, 'home', 'usage'), 'x')
    expect(cap(w, ['find', 'quokka'])).toEqual(base)
    // 홈 자체를 못 쓰는 경로
    expect(cap(w, ['find', 'quokka'], { ...w.env, BCUR_HOME: '/dev/null/없는/홈', BWIKI_NO_LOG: undefined }).code).toBe(2) // 색인을 못 만들어 실패하는 것은 기록과 무관
  })

  test('실제 bin/bwiki: 기록의 cwd 는 부른 폴더', () => {
    const BIN = resolve(import.meta.dir, '..', 'bin', 'bwiki')
    const w = makeWiki(FILES)
    const caller = join(w.root, 'caller')
    mkdirSync(caller)
    const r = spawnSync(BIN, ['find', 'quokka'], { encoding: 'utf8', cwd: caller, env: { ...w.env, BCUR_BUN_BIN: process.execPath } })
    expect(r.status).toBe(0)
    expect(logOf(w)[0]!.cwd).toBe(caller)
  })
})
