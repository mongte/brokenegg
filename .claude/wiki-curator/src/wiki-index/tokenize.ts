// 찾기 색인의 낱말 쪼개기와 역색인 파일 배치(공용). build.ts 가 쓰고 query.ts 가 읽는다.
// 규칙(SPEC 3절): 영문·숫자는 소문자 낱말(하이픈·밑줄로 이은 낱말은 통째와 조각 둘 다), 한글은 연속 구간의 글자 2-gram
// (구간이 한 글자면 1-gram). 조사 떼기 같은 손 규칙은 넣지 않는다.

export const nfc = (s: string): string => s.normalize('NFC')

/** 필드 순서. 앞의 일곱은 메타(각 4비트), 마지막 body 는 12비트로 한 숫자에 묶는다 */
export const FIELDS = ['title', 'aliases', 'keys', 'summary', 'headings', 'firstQuote', 'tags', 'body'] as const
export type Field = (typeof FIELDS)[number]
export const META_FIELD_COUNT = 7
export const BODY_INDEX = 7
export const META_CAP = 15
export const BODY_CAP = 4095
const BODY_BASE = 4096

/** 역색인 파일 조각 수. 질문 낱말이 든 조각만 읽는다 */
export const SHARDS = 256
export const POSTINGS_FORMAT = 'bm25f-shards-v2' // v2(10-15): summary 의 이슈 키를 bodyKeys 에 넣고 parent 를 읽는다. 옛 색인의 노트 항목을 재사용하지 않게 올렸다

/** 낱말 길이 상한(해시·긴 문자열이 사전을 부풀리지 않게) */
const MAX_TOKEN = 48
const MAX_COMPOUND = 64

function isCjk(c: number): boolean {
  return (c >= 0xac00 && c <= 0xd7a3) || (c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf)
}
function isAlnum(c: number): boolean {
  return (c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39)
}

/** 중복을 남긴 채 낱말 배열을 돌려준다(빈도 계산용) */
export function tokenize(text: string): string[] {
  const s = nfc(text).toLowerCase()
  const n = s.length
  const out: string[] = []
  let i = 0
  while (i < n) {
    const c = s.charCodeAt(i)
    if (isCjk(c)) {
      let j = i + 1
      while (j < n && isCjk(s.charCodeAt(j))) j++
      if (j - i === 1) out.push(s.slice(i, j))
      else for (let k = i; k + 1 < j; k++) out.push(s.slice(k, k + 2))
      i = j
    } else if (isAlnum(c)) {
      // 조각(영숫자)과 그 사이의 '-'/'_' 한 글자로 이은 복합어
      const parts: string[] = []
      let j = i
      let compoundEnd = i
      for (;;) {
        let k = j
        while (k < n && isAlnum(s.charCodeAt(k))) k++
        parts.push(s.slice(j, k))
        compoundEnd = k
        const sep = s.charCodeAt(k)
        if ((sep === 0x2d || sep === 0x5f) && k + 1 < n && isAlnum(s.charCodeAt(k + 1))) {
          j = k + 1
          continue
        }
        break
      }
      for (const p of parts) if (p.length >= 2 && p.length <= MAX_TOKEN) out.push(p)
      if (parts.length > 1) {
        const whole = s.slice(i, compoundEnd)
        if (whole.length <= MAX_COMPOUND) out.push(whole)
      }
      i = compoundEnd
    } else {
      i++
    }
  }
  return out
}

export function tokenizeUnique(text: string): string[] {
  return [...new Set(tokenize(text))]
}

export function countTerms(tokens: string[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of tokens) m.set(t, (m.get(t) ?? 0) + 1)
  return m
}

/** FNV-1a. 결정적이어야 한다(조각 위치가 빌드와 질의에서 같아야 한다) */
export function shardOf(term: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < term.length; i++) {
    h ^= term.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0) % SHARDS
}

/** 한 문서·한 낱말의 필드별 빈도를 숫자 하나로 묶는다: 메타 7개 × 4비트(상한 15) 위에 body(상한 4095) */
export function packTf(tfs: number[]): number {
  let meta = 0
  for (let f = 0; f < META_FIELD_COUNT; f++) {
    const v = Math.min(META_CAP, tfs[f] ?? 0)
    meta += v * 16 ** f
  }
  return meta * BODY_BASE + Math.min(BODY_CAP, tfs[BODY_INDEX] ?? 0)
}

/** packTf 의 역. out 배열(길이 8)을 재사용한다 */
export function unpackTf(packed: number, out: number[]): number[] {
  const body = packed % BODY_BASE
  let meta = (packed - body) / BODY_BASE
  for (let f = 0; f < META_FIELD_COUNT; f++) {
    out[f] = meta % 16
    meta = (meta - out[f]!) / 16
  }
  out[BODY_INDEX] = body
  return out
}

/** index.json 의 postings 자리에 들어가는 서술자. 역색인 본문은 같은 폴더의 `dir/NN.json` 조각들이다 */
export interface PostingsDescriptor {
  format: typeof POSTINGS_FORMAT
  /** index.json 이 있는 폴더 기준 하위 폴더 */
  dir: string
  shards: number
  /** 문서 번호 → 경로. 지워진 문서는 null(번호를 다시 매기지 않아 증분이 가능하다) */
  docs: (string | null)[]
  /** 문서별 필드 길이(낱말 수) 8개 */
  lens: number[][]
  /** 살아 있는 문서의 필드별 평균 길이 8개 */
  avg: number[]
  live: number
}

export function shardFileName(shard: number): string {
  return `${String(shard).padStart(3, '0')}.json`
}
