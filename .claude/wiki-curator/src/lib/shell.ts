// 셸 명령 파서. pinta pipeline/src/guard-rules.ts 의 parseShell 과 그 의존분만 옮겼다(가드가 Bash 명령을 낱말 단위로 판정할 때 쓴다).

const SUB = '\u0000' // 실행 때 정해지는 값(명령 치환·알 수 없는 변수) 자리
const KNOWN_VARS: ReadonlySet<string> = new Set(['HOME', 'PWD', 'TMPDIR'])

export interface ShWord {
  text: string
  dyn: boolean
  raw: string
  quoted: boolean
}
export interface ShRedir {
  op: string
  fd: string
  target: ShWord | null
  heredoc?: { body: string; quoted: boolean }
}
export interface ShCmd {
  words: ShWord[]
  redirs: ShRedir[]
  subs: string[]
}

class ParseError extends Error {}

interface WordBuf {
  text: string
  raw: string
  dyn: boolean
  quoted: boolean
  started: boolean
}
const newBuf = (): WordBuf => ({ text: '', raw: '', dyn: false, quoted: false, started: false })
const newCmd = (): ShCmd => ({ words: [], redirs: [], subs: [] })

class Lexer {
  i: number
  cmds: ShCmd[] = []
  cur: ShCmd = newCmd()
  w: WordBuf = newBuf()
  depth = 0
  pending: { delim: string; strip: boolean; quoted: boolean; redir: ShRedir; cmd: ShCmd }[] = []

  constructor(
    private s: string,
    private inSub: boolean,
    start = 0,
  ) {
    this.i = start
  }

  /** 끝 위치를 돌려준다(서브 모드면 닫는 ')' 위치) */
  run(): number {
    const s = this.s
    while (this.i < s.length) {
      const c = s[this.i]!
      if (c === ' ' || c === '\t' || c === '\r') {
        this.endWord()
        this.i++
      } else if (c === '\n') {
        this.endCmd()
        this.i++
        this.readHeredocs()
      } else if (c === '#' && !this.w.started) {
        while (this.i < s.length && s[this.i] !== '\n') this.i++
      } else if (c === ';') {
        this.endCmd()
        this.i += s[this.i + 1] === ';' ? 2 : 1
      } else if (c === '&') {
        if (s[this.i + 1] === '>') this.readRedirect()
        else {
          this.endCmd()
          this.i += s[this.i + 1] === '&' ? 2 : 1
        }
      } else if (c === '|') {
        this.endCmd()
        this.i += s[this.i + 1] === '|' || s[this.i + 1] === '&' ? 2 : 1
      } else if (c === '(') {
        this.endCmd()
        this.depth++
        this.i++
      } else if (c === ')') {
        if (this.depth === 0) {
          if (this.inSub) {
            this.endCmd()
            return this.i
          }
          throw new ParseError(')')
        }
        this.endCmd()
        this.depth--
        this.i++
      } else if (c === '<' || c === '>') {
        this.readRedirect()
      } else {
        this.readWordChars()
      }
    }
    if (this.inSub) throw new ParseError('$(')
    this.endCmd()
    for (const p of this.pending) p.redir.heredoc = { body: '', quoted: p.quoted }
    return this.i
  }

  /** heredoc 본문·산술식 안의 $( ) · `` 만 뽑는다 */
  scanBody(): string[] {
    const s = this.s
    while (this.i < s.length) {
      const c = s[this.i]!
      if (c === '\\') this.i += 2
      else if (c === '`') this.readBacktick()
      else if (c === '$') this.readDollar()
      else this.i++
    }
    return this.cur.subs
  }

  private add(t: string) {
    this.w.text += t
    this.w.started = true
    if (t.includes(SUB)) this.w.dyn = true
  }

  private endWord() {
    if (this.w.started) this.cur.words.push({ text: this.w.text, dyn: this.w.dyn, raw: this.w.raw, quoted: this.w.quoted })
    this.w = newBuf()
  }

  private endCmd() {
    this.endWord()
    if (this.cur.words.length || this.cur.redirs.length || this.cur.subs.length) this.cmds.push(this.cur)
    this.cur = newCmd()
  }

  private readWordChars() {
    const s = this.s
    while (this.i < s.length) {
      const c = s[this.i]!
      if (' \t\r\n;&|()<>'.includes(c)) return
      this.w.started = true
      if (c === '\\') {
        const n = s[this.i + 1]
        if (n === '\n') {
          this.i += 2
          continue
        }
        if (n === undefined) {
          this.i++
          continue
        }
        this.w.raw += c + n
        this.w.quoted = true
        this.add(n)
        this.i += 2
      } else if (c === "'") {
        const j = s.indexOf("'", this.i + 1)
        if (j < 0) throw new ParseError("'")
        this.w.raw += s.slice(this.i, j + 1)
        this.w.quoted = true
        this.add(s.slice(this.i + 1, j))
        this.i = j + 1
      } else if (c === '"') {
        this.readDouble()
      } else if (c === '`') {
        this.w.raw += c
        this.readBacktick()
      } else if (c === '$') {
        this.w.raw += c
        this.readDollar()
      } else {
        this.w.raw += c
        this.add(c)
        this.i++
      }
    }
  }

