import { useState } from 'react';
import { useAdminResource } from '../../services/adminApi';
import { Medal, tiers, type MedalInfo } from './Medal';

export function FriendBadges({ userId }: { userId: number }) {
  const [open, setOpen] = useState(false);
  const { data, error, refresh, loading } = useAdminResource<(MedalInfo & { pinned: boolean })[]>(`/friends/${userId}/badges`, open);
  return <details className="text-sm" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer py-2 font-semibold text-primary">Huy hiệu đã chia sẻ</summary>
    {loading ? <p role="status">Đang tải huy hiệu…</p> : error ?
      <p role="alert">Chưa tải được huy hiệu. <button className="underline" onClick={refresh}>Thử lại</button></p>
      : !data?.length ? <p>Chưa có huy hiệu được chia sẻ.</p>
      : <ul className="award-grid">{data.map(badge => <li key={badge.code}>
        <Medal badge={badge} pinned={badge.pinned} />
        <strong>{badge.name}</strong><small>{tiers[badge.tier]}{badge.pinned && ' · Đã ghim'}</small>
      </li>)}</ul>}
  </details>;
}
