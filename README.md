# Air guitar and air writing

**Try it: https://webcam-guitar.vercel.app** (a computer with a webcam works best)

Two things to do with your hands in front of a webcam:

- **Air guitar** (`/`): stretch strings between your fingertips, then pluck them. Touch all five fingertips for a whole
  set that twists with your hands. Clap to clear.
- **Air writing** (`/write.html`): pinch thumb and finger to write in the air, and it turns into text as you go.

```bash
npm install
npm run dev
```

Open http://localhost:5173 and turn on the camera. Hosting it elsewhere needs https, or browsers refuse camera access.

Shared: `src/hands.js` (following hands), `src/tracker.js` (MediaPipe), `src/stage.js` (drawing), `src/camera.js`.

Guitar:

- `src/instrument.js`: gestures. Every threshold is in `TUNING` at the top.
- `src/audio.js`: the plucked string sound.
- `src/render.js`: strings and their wobble.

Writing:

- `src/write/pen.js`: pen down, pen up and end of word. Every threshold is in `PEN` at the top.
- `src/write/reader.worker.js`: reads the ink with TrOCR (English), on the GPU where there is one.
- `src/write/view.js`: ink, live guess and nib.

`npm test` runs the gesture tests with made-up hands.

Video and writing are processed in the browser and never uploaded. The hand tracking model (8 MB) comes from Google and
the reading model (about 85 MB) from Hugging Face, usually from the browser's cache after the first visit. Each page's
security policy blocks the hand tracking library's usage statistics.