  private readDouble() {
    const s = this.s
    this.w.quoted = true
    this.w.started = true
    this.w.raw += '"'
    this.i++
    for (;;) {
      if (this.i >= s.length) throw new ParseError('"')
      const c = s[this.i]!
      if (c === '"') {
        this.i++
        return
      }
      if (c === '\\') {
        const n = s[this.i + 1]
        if (n === '\n') {
          this.i += 2
          continue
        }
        if (n !== undefined && '$`"\\'.includes(n)) {
          this.add(n)
          this.i += 2
          continue
        }
        this.add('\\')
        this.i++
      } else if (c === '`') this.readBacktick()
      else if (c === '$') this.readDollar()
      else {
        this.add(c)
        this.i++
      }
    }
  }

  private readBacktick() {
    const s = this.s
    let j = this.i + 1
    let body = ''
    while (j < s.length && s[j] !== '`') {
      if (s[j] === '\\' && j + 1 < s.length) {
        const n = s[j + 1]!
        body += '`$\\'.includes(n) ? n : '\\' + n
        j += 2
        continue
      }
      body += s[j]
      j++
    }
    if (j >= s.length) throw new ParseError('`')
    this.cur.subs.push(body)
    this.add(SUB)
    this.i = j + 1
  }

  private readDollar() {
    const s = this.s
    const n = s[this.i + 1]
    if (n === '(') {
      if (s[this.i + 2] === '(') {
        // $(( 산술 )) — 안쪽의 명령 치환만 뽑는다
        let d = 0
        let j = this.i + 1
        for (; j < s.length; j++) {
          if (s[j] === '(') d++
          else if (s[j] === ')') {
            d--
            if (d === 0) break
          }
        }
        if (j >= s.length) throw new ParseError('$((')
        this.cur.subs.push(...new Lexer(s.slice(this.i + 3, j - 1), false).scanBody())
        this.add(SUB)
        this.i = j + 1
        return
      }
      const sub = new Lexer(s, true, this.i + 2)
      const end = sub.run()
      this.cur.subs.push(s.slice(this.i + 2, end))
      this.add(SUB)
      this.i = end + 1
      return
    }
    if (n === '{') {
      const j = s.indexOf('}', this.i + 2)
      if (j < 0) throw new ParseError('${')
      const name = s.slice(this.i + 2, j)
      // ${x:-$(cmd)} 같은 안쪽 치환도 검사한다
      this.cur.subs.push(...new Lexer(name, false).scanBody())
      this.add(KNOWN_VARS.has(name) ? '$' + name : SUB)
      this.i = j + 1
      return
    }
    if (n === "'") {
      // $'...' — 이스케이프로 무엇이든 만들 수 있으니 값은 알 수 없는 것으로 본다
      let j = this.i + 2
      while (j < s.length && s[j] !== "'") j += s[j] === '\\' ? 2 : 1
      if (j >= s.length) throw new ParseError("$'")
      this.add(SUB)
      this.i = j + 1
      return
    }
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(this.i + 1, this.i + 128))
    if (m) {
      this.add(KNOWN_VARS.has(m[0]) ? '$' + m[0] : SUB)
      this.i += 1 + m[0].length
      return
    }
    if (n !== undefined && /[0-9@*#?$!-]/.test(n)) {
      this.add(SUB)
      this.i += 2
      return
    }
    this.add('$')
    this.i++
  }

  private readRedirect() {
    const s = this.s
    let fd = ''
    if (this.w.started && !this.w.quoted && /^\d+$/.test(this.w.raw)) {
      fd = this.w.raw
      this.w = newBuf()
    } else this.endWord()
    // 프로세스 치환 <( ) >( )
    if ((s[this.i] === '<' || s[this.i] === '>') && s[this.i + 1] === '(') {
      const sub = new Lexer(s, true, this.i + 2)
      const end = sub.run()
      this.cur.subs.push(s.slice(this.i + 2, end))
      this.add(SUB)
      this.i = end + 1
      this.endWord()
      return
    }
    const ops = ['&>>', '&>', '<<<', '<<-', '<<', '<>', '<&', '>>', '>&', '>|', '<', '>']
    const op = ops.find((o) => s.startsWith(o, this.i))!
    this.i += op.length
    while (s[this.i] === ' ' || s[this.i] === '\t') this.i++
    this.w = newBuf()
    this.readWordChars()
    const tw = this.w
    this.w = newBuf()
    if (!tw.started) throw new ParseError('redirect')
    const target: ShWord = { text: tw.text, dyn: tw.dyn, raw: tw.raw, quoted: tw.quoted }
    const redir: ShRedir = { op, fd, target }
    if (op === '<<' || op === '<<-') {
      this.pending.push({ delim: tw.text, strip: op === '<<-', quoted: tw.quoted, redir, cmd: this.cur })
    }
    this.cur.redirs.push(redir)
  }

  private readHeredocs() {
    const s = this.s
    const list = this.pending
    this.pending = []
    for (const p of list) {
      const lines: string[] = []
      while (this.i < s.length) {
        let nl = s.indexOf('\n', this.i)
        if (nl < 0) nl = s.length
        const line = s.slice(this.i, nl)
        this.i = Math.min(nl + 1, s.length)
        if ((p.strip ? line.replace(/^\t+/, '') : line) === p.delim) break
        lines.push(line)
      }
      const body = lines.join('\n')
      p.redir.heredoc = { body, quoted: p.quoted }
      if (!p.quoted) p.cmd.subs.push(...new Lexer(body, false).scanBody())
    }
  }
}

/** 테스트·디버깅용: 셸 명령을 단순 명령 목록으로 */
export function parseShell(src: string): ShCmd[] {
  const lx = new Lexer(src, false)
  lx.run()
  return lx.cmds
}

// ─────────────────────────────────────────────────────────────
// (a) 원문 전체 스캔
