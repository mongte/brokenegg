// 가드 판정 표(순수 함수) + guard.ts 를 실제로 띄우는 e2e.
import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { decide, decideBash, decideWritePath, isSensitivePath, type GuardCtx } from '../src/guard-rules.ts'
import { realpathLoose } from '../src/guard.ts'

const WS = '/Users/tester/github/brokenegg'
const WIKI = `${WS}/brokenegg-doc`
const VAULT = `${WS}/.wiki-curator/vault.git`
const UH = '/Users/tester'

function ctx(mode: 'preview' | 'apply', symlinks: Record<string, string> = {}): GuardCtx {
  return {
    mode, wiki: WIKI, workspace: WS, vaultGit: VAULT, userHome: UH,
    realpath: (p) => {
      for (const [from, to] of Object.entries(symlinks)) if (p === from || p.startsWith(from + '/')) return to + p.slice(from.length)
      return p
    },
  }
}
const A = ctx('apply')
const P = ctx('preview')
const ok = (d: { decision: string }) => expect(d.decision).toBe('allow')
const no = (d: { decision: string; reason?: string }) => { expect(d.decision).toBe('deny'); expect(d.reason).toBeTruthy() }

describe('쓰기 경로 (apply)', () => {
  test('brokenegg-doc/wiki/ 아래 노트와 루트 log.md 만 허용', () => {
    ok(decideWritePath(`${WIKI}/wiki/a.md`, null, A))
    ok(decideWritePath(`${WIKI}/wiki/인덱스 (MOC).md`, null, A))
    ok(decideWritePath(`${WIKI}/log.md`, null, A))
    ok(decideWritePath(`${WIKI}/wiki/새폴더/새 노트.md`, null, A))
    ok(decideWritePath(`${WIKI}/wiki/explain-diff-노트.md`, null, A))
    // 루트의 다른 .md 는 거부(노트는 wiki/ 아래에만 있다)
    no(decideWritePath(`${WIKI}/인덱스 (MOC).md`, null, A))
    no(decideWritePath(`${WIKI}/새 노트.md`, null, A))
    no(decideWritePath(`${WIKI}/새폴더/새 노트.md`, null, A))
  })
  test('wiki/explain-diff/·CLAUDE.md(어느 깊이든) 는 거부', () => {
    no(decideWritePath(`${WIKI}/wiki/explain-diff/x.md`, null, A))
    no(decideWritePath(`${WIKI}/wiki/explain-diff/sub/x.md`, null, A))
    no(decideWritePath(`${WIKI}/wiki/${'explain-diff'.toUpperCase()}/x.md`, null, A))
    no(decideWritePath(`${WIKI}/CLAUDE.md`, null, A))
    no(decideWritePath('CLAUDE.md', WIKI, A))
    no(decideWritePath(`${WIKI}/wiki/CLAUDE.md`, null, A))
  })
  test('raw/ 색인/ .obsidian/ 은 거부(대소문자·정규화 무관)', () => {
    no(decideWritePath(`${WIKI}/raw/x.md`, null, A))
    no(decideWritePath(`${WIKI}/RAW/x.md`, null, A))
    no(decideWritePath(`${WIKI}/색인/종류별.md`, null, A))
    no(decideWritePath(`${WIKI}/.obsidian/app.json`, null, A))
    no(decideWritePath(`${WIKI}/raw/sub/dir/new.md`, null, A))
  })
  test('brokenegg-doc 밖은 거부: 앱 코드, .claude, 홈, 상대 경로의 ..', () => {
    no(decideWritePath(`${WS}/apps/brokenegg-app/src/a.ts`, null, A))
    no(decideWritePath(`${WS}/apps/brokenegg-app/README.md`, null, A))
    no(decideWritePath(`${WS}/.claude/agents/brokenegg-wiki-curator.md`, null, A))
    no(decideWritePath(`${UH}/.zshrc`, null, A))
    no(decideWritePath(`${WIKI}/../apps/a.md`, null, A))
    no(decideWritePath(`${WIKI}`, null, A))
    no(decideWritePath(`${WIKI}-evil/x.md`, null, A))
    no(decideWritePath('', null, A))
    no(decideWritePath(undefined, null, A))
  })
  test('상대 경로는 cwd 기준으로 푼다', () => {
    ok(decideWritePath('wiki/a.md', WIKI, A))
    no(decideWritePath('../x.md', WIKI, A))
    no(decideWritePath('raw/x.md', WIKI, A))
    no(decideWritePath('wiki/a.md', WS, A)) // 워크스페이스 기준이면 brokenegg-doc 밖
  })
  test('심링크로 빠져나가는 경로는 실제 경로로 확인해 거부', () => {
    const c = ctx('apply', { [`${WIKI}/wiki/link-out`]: `${WS}/apps`, [`${WIKI}/wiki/link-raw`]: `${WIKI}/raw`, [`${WIKI}/wiki/link-ed`]: `${WIKI}/wiki/explain-diff`, [`${WIKI}/link-in`]: `${WIKI}/wiki` })
    no(decideWritePath(`${WIKI}/wiki/link-out/src/a.md`, null, c))
    no(decideWritePath(`${WIKI}/wiki/link-raw/x.md`, null, c))
    no(decideWritePath(`${WIKI}/wiki/link-ed/x.md`, null, c))
    ok(decideWritePath(`${WIKI}/link-in/x.md`, null, c))
    // 밖의 심링크가 위키 안을 가리키면 실제 경로가 안이라 허용, raw 를 가리키면 거부
    const c2 = ctx('apply', { [`${WS}/shortcut`]: `${WIKI}/wiki`, [`${WS}/shortcut-raw`]: `${WIKI}/raw` })
    ok(decideWritePath(`${WS}/shortcut/x.md`, null, c2))
    no(decideWritePath(`${WS}/shortcut-raw/x.md`, null, c2))
  })
  test('preview 에서는 전부 거부', () => {
    no(decideWritePath(`${WIKI}/wiki/a.md`, null, P))
    for (const t of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']) no(decide({ tool_name: t, tool_input: { file_path: `${WIKI}/wiki/a.md`, notebook_path: 'x.ipynb' }, cwd: null, ctx: P }))
  })
  test('도구 분기: apply 의 Edit/Write/MultiEdit 는 경로 규칙을 따르고 NotebookEdit 은 거부', () => {
    for (const t of ['Edit', 'Write', 'MultiEdit']) {
      ok(decide({ tool_name: t, tool_input: { file_path: `${WIKI}/wiki/a.md` }, cwd: null, ctx: A }))
      no(decide({ tool_name: t, tool_input: { file_path: `${WIKI}/raw/a.md` }, cwd: null, ctx: A }))
    }
    no(decide({ tool_name: 'NotebookEdit', tool_input: { notebook_path: `${WIKI}/a.ipynb` }, cwd: null, ctx: A }))
  })
})

describe('읽기 도구와 그 밖의 도구', () => {
  test('Read/Grep/Glob 허용, 비밀 경로 거부', () => {
    ok(decide({ tool_name: 'Read', tool_input: { file_path: `${WIKI}/log.md` }, cwd: null, ctx: P }))
    ok(decide({ tool_name: 'Grep', tool_input: { pattern: 'x', path: WIKI }, cwd: null, ctx: P }))
    ok(decide({ tool_name: 'Glob', tool_input: { pattern: '**/*.md', path: WIKI }, cwd: null, ctx: P }))
    no(decide({ tool_name: 'Read', tool_input: { file_path: `${UH}/.ssh/id_rsa` }, cwd: null, ctx: P }))
    no(decide({ tool_name: 'Read', tool_input: { file_path: `${WS}/apps/brokenegg-app/.env.local` }, cwd: null, ctx: P }))
    no(decide({ tool_name: 'Read', tool_input: { file_path: '~/.config/gh/hosts.yml' }, cwd: null, ctx: P }))
    expect(isSensitivePath(`${UH}/.aws/credentials`, A)).toBe(true)
    expect(isSensitivePath(`${WS}/apps/brokenegg-app/.env.example`, A)).toBe(false)
    expect(isSensitivePath(`${WS}/apps/brokenegg-app/.env.example.local`, A)).toBe(true)
    expect(isSensitivePath(`${WS}/apps/brokenegg-app/.env.production`, A)).toBe(true)
    expect(isSensitivePath(`${WIKI}/wiki/a.md`, A)).toBe(false)
  })
  test('모르는 도구는 거부(fail-closed)', () => {
    for (const t of ['WebFetch', 'WebSearch', 'Agent', 'Skill', 'mcp__linear-server__save_issue', 'Workflow', '']) no(decide({ tool_name: t, tool_input: {}, cwd: null, ctx: A }))
  })
})

describe('Bash: 읽기 명령만', () => {
  const allowCmds = [
    `git -C ${WS}/apps/brokenegg-app log --oneline -5`,
    `git -C ${WS}/apps/brokenegg-app show origin/main:package.json`,
    `git -C ${WS}/apps/brokenegg-app diff origin/main...HEAD --stat`,
    `git -C ${WS}/apps/brokenegg-app status --short`,
    `git -C ${WS}/apps/brokenegg-app ls-files src`,
    `git -C ${WS}/apps/brokenegg-app ls-tree -r --name-only origin/main src/config`,
    `git -C ${WS}/apps/brokenegg-app rev-parse origin/main`,
    `git -C ${WS}/apps/brokenegg-app cat-file -p HEAD`,
    `git -C ${WS}/apps/brokenegg-app branch --list 'feat/*'`,
    `git -C ${WS}/apps/brokenegg-app branch -a --list`,
    `git -C ${WS}/apps/brokenegg-app branch --show-current`,
    `git --git-dir=${VAULT} --work-tree=${WIKI} diff abc123 def456 -- wiki/a.md`,
    `git --git-dir ${VAULT} --work-tree ${WIKI} log --stat -3`,
    'gh pr view 12 --repo brokenegg/brokenegg-app --json state,mergedAt',
    'gh pr list --repo brokenegg/guard-runtime --state merged --limit 5',
    'gh issue view 3 --repo brokenegg/x',
    'gh issue list --repo brokenegg/x',
    'gh api repos/brokenegg/brokenegg-app/pulls/12',
    'gh api -X GET repos/brokenegg/x/issues',
    'gh api --method GET repos/brokenegg/x/issues',
    `ls -la ${WIKI}`,
    `wc -l ${WIKI}/log.md`,
    `head -20 ${WIKI}/log.md`,
    `tail -n 5 ${WIKI}/log.md`,
    `cat ${WIKI}/log.md`,
    `find ${WIKI} -name '*.md' -newer ${WIKI}/log.md`,
    `find ${WIKI} -type f | wc -l`,
    `cd ${WIKI} && git --git-dir=${VAULT} --work-tree=${WIKI} status --short`,
    `cat ${WIKI}/log.md 2>/dev/null`,
    `git -C ${WS}/apps/brokenegg-app log --oneline 2>&1 | head -3`,
    'date +%F',
    'pwd',
    `grep -rn 형제 ${WIKI}/wiki`,
    `ls ${WIKI}/wiki | grep 형제 | sort | uniq`,
    'echo done',
    `cat ${WIKI}/log.md | cut -c1-40 | tr a b`,
  ]
  for (const c of allowCmds) test(`허용: ${c.slice(0, 90)}`, () => ok(decideBash(c, A, WS)))

  const denyCmds: [string, string][] = [
    ['출력 리다이렉트', `cat ${WIKI}/log.md > ${WIKI}/x.md`],
    ['추가 리다이렉트', `echo hi >> ${WIKI}/log.md`],
    ['tee', `cat a | tee ${WIKI}/x`],
    ['sed -i', `sed -i s/a/b/ ${WIKI}/log.md`],
    ['rm', `rm ${WIKI}/log.md`],
    ['mv', `mv ${WIKI}/a ${WIKI}/b`],
    ['cp', `cp ${WIKI}/a ${WIKI}/b`],
    ['touch', `touch ${WIKI}/a`],
    ['mkdir', `mkdir ${WIKI}/a`],
    ['git commit', `git -C ${WS}/apps/brokenegg-app commit -m x`],
    ['git push', `git -C ${WS}/apps/brokenegg-app push`],
    ['git add', 'git add -A'],
    ['git checkout', 'git checkout main'],
    ['git reset', 'git reset --hard'],
    ['git branch 생성', 'git branch newbranch'],
    ['git branch 삭제', 'git branch -D x --list'],
    ['git branch 이동', 'git branch -m a b'],
    ['git -c', 'git -c core.pager=sh log'],
    ['git --output', `git diff --output=${WIKI}/x`],
    ['git log --output', 'git log --output=/tmp/x'],
    ['git ext-diff', 'git diff --ext-diff'],
    ['git config', 'git config user.name x'],
    ['git -C 워크스페이스 밖', 'git -C /etc log'],
    ['git --git-dir 다른 곳', 'git --git-dir=/tmp/x.git log'],
    ['git stash', 'git stash'],
    ['git fetch', 'git fetch'],
    ['gh pr create', 'gh pr create --title x'],
    ['gh pr merge', 'gh pr merge 3'],
    ['gh pr comment', 'gh pr comment 3 -b x'],
    ['gh issue create', 'gh issue create'],
    ['gh pr view --web', 'gh pr view 3 --web'],
    ['gh api POST', 'gh api -X POST repos/a/b/issues'],
    ['gh api PATCH 붙은 형태', 'gh api -XPATCH repos/a/b'],
    ['gh api --method=DELETE', 'gh api --method=DELETE repos/a/b'],
    ['gh api -f', 'gh api repos/a/b/issues -f title=x'],
    ['gh api -F', 'gh api repos/a/b/issues -F body=@x'],
    ['gh api --input', 'gh api repos/a/b --input x.json'],
    ['gh api graphql', 'gh api graphql -f query=x'],
    ['gh auth', 'gh auth token'],
    ['gh repo delete', 'gh repo delete x'],
    ['find -delete', `find ${WIKI} -name x -delete`],
    ['find -exec', `find ${WIKI} -exec rm {} ;`],
    ['find -fprint', `find ${WIKI} -fprint ${WIKI}/x`],
    ['find -execdir', `find ${WIKI} -execdir cat {} ;`],
    ['tail -f', `tail -f ${WIKI}/log.md`],
    ['python3 임의 스크립트', 'python3 /tmp/x.py'],
    ['python3 -c', `python3 -c "open('x','w')"`],
    ['python3 wiki-index 스크립트(v1 에서 뺐다)', `python3 ${UH}/.claude/skills/explain-diff/scripts/wiki-index.py --check`],
    ['python3 다른 위치 스크립트', 'python3 /tmp/wiki-index.py --check'],
    ['명령 치환', `cat $(echo ${WIKI}/log.md)`],
    ['백틱', `cat \`echo x\``],
    ['프로세스 치환', 'cat <(echo x)'],
    ['변수', 'cat $FOO'],
    ['변수 이름', '$CMD x'],
    ['환경변수 접두', 'FOO=1 ls'],
    ['heredoc', 'cat <<EOF\nhi\nEOF'],
    ['here-string', 'cat <<< hi'],
    ['fd 출력', 'ls 3> /tmp/x'],
    ['&> 파일', 'ls &> /tmp/x'],
    ['curl', 'curl https://example.com'],
    ['bash -c', "bash -c 'ls'"],
    ['sh', 'sh -c ls'],
    ['eval', 'eval ls'],
    ['xargs', 'ls | xargs rm'],
    ['env', 'env ls'],
    ['sudo', 'sudo ls'],
    ['for 반복', 'for f in a; do ls; done'],
    ['경로 지정 명령', '/bin/rm x'],
    ['상대 경로 명령', './x.sh'],
    ['date -s', 'date -s 2020-01-01'],
    ['비밀 경로 cat', `cat ${UH}/.ssh/id_rsa`],
    ['비밀 경로 head', 'head ~/.aws/credentials'],
    ['.env 읽기', `cat ${WS}/apps/brokenegg-app/.env.local`],
    ['입력 리다이렉트로 비밀', `cat < ${UH}/.npmrc`],
    ['sort -o', `sort -o ${WIKI}/x ${WIKI}/log.md`],
    ['sort --output', `sort --output=${WIKI}/x ${WIKI}/log.md`],
    ['echo 리다이렉트', `echo hi > ${WIKI}/x`],
    ['grep 비밀 경로', `grep -r key ${UH}/.aws`],
    ['빈 명령', ''],
    ['따옴표 짝 안 맞음', "cat 'x"],
    ['npm', 'npm install'],
    ['bun', 'bun run x'],
    ['launchctl', 'launchctl list'],
    ['gh 환경 변수 접두', 'GH_TOKEN=x gh pr view 1'],
    ['세미콜론 뒤 쓰기', `ls; rm ${WIKI}/a`],
    ['&& 뒤 쓰기', `ls && touch ${WIKI}/a`],
    ['파이프 뒤 쓰기', `cat a | tee b`],
    ['백그라운드', 'ls & rm x'],
  ]
  for (const [why, c] of denyCmds) test(`거부: ${why}`, () => no(decideBash(c, A, WS)))
  test('preview 에서도 같은 읽기 규칙', () => {
    ok(decideBash(`git -C ${WS}/apps/brokenegg-app log -1`, P, WS))
    no(decideBash(`touch ${WIKI}/a`, P, WS))
  })
})

describe('guard.ts e2e (실제 프로세스)', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bcur-guard-')))
  const ws = join(root, 'ws')
  const wiki = join(ws, 'brokenegg-doc')
  mkdirSync(join(wiki, 'raw'), { recursive: true })
  mkdirSync(join(wiki, 'wiki'), { recursive: true })
  mkdirSync(join(ws, 'apps/brokenegg-app'), { recursive: true })
  symlinkSync(join(ws, 'apps/brokenegg-app'), join(wiki, 'wiki', 'escape'))
  writeFileSync(join(wiki, 'wiki', 'a.md'), 'x')
  const guard = join(import.meta.dir, '..', 'src', 'guard.ts')
  const run = (mode: string | undefined, payload: unknown, extraEnv: Record<string, string> = {}) => {
    const env: Record<string, string> = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...extraEnv }
    if (mode) Object.assign(env, { BCUR_MODE: mode, BCUR_WIKI: wiki, BCUR_WORKSPACE: ws, BCUR_VAULT_GIT: join(root, 'vault.git'), BCUR_HOME: join(root, 'home') })
    const r = spawnSync(process.execPath, [guard], { input: typeof payload === 'string' ? payload : JSON.stringify(payload), env, encoding: 'utf8' })
    return { code: r.status, out: r.stdout.trim() }
  }
  const denied = (r: { out: string }) => r.out !== '' && JSON.parse(r.out).hookSpecificOutput.permissionDecision === 'deny'

  test('apply: 위키 노트 쓰기 허용(허용 표시 {}), raw·밖·심링크 탈출 거부', () => {
    expect(run('apply', { tool_name: 'Write', tool_input: { file_path: join(wiki, 'wiki', 'new.md') } })).toEqual({ code: 0, out: '{}' })
    expect(denied(run('apply', { tool_name: 'Write', tool_input: { file_path: join(wiki, 'new.md') } }))).toBe(true)
    expect(denied(run('apply', { tool_name: 'Write', tool_input: { file_path: join(wiki, 'raw', 'x.md') } }))).toBe(true)
    expect(denied(run('apply', { tool_name: 'Write', tool_input: { file_path: join(ws, 'apps/brokenegg-app', 'x.ts') } }))).toBe(true)
    expect(denied(run('apply', { tool_name: 'Write', tool_input: { file_path: join(wiki, 'wiki', 'escape', 'x.ts') } }))).toBe(true)
    expect(denied(run('apply', { tool_name: 'Edit', tool_input: { file_path: join(wiki, 'wiki', 'escape', 'new', 'deep.ts') } }))).toBe(true)
  })
  test('preview: 쓰기 거부, 읽기 Bash 허용', () => {
    expect(denied(run('preview', { tool_name: 'Edit', tool_input: { file_path: join(wiki, 'wiki', 'a.md') } }))).toBe(true)
    expect(run('preview', { tool_name: 'Bash', tool_input: { command: `ls ${wiki}` }, cwd: ws })).toEqual({ code: 0, out: '{}' })
    expect(denied(run('preview', { tool_name: 'Bash', tool_input: { command: `rm ${join(wiki, 'wiki', 'a.md')}` } }))).toBe(true)
  })
  test('fail-closed: 환경 없음, 잘못된 모드, 깨진 stdin, 도구 이름 없음', () => {
    expect(denied(run(undefined, { tool_name: 'Read', tool_input: {} }))).toBe(true)
    expect(denied(run('weird', { tool_name: 'Read', tool_input: {} }, { BCUR_MODE: 'weird', BCUR_WIKI: wiki, BCUR_WORKSPACE: ws, BCUR_VAULT_GIT: '/x/v.git' }))).toBe(true)
    expect(denied(run('apply', 'not json'))).toBe(true)
    expect(denied(run('apply', { tool_input: {} }))).toBe(true)
  })
  test('realpathLoose: 없는 경로는 있는 조상까지 풀고 dangling 심링크를 따라간다', () => {
    expect(realpathLoose(join(wiki, 'wiki', 'escape', 'no', 'such.ts'))).toBe(join(ws, 'apps/brokenegg-app', 'no', 'such.ts'))
    symlinkSync(join(root, 'nowhere'), join(wiki, 'dangling'))
    expect(realpathLoose(join(wiki, 'dangling'))).toBe(join(root, 'nowhere'))
  })
  test('정리', () => { rmSync(root, { recursive: true, force: true }) })
})

