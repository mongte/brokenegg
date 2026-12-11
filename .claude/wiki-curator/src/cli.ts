#!/usr/bin/env bun
// bcur — 브로큰에그 위키(brokenegg-doc) 정리 상주 시스템 CLI.
//   init | install [--print] | uninstall | status | run-once [--lint] | mode preview|apply | watch(내부용: launchd 가 부른다)
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ensureDir } from './lib/fsx.ts'
import { pidAlive } from './lib/pidalive.ts'
import { loadConfig, setMode } from './config.ts'
import { indexFileOf, readStoredIndex, runCycle } from './cycle.ts'
import { installLaunchd, launchdInfo, plistFor, plistPath, uninstallLaunchd } from './launchd.ts'
import { readLockPid } from './lock.ts'
import { fileLogger } from './log.ts'
import { resolvePaths } from './paths.ts'
import { pendingProposals, scanProposals } from './proposals.ts'
import { loadState, saveState } from './state.ts'
import { head, hasCommits, initVault, shortHash, statusEntries, vaultExists } from './vault.ts'
import { readStatus, statusFileOf } from './status.ts'
import { startDaemon } from './watch.ts'

const USAGE = `사용: bcur <명령>
  init                 vault git 을 만들고 기준선 커밋을 한다(멱등)
  install [--print]    launchd 에 등록한다(--print: 등록 없이 plist 만 출력)
  uninstall            launchd 등록을 해제하고 plist 를 지운다
  status               데몬·모드·마지막 사이클·대기 중 제안
  run-once [--lint]    감시 없이 사이클 한 번(다음 시도 제한을 무시한다. --lint: lint 포함)
  mode preview|apply   모드를 바꾼다(config.json)
  watch                감시 데몬(launchd 가 부른다. 직접 돌리면 앞에서 실행된다)`

function fmt(iso: string | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('ko-KR', { hour12: false })
}

/** `bcur status` 의 색인 한 줄: 노트 수, 만든 시각, 깨진 링크 수 */
export function indexStatusLine(file: string): string {
  const idx = readStoredIndex(file)
  if (!idx) return `찾기 색인: 없음(${file}). 다음 사이클 끝에 만든다`
  const broken = Object.values(idx.notes).reduce((a, n) => a + n.brokenLinks.length, 0)
  return `찾기 색인: 노트 ${idx.noteCount}개, 만든 시각 ${fmt(idx.builtAt)}, 깨진 링크 ${broken}개`
}

