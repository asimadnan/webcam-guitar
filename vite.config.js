import { defineConfig } from 'vite';

export default defineConfig({
  build: { rollupOptions: { input: ['index.html', 'write.html'] } },
  // Found up front, so the page doesn't reload the first time the reader starts.
  optimizeDeps: { include: ['@huggingface/transformers', '@mediapipe/tasks-vision'] },
});
