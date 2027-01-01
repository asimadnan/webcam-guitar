// The model was trained on whole sentences, so it likes to end words with a full
// stop. Tidy that up, but keep punctuation inside the text.
export function clean(text) {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:'])/g, '$1')
    .replace(/["“”]/g, '')
    .replace(/[\s.,;:'-]+$/, '')
    .trim();
}
