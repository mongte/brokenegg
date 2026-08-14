/**
 * R2 free-tier storage usage pure helpers — free 10 GiB baseline + graph ratios.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  R2_FREE_TIER_STORAGE_BYTES,
  buildR2StorageUsage,
  formatStorageBytes,
  sumListingBytes,
  sumObjectSizes,
} from './r2-storage-usage';

describe('R2_FREE_TIER_STORAGE_BYTES', () => {
  it('is exactly 10 GiB (10 * 1024^3)', () => {
    assert.equal(R2_FREE_TIER_STORAGE_BYTES, 10 * 1024 * 1024 * 1024);
  });
});

describe('sumObjectSizes', () => {
  it('sums known sizes and treats missing as 0', () => {
    const objects = [
      { size: 100 },
      { size: 250 },
      {},
      { size: undefined },
      { size: -5 },
    ];
    const expected = 100 + 250;
    assert.equal(sumObjectSizes(objects), expected);
  });

  it('empty list → 0', () => {
    assert.equal(sumObjectSizes([]), 0);
  });
});

describe('sumListingBytes', () => {
  it('adds shared file sizes and model totalSize', () => {
    const shared = [{ size: 1_000 }, { size: 2_000 }];
    const models = [{ totalSize: 3_000 }, { totalSize: 4_000 }];
    const expected =
      sumObjectSizes(shared) + models.reduce((s, m) => s + m.totalSize, 0);
    assert.equal(sumListingBytes({ shared, models }), expected);
    assert.equal(sumListingBytes({ shared, models }), 10_000);
  });
});

describe('buildR2StorageUsage', () => {
  it('empty bucket → 0% fill, full remaining', () => {
    const view = buildR2StorageUsage(0);
    assert.equal(view.usedBytes, 0);
    assert.equal(view.limitBytes, R2_FREE_TIER_STORAGE_BYTES);
    assert.equal(view.remainingBytes, R2_FREE_TIER_STORAGE_BYTES);
    assert.equal(view.ratio, 0);
    assert.equal(view.ratioClamped, 0);
    assert.equal(view.overLimit, false);
    assert.match(view.usedLabel, /0 B|0\.0/);
    assert.equal(view.limitLabel, formatStorageBytes(R2_FREE_TIER_STORAGE_BYTES));
  });

  it('partial use: ratio = used / free-tier limit (not hardcoded percent)', () => {
    const used = 2.5 * 1024 * 1024 * 1024; // 2.5 GiB
    const view = buildR2StorageUsage(used);
    const expectedRatio = used / R2_FREE_TIER_STORAGE_BYTES;
    assert.equal(view.usedBytes, used);
    assert.equal(view.ratio, expectedRatio);
    assert.equal(view.ratioClamped, expectedRatio);
    assert.equal(view.remainingBytes, R2_FREE_TIER_STORAGE_BYTES - used);
    assert.equal(view.overLimit, false);
    // graph fill fraction must match pure ratio
    assert.ok(Math.abs(view.ratioClamped - expectedRatio) < 1e-12);
  });

  it('exactly at 10 GiB free cap → ratio 1, remaining 0', () => {
    const used = R2_FREE_TIER_STORAGE_BYTES;
    const view = buildR2StorageUsage(used);
    assert.equal(view.ratio, 1);
    assert.equal(view.ratioClamped, 1);
    assert.equal(view.remainingBytes, 0);
    assert.equal(view.overLimit, false);
  });

  it('over free-tier: ratio > 1, ratioClamped capped at 1 for graph fill', () => {
    const used = 12 * 1024 * 1024 * 1024; // 12 GiB
    const view = buildR2StorageUsage(used);
    const expectedRatio = used / R2_FREE_TIER_STORAGE_BYTES;
    assert.equal(view.ratio, expectedRatio);
    assert.ok(view.ratio > 1);
    assert.equal(view.ratioClamped, 1);
    assert.equal(view.overLimit, true);
    assert.equal(view.remainingBytes, 0);
  });

  it('accepts custom limit for tests without changing free-tier constant', () => {
    const used = 50;
    const limit = 200;
    const view = buildR2StorageUsage(used, limit);
    assert.equal(view.ratio, used / limit);
    assert.equal(view.ratioClamped, used / limit);
    assert.equal(view.limitBytes, limit);
  });
});

describe('formatStorageBytes', () => {
  it('formats 10 GiB free tier as GB label', () => {
    const label = formatStorageBytes(R2_FREE_TIER_STORAGE_BYTES);
    assert.match(label, /10(\.00)? GB/);
  });
});
