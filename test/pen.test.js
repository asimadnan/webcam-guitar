import test from 'node:test';
import assert from 'node:assert/strict';
import { AirPen, bounds } from '../src/write/pen.js';
import { clean } from '../src/write/clean.js';
import { FRAME, penHand } from './hand.js';

// path: [x, y, pinched] targets, moving between them at the given pace.
function write(pen, path, { ms = 300, jitter = 0.002, t = 1000 } = {}) {
  let seed = 11;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * jitter;
  const events = [];
  let [px, py] = path[0];
  for (const [x, y, down] of path) {
    const n = Math.round(ms / FRAME);
    for (let i = 1; i <= n; i++) {
      t += FRAME;
      const k = i / n;
      const hand = penHand(px + (x - px) * k, py + (y - py) * k, down);
      events.push(...pen.update([hand.map((p) => ({ x: p.x + noise(), y: p.y + noise() }))], t));
    }
    [px, py] = [x, y];
  }
  return { t, events };
}
const types = (r) => r.events.map((e) => e.type);

test('pinching draws and letting go lifts the pen', () => {
  const pen = new AirPen();
  const r = write(pen, [[0.5, 0.4, false], [0.5, 0.4, true], [0.7, 0.4, true], [0.7, 0.4, false]]);
  assert.deepEqual(types(r), ['down', 'up']);
  const b = bounds(pen.strokes);
  assert.ok(Math.abs(b.w - 0.2) < 0.02, `width ${b.w}`);
  assert.ok(b.h < 0.02, `the pen should not leave a tail, height ${b.h}`);
});

test('moving an open hand draws nothing', () => {
  const pen = new AirPen();
  const r = write(pen, [[0.5, 0.4, false], [1.2, 0.6, false], [0.5, 0.3, false]]);
  assert.deepEqual(types(r), []);
});

test('two letters stay separate strokes and a pause finishes the word', () => {
  const pen = new AirPen();
  const r = write(pen, [
    [0.5, 0.3, false], [0.5, 0.5, true], [0.6, 0.3, false], [0.6, 0.5, true], [0.6, 0.5, false],
    [0.6, 0.5, false], [0.6, 0.5, false], [0.6, 0.5, false], [0.6, 0.5, false], [0.6, 0.5, false],
  ]);
  assert.deepEqual(types(r), ['down', 'up', 'down', 'up', 'word']);
  assert.equal(r.events.at(-1).strokes.length, 2);
  assert.equal(pen.ink.length, 0);
});

test('taking the hand away finishes the word sooner', () => {
  const pen = new AirPen();
  let { t } = write(pen, [[0.5, 0.3, false], [0.5, 0.5, true], [0.5, 0.5, false]]);
  const events = [];
  const start = t;
  while (!events.length && t - start < 3000) events.push(...pen.update([], (t += FRAME)));
  assert.equal(events[0].type, 'word');
  assert.ok(t - start < 1000);
});

test('a short tracking dropout does not break the line', () => {
  const pen = new AirPen();
  let { t } = write(pen, [[0.5, 0.4, false], [0.6, 0.4, true]]);
  for (let i = 0; i < 5; i++) pen.update([], (t += FRAME));
  const r = write(pen, [[0.65, 0.4, true], [0.75, 0.4, true]], { t });
  assert.deepEqual(types(r), []);
  assert.equal(pen.ink.length, 1);
});

test('an accidental pinch is not a word', () => {
  const pen = new AirPen();
  const path = [[0.5, 0.4, false], [0.5, 0.4, true]];
  for (let i = 0; i < 9; i++) path.push([0.5, 0.4, false]);
  assert.deepEqual(types(write(pen, path, { ms: 250 })), ['down', 'up']);
  assert.equal(pen.ink.length, 0);
});

test('text from the model is tidied', () => {
  assert.equal(clean('hello .'), 'hello');
  assert.equal(clean(" don 't stop , now "), "don't stop, now");
  assert.equal(clean('" 42 000 . "'), '42 000');
  assert.equal(clean('.'), '');
});
