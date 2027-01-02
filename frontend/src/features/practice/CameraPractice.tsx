import { useCallback, useRef, useState } from 'react';
import { SignDetectionCamera } from '../../components/camera/SignDetectionCamera';
import { Icon } from '../../components/ui/Icon';
import { useAuthSession } from '../../context/ThemeContext';
import type { GesturePrediction } from '../../hooks/useGestureDetection';
import { apiRequest, useAdminResource } from '../../services/adminApi';
import { SaveLoginLink } from '../learning/Progress';
import { cameraRating, compareCameraStats, goodMatchPercent, type CameraResults } from './cameraStats';

const resultsPath = '/learning/camera-results';
const action = 'inline-flex min-h-10 items-center justify-center gap-1 rounded-lg px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 disabled:opacity-50 dark:text-emerald-300 dark:hover:bg-emerald-900/40';
const card = 'rounded-2xl border border-slate-200 bg-surface-card p-4 text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white sm:p-5';
const hint = 'text-sm leading-6 text-slate-600 dark:text-slate-300';
const dates = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'medium' });

type Attempt = { id: string; target_id: string | null; detected_id: string };

export function CameraPractice() {
  const { data: session, loading } = useAuthSession();
  if (!session) return <>
    {!loading && <div className="mb-4">
      <SaveLoginLink destination="/luyen-tap#camera">Đăng nhập để lưu lịch sử và xem thống kê ký hiệu</SaveLoginLink>
    </div>}
    <SignDetectionCamera mode="camera" />
  </>;
  return <AccountCamera key={session.user.id} csrf={session.csrf_token} />;
}

