/**
 * 결제 직전 고지 — 필수 동의 항목과 버전.
 * 문구는 messages/<locale>.json 의 `pay.terms.<key>` 에 있고, 정본은 위키
 * 「카피 - 고객 결제 페이지」와 「결제 - 개요 (견적 결제 링크)」 §8 이다.
 *
 * 문구를 바꾸면 TERMS_VERSION 을 올린다. 결제 기록(payments.terms_version)에는
 * 고객이 그때 본 버전이 남으므로, 예전 버전 문구도 위키에 남겨 둔다.
 */
export const TERMS_VERSION = '2026-12-11-draft';

export const CONSENT_KEYS = ['delivery', 'copyright', 'hosting', 'refund', 'privacy'] as const;
export type ConsentKey = (typeof CONSENT_KEYS)[number];
export type Consents = Record<ConsentKey, boolean>;

export const NO_CONSENTS: Consents = {
  delivery: false,
  copyright: false,
  hosting: false,
  refund: false,
  privacy: false,
};
