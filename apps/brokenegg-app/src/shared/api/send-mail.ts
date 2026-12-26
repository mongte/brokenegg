import 'server-only';

/**
 * 관리자 수신함(DEMO_NOTIFY_EMAIL)으로 메일 1통을 보낸다(Resend). 상담 신청과 결제 알림이 함께 쓴다.
 *
 * 필요 환경변수
 * - RESEND_API_KEY     : Resend API 키 (https://resend.com → API Keys)
 * - DEMO_NOTIFY_EMAIL  : 알림을 받을 메일 주소(수신함)
 * - DEMO_FROM          : (선택) 발신 표기. 기본 'Broken Egg <onboarding@resend.dev>'
 *                        자체 도메인 발신은 Resend에서 도메인 인증 후 'noreply@brokenegg.co.kr' 등으로 교체.
 *   ※ 도메인 미인증(onboarding@resend.dev) 상태에서는 Resend 계정 소유자 메일로만 수신 가능.
 */
const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'Broken Egg <onboarding@resend.dev>';
const TIMEOUT_MS = 15_000;

export interface AdminMail {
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

export async function sendAdminMail(mail: AdminMail): Promise<SendMailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.DEMO_NOTIFY_EMAIL;
  if (!apiKey || !to) return { ok: false, error: 'not_configured' };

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
