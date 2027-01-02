export type CameraSignStats = {
  label_id: string;
  name: string;
  attempts: number;
  matches: number;
  free: number;
};

export type CameraResults = {
  stats: CameraSignStats[];
  history: {
    id: number;
    target_name: string | null;
    detected_name: string;
    matched: boolean | null;
    recorded_at: string;
  }[];
  next_before: number | null;
};

export const goodMatchPercent = 80;

export function cameraRating({ attempts, matches }: CameraSignStats) {
  if (!attempts) return 'free';
  return matches * 100 >= attempts * goodMatchPercent ? 'good' : 'practice';
}

export function compareCameraStats(a: CameraSignStats, b: CameraSignStats) {
  const rate = (row: CameraSignStats) => row.attempts ? row.matches / row.attempts : 2;
  return rate(a) - rate(b) || b.attempts - a.attempts || a.name.localeCompare(b.name, 'vi');
}
