/**
 * ListObjects XML 파서 — bare '%' 키가 URIError 없이 유지되는지 검증.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseListObjectsContents, unescapeXmlText } from './r2-list-parse';

describe('parseListObjectsContents', () => {
  it('keeps bare % in keys without throwing URIError', () => {
    const xml = `<?xml version="1.0"?>
<ListBucketResult>
  <Contents>
    <Key>poim/100%_done.zip</Key>
    <LastModified>2026-01-01T00:00:00.000Z</LastModified>
    <Size>42</Size>
  </Contents>
  <Contents>
    <Key>_shared/viewer.js</Key>
    <Size>1</Size>
  </Contents>
</ListBucketResult>`;
    const items = parseListObjectsContents(xml);
    assert.equal(items.length, 2);
    assert.equal(items[0].key, 'poim/100%_done.zip');
    assert.equal(items[0].size, 42);
    assert.equal(items[1].key, '_shared/viewer.js');
  });

  it('unescapes XML entities in keys only', () => {
    assert.equal(unescapeXmlText('a&amp;b'), 'a&b');
    const xml = `<Contents><Key>foo/a&amp;b.txt</Key><Size>3</Size></Contents>`;
    const items = parseListObjectsContents(xml);
    assert.equal(items[0].key, 'foo/a&b.txt');
  });
});
