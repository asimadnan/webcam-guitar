import test from 'node:test';
import assert from 'node:assert/strict';
import { Instrument, NOTES, crossing } from '../src/instrument.js';
import { clapHand, openHand } from './hand.js';

// A pointing hand, relative to the index fingertip. side 1 comes in from the left.
const SHAPE = [
  [-95, 120], [-62, 112], [-38, 96], [-26, 78], [-16, 62], [-52, 62], [-30, 36], [-14, 17], [0, 0],
  [-66, 52], [-44, 34], [-36, 48], [-46, 60], [-80, 56], [-62, 42], [-54, 56], [-62, 68],
  [-92, 64], [-80, 52], [-72, 64], [-78, 74],
];
const hand = (x, y, side) => SHAPE.map(([hx, hy]) => ({ x: x + (hx * side) / 500, y: y + hy / 500 }));

// Plays hand positions at 30 fps. path(k) gets 0..1 and returns the visible hands.
class Player {
  constructor(jitter = 0) {
    this.g = new Instrument();
    this.t = 1000;
    this.log = [];
    this.jitter = jitter;
    this.seed = 7;
  }
  noise() {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed / 2147483647 - 0.5) * 2 * this.jitter;
  }
  run(ms, path) {
    const steps = Math.max(1, Math.round(ms / 33.3));
    const events = [];
    for (let i = 1; i <= steps; i++) {
      this.t += 33.3;
      const hands = path(i / steps).map((h) => h.map((p) => ({ x: p.x + this.noise(), y: p.y + this.noise() })));
      events.push(...this.g.update(hands, this.t));
    }
    this.log.push(...events);
    return events;
  }
  makeString(y, { ax = 0.5, bx = 1.2, holdMs = 800 } = {}) {
    const mid = 0.85;
    const e = [];
    e.push(...this.run(300, (k) => [hand(mid - 0.3 * (1 - k) - 0.01, y, 1), hand(mid + 0.3 * (1 - k) + 0.01, y, -1)]));
    e.push(...this.run(200, () => [hand(mid - 0.01, y, 1), hand(mid + 0.01, y, -1)]));
    e.push(...this.run(500, (k) => [hand(mid + (ax - mid) * k, y, 1), hand(mid + (bx - mid) * k, y, -1)]));
    e.push(...this.run(holdMs, () => [hand(ax, y, 1), hand(bx, y, -1)]));
    return e;
  }
  handsAway() {
    this.run(600, () => []);
  }
}
const types = (events) => events.map((e) => e.type);
const plucks = (events) => events.filter((e) => e.type === 'pluck');

test('touch, pull apart and hold makes a string between the fingertips', () => {
  const p = new Player(0.002);
  assert.deepEqual(types(p.makeString(0.4)), ['touch', 'stretch', 'lock']);
  const [s] = p.g.strings;
  assert.ok(Math.abs(s.a.x - 0.5) < 0.02 && Math.abs(s.b.x - 1.2) < 0.02);
  assert.ok(Math.abs(s.a.y - 0.4) < 0.02);
});

test('it does not lock without holding still, or when too short', () => {
  const p = new Player();
  assert.deepEqual(types(p.makeString(0.4, { holdMs: 200 })), ['touch', 'stretch']);
  assert.equal(p.g.strings.length, 0);
  const short = new Player();
  short.makeString(0.4, { ax: 0.77, bx: 0.93, holdMs: 1500 });
  assert.equal(short.g.strings.length, 0);
});

test('hands that never touch make nothing', () => {
  const p = new Player(0.002);
  p.run(2000, () => [hand(0.5, 0.4, 1), hand(1.2, 0.4, -1)]);
  assert.deepEqual(p.log, []);
});

test('strings take guitar notes in order and stop at six', () => {
  const p = new Player(0.002);
  for (let i = 0; i < 7; i++) {
    p.makeString(0.2 + i * 0.07);
    p.handsAway();
  }
  assert.deepEqual(p.g.strings.map((s) => NOTES[s.note].full), ['E2', 'A2', 'D3', 'G3', 'B3', 'E4']);
});

test('undo frees the last note for the next string', () => {
  const p = new Player();
  p.makeString(0.3);
  p.handsAway();
  p.makeString(0.4);
  p.g.undo();
  p.handsAway();
  p.makeString(0.5);
  assert.deepEqual(p.g.strings.map((s) => s.note), [0, 1]);
});

test('letting go of a new string does not pluck it', () => {
  const p = new Player(0.002);
  p.makeString(0.4);
  const e = p.run(300, (k) => [hand(0.5 - 0.1 * k, 0.4 + 0.3 * k, 1), hand(1.2 + 0.1 * k, 0.4 + 0.3 * k, -1)]);
  assert.deepEqual(plucks(e), []);
});

