import Link from 'next/link';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import {
  STATUS_LABEL,
  buildPaymentLinkUrl,
  effectiveStatus,
  formatMoney,
  requestNumber,
  type Currency,
} from '@/entities/payment-request';
import type { PaymentEventRow, PaymentRequestDetail, PaymentRow, RefundRow } from '../model/queries';
import { CancelRequestForm } from './CancelRequestForm';
import { CopyLinkButton } from './CopyLinkButton';
import { RefundForm } from './RefundForm';
import { ResyncButton } from './ResyncButton';
import base from './payment-request.module.css';
import styles from './payment-detail.module.css';

interface Props {
  detail: PaymentRequestDetail;
  siteUrl: string;
  listHref: string;
}

const PAYMENT_STATUS_LABEL: Record<string, string> = {
  ready: '미완료',
  failed: '실패',
  paid: '결제완료',
  partial_cancelled: '부분환불',
  cancelled: '전액환불',
};

const REFUND_STATUS_LABEL: Record<string, string> = {
  requested: '처리 중',
  succeeded: '완료',
  failed: '실패',
};

const EVENT_LABEL: Record<string, string> = {
  'request.created': '결제 요청 발급',
  'request.canceled': '링크 취소',
  'checkout.started': '고객이 결제창 열기',
  'payment.paid': '결제 완료',
  'payment.failed': '결제 실패',
  'payment.mismatch': '금액 불일치로 결제 거부',
  'payment.duplicate': '중복 결제 감지',
  'payment.cancelled': '전액 환불 반영',
  'payment.partial_cancelled': '부분 환불 반영',
  'refund.requested': '환불 요청',
  'refund.succeeded': '환불 성공',
  'refund.failed': '환불 실패',
};

const ACTOR_LABEL: Record<string, string> = {
  customer: '고객 (결제창)',
  redirect: '고객 (결제 후 돌아옴)',
  webhook: '포트원 웹훅',
  system: '시스템',
};

const SUCCESS = new Set(['paid', 'partial_cancelled', 'cancelled']);

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('ko-KR', {
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Seoul',
  });

function actorText(actor: string): string {
  if (actor.startsWith('admin:')) return `관리자 ${actor.slice(6)}`;
  return ACTOR_LABEL[actor] ?? actor;
}

