import { openCamera } from '../camera.js';
import { createTracker } from '../tracker.js';
import { AirPen } from './pen.js';
import { Reader } from './reader.js';
import { WriteView } from './view.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const pen = new AirPen();
const view = new WriteView($('stage'));
let reader;
let track;
let words = []; // { text }: text is null until it has been read
let guess = '';
let lastGuess = 0;
let wordNumber = 0;
let problem = '';

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function showText() {
  setText($('words'), words.map((w) => w.text ?? '…').join(' '));
  setText($('guess'), guess);
  $('text').scrollTop = $('text').scrollHeight;
  $('undo').disabled = $('clear').disabled = words.length === 0 && pen.ink.length === 0;
  $('copy').disabled = words.length === 0;
}

function tip() {
  if (problem) return problem;
  if (pen.stroke) return words.length ? '' : 'Let go to lift the pen between letters';
  if (pen.strokes.length) return 'Keep writing, or pause to finish the word';
  if (pen.hands.length === 0) return 'Hold up your writing hand';
  return words.length < 2 ? 'Pinch your thumb and finger together to write' : '';
}

function guessNow(now) {
  lastGuess = now;
  const number = wordNumber;
  reader.guess(pen.ink.map((stroke) => stroke.slice()), (text) => {
    if (number === wordNumber && text) guess = text;
  });
}

function nextWord() {
  wordNumber++;
  guess = '';
  reader.dropGuesses();
}

async function finish(strokes, now) {
  nextWord();
  const word = { text: null };
  words.push(word);
  showText();
  const box = $('words').getClientRects();
  const end = box[box.length - 1];
  view.fly(strokes, now, { x: end.right - 8, y: end.top + end.height / 2 });
  const [text] = await Promise.all([reader.read(strokes), new Promise((r) => setTimeout(r, 420))]);
  if (text) word.text = text;
  else {
    words = words.filter((w) => w !== word);
    problem = 'That one was hard to read. Try bigger, clearer letters.';
  }
}

function loop(now) {
  if (video.readyState >= 2 && video.currentTime !== loop.frame) {
    loop.frame = video.currentTime;
    view.aspect = video.videoWidth / video.videoHeight;
    for (const event of pen.update(track(video, now), now)) {
      if (event.type === 'down') problem = '';
      if (event.type === 'up') guessNow(now);
      if (event.type === 'word') finish(event.strokes, now);
    }
    // With a fast reader, guess while the pen is still moving.
    if (pen.stroke && reader.fast && now - lastGuess > 220 && pen.stroke.length > 5) guessNow(now);
    if (!pen.ink.length && guess) nextWord();
  }
  view.draw(pen, guess, now, Math.min(0.05, (now - (loop.last ?? now)) / 1000));
  loop.last = now;
  showText();
  setText($('tip'), tip());
  requestAnimationFrame(loop);
}

async function start() {
  const button = $('start');
  const reset = (message) => {
    $('error').textContent = message;
    document.body.classList.remove('playing');
    button.textContent = 'Turn on camera';
    button.disabled = false;
  };
  button.disabled = true;
  $('error').textContent = '';
  button.textContent = 'Waiting for your camera…';
  let stream;
  try {
    stream = await openCamera(video, () => reset('The camera stopped. Turn it on again to keep writing. Your text is still here.'));
    if (!track) {
      button.textContent = 'Getting ready to read…';
      reader ??= new Reader((loaded, total) => {
        if (!button.disabled) return;
        button.textContent = `Getting ready to read… ${Math.min(99, Math.round((loaded / total) * 100))}%`;
      });
      try {
        [track] = await Promise.all([createTracker(), reader.ready]);
      } catch (error) {
        track = undefined;
        reader.worker.terminate();
        reader = undefined;
        throw new Error('The reader could not load. Check your internet connection, then try again.', { cause: error });
      }
      requestAnimationFrame(loop);
    }
    document.body.classList.add('playing');
  } catch (error) {
    console.error(error);
    stream?.getTracks().forEach((t) => t.stop());
    reset(error.message);
  }
}

$('start').addEventListener('click', start);
$('undo').addEventListener('click', () => {
  if (pen.erase()) nextWord();
  else words.pop();
});
$('clear').addEventListener('click', () => {
  pen.erase();
  nextWord();
  words = [];
});
$('copy').addEventListener('click', async () => {
  const done = await navigator.clipboard.writeText(words.map((w) => w.text ?? '').join(' ').trim()).then(
    () => 'Copied',
    () => 'Could not copy',
  );
  $('copy').textContent = done;
  setTimeout(() => ($('copy').textContent = 'Copy text'), 1500);
});

// Lets a developer write with made-up hands, without a camera.
if (import.meta.env.DEV) {
  window.airWriting = { pen, view, useHands: (fn) => (track = fn), text: () => words.map((w) => w.text), guess: () => guess, reader: () => reader };
}
