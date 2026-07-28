/**
 * 개별 모델 presign 코어 — auth/R2/서명 경계는 deps 로 주입해 단위 테스트 가능.
 */

import { planModelUploadKeys } from './model-upload-keys';

export interface PresignedUpload {
  name: string;
  key: string;
  url: string;
}

export type PresignModelUploadsResult =
  | { ok: true; r2: true; uploads: PresignedUpload[] }
  | { ok: false; r2: boolean; error: string; uploads?: undefined };

export interface PresignModelUploadsDeps {
  getUser: () => Promise<{ id: string } | null>;
  hasR2: () => boolean;
  presignPut: (key: string) => Promise<string>;
}

/**
 * 인증된 어드민에게 개별 모델 파일별 presigned PUT URL 을 발급한다.
 * R2 미설정 시 ok:false, r2:false (클라이언트는 URL·QR 만 생성).
 */
export async function presignModelUploads(
  rawId: string,
  fileNames: string[],
  deps: PresignModelUploadsDeps
): Promise<PresignModelUploadsResult> {
  const user = await deps.getUser();
  if (!user) {
    return {
      ok: false,
      r2: deps.hasR2(),
      error: '세션이 만료되었습니다. 다시 로그인하세요.',
    };
  }

  const { id, plans } = planModelUploadKeys(rawId, fileNames);
  if (!id) {
    return { ok: false, r2: deps.hasR2(), error: '뷰어 ID 가 비어 있습니다.' };
  }
  if (plans.length === 0) {
    return { ok: false, r2: deps.hasR2(), error: '파일이 없습니다.' };
  }

  if (!deps.hasR2()) {
    return {
      ok: false,
      r2: false,
      error: 'R2 환경변수가 설정되지 않아 업로드를 건너뜁니다 (URL·QR 만 생성).',
    };
  }

  try {
    const uploads = await Promise.all(
      plans.map(async (p) => ({
        name: p.name,
        key: p.key,
        url: await deps.presignPut(p.key),
      }))
    );
    return { ok: true, r2: true, uploads };
  } catch (e) {
    console.error('[admin-upload] presign failed:', e);
    return { ok: false, r2: true, error: 'presigned URL 생성에 실패했습니다.' };
  }
}
