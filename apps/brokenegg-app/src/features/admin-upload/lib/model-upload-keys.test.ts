/**
 * 개별 모델 id → R2 키 / zip 이름 규약 (shipped pure helpers).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildModelObjectKey,
  planModelUploadKeys,
  sanitizeModelId,
  storedNameForModelFile,
} from './model-upload-keys';

describe('sanitizeModelId', () => {
  it('slugifies unsafe characters and lowercases', () => {
    assert.equal(sanitizeModelId('My Model!'), 'my-model');
    assert.equal(sanitizeModelId('  Foo_Bar  '), 'foo-bar');
  });
});

describe('storedNameForModelFile / buildModelObjectKey', () => {
  it('renames zip to <id>_scene.zip under sanitized id prefix', () => {
    const id = sanitizeModelId('My Model!');
    assert.equal(id, 'my-model');
    assert.equal(storedNameForModelFile('scene.zip', id), 'my-model_scene.zip');
    assert.equal(buildModelObjectKey(id, 'scene.zip'), 'my-model/my-model_scene.zip');
  });

  it('preserves non-zip names under <id>/', () => {
    const id = 'poim';
    assert.equal(storedNameForModelFile('viewer.js', id), 'viewer.js');
    assert.equal(buildModelObjectKey(id, 'viewer.js'), 'poim/viewer.js');
    assert.equal(buildModelObjectKey(id, 'viewer_function.js'), 'poim/viewer_function.js');
  });
});

describe('planModelUploadKeys', () => {
  it('plans keys for mixed zip + engine files (fixture My Model!)', () => {
    const { id, plans } = planModelUploadKeys('My Model!', [
      'scene.zip',
      'viewer.js',
    ]);
    assert.equal(id, 'my-model');
    assert.equal(plans.length, 2);
    assert.equal(plans[0].name, 'scene.zip');
    assert.equal(plans[0].key, 'my-model/my-model_scene.zip');
    assert.equal(plans[0].storedName, 'my-model_scene.zip');
    assert.equal(plans[1].name, 'viewer.js');
    assert.equal(plans[1].key, 'my-model/viewer.js');
  });

  it('returns empty plans for empty id or files', () => {
    assert.deepEqual(planModelUploadKeys('', ['a.js']).plans, []);
    assert.deepEqual(planModelUploadKeys('ok', []).plans, []);
  });
});
