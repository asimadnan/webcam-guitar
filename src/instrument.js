// Gesture logic: turns hand landmarks into strings and plucks. No DOM, camera or
// audio in here, so it can be tested with made-up hands.
//
// Units: the camera frame is 1 tall and `aspect` wide, already mirrored, so
// strings keep their place when the window is resized.

import { HandTracker, TIPS, clamp01, dist } from './hands.js';

export const NOTES = [
  { name: 'E', full: 'E2', freq: 82.41, color: '#F0997B' },
  { name: 'A', full: 'A2', freq: 110.0, color: '#FAC775' },
  { name: 'D', full: 'D3', freq: 146.83, color: '#C0DD97' },
  { name: 'G', full: 'G3', freq: 196.0, color: '#5DCAA5' },
  { name: 'B', full: 'B3', freq: 246.94, color: '#85B7EB' },
  { name: 'E', full: 'E4', freq: 329.63, color: '#AFA9EC' },
];

export const TUNING = {
  touchRatio: 0.38, // fingertips count as touching closer than this × hand size
  releaseRatio: 0.65, // and as pulled apart beyond this
  touchMs: 50,
  minLength: 0.24, // shortest string that can lock
  holdRadius: 0.035, // how far a fingertip may drift while "holding still"
  holdMs: 500,
  setHoldMs: 1200, // longer for a whole set, so you can pause while twisting it
  lostHandMs: 300, // keep a hand alive this long when tracking drops out
  touchLostMs: 900, // longer while hands touch, when they hide each other
  setFingers: 4, // this many matching fingertips touching makes a whole set
  setTouchRatio: 0.6,
  clapSpeed: 1.8, // how fast the palms close in on each other
  clapHandSpeed: 0.4, // and at least this much from each hand
  clapGap: 1.1, // palms this close, × hand size, have met
  clapApart: 1.7, // and are apart again beyond this
  minPluckSpeed: 0.35, // frame heights per second
  maxPluckSpeed: 3.2,
  sameWayMs: 300, // other fingers of a strumming hand don't re-pluck a string
  otherWayMs: 70,
  lookaheadMs: 25, // plucks fire slightly early to hide camera delay
  clearOfString: 0.06, // a new string can't be plucked until fingers leave it
};

// Where segment p→q crosses segment a→b: `u` along the string a→b, `t` along the move p→q.
export function crossing(p, q, a, b) {
  const r = { x: q.x - p.x, y: q.y - p.y };
  const s = { x: b.x - a.x, y: b.y - a.y };
  const d = r.x * s.y - r.y * s.x;
  if (Math.abs(d) < 1e-9) return null;
  const t = ((a.x - p.x) * s.y - (a.y - p.y) * s.x) / d;
  const u = ((a.x - p.x) * r.y - (a.y - p.y) * r.x) / d;
  return t > 0 && t <= 1 && u > 0.02 && u < 0.98 ? { u, t } : null;
}

