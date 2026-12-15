// 위키 찾기 색인의 모양(계약). build.ts 가 만들고 query.ts·pages.ts·lint.ts·cycle.ts 가 읽는다.
import { realpathSync } from 'node:fs'
import { sep } from 'node:path'

// 설계: 2026-10-15 위키 찾기 색인(노트가 늘어도 에이전트가 읽는 양이 늘지 않게). README 의 "찾기 색인" 절.

export const INDEX_VERSION = 3 // 3(10-15): parentRaw(해석 전 parent 원문) 추가, 증분 때 parent 를 매번 다시 해석한다. 2(10-15): summaryKeys 추가. 옛 색인은 전부 다시 읽는다

export interface IndexedNote {
  title: string
  /** wiki/ 아래 첫 하위 폴더(예: 'explain-diff'). wiki/ 바로 아래 노트는 '' (build.ts noteFolder) */
  folder: string
  type?: string
  status?: string
  updated?: string
  /** frontmatter summary(한 줄) */
  summary?: string
  /** frontmatter aliases(찾는 말·증상 문구) */
  aliases: string[]
  /** 이슈 키. brokenegg 는 쓰지 않아 늘 빈 목록(색인 형식을 pinta 판과 같게 둔다) */
  keys: string[]
  /** summary 에 나온 이슈 키(keys 에 없는 것). 본문에만 나온 키보다 강한 연결 */
  summaryKeys: string[]
  /** 본문에만 나온 이슈 키(약한 연결) */
  bodyKeys: string[]
  /** 레포. brokenegg 는 쓰지 않아 늘 빈 목록 */
  repos: string[]
  tags: string[]
  /** ## ### 제목 */
  headings: string[]
  /** 본문 첫 '>' 인용 줄 */
  firstQuote?: string
  /** 위키 루트 기준 상대 경로(NFC, '.md' 포함) */
  linksOut: string[]
  linksIn: string[]
  /** 해석하지 못한 위키링크 원문 */
  brokenLinks: string[]
  bytes: number
  lines: number
  mtimeMs: number
  /** 절 제목 → [시작 줄, 끝 줄] (1부터, 끝 포함) */
  sections?: Record<string, [number, number]>
  /** frontmatter parent 가 가리키는 노트(위키 루트 기준 상대 경로). 못 찾으면 없음. 하위 노트가 찾기 결과에 오르면 상위도 함께 보이려고 쓴다. 빌드마다 parentRaw 에서 다시 해석한다 */
  parent?: string
  /** frontmatter parent 의 해석 전 원문(대상 경로 부분만). 파일이 그대로여도 부모 노트가 나중에 생기거나 사라지면 parent 가 달라지므로 따로 둔다 */
  parentRaw?: string
  /** frontmatter source 원문 */
  source?: string
  /** 해석 전 위키링크 대상(대상 경로 부분만, 중복 제거). 파일이 그대로면 다시 읽지 않고 링크만 다시 해석하는 증분 빌드용(build.ts 가 쓴다) */
  rawLinks?: string[]
}

export interface WikiIndex {
  version: typeof INDEX_VERSION
  builtAt: string
  wiki: string
  noteCount: number
  /** 키: 위키 루트 기준 상대 경로(NFC, '.md' 포함) */
  notes: Record<string, IndexedNote>
  /** 색인에 넣지 않고 이름만 둔 파일(raw/ 등) */
  listedOnly: string[]
  /** 검색용 역색인. 형식은 build.ts/query.ts 가 정한다(다른 모듈은 읽지 않는다) */
  postings: unknown
  /** 링크 그래프 PageRank(합 1) */
  pagerank: Record<string, number>
}

/**
 * file 의 실제 경로(심링크를 푼 뒤)가 root 의 실제 경로 아래인가. 색인 파일이 손상됐거나 위키 안에 심링크가 있어도
 * 위키 밖 파일을 읽거나 쓰지 않게 하는 마지막 방어선. file 이 없으면 false.
 */
export function realInside(root: string, file: string): boolean {
  try {
    const r = realpathSync(root)
    const f = realpathSync(file)
    return f === r || f.startsWith(r.endsWith(sep) ? r : r + sep)
  } catch { return false }
}
