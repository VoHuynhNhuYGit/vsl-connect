export type CaptionSource = 'speech' | 'sign';
export type RoomCaption = { source: CaptionSource; text: string };
export type SentenceDelivery = { pending: string[]; total: number };
export type ShareCaption = (caption: RoomCaption, delivery?: SentenceDelivery) => string[];

export const CAPTION_CHANNEL = 'vsl-captions-v1';
const MAX_TEXT_LENGTH = 240;

// Only retry channels that did not accept the message. A successful send
// queues bytes locally, it is not a receipt from the remote browser.
export function sendToChannels(caption: RoomCaption, recipients: string[],
  channelFor: (id: string) => RTCDataChannel | undefined): string[] {
  const message = JSON.stringify(caption);
  return recipients.filter(id => {
    const channel = channelFor(id);
    if (channel?.readyState !== 'open' || channel.bufferedAmount > 4096) return true;
    try { channel.send(message); return false; }
    catch { return true; }
  });
}

export function createCaption(source: CaptionSource, value: string): RoomCaption | null {
  const text = value.replace(/\s+/gu, ' ').trim().slice(0, MAX_TEXT_LENGTH);
  return text ? { source, text } : null;
}

export function readCaption(message: unknown): RoomCaption | null {
  if (typeof message !== 'string' || message.length > 1600) return null;
  try {
    const data = JSON.parse(message);
    if (!data || (data.source !== 'speech' && data.source !== 'sign') || typeof data.text !== 'string') return null;
    return createCaption(data.source, data.text);
  } catch {
    return null;
  }
}
