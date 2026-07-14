'use server';

import { getAdminUser } from '@/features/admin-auth/model/session';
import { deleteR2Object, hasR2Env, presignR2Put } from '@/shared/api/r2';
import { SHARED_ALLOWED_FILES } from './shared-files';

export interface PresignedUpload {
  /** 사용자가 고른 원본 파일명 (클라이언트가 이 파일을 PUT). */
  name: string;
  /** R2 저장 키 `<id>/<storedName>`. */
  key: string;
  /** presigned PUT URL. */
  url: string;
}

export interface PresignResult {
  ok: boolean;
  /** R2 환경변수 설정 여부. false 면 업로드는 건너뛰고 URL·QR 만 생성. */
  r2: boolean;
  uploads?: PresignedUpload[];
  error?: string;
}

/** id 정규화(서버 방어) — URL/키에 안전한 문자만. */
function sanitizeId(id: string): string {
  return id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

/** 업로드 시 R2 에 저장될 파일명. zip 은 뷰어 id 로 `<id>_scene.zip` 강제. */
function storedNameFor(fileName: string, id: string): string {
  if (fileName.toLowerCase().endsWith('.zip')) return `${id}_scene.zip`;
  return fileName;
}

/**
 * 어드민이 고른 파일들에 대한 R2 presigned PUT URL 을 발급한다.
 * - Supabase 세션으로 권한 확인.
 * - R2 미설정 시 ok:false, r2:false → 클라이언트는 업로드 생략하고 URL·QR 만 생성.
 * 키 규약: `<id>/<storedName>` (zip → `<id>_scene.zip`).
 */
export async function presignUploadsAction(
  rawId: string,
  fileNames: string[]
): Promise<PresignResult> {
  const user = await getAdminUser();
  if (!user) return { ok: false, r2: hasR2Env(), error: '세션이 만료되었습니다. 다시 로그인하세요.' };

  const id = sanitizeId(rawId);
  if (!id) return { ok: false, r2: hasR2Env(), error: '뷰어 ID 가 비어 있습니다.' };
  if (fileNames.length === 0) return { ok: false, r2: hasR2Env(), error: '파일이 없습니다.' };

  if (!hasR2Env()) {
    return {
      ok: false,
      r2: false,
      error: 'R2 환경변수가 설정되지 않아 업로드를 건너뜁니다 (URL·QR 만 생성).',
    };
  }

  try {
    const uploads = await Promise.all(
      fileNames.map(async (name) => {
        const key = `${id}/${storedNameFor(name, id)}`;
        const url = await presignR2Put(key);
        return { name, key, url };
      })
    );
    return { ok: true, r2: true, uploads };
  } catch (e) {
    console.error('[admin-upload] presign failed:', e);
    return { ok: false, r2: true, error: 'presigned URL 생성에 실패했습니다.' };
  }
}

/**
 * 공통 엔진 파일들의 R2 presigned PUT URL 발급. 키 규약: `_shared/<file>`.
 * 화이트리스트 밖 파일명은 전체 거절(공유 폴더 오염 방지).
 */
export async function presignSharedUploadsAction(fileNames: string[]): Promise<PresignResult> {
  const user = await getAdminUser();
  if (!user) return { ok: false, r2: hasR2Env(), error: '세션이 만료되었습니다. 다시 로그인하세요.' };

  if (fileNames.length === 0) return { ok: false, r2: hasR2Env(), error: '파일이 없습니다.' };

  const allowed = new Set<string>(SHARED_ALLOWED_FILES);
  const rejected = fileNames.filter((n) => !allowed.has(n));
  if (rejected.length > 0) {
    return {
      ok: false,
      r2: hasR2Env(),
      error: `공통 업로드는 ${SHARED_ALLOWED_FILES.join(', ')} 만 허용됩니다 — 허용 안 됨: ${rejected.join(', ')}`,
    };
  }

  if (!hasR2Env()) {
    return { ok: false, r2: false, error: 'R2 환경변수가 설정되지 않아 업로드할 수 없습니다.' };
  }

  try {
    const uploads = await Promise.all(
      fileNames.map(async (name) => {
        const key = `_shared/${name}`;
        const url = await presignR2Put(key);
        return { name, key, url };
      })
    );
    return { ok: true, r2: true, uploads };
  } catch (e) {
    console.error('[admin-upload] shared presign failed:', e);
    return { ok: false, r2: true, error: 'presigned URL 생성에 실패했습니다.' };
  }
}

/**
 * 개별 모델 업로드 후 stale 변형본 정리.
 * Worker 는 `<id>/<file>.br` 를 무압축본보다 우선 서빙하므로, 스크립트(upload-r2.mjs)로
 * 올렸던 옛 .br 이 남아 있으면 어드민이 새로 올린 무압축본이 가려진다(반대 방향도 동일).
 * 업로드된 각 파일의 짝(무압축 ↔ .br)이 함께 안 올라왔으면 지운다. 없는 키 삭제는 no-op.
 */
export async function cleanupModelStaleVariantsAction(
  rawId: string,
  storedNames: string[]
): Promise<{ removed: string[]; error?: string }> {
  const user = await getAdminUser();
  if (!user) return { removed: [], error: '세션이 만료되었습니다.' };
  if (!hasR2Env()) return { removed: [] };

  const id = sanitizeId(rawId);
  if (!id) return { removed: [] };

  const uploaded = new Set(storedNames);
  const counterparts = new Set<string>();
  for (const name of uploaded) {
    const pair = name.endsWith('.br') ? name.slice(0, -3) : `${name}.br`;
    if (!uploaded.has(pair)) counterparts.add(pair);
  }

  const removed: string[] = [];
  try {
    for (const name of counterparts) {
      if (await deleteR2Object(`${id}/${name}`)) removed.push(`${id}/${name}`);
    }
    return { removed };
  } catch (e) {
    console.error('[admin-upload] model cleanup failed:', e);
    return { removed, error: '이전 변형본(.br) 정리에 실패했습니다. 수동 확인이 필요합니다.' };
  }
}

/**
 * 공통 엔진 교체 후 stale 변형본 정리.
 * Worker 는 br 수용 브라우저에 `_shared/viewer.wasm.br` 를 **우선** 서빙하므로,
 * 무압축 viewer.wasm 만 새로 올리면 옛 .br 이 계속 나간다(반대 방향도 비일관) → 짝을 지운다.
 */
export async function cleanupSharedEngineAction(
  uploadedNames: string[]
): Promise<{ removed: string[]; error?: string }> {
  const user = await getAdminUser();
  if (!user) return { removed: [], error: '세션이 만료되었습니다.' };
  if (!hasR2Env()) return { removed: [] };

  const has = (n: string) => uploadedNames.includes(n);
  const staleKeys: string[] = [];
  if (has('viewer.wasm') && !has('viewer.wasm.br')) staleKeys.push('_shared/viewer.wasm.br');
  if (has('viewer.wasm.br') && !has('viewer.wasm')) staleKeys.push('_shared/viewer.wasm');

  const removed: string[] = [];
  try {
    for (const key of staleKeys) {
      if (await deleteR2Object(key)) removed.push(key);
    }
    return { removed };
  } catch (e) {
    console.error('[admin-upload] shared cleanup failed:', e);
    return { removed, error: '이전 엔진 변형본 정리에 실패했습니다. 수동 확인이 필요합니다.' };
  }
}
