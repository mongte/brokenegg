// 무시되는 경로(.obsidian/)가 실제로 있는 위키에서 정리 커밋이 실패하지 않는지(2026-10-16 apply 첫 사이클 실패 재현).
import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { commitCurated, git, initVault } from '../src/vault.ts'

describe('정리 커밋과 무시 경로', () => {
  test('.obsidian/ 이 있어도 정리 커밋이 되고, .obsidian 은 담지 않는다', () => {
    const root = mkdtempSync(join(tmpdir(), 'wc-ignored-'))
    const wiki = join(root, 'wiki-llm')
    mkdirSync(join(wiki, '.obsidian'), { recursive: true })
    mkdirSync(join(wiki, '결정'), { recursive: true })
    writeFileSync(join(wiki, '.obsidian', 'app.json'), '{}')
    writeFileSync(join(wiki, '결정', 'a.md'), '---\ntitle: a\n---\n본문\n')
    const p = { vaultGit: join(root, 'vault.git'), wiki }
    initVault(p)
    writeFileSync(join(wiki, '결정', 'a.md'), '---\ntitle: a\nsummary: "고침"\n---\n본문\n')
    writeFileSync(join(wiki, '.obsidian', 'app.json'), '{"x":1}')
    const r = commitCurated(p, '시험', '본문')
    expect(r).toBeDefined()
    expect(r!.paths).toEqual(['결정/a.md'])
    const tracked = git(p, ['ls-files']).stdout
    expect(tracked).not.toContain('.obsidian')
  })
})
