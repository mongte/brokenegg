/**
 * R2 무료 티어 스토리지 한도 대비 사용량 뷰 모델 (순수).
 * Cloudflare R2 free tier: 10 GB-month storage (official pricing).
 * 목록 합산은 기존 ListObjects maxObjects 와 동일한 근사(페이지 truncation 가능).
 */

/** R2 free-tier storage allowance used as the dashboard limit baseline. */
export const R2_FREE_TIER_STORAGE_BYTES = 10 * 1024 * 1024 * 1024; // 10 GiB

export interface SizedObject {
  size?: number;
}

export interface R2StorageUsageView {
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  /** used / limit, not clamped (may be > 1 if over free tier). */
  ratio: number;
  /** 0..1 for progress-bar fill width. */
  ratioClamped: number;
  overLimit: boolean;
  usedLabel: string;
  limitLabel: string;
  remainingLabel: string;
  percentLabel: string;
}

/** Sum object sizes; missing size counts as 0. */
export function sumObjectSizes(objects: readonly SizedObject[]): number {
  let total = 0;
  for (const o of objects) {
    const n = o.size;
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) total += n;
  }
  return total;
}

/**
 * Human-readable binary bytes (KiB/MiB/GiB) — dashboard labels.
 */
export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Build display model for free-tier capacity graph.
 * @param usedBytes total listed object bytes
 * @param limitBytes defaults to {@link R2_FREE_TIER_STORAGE_BYTES}
 */
export function buildR2StorageUsage(
  usedBytes: number,
  limitBytes: number = R2_FREE_TIER_STORAGE_BYTES
): R2StorageUsageView {
  const used = Number.isFinite(usedBytes) && usedBytes > 0 ? usedBytes : 0;
  const limit =
    Number.isFinite(limitBytes) && limitBytes > 0
      ? limitBytes
      : R2_FREE_TIER_STORAGE_BYTES;
  const ratio = used / limit;
  const ratioClamped = Math.min(1, Math.max(0, ratio));
  const remainingBytes = Math.max(0, limit - used);
  const overLimit = used > limit;
  const percent = ratio * 100;
  const percentLabel =
    percent >= 10 || percent === 0
      ? `${percent.toFixed(1)}%`
      : `${percent.toFixed(2)}%`;

  return {
    usedBytes: used,
    limitBytes: limit,
    remainingBytes,
    ratio,
    ratioClamped,
    overLimit,
    usedLabel: formatStorageBytes(used),
    limitLabel: formatStorageBytes(limit),
    remainingLabel: formatStorageBytes(remainingBytes),
    percentLabel,
  };
}

/**
 * Sum shared files + model totals from a successful store listing shape.
 */
export function sumListingBytes(listing: {
  shared: readonly SizedObject[];
  models: readonly { totalSize: number }[];
}): number {
  const shared = sumObjectSizes(listing.shared);
  const models = listing.models.reduce(
    (s, m) => s + (Number.isFinite(m.totalSize) ? m.totalSize : 0),
    0
  );
  return shared + models;
}
