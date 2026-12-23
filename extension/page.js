// Starts the app inside the extension: as the small pop-up, or as a full page.
import { startPage } from "../device/page.js";
import { FIAT_OF } from "../app/zones.js";

const small = document.documentElement.classList.contains("popup");
const openTab = (url) => chrome.tabs.create({ url });

await startPage({
  kind: "extension",
  logo: "icons/128.png",
  fiat: FIAT_OF[Intl.DateTimeFormat().resolvedOptions().timeZone],
  store: chrome.storage.local,
  send: (method, path, body) => chrome.runtime.sendMessage({ method, path, body }),
  openUrl: openTab,
  ...(small && {
    expand: () => {
      openTab(`extension/page.html${location.hash}`);
      close();
    },
  }),
});
