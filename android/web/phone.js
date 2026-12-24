// What the Android side (android/app/src/main/java) hands to the pages: storage, requests to the
// internet, and calls that need an answer. Both pages use this, the visible one and the engine.
const { phone } = window;

let last = 0;
const open = new Map();

/** Calls a method of the phone that answers later. */
export const ask = (method, ...args) =>
  new Promise((done) => {
    open.set(++last, done);
    phone[method](last, ...args);
  });
window.answered = (id, value) => {
  open.get(id)?.(value);
  open.delete(id);
};

/** Like fetch, but sent by the phone, because Binance does not answer web pages. Has no cookies to send. */
export async function request(url, { method = "GET", headers = {}, body = null } = {}) {
  const { status, text } = await ask("request", url, method, JSON.stringify(headers), body);
  if (!status) throw new TypeError("no connection");
  return new Response(text || null, { status });
}

const listeners = [];
window.changed = (key, newValue) => listeners.forEach((tell) => tell({ [key]: { newValue } }));

/** Works like chrome.storage.local. */
export const store = {
  async get(keys) {
    const found = {};
    for (const key of [keys].flat()) {
      const text = phone.load(key);
      if (text) found[key] = JSON.parse(text);
    }
    return found;
  },
  async set(values) {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) phone.remove(key);
      else phone.save(key, JSON.stringify(value));
    }
  },
  async remove(keys) {
    for (const key of [keys].flat()) phone.remove(key);
  },
  onChanged: { addListener: (tell) => listeners.push(tell) },
};

/** What differs from the extension until someone changes it in Settings. */
export const PREFS = {
  every: 2, // kinder to the battery than every minute
  background: true,
  popups: false, // with a server, important alerts already arrive on this phone through Telegram
  alarm: false, // ring like an alarm clock at the target
};
