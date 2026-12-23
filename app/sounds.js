// Alert sounds, made on the spot, so there are no sound files to load.
// Each note is [start in seconds, pitch in Hz, length in seconds].
export const SOUNDS = {
  bell: { wave: "sine", notes: [[0, 880, 1.2], [0, 1760, 0.8], [0.35, 1175, 1.4], [0.35, 2350, 0.8]] },
  coin: { wave: "square", soft: 0.25, notes: [[0, 988, 0.09], [0.09, 1319, 0.5]] },
  rise: { wave: "triangle", notes: [[0, 523, 0.2], [0.14, 659, 0.2], [0.28, 784, 0.2], [0.42, 1047, 0.6]] },
  knock: { wave: "sine", notes: [[0, 220, 0.12], [0.18, 220, 0.12], [0.5, 294, 0.25]] },
  alarm: { wave: "sawtooth", soft: 0.3, notes: [0, 0.4, 0.8, 1.2].flatMap((t) => [[t, 1047, 0.18], [t + 0.2, 784, 0.18]]) },
};

/** Plays a sound at 0 to 100 percent. Resolves when it is over. */
export async function play(name, volume = 70) {
  const sound = SOUNDS[name];
  if (!sound) return;
  const audio = new AudioContext();
  await audio.resume();
  const loud = (volume / 100) * 0.5 * (sound.soft ?? 1);
  for (const [start, pitch, length] of sound.notes) {
    const tone = new OscillatorNode(audio, { type: sound.wave, frequency: pitch });
    const level = new GainNode(audio, { gain: 0 });
    const at = audio.currentTime + 0.05 + start;
    level.gain.setValueAtTime(0.0001, at);
    level.gain.exponentialRampToValueAtTime(loud, at + 0.012);
    level.gain.exponentialRampToValueAtTime(0.0001, at + length);
    tone.connect(level).connect(audio.destination);
    tone.start(at);
    tone.stop(at + length + 0.05);
  }
  const total = Math.max(...sound.notes.map(([start, , length]) => start + length)) + 0.2;
  await new Promise((r) => setTimeout(r, total * 1000));
  await audio.close();
}
