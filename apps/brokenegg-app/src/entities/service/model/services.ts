import type { Service } from './types';

export const services: Service[] = [
  {
    code: 'BE-01',
    tag: 'LIVE INTERACTIVE',
    category: 'Product Visualization',
    name: 'Egg One',
    image: '/images/services/egg-one-dpp.png',
    imageEn: '/images/services/egg-one-dpp-en.png',
    demoUrl: 'https://be-engine.web.app/',
  },
  {
    code: 'BE-02',
    tag: 'MEDIA ENGINE',
    category: 'Interactive 3D Media',
    name: 'Egg Two',
    image: '/images/services/egg-two-engine.png',
    imageEn: '/images/services/egg-two-engine-en.png',
    demoUrl: 'https://be-demo01.web.app',
  },
  {
    code: 'CUSTOM',
    tag: 'R&D LAB',
    category: 'Enterprise Solution',
    name: 'Custom Lab',
    image: '/images/services/custom-lab-forklift.jpg',
    imageEn: '/images/services/custom-lab-forklift-en.png',
    href: '/cases',
    cueLabel: 'CASES ▸',
  },
  {
    code: 'BE-XR',
    tag: 'VR/AR/MR',
    category: 'Industrial Training',
    name: 'XR Safety',
    image: '/images/services/xr-safety.png',
    imageEn: '/images/services/xr-safety-en.png',
    // 음소거 자동재생(브라우저 정책상 소리 자동재생은 차단되므로 mute=1로 보장)
    demoUrl:
      'https://www.youtube.com/embed/23-NOB2gDpw?autoplay=1&mute=1&playsinline=1&rel=0',
    previewKind: 'video',
  },
];
