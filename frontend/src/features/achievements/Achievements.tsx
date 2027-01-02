import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Flame, Pin, PinOff, Trophy, X } from 'lucide-react';
import { apiRequest } from '../../services/adminApi';
import { ActivityCalendar } from './ActivityCalendar';
import { Medal, tiers, type MedalInfo } from './Medal';

const categories = { learn: 'Học tập', camera: 'Camera', review: 'Ôn tập', days: 'Chuỗi ngày', secret: 'Bí mật' };
type Badge = MedalInfo & {
  category: keyof typeof categories;
  description: string;
  goal: number;
  progress: number;
  earned_at: string | null;
  xp: number;
};
type Settings = { pinned: string[]; share_with_friends: boolean };
type Profile = {
  badges: Badge[];
  settings: Settings;
  xp: number;
  today: string;
  streak: number;
  best_streak: number;
  activity: Record<string, number>;
  learned: number;
  correct_signs: number;
  mastered: number;
  rounds: number;
};
const base = '/learning/achievements';

export function Achievements({ csrf }: { csrf: string }) {
  const [data, setData] = useState<Profile>();
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError(false);
    const timer = setTimeout(() => {
      apiRequest<Profile>(base + '/sync', { method: 'POST', csrfToken: csrf, signal })
        .then(result => {
          if (signal.aborted) return;
          setData(result);
          if (window.location.hash === '#thanh-tich') document.getElementById('thanh-tich')?.scrollIntoView();
        })
        .catch(() => { if (!signal.aborted) setError(true); });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [csrf, retry]);

  return <section id="thanh-tich" className="account-card award-panel" aria-label="Thành tích cá nhân">
    {error ? <p role="alert">Chưa tải được thành tích. <button className="account-button account-button--quiet" onClick={() => setRetry(n => n + 1)}>Thử lại</button></p>
      : data ? <Showcase data={data} csrf={csrf} /> : <p role="status">Đang tải thành tích…</p>}
  </section>;
}

function Showcase({ data, csrf }: { data: Profile; csrf: string }) {
  const [settings, setSettings] = useState(data.settings);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState<Badge>();
  const pinned = settings.pinned;
  const earned = data.badges.filter(badge => badge.earned_at);
  const ordered = [...data.badges].sort((a, b) => {
    const rank = (badge: Badge) => pinned.includes(badge.code) ? pinned.indexOf(badge.code) : badge.earned_at ? 3 : 4;
    return rank(a) - rank(b) || (b.earned_at ?? '').localeCompare(a.earned_at ?? '')
      || b.progress / b.goal - a.progress / a.goal;
  });
  const visible = expanded ? ordered.filter(badge => filter === 'all' || badge.category === filter) : ordered.slice(0, 7);
  const xp = data.xp % 100;
  async function update(next: Settings) {
    setSaving(true);
    setError('');
    try {
      const saved = await apiRequest<Settings>(base + '/settings', { method: 'PUT', body: next, csrfToken: csrf });
      setSettings(saved);
    } catch { setError('Chưa lưu được tùy chọn. Hãy thử lại.'); }
    finally { setSaving(false); }
  }
  return <>
    <div className="award-line">
      <div className="award-title"><Trophy aria-hidden="true" size={22} />
        <h2>Thành tích</h2><span>{earned.length}/{data.badges.length}</span>
      </div>
      <button type="button" className="award-link" aria-expanded={expanded} aria-controls="award-list"
        onClick={() => { setExpanded(!expanded); setFilter('all'); }}>{expanded ? 'Thu gọn' : 'Xem tất cả'}</button>
    </div>
    <div className="award-overview">
      <div className="award-level">
        <div className="award-line"><strong>Cấp {1 + Math.floor(data.xp / 100)}</strong><span>{data.xp} XP</span></div>
        <progress aria-label="Kinh nghiệm trong cấp hiện tại" max={100} value={xp} />
        <small>Còn {100 - xp} XP để lên cấp</small>
      </div>
      <dl>
        <div><dt>Ký hiệu đã học</dt><dd>{data.learned}</dd></div>
        <div><dt>Ký hiệu đã khớp</dt><dd>{data.correct_signs}</dd></div>
        <div><dt>Đã thành thạo</dt><dd>{data.mastered}</dd></div>
        <div><dt>Lượt chơi</dt><dd>{data.rounds}</dd></div>
        <div><dt>Ngày liên tiếp</dt><dd><Flame size={19} aria-hidden="true" />{data.streak}</dd></div>
      </dl>
    </div>
    <div className="award-line award-caption">
      <span>Thành thạo khi khớp từ 80% sau ít nhất 5 lượt luyện cùng ký hiệu.</span>
      <span>Kỷ lục {data.best_streak} ngày liên tiếp</span>
    </div>
    {expanded && <div className="award-filter" role="group" aria-label="Lọc huy hiệu">
      {Object.entries({ all: 'Tất cả', ...categories }).map(([key, label]) => <button type="button" key={key}
        aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
    </div>}
    <div className="award-grid" id="award-list" data-preview={!expanded}>
      {visible.map(badge => <button key={badge.code} type="button" onClick={() => { setError(''); setSelected(badge); }}>
        <Medal badge={badge} pinned={pinned.includes(badge.code)} locked={!badge.earned_at} />
        <strong>{badge.name}</strong>
        <small>{pinned.includes(badge.code) ? 'Đã ghim' : badge.earned_at ? tiers[badge.tier] :
          badge.category === 'secret' ? 'Chưa mở khóa' : `${badge.progress}/${badge.goal}`}</small>
      </button>)}
    </div>
    <div className="award-line award-options">
      <span>Chọn huy hiệu để xem chi tiết · Đã ghim {pinned.length}/3</span>
      <label><input type="checkbox" checked={settings.share_with_friends} disabled={saving}
        onChange={e => void update({ ...settings, share_with_friends: e.target.checked })} />
        Cho bạn bè xem huy hiệu đã đạt</label>
    </div>
    {error && !selected && <p role="alert" className="text-error">{error}</p>}
    <ActivityCalendar today={data.today} activity={data.activity} />
    {selected && <BadgeDialog badge={selected} pinned={pinned} saving={saving} error={error}
      close={() => { setSelected(undefined); setError(''); }}
      toggle={() => void update({ ...settings, pinned: pinned.includes(selected.code)
        ? pinned.filter(code => code !== selected.code) : [...pinned, selected.code] })} />}
  </>;
}

function BadgeDialog({ badge, pinned, toggle, close, saving, error }: {
  badge: Badge; pinned: string[]; toggle: () => void; close: () => void; saving: boolean; error: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const isPinned = pinned.includes(badge.code);
  const full = !isPinned && pinned.length >= 3;
  const destination = badge.code === 'path_1' ? '/lo-trinh-hoc-tap'
    : badge.category === 'learn' ? '/tu-dien-ky-hieu' : badge.category === 'review' ? '/on-tap' : '/luyen-tap#camera';
  return <dialog className="award-dialog" ref={ref} onCancel={close} aria-labelledby="award-name">
    <button type="button" onClick={close} className="award-close" aria-label="Đóng chi tiết"><X size={20} /></button>
    <Medal badge={badge} locked={!badge.earned_at} pinned={isPinned} />
    <p>{categories[badge.category]} · {tiers[badge.tier]} · {badge.xp} XP</p>
    <h3 id="award-name">{badge.name}</h3>
    <p>{badge.description}</p>
    {badge.earned_at ? <>
      <p>Đạt ngày {new Date(badge.earned_at).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>
      <button type="button" className="account-button" disabled={saving || full} onClick={toggle}>
        {isPinned ? <PinOff size={17} /> : <Pin size={17} />}{isPinned ? 'Bỏ ghim' : 'Ghim lên hồ sơ'}
      </button>
      {full && <p>Hãy bỏ ghim một huy hiệu trước khi ghim thêm.</p>}
    </> : <>
      {badge.category !== 'secret' && <div>
        <progress aria-label="Tiến độ huy hiệu" value={badge.progress} max={badge.goal} />
        <p>Đã đạt {badge.progress}/{badge.goal} · Còn {badge.goal - badge.progress}</p>
      </div>}
      <Link to={destination} className="account-button">Tiếp tục luyện tập</Link>
    </>}
    {error && <p role="alert" className="text-error">{error}</p>}
  </dialog>;
}
