const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A drift-free countdown. It reads Date.now() on every tick, so a slow
 * interval or a background tab can never make the clock fall behind.
 */
export class Countdown {
  constructor({ targetTime, onTick, onComplete, interval = 100 }) {
    this.targetTime = targetTime;
    this.onTick = onTick;
    this.onComplete = onComplete;
    this.interval = interval;
    this.timerId = null;
    this.finished = false;
    this.lastKey = "";
  }

  start() {
    if (this.timerId !== null || this.finished) return;
    this.tick();
    if (!this.finished) {
      this.timerId = window.setInterval(() => this.tick(), this.interval);
    }
  }

  stop() {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  tick() {
    if (this.finished) return;

    const remaining = this.targetTime - Date.now();

    if (remaining <= 0) {
      this.finished = true;
      this.stop();
      this.onTick({ days: 0, hours: 0, minutes: 0, seconds: 0 });
      if (typeof this.onComplete === "function") this.onComplete();
      return;
    }

    // Math.ceil keeps "01" on screen for the whole last second and shows
    // all zeros at the exact target moment.
    const totalSeconds = Math.ceil(remaining / SECOND);
    const parts = {
      days: Math.floor(totalSeconds / (DAY / SECOND)),
      hours: Math.floor((totalSeconds % (DAY / SECOND)) / (HOUR / SECOND)),
      minutes: Math.floor((totalSeconds % (HOUR / SECOND)) / (MINUTE / SECOND)),
      seconds: totalSeconds % (MINUTE / SECOND),
    };

    const key = `${parts.days}:${parts.hours}:${parts.minutes}:${parts.seconds}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.onTick(parts);
    }
  }
}
