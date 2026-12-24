# P2P Rate Alert

**Tells you when the Binance P2P rate is at its best, so you don't have to keep looking. No Binance login.**

[**Android app**](#install-the-android-app) · [**Chrome extension**](#install-the-chrome-extension) · [**Telegram bot**](#alerts-day-and-night) · [How to use it](docs/guide.md) · [বাংলা গাইড](docs/guide.bn.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/rates-dark.png">
  <img src="docs/images/rates.png" alt="The Rates screen: the best rate now, the highest and lowest of the last 24 hours, what your amount is worth, the best time to sell, and the rate over time">
</picture>

It keeps looking at the public offers on Binance P2P and tells you when:

| What happens | Example |
| --- | --- |
| The rate reaches your target, or gets very close | Your target is 134.00. The first alert comes at 133.95. |
| There is a new high | New 24-hour high: 134.35 BDT |
| The rate starts to fall after a high | Down 0.35 from 134.35 at 5:25 PM |
| One offer stands out from all others | 135.00, while the others pay 134.15 at most |
| The rate doesn't move for hours | Holding at 133.44 BDT |

**You choose how each of them reaches you.** *Quiet* is a small note without sound, never on Telegram. *Important* is a Telegram message, or a notification with sound. *Call me* rings until you look.

**Not paid every day?** Choose *Only after I get paid*. It stays silent until you tap **I got paid**, and rests again after **I sold it**. The rate is recorded all the time, so you see at once whether today is a good day.

**Is your rate realistic?** Type the rate you want, and a note below tells you: "Realistic. It got there on 5 of the last 7 days", or "Not quite possible right now". It counts only offers that fit your filters.

**Only verified merchants count**, the traders Binance has checked. You can include others too, after a warning about the risk.

It starts with selling USDT for BDT. It also works for buying, for nine other coins, and for other currencies. The app speaks English and Bangla.

> [!NOTE]
> This is an unofficial tool, not made by Binance. It only shows public rates. It can't trade for you, and it isn't financial advice. Always check the trader and the terms on Binance before you trade.

## Which way is right for you?

| You want | You need | It takes |
| --- | --- | --- |
| To join a bot that someone already runs | Only their link. Open it in Telegram and press **Start**. | 10 seconds |
| Alerts on your Android phone | [The Android app](#install-the-android-app) | 3 minutes |
| Alerts on your computer while the browser is open | [The Chrome extension](#install-the-chrome-extension) | 3 minutes |
| Alerts on Telegram, for you and your friends, also while your computer is off | [Your own free Telegram bot](#alerts-day-and-night) | 10 minutes, once |

You can combine them. Once connected to the bot, the app and the extension share the same alerts. On an iPhone, use the bot.

## Install the Android app

It works on Android 8 or newer.

1. On your phone, [download the app](https://github.com/alamin0375/p2p-rate-alert/raw/main/download/p2p-rate-alert.apk).
2. Open the downloaded file. The first time, Android asks whether your browser may install apps. Allow it.
3. If Google Play Protect says it doesn't know the app, choose **More details**, then **Install anyway**. It says this about every app that isn't from the Play Store.
4. Open the app and answer the four questions.
5. Allow notifications, and allow the app to work in the background. Without these two, alerts can't reach you in time.

The rate now stays in your notification bar. To put it on your home screen as well, open **Settings** in the app and tap **Put the rate on my home screen**.

> [!TIP]
> Do alerts stop after a while? Xiaomi, Oppo, Vivo, Realme and some others close apps to save power. Allow *Autostart* for the app in the phone's settings. [dontkillmyapp.com](https://dontkillmyapp.com) shows the steps for each brand.

Google is changing the rules for apps that don't come from the Play Store. In some countries, and from 2027 everywhere, you may first have to turn on **Allow apps from unverified developers** in the phone's developer options and wait a day.

## Install the Chrome extension

It works on Windows, Mac and Linux, in Chrome, Edge, Brave and other browsers built on Chromium.

1. [Download the extension](https://github.com/alamin0375/p2p-rate-alert/raw/main/download/p2p-rate-alert-extension.zip).
2. Unpack the file. On Windows, right-click it and choose **Extract All**. On a Mac, double-click it.
3. Move the `p2p-rate-alert` folder to a place where it can stay, for example Documents. Chrome reads it from there every time, so don't delete it later.
4. Open `chrome://extensions` in a new tab. (In Edge: `edge://extensions`.)
5. Turn on **Developer mode** and leave it on. If you turn it off, Chrome switches the extension off too.
6. Click **Load unpacked** and choose the `p2p-rate-alert` folder, the one that has `manifest.json` in it.

The app opens in a new tab and asks you four questions. Then try it: open **Settings** and click **Send an important alert**. If no pop-up comes, allow notifications for your browser in the settings of your computer.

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

> [!IMPORTANT]
> **Binance doesn't answer every server.** Some places on Cloudflare are refused, and nobody can tell beforehand. Send `/stats` to your bot to find out. If it says that Binance doesn't answer, [connect your phone app or your browser](#connect-the-app-or-the-extension) and keep one of them running: it looks at the rates, and the bot sends the alerts as usual, to your friends too. A phone is best, because it is nearly always on. While yours is off, friends who have the app or the extension still get their alerts, because their own device looks for them. The bot also keeps trying by itself.

<img src="docs/images/phone.png" alt="Three phone screens: an alert waiting for the next payment, the question which rate you want, and the list of updates">

**Only when you have something to sell.** Send `/paid 500` when you got 500 USDT, and `/sold` when they are sold. In between, the bot is silent.

**Let it ring.** Send `/call` and follow the two steps. Your Telegram then rings like a normal call when your target is reached. Bots can't call people themselves, so this uses [CallMeBot](https://www.callmebot.com), a free service that isn't ours.

**Give it to others.** Open the app in your bot, go to **Settings** and copy the link under **Give it to others**. Everyone who opens it gets their own private alerts. If you want to decide who can join, choose **I approve each person** just below.

### Connect the app or the extension

Open its **Settings**, type in your address that ends in `.workers.dev` and press **Connect**. In Telegram, press **Start**, then **Yes, connect it**. Now you see the same alerts everywhere.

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
- **Your data stays with you.** The app and the extension keep your alerts on your own device. The bot keeps them in your own Cloudflare account: a Telegram name and ID for each person, their alerts and their latest updates. Everyone in the bot can delete their own data in **Settings**. There are no ads and no tracking.
- **Who else is contacted?** Binance for the rates, Telegram for the messages, and GitHub once a day to see whether there is a new version. Only if you set up calls: CallMeBot gets your Telegram username and one sentence with the rate.
- **This repository holds no secrets.** Your token is only stored on your own server. How to keep it safe, and what to do if it gets out, is in [SECURITY.md](SECURITY.md).

If you use a bot that belongs to someone else, that person runs the server. They see your Telegram name, and they could look up your alerts.

## If something doesn't work

| Problem | What to do |
| --- | --- |
| Android: alerts come late or stop | In the phone's settings, allow the app to work in the background, and allow *Autostart* if your phone has it. |
| Chrome: the extension is off or gone | Turn on **Developer mode** in `chrome://extensions`. If you moved or deleted the folder, load it again. |
| Chrome: no pop-ups | Allow notifications for your browser in the settings of your computer. Then try **Settings → Send an important alert**. |
| "Binance doesn't answer this server" | Connect your phone app or your browser to the bot and keep it running, see [above](#alerts-day-and-night). |
| "Your alert server isn't answering" | Nothing. The app or the extension goes on by itself, and goes back when the server answers. If the server is gone for good, press **Disconnect** in Settings. |
| No alerts at all | Is the alert waiting for your next payment? Then tap **I got paid**. |
| Binance shows a higher rate than the app | The green card tells you if a better offer doesn't count, and why. If it says nothing, the offer is from a trader who isn't verified: turn on the filter for verified merchants on Binance to compare. |
| Too many or too few alerts | See [good settings to start with](docs/guide.md#good-settings-to-start-with). |
| "This server already belongs to another bot" | Someone else connected a bot first, or you used a different one before. Delete the Worker in Cloudflare and deploy it again. |

More answers are in the [guide](docs/guide.md#questions-and-answers).

## Update to a new version

The app and the extension tell you when there is a new version. What changed is in the [changelog](CHANGELOG.md).

**Android app:** [download the new file](https://github.com/alamin0375/p2p-rate-alert/raw/main/download/p2p-rate-alert.apk) and open it. Your alerts and settings stay.

**Chrome extension:** [download the new file](https://github.com/alamin0375/p2p-rate-alert/raw/main/download/p2p-rate-alert-extension.zip) and replace the content of your `p2p-rate-alert` folder with it. Then click the round arrow on the extension's card in `chrome://extensions`. Your alerts and settings stay.

**Server:** Cloudflare put a copy of this project into your GitHub account. Open that copy, choose **Add file → Upload files**, and drop in the files of the new version, but leave out `wrangler.jsonc`, which holds your own settings. After you commit, Cloudflare tests the new version and updates the server by itself. If a test fails, the bot goes on with the version it has. Your bot, the people and the alerts stay.

## For developers

No framework, and no build step for the extension: this folder is the extension, so you can load it unpacked as it is.

| Folder | What is in it |
| --- | --- |
| `shared/` | The rules, the Binance feed and all message texts. All versions run the same code. |
| `app/` | The screens |
| `device/` | What keeps alerts running on a device, for the extension and the Android app |
| `extension/` | What only Chrome needs: background checks, pop-ups, sounds |
| `android/` | The Android app: two local pages, and a little Java without any libraries |
| `server/` | The bot and the server, for Cloudflare Workers (`worker.js`) or Node (`node.js`) |
| `download/` | The finished files that people download |
| `tests/` | The tests. They need no network. |

```bash
npm test
```

```bash
npm run pack
```

```bash
npm run compare
```

`npm run compare` looks at the real Binance and tells you whether the app still finds what Binance lists. GitHub does this once a day and sends an e-mail if it doesn't. Cloudflare runs the tests before a new version goes live.

`npm run pack` writes the extension's zip file to `download/`. Run it after every change, because a test checks that this file holds exactly the code in this repository. The Android app in `download/` is the latest release. To deploy the server from the command line, run `npm install`, then `npm run deploy`.

To try the Android app, open the `android` folder in Android Studio, or run `./gradlew assembleDebug` in it. A release has to be signed with your own key, see `scripts/android-release.sh`.

Ideas and fixes are welcome as issues and pull requests. All texts exist in English and Bangla, so a new text needs both.

## Licence

[MIT](LICENSE). The fonts [Lato](app/fonts/Lato-LICENSE.txt) and [Hind Siliguri](app/fonts/HindSiliguri-LICENSE.txt) are under the SIL Open Font License, the icons are from [Lucide](https://lucide.dev) (ISC). Binance, Telegram and Android are trademarks of their owners, who have nothing to do with this project.
