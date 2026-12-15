// log.md 분리: 10월에 9월 항목을 log/2026-09.md 로 옮긴다.
import { afterAll, describe, expect, test } from 'bun:test'
import { appendFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseLog, rotateLog, LOG_NOTE } from '../src/wiki-index/logrotate.ts'

const dirs: string[] = []
const tmp = (): string => { const d = realpathSync(mkdtempSync(join(tmpdir(), 'bcur-log-'))); dirs.push(d); return d }
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })

const LOG = `# log

append-only. 형식: \`## [YYYY-MM-DD] 연산 | 제목\`

## [2026-09-13] ingest | 초기 구축
- 생성: 노트 5

## [2026-09-28] query | "질문"
- 답: 예

## [2026-10-02] ingest | 이번 달 항목
- 생성: 결정 1

## [2026-10-15] lint | 오늘
- 문제 없음
`

describe('parseLog', () => {
  test('머리 앞은 preamble, 항목은 날짜 머리로 나뉜다. 코드펜스 안의 머리 모양 줄은 항목이 아니다', () => {
    const t = '# log\n\n## [2026-09-01] a | b\n내용\n```\n## [2026-08-01] 예시\n```\n## [2026-09-02] c | d\n끝\n'
    const { preamble, entries } = parseLog(t)
    expect(preamble).toBe('# log\n\n')
    expect(entries.length).toBe(2)
    expect(entries[0]!.text).toContain('## [2026-08-01] 예시')
    expect(entries.map((e) => e.month)).toEqual(['2026-09', '2026-09'])
  })
  test('짝 안 맞는 코드펜스(```` 안의 ``` 와 ~~~)가 뒤의 이번 달 항목을 삼키지 않는다', () => {
    const t = ['# log', '', '## [2026-09-30] a | 9월', '- 예시:', '````md', '```', '안쪽', '````', '', '## [2026-10-01] b | 10월', '- a', '', '## [2026-10-15] c | 오늘', '- b', ''].join('\n')
    expect(parseLog(t).entries.map((e) => e.month)).toEqual(['2026-09', '2026-10', '2026-10'])
    const t2 = ['## [2026-09-30] a', '~~~', '```', '## [2026-08-01] 예시', '~~~', '## [2026-10-01] b', ''].join('\n')
    const e2 = parseLog(t2).entries
    expect(e2.map((e) => e.month)).toEqual(['2026-09', '2026-10'])
    expect(e2[0]!.text).toContain('## [2026-08-01] 예시')
  })
  test('닫히지 않은 코드펜스는 펜스로 보지 않는다: 뒤의 항목 머리가 그대로 머리다', () => {
    const t = ['## [2026-09-30] a', '- 닫는 걸 잊음:', '```', '', '## [2026-10-01] b', '- x', '', '## [2026-10-15] c', '- y', ''].join('\n')
    expect(parseLog(t).entries.map((e) => e.month)).toEqual(['2026-09', '2026-10', '2026-10'])
  })
  test('머리가 하나도 없으면 전부 preamble', () => {
    expect(parseLog('# log\n그냥 글\n')).toEqual({ preamble: '# log\n그냥 글\n', entries: [] })
  })
})

