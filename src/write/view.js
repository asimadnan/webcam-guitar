import { Stage } from '../stage.js';
import { AirPen, bounds } from './pen.js';

const INK = '#FAC775';
const FLIGHT_MS = 520;

export class WriteView extends Stage {
  constructor(canvas) {
    super(canvas);
    this.flights = [];
  }

  // Sends a finished word's ink down into the text. `target` gives screen pixels.
  fly(strokes, now, target) {
    this.flights.push({ strokes, start: now, target });
  }

  draw(pen, guess, now, dt) {
    this.fit();
    const { c } = this;
    c.lineCap = 'round';
    c.lineJoin = 'round';

    this.flights = this.flights.filter((f) => now - f.start < FLIGHT_MS);
    for (const flight of this.flights) this.#flight(flight, now);
    if (pen.ink.length) this.#word(pen, guess);
    for (const hand of pen.hands) {
      this.hand(hand, []);
      this.#nib(hand, hand === pen.hand && pen.stroke !== null);
    }
    if (pen.stroke && Math.random() < dt * 40) this.burst(pen.stroke.at(-1), INK, 2, 0.25);
    this.effects(dt);
  }

  #trace(points) {
    const { c } = this;
    c.beginPath();
    c.moveTo(points[0].x, points[0].y);
    // Curves through the midpoints hide the corners between camera frames.
    for (let i = 1; i < points.length - 1; i++) {
      const [p, q] = [points[i], points[i + 1]];
      c.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
    }
    const end = points.at(-1);
    c.lineTo(end.x, end.y);
  }

  #ink(strokes, size = 1, alpha = 1) {
    const { c } = this;
    for (const points of strokes) {
      this.#trace(points);
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = INK;
      for (const [width, a] of [[24, 0.06], [14, 0.13]]) {
        c.globalAlpha = a * alpha;
        c.lineWidth = width * size;
        c.stroke();
      }
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = alpha;
      c.lineWidth = 6 * size;
      c.stroke();
      c.strokeStyle = '#FFF6E3';
      c.lineWidth = 2.5 * size;
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  #word(pen, guess) {
    const { c } = this;
    this.#ink(pen.ink.map((stroke) => stroke.map((p) => this.px(p))));

    const b = bounds(pen.ink);
    const from = this.px({ x: b.x0, y: b.y0 });
    const to = this.px({ x: b.x1, y: b.y1 });
    // The line runs out as the pause goes on; when it is gone the word is done.
    if (pen.idle > 0.15) {
      const half = ((to.x - from.x) / 2 + 12) * (1 - (pen.idle - 0.15) / 0.85);
      const mid = (from.x + to.x) / 2;
      c.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(mid - half, to.y + 26);
      c.lineTo(mid + half, to.y + 26);
      c.stroke();
    }
    if (!guess) return;
    c.font = '600 30px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const width = c.measureText(guess).width + 36;
    const view = this.canvas.clientWidth;
    const x = Math.min(view - width / 2 - 10, Math.max(width / 2 + 10, (from.x + to.x) / 2));
    const y = Math.max(40, from.y - 50);
    c.fillStyle = 'rgba(20, 22, 31, 0.82)';
    c.beginPath();
    c.roundRect(x - width / 2, y - 25, width, 50, 12);
    c.fill();
    c.fillStyle = '#FFFFFF';
    c.fillText(guess, x, y + 1);
  }

  #flight({ strokes, start, target }, now) {
    const k = Math.min(1, (now - start) / FLIGHT_MS);
    const ease = k * k * (3 - 2 * k);
    const b = bounds(strokes);
    const mid = this.px({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
    const size = 1 - 0.85 * ease;
    const at = { x: mid.x + (target.x - mid.x) * ease, y: mid.y + (target.y - mid.y) * ease };
    const moved = strokes.map((stroke) =>
      stroke.map((point) => {
        const p = this.px(point);
        return { x: at.x + (p.x - mid.x) * size, y: at.y + (p.y - mid.y) * size };
      }),
    );
    this.#ink(moved, Math.max(0.3, size), 1 - 0.6 * ease);
  }

  #nib(hand, down) {
    const { c } = this;
    const p = this.px(AirPen.nib(hand));
    c.strokeStyle = down ? INK : 'rgba(255, 255, 255, 0.85)';
    c.fillStyle = INK;
    c.lineWidth = 2;
    c.beginPath();
    // The ring closes in as the fingers do, showing when the pen will touch down.
    c.arc(p.x, p.y, down ? 7 : 8 + Math.min(1, AirPen.pinch(hand)) * 22, 0, Math.PI * 2);
    if (down) c.fill();
    c.stroke();
  }
}
