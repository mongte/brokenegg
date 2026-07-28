/**
 * 개별 모델 presign 가드 (auth / R2 / happy path) — shipped core + injected deps.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { presignModelUploads } from './presign-model-uploads';

describe('presignModelUploads', () => {
  it('denies unauthenticated callers with no upload list', async () => {
    let signed = 0;
    const result = await presignModelUploads('poim', ['viewer.js'], {
      getUser: async () => null,
      hasR2: () => true,
      presignPut: async () => {
        signed += 1;
        return 'https://signed.example/put';
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.r2, true);
    assert.equal(result.uploads, undefined);
    assert.match(result.error ?? '', /세션|로그인/);
    assert.equal(signed, 0);
  });

  it('returns r2:false skip-style result without throw when R2 env off', async () => {
    let signed = 0;
    const result = await presignModelUploads('poim', ['viewer.js'], {
      getUser: async () => ({ id: 'admin-1' }),
      hasR2: () => false,
      presignPut: async () => {
        signed += 1;
        return 'https://signed.example/put';
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.r2, false);
    assert.equal(result.uploads, undefined);
    assert.match(result.error ?? '', /R2/);
    assert.equal(signed, 0);
  });

  it('happy path: returns keys for each file via real planModelUploadKeys', async () => {
    const keys: string[] = [];
    const result = await presignModelUploads(
      'My Model!',
      ['scene.zip', 'viewer.js'],
      {
        getUser: async () => ({ id: 'admin-1' }),
        hasR2: () => true,
        presignPut: async (key) => {
          keys.push(key);
          return `https://r2.example/${key}?sig=1`;
        },
      }
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.r2, true);
    assert.equal(result.uploads.length, 2);
    assert.equal(result.uploads[0].key, 'my-model/my-model_scene.zip');
    assert.equal(result.uploads[1].key, 'my-model/viewer.js');
    assert.equal(result.uploads[0].name, 'scene.zip');
    assert.ok(result.uploads[0].url.includes('my-model/my-model_scene.zip'));
    assert.deepEqual(keys, [
      'my-model/my-model_scene.zip',
      'my-model/viewer.js',
    ]);
  });
});
