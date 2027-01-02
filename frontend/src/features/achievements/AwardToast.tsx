import { useEffect, useState } from 'react';
import { Award, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import './achievements.css';

export function AwardToast() {
  const [names, setNames] = useState('');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function announce(event: Event) {
      setNames(previous => [previous, (event as CustomEvent<string>).detail].filter(Boolean).join(' · '));
      clearTimeout(timer);
      timer = setTimeout(() => setNames(''), 7500);
    }
    window.addEventListener('vsl-badges-unlocked', announce);
    return () => { clearTimeout(timer); window.removeEventListener('vsl-badges-unlocked', announce); };
  }, []);
  if (!names) return null;
  return <aside className="award-toast" role="status">
    <div aria-hidden="true" className="award-confetti">
      {Array.from({ length: 18 }, (_, index) => <i key={index} style={{ left: `${index * 5.7}%`, animationDelay: `${(index % 4) * 90}ms` }} />)}
    </div>
    <Award size={32} aria-hidden="true" />
    <div><strong>Đã mở khóa huy hiệu!</strong><p>{names}</p>
      <Link to="/tai-khoan#thanh-tich" onClick={() => setNames('')}>Xem thành tích</Link>
    </div>
    <button type="button" aria-label="Đóng thông báo huy hiệu" onClick={() => setNames('')}><X size={19} /></button>
  </aside>;
}
