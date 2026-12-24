// Plays the alert sounds. Chrome only allows sound from a page, and this one is never seen.
import { play } from "../app/sounds.js";

const RINGS = 20; // about a minute
let ringing = null;

chrome.runtime.onMessage.addListener(({ sound, volume, ring, hush }) => {
  if (hush && hush === ringing) ringing = null;
  if (sound && ring) keepRinging(sound, volume, ring);
  else if (sound) play(sound, volume);
});

/** Rings again and again, until the pop-up is closed or a newer one takes over. */
async function keepRinging(sound, volume, id) {
  ringing = id;
  for (let i = 0; i < RINGS && ringing === id; i++) {
    await play(sound, volume);
    await new Promise((r) => setTimeout(r, 1200));
  }
  if (ringing === id) ringing = null;
}
