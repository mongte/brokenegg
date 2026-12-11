/**
 * 어드민 비밀번호 재설정 입력 규칙 — 클라이언트(UX)와 서버 액션(실제 방어)이 같은 함수를 쓴다.
 * 클라이언트 검사는 편의일 뿐이고, 서버 액션이 다시 검사해야 막힌다.
 */

export type NewPasswordField = 'password' | 'confirm';
export type NewPasswordErrors = Partial<Record<NewPasswordField, string>>;

export const PASSWORD_MIN_LENGTH = 8;
/** Supabase Auth(bcrypt)는 72바이트를 넘는 비밀번호를 거절한다. */
export const PASSWORD_MAX_BYTES = 72;

export function validateNewPassword(password: string, confirm: string): NewPasswordErrors {
  const errors: NewPasswordErrors = {};

  // 비밀번호는 trim 하지 않는다(사용자가 친 값과 달라진다) — 대신 공백을 거절한다.
  if (!password) {
    errors.password = '새 비밀번호를 입력해 주세요.';
  } else if ([...password].length < PASSWORD_MIN_LENGTH) {
    errors.password = `${PASSWORD_MIN_LENGTH}자 이상 입력해 주세요.`;
  } else if (/\s/.test(password)) {
    errors.password = '공백은 사용할 수 없습니다.';
  } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    errors.password = '영문과 숫자를 함께 사용해 주세요.';
  } else if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
    errors.password = '비밀번호가 너무 깁니다. 더 짧게 입력해 주세요.';
  }

  if (!confirm) {
    errors.confirm = '새 비밀번호를 한 번 더 입력해 주세요.';
  } else if (password !== confirm) {
    errors.confirm = '비밀번호가 일치하지 않습니다.';
  }

  return errors;
}

/** 형식만 본다. 실제 존재 여부는 Supabase 가 판단하고, 결과는 화면에 드러내지 않는다. */
export function validateEmail(email: string): string | undefined {
  if (!email) return '이메일을 입력해 주세요.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '이메일 형식이 올바르지 않습니다.';
  return undefined;
}

export function hasErrors(errors: object): boolean {
  return Object.values(errors).some(Boolean);
}
