import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { brotliCompressSync, inflateRawSync, constants } from 'node:zlib';
import path from 'node:path';

/**
 * Godot export 에셋을 brotli 사전압축한다.
 * 사용법: `node godot-assets/compress.mjs [folder]`  (기본 folder = poim)
 *
 * 폴더 안의 압축 가능한 파일(.js/.wasm/.pck/.css)을 스캔해 `<name>.br` 을 만든다.
 * 새 export(단일스레드 등)로 파일을 교체한 뒤 그냥 다시 돌리면 된다 — 파일 목록 하드코딩 없음.
 *
 * .zip(씬 데이터)은 특별 취급: deflate 이중압축을 피하려고 **무압축(store)으로 재포장한 뒤**
 * 통째로 brotli 한다(poim 실측 33.4MB → 21.0MB). 로컬 .zip 은 store 판으로 교체되며
 * (upload-r2.mjs 가 이 크기를 진행률 표시용으로 viewer_function.js 에 굽는다), R2 에는 .zip.br 만 올라간다.
 */

const folder = process.argv[2] ?? 'poim';
const dir = path.join('godot-assets', folder);
const COMPRESSIBLE = new Set(['.js', '.wasm', '.pck', '.css', '.json', '.svg']);

const targets = readdirSync(dir).filter(
  (f) => !f.endsWith('.br') && COMPRESSIBLE.has(path.extname(f)),
);
const zips = readdirSync(dir).filter((f) => f.endsWith('.zip'));

if (targets.length === 0 && zips.length === 0) {
  console.error(`No compressible files found in ${dir}`);
  process.exit(1);
}

/**
 * zip 을 무압축(store)으로 재포장 — 이미 store 판이면(재실행) 결과가 같아 멱등.
 * 디스크에 풀지 않고 zip 바이트를 직접 변환한다: CLI(unzip/zip) 왕복은 CP949 등
 * 비 UTF-8 파일명(Windows 제작 zip)에서 깨지므로, 파일명 바이트를 그대로 보존해야 한다.
 * (zip64 미지원 — 씬 zip 은 4GB/65535개 미만이라 불필요.)
 */
function repackStored(zipPath) {
  const buf = readFileSync(zipPath);

  // EOCD(End of Central Directory, sig 0x06054b50)를 뒤에서 찾는다.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error(`${zipPath}: EOCD 없음(zip 아님?)`);
  const entryCount = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);

  const locals = [];
  const centrals = [];
  let outOffset = 0;
  let p = cdOffset;
  for (let n = 0; n < entryCount; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error(`${zipPath}: central dir 손상`);
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const modTime = buf.readUInt16LE(p + 12);
    const modDate = buf.readUInt16LE(p + 14);
    const crc = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen); // 바이트 그대로(인코딩 불문)
    p += 46 + nameLen + extraLen + commentLen;

    // 로컬 헤더에서 데이터 위치 계산(central 의 크기 값이 권위).
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compData = buf.subarray(dataStart, dataStart + compSize);
    const raw = method === 8 ? inflateRawSync(compData) : compData;
    if (method !== 8 && method !== 0) throw new Error(`${zipPath}: 미지원 압축방식 ${method} (${name})`);

    // store 로컬 헤더 (암호화 bit0 없음 전제 · data descriptor bit3 제거, UTF-8 플래그 등은 보존)
    const outFlags = flags & ~0x0008;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4); // version needed: 2.0
    lh.writeUInt16LE(outFlags, 6);
    lh.writeUInt16LE(0, 8); // method: store
    lh.writeUInt16LE(modTime, 10);
    lh.writeUInt16LE(modDate, 12);
    lh.writeUInt32LE(crc, 14); // 내용 동일 → CRC 그대로
    lh.writeUInt32LE(raw.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28); // extra 생략
    locals.push(lh, name, raw);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4); // version made by
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(outFlags, 8);
    ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(modTime, 12);
    ch.writeUInt16LE(modDate, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(raw.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(name.length, 28);
    // extra/comment/disk/attrs = 0
    ch.writeUInt32LE(outOffset, 42);
    centrals.push(ch, name);
    outOffset += 30 + name.length + raw.length;
  }

  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entryCount, 8);
  end.writeUInt16LE(entryCount, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(outOffset, 16);
  writeFileSync(zipPath, Buffer.concat([...locals, cd, end]));
}

function brotli(src, quality) {
  const buf = readFileSync(src);
  const out = brotliCompressSync(buf, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: quality,
      [constants.BROTLI_PARAM_SIZE_HINT]: buf.length,
    },
  });
  writeFileSync(`${src}.br`, out);
  const pct = ((1 - out.length / buf.length) * 100).toFixed(1);
  console.log(
    `${path.basename(src)}: ${(buf.length / 1e6).toFixed(2)}MB -> ${(out.length / 1e6).toFixed(2)}MB br (q${quality}, -${pct}%)`,
  );
}

for (const f of targets) {
  // wasm은 큰 만큼 품질 9(속도/비율 절충), 나머지는 11.
  brotli(path.join(dir, f), f.endsWith('.wasm') ? 9 : 11);
}
for (const f of zips) {
  const src = path.join(dir, f);
  console.log(`${f}: store 재포장 후 brotli q11 (수십 초 걸림)...`);
  repackStored(src);
  brotli(src, 11);
}
console.log('DONE');
