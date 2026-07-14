/**
 * 공통(_shared) 엔진으로 올릴 수 있는 파일명 화이트리스트.
 * Worker 폴백 규약: `<id>/<file>` 이 없으면 `_shared/<file>` 를 서빙한다.
 * viewer.js 는 Worker 가 원본 텍스트를 패치하므로 .br 업로드 금지(upload-r2.mjs 와 동일).
 */
export const SHARED_ALLOWED_FILES = ['viewer.js', 'viewer.wasm', 'viewer.wasm.br'] as const;
