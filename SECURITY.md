# Security

## Keep these secret

- **Your bot token** (it looks like `123456789:AA…`). Whoever has it controls your bot. Only paste it into the setup page of your own server, or into your own extension. Never put it in an issue, a chat, or a file on GitHub.
- **Links from `/app`**. They sign a browser in to your alerts. Each one works once, for 10 minutes.
- **The signing key of the Android app**, if you publish your own version. Whoever has it can make updates that phones accept. It belongs outside of this repository, with a backup: without it you can't update the app any more.

If a token got out, send `/revoke` to [@BotFather](https://t.me/BotFather). The old token stops working at once. Then open `https://<your address>/setup.html` and paste the new one. Your alerts and the people in your bot stay.

## What this project never needs

A Binance login, password, API key or cookie. If a copy of this tool asks you for one, don't use it.

## Who gets what

| Who | What | When |
| --- | --- | --- |
| Binance | The same question for public offers that its own website asks, without cookies or an account | At every check |
| Telegram | The messages of your bot | If you use the bot |
| CallMeBot, a free service that isn't ours | Your Telegram username and one sentence with the rate | Only after you turn on calls with `/call` |
| GitHub | Nothing about you. The app only asks for the newest version number | Once a day |

There are no ads, no statistics and no server of ours. The app and the extension keep everything on your device. A bot keeps it in the Cloudflare account of the person who runs it.

## Is my Android app the real one?

Only download it from the `download` folder of this repository. Android checks the rest: it refuses an update that is not signed with the same key as the app you have.

To check a file yourself, run `apksigner verify --print-certs p2p-rate-alert.apk`. The SHA-256 digest has to be:

```
42b109e4b0df45f4b59af662bd18f918e13c03d447fa7c00aff292e830c5eec4
```

## Found a security problem?

Please don't describe it in a public issue. Use **Report a vulnerability** in the Security tab of this repository. If that button is missing, open an issue that only says you found a security problem and how to reach you.
