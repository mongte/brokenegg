import 'server-only';
import { AwsClient } from 'aws4fetch';
import {
  parseListObjectsContents,
  type R2ObjectMeta,
} from './r2-list-parse';

export type { R2ObjectMeta } from './r2-list-parse';

/**
 * Cloudflare R2 (S3 호환) presigned PUT URL 생성 — 서버 전용.
 * 브라우저가 이 URL 로 직접 PUT → 대용량 파일도 Vercel 함수 본문 한도(4.5MB)를 우회.
 * 키 규약: `<id>/<file>` (godot-assets/upload-r2.mjs · Worker 와 동일).
 */
export function hasR2Env(): boolean {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY
  );
}

export function r2Bucket(): string {
  return process.env.R2_BUCKET ?? 'brokenegg-godot';
}

function r2Endpoint(): string {
  const fromEnv = process.env.R2_ENDPOINT?.replace(/\/$/, '');
  if (fromEnv) return fromEnv;
  return `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
}

function r2Client(): AwsClient {
  return new AwsClient({
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
    service: 's3',
    region: 'auto',
  });
}

function r2ObjectUrl(key: string): string {
  return `${r2Endpoint()}/${r2Bucket()}/${key.split('/').map(encodeURIComponent).join('/')}`;
}

/** key 에 대한 presigned PUT URL. 기본 10분 유효. */
export async function presignR2Put(key: string, expiresSeconds = 600): Promise<string> {
  const signed = await r2Client().sign(`${r2ObjectUrl(key)}?X-Amz-Expires=${expiresSeconds}`, {
    method: 'PUT',
    aws: { signQuery: true },
  });
  return signed.url;
}

function parseXmlTag(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) out.push(m[1]);
  return out;
}

/**
 * 버킷 객체 목록 (S3 ListObjectsV2). 페이지네이션 따라가며 maxObjects 까지.
 * 키 규약 전제 없음 — 호출 측에서 groupStoreObjects 로 나눈다.
 */
export async function listR2Objects(options?: {
  prefix?: string;
  maxObjects?: number;
  pageSize?: number;
}): Promise<R2ObjectMeta[]> {
  if (!hasR2Env()) {
    throw new Error('R2 env is not configured');
  }

  const maxObjects = options?.maxObjects ?? 2000;
  const pageSize = Math.min(options?.pageSize ?? 1000, 1000);
  const client = r2Client();
  const base = `${r2Endpoint()}/${r2Bucket()}`;
  const collected: R2ObjectMeta[] = [];
  let continuation: string | undefined;

  do {
    const params = new URLSearchParams({
      'list-type': '2',
      'max-keys': String(pageSize),
    });
    if (options?.prefix) params.set('prefix', options.prefix);
    if (continuation) params.set('continuation-token', continuation);

    const res = await client.fetch(`${base}?${params.toString()}`, { method: 'GET' });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`R2 ListObjectsV2 failed: HTTP ${res.status} ${body.slice(0, 200)}`);
    }
    const xml = await res.text();
    collected.push(...parseListObjectsContents(xml));

    const truncated = parseXmlTag(xml, 'IsTruncated')[0]?.toLowerCase() === 'true';
    continuation = truncated ? parseXmlTag(xml, 'NextContinuationToken')[0] : undefined;
    if (collected.length >= maxObjects) break;
  } while (continuation);

  return collected.slice(0, maxObjects);
}

/**
 * key 삭제 — 서버에서 직접 실행. 실제로 존재해서 지워졌으면 true.
 * (S3 DELETE 는 없는 키도 204 라 HEAD 로 존재를 먼저 확인한다.)
 */
export async function deleteR2Object(key: string): Promise<boolean> {
  const client = r2Client();
  const url = r2ObjectUrl(key);
  const head = await client.fetch(url, { method: 'HEAD' });
  if (head.status === 404) return false;
  const res = await client.fetch(url, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) {
    throw new Error(`R2 DELETE ${key} failed: HTTP ${res.status}`);
  }
  return true;
}
