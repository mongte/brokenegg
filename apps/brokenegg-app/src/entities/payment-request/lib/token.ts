/**
 * 결제 링크 토큰 모양: base64url 43자 (관리자 발급기 generatePaymentToken 이 만드는 형태).
 * 고객 페이지는 모양이 다르면 DB 를 조회하지 않고 바로 「찾을 수 없음」으로 처리한다.
 */
const PAYMENT_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function isPaymentTokenShape(token: string): boolean {
  return PAYMENT_TOKEN_RE.test(token);
}

/**
 * 고객에게 보여 주는 결제 요청 번호: uuid 앞 8자를 대문자로 (예: 3F2A9C1B).
 * 계정이 없으므로 환불·문의 때 결제 이메일과 함께 본인 확인에 쓴다. 식별용이지 비밀이 아니다.
 */
export function requestNumber(id: string): string {
  return id.replace(/-/g, '').slice(0, 8).toUpperCase();
}