/** `bcur status` 의 심장 박동 한 줄: 상태 표시줄이 보는 것과 같은 파일 */
export function heartbeatStatusLine(p: Parameters<typeof readStatus>[0], nowMs: number = Date.now()): string {
  const s = readStatus(p)
  if (!s) return '심장 박동: 없음(데몬이 한 번도 안 떴거나 uninstall 로 지웠다)'
  const age = Math.round((nowMs - Date.parse(s.heartbeatAt)) / 1000)
  const state = s.stoppedAt ? '정상 종료함' : age > 120 ? '멈춤(2분 넘게 박동 없음)' : '살아 있음'
  return `심장 박동: ${state} — 마지막 ${Number.isFinite(age) ? `${age}초 전` : s.heartbeatAt}, pid ${s.pid}, 연속 실패 ${s.consecutiveFailures}회`
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv
  const p = resolvePaths()
  const out = (s: string) => console.log(s)

  switch (cmd) {
    case 'init': {
      ensureDir(p.home)
      for (const d of [p.inbox, p.processed, p.reports, p.logs]) ensureDir(d)
      const r = initVault(p)
      const st = loadState(p.stateFile)
      if (!st.lastCuratedCommit) { st.lastCuratedCommit = head(p); saveState(p.stateFile, st) }
      out(`${r.created ? 'vault git 생성' : 'vault git 이미 있음'}: ${p.vaultGit}`)
      out(`기준선 커밋: ${shortHash(r.commit)} — ${r.message}`)
      out(`런타임 폴더: ${p.home}`)
      return 0
    }
    case 'install': {
      if (rest.includes('--print')) { out(plistFor(p)); return 0 }
      if (!vaultExists(p) || !hasCommits(p)) { out('vault git 이 없다. 먼저 `bcur init` 을 실행한다'); return 1 }
      const r = installLaunchd(p)
      for (const m of r.messages) out(m)
      out('상태 확인: bcur status')
      return 0
    }
    case 'uninstall': {
      for (const m of uninstallLaunchd().messages) out(m)
      // 박동 파일을 남기면 상태 표시줄이 꺼진 뒤에도 빨간 "멈춤"을 계속 보여 준다
      try { rmSync(statusFileOf(p), { force: true }) } catch { /* 무시 */ }
      return 0
    }
    case 'mode': {
      const m = rest[0]
      if (m !== 'preview' && m !== 'apply') { out('사용: bcur mode preview|apply'); return 1 }
      setMode(p.configFile, m)
      out(`모드를 ${m} 로 바꿨다(${p.configFile}). 데몬은 다음 사이클부터 적용한다.`)
      return 0
    }
    case 'run-once': {
      const cfg = loadConfig(p.configFile)
      const log = fileLogger(p.curatorLog, (l) => out(l))
      const r = await runCycle({ paths: p, cfg, force: true, forceLint: rest.includes('--lint'), log })
      out(`결과: ${r.status} — ${r.detail}`)
      if (r.report) out(`보고서: ${r.report}`)
      return r.status === 'failed' ? 1 : 0
    }
    case 'watch': {
      const h = startDaemon(p)
      const quit = () => { h.stop(); process.exit(0) }
      process.on('SIGTERM', quit)
      process.on('SIGINT', quit)
      await new Promise(() => {}) // 상주
      return 0
    }
    case 'status': {
      const cfg = loadConfig(p.configFile)
      const st = loadState(p.stateFile)
      const info = launchdInfo()
      const dpid = readLockPid(p.daemonPid)
      const alive = dpid !== undefined && pidAlive(dpid)
      out(`데몬: ${alive ? `실행 중(pid ${dpid})` : '멈춰 있음'} / launchd ${info.loaded ? `등록됨${info.pid ? `(pid ${info.pid})` : ''}` : '등록 안 됨'}${existsSync(plistPath()) ? '' : ' (plist 없음)'}`)
      out(`모드: ${cfg.mode}  (조용한 시간 ${cfg.quietSec}초, 최대 대기 ${cfg.maxWaitSec}초, 모델 ${cfg.model}/${cfg.effort}, 시간 상한 ${cfg.timeoutMin}분)`)
      if (vaultExists(p) && hasCommits(p)) {
        const dirty = statusEntries(p).length
        out(`vault: HEAD ${shortHash(head(p))}, 마지막으로 본 커밋 ${shortHash(st.lastCuratedCommit)}, 수집 안 된 변경 ${dirty}개`)
      } else out('vault: 없음(bcur init 필요)')
      const lc = st.lastCycle
      out(lc ? `마지막 사이클: ${fmt(lc.at)} ${lc.outcome} (${lc.mode}) ${lc.detail}` : '마지막 사이클: 없음')
      let lastReport = lc?.report
      if (!lastReport && existsSync(p.reports)) {
        const names = readdirSync(p.reports).filter((n) => n.endsWith('.md')).sort()
        if (names.length) lastReport = join(p.reports, names[names.length - 1]!)
      }
      out(`마지막 보고서: ${lastReport ?? '-'}`)
      out(`마지막 lint: ${fmt(st.lastLintAt)}`)
      out(indexStatusLine(indexFileOf(p)))
      out(heartbeatStatusLine(p))
      if (st.nextAttemptAt) out(`다음 시도 제한: ${fmt(st.nextAttemptAt)} (연속 실패 ${st.failures}회)`)
      const pend = pendingProposals(scanProposals(p), st, cfg.mode)
      out(`대기 중 제안: ${pend.length}개 (inbox ${p.inbox})`)
      return 0
    }
    default:
      out(USAGE)
      return cmd ? 1 : 0
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(`오류: ${(e as Error).message}`); process.exit(1) })
}
