/**
 * 결제 링크 토큰: 암호학적 난수 32바이트(256비트)를 base64url 로 → 43자.
 * 고객 계정 대신 이 토큰이 고객을 식별하므로 순번·추측 가능한 값을 쓰지 않는다.
 * DB 는 32자 이상만 받는다(payment_requests.token check).
 */
export const PAYMENT_TOKEN_BYTES = 32;

export function generatePaymentToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(PAYMENT_TOKEN_BYTES));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
