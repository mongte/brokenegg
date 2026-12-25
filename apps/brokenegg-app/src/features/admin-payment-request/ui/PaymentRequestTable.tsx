import Form from 'next/form';
import Link from 'next/link';
import {
  EFFECTIVE_STATUSES,
  STATUS_LABEL,
  buildPaymentLinkUrl,
  effectiveStatus,
  formatMoney,
  type Currency,
  type EffectivePaymentRequestStatus,
} from '@/entities/payment-request';
import type { ListPaymentRequestsResult } from '../model/queries';
import { CopyLinkButton } from './CopyLinkButton';
import { FilterPending } from './FilterPending';
import { SearchSubmit } from './SearchSubmit';
import styles from './payment-request.module.css';

interface Props {
  result: ListPaymentRequestsResult;
  /** 현재 페이지 경로 (필터 링크용). */
  basePath: string;
  siteUrl: string;
  status?: EffectivePaymentRequestStatus;
  q?: string;
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('ko-KR', { year: '2-digit', month: '2-digit', day: '2-digit', timeZone: 'Asia/Seoul' });

function filterHref(basePath: string, status?: string, q?: string) {
  const sp = new URLSearchParams();
  if (status) sp.set('status', status);
  if (q) sp.set('q', q);
  const s = sp.toString();
  return s ? `${basePath}?${s}` : basePath;
}

/** 결제 요청 목록. 만료는 저장값이 아니라 지금 시각 기준으로 계산해 보여 준다. */
export function PaymentRequestTable({ result, basePath, siteUrl, status, q }: Props) {
  const now = Date.now();

  return (
    <div className={styles.list}>
      <div className={styles.toolbar}>
        <nav className={styles.chips} aria-label="상태 필터">
          <Link
            href={filterHref(basePath, undefined, q)}
            className={`${styles.chip} ${!status ? styles.chipActive : ''}`}
            aria-current={!status ? 'page' : undefined}
          >
            전체
            <FilterPending />
          </Link>
          {EFFECTIVE_STATUSES.map((s) => (
            <Link
              key={s}
              href={filterHref(basePath, s, q)}
              className={`${styles.chip} ${status === s ? styles.chipActive : ''}`}
              aria-current={status === s ? 'page' : undefined}
            >
              {STATUS_LABEL[s]}
              <FilterPending />
            </Link>
          ))}
        </nav>
        <Form className={styles.search} action={basePath} role="search">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <input
            id="pr-search"
            name="q"
            type="search"
            aria-label="결제 요청 검색"
            defaultValue={q}
            className={styles.input}
            placeholder="고객사·담당자·이메일·항목"
            maxLength={100}
          />
          <SearchSubmit />
        </Form>
      </div>

      {!result.ok ? (
        <p className={styles.formError} role="alert">
          {result.error}
        </p>
      ) : (
        <div className={styles.tableCard}>
          {result.rows.length === 0 ? (
            <p className={styles.empty}>
              {status || q ? '조건에 맞는 결제 요청이 없습니다.' : '아직 결제 요청이 없습니다. 「새 결제 요청」에서 만드세요.'}
            </p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>발급일</th>
                  <th>고객사</th>
                  <th>항목</th>
                  <th className={styles.num}>금액</th>
                  <th>상태</th>
                  <th>만료</th>
                  <th>링크</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => {
                  const st = effectiveStatus(r, now);
                  const payUrl = buildPaymentLinkUrl(siteUrl, r.locale, r.token);
                  return (
                    <tr key={r.id}>
                      <td className={styles.nowrap}>{fmtDate(r.created_at)}</td>
                      <td>
                        <Link href={`${basePath}/${r.id}`} className={styles.rowLink}>
                          {r.client_company}
                        </Link>
                        {r.client_name || r.client_email ? (
                          <span className={styles.sub}>
                            {[r.client_name, r.client_email].filter(Boolean).join(' · ')}
                          </span>
                        ) : null}
                      </td>
                      <td>{r.title}</td>
                      <td className={styles.num}>{formatMoney(r.amount, r.currency as Currency)}</td>
                      <td>
                        <span className={`${styles.badge} ${styles[`badge_${st}`] ?? ''}`}>
                          {STATUS_LABEL[st]}
                        </span>
                      </td>
                      <td className={styles.nowrap}>{fmtDate(r.expires_at)}</td>
                      <td>
                        {st === 'pending' ? <CopyLinkButton url={payUrl} /> : <span className={styles.sub}>—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
      {result.ok && result.truncated ? (
        <p className={styles.note}>최근 {result.rows.length}건만 보입니다. 상태나 검색어로 좁혀 보세요.</p>
      ) : null}
    </div>
  );
}
