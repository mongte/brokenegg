/**
 * S3/R2 ListObjectsV2 XML → object meta (순수, server-only 없음).
 * ListObjectsV2 는 기본으로 Key 를 URL-encode 하지 않음 — bare '%' 가 있을 수 있어
 * decodeURIComponent 를 쓰면 URIError 로 전체 목록이 실패한다.
 */

export interface R2ObjectMeta {
  key: string;
  size?: number;
  lastModified?: string;
}

function parseXmlTag(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) out.push(m[1]);
  return out;
}

/** XML 텍스트 노드 엔티티만 복원. URL 디코딩은 하지 않는다. */
export function unescapeXmlText(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Contents 블록 단위로 Key/Size/LastModified 를 추출한다.
 * EncodingType=url 이 아닌 일반 응답 기준 (키 리터럴 유지).
 */
export function parseListObjectsContents(xml: string): R2ObjectMeta[] {
  const blocks = xml.split(/<Contents>/i).slice(1);
  const items: R2ObjectMeta[] = [];
  for (const block of blocks) {
    const end = block.indexOf('</Contents>');
    const body = end >= 0 ? block.slice(0, end) : block;
    const rawKey = parseXmlTag(body, 'Key')[0];
    if (!rawKey) continue;
    const sizeRaw = parseXmlTag(body, 'Size')[0];
    const lastModified = parseXmlTag(body, 'LastModified')[0];
    const size = sizeRaw !== undefined && sizeRaw !== '' ? Number(sizeRaw) : undefined;
    items.push({
      key: unescapeXmlText(rawKey),
      size: Number.isFinite(size) ? size : undefined,
      lastModified: lastModified ? unescapeXmlText(lastModified) : undefined,
    });
  }
  return items;
}
