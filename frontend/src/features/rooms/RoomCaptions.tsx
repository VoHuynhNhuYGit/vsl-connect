import { useId, type RefObject } from 'react';
import { Icon } from '../../components/ui/Icon';
import type { RoomCaption, ShareCaption } from './captions';
import { SignCaptions, SpeechCaptions } from './RoomCaptionSources';
import { SentenceCaptions } from './SentenceCaptions';
import type { Participant } from './roomApi';

export type CaptionLine = RoomCaption & { senderId: string; id: number; expires: number };

export function RoomCaptions({ lines, participants, selfId, roomCode, csrfToken, audioTrack, videoTrack, video,
  signCanvas, show, onToggle, speech, cameraCaption, onSpeech, onCameraCaption, onCaption }: {
  lines: CaptionLine[];
  participants: Participant[];
  selfId: string;
  audioTrack?: MediaStreamTrack;
  videoTrack?: MediaStreamTrack;
  video: RefObject<HTMLVideoElement>;
  signCanvas: RefObject<HTMLCanvasElement>;
  show: boolean;
  onToggle: () => void;
  speech: boolean;
  roomCode: string;
  csrfToken?: string;
  cameraCaption: 'word' | 'sentence' | null;
  onSpeech: () => void;
  onCameraCaption: (mode: 'word' | 'sentence') => void;
  onCaption: ShareCaption;
}) {
  const title = useId();
  const help = useId();
  const visible = lines.filter(line => participants.some(member => member.id === line.senderId));
  return <section className="room-captions" aria-labelledby={title}>
    <div className="room-captions-header">
      <h2 id={title}><Icon name="subtitles" /> Phụ đề trực tiếp</h2>
      <button type="button" className="room-caption-button" onClick={onToggle}>
        {show ? 'Ẩn phụ đề' : 'Hiện phụ đề'}
      </button>
    </div>
    {show && <div className="room-caption-display">
      {!visible.length && <p className="room-caption-placeholder">Phụ đề sẽ xuất hiện khi có người bật và chia sẻ.</p>}
      <div role="log" aria-label="Phụ đề trong phòng" aria-relevant="additions">
        {visible.map(line => <div className="room-caption-line" key={line.id}>
          <span>{line.senderId === selfId ? 'Bạn' : participants.find(member => member.id === line.senderId)?.display_name}
            {' · '}{line.source === 'speech' ? 'Giọng nói' : 'Ký hiệu'}</span>
          <p>{line.text}</p>
        </div>)}
      </div>
    </div>}
    <div className="room-caption-actions" aria-describedby={help}>
      <button type="button" className="room-caption-button" aria-pressed={speech} disabled={!audioTrack} onClick={onSpeech}>
        <Icon name="mic" /> Giọng nói
      </button>
      <button type="button" className="room-caption-button" aria-pressed={cameraCaption === 'word'} disabled={!videoTrack} onClick={() => onCameraCaption('word')}>
        <Icon name="sign_language" /> Ký hiệu tay
      </button>
      <button type="button" className="room-caption-button room-sentence-button" aria-pressed={cameraCaption === 'sentence'}
        disabled={!videoTrack || !csrfToken} onClick={() => onCameraCaption('sentence')}>
        <Icon name="short_text" /> Câu nói <span className="room-model-status">30 câu ký hiệu</span>
      </button>
    </div>
    {cameraCaption === 'sentence' && videoTrack && csrfToken && <SentenceCaptions key={videoTrack.id}
      recipients={participants.filter(p => p.id !== selfId).map(p => p.id)}
      video={video} track={videoTrack} roomCode={roomCode} clientId={selfId} csrfToken={csrfToken} onCaption={onCaption} />}
    <p id={help} className="room-caption-help">
      Giọng nói và ký hiệu tay tự chia sẻ phụ đề với cả phòng. Trình duyệt có thể gửi âm thanh tới dịch vụ nhận diện.
      VSL Connect nhận tọa độ bàn tay để nhận diện từ, thêm vai, khuỷu tay và cổ tay khi nhận diện câu.
    </p>
    {speech && audioTrack && <div className="room-caption-source-status"><SpeechCaptions key={audioTrack.id} track={audioTrack} onCaption={onCaption} /></div>}
    {cameraCaption === 'word' && videoTrack && <SignCaptions key={videoTrack.id} video={video} canvas={signCanvas} track={videoTrack} onCaption={onCaption} />}
  </section>;
}
