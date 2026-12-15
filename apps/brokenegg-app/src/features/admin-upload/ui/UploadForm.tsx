'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  QrCode,
  Copy,
  Check,
  Download,
  FileBox,
  FolderOpen,
  AlertTriangle,
  ArrowRight,
  Info,
  X,
  Loader2,
} from 'lucide-react';
import { buildViewerUrl, resolveViewerSiteBase } from '@/shared/config/admin';
import {
  randomIdSuffix,
  storedNameForModelFile,
  withRandomSuffix,
} from '../lib/model-upload-keys';
import { presignUploadsAction, cleanupModelStaleVariantsAction } from '../model/actions';
import { toQrDataUrl, slugify } from '../lib/qr';
import styles from './upload-form.module.css';

interface UploadFormProps {
  locale: string;
  /** 서버에서 해석한 뷰어 공개 URL 베이스 (환경별). */
  siteUrl: string;
}

type UploadStatus = 'done' | 'failed' | 'skipped';

interface UploadedFile {
  name: string;
  stored: string;
  key: string;
  status: UploadStatus;
}

interface GeneratedResult {
  id: string;
  url: string;
  qr: string;
  files: UploadedFile[];
  totalBytes: number;
  title: string;
  r2: boolean;
  note?: string;
}

/**
 * poim 표준 익스포트 파일 세트. (godot-assets/README 기준)
 * ⚠️ 다른 3D 모델은 파일 구성이 다를 수 있으므로 강제(block)하지 않고 안내(warn)만 한다.
 * 엔진(viewer.js·viewer.wasm)은 선택 — 없으면 공통(_shared)에 올린 엔진으로 폴백된다.
 * 올리면 이 모델만 개별 엔진을 우선 사용한다(엔진 버전이 다른 익스포트용).
 */
