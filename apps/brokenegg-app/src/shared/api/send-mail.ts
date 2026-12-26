import 'server-only';

/**
 * 메일 1통을 보낸다(Resend). 상담 신청, 결제 관리자 알림, 고객 결제·환불 안내가 함께 쓴다.
 *
 * 필요 환경변수
 * - RESEND_API_KEY     : Resend API 키 (https://resend.com → API Keys)
 * - DEMO_NOTIFY_EMAIL  : 관리자 알림을 받을 메일 주소(수신함)
 * - DEMO_FROM          : (선택) 발신 표기. 기본 'Broken Egg <onboarding@resend.dev>'
 *                        운영은 인증된 도메인의 'Broken Egg <no-reply@brokenegg.co.kr>' 를 쓴다.
 *   ※ 기본값(onboarding@resend.dev)으로는 Resend 계정 소유자 메일로만 보낼 수 있다 → 고객 메일이 거절된다.
 */
const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'Broken Egg <onboarding@resend.dev>';
const TIMEOUT_MS = 15_000;

export interface Mail {
  subject: string;
  html: string;
  replyTo?: string;
  /** 같은 키로 24시간 안에 다시 보내면 Resend 가 새로 보내지 않는다. 같은 키면 본문도 같아야 한다. */
  idempotencyKey?: string;
}

export type SendMailResult =
  | { ok: true }
  | { ok: false; error: 'not_configured' | 'timeout' | 'network' }
  | { ok: false; error: 'rejected'; status: number; message?: string };

/** 관리자 수신함(DEMO_NOTIFY_EMAIL)으로 보낸다. */
export async function sendAdminMail(mail: Mail): Promise<SendMailResult> {
  const to = process.env.DEMO_NOTIFY_EMAIL;
  return to ? sendMail(to, mail) : { ok: false, error: 'not_configured' };
}

export async function sendMail(to: string, mail: Mail): Promise<SendMailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, error: 'not_configured' };

  let res: Response;
  try {
    res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(mail.idempotencyKey ? { 'Idempotency-Key': mail.idempotencyKey } : {}),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        from: process.env.DEMO_FROM || DEFAULT_FROM,
        to: [to],
        subject: mail.subject,
        html: mail.html,
        ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
      }),
    });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === 'TimeoutError';
    return { ok: false, error: timedOut ? 'timeout' : 'network' };
  }
  if (res.ok) return { ok: true };
  const detail = (await res.json().catch(() => ({}))) as { message?: string };
  return { ok: false, error: 'rejected', status: res.status, message: detail.message };
}
