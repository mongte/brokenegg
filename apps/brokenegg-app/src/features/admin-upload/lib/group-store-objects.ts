/**
 * R2 객체 키 목록 → 어드민 화면용 뷰 모델 (공통 _shared vs 개별 모델 prefix).
 * I/O·Next 의존 없음 — 단위 테스트가 fixture 키만으로 검증한다.
 */

export interface R2ListedObject {
  key: string;
  size?: number;
  lastModified?: string;
}

export interface StoreFileView {
  key: string;
  name: string;
  size?: number;
  lastModified?: string;
}

export interface StoreModelView {
  /** 뷰어 id (= R2 top-level prefix, `_shared` 제외). */
  id: string;
  files: StoreFileView[];
  totalSize: number;
}

export interface GroupedStoreListing {
  shared: StoreFileView[];
  models: StoreModelView[];
}

const SHARED_PREFIX = '_shared/';

function toFileView(obj: R2ListedObject, name: string): StoreFileView {
  return {
    key: obj.key,
    name,
    size: obj.size,
    lastModified: obj.lastModified,
  };
}

/**
 * raw ListObjects 결과를 공통 엔진 파일 / 개별 모델 그룹으로 나눈다.
 * - `_shared/<file>` → shared
 * - `<id>/<file>` → models[id]
 * - 폴더 마커(`…/`), 빈 키, 슬래시 없는 고아 키는 무시
 */
export function groupStoreObjects(objects: readonly R2ListedObject[]): GroupedStoreListing {
  const shared: StoreFileView[] = [];
  const byId = new Map<string, StoreFileView[]>();

  for (const obj of objects) {
    const key = obj.key?.trim() ?? '';
    if (!key || key.endsWith('/')) continue;

    if (key.startsWith(SHARED_PREFIX)) {
      const name = key.slice(SHARED_PREFIX.length);
      if (!name || name.includes('/')) {
        // _shared 하위 중첩은 파일명만 허용하는 현재 규약 — 깊게 중첩되면 전체 상대경로를 name 으로
        if (!name) continue;
      }
      shared.push(toFileView(obj, name));
      continue;
    }

    const slash = key.indexOf('/');
    if (slash <= 0) continue; // 고아 키
    const id = key.slice(0, slash);
    if (!id || id === '_shared') continue;
    const name = key.slice(slash + 1);
    if (!name) continue;

    const list = byId.get(id) ?? [];
    list.push(toFileView(obj, name));
    byId.set(id, list);
  }

  shared.sort((a, b) => a.name.localeCompare(b.name));

  const models: StoreModelView[] = [...byId.entries()]
    .map(([id, files]) => {
      const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name));
      const totalSize = sorted.reduce((sum, f) => sum + (f.size ?? 0), 0);
      return { id, files: sorted, totalSize };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  return { shared, models };
}
