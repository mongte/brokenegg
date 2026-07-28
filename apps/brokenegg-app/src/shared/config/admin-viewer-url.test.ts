/**
 * buildViewerUrl — 업로드 QR 과 동일한 공개 뷰어 URL 규약.
 * 실행: pnpm run test:unit (또는 tsx --test 이 파일)
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildViewerUrl } from './viewer-site-url';

describe('buildViewerUrl', () => {
  it('builds /<locale>/viewer/<id> on the site base', () => {
    assert.equal(
      buildViewerUrl('https://brokenegg.co.kr', 'ko', 'poim'),
      'https://brokenegg.co.kr/ko/viewer/poim'
    );
    assert.equal(
      buildViewerUrl('https://brokenegg.co.kr', 'en', 'alpha-1'),
      'https://brokenegg.co.kr/en/viewer/alpha-1'
    );
  });

  it('strips trailing slash on base to avoid double-slash', () => {
    assert.equal(
      buildViewerUrl('https://brokenegg.co.kr/', 'ko', 'poim'),
      'https://brokenegg.co.kr/ko/viewer/poim'
    );
    assert.equal(
      buildViewerUrl('http://localhost:3000/', 'ko', 'demo'),
      'http://localhost:3000/ko/viewer/demo'
    );
  });

  it('does not invent alternate path schemes', () => {
    const url = buildViewerUrl('https://example.com', 'ko', 'x');
    assert.match(url, /\/ko\/viewer\/x$/);
    assert.equal(url.includes('/admin/'), false);
    assert.equal(url.includes('_shared'), false);
  });
});