function AccountCamera({ csrf }: { csrf: string }) {
  const labels = useAdminResource<Record<string, string>>('/gesture/labels');
  const [target, setTarget] = useState('');
  const picker = useRef<HTMLSelectElement>(null);
  const [pages, setPages] = useState<number[]>([]);
  const before = pages[pages.length - 1];
  const { data, error, refresh, loading } = useAdminResource<CameraResults>(
    before ? `${resultsPath}?before=${before}` : resultsPath,
  );
  const [failed, setFailed] = useState<Attempt[]>([]);
  const [saving, setSaving] = useState(0);
  const [last, setLast] = useState<GesturePrediction | null>(null);

  const save = useCallback(async ({ id, ...body }: Attempt) => {
    setSaving(count => count + 1);
    try {
      await apiRequest(`${resultsPath}/${id}`, { method: 'PUT', body, csrfToken: csrf });
      refresh();
    } catch {
      setFailed(items => [...items, { id, ...body }]);
    } finally {
      setSaving(count => count - 1);
    }
  }, [csrf, refresh]);

  const record = useCallback((result: GesturePrediction) => {
    setLast(result);
    void save({ id: crypto.randomUUID(), detected_id: result.label_id, target_id: target || null });
  }, [save, target]);

  function chooseTarget(id: string) {
    setTarget(id);
    setLast(null);
    picker.current?.focus();
    picker.current?.scrollIntoView({ block: 'center' });
  }

  return <div className="space-y-5">
    <section className={card} aria-label="Mục tiêu luyện tập">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label htmlFor="practice-target" className="flex items-center gap-2 font-bold">
          <Icon name="track_changes" className="text-emerald-600 dark:text-emerald-300" />Ký hiệu muốn luyện
        </label>
        <select id="practice-target" ref={picker} value={target} disabled={!labels.data}
          onChange={event => { setTarget(event.target.value); setLast(null); }}
          className="min-h-11 w-full rounded-xl border border-slate-300 bg-surface-card px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-slate-600 dark:bg-slate-800 sm:w-64">
          <option value="">{labels.loading ? 'Đang tải ký hiệu…' : 'Luyện tự do'}</option>
          {Object.entries(labels.data ?? {}).sort((a, b) => a[1].localeCompare(b[1], 'vi')).map(([id, name]) =>
            <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      {labels.error && <p role="alert">Chưa tải được bộ ký hiệu. <button className={action} onClick={labels.refresh}>Thử lại</button></p>}
      <p className={`mt-2 ${hint}`}>{target
        ? 'Thực hiện ký hiệu rồi hạ tay ra khỏi khung trước khi thử lại.'
        : 'Chọn một ký hiệu để xem tỷ lệ khớp. Khi luyện tự do, bạn chỉ xem được số lần AI nhận ra từng ký hiệu.'}</p>
      <p className={hint}>Tự động lưu kết quả nhận diện vào tài khoản. Không lưu hình ảnh hay video.</p>
      {last && <p role="status" className="mt-2 font-semibold">
        {target ? (target === last.label_id ? 'Khớp mục tiêu' : 'Chưa khớp mục tiêu') : 'Luyện tự do'} · AI nhận ra “{last.label_name}”
      </p>}
    </section>

    <SignDetectionCamera mode="camera" onRecognition={record} />

    {saving > 0 && <p role="status" className={hint}>Đang lưu kết quả…</p>}
    {failed.length > 0 && <div role="alert" className={card}>
      Chưa lưu được {failed.length} lượt. Hãy thử lại trước khi rời trang.
      <button type="button" className={action} disabled={saving > 0} onClick={() => {
        setFailed([]);
        failed.forEach(item => void save(item));
      }}>Thử lưu lại</button>
    </div>}
    {error && <p role="alert" className={card}>Chưa tải được lịch sử. <button type="button" className={action} onClick={refresh}>Thử lại</button></p>}
    {!data && loading && <p role="status" className={hint}>Đang tải lịch sử…</p>}
    {data && <>
      <SignTable stats={data.stats} labels={labels.data} onPractice={chooseTarget} />
      <section className={card} aria-labelledby="camera-history" aria-busy={loading}>
        <h3 id="camera-history" className="text-lg font-bold">Lịch sử nhận diện bằng camera</h3>
        {!data.history.length && <p className={hint}>Chưa có lượt nhận diện nào được lưu.</p>}
        <ol className="mt-2 divide-y divide-slate-200 dark:divide-slate-700">
          {data.history.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <div>
              <p className="font-semibold">{item.target_name ?? 'Luyện tự do'} · AI nhận ra “{item.detected_name}”</p>
              <time className={hint} dateTime={item.recorded_at}>{dates.format(new Date(item.recorded_at))}</time>
            </div>
            {item.matched !== null && <span className={item.matched ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-300'}>
              {item.matched ? 'Khớp' : 'Chưa khớp'}
            </span>}
          </li>)}
        </ol>
        {(before || data.next_before) && <div className="flex justify-between gap-2">
          <button type="button" className={action} disabled={loading || !before} onClick={() => setPages(pages.slice(0, -1))}>Lượt mới hơn</button>
          <button type="button" className={action} disabled={loading || !data.next_before} onClick={() => {
            if (data.next_before) setPages([...pages, data.next_before]);
          }}>Lượt cũ hơn</button>
        </div>}
      </section>
    </>}
  </div>;
}

const ratings = {
  practice: { text: 'Cần luyện thêm', color: 'bg-amber-50 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200' },
  good: { text: 'Thực hiện tốt', color: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-400/15 dark:text-emerald-200' },
  free: { text: 'Chưa đánh giá', color: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200' },
};

function SignTable({ stats, labels, onPractice }: {
  stats: CameraResults['stats'];
  labels: Record<string, string> | null;
  onPractice: (id: string) => void;
}) {
  const [filter, setFilter] = useState('all');
  const rows = stats.filter(row => filter === 'all' || cameraRating(row) === filter).sort(compareCameraStats);
  return <section className={card} aria-labelledby="camera-stats">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 id="camera-stats" className="text-lg font-bold">Thống kê theo ký hiệu</h3>
      <select aria-label="Lọc theo đánh giá" value={filter} onChange={event => setFilter(event.target.value)}
        className="min-h-10 rounded-lg border border-slate-300 bg-surface-card px-3 text-sm dark:border-slate-600 dark:bg-slate-800">
        <option value="all">Tất cả ({stats.length})</option>
        {Object.entries(ratings).map(([key, rating]) => <option key={key} value={key}>
          {rating.text} ({stats.filter(row => cameraRating(row) === key).length})
        </option>)}
      </select>
    </div>
    <p className={`mt-2 ${hint}`}>Từ {goodMatchPercent}% lượt khớp mục tiêu được xếp vào nhóm “Thực hiện tốt”. Chỉ tính lượt AI nhận ra ký hiệu khi bạn đã chọn mục tiêu. Kết quả mang tính tham khảo.</p>
    {!rows.length ? <p className="mt-4 text-sm font-medium">{stats.length ? 'Chưa có ký hiệu trong nhóm này.' : 'Chọn ký hiệu và luyện bằng camera để bắt đầu thống kê.'}</p>
      : <div className="mt-4 max-h-96 overflow-auto rounded-xl border border-slate-200 dark:border-slate-700" tabIndex={0} role="region" aria-label="Bảng thống kê ký hiệu">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800">
            <tr>
              <th scope="col" className="px-2 py-3 sm:px-4">Ký hiệu</th>
              <th scope="col" className="px-1 py-3 sm:px-4">Tỷ lệ khớp</th>
              <th scope="col" className="px-2 py-3 sm:px-4">Đánh giá</th>
              <th scope="col" className="hidden px-3 py-3 sm:table-cell">Luyện tập</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
            {rows.map(row => {
              const rating = ratings[cameraRating(row)];
              const percent = row.attempts ? Math.floor(row.matches * 1000 / row.attempts) / 10 : null;
              const practice = labels?.[row.label_id] === row.name && <button type="button" className={`${action} whitespace-nowrap`}
                onClick={() => onPractice(row.label_id)} aria-label={`Luyện lại ${row.name}`}>Luyện lại</button>;
              return <tr key={`${row.label_id}-${row.name}`}>
                <th scope="row" className="px-2 py-3 font-semibold sm:px-4">
                  {row.name}
                  {row.free > 0 && <span className="mt-1 block text-xs font-normal">{row.free} lượt tự do</span>}
                </th>
                <td className="px-1 py-3 tabular-nums sm:px-4">
                  {percent === null ? '—' : <>
                    <strong>{percent.toLocaleString('vi-VN')}%</strong>
                    <span className="mt-1 block text-xs">{row.matches}/{row.attempts} lượt</span>
                  </>}
                </td>
                <td className="px-2 py-2 sm:px-4">
                  <span className={`inline-block rounded-xl px-2 py-1 text-xs font-semibold ${rating.color}`}>{rating.text}</span>
                  <div className="sm:hidden">{practice}</div>
                </td>
                <td className="hidden sm:table-cell">{practice}</td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>}
  </section>;
}