test('one swipe is one pluck, at the place it was touched', () => {
  const p = new Player(0.002);
  p.makeString(0.4);
  p.handsAway();
  p.run(200, () => [hand(0.9, 0.25, -1)]);
  const e = plucks(p.run(300, (k) => [hand(0.9, 0.25 + 0.4 * k, -1)]));
  assert.equal(e.length, 1);
  assert.ok(Math.abs(e[0].u - 0.57) < 0.05, `u was ${e[0].u}`);
});

test('a faster swipe is stronger', () => {
  const strength = (ms) => {
    const p = new Player();
    p.makeString(0.4);
    p.handsAway();
    p.run(200, () => [hand(0.9, 0.25, -1)]);
    return plucks(p.run(ms, (k) => [hand(0.9, 0.25 + 0.4 * k, -1)]))[0].strength;
  };
  assert.ok(strength(150) > strength(600) + 0.1);
});

test('a finger resting on a string stays silent', () => {
  const p = new Player(0.003);
  p.makeString(0.4);
  p.handsAway();
  p.run(400, () => [hand(0.9, 0.3, -1)]);
  p.run(1500, (k) => [hand(0.9, 0.3 + 0.1 * k, -1)]);
  assert.deepEqual(plucks(p.run(2000, () => [hand(0.9, 0.4, -1)])), []);
});

test('a down strum then an up strum plays every string in order', () => {
  const p = new Player(0.002);
  for (let i = 0; i < 6; i++) {
    p.makeString(0.2 + i * 0.07);
    p.handsAway();
  }
  p.run(200, () => [hand(0.9, 0, -1)]);
  const down = plucks(p.run(300, (k) => [hand(0.9, 0.7 * k, -1)]));
  assert.deepEqual(down.map((e) => e.string.note), [0, 1, 2, 3, 4, 5]);
  const up = plucks(p.run(300, (k) => [hand(0.9, 0.7 - 0.7 * k, -1)]));
  assert.deepEqual(up.map((e) => e.string.note), [5, 4, 3, 2, 1, 0]);
});

test('a brief tracking dropout does not miss the pluck', () => {
  const p = new Player();
  p.makeString(0.4);
  p.handsAway();
  p.run(200, () => [hand(0.9, 0.25, -1)]);
  const e = p.run(300, (k) => (k > 0.2 && k < 0.6 ? [] : [hand(0.9, 0.25 + 0.4 * k, -1)]));
  assert.equal(plucks(e).length, 1);
});

test('making a string across existing ones does not play them', () => {
  const p = new Player();
  p.makeString(0.4);
  p.handsAway();
  p.run(300, () => [hand(0.84, 0.3, 1), hand(0.86, 0.3, -1)]);
  const e = p.run(500, (k) => [hand(0.84 - 0.3 * k, 0.3 + 0.3 * k, 1), hand(0.86 + 0.3 * k, 0.3 + 0.3 * k, -1)]);
  assert.deepEqual(plucks(e), []);
});

test('crossing finds the point along the string', () => {
  assert.deepEqual(crossing({ x: 1, y: -1 }, { x: 1, y: 1 }, { x: 0, y: 0 }, { x: 2, y: 0 }), { u: 0.5, t: 0.5 });
  assert.equal(crossing({ x: 3, y: -1 }, { x: 3, y: 1 }, { x: 0, y: 0 }, { x: 2, y: 0 }), null);
});

test('a very fast strum plays strings crossed in the same frame in touch order', () => {
  const p = new Player();
  for (let i = 0; i < 6; i++) {
    p.makeString(0.2 + i * 0.07);
    p.handsAway();
  }
  p.run(200, () => [hand(0.9, 0.7, -1)]);
  const up = plucks(p.run(130, (k) => [hand(0.9, 0.7 - 0.7 * k, -1)]));
  assert.deepEqual(up.map((e) => e.string.note), [5, 4, 3, 2, 1, 0]);
  assert.ok(up.some((e) => e.delayMs > 0));
});

const clap = (p, { ms = 170, from = 0.35, bothMove = true, vanish = false } = {}) =>
  p.run(ms, (k) => {
    const gap = from * (1 - k) + 0.06;
    const hands = [clapHand(bothMove ? 0.85 - gap : 0.79, 0.5, 1), clapHand(0.85 + gap, 0.5, -1)];
    return vanish && k > 0.7 ? hands.slice(0, 1) : hands;
  });
