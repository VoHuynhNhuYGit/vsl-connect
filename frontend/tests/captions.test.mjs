import test from 'node:test';
import assert from 'node:assert/strict';
import { createCaption, readCaption, sendToChannels } from '../src/features/rooms/captions.ts';

test('serialize Vietnamese captions without losing diacritics', () => {
  for (const source of ['speech', 'sign']) {
    const caption = createCaption(source, '  Xin   chào\n bạn! ');
    assert.deepEqual(caption, { source, text: 'Xin chào bạn!' });
    assert.deepEqual(readCaption(JSON.stringify(caption)), caption);
  }
});

test('ignore empty, incomplete and unknown caption messages', () => {
  for (const raw of [null, 1, '{}', '{', 'null', '{"source":"chat","text":"a"}',
    '{"source":"sign","text":5}', '{"source":"speech","text":"  "}']) {
    assert.equal(readCaption(raw), null);
  }
});

test('bound displayed and incoming caption sizes independently', () => {
  assert.equal(createCaption('sign', 'à'.repeat(241)).text, 'à'.repeat(240));
  assert.equal(readCaption(JSON.stringify({ source: 'sign', text: 'a'.repeat(1600) })), null);
});

test('only retry unsent sentence recipients, even when someone joins during retry', () => {
  const caption = createCaption('sign', 'Xin viết ra giấy giúp tôi.');
  const sent = [];
  function channel(id) {
    return { readyState: 'open', bufferedAmount: 0, send(message) {
      assert.deepEqual(readCaption(message), caption);
      sent.push(id);
    } };
  }
  const peers = new Map([
    ['a', channel('a')],
    ['b', { ...channel('b'), readyState: 'connecting' }],
    ['c', { ...channel('c'), bufferedAmount: 4097 }],
    ['d', { ...channel('d'), send() { throw new Error('closed'); } }],
  ]);
  const attempt = ids => sendToChannels(caption, ids, id => peers.get(id));
  const pending = attempt(['a', 'b', 'c', 'd', 'missing']);
  assert.deepEqual(pending, ['b', 'c', 'd', 'missing']);
  assert.deepEqual(sent, ['a']);
  for (const id of ['b', 'c', 'd', 'new']) peers.set(id, channel(id));
  assert.deepEqual(attempt(pending), ['missing']);
  assert.deepEqual(sent, ['a', 'b', 'c', 'd']);
});