// Twisting moves fingertips towards and away from the camera too.
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function distToString(p, s) {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const u = clamp01(((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / (dx * dx + dy * dy));
  return dist(p, { x: s.a.x + dx * u, y: s.a.y + dy * u });
}

export class Instrument {
  constructor() {
    this.tracker = new HandTracker({ lostMs: TUNING.lostHandMs, lookaheadMs: TUNING.lookaheadMs });
    this.hands = [];
    this.strings = [];
    this.history = []; // earlier sets of strings, for undo
    // What the hands are making: { state: 'touching' | 'stretching', whole, strands }.
    // One strand between two fingertips, or a whole set with one per finger.
    this.making = null;
    this.clapped = false; // true from a clap until the hands part
    this.lastPlucks = new Map();
    this.nextStringId = 1;
  }

  // hands: array of 21-point arrays. Returns what happened in this frame.
  update(hands, t) {
    const events = [];
    this.tracker.lostMs = this.making?.state === 'touching' ? TUNING.touchLostMs : TUNING.lostHandMs;
    this.hands = this.tracker.update(hands, t);
    this.#clap(t, events);
    this.#make(t, events);
    this.#pluck(t, events);
    return events;
  }

  // Takes back the last change, including a clear.
  undo() {
    this.making = null;
    if (this.history.length) this.strings = this.history.pop();
  }

  // Returns the strings that were removed.
  clear() {
    this.making = null;
    const removed = this.strings;
    if (removed.length) this.#change([]);
    return removed;
  }

  #change(strings) {
    this.history.push(this.strings);
    this.strings = strings;
  }

  #clap(t, events) {
    if (this.hands.length < 2) return;
    const [h1, h2] = this.hands;
    const size = (h1.size + h2.size) / 2;
    const palm = (h) => ({
      x: (h.points[0].x + h.points[9].x) / 2,
      y: (h.points[0].y + h.points[9].y) / 2,
      vx: (h.filters[0].v.x + h.filters[9].v.x) / 2,
      vy: (h.filters[0].v.y + h.filters[9].v.y) / 2,
    });
    if (h1.seen === t && h2.seen === t) {
      const [p, q] = [palm(h1), palm(h2)];
      const gap = Math.max(1e-6, dist(p, q));
      const [dx, dy] = [(q.x - p.x) / gap, (q.y - p.y) / gap];
      const from1 = p.vx * dx + p.vy * dy;
      const from2 = -(q.vx * dx + q.vy * dy);
      this.approach = { t, gap, speed: from1 + from2 };
      if (this.approach.speed >= TUNING.clapSpeed && Math.min(from1, from2) >= TUNING.clapHandSpeed) {
        this.fastApproach = t;
      }
      if (this.clapped && gap > size * TUNING.clapApart) this.clapped = false;
    }
    const last = this.approach;
    if (this.clapped || !last || t - (this.fastApproach ?? -Infinity) > 200) return;
    // Hands often vanish from tracking as they meet, so carry the movement on.
    const gap = last.gap - (last.speed * (t - last.t)) / 1000;
    if (last.gap > size * 2.2 || gap > size * TUNING.clapGap) return;
    this.clapped = true;
    this.fastApproach = undefined;
    events.push({ type: 'clap', strings: this.clear() });
  }

  #closestTips(h1, h2) {
    let best = null;
    for (const a of TIPS) {
      for (const b of TIPS) {
        const d = dist(h1.points[a], h2.points[b]);
        if (!best || d < best.d) best = { a, b, d };
      }
    }
    return best;
  }

  #make(t, events) {
    if (this.clapped) return;
    const m = this.making;
    if (!m) {
      if (this.hands.length < 2) {
        this.touchSince = null;
        return;
      }
      const [h1, h2] = this.hands;
      const near = this.#closestTips(h1, h2);
      if (near.d > ((h1.size + h2.size) / 2) * TUNING.touchRatio) {
        this.touchSince = null;
        return;
      }
      this.touchSince ??= t;
      if (t - this.touchSince < TUNING.touchMs) return;
      this.touchSince = null;
      // With six strings up, only a whole new set can be made.
      const full = this.strings.length >= NOTES.length;
      const note = Math.min(this.strings.length, NOTES.length - 1);
      this.making = { state: 'touching', h1, h2, whole: false, full, hold: 0, strands: [{ tipA: near.a, tipB: near.b, note }] };
      this.#place();
      if (!full) events.push({ type: 'touch', strands: this.making.strands });
      return;
    }

    if (!this.hands.includes(m.h1) || !this.hands.includes(m.h2)) {
      this.making = null;
      events.push({ type: 'cancel' });
      return;
    }
    // Fingertip positions are only trustworthy while both hands are in view.
    if (m.h1.seen !== t || m.h2.seen !== t) return;
    const size = (m.h1.size + m.h2.size) / 2;
    this.#place();
    if (m.state === 'touching') {
      if (!m.whole) this.#touchingOne(m, size, t, events);
      if (this.#length() <= size * TUNING.releaseRatio) return;
      if (m.full && !m.whole) {
        this.making = null;
        return;
      }
      if (m.whole) this.#orderSet(m, size);
      m.state = 'stretching';
      m.anchor = null;
      events.push({ type: 'stretch' });
      return;
    }

    const length = this.#length();
    if (length < size * TUNING.touchRatio) {
      m.state = 'touching';
      m.hold = 0;
      return;
    }
    m.longEnough = length >= TUNING.minLength;
    const ends = [m.strands.map(({ a }) => a), m.strands.map(({ b }) => b)];
    // One finger is easily misjudged when all ten are up, so average each hand's
    // fingers, and let the hand that moves most decide.
    const drift = (hand, i) => hand.reduce((sum, p, j) => sum + dist3(p, m.anchor.ends[i][j]), 0) / hand.length;
    const moved = m.anchor ? Math.max(...ends.map(drift)) : Infinity;
    if (moved >= TUNING.holdRadius || !m.longEnough) {
      m.anchor = { ends, t };
      m.hold = 0;
      return;
    }
    m.hold = clamp01((t - m.anchor.t) / (m.whole ? TUNING.setHoldMs : TUNING.holdMs));
    if (m.hold === 1) this.#lock(m, events);
  }

  #touchingOne(m, size, t, events) {
    const [strand] = m.strands;
    const near = this.#closestTips(m.h1, m.h2);
    if (near.d < dist(strand.a, strand.b) - size * 0.15) {
      strand.tipA = near.a;
      strand.tipB = near.b;
      this.#place();
    }
    const together = TIPS.filter((tip) => dist(m.h1.points[tip], m.h2.points[tip]) < size * TUNING.setTouchRatio);
    if (together.length < TUNING.setFingers) {
      m.togetherSince = null;
      return;
    }
    m.togetherSince ??= t;
    if (t - m.togetherSince < TUNING.touchMs) return;
    m.whole = true;
    m.strands = TIPS.map((tip, note) => ({ tipA: tip, tipB: tip, note }));
    this.#place();
    events.push({ type: 'touch', strands: m.strands });
  }

  // Lowest note on top, like the strings you add one by one. When the fingers are
  // level there is no top, so the thumb takes the lowest.
  #orderSet(m, size) {
    const height = ({ a, b }) => (a.y + b.y) / 2;
    const heights = m.strands.map(height);
    if (Math.max(...heights) - Math.min(...heights) < size * 0.4) return;
    m.strands.sort((p, q) => height(p) - height(q)).forEach((strand, note) => (strand.note = note));
  }

  #lock(m, events) {
    const made = m.strands.map(({ note, a, b }) => {
      const [left, right] = a.x <= b.x ? [a, b] : [b, a];
      const string = { id: this.nextStringId++, note, a: { ...left }, b: { ...right }, waiting: new Set() };
      for (const hand of this.hands) for (const tip of TIPS) string.waiting.add(`${hand.id}:${tip}`);
      return string;
    });
    // A whole set replaces what was there; a single string joins it.
    this.#change(m.whole ? made : [...this.strings, ...made]);
    this.making = null;
    made.forEach((string, i) => events.push({ type: 'lock', string, delayMs: i * 75 }));
  }

  #place() {
    const m = this.making;
    for (const strand of m.strands) {
      strand.a = m.h1.points[strand.tipA];
      strand.b = m.h2.points[strand.tipB];
    }
  }

  #length() {
    const { strands } = this.making;
    return strands.reduce((sum, { a, b }) => sum + dist(a, b), 0) / strands.length;
  }

  #pluck(t, events) {
    // Both hands are busy while a string is being made.
    const touches = [];
    const busy = this.making !== null;
    for (const hand of this.hands) {
      if (hand.seen !== t) continue;
      for (const string of this.strings) {
        for (const tip of TIPS) {
          const key = `${hand.id}:${tip}`;
          if (string.waiting.has(key)) {
            if (distToString(hand.points[tip], string) > TUNING.clearOfString) string.waiting.delete(key);
            continue;
          }
          if (busy || !hand.playing.includes(tip)) continue;
          const from = hand.prevReach[tip];
          const hit = from ? crossing(from, hand.reach[tip], string.a, string.b) : null;
          if (!hit) continue;

          const len = dist(string.a, string.b);
          const v = hand.filters[tip].v;
          const across = ((string.b.x - string.a.x) * v.y - (string.b.y - string.a.y) * v.x) / len;
          const speed = Math.abs(across);
          if (speed < TUNING.minPluckSpeed) continue;
          const dir = Math.sign(across);
          const range = TUNING.maxPluckSpeed - TUNING.minPluckSpeed;
          const strength = 0.3 + 0.7 * clamp01((speed - TUNING.minPluckSpeed) / range) ** 0.7;
          touches.push({ hand, string, u: hit.u, dir, strength, when: hit.t * hand.gap });
        }
      }
    }
    // A fast strum crosses several strings in one camera frame: keep them in the
    // order they were touched, with the real gap between them.
    touches.sort((a, b) => a.when - b.when);
    let first = null;
    for (const { hand, string, u, dir, strength, when } of touches) {
      const key = `${hand.id}:${string.id}`;
      const last = this.lastPlucks.get(key);
      if (last && t - last.t < (last.dir === dir ? TUNING.sameWayMs : TUNING.otherWayMs)) continue;
      this.lastPlucks.set(key, { t, dir });
      first ??= when;
      events.push({ type: 'pluck', string, u, dir, strength, delayMs: Math.min(60, when - first) });
    }
  }
}
