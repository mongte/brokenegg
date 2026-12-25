import { Webhook } from '@portone/server-sdk';
import { syncPaymentFromPortOne } from '@/entities/payment-request/api/sync-payment';

/**
 * 포트원 V2 웹훅 — 결제 상태의 최종 확정 경로.
 * 콘솔 「결제알림(Webhook) 관리」에 `<site>/api/portone/webhook` 을 등록하고, 발급된 secret 을
 * PORTONE_WEBHOOK_SECRET 에 넣는다. 로컬(localhost)로는 포트원이 보낼 수 없으므로 배포 환경에서 확인한다.
 *
 * 서명 검증은 원문 body 가 필요하다 → req.text() 로 읽고 JSON 파싱은 SDK 에 맡긴다.
 * 본문의 상태는 믿지 않고 paymentId 만 꺼내 포트원에서 다시 조회한다(syncPaymentFromPortOne).
 */
export const dynamic = 'force-dynamic';

const TRANSACTION_TYPES = new Set([
  'Transaction.Paid',
  'Transaction.Failed',
  'Transaction.Cancelled',
  'Transaction.PartialCancelled',
]);

export async function POST(req: Request) {
  const secret = process.env.PORTONE_WEBHOOK_SECRET;
  if (!secret) {
    // 아직 설정 전: 503 이면 포트원이 나중에 다시 보낸다.
    return new Response('webhook not configured', { status: 503 });
  }

  const body = await req.text();
  let webhook: Awaited<ReturnType<typeof Webhook.verify>>;
  try {
    webhook = await Webhook.verify(secret, body, Object.fromEntries(req.headers));
  } catch {
    console.warn('[portone-webhook] invalid signature');
    return new Response('invalid signature', { status: 400 });
  }

  if (
    typeof webhook.type !== 'string' ||
    !TRANSACTION_TYPES.has(webhook.type) ||
    !('data' in webhook) ||
    !webhook.data ||
    !('paymentId' in webhook.data) ||
    typeof webhook.data.paymentId !== 'string'
  ) {
    console.info('[portone-webhook] ignored', typeof webhook.type === 'string' ? webhook.type : 'unrecognized');
    return new Response('ignored', { status: 200 });
  }

  const result = await syncPaymentFromPortOne(webhook.data.paymentId, 'webhook');
  // 처리 결과를 한 줄 남긴다(개인정보 없음). 결제창 쪽 확인이 먼저 반영했으면 여기서는 바뀌는 게 없다.
  console.info(
    '[portone-webhook]',
    webhook.type,
    webhook.data.paymentId,
    result.ok ? `${result.paymentStatus}/${result.requestStatus}` : `error:${result.error}`,
  );
  if (!result.ok && result.error !== 'unknown_payment') {
    // 일시 오류(포트원 조회·DB) → 5xx 로 돌려보내 재시도를 받는다.
    return new Response('retry', { status: 500 });
  }
  // 우리 결제 요청이 아닌 결제(unknown_payment)는 재시도할 이유가 없다.
  return new Response('ok', { status: 200 });
}
