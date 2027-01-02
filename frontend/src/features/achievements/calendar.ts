const day = 86_400_000;

// Calendar keys already refer to the learner's Vietnamese day. UTC arithmetic avoids host timezone shifts.
export function activityCalendar(today: string, counts: Record<string, number>) {
  const start = Date.parse(today) - 364 * day;
  const leading = (new Date(start).getUTCDay() + 6) % 7;
  const cells = Array.from({ length: 365 }, (_, index) => {
    const date = new Date(start + index * day);
    const key = date.toISOString().slice(0, 10);
    const count = counts[key] ?? 0;
    return {
      key, count, month: date.getUTCMonth() + 1, first: date.getUTCDate() === 1,
      week: Math.floor((index + leading) / 7) + 1,
      row: (index + leading) % 7 + 2,
      level: count >= 10 ? 4 : count >= 5 ? 3 : count >= 2 ? 2 : count,
    };
  });
  return cells;
}
