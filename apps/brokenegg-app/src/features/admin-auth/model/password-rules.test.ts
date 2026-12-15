/**
 * 어드민 비밀번호 재설정 입력 규칙 (클라이언트·서버 액션 공용).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hasErrors, validateEmail, validateNewPassword } from './password-rules';

describe('validateNewPassword', () => {
  it('영문+숫자 8자 이상이고 확인이 같으면 통과', () => {
    assert.deepEqual(validateNewPassword('abcd1234', 'abcd1234'), {});
  });

  it('비어 있으면 두 칸 모두 에러', () => {
    const e = validateNewPassword('', '');
    assert.ok(e.password);
    assert.ok(e.confirm);
  });

  it('8자 미만', () => {
    assert.match(validateNewPassword('abc123', 'abc123').password ?? '', /8자/);
  });

  it('공백 포함은 거절(trim 하지 않음)', () => {
    assert.match(validateNewPassword('abcd 1234', 'abcd 1234').password ?? '', /공백/);
    assert.match(validateNewPassword(' abcd1234', ' abcd1234').password ?? '', /공백/);
  });

  it('영문만·숫자만은 거절', () => {
    assert.ok(validateNewPassword('abcdefgh', 'abcdefgh').password);
    assert.ok(validateNewPassword('12345678', '12345678').password);
  });

  it('72바이트 초과는 거절 (한글 3바이트)', () => {
    const long = 'a1' + '가'.repeat(24); // 2 + 72 바이트
    assert.match(validateNewPassword(long, long).password ?? '', /너무/);
  });

  it('확인 불일치는 confirm 칸에 붙는다', () => {
    const e = validateNewPassword('abcd1234', 'abcd12345');
    assert.equal(e.password, undefined);
    assert.match(e.confirm ?? '', /일치/);
  });
});

describe('validateEmail', () => {
  it('형식', () => {
    assert.equal(validateEmail('admin@brokenegg.co.kr'), undefined);
    assert.ok(validateEmail(''));
    assert.ok(validateEmail('admin'));
    assert.ok(validateEmail('admin@host'));
  });
});

describe('hasErrors', () => {
  it('값이 있는 키만 센다', () => {
    assert.equal(hasErrors({}), false);
    assert.equal(hasErrors({ password: undefined }), false);
    assert.equal(hasErrors({ password: 'x' }), true);
  });
});