const apart = (p) => p.run(200, (k) => [clapHand(0.79 - 0.3 * k, 0.5, 1), clapHand(0.91 + 0.3 * k, 0.5, -1)]);
const wholeSet = (p, { twist = 0, pullMs = 500, holdMs = 1600 } = {}) => {
  const e = [];
  e.push(...p.run(500, (k) => [openHand(0.84 - 0.3 * (1 - k), 0.5, 1), openHand(0.86 + 0.3 * (1 - k), 0.5, -1)]));
  e.push(...p.run(300, () => [openHand(0.84, 0.5, 1), openHand(0.86, 0.5, -1)]));
  e.push(...p.run(pullMs, (k) => [openHand(0.84 - 0.3 * k, 0.5, 1), openHand(0.86 + 0.3 * k, 0.5, -1)]));
  if (twist) e.push(...p.run(900, (k) => [openHand(0.54, 0.5, 1), openHand(1.16, 0.5, -1, twist * k)]));
  e.push(...p.run(holdMs, () => [openHand(0.54, 0.5, 1), openHand(1.16, 0.5, -1, twist)]));
  return e;
};

test('a clap clears every string and undo brings them back', () => {
  for (const vanish of [false, true]) {
    const p = new Player(0.002);
    p.makeString(0.3);
    p.handsAway();
    p.makeString(0.4);
    p.handsAway();
    const e = clap(p, { vanish });
    e.push(...apart(p));
    assert.deepEqual(types(e), ['clap'], `vanish ${vanish}`);
    assert.equal(e[0].strings.length, 2);
    assert.equal(p.g.strings.length, 0);
    p.g.undo();
    assert.equal(p.g.strings.length, 2);
  }
});

test('pulling away after a clap makes no strings, but touching again does', () => {
  const p = new Player(0.002);
  clap(p);
  assert.deepEqual(types(apart(p)), []);
  p.handsAway();
  assert.deepEqual(types(p.makeString(0.4)), ['touch', 'stretch', 'lock']);
});

test('bringing hands together gently, or one hand passing the other, is not a clap', () => {
  const p = new Player(0.002);
  assert.ok(!types(clap(p, { ms: 900 })).includes('clap'));
  const q = new Player(0.002);
  assert.ok(!types(clap(q, { bothMove: false })).includes('clap'));
});

test('quickly touching fingertips is not a clap', () => {
  const p = new Player(0.002);
  p.run(130, (k) => [hand(0.55 + 0.29 * k, 0.4, 1), hand(1.15 - 0.29 * k, 0.4, -1)]);
  p.run(200, () => [hand(0.84, 0.4, 1), hand(0.86, 0.4, -1)]);
  assert.deepEqual(types(p.log), ['touch']);
  const q = new Player(0.002);
  q.run(130, (k) => [openHand(0.55 + 0.29 * k, 0.4, 1), openHand(1.15 - 0.29 * k, 0.4, -1)]);
  q.run(200, () => [openHand(0.84, 0.4, 1), openHand(0.86, 0.4, -1)]);
  assert.ok(!types(q.log).includes('clap'));
});

test('all fingertips together make five strings, lowest on top', () => {
  const p = new Player(0.002);
  const locks = wholeSet(p).filter((e) => e.type === 'lock');
  assert.equal(locks.length, 5);
  const top = [...p.g.strings].sort((s, u) => s.a.y - u.a.y);
  assert.deepEqual(top.map((s) => s.note), [0, 1, 2, 3, 4]);
});

test('twisting a hand half a turn crosses the strings', () => {
  const p = new Player(0.002);
  wholeSet(p, { twist: Math.PI });
  assert.equal(p.g.strings.length, 5);
  const left = [...p.g.strings].sort((s, u) => s.a.y - u.a.y).map((s) => s.note);
  const right = [...p.g.strings].sort((s, u) => s.b.y - u.b.y).map((s) => s.note);
  assert.deepEqual(left, [...right].reverse());
});

test('strings stay in the hands while they keep twisting', () => {
  const p = new Player(0.002);
  wholeSet(p, { holdMs: 0 });
  const e = p.run(4000, (k) => [openHand(0.54, 0.5, 1), openHand(1.16, 0.5, -1, Math.sin(k * 12) * 1.4)]);
  assert.ok(!types(e).includes('lock'));
  assert.equal(p.g.making.strands.length, 5);
});

test('a whole set replaces old strings even when six are up, and undo restores them', () => {
  const p = new Player(0.002);
  for (let i = 0; i < 6; i++) {
    p.makeString(0.2 + i * 0.07);
    p.handsAway();
  }
  wholeSet(p);
  assert.equal(p.g.strings.length, 5);
  p.g.undo();
  assert.equal(p.g.strings.length, 6);
});

test('hands hiding each other while touching does not cancel the set', () => {
  const p = new Player(0.002);
  p.run(500, (k) => [openHand(0.54 + 0.3 * k, 0.5, 1), openHand(1.16 - 0.3 * k, 0.5, -1)]);
  p.run(200, () => [openHand(0.84, 0.5, 1), openHand(0.86, 0.5, -1)]);
  p.run(600, () => [openHand(0.84, 0.5, 1)]);
  p.run(500, (k) => [openHand(0.84 - 0.3 * k, 0.5, 1), openHand(0.86 + 0.3 * k, 0.5, -1)]);
  assert.equal(p.g.making?.strands.length, 5);
});
