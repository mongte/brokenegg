'use server';

import { getAdminUser } from '@/features/admin-auth/model/session';
import { hasR2Env, listR2Objects } from '@/shared/api/r2';
import {
  listStoreModels,
  type ListStoreModelsResult,
} from '../lib/list-store-models';

/**
 * 인증된 어드민에게 R2 스토어의 공통(_shared) + 개별 모델 목록을 반환한다.
 * R2 미설정·비로그인 시 ok:false + 빈 목록 (throw 하지 않음).
 */
export async function listStoreModelsAction(): Promise<ListStoreModelsResult> {
  return listStoreModels({
    getUser: async () => {
      const user = await getAdminUser();
      return user ? { id: user.id } : null;
    },
    hasR2: hasR2Env,
    listObjects: () => listR2Objects({ maxObjects: 2000 }),
  });
}
