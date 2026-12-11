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

/**
 * 뷰어 id 를 추측할 수 없게 붙이는 랜덤 접미사 길이.
 * 36^10 ≈ 3.6×10^15 (≈52비트) — 고객사명만 알아서는 다른 고객 뷰어 URL 을 찾을 수 없게 한다.
 */
export const VIEWER_ID_SUFFIX_LENGTH = 10;
const SUFFIX_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/**
 * 암호학적 난수로 [a-z0-9] 접미사 생성. (Web Crypto — 브라우저·Node 공용)
 * 252 = 36×7 미만 바이트만 써서 모듈로 편향을 없앤다.
 */
export function randomIdSuffix(length = VIEWER_ID_SUFFIX_LENGTH): string {
  let out = '';
  while (out.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
    for (const b of bytes) {
      if (b < 252 && out.length < length) out += SUFFIX_ALPHABET[b % 36];
    }
  }
  return out;
}

/**
 * `<정규화된 base>-<suffix>` 를 만든다. sanitize 의 64자 제한 안에 접미사가 온전히 남도록 base 를 자른다.
 * base 가 비면 접미사만 쓴다.
 */
export function withRandomSuffix(rawBase: string, suffix: string): string {
  const max = 64 - suffix.length - 1;
  const base = sanitizeModelId(rawBase).slice(0, max).replace(/-+$/g, '');
  return base ? `${base}-${suffix}` : suffix;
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
