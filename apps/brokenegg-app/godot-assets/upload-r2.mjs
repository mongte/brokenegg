import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync, statSync, rmSync } from 'node:fs';
import path from 'node:path';

/**
 * Godot export 에셋을 Cloudflare R2 에 올린다(프로덕션 배포).
 * 사용법:
 *   node godot-assets/upload-r2.mjs <id>       # 모델 1개 업로드 (기본 id = poim)
 *   node godot-assets/upload-r2.mjs --shared   # 공유 엔진(_shared/) 업로드 — 최초 1회/엔진 교체 때만
 * 환경:  R2_BUCKET (기본 brokenegg-godot)
 *
 * 사전조건: `npx wrangler login` + 버킷 생성 + `compress.mjs <id>` 로 .br 생성(README 참고).
 *
 * 저장 구조(용량 절감 — 엔진 중복 제거):
 *   _shared/viewer.js, _shared/viewer.wasm.br   ← 모든 모델이 공유(익스포트 간 동일함을 실측 확인)
 *   <id>/viewer_function.js, <id>/viewer.pck.br, <id>/<scene>.zip.br  ← 모델별
 * Worker 는 `<id>/<file>` 이 없으면 `_shared/<file>` 로 폴백한다(모델별 파일이 있으면 그게 우선).
 *
 * viewer_function.js 는 업로드 시 downloadFileLength 를 상수 반환으로 덮어쓴다:
 * 원본은 진행률 총량을 얻으려고 zip 을 GET 으로 한 번 더 받는데(이중 다운로드),
 * 사전압축 서빙은 Content-Length 도 없으므로 로컬 zip(store 판)의 실측 크기를 구워 넣는다.
 */

const arg = process.argv[2] ?? 'poim';
const bucket = process.env.R2_BUCKET ?? 'brokenegg-godot';

const CT = {
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.pck': 'application/octet-stream',
  '.zip': 'application/zip',
};
// .br 은 벗겨서 본래 확장자의 content-type 을 쓴다(Content-Encoding 은 Worker 가 부여).
function baseExt(f) {
  const n = f.endsWith('.br') ? f.slice(0, -3) : f;
  return path.extname(n);
}

function put(key, localPath) {
  const ct = CT[baseExt(path.basename(key))] ?? 'application/octet-stream';
  console.log(`  ↑ ${key}  (${ct})`);
  execFileSync(
    'npx',
    ['wrangler', 'r2', 'object', 'put', `${bucket}/${key}`, `--file=${localPath}`, `--content-type=${ct}`, '--remote'],
    { stdio: 'inherit' },
  );
}

// ── 공유 엔진 업로드 (--shared) ──
if (arg === '--shared') {
  const dir = path.join('godot-assets', '_shared');
  const required = ['viewer.js', 'viewer.wasm.br'];
  const missing = required.filter((f) => !existsSync(path.join(dir, f)));
  if (missing.length) {
    console.error(`${dir} 에 누락: ${missing.join(', ')}  → 익스포트의 viewer.js/viewer.wasm 을 넣고 compress.mjs _shared 실행`);
    process.exit(1);
  }
  console.log(`R2 업로드 → r2://${bucket}/_shared/`);
  for (const f of required) put(`_shared/${f}`, path.join(dir, f));
  console.log('DONE — 공유 엔진 갱신됨(모든 모델에 적용).');
  process.exit(0);
}

// ── 모델별 업로드 ──
const id = arg;
const dir = path.join('godot-assets', id);
if (!existsSync(dir)) {
  console.error(`에셋 폴더 없음: ${dir}`);
  process.exit(1);
}

const REQUIRED = ['viewer_function.js', 'viewer.pck.br'];
const zipBrs = readdirSync(dir).filter((f) => f.endsWith('.zip.br')); // 모델 데이터(scene)

const missing = REQUIRED.filter((f) => !existsSync(path.join(dir, f)));
if (missing.length) {
  console.error(`필수 파일 누락: ${missing.join(', ')}  → 먼저 \`node godot-assets/compress.mjs ${id}\``);
  process.exit(1);
}
if (zipBrs.length === 0) {
  console.error(`scene .zip.br 없음(${dir}) — 먼저 \`node godot-assets/compress.mjs ${id}\` (모델 데이터 없이는 씬이 안 뜬다).`);
  process.exit(1);
}

console.log(`R2 업로드 → r2://${bucket}/${id}/`);

// viewer_function.js: downloadFileLength 를 store-zip 실측 크기 상수로 덮어써서 업로드.
const zipStored = zipBrs[0].slice(0, -3); // <scene>.zip (store 판, compress.mjs 가 생성)
const zipStoredPath = path.join(dir, zipStored);
if (!existsSync(zipStoredPath)) {
  console.error(`${zipStored} 없음 — compress.mjs 가 만든 store 판 zip 이 .br 옆에 있어야 진행률 크기를 구울 수 있다.`);
  process.exit(1);
}
const decodedSize = statSync(zipStoredPath).size;
const fnPatched =
  readFileSync(path.join(dir, 'viewer_function.js'), 'utf8') +
  `\n// (upload-r2.mjs) 사전압축(.br) 서빙은 Content-Length 가 없으므로 실측 크기를 상수로 제공(이중 다운로드 제거).\n` +
  `async function downloadFileLength() { prograssbar.test("${decodedSize}"); }\n`;
const fnTmp = path.join(dir, '.viewer_function.upload.js');
writeFileSync(fnTmp, fnPatched);
try {
  put(`${id}/viewer_function.js`, fnTmp);
} finally {
  rmSync(fnTmp, { force: true });
}

put(`${id}/viewer.pck.br`, path.join(dir, 'viewer.pck.br'));
for (const z of zipBrs) put(`${id}/${z}`, path.join(dir, z));

// ── 모델별 엔진/부속 파일 (있을 때만) ──
// 익스포트마다 엔진(viewer.js/viewer.wasm)이 다를 수 있다 → 모델 폴더에 있으면 <id>/ 로 올린다
// (Worker 는 <id>/ 가 _shared 보다 우선). 단 _shared 와 바이트 동일하면 중복 저장을 피해 생략.
// 오디오 워클릿 등 부속 .br 도 함께 올라간다(mobilityWalker 류 익스포트).
const sharedDir = path.join('godot-assets', '_shared');
const sameAsShared = (f) => {
  const s = path.join(sharedDir, f);
  return existsSync(s) && readFileSync(s).equals(readFileSync(path.join(dir, f)));
};
// viewer_function.js.br / viewer.js.br 은 업로드 금지: 이 둘은 Worker 가 원본 텍스트를 패치해 서빙한다.
const HANDLED = new Set(['viewer_function.js', 'viewer.pck.br', 'viewer.js.br', 'viewer_function.js.br']);
const extras = readdirSync(dir).filter(
  (f) =>
    !f.startsWith('.') &&
    !HANDLED.has(f) &&
    !f.endsWith('.zip') &&
    !f.endsWith('.zip.br') &&
    (f === 'viewer.js' || f.endsWith('.br')), // 원본 wasm/pck 등 무압축 원본은 제외
);
for (const f of extras) {
  if (sameAsShared(f)) {
    console.log(`  = ${f} — 공유본(_shared)과 동일, 생략(폴백 사용)`);
    continue;
  }
  put(`${id}/${f}`, path.join(dir, f));
}

console.log(`DONE — https://<worker-host>/${id}/viewer.js 로 서빙됨(_shared 폴백 포함).`);
