import { useEffect, useRef, useState, type RefObject } from 'react';
import { Icon } from '../../components/ui/Icon';
import { useGestureDetection } from '../../hooks/useGestureDetection';
import { createCaption, type RoomCaption } from './captions';
import { enableSignCapture } from './roomMedia';

type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null;
  start: (track: MediaStreamTrack) => void;
  abort: () => void;
};

function speechRecognition() {
  const browser = window as Window & {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

export function SpeechCaptions({ track, onCaption }: { track: MediaStreamTrack; onCaption: (caption: RoomCaption) => void }) {
  const [status, setStatus] = useState('Đang mở nhận diện giọng nói…');
  useEffect(() => {
    const SpeechRecognition = speechRecognition();
    if (!SpeechRecognition) {
      setStatus('Trình duyệt này chưa hỗ trợ nhận diện giọng nói.');
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'vi-VN';
    recognition.continuous = true;
    recognition.interimResults = false;
    let cancelled = false;
    let restart: ReturnType<typeof setTimeout>;

    function start() {
      if (cancelled || track.readyState !== 'live' || !track.enabled) return;
      try { recognition.start(track); }
      catch { setStatus('Không mở được nhận diện giọng nói. Hãy tắt rồi bật lại phụ đề giọng nói.'); }
    }

    recognition.onstart = () => setStatus('Đang nhận diện giọng nói tiếng Việt.');
    recognition.onresult = event => {
      if (cancelled || track.readyState !== 'live' || !track.enabled) return;
      const final: string[] = [];
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index];
        if (result.isFinal) final.push(result[0].transcript);
      }
      const caption = createCaption('speech', final.join(' '));
      if (caption) onCaption(caption);
    };
    recognition.onerror = event => {
      if (event.error === 'no-speech') return;
      recognition.onend = null;
      setStatus(event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Trình duyệt chưa cấp quyền nhận diện giọng nói hoặc dịch vụ không khả dụng.'
        : 'Nhận diện giọng nói bị gián đoạn. Hãy tắt rồi bật lại phụ đề giọng nói.');
    };
    recognition.onend = () => { restart = setTimeout(start, 600); };
    restart = setTimeout(start, 0);

    return () => {
      cancelled = true;
      clearTimeout(restart);
      recognition.onstart = recognition.onresult = recognition.onend = recognition.onerror = null;
      recognition.abort();
    };
  }, [track, onCaption]);
  return <p role="status">{status}</p>;
}

export function SignCaptions({ video, canvas, track, onCaption }: {
  video: RefObject<HTMLVideoElement>;
  canvas: RefObject<HTMLCanvasElement>;
  track: MediaStreamTrack;
  onCaption: (caption: RoomCaption) => void;
}) {
  const [startupError, setStartupError] = useState(false);
  const { startDetection, stopDetection, prediction, detectionError, isDetecting,
    detectedHands, frameQuality, isPredicting } = useGestureDetection(video, canvas, false);
  const emitted = useRef<typeof prediction>(null);
  useEffect(() => {
    let cancelled = false;
    const restoreCapture = enableSignCapture(track);
    const start = setTimeout(() => {
      if (track.readyState !== 'live' || !track.enabled) return;
      void startDetection('camera').catch(() => { if (!cancelled) setStartupError(true); });
    }, 0);
    const end = () => { cancelled = true; clearTimeout(start); stopDetection(); };
    track.addEventListener('ended', end);
    return () => { track.removeEventListener('ended', end); end(); restoreCapture(); };
  }, [startDetection, stopDetection, track]);
  useEffect(() => {
    if (!prediction || prediction.label_id === '-1'
      || track.readyState !== 'live' || !track.enabled) return;
    if (emitted.current === prediction) return;
    emitted.current = prediction;
    const caption = createCaption('sign', prediction.label_name);
    if (caption) onCaption(caption);
  }, [prediction, track, onCaption]);

  if (startupError || detectionError) {
    return <p role="status" className="room-caption-source-status">
      Nhận diện ký hiệu bị gián đoạn. Hãy kiểm tra kết nối rồi tắt và bật lại phụ đề ký hiệu.
    </p>;
  }
  return <div className="room-caption-source-status room-sign-feedback">
    <p role="status">{!isDetecting ? 'Đang tải bộ nhận diện ký hiệu…'
      : isPredicting ? 'Đang nhận diện ký hiệu…'
      : detectedHands ? `Đang theo dõi ${detectedHands} bàn tay. Hạ tay giữa các ký hiệu để tách từ.`
      : 'Đưa bàn tay vào khung hình để bắt đầu.'}</p>
    {frameQuality?.warning && <p className="room-sign-warning"><Icon name="lightbulb" />{frameQuality.warning}</p>}
    {prediction && <p>{prediction.label_id === '-1'
      ? 'Chưa nhận ra ký hiệu. Hãy thử lại.'
      : <>Kết quả gần nhất · <strong>{prediction.label_name}</strong> · Độ tin cậy {Math.round(prediction.confidence * 100)}%</>}</p>}
  </div>;
}
