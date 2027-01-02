import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraRating, compareCameraStats } from '../src/features/practice/cameraStats.ts';

test('only targeted matches count, including the exact 80% boundary', () => {
  assert.equal(cameraRating({ attempts: 0, matches: 0, free: 20 }), 'free');
  assert.equal(cameraRating({ attempts: 5, matches: 4, free: 100 }), 'good');
  assert.equal(cameraRating({ attempts: 5, matches: 3, free: 100 }), 'practice');
  assert.equal(cameraRating({ attempts: 1, matches: 0 }), 'practice');
  assert.equal(cameraRating({ attempts: 1000, matches: 799 }), 'practice');
});

test('prioritizes low match rates and puts ungraded signs last', () => {
  const rows = [
    { name: 'A', attempts: 0, matches: 0 },
    { name: 'B', attempts: 2, matches: 2 },
    { name: 'C', attempts: 2, matches: 1 },
    { name: 'D', attempts: 6, matches: 3 },
  ];
  assert.deepEqual(rows.sort(compareCameraStats).map(row => row.name), ['D', 'C', 'B', 'A']);
});
