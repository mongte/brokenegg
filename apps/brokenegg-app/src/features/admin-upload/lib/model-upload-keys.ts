/**
 * 개별 모델 업로드 키 규약 (순수).
 * Worker · upload-r2.mjs · presignUploadsAction 과 동일:
 *   - id 정규화 → URL/키 안전 슬러그
 *   - 키: `<id>/<storedName>`
 *   - zip → 무조건 `<id>_scene.zip`
 */

/** id 정규화(서버 방어) — URL/키에 안전한 문자만. */
export function sanitizeModelId(rawId: string): string {
  return rawId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

/** 업로드 시 R2 에 저장될 파일명. zip 은 뷰어 id 로 `<id>_scene.zip` 강제. */
export function storedNameForModelFile(fileName: string, id: string): string {
  if (fileName.toLowerCase().endsWith('.zip')) return `${id}_scene.zip`;
  return fileName;
}

/** 단일 파일 → R2 object key. id 는 이미 sanitize 된 값이어야 한다. */
export function buildModelObjectKey(id: string, fileName: string): string {
  return `${id}/${storedNameForModelFile(fileName, id)}`;
}

export interface ModelUploadKeyPlan {
  /** 원본 파일명 (클라이언트가 PUT 할 파일 매칭용). */
  name: string;
  /** R2 키 `<id>/<storedName>`. */
  key: string;
  storedName: string;
}

/**
 * 파일명 목록 → 업로드 키 계획.
 * id 가 비거나 파일 목록이 비면 빈 배열.
 */
export function planModelUploadKeys(
  rawId: string,
  fileNames: readonly string[]
): { id: string; plans: ModelUploadKeyPlan[] } {
  const id = sanitizeModelId(rawId);
  if (!id || fileNames.length === 0) return { id, plans: [] };
  const plans = fileNames.map((name) => {
    const storedName = storedNameForModelFile(name, id);
    return { name, key: `${id}/${storedName}`, storedName };
  });
  return { id, plans };
}
