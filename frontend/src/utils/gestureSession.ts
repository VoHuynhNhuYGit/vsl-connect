type Limits = { minGestureFrames: number; maxGestureFrames: number; dropHandFrames: number };
type GestureBatch = { frames: number[][]; segment: number };

// One instance per camera. A sustained release separates intentional repetitions.
export class GestureSession {
  private frames: number[][] = [];
  private observed = 0;
  private missing = 0;
  private segment = 0;
  private last?: { segment: number; label: string };
  private pending?: GestureBatch;
  private limits: Limits;

  constructor(limits: Limits) { this.limits = limits; }
  get length() { return this.frames.length; }

  reset() {
    this.frames = [];
    this.observed = this.missing = 0;
    this.segment++;
    this.last = undefined;
    this.pending = undefined;
  }

  accept(segment: number, label: string) {
    if (label === '-1') {
      this.last = undefined;
      return false;
    }
    if (this.last?.segment === segment && this.last.label === label) return false;
    this.last = { segment, label };
    return true;
  }

  push(frame: number[], busy: boolean) {
    // Continue capturing during inference, but never build up a backlog of stale captions.
    const batch = this.collect(frame);
    if (busy) {
      if (batch) this.pending = batch;
      return;
    }
    const next = this.pending ?? batch;
    this.pending = this.pending ? batch : undefined;
    return next;
  }

  private collect(frame: number[]) {
    const { minGestureFrames, maxGestureFrames, dropHandFrames } = this.limits;
    const segment = this.segment;
    if (!frame.some(value => value !== 0)) {
      if (++this.missing !== dropHandFrames) return;
      this.segment++;
    } else {
      const gap = this.missing;
      this.missing = 0;
      // Only interior gaps are observations. Trailing silence closes the segment.
      if (this.frames.length) {
        for (let i = 0; i < gap; i++) this.frames.push(Array(frame.length).fill(0));
      }
      this.frames.push(frame);
      this.observed++;
      if (this.frames.length < maxGestureFrames) return;
    }
    const frames = this.frames;
    const ready = this.observed >= minGestureFrames;
    this.frames = [];
    this.observed = 0;
    if (ready) return { frames, segment };
  }
}
