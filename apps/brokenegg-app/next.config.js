//@ts-check

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { composePlugins, withNx } = require('@nx/next');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const createNextIntlPlugin = require('next-intl/plugin');

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/**
 * @type {import('@nx/next/plugins/with-nx').WithNxOptions}
 **/
const nextConfig = {
  // Use this to set Nx-specific options
  // See: https://nx.dev/recipes/next/next-config-setup
  nx: {},
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
    ],
  },
  // NOTE: Poim export 는 single-thread 빌드(GODOT_THREADS_ENABLED=false)라
  // COOP/COEP cross-origin isolation 이 불필요 → headers() 제거함.
  // 멀티스레드 export 를 쓰게 되면 /:locale/viewer/:path* 에 COOP:same-origin + COEP:require-corp 재추가.

  // 어드민은 [locale] 하위에 있으므로(루트 layout 부재), 로케일 없는 /admin 진입을 기본 로케일로 보낸다.
  async redirects() {
    return [
      { source: '/admin', destination: '/ko/admin', permanent: false },
      { source: '/admin/:path*', destination: '/ko/admin/:path*', permanent: false },
    ];
  },
};

const plugins = [
  // Add more Next.js plugins to this list if needed.
  withNx,
];

module.exports = composePlugins(...plugins)(withNextIntl(nextConfig));
