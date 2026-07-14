'use client';

import { useMemo, useRef, useState } from 'react';
import {
  Upload,
  Check,
  FileBox,
  AlertTriangle,
  Info,
  X,
  Loader2,
  HardDrive,
} from 'lucide-react';
import { presignSharedUploadsAction, cleanupSharedEngineAction } from '../model/actions';
import { SHARED_ALLOWED_FILES } from '../model/shared-files';
import styles from './upload-form.module.css';

type UploadStatus = 'done' | 'failed';

interface UploadedFile {
  name: string;
  key: string;
  status: UploadStatus;
}

interface SharedResult {
  files: UploadedFile[];
  totalBytes: number;
  removed: string[];
  note?: string;
}

const ALLOWED = new Set<string>(SHARED_ALLOWED_FILES);

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * 공통(_shared) 뷰어 엔진 업로드 폼.
 * viewer.js · viewer.wasm(.br) 을 R2 `_shared/` 키로 올린다 — 모든 뷰어가 공유하며,
 * 개별 모델 폴더(`<id>/`)에 같은 파일이 있으면 그쪽이 우선(공통은 폴백).
 */
export function SharedUploadForm() {
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<SharedResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const totalBytes = files.reduce((s, f) => s + f.size, 0);
  const invalid = useMemo(() => files.filter((f) => !ALLOWED.has(f.name)), [files]);
  const hasRawWasmOnly = useMemo(
    () =>
      files.some((f) => f.name === 'viewer.wasm') &&
      !files.some((f) => f.name === 'viewer.wasm.br'),
    [files]
  );

  function pickFiles(list: FileList | null) {
    if (!list) return;
    setFiles(Array.from(list));
    setError(null);
  }

  function removeFile(idx: number) {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  /** presigned URL 로 R2 에 직접 PUT (개별 폼과 동일 방식). */
  function putToR2(url: string, file: File): Promise<void> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      xhr.onload = () =>
        xhr.status >= 200 && xhr.status < 300
          ? resolve()
          : reject(new Error(`HTTP ${xhr.status}`));
      xhr.onerror = () => reject(new Error('network'));
      xhr.send(file);
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (files.length === 0) return setError('업로드할 엔진 파일을 선택하세요.');
    if (invalid.length > 0) {
      return setError(
        `허용되지 않는 파일: ${invalid.map((f) => f.name).join(', ')} — 공통에는 ${[...ALLOWED].join(', ')} 만 올릴 수 있습니다.`
      );
    }

    setPending(true);
    setProgress('업로드 URL 발급 중…');
    try {
      const presign = await presignSharedUploadsAction(files.map((f) => f.name));
      if (!presign.ok || !presign.uploads) {
        setError(presign.error ?? '업로드 URL 발급에 실패했습니다.');
        return;
      }

      const byName = new Map(files.map((f) => [f.name, f] as const));
      const results: UploadedFile[] = [];
      let done = 0;
      for (const u of presign.uploads) {
        const file = byName.get(u.name);
        setProgress(`업로드 중 ${++done}/${presign.uploads.length} — ${u.key}`);
        if (!file) {
          results.push({ name: u.name, key: u.key, status: 'failed' });
          continue;
        }
        try {
          await putToR2(u.url, file);
          results.push({ name: u.name, key: u.key, status: 'done' });
        } catch {
          results.push({ name: u.name, key: u.key, status: 'failed' });
        }
      }

      const failed = results.filter((r) => r.status === 'failed').length;
      let note: string | undefined;
      if (failed > 0) note = `${failed}개 파일 업로드 실패 — R2 CORS/권한을 확인하세요.`;

      // wasm 변형본(무압축 ↔ .br) 교체 시 stale 짝 정리 — 성공한 파일 기준.
      let removed: string[] = [];
      const doneNames = results.filter((r) => r.status === 'done').map((r) => r.name);
      if (doneNames.includes('viewer.wasm') || doneNames.includes('viewer.wasm.br')) {
        setProgress('이전 엔진 변형본 정리 중…');
        const cleanup = await cleanupSharedEngineAction(doneNames);
        removed = cleanup.removed;
        if (cleanup.error) note = note ? `${note} / ${cleanup.error}` : cleanup.error;
      }

      setResult({ files: results, totalBytes, removed, note });
      setFiles([]);
      if (fileRef.current) fileRef.current.value = '';
    } catch {
      setError('업로드 중 오류가 발생했습니다. 다시 시도하세요.');
    } finally {
      setPending(false);
      setProgress(null);
    }
  }

  function reset() {
    setResult(null);
    setFiles([]);
    if (fileRef.current) fileRef.current.value = '';
  }

  return (
    <div className={styles.wrap}>
      <form onSubmit={handleSubmit} className={styles.form}>
        {/* 공통 엔진 안내 */}
        <div className={styles.guide}>
          <div className={styles.guideHead}>
            <Info size={14} />
            <span>공통 뷰어 엔진 — 모든 3D 뷰어가 공유합니다</span>
          </div>
          <ul className={styles.guideList}>
            <li>
              허용 파일: <code>viewer.js</code> · <code>viewer.wasm</code> (또는 사전압축{' '}
              <code>viewer.wasm.br</code>) — R2 <code>_shared/</code> 에 저장
            </li>
            <li>
              개별 모델 폴더(<code>&lt;id&gt;/</code>)에 같은 엔진 파일이 있으면{' '}
              <strong>그 모델은 개별본이 우선</strong>이고, 없는 모델만 이 공통본을 씁니다.
            </li>
            <li>
              여기서 교체하면 <strong>공통본을 쓰는 모든 뷰어에 즉시 적용</strong>됩니다 — 엔진
              버전이 바뀌는 경우 기존 모델들과 호환되는지 확인 후 올려주세요.
            </li>
            <li className={styles.muted}>
              ※ <code>viewer.wasm.br</code> 권장(전송량 절감). 무압축 <code>viewer.wasm</code> 을
              올리면 이전 <code>.br</code> 은 자동 삭제되어 엔진이 엇갈리지 않게 합니다.
            </li>
          </ul>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>
            공통 엔진 파일 <span className={styles.req}>*</span>{' '}
            <span className={styles.muted}>(viewer.js · viewer.wasm 또는 viewer.wasm.br)</span>
          </label>

          <input
            ref={fileRef}
            type="file"
            multiple
            className={styles.fileInput}
            onChange={(e) => pickFiles(e.target.files)}
          />

          <div className={styles.pickRow}>
            <button
              type="button"
              className={styles.pickBtn}
              onClick={() => fileRef.current?.click()}
            >
              <FileBox size={16} />
              파일 선택
            </button>
            {files.length > 0 ? (
              <span className={styles.totalMeta}>
                {files.length}개 · {fmtSize(totalBytes)}
              </span>
            ) : null}
          </div>

          {files.length > 0 ? (
            <ul className={styles.fileList}>
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className={styles.fileItem}>
                  <span className={styles.fileName} title={f.name}>
                    {f.name}
                  </span>
                  <span className={styles.fileSize}>{fmtSize(f.size)}</span>
                  <button
                    type="button"
                    className={styles.removeBtn}
                    onClick={() => removeFile(i)}
                    aria-label={`${f.name} 제거`}
                  >
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.emptyFiles}>viewer.js · viewer.wasm (또는 viewer.wasm.br)</p>
          )}

          {invalid.length > 0 ? (
            <div className={styles.warn}>
              <AlertTriangle size={14} />
              <span>
                허용되지 않는 파일: {invalid.map((f) => f.name).join(', ')} — 개별 모델 파일은
                「업로드 → 개별」에서 올려주세요.
              </span>
            </div>
          ) : null}
          {files.length > 0 && invalid.length === 0 && hasRawWasmOnly ? (
            <div className={styles.warn}>
              <AlertTriangle size={14} />
              <span>
                무압축 viewer.wasm 입니다 — 동작하지만 전송량이 큽니다. 로컬에서{' '}
                <code>compress.mjs</code> 로 만든 viewer.wasm.br 업로드를 권장합니다.
              </span>
            </div>
          ) : null}
          {files.length > 0 && invalid.length === 0 && !hasRawWasmOnly ? (
            <div className={styles.ok}>
              <Check size={14} />
              <span>공통 엔진 파일 구성 OK</span>
            </div>
          ) : null}
        </div>

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        <button type="submit" className={styles.submit} disabled={pending}>
          {pending ? <Loader2 size={16} className={styles.spin} /> : <Upload size={16} />}
          {pending ? (progress ?? '처리 중…') : '공통 엔진 업로드'}
        </button>
      </form>

      <div className={styles.resultPane}>
        {result ? (
          <div className={styles.resultCard}>
            <div className={styles.resultHead}>
              <HardDrive size={16} />
              <span>공통 엔진 업로드 완료</span>
            </div>

            <div className={styles.storedBox}>
              <span className={styles.storedLabel}>R2 저장 키 (_shared)</span>
              <ul className={styles.storedList}>
                {result.files.map((f, i) => (
                  <li key={`${f.key}-${i}`} className={styles.storedItem}>
                    <span
                      className={f.status === 'done' ? styles.stDone : styles.stFailed}
                      aria-hidden
                    >
                      {f.status === 'done' ? '✓' : '✕'}
                    </span>
                    <code>{f.key}</code>
                  </li>
                ))}
                {result.removed.map((key) => (
                  <li key={key} className={styles.storedItem}>
                    <span className={styles.stSkip} aria-hidden>
                      –
                    </span>
                    <code>{key} (stale 변형본 삭제됨)</code>
                  </li>
                ))}
              </ul>
            </div>

            <dl className={styles.meta}>
              <div>
                <dt>파일</dt>
                <dd>
                  {result.files.length}개 · {fmtSize(result.totalBytes)}
                </dd>
              </div>
            </dl>

            {result.note ? <p className={styles.resultNote}>{result.note}</p> : null}

            <div className={styles.resultActions}>
              <button type="button" className={styles.reset} onClick={reset}>
                새로 올리기
              </button>
            </div>
          </div>
        ) : (
          <div className={styles.placeholder}>
            <HardDrive size={28} />
            <p>
              공통 엔진(viewer.js · viewer.wasm)을 올리면 개별 엔진이 없는 모든 뷰어에
              적용됩니다.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
