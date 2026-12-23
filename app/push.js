// Quiet notes on this device: small notifications without sound, sent by the server.

/** { possible, on, start(key), stop() }. start and stop return the name of a text if something went wrong. */
export async function push(host) {
  const possible = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!possible) return { possible, on: false };
  const worker = await navigator.serviceWorker.register("/sw.js").catch(() => null);
  if (!worker) return { possible: false, on: false };
  const existing = await worker.pushManager.getSubscription();
  const self = {
    possible,
    on: Boolean(existing) && Notification.permission === "granted",
    async start(key) {
      if ((await Notification.requestPermission()) !== "granted") return "pushDenied";
      try {
        await navigator.serviceWorker.ready;
        const sub = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        await host.api("POST", "/push", sub.toJSON());
        self.on = true;
        return null;
      } catch {
        return "pushFailed";
      }
    },
    async stop() {
      const sub = await worker.pushManager.getSubscription();
      if (sub) {
        await host.api("POST", "/push/delete", { endpoint: sub.endpoint }).catch(() => {});
        await sub.unsubscribe();
      }
      self.on = false;
      return null;
    },
  };
  return self;
}
