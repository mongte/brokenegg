// 저장하는 질문·검색어·grep 패턴에서 비밀처럼 생긴 토큰을 가리는 공용 모듈.
// 두 곳이 따로 가리던 것을 한 곳으로 모았다: bwiki 호출 기록(wiki-index/cli.ts)은 경로 같은 긴 낱말까지 가려 기록이 쓸모없어졌고,
// 대화 기록 수집(usage/collect.ts)은 표식이 달라 같은 질문을 두 기록에서 맞춰 볼 수 없었다. 표식은 REDACTED 하나다.

/** 가린 자리 표식 */
export const REDACTED = '***'

/**
 * 비밀 모양 토큰을 가린다. 가리는 것:
 *   sk-/pk-/rk- 뒤에 영숫자·_- 20자 이상, ghp_ 류, github_pat_, AKIA/ASIA, xox[abeprs]-, AIza, JWT, -----BEGIN 줄,
 *   이름=값·이름: 값(password·passwd·secret·token·api key), 숫자와 영문이 섞인 24자 이상 영숫자 덩어리.
 * 가리지 않는 것: 슬래시·점·하이픈으로 이은 영문 낱말(경로, risk-free, sk-learn 처럼 짧은 sk- 낱말).
 */
export function maskSecrets(s: string): string {
  return s
    .replace(/-----BEGIN[^\n]*/g, REDACTED)
    .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{20,}/g, REDACTED)
    .replace(/\bgh[pousr]_[A-Za-z0-9]{10,}/g, REDACTED)
    .replace(/\bgithub_pat_[A-Za-z0-9_]{10,}/g, REDACTED)
    .replace(/\b(?:AKIA|ASIA)[0-9A-Z]{12,}/g, REDACTED)
    .replace(/\bxox[abeprs]-[A-Za-z0-9-]{8,}/g, REDACTED)
    .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, REDACTED)
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, REDACTED)
    .replace(/\b(password|passwd|secret|token|api[_-]?key|apikey)(\s*[=:]\s*)\S+/gi, `$1$2${REDACTED}`)
    .replace(/[A-Za-z0-9]{24,}/g, (m) => (/\d/.test(m) && /[A-Za-z]/.test(m) ? REDACTED : m))
}
