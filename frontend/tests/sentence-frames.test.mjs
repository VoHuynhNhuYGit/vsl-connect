import test from 'node:test';
import assert from 'node:assert/strict';
import { sentenceCrop, sentenceFrame, sentenceQuality } from '../src/features/rooms/sentenceFrames.ts';

const pose = Array.from({ length: 33 }, (_, index) => ({ x: index / 40, y: .4 }));
pose[11] = { x: .7, y: .45 };
const left = Array.from({ length: 21 }, (_, index) => ({ x: .6, y: index / 30 }));
const right = left.map(point => ({ ...point, x: .3 }));

test('V2 frame order matches shoulders, elbows, wrists and anatomical left/right hands', () => {
  const frame = sentenceFrame({ poseLandmarks: [pose], leftHandLandmarks: [left], rightHandLandmarks: [right] });
  assert.equal(frame.length, 96);
  assert.deepEqual(frame, [...pose.slice(11, 17), ...left, ...right].flatMap(p => [p.x, p.y]));
});

test('preserve a missing side and reject short clips or missing shoulders/hands', () => {
  const one = sentenceFrame({ poseLandmarks: [pose], leftHandLandmarks: [], rightHandLandmarks: [right] });
  assert.deepEqual(one.slice(12, 54), Array(42).fill(0));
  const empty = sentenceFrame({ poseLandmarks: [], leftHandLandmarks: [], rightHandLandmarks: [] });
  assert.deepEqual(empty, Array(96).fill(0));
  assert.ok(sentenceQuality(Array(7).fill(one)));
  assert.match(sentenceQuality(Array(8).fill(one)), /di chuyển/);
  const moving = Array.from({ length: 12 }, (_, i) =>
    one.map((v, j) => j >= 54 && j % 2 === 0 ? v + i * .02 : v));
  assert.equal(sentenceQuality(moving), null);
  assert.match(sentenceQuality(moving.map((_, i) => i === 5 ? moving[11] : one)), /di chuyển/);
  assert.match(sentenceQuality(moving.map((_, i) => one.map(v => v ? v + i * .01 : 0))), /di chuyển/);
  assert.ok(sentenceQuality([...Array(5).fill(empty), ...Array(5).fill(one)]));
  const noHands = sentenceFrame({ poseLandmarks: [pose], leftHandLandmarks: [], rightHandLandmarks: [] });
  assert.ok(sentenceQuality([...Array(7).fill(noHands), ...Array(3).fill(one)]));
});

test('the guide covers exactly the center square for landscape, portrait and square cameras', () => {
  assert.deepEqual(sentenceCrop(1280, 720), { x: 280, y: 0, side: 720 });
  assert.deepEqual(sentenceCrop(720, 1280), { x: 0, y: 280, side: 720 });
  assert.deepEqual(sentenceCrop(360, 360), { x: 0, y: 0, side: 360 });
});
