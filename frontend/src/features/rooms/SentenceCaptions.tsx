import { useEffect, useRef, useState, type RefObject } from 'react';
import { FilesetResolver, HolisticLandmarker } from '@mediapipe/tasks-vision';
import { gestureDetectionConfig } from '../../config/gestureDetection';
import { ApiError } from '../../services/adminApi';
import { createCaption, type SentenceDelivery, type ShareCaption } from './captions';
import { predictSentence } from './roomApi';
import { sentenceCrop, sentenceFrame, sentenceQuality } from './sentenceFrames';
import labels from './sentenceLabels.json';

const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/holistic_landmarker/holistic_landmarker/float16/1/holistic_landmarker.task';
const MAX_SECONDS = 12;
const FPS = 15;

type Phase = 'loading' | 'failed' | 'ready' | 'countdown' | 'capturing' | 'predicting' | 'preview' | 'sending';

export function SentenceCaptions({ video, track, roomCode, clientId, csrfToken, recipients, onCaption }: {
  video: RefObject<HTMLVideoElement>;
  track: MediaStreamTrack;
  roomCode: string;
  clientId: string;
  csrfToken: string;
  recipients: string[];
  onCaption: ShareCaption;
}) {
  const detector = useRef<HolisticLandmarker | null>(null);
  const active = useRef<AbortController | null>(null);
  const timer = useRef<number>();
  const frames = useRef<number[][]>([]);
  const delivery = useRef<SentenceDelivery | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [attempt, setAttempt] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');

  function cancel() {
    window.clearTimeout(timer.current);
    active.current?.abort();
    active.current = null;
    frames.current = [];
    delivery.current = null;
  }

  useEffect(() => {
    const loader = new AbortController();
    function release() {
      loader.abort();
      cancel();
      detector.current?.close();
      detector.current = null;
    }
    function ended() {
      release();
      setPhase('failed');
      setError('Camera đã ngắt kết nối. Hãy bật lại camera.');
    }
    track.addEventListener('ended', ended);
    async function load() {
      setPhase('loading');
      setError('');
      try {
        const vision = await FilesetResolver.forVisionTasks(gestureDetectionConfig.mediaPipe.wasmUrl);
        const response = await fetch(MODEL_URL, { signal: loader.signal });
        if (!response.ok) throw new Error();
        const modelAssetBuffer = new Uint8Array(await response.arrayBuffer());
        if (loader.signal.aborted) return;
        const instance = await HolisticLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetBuffer }, runningMode: 'VIDEO',
        });
        if (loader.signal.aborted) { instance.close(); return; }
        detector.current = instance;
        setPhase('ready');
      } catch {
        if (loader.signal.aborted) return;
        setPhase('failed');
        setError('Không tải được bộ nhận diện chuyển động. Hãy kiểm tra kết nối và thử lại.');
      }
    }
    void load();
    return () => { track.removeEventListener('ended', ended); release(); };
  }, [track, attempt]);

  function reset(message = '') {
    cancel();
    setPreview('');
    setError(message);
    setPhase('ready');
  }

  async function finish() {
    const run = active.current;
    if (!run || run.signal.aborted) return;
    window.clearTimeout(timer.current);
    if (!track.enabled || track.readyState !== 'live') return reset();
    const clip = frames.current;
    frames.current = [];
    const warning = sentenceQuality(clip);
    if (warning) return reset(warning);
    setPhase('predicting');
    timer.current = window.setTimeout(() => reset('Phản hồi quá lâu. Hãy thử lại.'), 20000);
    try {
      const result = await predictSentence(roomCode, clientId, csrfToken, clip, run.signal);
      if (run.signal.aborted) return;
      window.clearTimeout(timer.current);
      active.current = null;
      setPreview(result.text);
      setPhase('preview');
    } catch (err) {
      if (!run.signal.aborted) reset(err instanceof ApiError ? err.message : 'Không nhận diện được câu. Hãy thử lại.');
    }
  }

  function start() {
    reset();
    const model = detector.current;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 360;
    const context = canvas.getContext('2d');
    if (!model || !context) return reset('Camera chưa sẵn sàng.');
    const run = new AbortController();
    active.current = run;
    const begins = performance.now() + 2000;
    let lastTime = -1;
    setPhase('countdown');
    const tick = () => {
      if (run.signal.aborted) return;
      const element = video.current;
      if (!track.enabled || track.readyState !== 'live' || !element || element.paused) {
        return reset('Không đọc được camera. Hãy bật lại camera.');
      }
      const now = performance.now();
      const elapsed = now - begins;
      if (elapsed < 0) {
        setSeconds(Math.ceil(-elapsed / 1000));
        timer.current = window.setTimeout(tick, 100);
        return;
      }
      if (elapsed >= MAX_SECONDS * 1000 || frames.current.length >= MAX_SECONDS * FPS) {
        void finish();
        return;
      }
      setPhase('capturing');
      setSeconds(Math.floor(elapsed / 1000));
      const { x, y, side } = sentenceCrop(element.videoWidth, element.videoHeight);
      if (side && element.readyState >= 2 && lastTime !== element.currentTime) {
        lastTime = element.currentTime;
        try {
          // Same square crop as the supplied webcam reference, before CSS mirroring.
          context.drawImage(element, x, y, side, side, 0, 0, 360, 360);
          const result = model.detectForVideo(canvas, now);
          frames.current.push(sentenceFrame(result));
        } catch {
          return reset('Không đọc được chuyển động. Hãy thử lại.');
        }
      }
      timer.current = window.setTimeout(tick, Math.max(5, 1000 / FPS - (performance.now() - now)));
    };
    tick();
  }

  function share() {
    const caption = createCaption('sign', preview);
    if (!caption || phase !== 'preview') return;
    if (!delivery.current && !recipients.length) {
      setError('Chưa có thành viên khác trong phòng. Bạn có thể gửi khi có người tham gia.');
      return;
    }
    // Freeze recipients at confirmation. Never replay a private preview to newcomers.
    const batch = delivery.current ?? { pending: recipients, total: recipients.length };
    delivery.current = batch;
    setError('');
    setPhase('sending');
    const send = (remaining: number) => {
      if (delivery.current !== batch) return;
      if (!track.enabled || track.readyState !== 'live') return reset();
      batch.pending = onCaption(caption, batch);
      if (!batch.pending.length) return reset();
      if (remaining > 0) {
        timer.current = window.setTimeout(() => send(remaining - 1), 400);
        return;
      }
      setError(`Chưa gửi được cho ${batch.pending.length}/${batch.total} thành viên. Hãy kiểm tra kết nối rồi gửi lại.`);
      setPhase('preview');
    };
    send(5);
  }

  return <div className="room-caption-source-status room-sign-feedback">
    <div role="status">
      {error && <p>{error}</p>}
      {phase === 'loading' && 'Đang tải bộ nhận diện vai và bàn tay…'}
      {phase === 'ready' && 'Giữ hai vai và bàn tay trong khung vuông màu xanh. Mỗi lượt thực hiện một câu, tối đa 12 giây.'}
      {phase === 'countdown' && `Bắt đầu sau ${seconds} giây…`}
      {phase === 'capturing' && `Đang nhận chuyển động · ${seconds}/${MAX_SECONDS} giây. Bấm Kết thúc khi xong câu.`}
      {phase === 'predicting' && 'Đang đối chiếu với 30 câu ký hiệu…'}
      {phase === 'sending' && 'Đang thử gửi câu qua kết nối của phòng…'}
      {phase === 'preview' && <>{!delivery.current && <p>Chỉ bạn thấy gợi ý này. Hãy kiểm tra trước khi gửi.</p>}
        <strong className="room-sentence-preview">{preview}</strong></>}
    </div>
    <div className="room-sentence-controls">
      {phase === 'failed' && track.readyState === 'live' &&
        <button type="button" className="room-caption-button" onClick={() => setAttempt(value => value + 1)}>Tải lại</button>}
      {phase === 'ready' && <button type="button" className="room-caption-button primary" onClick={start}>Bắt đầu ký hiệu</button>}
      {phase === 'capturing' && <button type="button" className="room-caption-button primary" onClick={() => void finish()}>Kết thúc</button>}
      {phase === 'preview' && <>
        <button type="button" className="room-caption-button primary" onClick={share}>{delivery.current ? 'Gửi lại' : 'Gửi vào phòng'}</button>
        <button type="button" className="room-caption-button" onClick={start}>Ký hiệu lại</button>
      </>}
      {['countdown', 'capturing', 'predicting', 'preview', 'sending'].includes(phase) &&
        <button type="button" className="room-caption-button" onClick={() => reset()}>{phase === 'sending' ? 'Dừng gửi lại' : 'Hủy'}</button>}
    </div>
    {(phase === 'ready' || phase === 'loading') && <details className="room-sentence-list">
      <summary>Xem {labels.length} câu được hỗ trợ</summary>
      <ol>{labels.map(label => <li key={label}>{label}</li>)}</ol>
    </details>}
  </div>;
}
