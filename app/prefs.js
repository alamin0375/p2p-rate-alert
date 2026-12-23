// Look and sound, kept per device. Used by the screens and by the extension's background part.
export const COLORS = ["pine", "ocean", "plum", "clay", "ink"];

export const DEFAULT_PREFS = {
  theme: "auto", // auto, light, dark
  color: "pine",
  welcomed: false, // answered or skipped the first questions
  // Extension and phone app only:
  sound: "bell",
  volume: 70,
  sticky: true, // important pop-ups stay until you close them
  popups: true, // pop-ups on this computer although Telegram is connected
  badge: true, // the rate on the toolbar icon
  every: 1, // minutes between checks, as long as no server does them
};
