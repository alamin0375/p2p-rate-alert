# P2P Rate Alert

**Tells you when the Binance P2P rate is at its best, so you don't have to keep looking. No Binance login.**

[**Download the Chrome extension**](https://github.com/alamin0375/p2p-rate-alert/raw/main/download/p2p-rate-alert-extension.zip) · [How to use it](docs/guide.md) · [বাংলা গাইড](docs/guide.bn.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/rates-dark.png">
  <img src="docs/images/rates.png" alt="The Rates screen: the best rate now, the highest and lowest of the last 24 hours, what your amount is worth, the best time to sell, and the rate over time">
</picture>

It looks at the public offers on Binance P2P every minute and tells you when:

| What happens | Example | How it reaches you |
| --- | --- | --- |
| The rate reaches your target, or gets very close | Your target is 134.00. The first alert comes at 133.95. | Important |
| There is a new high | New 24-hour high: 134.35 BDT | Important |
| The rate starts to fall after a high | Down 0.35 from 134.35 at 5:25 PM | Important |
| One offer stands out from all others | 135.00, while the others pay 134.15 at most | Important |
| The rate doesn't move for hours | Holding at 133.44 BDT | Quiet |

**Important** means a Telegram message, or a pop-up with sound. **Quiet** means a small note without sound, never on Telegram. You can change this for each alert, or switch parts of it off.

You choose the payment methods, the amount and which traders count. It starts with selling USDT for BDT. It also works for buying, for nine other coins, and for other currencies. The app speaks English and Bangla.

> [!NOTE]
> This is an unofficial tool, not made by Binance. It only shows public rates. It can't trade for you, and it isn't financial advice. Always check the trader and the terms on Binance before you trade.

## Which way is right for you?

| You want | You need | It takes |
| --- | --- | --- |
| To join a bot that someone already runs | Only their link. Open it in Telegram and press **Start**. | 10 seconds |
| Alerts while your browser is open | [The Chrome extension](#install-the-chrome-extension) | 3 minutes |
| Alerts day and night, even when your computer is off, for you and your friends | [Your own free Telegram bot](#alerts-day-and-night) | 10 minutes, once |

You can use both. Once connected, the extension and the bot share the same alerts.

## Install the Chrome extension

It works on Windows, Mac and Linux, in Chrome, Edge, Brave and other browsers built on Chromium. On a phone, use the Telegram bot.

1. [Download the extension](https://github.com/alamin0375/p2p-rate-alert/raw/main/download/p2p-rate-alert-extension.zip).
2. Unpack the file. On Windows, right-click it and choose **Extract All**. On a Mac, double-click it.
3. Move the `p2p-rate-alert` folder to a place where it can stay, for example Documents. Chrome reads it from there every time, so don't delete it later.
4. Open `chrome://extensions` in a new tab. (In Edge: `edge://extensions`.)
5. Turn on **Developer mode** and leave it on. If you turn it off, Chrome switches the extension off too.
6. Click **Load unpacked** and choose the `p2p-rate-alert` folder, the one that has `manifest.json` in it.

The app opens in a new tab and shows the rate. Now do these three things:

1. **Choose your filters.** Click the filter button next to the title. Pick your payment methods and the amount you trade, then **Save alert**. From now on, only offers you can really use count.
2. **Set a target.** Click **Set a target rate** on the green card and type your number, for example `134`.
3. **Test it.** Open **Settings** and click **Send an important alert**. If no pop-up comes, allow notifications for your browser in the settings of your computer.

To always see the rate, click the puzzle icon in Chrome's toolbar, then the pin next to P2P Rate Alert.

## Alerts day and night

For this you run your own small bot. It lives on Cloudflare, a company that runs small programs for free, so it works while your computer and phone are off. You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a free [GitHub](https://github.com/signup) account.

1. **Create the bot.** In Telegram, open [@BotFather](https://t.me/BotFather) and send `/newbot`. Choose a name, then a username that ends in `bot`. BotFather answers with a token, a long code like `123456789:AA…`. It is the key to your bot, so don't show it to anyone.

2. **Start the server.** Click this button:

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/alamin0375/p2p-rate-alert)

   Sign in to Cloudflare and connect your GitHub account when it asks. Leave all fields as they are and start the deployment. If it says that the repository name is taken, add something to the name. It takes a few minutes.

   Is this project already in your own GitHub account, for example as a fork? Then don't use the button. In the Cloudflare dashboard, open **Workers & Pages → Create application → GitHub**, choose it there, and click **Save and Deploy**.

3. **Connect the two, right away.** At the end, Cloudflare shows the address of your server. It ends in `.workers.dev`. Open it, paste the token, choose your currency and click **Connect my bot**. Don't leave this for later: until it is done, anyone who finds the address could connect their own bot.

4. **Become the owner.** Click **Open my bot**, then press **Start** in Telegram.

That's it. Send your bot a number, like `134`, and it tells you when the rate gets there.

<img src="docs/images/phone.png" alt="Three phone screens: the rate, an alert with its filters, and the list of updates">

**Give it to others.** Open the app in your bot, go to **Settings** and copy the link under **Give it to others**. Everyone who opens it gets their own private alerts. If you want to decide who can join, choose **I approve each person** just below.

**Connect the extension.** In the extension, open **Settings**, type in your address that ends in `.workers.dev` and click **Connect**. In Telegram, press **Start**, then **Yes, connect it**. Now your alerts also pop up on your computer.

<details>
<summary><b>Run it on your own computer or server instead</b></summary>

You need [Node.js](https://nodejs.org) 22.13 or newer, and a computer that stays on. Download this repository (**Code → Download ZIP**), unpack it, open a terminal in the folder, and run:

```bash
BOT_TOKEN=paste-your-token-here npm start
```

In Windows PowerShell:

```powershell
$env:BOT_TOKEN="paste-your-token-here"; npm.cmd start
```

It prints a link. Open it to become the owner. The alerts are kept in the file `rates.db`; keep that file private. Everything works in the chat. The app opens on that computer when you send `/app` to the bot.

To open the app inside Telegram, the server needs an address that starts with `https://`. In that case, start it without `BOT_TOKEN` and finish at `https://<your address>/setup.html`. `PORT` and `DATA` change the port and the place of the file.

</details>

## Is it safe?

- **No Binance login.** It reads the offers that anyone can see without an account. It never asks for a password or an API key, and it can't see your account or your money.
- **Your data stays with you.** The extension keeps your alerts in your own browser. The bot keeps them in your own Cloudflare account: a Telegram name and ID for each person, their alerts and their latest updates. Everyone in the bot can delete their own data in **Settings**. There are no ads and no tracking.
- **This repository holds no secrets.** Your token is only stored on your own server. How to keep it safe, and what to do if it gets out, is in [SECURITY.md](SECURITY.md).

If you use a bot that belongs to someone else, that person runs the server. They see your Telegram name, and they could look up your alerts.

## If something doesn't work

| Problem | What to do |
| --- | --- |
| The extension is off or gone | Turn on **Developer mode** in `chrome://extensions`. If you moved or deleted the folder, load it again. |
| No pop-ups | Allow notifications for your browser in the settings of your computer. Then try **Settings → Send an important alert**. |
| No alerts while the computer sleeps | The extension needs a running browser. For alerts at any time, [use the bot](#alerts-day-and-night). |
| Binance shows a higher rate than the app | Look under **Better-looking offers that don't count, and why** on the Rates screen. Often it is a trader with almost no orders, or an offer that doesn't fit your amount. |
| Too many or too few alerts | See [good settings to start with](docs/guide.md#good-settings-to-start-with). |
| "This server already belongs to another bot" | Someone else connected a bot first, or you used a different one before. Delete the Worker in Cloudflare and deploy it again. |

More answers are in the [guide](docs/guide.md#questions-and-answers).

## Update to a new version

**Extension:** download the new file and replace the content of your `p2p-rate-alert` folder with it. Then click the round arrow on the extension's card in `chrome://extensions`. Your settings stay, also when you come from version 1.

**Server:** Cloudflare put a copy of this project into your GitHub account. Open that copy, choose **Add file → Upload files**, and drop in the files of the new version, but leave out `wrangler.jsonc`, which holds your own settings. After you commit, Cloudflare updates the server by itself. Your bot, the people and the alerts stay.

## For developers

No framework, no build step for the extension: this folder is the extension, so you can load it unpacked as it is.

| Folder | What is in it |
| --- | --- |
| `shared/` | The rules, the Binance feed and all message texts. The extension and the server run the same code. |
| `app/` | The screens, used by the extension, the Telegram app and the website |
| `extension/` | What only the extension needs: background checks, pop-ups, sounds |
| `server/` | The bot and the server, for Cloudflare Workers (`worker.js`) or Node (`node.js`) |
| `download/` | The finished files that people download |
| `tests/` | The tests. They need no network. |

```bash
npm test
```

```bash
npm run pack
```

`npm run pack` writes the extension's zip file to `download/`. Run it after every change, because a test checks that the download holds exactly the code in this repository. To deploy the server from the command line, run `npm install`, then `npm run deploy`.

Ideas and fixes are welcome as issues and pull requests. All texts exist in English and Bangla, so a new text needs both.

## Licence

[MIT](LICENSE). The fonts [Lato](app/fonts/Lato-LICENSE.txt) and [Hind Siliguri](app/fonts/HindSiliguri-LICENSE.txt) are under the SIL Open Font License, the icons are from [Lucide](https://lucide.dev) (ISC). Binance and Telegram are trademarks of their owners, who have nothing to do with this project.