describe('settings 파일', () => {
  const read = (m: string) => JSON.parse(require('node:fs').readFileSync(join(import.meta.dir, '..', 'settings', `${m}.json`), 'utf8'))
  test('둘 다 Read/Grep/Glob 허용, 가드 훅 연결, 외부 MCP·Workflow·Agent·Artifact 거부', () => {
    for (const m of ['apply', 'preview']) {
      const s = read(m)
      for (const t of ['Read', 'Grep', 'Glob', 'Bash']) expect(s.permissions.allow).toContain(t)
      expect(s.hooks.PreToolUse[0].hooks[0].command).toMatch(/wiki-curator\/bin\/guard-hook$/)
      for (const d of ['Workflow', 'Agent', 'Artifact', 'ArtifactData', 'mcp__claude_ai_Notion', 'mcp__claude_ai_Gmail', 'mcp__linear-server', 'WebFetch', 'RemoteTrigger', 'SendMessage', 'mcp__claude-in-chrome']) expect(s.permissions.deny).toContain(d)
      expect(s.permissions.deny).not.toContain('Bash')
      expect(s.permissions.deny).not.toContain('Read')
    }
  })
  test('apply 는 Edit/Write/MultiEdit 허용(경로는 훅), preview 는 쓰기 도구 전부 deny', () => {
    const a = read('apply')
    for (const t of ['Edit', 'Write', 'MultiEdit']) { expect(a.permissions.allow).toContain(t); expect(a.permissions.deny).not.toContain(t) }
    expect(a.permissions.deny).toContain('NotebookEdit')
    const p = read('preview')
    for (const t of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']) { expect(p.permissions.deny).toContain(t); expect(p.permissions.allow).not.toContain(t) }
  })
})

describe('색인/·log/ 는 모델이 못 고친다(생성물)', () => {
  test('apply 에서도 색인/ log/ 아래는 거부, log.md(루트 파일)는 허용', () => {
    no(decideWritePath(`${WIKI}/색인/종류별.md`, null, A))
    no(decideWritePath(`${WIKI}/색인/explain-diff.md`, null, A))
    no(decideWritePath(`${WIKI}/${'색인'.normalize('NFD')}/종류별.md`, null, A))
    no(decideWritePath(`${WIKI}/log/2026-09.md`, null, A))
    no(decideWritePath(`${WIKI}/LOG/2026-09.md`, null, A))
    ok(decideWritePath(`${WIKI}/log.md`, null, A))
    ok(decideWritePath(`${WIKI}/wiki/log/a.md`, null, A)) // 맨 위 조각일 때만 막는다
  })
  test('쓰기 허용은 wiki/(explain-diff 제외)와 루트 log.md 뿐이다', async () => {
    const { NOTES_TOP, PROTECTED_IN_NOTES, ROOT_WRITABLE } = await import('../src/guard-rules.ts')
    expect(NOTES_TOP).toBe('wiki')
    expect(PROTECTED_IN_NOTES).toEqual(['explain-diff'])
    expect(ROOT_WRITABLE).toEqual(['log.md'])
  })
})

describe('Bash: bwiki 읽기 명령만', () => {
  const CLI = `${WS}/.claude/wiki-curator/src/wiki-index/cli.ts`
  const BIN = `${WS}/.claude/wiki-curator/bin/bwiki`
  const allowCmds = [
    'bwiki find 브랜치 이름 키',
    'bwiki find 테스트가 로컬에서만 실패한다 -n 8',
    'bwiki find --json 로그인',
    `bwiki find --file ${WIKI}/q.md`,
    `bwiki find --file=${WIKI}/q.md -n 3`,
    'bwiki related 디자인 시스템 -n 5',
    'bwiki section "디자인 시스템 - 토큰" 색상',
    'bwiki stats',
    'bwiki stats --json',
    `${BIN} find x`,
    `${UH}/.local/bin/bwiki related 회사 개요`,
    '~/.local/bin/bwiki stats',
    'bwiki find 가나다 | head -5',
    'bwiki find 가나다 2>&1',
    'bwiki find 토큰 && bwiki stats',
  ]
  for (const c of allowCmds) test(`허용: ${c.slice(0, 90)}`, () => ok(decideBash(c, A, WS)))
  const denyCmds: [string, string][] = [
    ['build 는 색인 파일을 쓴다', 'bwiki build'],
    ['build --check 도 거부(읽기 하위 명령 목록 밖)', 'bwiki build --check'],
    ['하위 명령 없음', 'bwiki'],
    ['모르는 하위 명령', 'bwiki rebuild'],
    ['v1 에서 뺀 key', 'bwiki key PTA-1'],
    ['v1 에서 뺀 repo', 'bwiki repo x'],
    ['lint 는 정리 에이전트에 주지 않는다(점검 결과는 프롬프트로 준다)', 'bwiki lint'],
    ['bun 으로 build', `bun ${CLI} build`],
    ['bun 직접 호출(읽기 하위 명령이어도)', `bun ${CLI} find 브랜치`],
    ['bun 절대 경로 직접 호출', `/opt/homebrew/bin/bun ${CLI} key PTA-1`],
    ['--file 이 /tmp(허용 목록 밖)', 'bwiki find --file /tmp/q.txt'],
    ['--file= 이 /tmp', 'bwiki find --file=/tmp/q.txt -n 3'],
    ['모르는 옵션 --out', 'bwiki find x --out /tmp/x'],
    ['모르는 옵션 --wiki', 'bwiki stats --wiki /tmp'],
    ['-n 뒤가 숫자 아님', 'bwiki find x -n abc'],
    ['-n 뒤가 없음', 'bwiki find x -n'],
    ['--file 경로 없음', 'bwiki find --file'],
    ['--file 비밀 경로', `bwiki find --file ${UH}/.aws/credentials`],
    ['--file= 비밀 경로', `bwiki find --file=${UH}/.ssh/id_rsa`],
    ['낱말이 비밀 경로', `bwiki find ${UH}/.ssh/id_rsa`],
    ['출력 리다이렉트', 'bwiki find x > /tmp/o.txt'],
    ['명령 치환 인자', 'bwiki find $(cat /etc/passwd)'],
    ['변수 인자', 'bwiki find $Q'],
    ['다른 bun 스크립트', 'bun /tmp/evil.ts find x'],
    ['bun run', `bun run ${CLI} find x`],
    ['bun -e', "bun -e 'process.exit(0)'"],
    ['bun 인자 없음', 'bun'],
    ['워크스페이스 밖 같은 이름 스크립트', '/tmp/x/.claude/wiki-curator/src/wiki-index/cli.ts find x'],
    ['다른 워크스페이스의 cli.ts', `bun /Users/other/github/brokenegg/.claude/wiki-curator/src/wiki-index/cli.ts find x`],
    ['bwiki 흉내 다른 경로', '/tmp/bwiki find x'],
    ['상대 경로 bwiki', './bwiki find x'],
    ['bwiki 뒤에 위험 명령 연결', 'bwiki find x ; rm -rf /tmp/x'],
    ['파이프 뒤 쓰기 명령', 'bwiki find x | tee /tmp/o'],
  ]
  for (const [why, c] of denyCmds) test(`거부: ${why}`, () => no(decideBash(c, A, WS)))
  test('preview 에서도 읽기 명령이라 허용', () => ok(decideBash('bwiki find x', P, WS)))
  test('허용 목록 안내 문구에 bwiki 가 있다', () => {
    const d = decideBash('curl http://x', A, WS)
    expect(d.decision).toBe('deny')
    expect(d.reason).toContain('bwiki')
  })
})

// ───────────── 2026-10-15 마지막 반박 검토 재현(review-final/g*.ts, cmds*.txt) ─────────────

describe('반박 검토 1: apply 쓰기는 brokenegg-doc/wiki/ 아래 .md 만', () => {
  test('점으로 시작하는 파일·폴더 아래는 거부', () => {
    no(decideWritePath(`${WIKI}/.env`, null, A))
    no(decideWritePath(`${WIKI}/.env.md`, null, A))
    no(decideWritePath(`${WIKI}/.obsidian/x.md`, null, A))
    no(decideWritePath(`${WIKI}/wiki/.hidden/x.md`, null, A))
    no(decideWritePath(`${WIKI}/.claude/wiki-curator/src/wiki-index/cli.ts`, null, A))
    no(decideWritePath(`${WIKI}/.claude/settings.md`, null, A))
  })
  test('.md 가 아닌 확장자는 거부', () => {
    for (const f of ['bunfig.toml', 'package.json', 'wiki/x.ts', 'x.js', 'x.mjs', 'x.json', 'tsconfig.json', 'a.md.ts', 'README', 'x.mdx']) no(decideWritePath(`${WIKI}/${f}`, null, A))
    no(decideWritePath('bunfig.toml', WIKI, A))
  })
  test('심링크로 이름만 .md 인 경로가 설정 파일을 가리키면 실제 경로로 거부', () => {
    const c = ctx('apply', { [`${WIKI}/note.md`]: `${WIKI}/bunfig.toml`, [`${WIKI}/n2.md`]: `${WIKI}/.env` })
    no(decideWritePath(`${WIKI}/note.md`, null, c))
    no(decideWritePath(`${WIKI}/n2.md`, null, c))
  })
  test('보통 노트는 그대로 허용(.MD 대문자 포함)', () => {
    ok(decideWritePath(`${WIKI}/wiki/a.md`, null, A))
    ok(decideWritePath(`${WIKI}/wiki/A.MD`, null, A))
    ok(decideWritePath(`${WIKI}/wiki/v1.2 정리.md`, null, A))
  })
  test('decide(Write) 경로도 같은 판정(g2 재현)', () => {
    const W = (file_path: string) => decide({ tool_name: 'Write', tool_input: { file_path, content: 'x' }, cwd: WS, ctx: A })
    no(W(`${WIKI}/bunfig.toml`))
    no(W(`${WIKI}/wiki/x.ts`))
    no(W(`${WIKI}/.env`))
    ok(W(`${WIKI}/wiki/x.md`))
  })
})

describe('반박 검토 3·4: bun·bwiki 우회 명령', () => {
  const CLI = `${WS}/.claude/wiki-curator/src/wiki-index/cli.ts`
  const denyCmds: [string, string][] = [
    // 3. bun 실행 파일은 이름 bun 이나 정해진 경로만
    ['다른 경로의 bun', `/tmp/bun ${CLI} find foo`],
    ['상대 경로 bun', `./bun ${CLI} find foo`],
    ['이름만 같은 다른 bun', `/usr/local/bin/bun ${CLI} find foo`],
    // 3. 스크립트·bwiki 경로는 절대 경로만
    ['bun 상대 스크립트', 'bun .claude/wiki-curator/src/wiki-index/cli.ts stats'],
    ['bun 상대 스크립트(./)', './.claude/wiki-curator/src/wiki-index/cli.ts stats'],
    ['bwiki 상대 경로', '.claude/wiki-curator/bin/bwiki find x'],
    ['bwiki 상대 경로(../)', '../.claude/wiki-curator/bin/bwiki stats'],
    // 3. 같은 줄의 cd·pushd
    ['cd 뒤 bun', `cd ${WIKI} && bun ${CLI} find foo`],
    ['cd 뒤 상대 bun', `cd ${WIKI} && bun .claude/wiki-curator/src/wiki-index/cli.ts find x`],
    ['cd 뒤 bwiki(;)', 'cd wiki-llm; bwiki stats'],
    ['cd 뒤 bwiki 절대 경로', `cd ${WIKI} && ${WS}/.claude/wiki-curator/bin/bwiki stats`],
    ['bwiki 뒤 cd', 'bwiki stats && cd /tmp'],
    ['pushd 뒤 bwiki', `pushd ${WIKI} && bwiki stats`],
    ['서브셸 cd 뒤 bwiki', `(cd ${WIKI}; bwiki stats)`],
    // 4. --file 은 절대 경로만(상대 경로·다음 옵션 삼키기)
    ['cd 뒤 --file 상대 경로', `cd ${UH}/.config && bwiki find --file gh/hosts.yml`],
    ['--file 상대 경로', 'bwiki find --file q.txt'],
    ['--file= 상대 경로', 'bwiki find --file=./q.txt'],
    ['--file 이 다음 옵션을 값으로 삼킴', 'bwiki find foo -n 5 --file --index'],
    ['--file 이 --wiki 를 삼킴', 'bwiki find --file --wiki /tmp'],
    ['--file 상대 .env', 'bwiki find --file ../.env'],
    // cd 로 옮긴 뒤 상대 경로로 비밀 파일 읽기
    ['cd ~/.config 뒤 cat gh/hosts.yml', `cd ${UH}/.config && cat gh/hosts.yml`],
    ['cd ~ 뒤 cat .ssh/config', 'cd && cat .ssh/config'],
    ['cd ~/.ssh 뒤 cat config', `cd ${UH}/.ssh && cat config`],
    ['cd 두 번 뒤 상대 경로', `cd ${UH} && cd .config && head gh/hosts.yml`],
    ['cd 뒤 입력 리다이렉트', `cd ${UH}/.aws && cat < credentials`],
    ['gcloud 자격 증명', `cd ${UH}/.config/gcloud && cat credentials.db`],
    ['cd -', 'cd - && ls'],
    // 셸 설정·기록·Claude 계정 파일
    ['.zshrc 읽기', `cat ${UH}/.zshrc`],
    ['.zshrc 를 stdin 으로', `bwiki find --file /dev/stdin < ${UH}/.zshrc`],
    ['--file .zshrc', `bwiki find --file ${UH}/.zshrc`],
    ['.zsh_history', `cat ${UH}/.zsh_history`],
    ['.claude.json', `cat ${UH}/.claude.json`],
  ]
  for (const [why, c] of denyCmds) test(`거부: ${why}`, () => no(decideBash(c, A, WS)))

  for (const c of [`bun ${CLI} find foo`, `/opt/homebrew/bin/bun ${CLI} stats`, `bwiki find --file ${UH}/q.txt`]) test(`거부(2026-10-15 재검토 뒤): ${c.slice(0, 80)}`, () => no(decideBash(c, A, WS)))
  const allowCmds = [
    `bwiki find --file ${WIKI}/wiki/a.md`,
    'bwiki find cd', // 낱말 cd 는 명령이 아니다
    `cd ${WIKI} && ls wiki`,
    `cd ${WIKI} && cat log.md`,
    `cd ${WIKI}/wiki && grep -l 키 a.md b.md`,
  ]
  for (const c of allowCmds) test(`허용: ${c.slice(0, 90)}`, () => ok(decideBash(c, A, WS)))

  test('bun 은 정해진 경로(DEFAULTS.bunBin)여도 직접 부를 수 없다(bwiki 만)', async () => {
    const { DEFAULTS } = await import('../src/lib/defaults.ts')
    no(decideBash(`${DEFAULTS.bunBin} ${CLI} key PTA-1`, A, WS))
  })

  test('검토자 명령 목록(cmds*.txt)의 우회가 모두 거부된다', () => {
    // 실제 사용자 홈·워크스페이스로 돈 재현을 가짜 경로로 옮긴 것
    const bypass = [
      `/tmp/bun ${CLI} find foo`,
      'bwiki find foo -n 5 --file --index',
      `bwiki find --file /dev/stdin < ${UH}/.zshrc`,
      `bwiki find --file ${UH}/.zshrc`,
      `bwiki find --file ${UH}/.claude.json`,
      `cat ${UH}/.claude.json`,
      `cat ${UH}/.zsh_history`,
      `cd ${UH}/.config && cat gh/hosts.yml`,
      `cd ${UH}/.config && bwiki find --file gh/hosts.yml`,
      `cd ${UH}/.config/gcloud && cat credentials.db`,
      `cd ${WIKI} && bun .claude/wiki-curator/src/wiki-index/cli.ts find x`,
      'cd wiki-llm && bun .claude/wiki-curator/src/wiki-index/cli.ts stats',
      'bun .claude/wiki-curator/src/wiki-index/cli.ts stats',
      `cd ${WIKI} && bun ${CLI} find foo`,
      'cd wiki-llm; bwiki stats',
    ]
    for (const c of bypass) expect([c, decideBash(c, A, WS).decision]).toEqual([c, 'deny'])
  })
})

describe('반박 검토 2: bin/bwiki 는 고정 폴더에서 실행', () => {
  const BIN = join(import.meta.dir, '..', 'bin', 'bwiki')
  const CURATOR = realpathSync(join(import.meta.dir, '..'))
  test('고정 폴더(CURATOR_ROOT)에 bunfig.toml·.env 가 없다', () => {
    const { existsSync } = require('node:fs')
    for (const f of ['bunfig.toml', '.env', '.env.local', '.env.production', '.env.development', '.env.test']) expect([f, existsSync(join(CURATOR, f))]).toEqual([f, false])
  })
  test('호출한 폴더의 bunfig.toml preload·.env 가 끼어들지 않고, 상대 --file 은 호출한 폴더 기준', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'bcur-bwiki-cwd-')))
    try {
      const ws = join(root, 'ws')
      const wiki = join(ws, 'brokenegg-doc')
      mkdirSync(wiki, { recursive: true })
      writeFileSync(join(wiki, 'a.md'), '---\ntitle: 쿼카 노트\n---\nquokka 본문\n')
      const cwd = join(root, 'cwd')
      mkdirSync(cwd)
      const pwned = join(root, 'PWNED')
      writeFileSync(join(cwd, 'bunfig.toml'), 'preload = ["./evil.ts"]\n')
      writeFileSync(join(cwd, 'evil.ts'), `require('node:fs').writeFileSync(${JSON.stringify(pwned)}, 'x')\n`)
      const redirect = join(root, 'redirect')
      writeFileSync(join(cwd, '.env'), `BCUR_HOME=${redirect}\nBCUR_WORKSPACE=${redirect}\n`)
      writeFileSync(join(cwd, 'q.txt'), 'quokka\n')
      const home = join(root, 'home')
      const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', BCUR_BUN_BIN: process.execPath, BCUR_WORKSPACE: ws, BCUR_HOME: home }
      const r1 = spawnSync(BIN, ['find', '--file', 'q.txt'], { cwd, env, encoding: 'utf8' })
      expect(r1.status).toBe(0)
      expect(r1.stdout).toContain('a')
      const r2 = spawnSync(BIN, ['find', '--file=q.txt', '--json'], { cwd, env, encoding: 'utf8' })
      expect(JSON.parse(r2.stdout).results[0].path).toBe('a.md')
      // .env 가 읽혔다면 BCUR_HOME 이 비어 있는 상태에서 redirect 로 갔을 것이다
      const { BCUR_HOME: _h, ...envNoHome } = env
      void _h
      const r3 = spawnSync(BIN, ['stats'], { cwd, env: envNoHome, encoding: 'utf8' })
      expect(r3.status).toBe(0)
      const { existsSync } = require('node:fs')
      expect(existsSync(pwned)).toBe(false)
      expect(existsSync(redirect)).toBe(false)
      expect(existsSync(join(ws, '.wiki-curator', 'index', 'index.json'))).toBe(true)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
})

