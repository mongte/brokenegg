// log.md 분리: 이번 달 항목만 log.md 에 두고, 지난달까지의 항목은 log/YYYY-MM.md 로 옮긴다.
// 이유: log.md 는 append-only 라 112KB(2026-10-15)까지 커졌고, 정리 에이전트와 사람이 끝에 덧붙일 때마다 통째로 읽힌다.
// 덧붙이는 쪽(에이전트·사람)은 계속 log.md 끝에 쓴다. 옮기기는 코드가 한다(LLM 없음).
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeFileAtomic } from '../lib/fsx.ts'

export const LOG_FILE = 'log.md'
export const LOG_DIR = 'log'
/** 옮긴 뒤 log.md 머리말에 한 번만 붙이는 안내 */
export const LOG_NOTE = '지난달까지의 항목은 `log/YYYY-MM.md` 에 있다(코드가 달이 바뀐 뒤 옮긴다). 덧붙이는 곳은 이 파일 끝이다.'

const HEADER = /^## \[(\d{4})-(\d{2})-(\d{2})\]/

interface Entry { month: string; text: string }
interface Parsed { preamble: string; entries: Entry[] }

/**
 * 코드펜스 줄 범위(시작·끝 줄 번호, 둘 다 포함)를 찾는다. 여는 펜스와 같은 문자이고 길이가 같거나 긴 줄이 닫는 펜스다.
 * 닫히지 않은 펜스는 펜스로 보지 않는다(짝 안 맞는 ``` 하나가 뒤의 항목 머리를 전부 삼키지 않게).
 */
