export type FeedbackCue =
  | 'send'
  | 'reply'
  | 'pending'
  | 'saved'
  | 'error'
  | 'task'
  | 'move'
  | 'open'
  | 'close'
  | 'navigate';
type Sample = FeedbackCue | 'listen-start' | 'listen-stop';

class SoundEngine {
  private current: HTMLAudioElement | null = null;
  private muted = false;

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.current?.pause();
  }

  play(sample: Sample) {
    if (this.muted) return;
    this.current?.pause();
    const audio = new Audio(`${import.meta.env.BASE_URL}sounds/${sample}.wav`);
    this.current = audio;
    void audio.play().catch(() => {});
  }

  click() {
    this.play('open');
  }
  toggle(on: boolean) {
    this.play(on ? 'open' : 'close');
  }
  check() {
    this.play('task');
  }
  resolve() {
    this.play('saved');
  }
  voice(active: boolean) {
    this.play(active ? 'listen-start' : 'listen-stop');
  }
  palette(open: boolean) {
    this.play(open ? 'open' : 'close');
  }
  pulseReply() {
    this.play('reply');
  }
  reset() {
    this.play('saved');
  }
}

export const sound = new SoundEngine();
