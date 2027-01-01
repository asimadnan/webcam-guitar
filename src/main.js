import './style.css';
import { Guitar } from './audio.js';
import { openCamera } from './camera.js';
import { Instrument, NOTES } from './instrument.js';
import { Renderer } from './render.js';
import { createTracker } from './tracker.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const instrument = new Instrument();
const renderer = new Renderer($('stage'));
let guitar;
let track;
let plucks = 0;
let fullSince = null;

const slots = NOTES.map((note) => {
  const li = document.createElement('li');
  li.textContent = note.name;
  li.style.setProperty('--note', note.color);
  $('slots').append(li);
  return li;
});

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function hint(now) {
  const { hands, strings, making } = instrument;
  if (making?.state === 'touching' && (making.whole || !making.full)) return 'Now pull your hands apart';
  if (making?.state === 'stretching') {
    if (!making.longEnough) return 'Keep pulling';
    return making.whole
      ? 'Twist your hands to twist the strings. Hold still to fix them in place'
      : 'Hold still to fix the string in place';
  }
  if (strings.length === NOTES.length) {
    fullSince ??= now;
    return now - fullSince < 5000 ? 'All six strings are up. Strum them! Clap to clear them' : '';
  }
  fullSince = null;
  if (hands.length === 0) return 'Hold both hands up where the camera can see them';
  if (strings.length === 0) {
    return hands.length === 1
      ? 'Bring your other hand into view'
      : 'Touch one fingertip to another, or all five fingertips at once';
  }
  if (plucks < 3) return 'Swipe a finger through the string to play it';
  return strings.length < 3 ? 'Touch two fingertips together again to add the next string' : '';
}

function updateControls(now) {
  const { strings, making } = instrument;
  slots.forEach((li, i) => {
    li.classList.toggle('up', i < strings.length);
    li.classList.toggle('next', i === strings.length);
  });
  $('undo').disabled = instrument.history.length === 0;
  $('clear').disabled = strings.length === 0;
  setText($('hint'), hint(now));
  $('hint').classList.toggle('active', making !== null);
}

function wipe(strings) {
  if (!strings.length) return;
  guitar.mute();
  renderer.shatter(strings);
}

function handle(event, now) {
  if (event.type === 'touch') renderer.touch(event.strands);
  if (event.type === 'clap') wipe(event.strings);
  if (event.type === 'lock') {
    guitar.pluck(event.string.note, 0.35, 0.5, event.delayMs);
    renderer.pluck(event.string, 0.5, 0.4, 1, now, false);
  }
  if (event.type === 'pluck') {
    const { string, u, dir, strength, delayMs } = event;
    plucks++;
    guitar.pluck(string.note, strength, u, delayMs);
    renderer.pluck(string, u, strength, dir, now);
    slots[string.note].animate([{ transform: 'scale(1.35)' }, { transform: 'none' }], 260);
  }
}

let lastDraw = 0;
let lastFrame = -1;
function loop(now) {
  if (video.readyState >= 2 && video.currentTime !== lastFrame) {
    lastFrame = video.currentTime;
    renderer.aspect = video.videoWidth / video.videoHeight;
    for (const event of instrument.update(track(video, now), now)) handle(event, now);
  }
  renderer.draw(instrument, now, Math.min(0.05, (now - lastDraw) / 1000));
  lastDraw = now;
  updateControls(now);
  requestAnimationFrame(loop);
}

async function start() {
  const button = $('start');
  button.disabled = true;
  $('error').textContent = '';
  try {
    guitar ??= new Guitar();
    guitar.ctx.resume();
    button.textContent = 'Waiting for your camera…';
    const stream = await openCamera(video, () => {
      $('error').textContent = 'The camera stopped. Turn it on again to keep playing. Your strings are still here.';
      document.body.classList.remove('playing');
      button.textContent = 'Turn on camera';
      button.disabled = false;
    });
    if (!track) {
      button.textContent = 'Getting hand tracking ready…';
      track = await createTracker().catch((error) => {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error('Hand tracking could not load. Check your internet connection, then try again.', {
          cause: error,
        });
      });
      requestAnimationFrame(loop);
    }
    document.body.classList.add('playing');
  } catch (error) {
    console.error(error);
    $('error').textContent = error.message;
    button.textContent = 'Turn on camera';
    button.disabled = false;
  }
}

$('start').addEventListener('click', start);
$('undo').addEventListener('click', () => instrument.undo());
$('clear').addEventListener('click', () => wipe(instrument.clear()));

// Lets a developer play made-up hands without a camera.
if (import.meta.env.DEV) {
  window.airGuitar = { instrument, renderer, useHands: (fn) => (track = fn), guitar: () => guitar };
}