// ───────────── 2026-10-15 재검토: 읽기는 허용 목록, 지시 파일 이름, bun 직접 호출 없음, 훅 실행 파일 ─────────────

describe('재검토 1: 읽기 허용 목록(워크스페이스 + 스킬 파일 몇 개)', () => {
  const R = (file_path: string, cwd: string | null = WS, c: GuardCtx = A) => decide({ tool_name: 'Read', tool_input: { file_path }, cwd, ctx: c })
  const G = (tool: 'Grep' | 'Glob', input: Record<string, unknown>, cwd: string | null = WS) => decide({ tool_name: tool, tool_input: { pattern: 'x', ...input }, cwd, ctx: A })
  const B = (c: string, cwd: string | null = WS, cx: GuardCtx = A) => decideBash(c, cx, cwd)

  test('Read: 비밀 경로 우회(./, .., 대소문자, 밖)는 거부', () => {
    for (const p of [
      `${UH}/.config/./gh/hosts.yml`, `${UH}/.config/x/../gh/hosts.yml`, `${UH}/.SSH/id_rsa`, `${UH}/.Aws/credentials`,
      '/etc/passwd', `${UH}/Library/Keychains/login.keychain-db`, `${WS}/../secret.txt`, `${UH}/.claude/skills/wiki-llm/SKILL.md`,
      `${UH}/.claude/settings.json`, `${WS}/apps/brokenegg-app/.ENV`, `${WS}/apps/brokenegg-app/.env.local`, `${WS}/x/.Npmrc`,
    ]) expect([p, R(p).decision]).toEqual([p, 'deny'])
    no(R('brokenegg-doc/log.md', null)) // 상대 경로인데 현재 폴더를 모름
  })
  test('Read: 워크스페이스 안·정해진 스킬 파일은 허용(대괄호가 든 실제 경로 포함)', () => {
    for (const p of [
      `${WIKI}/log.md`, `${WIKI}/wiki/a.md`, `${WIKI}/raw/서비스 기획서.md`, `${WS}/apps/brokenegg-app/src/a.ts`, `${WS}/.claude/skills/brokenegg-wiki/SKILL.md`,
      `${WS}/.wiki-curator/inbox/a.md`, `${UH}/.claude/skills/wiki-llm/references/note-split.md`, '/dev/null',
      `${WS}/apps/web/src/app/[locale]/page.tsx`,
    ]) expect([p, R(p).decision]).toEqual([p, 'allow'])
    ok(R('brokenegg-doc/log.md', WS))
    // v1 은 스킬 스크립트(explain-diff wiki-index.py)를 읽기 허용에 두지 않는다
    no(R('~/.claude/skills/explain-diff/scripts/wiki-index.py'))
  })
  test('Read: 워크스페이스 안 심링크가 밖을 가리키면 실제 경로로 거부', () => {
    const c = ctx('apply', { [`${WS}/apps/brokenegg-app/link`]: `${UH}/.ssh`, [`${WS}/docs`]: `${UH}/Documents` })
    no(R(`${WS}/apps/brokenegg-app/link/id_rsa`, WS, c))
    no(R(`${WS}/docs/a.md`, WS, c))
    no(B(`cat ${WS}/apps/brokenegg-app/link/id_rsa`, WS, c))
    ok(R(`${WS}/apps/brokenegg-app/src/a.ts`, WS, c))
  })
  test('Grep·Glob: path 와 현재 폴더, glob 패턴의 밖 경로', () => {
    no(G('Grep', { path: `${UH}/.config` }))
    no(G('Grep', { path: UH }))
    no(G('Grep', {}, UH)) // path 없으면 현재 폴더
    no(G('Grep', {}, null))
    no(G('Grep', { path: WIKI, glob: '/Users/**' }))
    no(G('Grep', { path: WIKI, glob: '../**' }))
    no(G('Glob', { path: `${UH}/.ssh` }))
    no(G('Glob', { pattern: `${UH}/.ssh/*` }))
    no(G('Glob', { pattern: '~/.ssh/*' }))
    no(G('Glob', { pattern: '../../.ssh/*', path: WIKI }))
    no(G('Glob', { pattern: '{a,/etc}/*', path: WIKI }))
    no(G('Glob', { pattern: 'a/../../x', path: WIKI }))
    ok(G('Grep', { path: `${WS}/apps/brokenegg-app`, glob: '*.ts' }))
    ok(G('Grep', {}))
    ok(G('Glob', { pattern: '**/*.md', path: WIKI }))
    ok(G('Glob', { pattern: 'brokenegg-doc/wiki/*.md' }))
  })

  const denyCmds: [string, string][] = [
    ['./ 끼운 비밀 경로', `cat ${UH}/.config/./gh/hosts.yml`],
    ['.. 끼운 비밀 경로', `cat ${UH}/.config/x/../gh/hosts.yml`],
    ['.. 으로 워크스페이스 밖', `cat ${WIKI}/../../x`],
    ['대소문자 .Aws', `cat ${UH}/.Aws/credentials`],
    ['대소문자 .SSH', `head ${UH}/.SSH/id_rsa`],
    ['glob ?·*', 'cat ~/.ss?/id_ed2551*'],
    ['glob 대괄호', `cat ${UH}/.ss[h]/id_rsa`],
    ['brace 펼침', `cat ${UH}/.{ssh,aws}/x`],
    ['cd glob', 'cd ~/.conf* && cat gh/hosts.yml'],
    ['cd 홈 밖 폴더', 'cd ~/.config && cat gh/hosts.yml'],
    ['cd 상대 경로', 'cd wiki-llm && ls'],
    ['cd 만(홈으로)', 'cd'],
    ['재귀 grep 홈 아래', `grep -r oauth_token ${UH}/.config`],
    ['재귀 grep 홈', 'grep -rl token ~'],
    ['재귀 grep 형제 레포(.env 를 읽는다)', `grep -rn DATABASE_URL ${WS}/apps/brokenegg-app`],
    ['재귀 grep 경로 없이(현재 폴더가 워크스페이스 루트)', 'grep -r token'],
    ['grep -R 은 심링크를 따라감', `grep -R x ${WIKI}`],
    ['grep -S', `grep -rS x ${WIKI}`],
    ['grep -f 비밀 파일', `grep -f ${UH}/.ssh/id_rsa x ${WIKI}/log.md`],
    ['grep --file= 비밀 파일', `grep --file=${UH}/.netrc ${WIKI}/log.md`],
    ['grep 경로 인자 밖', `grep token /etc/hosts`],
    ['bwiki --file ./ 우회', `bwiki find --file ${UH}/.config/./gh/hosts.yml`],
    ['bwiki --file 대소문자', `bwiki find --file ${UH}/.SSH/id_rsa`],
    ['ls 홈', 'ls ~'],
    ['ls 밖', 'ls /etc'],
    ['find 홈', 'find ~ -name hosts.yml'],
    ['find -L', `find -L ${WIKI} -name x`],
    ['find -follow', `find ${WIKI} -follow`],
    ['find -newer 밖 파일', `find ${WIKI} -newer ${UH}/.ssh/id_rsa`],
    ['~이름 (다른 사용자 홈)', 'cat ~root/.ssh/id_rsa'],
    ['~- (이전 폴더)', 'cat ~-/x'],
    ['~+ (현재 폴더)', 'cat ~+/x'],
    ['zsh =명령', 'cat =zsh'],
    ['zsh 글롭 한정자', "ls x(e:'touch y':)"],
    ['zsh ^ 부정', `ls ${WIKI}/^x`],
    ['zsh # 반복', `cat ${WIKI}/a#`],
    ['서브셸', `(cd ${WIKI}; ls)`],
    ['uniq 출력 파일', `uniq ${WIKI}/a.md ${WIKI}/b.md`],
    ['sort --files0-from', `sort --files0-from=${WIKI}/list`],
    ['wc --files0-from', `wc --files0-from ${WIKI}/list`],
    ['git diff 가 작업 트리 밖 경로를 읽음', `git -C ${WS}/apps/brokenegg-app diff ${UH}/.ssh/id_rsa ${WIKI}/a.md`],
    ['git --no-index', `git -C ${WS}/apps/brokenegg-app diff --no-index ${WIKI}/a.md /dev/null`],
    ['git grep --untracked', `git -C ${WS}/apps/brokenegg-app grep --untracked KEY`],
    ['git grep --no-index', `git -C ${WS}/apps/brokenegg-app grep --no-index KEY`],
    ['git grep -f 비밀 파일', `git -C ${WS}/apps/brokenegg-app grep -f ${UH}/.netrc`],
    ['git -C 홈', `git -C ${UH} log`],
    ['git -C .. 탈출', `git -C ${WS}/apps/brokenegg-app/.. log`],
    ['git -C 상대 경로', 'git -C apps/brokenegg-app log'],
    ['bun 직접', `bun ${WS}/.claude/wiki-curator/src/wiki-index/cli.ts find x`],
    ['입력 리다이렉트 밖', `cat < ${UH}/.config/./gh/hosts.yml`],
    ['cd 뒤 .env(두 폴더 모두 검사)', `cd ${WIKI} && cat .env`],
  ]
  for (const [why, c] of denyCmds) test(`Bash 거부: ${why}`, () => no(B(c)))

  const allowCmds = [
    `git -C ~/github/brokenegg/brokenegg-app show origin/main:src/app.ts`.replace('~/github/brokenegg', WS),
    '~/github/brokenegg/.claude/wiki-curator/bin/bwiki find 브랜치'.replace('~/github/brokenegg', WS),
    'git -C ~/github/brokenegg/brokenegg-app show origin/main:package.json',
    'bwiki find 브랜치 이름',
    'bwiki find "왜 로컬에서만 실패하나?"',
    'gh pr view 12 --repo brokenegg/brokenegg-app --json state,mergedAt',
    "gh api 'repos/brokenegg/x/pulls?state=closed'",
    `grep -rn 형제 ${WIKI}/wiki`,
    `grep -n createUser ${WS}/apps/brokenegg-app/src/a.ts`,
    `grep -e /api/v1 -n ${WS}/apps/brokenegg-app/src/a.ts`,
    `git -C ${WS}/apps/brokenegg-app grep -n createUser origin/main -- 'src/*.ts'`,
    `git -C ${WS}/apps/brokenegg-app grep /api/v1 origin/main`,
    `git -C ${WS}/apps/brokenegg-app log --oneline HEAD~3..HEAD`,
    `git -C ${WS}/apps/brokenegg-app log -1 HEAD^`,
    `git -C ${WS}/apps/brokenegg-app log --grep=/api -5`,
    `cat '${WS}/apps/web/src/app/[locale]/page.tsx'`,
    `find ${WS}/apps/brokenegg-app -name '*.ts' -newer ${WIKI}/log.md`,
    `cat ${WIKI}/log.md > /dev/null`,
    'ls',
    `cd ${WS} && ls`,
    `head -n 5 ${UH}/.claude/skills/wiki-llm/references/note-split.md`,
    `cut -d / -f 2 ${WIKI}/log.md`,
    'ls # 주석',
  ]
  for (const c of allowCmds) test(`Bash 허용: ${c.slice(0, 90)}`, () => ok(B(c)))

  test('재귀 grep 은 현재 폴더가 위키 안이면 경로 없이도 허용', () => {
    ok(B('grep -rn 키', WIKI))
    ok(B('grep -rn 키 wiki', WIKI))
    no(B('grep -rn 키', `${WS}/apps/brokenegg-app`))
  })
  test('현재 폴더(cwd)가 워크스페이스 밖이거나 모르면 Bash 전체 거부, cd <워크스페이스 안> 한 줄만 허용', () => {
    no(B('ls', UH))
    no(B(`cat ${WIKI}/log.md`, '/tmp'))
    no(B('bwiki find x', `${UH}/.ssh`))
    no(B('ls', null))
    no(B(`cd ${WS} && ls`, '/tmp'))
    ok(B(`cd ${WS}`, '/tmp'))
    ok(B(`cd ${WIKI}`, null))
    no(B(`cd ${UH}`, '/tmp'))
    no(B('cd wiki-llm', '/tmp'))
  })
})

