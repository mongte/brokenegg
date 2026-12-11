'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Lock } from 'lucide-react';
import { completeCheckoutAction, startCheckoutAction, type PortOneLaunch } from '../model/actions';
import {
  CHECKOUT_FIELD_ORDER,
  CHECKOUT_LIMITS,
  validateCheckout,
  type CheckoutErrors,
  type CheckoutField,
} from '../lib/validate-checkout';
import { CONSENT_KEYS, NO_CONSENTS, TERMS_VERSION, type ConsentKey } from '../lib/terms';
import styles from './checkout.module.css';

interface Props {
  token: string;
  /** 관리자가 발급 때 적은 담당자 이름·이메일 (있으면 미리 채운다). */
  defaultName: string;
  defaultEmail: string;
  /** 버튼에 보일 금액 문자열 (예: ₩3,300,000). */
  amountLabel: string;
  contactEmail: string;
  /** 모바일 리다이렉트로 돌아왔는데 결제가 안 된 경우 PG 메시지 (없으면 null). */
  initialFailure?: string | null;
}

type Notice = 'not_ready' | 'server' | 'network' | 'invalid' | 'payment_failed' | null;

const fieldId = (f: CheckoutField) => `pay-${f}`;
const errorId = (f: CheckoutField) => `pay-${f}-error`;

/**
 * 고객 결제 폼: 결제자 정보 + 결제 직전 고지(필수 동의 5개) + 결제 버튼.
 * 검증은 validateCheckout 하나를 서버 액션과 같이 쓴다. 금액은 이 폼에서 받지 않는다.
 */
