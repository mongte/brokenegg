/**
 * 스토어 목록 조회 코어 — auth/R2 경계는 deps 로 주입해 단위 테스트 가능하게 한다.
 * 서버 액션은 이 함수를 실제 getAdminUser / hasR2Env / listR2Objects 로 감싼다.
 */

import {
  groupStoreObjects,
  type GroupedStoreListing,
  type R2ListedObject,
} from './group-store-objects';

export type ListStoreModelsResult =
  | {
      ok: true;
      r2: true;
      shared: GroupedStoreListing['shared'];
      models: GroupedStoreListing['models'];
      truncated?: boolean;
    }
  | {
      ok: false;
      r2: boolean;
      shared: [];
      models: [];
      error: string;
    };

export interface ListStoreModelsDeps {
  getUser: () => Promise<{ id: string } | null>;
  hasR2: () => boolean;
  listObjects: () => Promise<R2ListedObject[]>;
}

const emptyFail = (r2: boolean, error: string): ListStoreModelsResult => ({
  ok: false,
  r2,
  shared: [],
  models: [],
  error,
});

/**
 * 인증·R2 가용성 확인 후 객체 목록을 공통/개별 뷰 모델로 정규화한다.
 */
export async function listStoreModels(
  deps: ListStoreModelsDeps
): Promise<ListStoreModelsResult> {
  const user = await deps.getUser();
  if (!user) {
    return emptyFail(deps.hasR2(), '세션이 만료되었습니다. 다시 로그인하세요.');
  }

  if (!deps.hasR2()) {
    return emptyFail(false, 'R2 환경변수가 설정되지 않아 스토어 목록을 불러올 수 없습니다.');
  }

  try {
    const objects = await deps.listObjects();
    const grouped = groupStoreObjects(objects);
    return {
      ok: true,
      r2: true,
      shared: grouped.shared,
      models: grouped.models,
    };
  } catch (e) {
    console.error('[admin-upload] list store failed:', e);
    return emptyFail(true, '스토어 목록을 불러오지 못했습니다.');
  }
}
