// Plays the alert sound. Chrome only allows sound from a page, and this one is never seen.
import { play } from "../app/sounds.js";

chrome.runtime.onMessage.addListener(({ sound, volume }) => {
  if (sound) play(sound, volume);
});
