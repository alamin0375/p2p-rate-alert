// Runs the server on any computer that stays on: node server/node.js
//
//   PORT        where to listen (8787)
//   DATA        database file (rates.db)
//   BOT_TOKEN   connects the bot at start and fetches messages itself, so no public
//               address is needed. The app button in Telegram does need one: set it
//               up through /setup.html on an https address instead.
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { onRequest } from "./api.js";
import { onUpdate, botLink, saveCode, setUpBot } from "./bot.js";
import { Engine } from "./engine.js";

const { PORT = 8787, DATA = "rates.db", BOT_TOKEN, TELEGRAM_API } = process.env;

export function openDatabase(file) {
  const sqlite = new DatabaseSync(file);
  const ready = new Map();
  return {
    all(query, ...values) {
      if (!ready.has(query)) ready.set(query, sqlite.prepare(query));
      return ready.get(query).all(...values);
    },
    exec: (script) => sqlite.exec(script),
  };
}

export async function startServer({ port = PORT, data = DATA, token = BOT_TOKEN, telegramBase = TELEGRAM_API, fetch = globalThis.fetch, log = console } = {}) {
  const { serveFile } = await import("./files.js"); // only here, so the tests run without a build
  let timer;
  let closed = false;
  const engine = new Engine({
    db: openDatabase(data),
    wake: (time) => {
      clearTimeout(timer);
      if (!closed) timer = setTimeout(() => engine.tick(), Math.max(0, time - Date.now()));
    },
    fetch: (url, init) => fetch(url, init),
    telegramBase,
    log,
  });

  const server = createServer(async (req, res) => {
    const secure = req.headers["x-forwarded-proto"] === "https";
    const url = new URL(req.url, `${secure ? "https" : "http"}://${req.headers.host ?? "localhost"}`);
    const parts = [];
    let size = 0;
    for await (const part of req) if ((size += part.length) < 1e6) parts.push(part);
    const body = ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(parts);
    const request = new Request(url, { method: req.method, headers: req.headers, body });
    const isApi = url.pathname.startsWith("/api/") || url.pathname === "/telegram";
    const answer = isApi ? await onRequest(engine, request) : serveFile(request);
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  });
  server.listen(port);
  engine.tick();

  if (token) fetchMessages(engine, token, `http://localhost:${port}`, () => closed).catch((e) => log.error("bot stopped:", e.message));
  return {
    engine,
    server,
    close() {
      closed = true;
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
    },
  };
}

/** Asks Telegram for new messages in a loop, for computers without a public address. */
async function fetchMessages(engine, token, home, closed) {
  if (engine.bot?.token !== token || engine.bot.url !== home) await setUpBot(engine, token, home);
  if (!engine.config("owner")) engine.log.log(`Open this link to become the owner: ${botLink(engine, `own_${saveCode(engine, "own", true, 24 * 3600e3)}`)}`);
  let offset = 0;
  while (!closed()) {
    try {
      const updates = await engine.telegram().call("getUpdates", { offset, timeout: 25 }, 35000);
      for (const update of updates) {
        offset = update.update_id + 1;
        await onUpdate(engine, update);
      }
    } catch (e) {
      engine.log.error("Telegram:", e.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await startServer();
  console.log(`Running on port ${PORT}`);
}
