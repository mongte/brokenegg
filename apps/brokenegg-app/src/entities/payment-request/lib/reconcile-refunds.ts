/**
 * 「처리 중(requested)」 환불 기록을 포트원의 실제 취소 내역과 맞춘다 (순수 계산).
 *
 * 필요한 이유: 환불 도중 응답이 끊기거나 PG 가 나중에 거절하면 기록이 requested 로 남고,
 * 처리 중인 환불이 있는 동안에는 새 환불을 막으므로 풀어 주지 않으면 영영 환불할 수 없다.
 */
export interface OpenRefund {
  id: string;
  amount: number;
  portone_cancellation_id: string | null;
  created_at: string;
}

export interface CancellationInfo {
  id: string;
  status: 'SUCCEEDED' | 'FAILED' | 'REQUESTED';
  totalAmount: number;
  requestedAt: string;
}

export interface RefundSettlement {
  refundId: string;
  status: 'succeeded' | 'failed';
  cancellationId?: string;
  failureReason?: string;
}

/** 이 시간이 지나도록 포트원에 취소 기록이 없으면 요청이 닿지 않은 것으로 본다. */
export const ORPHAN_AFTER_MS = 10 * 60 * 1000;
/** 우리 서버와 포트원의 시계 차이 허용치. */
const CLOCK_SKEW_MS = 60 * 1000;

const PG_REJECTED = 'PG 에서 취소가 거절되었습니다.';
const NOT_FOUND = '포트원에 취소 기록이 없습니다. 환불되지 않았으니 다시 시도하세요.';

/**
 * @param claimedIds 이 결제의 다른 환불 기록이 이미 쓰고 있는 취소 번호 (한 취소를 두 기록에 붙이지 않는다)
 */
export function planRefundSettlements(
  open: readonly OpenRefund[],
  cancellations: readonly CancellationInfo[],
  claimedIds: readonly string[],
  now: number
): RefundSettlement[] {
  const byId = new Map(cancellations.map((c) => [c.id, c]));
  const claimed = new Set(claimedIds);
  for (const r of open) if (r.portone_cancellation_id) claimed.add(r.portone_cancellation_id);

  const out: RefundSettlement[] = [];
  const settle = (refundId: string, c: CancellationInfo) => {
    if (c.status === 'SUCCEEDED') out.push({ refundId, status: 'succeeded', cancellationId: c.id });
    if (c.status === 'FAILED') out.push({ refundId, status: 'failed', cancellationId: c.id, failureReason: PG_REJECTED });
  };

  for (const r of open) {
    if (r.portone_cancellation_id) {
      const c = byId.get(r.portone_cancellation_id);
      if (c) settle(r.id, c);
      continue;
    }
    // 취소 번호를 받기 전에 끊긴 기록: 금액이 같고, 우리가 요청한 뒤에 생긴 취소를 찾는다.
    const createdAt = Date.parse(r.created_at);
    const match = cancellations.find(
      (c) =>
        !claimed.has(c.id) &&
        c.totalAmount === r.amount &&
        Date.parse(c.requestedAt) >= createdAt - CLOCK_SKEW_MS
    );
    if (match) {
      claimed.add(match.id);
      settle(r.id, match);
    } else if (now - createdAt > ORPHAN_AFTER_MS) {
      out.push({ refundId: r.id, status: 'failed', failureReason: NOT_FOUND });
    }
  }
  return out;
}
