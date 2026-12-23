# Security

## Keep these secret

- **Your bot token** (it looks like `123456789:AA…`). Whoever has it controls your bot. Only paste it into the setup page of your own server, or into your own extension. Never put it in an issue, a chat, or a file on GitHub.
- **Links from `/app`**. They sign a browser in to your alerts. Each one works once, for 10 minutes.

If a token got out, send `/revoke` to [@BotFather](https://t.me/BotFather). The old token stops working at once. Then open `https://<your address>/setup.html` and paste the new one. Your alerts and the people in your bot stay.

## What this project never needs

A Binance login, password, API key or cookie. If a copy of this tool asks you for one, don't use it.

## Found a security problem?

Please don't describe it in a public issue. Use **Report a vulnerability** in the Security tab of this repository. If that button is missing, open an issue that only says you found a security problem and how to reach you.
