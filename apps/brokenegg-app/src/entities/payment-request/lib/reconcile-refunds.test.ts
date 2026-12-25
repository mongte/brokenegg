import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ORPHAN_AFTER_MS, planRefundSettlements, type CancellationInfo, type OpenRefund } from './reconcile-refunds';

const T0 = Date.parse('2026-12-25T00:00:00Z');
const at = (ms: number) => new Date(T0 + ms).toISOString();
const refund = (o: Partial<OpenRefund> = {}): OpenRefund => ({
  id: 'r1',
  amount: 400,
  portone_cancellation_id: null,
  created_at: at(0),
  ...o,
});
const cancel = (o: Partial<CancellationInfo> = {}): CancellationInfo => ({
  id: 'c1',
  status: 'SUCCEEDED',
  totalAmount: 400,
  requestedAt: at(1000),
  ...o,
});

test('취소 번호가 있으면 그 취소의 결과를 따른다', () => {
  const r = [refund({ portone_cancellation_id: 'c1' })];
  assert.equal(planRefundSettlements(r, [cancel()], [], T0)[0].status, 'succeeded');
  assert.equal(planRefundSettlements(r, [cancel({ status: 'FAILED' })], [], T0)[0].status, 'failed');
});

test('PG 가 아직 처리 중이면 오래돼도 그대로 둔다', () => {
  const c = [cancel({ status: 'REQUESTED' })];
  const later = T0 + ORPHAN_AFTER_MS * 100;
  assert.deepEqual(planRefundSettlements([refund({ portone_cancellation_id: 'c1' })], c, [], later), []);
  assert.deepEqual(planRefundSettlements([refund()], c, [], later), []);
});

test('번호 없이 끊긴 환불은 금액·시각이 맞는 취소에 붙인다', () => {
  assert.deepEqual(planRefundSettlements([refund()], [cancel()], [], T0), [
    { refundId: 'r1', status: 'succeeded', cancellationId: 'c1' },
  ]);
});

test('금액이 다르거나, 요청 전이거나, 이미 다른 기록이 쓴 취소에는 붙이지 않는다', () => {
  assert.deepEqual(planRefundSettlements([refund()], [cancel({ totalAmount: 500 })], [], T0), []);
  assert.deepEqual(planRefundSettlements([refund()], [cancel({ requestedAt: at(-3_600_000) })], [], T0), []);
  assert.deepEqual(planRefundSettlements([refund()], [cancel()], ['c1'], T0), []);
});

test('취소 하나를 두 기록에 붙이지 않는다', () => {
  const plan = planRefundSettlements([refund(), refund({ id: 'r2' })], [cancel()], [], T0);
  assert.deepEqual(plan.map((p) => p.refundId), ['r1']);
});

test('포트원에 기록이 없으면 유예 시간이 지난 뒤에만 실패로 닫는다', () => {
  assert.deepEqual(planRefundSettlements([refund()], [], [], T0 + ORPHAN_AFTER_MS), []);
  assert.equal(planRefundSettlements([refund()], [], [], T0 + ORPHAN_AFTER_MS + 1)[0].status, 'failed');
});