function fenceRanges(lines: string[]): [number, number][] {
  const ranges: [number, number][] = []
  let i = 0
  while (i < lines.length) {
    const open = /^\s*(`{3,}|~{3,})(.*)$/.exec(lines[i]!)
    // CommonMark: 백틱 펜스의 안내 문자열에는 백틱이 없다
    if (!open || (open[1]![0] === '`' && open[2]!.includes('`'))) { i++; continue }
    const ch = open[1]![0]!
    const len = open[1]!.length
    const close = new RegExp(`^\\s*${ch === '`' ? '`' : '~'}{${len},}\\s*$`)
    let j = i + 1
    while (j < lines.length && !close.test(lines[j]!)) j++
    if (j < lines.length) { ranges.push([i, j]); i = j + 1 } else i++ // 안 닫힘 → 이 줄만 건너뛰고 다음 줄부터 다시 본다
  }
  return ranges
}

/** `## [YYYY-MM-DD]` 머리로 항목을 나눈다. 머리 앞 부분은 preamble. 닫힌 코드펜스 안의 줄은 머리로 보지 않는다 */
export function parseLog(text: string): Parsed {
  const lines = text.split('\n')
  const inFence = new Array<boolean>(lines.length).fill(false)
  for (const [a, b] of fenceRanges(lines)) for (let k = a; k <= b; k++) inFence[k] = true
  const starts: { i: number; month: string }[] = []
  lines.forEach((ln, i) => {
    if (inFence[i]) return
    const m = HEADER.exec(ln)
    if (m) starts.push({ i, month: `${m[1]}-${m[2]}` })
  })
  if (starts.length === 0) return { preamble: text, entries: [] }
  const preamble = lines.slice(0, starts[0]!.i).join('\n')
  const entries: Entry[] = starts.map((s, k) => {
    const end = k + 1 < starts.length ? starts[k + 1]!.i : lines.length
    return { month: s.month, text: lines.slice(s.i, end).join('\n') }
  })
  return { preamble: preamble === '' ? '' : preamble + '\n', entries }
}

export interface RotateResult {
  changed: boolean
  /** 달 → 옮긴 항목 수(이미 그 달 파일에 있던 것은 세지 않는다) */
  moved: Record<string, number>
  /** 새로 만들거나 고친 파일(위키 기준 상대 경로) */
  files: string[]
  /** 이번 호출이 log.md 에 쓴 내용. log.md 를 쓰지 않았으면(바꿀 것 없음·덧붙임이 겹쳐 미룸) 없다 */
  logContent?: string
  /** log.md 가 읽은 뒤 바뀌어 log.md 를 바꾸지 않고 미뤘다(달 파일은 이미 썼고 다음에 이어서 된다) */
  deferred?: boolean
}

const normalizeEnd = (s: string): string => s.replace(/\n+$/, '') + '\n'

/** today: YYYY-MM-DD(또는 Date). 그 달보다 이른 달의 항목을 log/<달>.md 로 옮긴다. 바꿀 것이 없으면 아무 파일도 쓰지 않는다 */
export function rotateLog(wiki: string, today: string | Date, hooks: { /** 시험용: 달 파일을 쓴 뒤 log.md 를 바꿔치기 직전에 부른다 */ beforeSwap?: () => void } = {}): RotateResult {
  const day = typeof today === 'string' ? today : `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const thisMonth = day.slice(0, 7)
  const logPath = join(wiki, LOG_FILE)
  const none: RotateResult = { changed: false, moved: {}, files: [] }
  if (!existsSync(logPath)) return none
  const text = readFileSync(logPath, 'utf8')
  const { preamble, entries } = parseLog(text)
  const old = entries.filter((e) => e.month < thisMonth)
  if (old.length === 0) return none

  // 달 파일 먼저(중간에 죽어도 항목이 사라지지 않게). 이미 같은 항목이 있으면 건너뛴다
  const byMonth = new Map<string, Entry[]>()
  for (const e of old) {
    if (!byMonth.has(e.month)) byMonth.set(e.month, [])
    byMonth.get(e.month)!.push(e)
  }
  const moved: Record<string, number> = {}
  const files: string[] = []
  mkdirSync(join(wiki, LOG_DIR), { recursive: true })
  for (const [month, list] of [...byMonth].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const rel = `${LOG_DIR}/${month}.md`
    const f = join(wiki, rel)
    const cur = existsSync(f) ? readFileSync(f, 'utf8') : `# log ${month}\n\n지난 달 항목을 log.md 에서 옮긴 것이다. append-only.\n\n`
    const have = new Set(parseLog(cur).entries.map((e) => normalizeEnd(e.text)))
    const fresh = list.filter((e) => !have.has(normalizeEnd(e.text)))
    moved[month] = fresh.length
    if (fresh.length === 0) continue
    const next = normalizeEnd(cur) + '\n' + fresh.map((e) => normalizeEnd(e.text)).join('\n')
    writeFileAtomic(f, next)
    files.push(rel)
  }

  const keep = entries.filter((e) => e.month >= thisMonth)
  const pre = preamble.includes('log/YYYY-MM.md') ? preamble : (preamble === '' ? '' : normalizeEnd(preamble) + '\n' + LOG_NOTE + '\n')
  const body = keep.map((e) => normalizeEnd(e.text)).join('\n')
  const out = pre === '' ? body : (body === '' ? pre : pre + '\n' + body)
  const next = out === '' ? '' : normalizeEnd(out)
  // 덧붙이는 쪽(에이전트·사람)이 읽은 뒤에 log.md 끝에 쓸 수 있다. 바꿔치기 직전에 다시 읽어 달라졌으면 이번엔 미룬다
  // (달 파일은 위에서 이미 썼고 같은 항목은 건너뛰니, 다음 호출이 새 내용으로 이어서 한다)
  hooks.beforeSwap?.()
  let now: string | undefined
  try { now = readFileSync(logPath, 'utf8') } catch { /* 없어졌으면 아래에서 미룬다 */ }
  if (now !== text) return { changed: false, moved, files, deferred: true }
  writeFileAtomic(logPath, next)
  files.push(LOG_FILE)
  return { changed: true, moved, files, logContent: next }
}
