// 기본 경로와 PATH(pinta pipeline/src/paths.ts 의 DEFAULTS·DEFAULT_PATH 를 brokenegg 값으로)
import { homedir } from 'node:os'
import { join } from 'node:path'

const HOME = homedir()

export const DEFAULTS = {
  workspace: join(HOME, 'github/brokenegg'),
  claudeBin: join(HOME, '.local/bin/claude'),
  ghBin: '/opt/homebrew/bin/gh',
  bunBin: '/opt/homebrew/bin/bun',
}

// launchd 와 모델 프로세스가 공통으로 쓰는 PATH
export const DEFAULT_PATH = [
  join(HOME, '.local/bin'),
  '/opt/homebrew/bin',
  join(HOME, '.local/share/fnm/aliases/default/bin'),
  join(HOME, '.cargo/bin'),
  '/usr/local/bin',
  '/usr/bin',
  '/bin',
  '/usr/sbin',
  '/sbin',
].join(':')
