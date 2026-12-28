import test from 'node:test';
import assert from 'node:assert/strict';
import { GestureSession } from '../src/utils/gestureSession.ts';
import { gestureDetectionConfig } from '../src/config/gestureDetection.ts';

const camera = () => new GestureSession(gestureDetectionConfig.sequence);
const hand = Array(126).fill(.4);
const empty = Array(126).fill(0);
function send(session, count, frame, busy = false) {
  let batch;
  for (let i = 0; i < count; i++) batch = session.push(frame, busy);
  return batch;
}

test('independent sessions, held caption, release and deliberate repeat', () => {
  const a = camera(), b = camera();
  const first = send(a, 60, hand);
  assert.equal(a.accept(first.segment, 'a'), true);
  assert.equal(b.accept(send(b, 60, hand).segment, 'a'), true);
  assert.equal(a.accept(send(a, 60, hand).segment, 'a'), false);
  send(a, 8, empty, true);
  assert.equal(a.accept(send(a, 60, hand).segment, 'a'), true);
  assert.equal(b.accept(send(b, 60, hand).segment, 'a'), false);
  assert.equal(b.accept(first.segment, '-1'), false);
  a.reset();
  assert.equal(a.accept(send(a, 60, hand).segment, 'a'), true);
});

test('only observed frames count, interior gaps stay zero and release is excluded', () => {
  const a = camera();
  send(a, 8, hand);
  assert.equal(send(a, 8, empty), undefined);
  send(a, 6, hand);
  send(a, 3, empty);
  send(a, 6, hand);
  const batch = send(a, 8, empty);
  assert.equal(batch.frames.length, 15);
  assert.deepEqual(batch.frames.slice(6, 9), [empty, empty, empty]);
  assert.equal(a.length, 0);
  send(a, 20, hand);
  a.reset();
  assert.equal(send(a, 8, empty), undefined);
});

test('the next sign keeps its first frames while inference is busy', () => {
  const a = camera();
  send(a, 60, hand);
  send(a, 8, empty, true);
  send(a, 9, hand, true);
  send(a, 3, hand);
  const batch = send(a, 8, empty);
  assert.equal(batch.frames.length, 12);
  assert.equal(batch.segment, 1);
});

test('queue only the latest complete sign, drain once and discard on stop', () => {
  const a = camera();
  function captureWhileBusy() {
    assert.equal(send(a, 12, hand, true), undefined);
    assert.equal(send(a, 8, empty, true), undefined);
  }
  captureWhileBusy();
  captureWhileBusy();
  const queued = a.push(hand, false);
  assert.equal(queued.segment, 1);
  assert.equal(queued.frames.length, 12);
  assert.equal(a.length, 1);
  assert.equal(a.push(hand, false), undefined);
  captureWhileBusy();
  a.reset();
  assert.equal(a.push(hand, false), undefined);
  assert.equal(a.length, 1);
});