/** 이벤트 payload 에서 사람이 읽을 한 줄을 뽑는다. 모르는 키는 보여 주지 않는다. */
function eventText(e: PaymentEventRow, currency: Currency): string | null {
  const p = (e.payload ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  const money = (v: unknown) => (typeof v === 'number' ? formatMoney(v, currency) : null);
  const amount = money(p.amount);
  if (amount) parts.push(amount);
  const cancelled = money(p.cancelledAmount);
  if (cancelled) parts.push(`누적 환불 ${cancelled}`);
  if (typeof p.method === 'string') parts.push(p.method);
  if (typeof p.reason === 'string') parts.push(`사유: ${p.reason}`);
  if (p.requestWasOpen === false) parts.push('링크가 이미 닫힌 뒤 들어온 결제');
  if (typeof p.paymentId === 'string' && e.type !== 'request.created') parts.push(p.paymentId);
  return parts.length ? parts.join(' · ') : null;
}

export function PaymentRequestDetailView({ detail, siteUrl, listHref }: Props) {
  const { request: r, payments, refunds, events } = detail;
  const currency = r.currency as Currency;
  const status = effectiveStatus(r);
  const payUrl = buildPaymentLinkUrl(siteUrl, r.locale, r.token);
  const succeeded = payments.filter((p) => SUCCESS.has(p.status));
  const attempts = [...payments].reverse();
  const refundsByPayment = new Map<string, RefundRow[]>();
  for (const f of refunds) refundsByPayment.set(f.payment_id, [...(refundsByPayment.get(f.payment_id) ?? []), f]);

  // 관리자가 확인해야 하는 상황
  const paidAfterCancel = r.status === 'canceled' && succeeded.some((p) => p.amount > p.cancelled_amount);
  const duplicates = events.filter((e) => e.type === 'payment.duplicate');
  const mismatches = events.filter((e) => e.type === 'payment.mismatch');

  return (
    <div>
      <Link href={listHref} className={styles.back}>
        <ArrowLeft size={15} aria-hidden />
        결제 요청 목록
      </Link>

      <div className={styles.head}>
        <h1 className={styles.title}>{r.client_company}</h1>
        <span className={`${base.badge} ${base[`badge_${status}`] ?? ''}`}>{STATUS_LABEL[status]}</span>
      </div>
      <p className={styles.lead}>
        {r.title} · {formatMoney(r.amount, currency)} · 요청 번호 {requestNumber(r.id)}
      </p>

      <div className={styles.grid}>
        <div className={styles.col}>
          {paidAfterCancel ? (
            <div className={styles.alert} role="alert">
              <AlertTriangle size={18} className={styles.alertIcon} aria-hidden />
              <div>
                <strong>링크를 취소한 뒤 결제가 들어왔습니다.</strong>
                고객이 취소 전에 결제창을 열어 두었던 경우입니다. 고객과 확인한 뒤 오른쪽 「환불」로 돌려주세요.
              </div>
            </div>
          ) : null}
          {duplicates.length > 0 ? (
            <div className={styles.alert} role="alert">
              <AlertTriangle size={18} className={styles.alertIcon} aria-hidden />
              <div>
                <strong>같은 요청에 결제가 한 번 더 들어왔습니다.</strong>
                두 번째 결제는 이 화면에서 환불할 수 없습니다. 포트원 콘솔 「결제 내역」에서 아래 결제 ID 를 찾아 취소하세요:{' '}
                <span className={styles.mono}>
                  {duplicates
                    .map((e) => (e.payload as Record<string, unknown> | null)?.paymentId)
                    .filter((v): v is string => typeof v === 'string')
                    .join(', ')}
                </span>
              </div>
            </div>
          ) : null}
          {mismatches.length > 0 ? (
            <div className={styles.alert} role="alert">
              <AlertTriangle size={18} className={styles.alertIcon} aria-hidden />
              <div>
                <strong>금액이 요청과 다른 결제가 있었습니다.</strong>
                결제 완료로 인정하지 않았습니다. 포트원 콘솔에서 해당 결제를 확인하고 필요하면 취소하세요.
              </div>
            </div>
          ) : null}

          <section className={styles.section} aria-labelledby="sec-info">
            <h2 id="sec-info" className={styles.sectionTitle}>
              요청 정보
            </h2>
            <dl className={base.summary}>
              <dt>고객사</dt>
              <dd>{r.client_company}</dd>
              <dt>담당자</dt>
              <dd>{r.client_name || '—'}</dd>
              <dt>이메일</dt>
              <dd>{r.client_email || '—'}</dd>
              <dt>항목</dt>
              <dd>{r.title}</dd>
              <dt>금액</dt>
              <dd>
                {formatMoney(r.amount, currency)} ({currency})
              </dd>
              <dt>결제 화면 언어</dt>
              <dd>{r.locale === 'en' ? '영어' : '한국어'}</dd>
              <dt>발급</dt>
              <dd>{fmtDateTime(r.created_at)}</dd>
              <dt>만료</dt>
              <dd>{fmtDateTime(r.expires_at)}</dd>
              {r.paid_at ? (
                <>
                  <dt>결제</dt>
                  <dd>{fmtDateTime(r.paid_at)}</dd>
                </>
              ) : null}
              {r.canceled_at ? (
                <>
                  <dt>취소</dt>
                  <dd>
                    {fmtDateTime(r.canceled_at)}
                    {r.cancel_reason ? ` · ${r.cancel_reason}` : ''}
                  </dd>
                </>
              ) : null}
            </dl>
            {r.description ? <p className={styles.desc}>{r.description}</p> : null}
            {r.memo ? (
              <p className={styles.desc}>
                <span className={base.sub}>내부 메모</span>
                {r.memo}
              </p>
            ) : null}
          </section>

          <section className={styles.section} aria-labelledby="sec-attempts">
            <h2 id="sec-attempts" className={styles.sectionTitle}>
              결제 시도
            </h2>
            <p className={styles.sectionHint}>고객이 결제창을 열 때마다 한 줄씩 생깁니다. 성공은 요청당 한 번뿐입니다.</p>
            {attempts.length === 0 ? (
              <p className={base.hint}>아직 결제 시도가 없습니다.</p>
            ) : (
              <div className={base.tableCard}>
                <table className={base.table}>
                  <thead>
                    <tr>
                      <th>시각</th>
                      <th>상태</th>
                      <th>결제 수단</th>
                      <th className={base.num}>환불됨</th>
                      <th>비고</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attempts.map((p) => (
                      <AttemptRow key={p.id} p={p} currency={currency} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={styles.section} aria-labelledby="sec-events">
            <h2 id="sec-events" className={styles.sectionTitle}>
              처리 기록
            </h2>
            <p className={styles.sectionHint}>누가, 언제, 무엇을 했는지. 지우거나 고칠 수 없습니다.</p>
            {events.length === 0 ? (
              <p className={base.hint}>기록이 없습니다.</p>
            ) : (
              <ol className={styles.timeline}>
                {[...events].reverse().map((e) => {
                  const text = eventText(e, currency);
                  return (
                    <li key={e.id}>
                      <span className={styles.when}>{fmtDateTime(e.created_at)}</span>
                      <span>
                        <span className={styles.what}>{EVENT_LABEL[e.type] ?? e.type}</span>
                        {text ? <span className={styles.detailText}>{text}</span> : null}
                        <span className={styles.who}>{actorText(e.actor)}</span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>

        <div className={styles.col}>
          {r.status === 'pending' ? (
            <section className={styles.section} aria-labelledby="sec-link">
              <h2 id="sec-link" className={styles.sectionTitle}>
                결제 링크
              </h2>
              {status === 'expired' ? (
                <p className={base.hint}>만료된 링크입니다. 고객은 결제할 수 없습니다. 다시 받으려면 새로 발급하세요.</p>
              ) : (
                <div className={base.linkBox}>
                  <span className={base.linkText}>{payUrl}</span>
                  <CopyLinkButton url={payUrl} />
                </div>
              )}
              <CancelRequestForm requestId={r.id} clientCompany={r.client_company} />
            </section>
          ) : null}

          {succeeded.map((p) => (
            <RefundSection
              key={p.id}
              p={p}
              currency={currency}
              clientCompany={r.client_company}
              refunds={refundsByPayment.get(p.id) ?? []}
            />
          ))}

          {r.status !== 'pending' && succeeded.length === 0 ? (
            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>처리할 일 없음</h2>
              <p className={base.hint}>취소된 요청이며 결제된 금액이 없습니다.</p>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function AttemptRow({ p, currency }: { p: PaymentRow; currency: Currency }) {
  const note = p.failure_reason ?? (p.status === 'ready' ? '결제창을 닫았거나 진행 중' : null);
  return (
    <tr>
      <td className={base.nowrap}>{fmtDateTime(p.paid_at ?? p.created_at)}</td>
      <td>
        <span className={`${base.badge} ${p.status === 'paid' ? base.badge_paid : ''}`}>
          {PAYMENT_STATUS_LABEL[p.status] ?? p.status}
        </span>
      </td>
      <td>
        {[p.method, p.pg_provider].filter(Boolean).join(' · ') || '—'}
        {p.receipt_url ? (
          <>
            {' '}
            <a href={p.receipt_url} target="_blank" rel="noopener noreferrer" className={styles.extLink}>
              영수증<span className="sr-only"> (새 창)</span>
            </a>
          </>
        ) : null}
      </td>
      <td className={base.num}>{p.cancelled_amount > 0 ? formatMoney(p.cancelled_amount, currency) : '—'}</td>
      <td>
        {note ? <span className={styles.detailText}>{note}</span> : null}
        <span className={`${styles.mono} ${base.sub}`}>{p.portone_payment_id}</span>
      </td>
    </tr>
  );
}

function RefundSection({
  p,
  currency,
  clientCompany,
  refunds,
}: {
  p: PaymentRow;
  currency: Currency;
  clientCompany: string;
  refunds: RefundRow[];
}) {
  const cancellable = p.amount - p.cancelled_amount;
  const inFlight = refunds.some((f) => f.status === 'requested');
  return (
    <section className={styles.section} aria-labelledby={`sec-refund-${p.id}`}>
      <h2 id={`sec-refund-${p.id}`} className={styles.sectionTitle}>
        환불
      </h2>
      <dl className={styles.amounts}>
        <div>
          <dt>결제액</dt>
          <dd>{formatMoney(p.amount, currency)}</dd>
        </div>
        <div>
          <dt>환불됨</dt>
          <dd>{formatMoney(p.cancelled_amount, currency)}</dd>
        </div>
        <div>
          <dt>환불 가능</dt>
          <dd>{formatMoney(cancellable, currency)}</dd>
        </div>
      </dl>

      {cancellable <= 0 ? (
        <p className={styles.ok}>전액 환불된 결제입니다.</p>
      ) : inFlight ? (
        <p className={base.hint} role="status">
          처리 중인 환불이 있어 새로 환불할 수 없습니다. 오래 걸리면 「포트원에서 다시 조회」를 누르세요.
        </p>
      ) : (
        <RefundForm paymentId={p.id} currency={currency} cancellable={cancellable} clientCompany={clientCompany} />
      )}

      {refunds.length > 0 ? (
        <ol className={styles.timeline} aria-label="환불 내역">
          {[...refunds].reverse().map((f) => (
            <li key={f.id}>
              <span className={styles.when}>{fmtDateTime(f.completed_at ?? f.created_at)}</span>
              <span>
                <span className={styles.what}>
                  {formatMoney(f.amount, currency)} · {REFUND_STATUS_LABEL[f.status] ?? f.status}
                </span>
                <span className={styles.detailText}>{f.reason}</span>
                {f.failure_reason ? <span className={styles.who}>{f.failure_reason}</span> : null}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      <ResyncButton paymentId={p.id} />
    </section>
  );
}
