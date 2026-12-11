import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseStatusParam, sanitizeSearch } from './list-filter';

describe('parseStatusParam', () => {
  it('accepts known statuses only', () => {
    assert.equal(parseStatusParam('expired'), 'expired');
    assert.equal(parseStatusParam('paid'), 'paid');
    assert.equal(parseStatusParam('drop table'), undefined);
    assert.equal(parseStatusParam(undefined), undefined);
  });
});

describe('sanitizeSearch', () => {
  it('strips PostgREST filter syntax but keeps email chars', () => {
    assert.equal(sanitizeSearch('a,b)or(id.eq.1'), 'a b or id.eq.1');
    assert.equal(sanitizeSearch('buyer@example.com'), 'buyer@example.com');
    assert.equal(sanitizeSearch('  50%*off  '), '50 off');
  });
});
