type Point = { x: number; y: number };
type Landmarks = {
  poseLandmarks: Point[][];
  leftHandLandmarks: Point[][];
  rightHandLandmarks: Point[][];
};

// Use the identical source rectangle for the guide and the detector.
export function sentenceCrop(width: number, height: number) {
  const side = Math.min(width, height);
  return { x: (width - side) / 2, y: (height - side) / 2, side };
}

// Match the server's V2 motion check before uploading coordinates.
function handMoves(frames: number[][], start: number) {
  const xs: number[] = [], ys: number[] = [];
  const ascending = (a: number, b: number) => a - b;
  for (const frame of frames) {
    const [x, y, a, b] = frame;
    const span = Math.hypot(x - a, y - b);
    if (!(x || y) || !(a || b) || span <= .04) continue;
    const hand = frame.slice(start, start + 42);
    if (!hand.some(Boolean)) continue;
    const medianX = hand.filter((_, i) => i % 2 === 0).sort(ascending)[10];
    const medianY = hand.filter((_, i) => i % 2 === 1).sort(ascending)[10];
    xs.push((medianX - (x + a) / 2) / span);
    ys.push((medianY - (y + b) / 2) / span);
  }
  if (xs.length < Math.max(4, frames.length * .1)) return false;
  function range(values: number[]) {
    values.sort(ascending);
    const trim = Math.max(1, Math.floor(values.length / 10));
    return values[values.length - 1 - trim] - values[trim];
  }
  return Math.hypot(range(xs), range(ys)) >= .18;
}

// Preserve anatomical sides from the unmirrored image. Only send coordinates
// used by V2, ordered as VSL-GH points 9–14 and 95–136.
export function sentenceFrame(result: Landmarks): number[] {
  const frame: number[] = [];
  function add(point?: Point) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) frame.push(0, 0);
    else frame.push(point.x, point.y);
  }
  for (const index of [11, 12, 13, 14, 15, 16]) add(result.poseLandmarks[0]?.[index]);
  for (const hand of [result.leftHandLandmarks[0], result.rightHandLandmarks[0]]) {
    for (let i = 0; i < 21; i++) add(hand?.[i]);
  }
  return frame;
}

export function sentenceQuality(frames: number[][]) {
  if (frames.length < 8) return 'Chưa đủ khung hình. Hãy thực hiện trọn một câu rồi bấm Kết thúc.';
  const shoulders = frames.filter(([x, y, a, b]) =>
    (x || y) && (a || b) && Math.hypot(x - a, y - b) > .04).length;
  const hands = frames.filter(frame => frame.slice(12).some(value => value !== 0)).length;
  if (shoulders < frames.length * .6 || hands < frames.length * .35) {
    return 'Chưa thấy rõ hai vai và bàn tay. Lùi lại, tăng ánh sáng rồi thử lại.';
  }
  if (!handMoves(frames, 12) && !handMoves(frames, 54)) {
    return 'Chưa thấy tay di chuyển đủ rõ. Hãy thực hiện trọn một câu trong khung.';
  }
  return null;
}
