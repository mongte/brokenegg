// launchd 등록. 라벨 com.brokenegg.wiki-curator, KeepAlive(상주), RunAtLoad.
// pinta 의 wcur(sh.pinta.wiki-curator)와 라벨이 달라 한 맥에서 함께 돌 수 있다.
// PATH/HOME 은 lib/defaults.ts 의 DEFAULT_PATH 를 쓴다.
import { spawnSync } from 'node:child_process'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { ensureDir } from './lib/fsx.ts'
import { DEFAULT_PATH, type WcPaths } from './paths.ts'

export const LABEL = 'com.brokenegg.wiki-curator'

export function plistPath(): string {
  return join(homedir(), 'Library/LaunchAgents', `${LABEL}.plist`)
}
const uid = (): number => (process.getuid ? process.getuid() : userInfo().uid)
export const domainTarget = (): string => `gui/${uid()}`
export const serviceTarget = (): string => `${domainTarget()}/${LABEL}`

const x = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

export interface PlistOpts {
  bun: string
  cliTs: string
  workspace: string
  stdoutPath: string
  stderrPath: string
  homeDir?: string
  path?: string
  extraEnv?: Record<string, string>
}

/** plist XML 생성(순수) */
export function buildPlist(o: PlistOpts): string {
  const env: Record<string, string> = { PATH: o.path ?? DEFAULT_PATH, HOME: o.homeDir ?? homedir(), ...(o.extraEnv ?? {}) }
  const envXml = Object.entries(env).map(([k, v]) => `      <key>${x(k)}</key>\n      <string>${x(v)}</string>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>Label</key>
    <string>${LABEL}</string>
    <key>ProgramArguments</key>
    <array>
      <string>${x(o.bun)}</string>
      <string>${x(o.cliTs)}</string>
      <string>watch</string>
    </array>
    <key>WorkingDirectory</key>
    <string>${x(o.workspace)}</string>
    <key>KeepAlive</key>
    <true/>
    <key>RunAtLoad</key>
    <true/>
    <key>ThrottleInterval</key>
    <integer>30</integer>
    <key>StandardOutPath</key>
    <string>${x(o.stdoutPath)}</string>
    <key>StandardErrorPath</key>
    <string>${x(o.stderrPath)}</string>
    <key>EnvironmentVariables</key>
    <dict>
${envXml}
    </dict>
  </dict>
</plist>
`
}

/** 설치 시점의 BCUR_* 덮어쓰기를 데몬에도 넘긴다 */
function bcurOverrides(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of ['BCUR_WORKSPACE', 'BCUR_HOME', 'BCUR_CONFIG', 'BCUR_CLAUDE_BIN', 'BCUR_BUN_BIN']) {
    const v = process.env[k]
    if (v) out[k] = v
  }
  return out
}

export function plistFor(p: WcPaths): string {
  return buildPlist({ bun: p.bunBin, cliTs: p.cliTs, workspace: p.workspace, stdoutPath: p.launchdOut, stderrPath: p.launchdErr, extraEnv: bcurOverrides() })
}

function launchctl(args: string[]): { code: number; out: string } {
  const r = spawnSync('/bin/launchctl', args, { encoding: 'utf8', timeout: 30_000 })
  return { code: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }
}

export function launchdInfo(): { loaded: boolean; pid?: number } {
  const r = launchctl(['print', serviceTarget()])
  if (r.code !== 0) return { loaded: false }
  const m = /\bpid = (\d+)/.exec(r.out)
  return { loaded: true, pid: m ? Number(m[1]) : undefined }
}

/** plist 작성 → bootout(있으면) → bootstrap */
export function installLaunchd(p: WcPaths): { plist: string; messages: string[] } {
  ensureDir(p.logs)
  ensureDir(p.inbox)
  const plist = plistPath()
  ensureDir(dirname(plist))
  writeFileSync(plist, plistFor(p))
  const messages = [`plist 작성: ${plist}`]
  if (launchdInfo().loaded) {
    const b = launchctl(['bootout', serviceTarget()])
    messages.push(`기존 등록 해제(bootout): exit ${b.code}${b.out ? ` ${b.out}` : ''}`)
  }
  const r = launchctl(['bootstrap', domainTarget(), plist])
  if (r.code !== 0) throw new Error(`launchctl bootstrap 실패(exit ${r.code}): ${r.out}`)
  messages.push(`등록(bootstrap): ${serviceTarget()}`)
  return { plist, messages }
}

export function uninstallLaunchd(): { messages: string[] } {
  const messages: string[] = []
  if (launchdInfo().loaded) {
    const b = launchctl(['bootout', serviceTarget()])
    messages.push(`등록 해제(bootout): exit ${b.code}${b.out ? ` ${b.out}` : ''}`)
  } else messages.push('등록되어 있지 않다')
  const plist = plistPath()
  if (existsSync(plist)) {
    rmSync(plist)
    messages.push(`plist 삭제: ${plist}`)
  }
  return { messages }
}
