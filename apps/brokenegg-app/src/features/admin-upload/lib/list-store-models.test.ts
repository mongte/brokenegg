/**
 * listStoreModels — auth / R2 가드 + 실제 group 경로 통합 (deps 주입).
 * 실행: npx tsx --test src/features/admin-upload/lib/*.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { listStoreModels } from './list-store-models';

describe('listStoreModels', () => {
  it('denies unauthenticated callers without listing objects', async () => {
    let listed = false;
    const result = await listStoreModels({
      getUser: async () => null,
      hasR2: () => true,
      listObjects: async () => {
        listed = true;
        return [{ key: 'poim/a.js' }];
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.r2, true);
    assert.equal(result.models.length, 0);
    assert.equal(result.shared.length, 0);
    assert.match(result.error ?? '', /세션|로그인/);
    assert.equal(listed, false);
  });

  it('returns r2-unavailable empty result without throwing when env missing', async () => {
    let listed = false;
    const result = await listStoreModels({
      getUser: async () => ({ id: 'admin-1' }),
      hasR2: () => false,
      listObjects: async () => {
        listed = true;
        return [];
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.r2, false);
    assert.equal(result.models.length, 0);
    assert.equal(result.shared.length, 0);
    assert.match(result.error ?? '', /R2/);
    assert.equal(listed, false);
  });

  it('returns grouped shared + models on success via real groupStoreObjects path', async () => {
    const result = await listStoreModels({
      getUser: async () => ({ id: 'admin-1' }),
      hasR2: () => true,
      listObjects: async () => [
        { key: '_shared/viewer.js', size: 1 },
        { key: 'poim/poim_scene.zip', size: 9 },
        { key: 'poim/viewer_function.js', size: 2 },
      ],
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.r2, true);
    assert.equal(result.shared.length, 1);
    assert.equal(result.shared[0].name, 'viewer.js');
    assert.equal(result.models.length, 1);
    assert.equal(result.models[0].id, 'poim');
    assert.equal(result.models[0].files.length, 2);
    assert.equal(result.models[0].totalSize, 11);
  });

  it('maps list failures to ok:false without throw', async () => {
    const result = await listStoreModels({
      getUser: async () => ({ id: 'admin-1' }),
      hasR2: () => true,
      listObjects: async () => {
        throw new Error('network down');
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.r2, true);
    assert.equal(result.models.length, 0);
    assert.match(result.error ?? '', /불러오지|실패/);
  });
});
