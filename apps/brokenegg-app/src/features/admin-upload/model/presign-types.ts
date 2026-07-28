/**
 * 업로드 presign 결과 타입 — 'use server' 모듈 밖에 둔다.
 * (Next server actions 번들러가 type re-export 를 런타임 export 로 오인하지 않게)
 */

import type { PresignedUpload } from '../lib/presign-model-uploads';

export type { PresignedUpload };

export interface PresignResult {
  ok: boolean;
  /** R2 환경변수 설정 여부. false 면 업로드는 건너뛰고 URL·QR 만 생성. */
  r2: boolean;
  uploads?: PresignedUpload[];
  error?: string;
}
