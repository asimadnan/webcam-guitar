// Follows up to two hands from frame to frame: steadies them, bridges short
// dropouts and works out which fingers are held out.

export const TIPS = [4, 8, 12, 16, 20];

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const clamp01 = (v) => Math.min(1, Math.max(0, v));

// One Euro filter: steady when a hand is still, quick when it moves.
class Smooth {
  constructor() {
    this.p = null;
    this.v = { x: 0, y: 0 };
  }
  next(raw, dt) {
    if (!this.p) {
      this.p = { x: raw.x, y: raw.y, z: raw.z ?? 0 };
      return this.p;
    }
    const alpha = (cutoff) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    const av = alpha(4);
    this.v = {
      x: this.v.x + av * ((raw.x - this.p.x) / dt - this.v.x),
      y: this.v.y + av * ((raw.y - this.p.y) / dt - this.v.y),
    };
    const a = alpha(2 + 16 * Math.hypot(this.v.x, this.v.y));
    this.p = {
      x: this.p.x + a * (raw.x - this.p.x),
      y: this.p.y + a * (raw.y - this.p.y),
      z: this.p.z + a * ((raw.z ?? 0) - this.p.z),
    };
    return this.p;
  }
}

function handSize(points) {
  // Two measures, because either one shrinks when the palm tilts.
  return Math.max(dist(points[0], points[9]), dist(points[5], points[17]) * 1.4);
}

// Curled fingers stay out of the way so one swipe is one pluck.
function playingTips(points) {
  const tips = [];
  if (dist(points[4], points[17]) > dist(points[3], points[17]) * 1.08) tips.push(4);
  for (const tip of [8, 12, 16, 20]) {
    if (dist(points[tip], points[0]) > dist(points[tip - 2], points[0]) * 1.08) tips.push(tip);
  }
  return tips.length ? tips : [8];
}

export class HandTracker {
  constructor({ lostMs = 300, lookaheadMs = 0 } = {}) {
    this.lostMs = lostMs; // keep a hand alive this long when tracking drops out
    this.lookaheadMs = lookaheadMs; // `reach` is where each fingertip will be this much later
    this.hands = [];
    this.nextHandId = 1;
    this.lastT = null;
  }

  // incoming: array of 21-point arrays, mirrored, in units of the frame height.
  // z is optional: how far a point is behind the wrist.
  update(incoming, t) {
    const dt = this.lastT === null ? 1 / 30 : Math.max(0.001, (t - this.lastT) / 1000);
    this.lastT = t;
    // The model sometimes reports one hand twice.
    const found = [];
    for (const points of incoming) {
      const size = handSize(points);
      const twin = found.some(
        (o) => [0, 5, 8, 17, 20].reduce((sum, i) => sum + dist(points[i], o[i]), 0) / 5 < size * 0.25,
      );
      if (!twin) found.push(points);
    }

    // Match by position rather than by left/right label, which can flip.
    const pairs = [];
    for (const hand of this.hands) {
      for (const points of found) {
        const d = (dist(hand.raw[0], points[0]) + dist(hand.raw[9], points[9])) / 2;
        pairs.push({ hand, points, d });
      }
    }
    pairs.sort((a, b) => a.d - b.d);
    const usedHands = new Set();
    const usedPoints = new Set();
    for (const { hand, points, d } of pairs) {
      if (d > 0.6 || usedHands.has(hand) || usedPoints.has(points)) continue;
      usedHands.add(hand);
      usedPoints.add(points);
      this.#move(hand, points, t);
    }
    this.hands = this.hands.filter((h) => t - h.seen <= this.lostMs);
    for (const points of found) {
      if (usedPoints.has(points) || this.hands.length >= 2) continue;
      const hand = {
        id: this.nextHandId++,
        filters: points.map(() => new Smooth()),
        reach: {},
        seen: t - dt * 1000,
      };
      this.#move(hand, points, t);
      hand.prevReach = hand.reach;
      this.hands.push(hand);
    }
    return this.hands;
  }

  #move(hand, points, t) {
    const dt = Math.max(0.001, (t - hand.seen) / 1000);
    hand.raw = points;
    hand.gap = dt * 1000;
    hand.points = points.map((p, i) => hand.filters[i].next(p, dt));
    hand.size = handSize(hand.points);
    hand.playing = playingTips(hand.points);
    hand.seen = t;
    hand.prevReach = hand.reach;
    hand.reach = {};
    for (const tip of TIPS) {
      const p = hand.points[tip];
      const v = hand.filters[tip].v;
      const ahead = this.lookaheadMs / 1000;
      hand.reach[tip] = { x: p.x + v.x * ahead, y: p.y + v.y * ahead };
    }
  }
}
