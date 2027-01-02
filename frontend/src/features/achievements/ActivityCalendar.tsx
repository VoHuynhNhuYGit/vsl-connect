import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { activityCalendar } from './calendar';

const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'long', timeZone: 'UTC' });

export function ActivityCalendar({ today, activity }: { today: string; activity: Record<string, number> }) {
  const cells = activityCalendar(today, activity);
  const [selected, setSelected] = useState(cells.length - 1);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const showSelected = () => {
      const active = element.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      if (!active) return;
      const offset = active.getBoundingClientRect().left - element.getBoundingClientRect().left;
      if (offset < 0 || offset + active.offsetWidth > element.clientWidth) {
        element.scrollLeft += offset - element.clientWidth / 2;
      }
    };
    const observer = new ResizeObserver(showSelected);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const current = cells[selected];
  const label = (cell: typeof current) => `${dateFormat.format(new Date(cell.key))} · ${cell.count} lượt`;
  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const delta: Record<string, number> = { ArrowRight: 7, ArrowLeft: -7, ArrowUp: -1, ArrowDown: 1, Home: -365, End: 365 };
    if (!(event.key in delta)) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(cells.length - 1, index + delta[event.key]));
    scroller.current?.querySelectorAll('button')[next]?.focus();
  }
  return <section className="activity-calendar" aria-labelledby="activity-calendar-heading">
    <div className="award-line">
      <h3 id="activity-calendar-heading">{cells.filter(cell => cell.count).length} ngày hoạt động trong 12 tháng qua</h3>
      <span className="activity-key" aria-hidden="true">Ít {[0, 1, 2, 3, 4].map(value => <i data-level={value} key={value} />)} Nhiều</span>
    </div>
    <div className="activity-wrapper">
      <div className="activity-axis" aria-hidden="true"><span>T2</span><span>T4</span><span>T6</span><span>CN</span></div>
      <div className="activity-scroll" ref={scroller}>
        <div className="activity-grid" role="group" aria-label="Hoạt động từng ngày. Dùng các phím mũi tên để di chuyển.">
          {cells.filter(cell => cell.first && cell.week <= 52).map(cell =>
            <span key={cell.key} style={{ gridColumn: cell.week, gridRow: 1 }}>Th{cell.month}</span>)}
          {cells.map((cell, i) => <button key={cell.key} type="button" data-level={cell.level}
            style={{ gridColumn: cell.week, gridRow: cell.row }} title={label(cell)} aria-label={label(cell)}
            tabIndex={selected === i ? 0 : -1} aria-pressed={selected === i}
            onFocus={() => setSelected(i)} onClick={() => setSelected(i)} onKeyDown={event => move(event, i)} />)}
        </div>
      </div>
    </div>
    <div className="award-line award-caption">
      <output>{label(current)}</output>
      <span>Gồm ký hiệu đã đánh dấu, bài hoàn thành, lượt chơi và nhận diện camera · Giờ Việt Nam</span>
    </div>
  </section>;
}
