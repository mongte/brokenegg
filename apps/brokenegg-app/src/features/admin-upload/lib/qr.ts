import QRCode from 'qrcode';

/** 뷰어 URL 을 PNG data-URL QR 로 변환 (클라이언트/서버 공용). */
export async function toQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 512,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#ffffff' },
  });
}

/** 사람이 입력한 이름을 URL-safe id(slug)로 정규화. */
export function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}