function expectedChecks(names: string[]) {
  const has = (pred: (n: string) => boolean) => names.some(pred);
  return [
    { label: 'viewer.js', ok: has((n) => n === 'viewer.js'), engine: true },
    { label: 'viewer_function.js', ok: has((n) => n === 'viewer_function.js'), engine: false },
    {
      label: 'viewer.wasm',
      ok: has((n) => n === 'viewer.wasm' || n === 'viewer.wasm.br'),
      engine: true,
    },
    {
      label: 'viewer.pck',
      ok: has((n) => n === 'viewer.pck' || n === 'viewer.pck.br'),
      engine: false,
    },
    { label: '<id>_scene.zip', ok: has((n) => n.endsWith('.zip')), engine: false },
  ];
}

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function UploadForm({ locale, siteUrl }: UploadFormProps) {
  const [name, setName] = useState('');
  const [id, setId] = useState('');
  const [idTouched, setIdTouched] = useState(false);
  /**
   * 새 모델은 id 에 랜덤 접미사를 붙여 URL 추측을 막는다(고객사명만으로 남의 뷰어를 못 열게).
   * 기존 id 에 다시 올릴 때(scene.zip 교체 등)만 끈다.
   * 접미사는 SSR/하이드레이션 불일치를 피하려고 마운트 후 생성한다.
   */
  const [randomize, setRandomize] = useState(true);
  const [suffix, setSuffix] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<GeneratedResult | null>(null);
  const [copied, setCopied] = useState(false);
  /** 탭 origin 반영 (SITE_URL 미설정 시). 서버 siteUrl 로 시작. */
  const [resolvedSiteUrl, setResolvedSiteUrl] = useState(siteUrl);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);

  // 폴더 선택 input: webkitdirectory 는 JSX 표준 속성이 아니라 ref 로 부여.
  useEffect(() => {
    if (dirRef.current) {
      dirRef.current.setAttribute('webkitdirectory', '');
      dirRef.current.setAttribute('directory', '');
    }
  }, []);

  // 클라이언트: 명시 NEXT_PUBLIC_SITE_URL 없으면 현재 탭 origin (로컬 포트 등)
  useEffect(() => {
    setResolvedSiteUrl(
      resolveViewerSiteBase({
        NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
        requestOrigin: window.location.origin,
      })
    );
  }, [siteUrl]);

  useEffect(() => {
    setSuffix(randomIdSuffix());
  }, []);

  const baseId = slugify(idTouched ? id : slugify(name));
  // 접미사 생성 전(마운트 직후 한 틱)에는 접미사 없는 id 로 업로드되지 않게 비워 둔다.
  const effectiveId = !baseId
    ? ''
    : randomize
      ? suffix
        ? withRandomSuffix(baseId, suffix)
        : ''
      : baseId;
  const previewUrl = useMemo(
    () => (effectiveId ? buildViewerUrl(resolvedSiteUrl, locale, effectiveId) : ''),
    [effectiveId, resolvedSiteUrl, locale]
  );

  const totalBytes = files.reduce((s, f) => s + f.size, 0);
  const checks = useMemo(
    () => expectedChecks(files.map((f) => f.name.toLowerCase())),
    [files]
  );
  // 엔진(viewer.js·viewer.wasm)은 없어도 정상(공통 _shared 폴백) → 경고 대상에서 분리.
  const missing = checks.filter((c) => !c.ok && !c.engine);
  const missingEngine = checks.filter((c) => !c.ok && c.engine);

  function pickFiles(list: FileList | null) {
    if (!list) return;
    setFiles(Array.from(list));
    setError(null);
  }

  function removeFile(idx: number) {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  /** presigned URL 로 R2 에 직접 PUT. 진행 표시를 위해 XHR 사용. */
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

    if (!effectiveId) return setError('이름(또는 ID)을 입력하세요.');
    if (files.length === 0) return setError('업로드할 파일을 선택하세요 (Godot 익스포트 묶음).');

    setPending(true);
    setProgress('업로드 URL 발급 중…');
    try {
      const url = buildViewerUrl(resolvedSiteUrl, locale, effectiveId);

      // 1) presigned URL 발급 (권한·R2 확인은 서버에서).
      const presign = await presignUploadsAction(
        effectiveId,
        files.map((f) => f.name)
      );

      let uploaded: UploadedFile[];
      let note: string | undefined;

      if (presign.r2 && presign.ok && presign.uploads) {
        // 2) 각 파일 R2 로 직접 PUT.
        const byName = new Map(files.map((f) => [f.name, f] as const));
        const results: UploadedFile[] = [];
        let done = 0;
        for (const u of presign.uploads) {
          const file = byName.get(u.name);
          setProgress(`업로드 중 ${++done}/${presign.uploads.length} — ${u.key}`);
          if (!file) {
            results.push({ name: u.name, stored: u.key.split('/').pop()!, key: u.key, status: 'failed' });
            continue;
          }
          try {
            await putToR2(u.url, file);
            results.push({ name: u.name, stored: u.key.split('/').pop()!, key: u.key, status: 'done' });
          } catch {
            results.push({ name: u.name, stored: u.key.split('/').pop()!, key: u.key, status: 'failed' });
          }
        }
        uploaded = results;
        const failed = results.filter((r) => r.status === 'failed').length;
        if (failed > 0) note = `${failed}개 파일 업로드 실패 — R2 CORS/권한을 확인하세요.`;

        // 재업로드 시 이전 변형본(.br ↔ 무압축) 이 새 파일을 가리지 않게 정리.
        const doneStored = results.filter((r) => r.status === 'done').map((r) => r.stored);
        if (doneStored.length > 0) {
          setProgress('이전 변형본 정리 중…');
          const cleanup = await cleanupModelStaleVariantsAction(effectiveId, doneStored);
          if (cleanup.removed.length > 0) {
            const msg = `이전 변형본 정리됨: ${cleanup.removed.join(', ')}`;
            note = note ? `${note} / ${msg}` : msg;
          }
          if (cleanup.error) note = note ? `${note} / ${cleanup.error}` : cleanup.error;
        }
      } else {
        // R2 미설정/미발급 → 업로드 생략, URL·QR 만 생성.
        uploaded = files.map((f) => {
          const stored = storedNameForModelFile(f.name, effectiveId);
          return { name: f.name, stored, key: `${effectiveId}/${stored}`, status: 'skipped' as const };
        });
        note = presign.error ?? 'R2 미설정 — 파일은 업로드되지 않았습니다.';
      }

      setProgress('QR 생성 중…');
      const qr = await toQrDataUrl(url);

      setResult({
        id: effectiveId,
        url,
        qr,
        files: uploaded,
        totalBytes,
        title: title || name,
        r2: Boolean(presign.r2 && presign.ok),
        note,
      });
    } catch {
      setError('업로드/생성 중 오류가 발생했습니다. 다시 시도하세요.');
    } finally {
      setPending(false);
      setProgress(null);
    }
  }

  async function copyUrl() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard 미지원 환경 무시 */
    }
  }

  function reset() {
    setResult(null);
    setName('');
    setId('');
    setIdTouched(false);
    setRandomize(true);
    setSuffix(randomIdSuffix());
    setTitle('');
    setDescription('');
    setFiles([]);
    if (fileRef.current) fileRef.current.value = '';
    if (dirRef.current) dirRef.current.value = '';
  }

  return (
    <div className={styles.wrap}>
      <form onSubmit={handleSubmit} className={styles.form}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="up-name">
            이름 <span className={styles.req}>*</span>
          </label>
          <input
            id="up-name"
            className={styles.input}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 브로큰에그 샘플 제품"
            required
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="up-id">
            뷰어 ID <span className={styles.muted}>(URL·R2 폴더 키 · zip 파일명)</span>
          </label>
          <input
            id="up-id"
            className={styles.input}
            value={idTouched ? id : slugify(name)}
            onChange={(e) => {
              setIdTouched(true);
              setId(e.target.value);
            }}
            placeholder="sample-product"
          />
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={randomize}
              onChange={(e) => setRandomize(e.target.checked)}
            />
            <span>
              랜덤 접미사 붙이기{' '}
              <span className={styles.muted}>
                {randomize
                  ? `(권장 — URL 추측 방지 · -${suffix || '…'})`
                  : '(기존 ID 에 다시 올릴 때만 끄세요 — 입력한 ID 가 그대로 URL 이 됩니다)'}
              </span>
            </span>
          </label>
          {previewUrl ? (
            <p className={styles.preview}>
              <span className={styles.previewLabel}>URL</span>
              <a
                href={previewUrl}
                className={styles.previewLink}
                target="_blank"
                rel="noopener noreferrer"
              >
                {previewUrl}
              </a>
            </p>
          ) : null}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="up-title">
            제목 <span className={styles.muted}>(선택)</span>
          </label>
          <input
            id="up-title"
            className={styles.input}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="뷰어 상단에 표시될 제목"
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="up-desc">
            설명 <span className={styles.muted}>(선택)</span>
          </label>
          <textarea
            id="up-desc"
            className={styles.textarea}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="간단한 메모"
            rows={3}
          />
        </div>

        {/* 파일명 약속 안내 */}
        <div className={styles.guide}>
          <div className={styles.guideHead}>
            <Info size={14} />
            <span>파일명을 약속된 이름으로 맞춰 올려주세요</span>
          </div>
          <ul className={styles.guideList}>
            <li>
              필수: <code>viewer_function.js</code> · <code>viewer.pck</code> · 모델 데이터{' '}
              <code>.zip</code> <span className={styles.muted}>(poim 표준)</span>
            </li>
            <li>
              선택: <code>viewer.js</code> · <code>viewer.wasm</code> — 없으면{' '}
              <strong>「공통」에 올린 엔진(_shared)을 자동 사용</strong>, 올리면 이 모델만 개별
              엔진 우선 (엔진 버전이 다른 익스포트용)
            </li>
            <li>
              모델 데이터 <code>.zip</code> → 어떤 이름이든 자동으로{' '}
              <code>{effectiveId ? `${effectiveId}_scene.zip` : '<id>_scene.zip'}</code> 로 저장
            </li>
            <li>
              <code>.wasm</code>/<code>.pck</code> 의 <code>.br</code> 압축본은 로컬 스크립트가
              따로 생성 — 여기선 원본/`.br` 무엇이든 OK
            </li>
            <li className={styles.muted}>
              ※ 위는 poim 기준 표준입니다. 다른 3D 모델은 파일이 다르거나 추가될 수 있습니다.
            </li>
          </ul>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>
            Godot 익스포트 파일 <span className={styles.req}>*</span>{' '}
            <span className={styles.muted}>(묶음 전체 — 여러 파일/폴더)</span>
          </label>

          {/* 숨김 input 2개: 다중 파일 / 폴더 */}
          <input
            ref={fileRef}
            type="file"
            multiple
            className={styles.fileInput}
            onChange={(e) => pickFiles(e.target.files)}
          />
          <input
            ref={dirRef}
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
            <button
              type="button"
              className={styles.pickBtn}
              onClick={() => dirRef.current?.click()}
            >
              <FolderOpen size={16} />
              폴더 선택
            </button>
            {files.length > 0 ? (
              <span className={styles.totalMeta}>
                {files.length}개 · {fmtSize(totalBytes)}
              </span>
            ) : null}
          </div>

          {files.length > 0 ? (
            <ul className={styles.fileList}>
              {files.map((f, i) => {
                const stored = storedNameForModelFile(f.name, effectiveId);
                const renamed = stored !== f.name;
                return (
                  <li key={`${f.name}-${i}`} className={styles.fileItem}>
                    <span className={styles.fileName} title={f.name}>
                      {f.name}
                      {renamed ? (
                        <span className={styles.renamed}>
                          <ArrowRight size={11} />
                          {stored}
                        </span>
                      ) : null}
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
                );
              })}
            </ul>
          ) : (
            <p className={styles.emptyFiles}>
              viewer_function.js · viewer.pck ·{' '}
              {effectiveId ? `${effectiveId}_scene.zip` : '<id>_scene.zip'} (+ 선택: viewer.js ·
              viewer.wasm)
            </p>
          )}

          {files.length > 0 && missing.length > 0 ? (
            <div className={styles.warn}>
              <AlertTriangle size={14} />
              <span>
                poim 표준 기준 누락: {missing.map((m) => m.label).join(', ')} — 다른 모델이면
                무시해도 됩니다.
              </span>
            </div>
          ) : null}
          {files.length > 0 && missing.length === 0 ? (
            <div className={styles.ok}>
              <Check size={14} />
              <span>
                {missingEngine.length > 0
                  ? `필수 파일 모두 포함됨 — 엔진(${missingEngine
                      .map((m) => m.label)
                      .join(', ')})은 공통(_shared) 폴백 사용`
                  : 'poim 표준 파일 모두 포함됨 (개별 엔진 사용)'}
              </span>
            </div>
          ) : null}
        </div>

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        <p className={styles.note}>
          ℹ️ R2 환경변수가 설정돼 있으면 선택한 파일을 <strong>R2 로 직접 업로드</strong>하고
          URL·QR 을 생성합니다. 미설정이면 업로드는 건너뛰고 URL·QR 만 만듭니다.
        </p>

        <button type="submit" className={styles.submit} disabled={pending}>
          {pending ? <Loader2 size={16} className={styles.spin} /> : <Upload size={16} />}
          {pending ? (progress ?? '처리 중…') : '업로드 & QR 생성'}
        </button>
      </form>

      <div className={styles.resultPane}>
        {result ? (
          <div className={styles.resultCard}>
            <div className={styles.resultHead}>
              <QrCode size={16} />
              <span>생성 완료</span>
              <span className={result.r2 ? styles.tagOk : styles.tagSkip}>
                {result.r2 ? 'R2 업로드됨' : 'R2 미업로드'}
              </span>
            </div>

            <img className={styles.qr} src={result.qr} alt={`${result.id} QR 코드`} />

            <div className={styles.urlRow}>
              <a
                href={result.url}
                className={styles.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {result.url}
              </a>
              <button type="button" className={styles.iconBtn} onClick={copyUrl}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
              </button>
            </div>

            <dl className={styles.meta}>
              <div>
                <dt>ID</dt>
                <dd>{result.id}</dd>
              </div>
              <div>
                <dt>제목</dt>
                <dd>{result.title || '—'}</dd>
              </div>
              <div>
                <dt>파일</dt>
                <dd>
                  {result.files.length}개 · {fmtSize(result.totalBytes)}
                </dd>
              </div>
            </dl>

            <div className={styles.storedBox}>
              <span className={styles.storedLabel}>R2 저장 키</span>
              <ul className={styles.storedList}>
                {result.files.map((f, i) => (
                  <li key={`${f.key}-${i}`} className={styles.storedItem}>
                    <span
                      className={
                        f.status === 'done'
                          ? styles.stDone
                          : f.status === 'failed'
                          ? styles.stFailed
                          : styles.stSkip
                      }
                      aria-hidden
                    >
                      {f.status === 'done' ? '✓' : f.status === 'failed' ? '✕' : '–'}
                    </span>
                    <code>{f.key}</code>
                  </li>
                ))}
              </ul>
            </div>

            {result.note ? <p className={styles.resultNote}>{result.note}</p> : null}

            <div className={styles.resultActions}>
              <a className={styles.download} href={result.qr} download={`${result.id}-qr.png`}>
                <Download size={15} />
                QR 다운로드
              </a>
              <button type="button" className={styles.reset} onClick={reset}>
                새로 만들기
              </button>
            </div>
          </div>
        ) : (
          <div className={styles.placeholder}>
            <QrCode size={28} />
            <p>입력 후 생성하면 여기에 QR 코드와 URL 이 표시됩니다.</p>
          </div>
        )}
      </div>
    </div>
  );
}
