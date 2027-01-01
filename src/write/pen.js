// Turns hand movement into pen strokes. Pinching thumb and index finger puts the
// pen down; letting go lifts it; a pause finishes the word. No DOM in here.
// Same units as the guitar: the mirrored camera frame is 1 tall.

import { HandTracker, dist } from '../hands.js';

export const PEN = {
  downRatio: 0.3, // pen down when the fingertips are closer than this × hand size
  upRatio: 0.44, // and up again beyond this
  upMs: 45, // ignore a single shaky frame
  lostHandMs: 300,
  pauseMs: 1700, // a pause this long finishes the word
  handGoneMs: 700, // sooner if the hand has left the picture
  tinyInk: 0.03, // less ink than this is an accidental pinch, not a word
};

export function bounds(strokes) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const stroke of strokes) {
    for (const { x, y } of stroke) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

export class AirPen {
  constructor() {
    this.tracker = new HandTracker({ lostMs: PEN.lostHandMs });
    this.hands = [];
    this.strokes = []; // finished strokes of the current word
    this.stroke = null; // the one being drawn
    this.hand = null; // the hand holding the pen
    this.idle = 0; // 0 to 1: how close the pause is to finishing the word
    this.lastInk = 0;
  }

  get ink() {
    return this.stroke ? [...this.strokes, this.stroke] : this.strokes;
  }

  // Thumb and index meet at the pen's nib.
  static nib(hand) {
    const [a, b] = [hand.points[4], hand.points[8]];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  static pinch(hand) {
    return dist(hand.points[4], hand.points[8]) / hand.size;
  }

  update(incoming, t) {
    const events = [];
    this.hands = this.tracker.update(incoming, t);
    if (this.hand && !this.hands.includes(this.hand)) {
      this.#lift(events);
      this.hand = null;
    }

    if (!this.stroke) {
      const pinching = this.hands.find((h) => h.seen === t && AirPen.pinch(h) < PEN.downRatio);
      if (pinching) {
        this.hand = pinching;
        this.stroke = [];
        this.openSince = null;
        events.push({ type: 'down' });
      }
    }

    if (this.stroke && this.hand.seen === t) {
      const ratio = AirPen.pinch(this.hand);
      this.stroke.push({ ...AirPen.nib(this.hand), ratio });
      this.lastInk = t;
      if (ratio <= PEN.upRatio) this.openSince = null;
      else {
        this.openSince ??= t;
        if (t - this.openSince >= PEN.upMs || ratio > PEN.upRatio * 1.5) this.#lift(events);
      }
    }

    this.#pause(t, events);
    return events;
  }

  // Drops the current word. Returns whether there was one.
  erase() {
    const had = this.ink.length > 0;
    this.strokes = [];
    this.stroke = null;
    this.idle = 0;
    return had;
  }

  #lift(events) {
    if (!this.stroke) return;
    // The fingers drift as they open: leave that little tail off the letter.
    while (this.stroke.length > 1 && this.stroke.at(-1).ratio > PEN.downRatio * 1.15) this.stroke.pop();
    this.strokes.push(this.stroke);
    this.stroke = null;
    events.push({ type: 'up' });
  }

  #pause(t, events) {
    if (this.stroke || this.strokes.length === 0) {
      this.idle = 0;
      return;
    }
    const wait = this.hands.length ? PEN.pauseMs : PEN.handGoneMs;
    this.idle = Math.min(1, (t - this.lastInk) / wait);
    if (this.idle < 1) return;
    const strokes = this.strokes;
    this.erase();
    const { w, h } = bounds(strokes);
    if (Math.hypot(w, h) >= PEN.tinyInk) events.push({ type: 'word', strokes });
  }
}
