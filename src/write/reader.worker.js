// Reads handwriting with TrOCR, off the main thread so hand tracking stays smooth.
import { RawImage, env, pipeline } from '@huggingface/transformers';
import { clean } from './clean.js';
import { bounds } from './pen.js';

const MODEL = 'Xenova/trocr-small-handwritten';
const engine = new URL(`${import.meta.env.BASE_URL}ort/ort-wasm-simd-threaded.asyncify`, self.location.origin).href;
env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = { mjs: `${engine}.mjs`, wasm: `${engine}.wasm` };

let read;

async function load() {
  const files = new Map();
  const progress_callback = (p) => {
    if (p.status !== 'progress' || !p.total) return;
    files.set(p.file, [p.loaded, p.total]);
    let [loaded, total] = [0, 0];
    for (const [l, t] of files.values()) {
      loaded += l;
      total += t;
    }
    postMessage({ type: 'progress', loaded, total });
  };
  const make = (device, dtype) => pipeline('image-to-text', MODEL, { device, dtype, progress_callback });
  const adapter = await self.navigator.gpu?.requestAdapter().catch(() => null);
  let fast = Boolean(adapter?.features.has('shader-f16'));
  if (fast) {
    try {
      read = await make(
        { encoder_model: 'webgpu', decoder_model_merged: 'wasm' },
        { encoder_model: 'fp16', decoder_model_merged: 'q8' },
      );
      await transcribe([[{ x: 0, y: 0 }, { x: 0.1, y: 0.1 }]]);
    } catch (error) {
      console.warn('No GPU for reading, using the slower CPU version.', error);
      fast = false;
    }
  }
  if (!fast) read = await make('wasm', 'q8');
  postMessage({ type: 'ready', fast });
}

// Black ink on white paper, scaled so every word reaches the model at the same size.
function toImage(strokes) {
  const { x0, y0, w, h } = bounds(strokes);
  const scale = Math.min(84 / Math.max(h, 0.01), 1000 / Math.max(w, 0.01));
  const pad = 26;
  const canvas = new OffscreenCanvas(Math.ceil(w * scale + pad * 2), Math.ceil(h * scale + pad * 2));
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.translate(pad - x0 * scale, pad - y0 * scale);
  c.lineWidth = 6.5;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = '#111';
  for (const stroke of strokes) {
    c.beginPath();
    c.moveTo(stroke[0].x * scale, stroke[0].y * scale);
    for (const p of stroke) c.lineTo(p.x * scale, p.y * scale);
    c.stroke();
  }
  const { data } = c.getImageData(0, 0, canvas.width, canvas.height);
  return new RawImage(data, canvas.width, canvas.height, 4);
}

async function transcribe(strokes) {
  const [{ generated_text }] = await read(toImage(strokes), { max_new_tokens: 32 });
  return clean(generated_text);
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') await load();
    else postMessage({ type: 'text', id: data.id, text: await transcribe(data.strokes) });
  } catch (error) {
    console.error(error);
    postMessage({ type: 'error', id: data.id, message: String(error) });
  }
};
