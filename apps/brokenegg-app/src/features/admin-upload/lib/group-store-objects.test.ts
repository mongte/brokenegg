/**
 * groupStoreObjects — 실제 shipped 정규화 경로 단위 테스트 (node:test).
 * 실행: npx tsx --test src/features/admin-upload/lib/*.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { groupStoreObjects } from './group-store-objects';

describe('groupStoreObjects', () => {
  it('returns empty lists for empty input', () => {
    const result = groupStoreObjects([]);
    assert.deepEqual(result.shared, []);
    assert.deepEqual(result.models, []);
  });

  it('groups _shared keys under common/shared', () => {
    const result = groupStoreObjects([
      { key: '_shared/viewer.js', size: 100, lastModified: '2026-01-01T00:00:00.000Z' },
      { key: '_shared/viewer.wasm', size: 200 },
      { key: '_shared/viewer.wasm.br', size: 50 },
    ]);
    assert.equal(result.models.length, 0);
    assert.equal(result.shared.length, 3);
    assert.deepEqual(
      result.shared.map((f) => f.name),
      ['viewer.js', 'viewer.wasm', 'viewer.wasm.br']
    );
    assert.equal(result.shared[0].key, '_shared/viewer.js');
    assert.equal(result.shared[0].size, 100);
  });

  it('groups non-_shared top-level prefixes as individual models', () => {
    const result = groupStoreObjects([
      { key: 'poim/viewer.js', size: 10 },
      { key: 'poim/poim_scene.zip', size: 999 },
      { key: 'foo/bar.wasm', size: 1 },
      { key: 'foo/viewer_function.js', size: 2 },
    ]);
    assert.equal(result.shared.length, 0);
    assert.equal(result.models.length, 2);
    assert.equal(result.models[0].id, 'foo');
    assert.equal(result.models[1].id, 'poim');
    assert.equal(result.models[1].files.length, 2);
    assert.equal(result.models[1].totalSize, 1009);
    assert.ok(result.models[1].files.some((f) => f.name === 'poim_scene.zip'));
  });

  it('handles mixed shared + model prefixes', () => {
    const result = groupStoreObjects([
      { key: '_shared/viewer.js', size: 5 },
      { key: 'poim/viewer.js', size: 10 },
      { key: 'poim/poim_scene.zip', size: 100 },
      { key: 'alpha/scene.zip', size: 3 },
    ]);
    assert.equal(result.shared.length, 1);
    assert.equal(result.shared[0].name, 'viewer.js');
    assert.deepEqual(
      result.models.map((m) => m.id),
      ['alpha', 'poim']
    );
  });

  it('skips folder markers, empty keys, and orphan top-level files', () => {
    const result = groupStoreObjects([
      { key: '' },
      { key: 'poim/' },
      { key: 'orphan.js', size: 1 },
      { key: '_shared/' },
      { key: 'ok/file.js', size: 2 },
    ]);
    assert.equal(result.shared.length, 0);
    assert.equal(result.models.length, 1);
    assert.equal(result.models[0].id, 'ok');
    assert.equal(result.models[0].files[0].name, 'file.js');
  });
});