export function CheckoutForm({
  token,
  defaultName,
  defaultEmail,
  amountLabel,
  contactEmail,
  initialFailure = null,
}: Props) {
  const t = useTranslations('pay');
  const router = useRouter();
  const locale = useLocale();
  const [payerName, setPayerName] = useState(defaultName);
  const [payerEmail, setPayerEmail] = useState(defaultEmail);
  const [consents, setConsents] = useState(NO_CONSENTS);
  const [errors, setErrors] = useState<CheckoutErrors>({});
  const [notice, setNotice] = useState<Notice>(initialFailure !== null ? 'payment_failed' : null);
  /** 결제창이 돌려준 PG 메시지 (카드 한도 초과 등). 결제 실패 안내 아래에 그대로 보여 준다. */
  const [pgMessage, setPgMessage] = useState<string | null>(initialFailure);
  const [pending, startTransition] = useTransition();
  const allRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);

  const allAgreed = CONSENT_KEYS.every((k) => consents[k]);
  const someAgreed = CONSENT_KEYS.some((k) => consents[k]);

  // 일부만 체크됐을 때 「전체 동의」를 중간 상태로 보여 준다 (indeterminate 는 속성으로만 설정 가능).
  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = someAgreed && !allAgreed;
  }, [someAgreed, allAgreed]);

  // 안내가 새로 뜨면 그 자리로 화면을 옮긴다. 결제창(팝업·모바일 리다이렉트)에서 돌아온 직후엔
  // 스크롤이 다른 곳에 있어 실패 안내를 못 보고 「아무것도 안 뜬다」로 느끼기 쉽다.
  useEffect(() => {
    if (notice) noticeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [notice, pgMessage]);

  const current = () => ({ payerName, payerEmail, consents });

  /** 한 칸만 다시 검사해 그 칸의 오류만 바꾼다. */
  const revalidate = (field: CheckoutField, next = current()) => {
    const code = validateCheckout(next).errors[field];
    setErrors((prev) => {
      if (prev[field] === code) return prev;
      const copy = { ...prev };
      if (code) copy[field] = code;
      else delete copy[field];
      return copy;
    });
  };

  const setConsent = (key: ConsentKey, checked: boolean) => {
    const next = { ...consents, [key]: checked };
    setConsents(next);
    // 체크하면 오류를 바로 지운다. 해제는 다시 제출할 때 알린다.
    if (checked) revalidate(`consent_${key}`, { payerName, payerEmail, consents: next });
  };

  const setAll = (checked: boolean) => {
    const next = Object.fromEntries(CONSENT_KEYS.map((k) => [k, checked])) as typeof consents;
    setConsents(next);
    if (checked) {
      setErrors((prev) => {
        const copy = { ...prev };
        for (const k of CONSENT_KEYS) delete copy[`consent_${k}`];
        return copy;
      });
    }
  };

  const focusFirst = (errs: CheckoutErrors) => {
    const first = CHECKOUT_FIELD_ORDER.find((f) => errs[f]);
    if (!first) return;
    const el = document.getElementById(fieldId(first));
    el?.focus();
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const errorText = (code: string) =>
    code === 'name_max' ? t('errors.name_max', { max: CHECKOUT_LIMITS.payerName }) : t(`errors.${code}`);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const { errors: errs } = validateCheckout(current());
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      focusFirst(errs);
      return;
    }

    startTransition(async () => {
      try {
        const res = await startCheckoutAction(token, current());
        if (res.ok) {
          await openPortOne(res.launch);
          return;
        }
        if (res.error === 'not_found' || res.error === 'not_payable') {
          // 그사이 결제·취소·만료됐다 → 서버가 상태 화면을 다시 그린다.
          router.refresh();
          return;
        }
        if (res.errors) {
          setErrors(res.errors);
          focusFirst(res.errors);
        }
        setNotice(res.error);
      } catch {
        setNotice('network');
      }
    });
  };

  /**
   * 포트원 결제창. PC 는 창 안(iframe)에서 끝나고 Promise 로 결과가 온다.
   * 모바일은 PG 페이지로 이동했다가 redirectUrl(이 페이지)로 돌아오며, 그때는 서버가 결과를 반영한다.
   * 어느 쪽이든 브라우저 결과는 믿지 않고 서버가 포트원에서 다시 조회한다(completeCheckoutAction).
   */
  const openPortOne = async (launch: PortOneLaunch) => {
    const PortOne = await import('@portone/browser-sdk/v2');
    const redirectUrl = `${window.location.origin}${window.location.pathname}`;
    const response = await PortOne.requestPayment({
      storeId: launch.storeId,
      channelKey: launch.channelKey,
      paymentId: launch.paymentId,
      orderName: launch.orderName,
      totalAmount: launch.totalAmount,
      currency: launch.currency,
      payMethod: 'CARD',
      customer: launch.customer,
      locale: locale === 'ko' ? 'KO_KR' : 'EN_US',
      redirectUrl,
    });
    // 리다이렉트 방식이면 여기로 돌아오지 않거나 undefined 가 온다.
    if (!response) return;

    const done = await completeCheckoutAction(token, response.paymentId ?? launch.paymentId);
    if (done.ok && done.paid) {
      router.refresh(); // 서버가 「결제 완료」 화면을 그린다.
      return;
    }
    if (response.code !== undefined || (done.ok && done.failed)) {
      setPgMessage(response.message ?? null);
      setNotice('payment_failed');
      return;
    }
    setNotice(done.ok ? 'server' : done.error === 'invalid' ? 'invalid' : 'server');
  };

  const textField = (
    field: 'payerName' | 'payerEmail',
    props: { label: string; placeholder: string; type: string; autoComplete: string; maxLength: number; help?: string },
    value: string,
    setValue: (v: string) => void
  ) => {
    const err = errors[field];
    const helpId = props.help ? `${fieldId(field)}-help` : undefined;
    return (
      <div className={styles.field}>
        <label htmlFor={fieldId(field)}>
          {props.label} <span aria-hidden="true">*</span>
        </label>
        <input
          id={fieldId(field)}
          name={field}
          type={props.type}
          autoComplete={props.autoComplete}
          inputMode={props.type === 'email' ? 'email' : undefined}
          spellCheck={false}
          maxLength={props.maxLength}
          placeholder={props.placeholder}
          value={value}
          required
          aria-invalid={err ? true : undefined}
          aria-describedby={[err ? errorId(field) : null, helpId].filter(Boolean).join(' ') || undefined}
          onChange={(e) => {
            setValue(e.target.value);
            // 이미 오류가 난 칸만 입력하는 동안 다시 검사한다.
            if (err) revalidate(field, { ...current(), [field]: e.target.value });
          }}
          onBlur={() => revalidate(field)}
        />
        {props.help ? (
          <p id={helpId} className={styles.help}>
            {props.help}
          </p>
        ) : null}
        {err ? (
          <p id={errorId(field)} className={styles.error} role="alert">
            {errorText(err)}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <fieldset className={styles.fieldset} disabled={pending}>
        <section className={styles.block} aria-labelledby="pay-payer-tag">
          <h2 id="pay-payer-tag" className={styles.tag}>
            {t('form.payerTag')}
          </h2>
          {textField(
            'payerName',
            {
              label: t('form.name'),
              placeholder: t('form.namePh'),
              type: 'text',
              autoComplete: 'name',
              maxLength: CHECKOUT_LIMITS.payerName * 2,
            },
            payerName,
            setPayerName
          )}
          {textField(
            'payerEmail',
            {
              label: t('form.email'),
              placeholder: t('form.emailPh'),
              type: 'email',
              autoComplete: 'email',
              maxLength: CHECKOUT_LIMITS.payerEmail,
              help: t('form.emailHelp'),
            },
            payerEmail,
            setPayerEmail
          )}
        </section>

        <section className={styles.block} aria-labelledby="pay-terms-tag">
          <h2 id="pay-terms-tag" className={styles.tag}>
            {t('form.termsTag')}
          </h2>
          <p className={styles.intro}>{t('form.termsIntro')}</p>

          <label className={`${styles.consent} ${styles.consentAll}`}>
            <input
              ref={allRef}
              type="checkbox"
              checked={allAgreed}
              onChange={(e) => setAll(e.target.checked)}
            />
            <span>{t('form.agreeAll')}</span>
          </label>

          <ul className={styles.terms}>
            {CONSENT_KEYS.map((key) => {
              const f = `consent_${key}` as const;
              const err = errors[f];
              return (
                <li key={key} className={styles.term}>
                  <label className={styles.consent}>
                    <input
                      id={fieldId(f)}
                      type="checkbox"
                      checked={consents[key]}
                      required
                      aria-invalid={err ? true : undefined}
                      aria-describedby={err ? errorId(f) : undefined}
                      onChange={(e) => setConsent(key, e.target.checked)}
                    />
                    <span>
                      <span className={styles.reqTag}>[{t('form.required')}]</span> {t(`terms.${key}.title`)}
                    </span>
                  </label>
                  <details className={styles.details}>
                    <summary>{t('form.more')}</summary>
                    <p>{t(`terms.${key}.body`)}</p>
                  </details>
                  {err ? (
                    <p id={errorId(f)} className={styles.error} role="alert">
                      {errorText(err)}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <p className={styles.version}>{t('form.termsVersion', { version: TERMS_VERSION })}</p>
        </section>

        {notice ? (
          <div ref={noticeRef} className={styles.notice} role={notice === 'not_ready' ? 'status' : 'alert'}>
            <p>{t(`errors.${notice}`)}</p>
            {notice === 'payment_failed' && pgMessage ? <p className={styles.pgMessage}>{pgMessage}</p> : null}
            {notice === 'not_ready' ? (
              <a href={`mailto:${contactEmail}`} className={styles.noticeLink}>
                {contactEmail}
              </a>
            ) : null}
          </div>
        ) : null}

        <button type="submit" className={`btn btn-primary ${styles.submit}`} aria-busy={pending || undefined}>
          <Lock size={15} aria-hidden="true" />
          {pending ? t('form.paying') : t('form.pay', { amount: amountLabel })}
        </button>
        <p className={styles.secure}>{t('form.secureNote')}</p>
      </fieldset>
    </form>
  );
}
