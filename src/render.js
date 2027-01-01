import { NOTES } from './instrument.js';
import { Stage } from './stage.js';

const STEPS = 48;

export class Renderer extends Stage {
  constructor(canvas) {
    super(canvas);
    this.wobbles = new Map();
  }

  touch(strands) {
    for (const { a, b, note } of strands) {
      const at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.burst(at, NOTES[note].color, 14, 0.5);
      this.rings.push({ at, color: NOTES[note].color, age: 0 });
    }
  }

  // Strings shatter into sparks along their whole length.
  shatter(strings) {
    for (const { a, b, note } of strings) {
      for (let u = 0.04; u < 1; u += 0.08) {
        this.burst({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }, NOTES[note].color, 7, 0.55);
      }
    }
  }

  pluck(string, u, strength, dir, now, sparks = true) {
    this.wobbles.set(string, { u: Math.min(0.92, Math.max(0.08, u)), strength, dir, start: now });
    if (!sparks) return;
    const at = {
      x: string.a.x + (string.b.x - string.a.x) * u,
      y: string.a.y + (string.b.y - string.a.y) * u,
    };
    const { color } = NOTES[string.note];
    this.burst(at, color, Math.round(16 + 44 * strength), 0.5 + strength, dir);
    this.rings.push({ at, color, age: 0 });
  }

  draw(instrument, now, dt) {
    this.fit();
    const { c } = this;
    c.lineCap = 'round';
    c.lineJoin = 'round';

    for (const string of this.wobbles.keys()) {
      if (!instrument.strings.includes(string)) this.wobbles.delete(string);
    }
    // A whole new set will replace the old strings, so they step aside for it.
    const replacing = instrument.making?.whole && instrument.making.state === 'stretching';
    if (!replacing) for (const string of instrument.strings) this.#string(string, now);
    if (instrument.making?.state === 'stretching') this.#making(instrument.making);
    for (const hand of instrument.hands) this.hand(hand);
    this.effects(dt);
  }

  // How far a point on the string is from rest. Overtones start at the plucked
  // point's shape and die away faster than the main wobble.
  #offset(w, u, age) {
    let y = 0;
    for (let n = 1; n <= 5; n++) {
      const size = Math.sin(n * Math.PI * w.u) / (n * n);
      y += size * Math.sin(n * Math.PI * u) * Math.cos(age * n * 58) * Math.exp(-age * (1.5 + n * 0.7));
    }
    return y * w.strength * w.dir * 0.045;
  }

  #string(string, now) {
    const { c } = this;
    const { color, name } = NOTES[string.note];
    const a = this.px(string.a);
    const b = this.px(string.b);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = -(b.y - a.y) / len;
    const ny = (b.x - a.x) / len;
    const w = this.wobbles.get(string);
    const age = w ? (now - w.start) / 1000 : Infinity;
    const energy = w ? w.strength * Math.exp(-age * 1.8) : 0;
    const moving = w && age < 3;

    const trace = (when) => {
      c.beginPath();
      if (!moving) {
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        return;
      }
      for (let i = 0; i <= STEPS; i++) {
        const u = i / STEPS;
        const d = this.#offset(w, u, Math.max(0, when)) * this.scale;
        const x = a.x + (b.x - a.x) * u + nx * d;
        const y = a.y + (b.y - a.y) * u + ny * d;
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
    };

    const thick = 4.4 - string.note * 0.45;
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = color;
    trace(age);
    for (const [width, alpha] of [[22, 0.05], [12, 0.1], [7, 0.16]]) {
      c.globalAlpha = Math.min(1, alpha * (1 + energy * 2.5));
      c.lineWidth = width + energy * 6;
      c.stroke();
    }
    if (moving) {
      // Faint copies from moments ago blur the string like a real one.
      for (let i = 1; i <= 4; i++) {
        trace(age - i * 0.011);
        c.globalAlpha = 0.34 - i * 0.06;
        c.lineWidth = thick * 0.6;
        c.stroke();
      }
    }
    c.globalCompositeOperation = 'source-over';
    trace(age);
    c.globalAlpha = 1;
    c.lineWidth = thick;
    c.stroke();
    c.globalAlpha = 0.45 + energy * 0.5;
    c.strokeStyle = '#FFFFFF';
    c.lineWidth = thick * 0.35;
    c.stroke();
    c.globalAlpha = 1;

    c.fillStyle = color;
    for (const p of [a, b]) {
      c.beginPath();
      c.arc(p.x, p.y, 6, 0, Math.PI * 2);
      c.fill();
    }
    c.font = '600 18px system-ui, sans-serif';
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    c.fillText(name, a.x - 16, a.y);
  }

  // Strings still held between the hands. They are cut into short pieces and drawn
  // from back to front, so twisted strings pass over and under each other.
  #making(m) {
    const { c } = this;
    const ends = m.strands.flatMap(({ a, b }) => [a.z, b.z]);
    const middle = ends.reduce((sum, z) => sum + z, 0) / ends.length;
    const cuts = m.whole ? 28 : 1;
    const pieces = [];
    for (const { a, b, note } of m.strands) {
      const at = (u) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
      for (let i = 0; i < cuts; i++) {
        const z = a.z + ((b.z - a.z) * (i + 0.5)) / cuts;
        const near = Math.max(-1, Math.min(1, (middle - z) / 0.1));
        pieces.push({ p: this.px(at(i / cuts)), q: this.px(at((i + 1) / cuts)), z, near, color: NOTES[note].color });
      }
    }
    pieces.sort((p, q) => q.z - p.z);

    const line = ({ p, q }, color, width, alpha, overlap = 0) => {
      const more = overlap / Math.max(1, Math.hypot(q.x - p.x, q.y - p.y));
      c.strokeStyle = color;
      c.lineWidth = width;
      c.globalAlpha = alpha;
      c.beginPath();
      c.moveTo(p.x - (q.x - p.x) * more, p.y - (q.y - p.y) * more);
      c.lineTo(q.x + (q.x - p.x) * more, q.y + (q.y - p.y) * more);
      c.stroke();
    };
    const solid = m.longEnough ? 1 : 0.5;
    c.setLineDash(m.longEnough || m.whole ? [] : [4, 9]);
    for (const piece of pieces) {
      const width = 3.6 + piece.near * 1.6;
      if (m.whole) {
        // Flat ends that overlap a little, or the joins between pieces show.
        c.lineCap = 'butt';
        line(piece, '#14161F', width + 7, 0.7 * solid);
        line(piece, piece.color, width + 5, 0.22 * solid);
      }
      line(piece, piece.color, width, solid, m.whole ? 1 : 0);
    }
    c.lineCap = 'round';
    c.setLineDash([]);
    c.globalAlpha = 1;

    c.font = '600 18px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const { a, b, note } of m.strands) {
      const [p, q] = [this.px(a), this.px(b)];
      c.strokeStyle = c.fillStyle = NOTES[note].color;
      // Rings around the fingertips fill up while you hold still.
      if (m.hold > 0) {
        c.lineWidth = m.whole ? 3 : 4;
        for (const tip of [p, q]) {
          c.beginPath();
          c.arc(tip.x, tip.y, m.whole ? 15 : 22, -Math.PI / 2, -Math.PI / 2 + m.hold * Math.PI * 2);
          c.stroke();
        }
      }
      if (!m.whole) c.fillText(NOTES[note].name, (p.x + q.x) / 2, (p.y + q.y) / 2 - 22);
    }
  }
}