describe('rotateLog', () => {
  test('10월에 9월 항목을 log/2026-09.md 로 옮기고, log.md 에는 머리말과 10월 항목만 남는다', () => {
    const wiki = tmp()
    writeFileSync(join(wiki, 'log.md'), LOG)
    const r = rotateLog(wiki, '2026-10-15')
    expect(r.changed).toBe(true)
    expect(r.moved).toEqual({ '2026-09': 2 })
    expect(r.files.sort()).toEqual(['log.md', 'log/2026-09.md'])
    const sep = readFileSync(join(wiki, 'log/2026-09.md'), 'utf8')
    expect(sep).toStartWith('# log 2026-09')
    expect(sep).toContain('## [2026-09-13] ingest | 초기 구축\n- 생성: 노트 5')
    expect(sep).toContain('## [2026-09-28] query')
    expect(sep).not.toContain('2026-10-02')
    const cur = readFileSync(join(wiki, 'log.md'), 'utf8')
    expect(cur).toStartWith('# log\n\nappend-only.')
    expect(cur).toContain(LOG_NOTE)
    expect(cur).toContain('## [2026-10-02] ingest | 이번 달 항목\n- 생성: 결정 1')
    expect(cur).toContain('## [2026-10-15] lint | 오늘')
    expect(cur).not.toContain('2026-09')
    expect(cur.endsWith('\n')).toBe(true)
  })
  test('항목을 잃지 않는다: 옮기기 전후 항목 수 합이 같다', () => {
    const wiki = tmp()
    writeFileSync(join(wiki, 'log.md'), LOG)
    rotateLog(wiki, '2026-10-15')
    const all = [...parseLog(readFileSync(join(wiki, 'log.md'), 'utf8')).entries, ...parseLog(readFileSync(join(wiki, 'log/2026-09.md'), 'utf8')).entries]
    expect(all.length).toBe(parseLog(LOG).entries.length)
  })
  test('다시 돌리면 아무 파일도 쓰지 않는다(mtime 그대로)', async () => {
    const wiki = tmp()
    writeFileSync(join(wiki, 'log.md'), LOG)
    rotateLog(wiki, '2026-10-15')
    const m1 = statSync(join(wiki, 'log.md')).mtimeMs
    const m2 = statSync(join(wiki, 'log/2026-09.md')).mtimeMs
    await new Promise((r) => setTimeout(r, 30))
    const r = rotateLog(wiki, '2026-10-20')
    expect(r).toEqual({ changed: false, moved: {}, files: [] })
    expect(statSync(join(wiki, 'log.md')).mtimeMs).toBe(m1)
    expect(statSync(join(wiki, 'log/2026-09.md')).mtimeMs).toBe(m2)
  })
  test('덧붙이는 쪽은 계속 log.md 끝에 쓴다: 옮긴 뒤 9월 항목이 또 덧붙여져도 다음 회전이 달 파일 끝에 합친다', () => {
    const wiki = tmp()
    writeFileSync(join(wiki, 'log.md'), LOG)
    rotateLog(wiki, '2026-10-15')
    writeFileSync(join(wiki, 'log.md'), readFileSync(join(wiki, 'log.md'), 'utf8') + '\n## [2026-09-30] ingest | 늦게 적힌 9월 항목\n- x\n')
    const r = rotateLog(wiki, '2026-10-16')
    expect(r.moved).toEqual({ '2026-09': 1 })
    const sep = readFileSync(join(wiki, 'log/2026-09.md'), 'utf8')
    expect(sep.indexOf('2026-09-28')).toBeLessThan(sep.indexOf('2026-09-30'))
    expect(sep.match(/## \[2026-09-13\]/g)!.length).toBe(1) // 중복 없음
  })
  test('달 파일이 이미 같은 항목을 가지고 있으면(옮기다 죽은 경우) 중복으로 쓰지 않는다', () => {
    const wiki = tmp()
    writeFileSync(join(wiki, 'log.md'), LOG)
    mkdirSync(join(wiki, 'log'))
    writeFileSync(join(wiki, 'log/2026-09.md'), '# log 2026-09\n\n## [2026-09-13] ingest | 초기 구축\n- 생성: 노트 5\n')
    const r = rotateLog(wiki, '2026-10-15')
    expect(r.moved).toEqual({ '2026-09': 1 }) // 28일 항목만 새로
    const sep = readFileSync(join(wiki, 'log/2026-09.md'), 'utf8')
    expect(sep.match(/## \[2026-09-13\]/g)!.length).toBe(1)
    expect(sep).toContain('2026-09-28')
  })
  test('여러 달: 8월·9월이 각자 파일로, 미래 날짜 항목은 log.md 에 남는다', () => {
    const wiki = tmp()
    writeFileSync(join(wiki, 'log.md'), '# log\n\n## [2026-08-01] a | b\n- 1\n\n## [2026-09-01] a | b\n- 2\n\n## [2026-11-01] a | 미래\n- 3\n')
    const r = rotateLog(wiki, new Date(2026, 9, 15))
    expect(r.moved).toEqual({ '2026-08': 1, '2026-09': 1 })
    expect(existsSync(join(wiki, 'log/2026-08.md'))).toBe(true)
    expect(readFileSync(join(wiki, 'log.md'), 'utf8')).toContain('2026-11-01')
  })
  test('이번 달 항목뿐이면 아무것도 하지 않는다. log.md 가 없어도 오류가 없다', () => {
    const wiki = tmp()
    expect(rotateLog(wiki, '2026-10-15').changed).toBe(false)
    writeFileSync(join(wiki, 'log.md'), '# log\n\n## [2026-10-01] a | b\n- 1\n')
    expect(rotateLog(wiki, '2026-10-15').changed).toBe(false)
    expect(existsSync(join(wiki, 'log'))).toBe(false)
  })
  test('짝 안 맞는 코드펜스가 있는 9월 항목 뒤의 10월 항목은 log.md 에 남는다', () => {
    const wiki = tmp()
    const log = ['# log', '', '## [2026-09-30] ingest | 9월 마지막', '- 예시:', '````md', '```', '안쪽', '````', '', '## [2026-10-01] ingest | 10월 첫째', '- a', '', '## [2026-10-15] ingest | 10월 오늘', '- b', ''].join('\n')
    writeFileSync(join(wiki, 'log.md'), log)
    const r = rotateLog(wiki, '2026-10-15')
    expect(r.moved).toEqual({ '2026-09': 1 })
    const after = readFileSync(join(wiki, 'log.md'), 'utf8')
    expect(after).toContain('10월 오늘')
    expect(after).toContain('10월 첫째')
    expect(readFileSync(join(wiki, 'log/2026-09.md'), 'utf8')).not.toContain('10월 오늘')
  })
  test('log.md 를 쓴 경우 그 내용을 logContent 로 돌려준다. 쓰지 않았으면 없다', () => {
    const wiki = tmp()
    writeFileSync(join(wiki, 'log.md'), LOG)
    const r = rotateLog(wiki, '2026-10-15')
    expect(r.logContent).toBe(readFileSync(join(wiki, 'log.md'), 'utf8'))
    expect(rotateLog(wiki, '2026-10-15').logContent).toBeUndefined()
  })
  test('바꿔치기 직전에 log.md 가 달라졌으면 log.md 는 건드리지 않고 미룬다. 달 파일은 이미 써서, 다음 회전이 이어서 끝낸다', () => {
    const wiki = tmp()
    writeFileSync(join(wiki, 'log.md'), LOG)
    const appended = '\n## [2026-10-15] ingest | 그 사이 덧붙임\n- z\n'
    const r = rotateLog(wiki, '2026-10-15', { beforeSwap: () => appendFileSync(join(wiki, 'log.md'), appended) })
    expect(r.changed).toBe(false)
    expect(r.deferred).toBe(true)
    expect(r.logContent).toBeUndefined()
    expect(r.files).toEqual(['log/2026-09.md'])
    expect(readFileSync(join(wiki, 'log.md'), 'utf8')).toBe(LOG + appended) // 덧붙임이 사라지지 않았다
    expect(readFileSync(join(wiki, 'log/2026-09.md'), 'utf8')).toContain('2026-09-28') // 달 파일은 이미 썼다
    const r2 = rotateLog(wiki, '2026-10-15')
    expect(r2.changed).toBe(true)
    expect(r2.moved).toEqual({ '2026-09': 0 }) // 달 파일에 이미 있어 새로 쓰지 않는다
    const cur = readFileSync(join(wiki, 'log.md'), 'utf8')
    expect(cur).not.toContain('2026-09-13')
    expect(cur).toContain('그 사이 덧붙임')
    const sep = readFileSync(join(wiki, 'log/2026-09.md'), 'utf8')
    expect(sep.match(/## \[2026-09-13\]/g)!.length).toBe(1)
  })
})
