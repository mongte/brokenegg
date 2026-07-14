import 'server-only';
import { AwsClient } from 'aws4fetch';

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
