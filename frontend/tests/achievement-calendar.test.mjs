import test from 'node:test';
import assert from 'node:assert/strict';
import { activityCalendar } from '../src/features/achievements/calendar.ts';

test('365 local days include leap day and end on the service date', () => {
  const cells = activityCalendar('2024-03-04', { '2024-02-29': 6, '2024-03-04': 10 });
  assert.equal(cells.length, 365);
  assert.equal(cells[0].key, '2023-03-06');
  assert.equal(cells.at(-1).key, '2024-03-04');
  assert.equal(cells.at(-1).row, 2);
  assert.equal(cells.at(-1).week, 53);
  const leap = cells.find(cell => cell.key === '2024-02-29');
  assert.equal(leap.row, 5);
  assert.equal(leap.level, 3);
  assert.equal(cells.at(-1).level, 4);
});

test('empty days and activity levels stay aligned across week boundaries', () => {
  const cells = activityCalendar('2027-01-05', { '2027-01-03': 1, '2027-01-04': 2 });
  const [sunday, monday, tuesday] = cells.slice(-3);
  assert.equal(monday.week, sunday.week + 1);
  assert.equal(monday.week, tuesday.week);
  assert.deepEqual([sunday.level, monday.level, tuesday.level], [1, 2, 0]);
});
