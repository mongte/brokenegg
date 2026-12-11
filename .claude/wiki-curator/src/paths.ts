// 경로 정본. 값은 호출 시점의 env 로 계산한다(테스트가 env 를 바꾸므로 모듈 상수로 캐시하지 않는다).
// 기본 경로·PATH 는 lib/defaults.ts 에 있다.
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DEFAULTS, DEFAULT_PATH } from './lib/defaults.ts'

export { DEFAULT_PATH }

/** 이 폴더(`<워크스페이스>/.claude/wiki-curator`) */
export const CURATOR_ROOT = resolve(import.meta.dir, '..')

export interface PathOverrides {
  workspace?: string
  home?: string
  configFile?: string
  claudeBin?: string
  bunBin?: string
}

export interface WcPaths {
  workspace: string
  /** 위키 작업 트리 = Obsidian 보관함 루트(brokenegg-doc/). 노트는 그 아래 wiki/ */
  wiki: string
  /** 코드·설정 폴더(.claude/wiki-curator) */
  root: string
  configFile: string
  settingsFile: (mode: 'preview' | 'apply') => string
  schemaFile: string
  cliTs: string
  guardTs: string
  /** 런타임 폴더(.wiki-curator, git 아님) */
  home: string
  vaultGit: string
  inbox: string
  processed: string
  reports: string
  logs: string
  curatorLog: string
  guardLog: string
  launchdOut: string
  launchdErr: string
  stateFile: string
  lockDir: string
  lockPid: string
  daemonPid: string
  claudePid: string
  claudeBin: string
  bunBin: string
}

function envOf(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const v = env[name]
  return v && v.trim() !== '' ? v : undefined
}

export function resolvePaths(o: PathOverrides = {}, env: NodeJS.ProcessEnv = process.env): WcPaths {
  const workspace = resolve(o.workspace ?? envOf(env, 'BCUR_WORKSPACE') ?? DEFAULTS.workspace)
  const home = resolve(o.home ?? envOf(env, 'BCUR_HOME') ?? join(workspace, '.wiki-curator'))
  const root = CURATOR_ROOT
  return {
    workspace,
    wiki: join(workspace, 'brokenegg-doc'),
    root,
    configFile: resolve(o.configFile ?? envOf(env, 'BCUR_CONFIG') ?? join(root, 'config.json')),
    settingsFile: (mode) => join(root, 'settings', `${mode}.json`),
    schemaFile: join(root, 'schemas', 'result.json'),
    cliTs: join(root, 'src', 'cli.ts'),
    guardTs: join(root, 'src', 'guard.ts'),
    home,
    vaultGit: join(home, 'vault.git'),
    inbox: join(home, 'inbox'),
    processed: join(home, 'processed'),
    reports: join(home, 'reports'),
    logs: join(home, 'logs'),
    curatorLog: join(home, 'logs', 'curator.log'),
    guardLog: join(home, 'logs', 'guard.log'),
    launchdOut: join(home, 'logs', 'launchd.out'),
    launchdErr: join(home, 'logs', 'launchd.err'),
    stateFile: join(home, 'state.json'),
    lockDir: join(home, 'lock'),
    lockPid: join(home, 'lock', 'pid'),
    daemonPid: join(home, 'daemon.pid'),
    claudePid: join(home, 'claude.pid'),
    claudeBin: o.claudeBin ?? envOf(env, 'BCUR_CLAUDE_BIN') ?? DEFAULTS.claudeBin,
    bunBin: o.bunBin ?? envOf(env, 'BCUR_BUN_BIN') ?? DEFAULTS.bunBin,
  }
}

export const userHome = (): string => homedir()
