// Serves the hand tracking and handwriting engines from this app instead of a CDN.
import { cp, mkdir } from 'node:fs/promises';

const copies = {
  'public/mediapipe': ['@mediapipe/tasks-vision/wasm', 'vision_wasm_internal.js', 'vision_wasm_internal.wasm'],
  'public/ort': [
    'onnxruntime-web/dist',
    'ort-wasm-simd-threaded.asyncify.mjs',
    'ort-wasm-simd-threaded.asyncify.wasm',
  ],
};
for (const [to, [from, ...files]] of Object.entries(copies)) {
  const target = new URL(`../${to}/`, import.meta.url);
  await mkdir(target, { recursive: true });
  await Promise.all(files.map((f) => cp(new URL(`../node_modules/${from}/${f}`, import.meta.url), new URL(f, target))));
}
