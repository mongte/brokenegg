/** HTML 메일 본문에 입력값이 태그로 들어가지 않도록 escape. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 알림 메일 공통 모양: 제목 + (소개) + 이름·값 표 + (덧붙임). introHtml·extraHtml 은 이미 안전한 HTML 이어야 한다. */
export function mailTable(
  title: string,
  rows: readonly (readonly [string, string])[],
  extraHtml = '',
  introHtml = ''
): string {
  const trs = rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:8px 12px;font-weight:700;color:#666;white-space:nowrap;vertical-align:top">${escapeHtml(k)}</td>` +
        `<td style="padding:8px 12px;color:#111;white-space:pre-wrap">${escapeHtml(v)}</td></tr>`
    )
    .join('');
  return (
    `<div style="font-family:system-ui,sans-serif;max-width:560px">` +
    `<h2 style="font-size:18px;margin:0 0 16px">${escapeHtml(title)}</h2>` +
    introHtml +
    `<table style="border-collapse:collapse;width:100%;border:1px solid #e0e0e0">${trs}</table>` +
    extraHtml +
    `</div>`
  );
}
