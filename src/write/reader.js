// Talks to the reading worker. Finished words always get read, in order; live
// guesses are dropped if a newer one is waiting.
export class Reader {
  constructor(onProgress) {
    this.worker = new Worker(new URL('./reader.worker.js', import.meta.url), { type: 'module' });
    this.waiting = new Map();
    this.nextId = 1;
    this.busy = false;
    this.next = null;
    this.ready = new Promise((resolve, reject) => {
      this.worker.onerror = (e) => reject(new Error(e.message || 'The reading worker did not start'));
      this.worker.onmessage = ({ data }) => {
        if (data.type === 'progress') onProgress?.(data.loaded, data.total);
        else if (data.type === 'ready') {
          this.fast = data.fast;
          resolve();
        } else if (data.id === undefined) reject(new Error(data.message));
        else {
          this.waiting.get(data.id)?.(data.type === 'text' ? data.text : null);
          this.waiting.delete(data.id);
        }
      };
    });
    this.worker.postMessage({ type: 'load' });
  }

  // Resolves to the text, or null if it could not be read.
  read(strokes) {
    const id = this.nextId++;
    const plain = strokes.map((s) => s.map(({ x, y }) => ({ x, y })));
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.worker.postMessage({ type: 'read', id, strokes: plain });
    });
  }

  async guess(strokes, onText) {
    this.next = { strokes, onText };
    if (this.busy) return;
    this.busy = true;
    while (this.next) {
      const job = this.next;
      this.next = null;
      job.onText(await this.read(job.strokes));
    }
    this.busy = false;
  }

  dropGuesses() {
    this.next = null;
  }
}