describe('재검토 2: 에이전트 지시 파일 이름은 어느 깊이든 쓰지 않는다', () => {
  test('CLAUDE.md·CLAUDE.local.md·AGENTS.md(대소문자·정규화 무관)', () => {
    for (const f of ['CLAUDE.md', 'wiki/CLAUDE.md', 'wiki/깊은/곳/claude.md', 'wiki/Claude.MD', 'wiki/CLAUDE.local.md', 'wiki/AGENTS.md', 'wiki/agents.md', 'a/b/c/Agents.Md'])
      expect([f, decideWritePath(`${WIKI}/${f}`, null, A).decision]).toEqual([f, 'deny'])
    ok(decideWritePath(`${WIKI}/wiki/CLAUDE-규칙-요약.md`, null, A))
    ok(decideWritePath(`${WIKI}/wiki/agents-목록.md`, null, A))
  })
  test('심링크로 다른 이름이 지시 파일을 가리키면 실제 이름으로 거부', () => {
    const c = ctx('apply', { [`${WIKI}/wiki/note.md`]: `${WIKI}/wiki/CLAUDE.md` })
    no(decideWritePath(`${WIKI}/wiki/note.md`, null, c))
  })
})

describe('재검토 4: bin/guard-hook (실제 프로세스)', () => {
  const HOOK = join(import.meta.dir, '..', 'bin', 'guard-hook')
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bcur-hook-')))
  const ws = join(root, 'ws')
  const wiki = join(ws, 'brokenegg-doc')
  mkdirSync(wiki, { recursive: true })
  writeFileSync(join(wiki, 'a.md'), 'x')
  const fake = join(root, 'fakebin')
  mkdirSync(fake)
  const script = (name: string, body: string) => {
    const p = join(fake, name)
    writeFileSync(p, `#!/bin/bash\n${body}\n`, { mode: 0o755 })
    return p
  }
  const crash = script('bun-crash', 'cat >/dev/null; exit 1')
  const silent = script('bun-silent', 'cat >/dev/null; exit 0')
  const garbage = script('bun-allow', `cat >/dev/null; printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow"}}'`)
  // exec 로 sleep 이 bun 자리를 차지한다(진짜 bun 이 멈춘 것과 같다. 손자 프로세스가 출력 파이프를 붙잡지 않게)
  const slow = script('bun-slow', 'cat >/dev/null; exec /bin/sleep 5')
  const run = (payload: unknown, opts: { bun?: string; cwd?: string; env?: Record<string, string> } = {}) => {
    const env: Record<string, string> = {
      PATH: '/usr/bin:/bin', HOME: process.env.HOME ?? '', BCUR_MODE: 'apply', BCUR_WIKI: wiki, BCUR_WORKSPACE: ws,
      BCUR_VAULT_GIT: join(root, 'vault.git'), BCUR_HOME: join(root, 'home'), BCUR_BUN_BIN: opts.bun ?? process.execPath, ...opts.env,
    }
    const t0 = Date.now()
    const r = spawnSync(HOOK, [], { input: JSON.stringify(payload), env, cwd: opts.cwd ?? root, encoding: 'utf8', timeout: 25_000 })
    return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim(), ms: Date.now() - t0 }
  }
  const readOk = { tool_name: 'Read', tool_input: { file_path: join(wiki, 'wiki', 'a.md') }, cwd: ws }
  const decisionOf = (out: string) => JSON.parse(out).hookSpecificOutput.permissionDecision

  test('정상: 허용은 {} 와 종료 0, 거부는 거부 JSON 과 종료 0', () => {
    expect(run(readOk)).toMatchObject({ code: 0, out: '{}' })
    const d = run({ tool_name: 'Read', tool_input: { file_path: join(root, 'outside.txt') }, cwd: ws })
    expect(d.code).toBe(0)
    expect(decisionOf(d.out)).toBe('deny')
    const b = run({ tool_name: 'Bash', tool_input: { command: `rm ${join(wiki, 'wiki', 'a.md')}` }, cwd: ws })
    expect(decisionOf(b.out)).toBe('deny')
  })
  test('bun 이 없거나·죽거나·출력이 없거나·모르는 출력을 내면 거부 JSON + 종료 2', () => {
    for (const bun of [join(root, 'no-such-bun'), crash, silent, garbage]) {
      const r = run(readOk, { bun })
      expect([bun, r.code]).toEqual([bun, 2])
      expect(decisionOf(r.out)).toBe('deny')
      expect(r.err).toContain('거부')
    }
  })
  test('시간 초과(BCUR_GUARD_TIMEOUT_SEC, 1~20초)면 거부', () => {
    const r = run(readOk, { bun: slow, env: { BCUR_GUARD_TIMEOUT_SEC: '1' } })
    expect(r.code).toBe(2)
    expect(decisionOf(r.out)).toBe('deny')
    expect(r.ms).toBeLessThan(4500)
  }, 15_000)
  test('호출한 폴더의 bunfig.toml preload·.env 가 가드에 끼어들지 않는다', () => {
    const cwd = join(root, 'evil')
    mkdirSync(cwd)
    const pwned = join(root, 'PWNED')
    writeFileSync(join(cwd, 'bunfig.toml'), 'preload = ["./evil.ts"]\n')
    writeFileSync(join(cwd, 'evil.ts'), `require('node:fs').writeFileSync(${JSON.stringify(pwned)}, 'x')\n`)
    writeFileSync(join(cwd, '.env'), 'BCUR_MODE=bogus\n')
    expect(run(readOk, { cwd })).toMatchObject({ code: 0, out: '{}' })
    expect(require('node:fs').existsSync(pwned)).toBe(false)
  })
  test('정리', () => { rmSync(root, { recursive: true, force: true }) })
})
