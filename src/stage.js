import { TIPS } from './hands.js';
import { BONES } from './tracker.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');

// What both pages draw: hand outlines, sparks and rings, lined up with the video.
export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d');
    this.sparks = [];
    this.rings = [];
    this.aspect = 16 / 9;
  }

  // Same crop as the video's `object-fit: cover`.
  fit() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * ratio) || this.canvas.height !== Math.round(h * ratio)) {
      this.canvas.width = Math.round(w * ratio);
      this.canvas.height = Math.round(h * ratio);
    }
    this.c.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.scale = Math.max(w / this.aspect, h);
    this.ox = (w - this.aspect * this.scale) / 2;
    this.oy = (h - this.scale) / 2;
    this.c.clearRect(0, 0, w, h);
  }

  px(p) {
    return { x: this.ox + p.x * this.scale, y: this.oy + p.y * this.scale };
  }

  burst(at, color, count, power, dir = 0) {
    for (let i = 0; i < (calm.matches ? count / 4 : count); i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (0.1 + Math.random() ** 2 * 0.95) * power;
      this.sparks.push({
        x: at.x,
        y: at.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed + dir * 0.18 - 0.12,
        life: 1,
        fade: 1.1 + Math.random() * 1.6,
        color: i % 3 ? color : '#FFFFFF',
      });
    }
  }

  hand(hand, active = hand.playing) {
    const { c } = this;
    const points = hand.points.map((p) => this.px(p));
    c.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    c.lineWidth = 2;
    c.beginPath();
    for (const [i, j] of BONES) {
      c.moveTo(points[i].x, points[i].y);
      c.lineTo(points[j].x, points[j].y);
    }
    c.stroke();
    points.forEach((p, i) => {
      const tip = TIPS.includes(i);
      const ready = tip && active.includes(i);
      c.fillStyle = tip ? '#FFFFFF' : '#9FE1CB';
      c.beginPath();
      c.arc(p.x, p.y, tip ? 5 : 3, 0, Math.PI * 2);
      c.fill();
      if (!ready) return;
      c.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(p.x, p.y, 10, 0, Math.PI * 2);
      c.stroke();
    });
  }

  effects(dt) {
    const { c } = this;
    c.globalCompositeOperation = 'lighter';
    for (const s of this.sparks) {
      s.vx *= 1 - 1.6 * dt;
      s.vy = s.vy * (1 - 1.6 * dt) + 1.1 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= s.fade * dt;
      if (s.life <= 0) continue;
      const p = this.px(s);
      const tail = 0.035 * this.scale;
      c.strokeStyle = s.color;
      c.globalAlpha = s.life;
      c.lineWidth = 1 + 1.6 * s.life;
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(p.x - s.vx * tail, p.y - s.vy * tail);
      c.stroke();
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);

    for (const r of this.rings) {
      r.age += dt / 0.35;
      if (r.age >= 1) continue;
      const p = this.px(r.at);
      c.strokeStyle = r.color;
      c.globalAlpha = (1 - r.age) * 0.8;
      c.lineWidth = 3 * (1 - r.age);
      c.beginPath();
      c.arc(p.x, p.y, 8 + 44 * r.age, 0, Math.PI * 2);
      c.stroke();
    }
    this.rings = this.rings.filter((r) => r.age < 1);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }
}
