/**
 * resolveViewerSiteBase — 로컬 / dev(preview) / 상용 베이스 선택.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildViewerUrl,
  LOCAL_VIEWER_SITE_URL,
  PROD_VIEWER_SITE_URL,
  resolveViewerSiteBase,
} from './viewer-site-url';

describe('resolveViewerSiteBase', () => {
  it('local/dev-server style (no prod site URL) → local origin shaped base', () => {
    assert.equal(
      resolveViewerSiteBase({
        NODE_ENV: 'development',
      }),
      LOCAL_VIEWER_SITE_URL
    );
    assert.equal(
      resolveViewerSiteBase({
        NODE_ENV: 'development',
        requestOrigin: 'http://localhost:3001',
      }),
      'http://localhost:3001'
    );
    // unset must NOT fall back to production
    const local = resolveViewerSiteBase({ NODE_ENV: 'development' });
    assert.equal(local.includes('brokenegg.co.kr'), false);
  });

  it('explicit NEXT_PUBLIC_SITE_URL (dev host) wins over everything', () => {
    assert.equal(
      resolveViewerSiteBase({
        NEXT_PUBLIC_SITE_URL: 'https://brokenegg-dev.vercel.app/',
        VERCEL_ENV: 'production',
        NODE_ENV: 'production',
        requestOrigin: 'http://localhost:3000',
      }),
      'https://brokenegg-dev.vercel.app'
    );
  });

  it('Vercel preview uses VERCEL_URL when public site URL unset', () => {
    assert.equal(
      resolveViewerSiteBase({
        VERCEL_ENV: 'preview',
        VERCEL_URL: 'my-app-git-feat-xxx.vercel.app',
        NODE_ENV: 'production',
      }),
      'https://my-app-git-feat-xxx.vercel.app'
    );
  });

  it('production-style config → production base', () => {
    assert.equal(
      resolveViewerSiteBase({
        VERCEL_ENV: 'production',
        NODE_ENV: 'production',
      }),
      PROD_VIEWER_SITE_URL
    );
    assert.equal(
      resolveViewerSiteBase({
        NEXT_PUBLIC_SITE_URL: 'https://brokenegg.co.kr',
        NODE_ENV: 'production',
      }),
      'https://brokenegg.co.kr'
    );
  });
});

describe('buildViewerUrl with resolved bases', () => {
  it('keeps /<locale>/viewer/<id> on local base', () => {
    const base = resolveViewerSiteBase({ NODE_ENV: 'development' });
    assert.equal(
      buildViewerUrl(base, 'ko', 'poim'),
      'http://localhost:3000/ko/viewer/poim'
    );
  });

  it('keeps path form on prod base', () => {
    const base = resolveViewerSiteBase({ VERCEL_ENV: 'production', NODE_ENV: 'production' });
    assert.equal(
      buildViewerUrl(base, 'ko', 'poim'),
      'https://www.brokenegg.co.kr/ko/viewer/poim'
    );
  });
});
