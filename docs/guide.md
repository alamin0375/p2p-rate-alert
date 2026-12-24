# How to use P2P Rate Alert

[বাংলায় পড়ুন](guide.bn.md) · [Back to the start page](../README.md)

Not installed yet? Start with [the Android app](../README.md#install-the-android-app), [the Chrome extension](../README.md#install-the-chrome-extension) or [your own Telegram bot](../README.md#alerts-day-and-night). Everything below works the same in all of them.

- [The first four questions](#the-first-four-questions)
- [Only after you get paid](#only-after-you-get-paid)
- [Is my rate realistic?](#is-my-rate-realistic)
- [The four screens](#the-four-screens)
- [Which offers count](#which-offers-count)
- [When it tells you](#when-it-tells-you)
- [Quiet, important, or call me](#quiet-important-or-call-me)
- [Good settings to start with](#good-settings-to-start-with)
- [On your phone](#on-your-phone)
- [In Telegram](#in-telegram)
- [If the bot is yours](#if-the-bot-is-yours)
- [Connect the app or the extension to a bot](#connect-the-app-or-the-extension-to-a-bot)
- [Questions and answers](#questions-and-answers)

## The first four questions

When you open it for the first time, it asks:

1. **What do you want to do?** Sell or buy, which coin, which currency.
2. **Which payment methods do you use?** This matters most. An offer that pays by a method you don't have is worth nothing to you.
3. **When should it tell you?** All the time, or only after you get paid. See below.
4. **Is there a rate you are waiting for?** Leave it empty if not. You hear about new highs either way.

You can change all of it later under **Alerts → Edit**.

## Only after you get paid

Most people don't have something to sell every day. With **Only after I get paid**, an alert has two states:

- **Waiting for your next payment.** No alerts at all. But the rate is still recorded, so the highs, the lows, the chart and the best time of day are always up to date.
- **Running.** You tap **I got paid** on the green card and enter how much you got and from which rate you want to sell. Both are optional. From then on, the alerts come.

When you have sold, tap **I sold it**, in the app or right on the alert. It is silent again until the next payment.

The amount is also a filter: only offers that accept it count. If you leave the amount empty, it stays as it was the last time.

You can set this for each alert under **This alert runs**. For buying, the choice is called **Only when I want to buy**.

## Is my rate realistic?

Type the rate you want, and a note below the box tells you what to expect. It looks at the last 7 days and counts only offers that fit your filters.

| It says | It means |
| --- | --- |
| **Realistic** | The rate got there on at least half of the last days, or it is very close |
| **Possible with some patience** | It got there on some days, or it was close |
| **Not likely soon** | It is clearly above the best of these days |
| **Not quite possible right now** | It is far above anything seen. Example: the rate is 133 and you want 137. |

If your rate is out of reach, it suggests a number that the rate got to on at least half of the days. Tap it to use it. It also tells you what traders who aren't verified pay.

In the first days there is no history yet, so it compares with the rate right now. Nobody can know the future: the note only says what was normal lately.

## The four screens

**Rates** shows how things look right now:

- **Best rate to sell** on the green card. This is the best offer that fits your filters. Below it you see how good that is, for example "Better than 87% of the last 7 days", and if Binance shows a better one that doesn't count, why. Tap the pencil to change your target.
- **Highest** and **Lowest** of the last 24 hours. The small number in the box is how far the rate is from there now.
- What your amount is worth at this moment, and whether that is more or less than a day ago.
- **Best time to sell**: the time of day when the rate is usually best. It needs three full days of checks before it can tell.
- **Rate over time** for 24 hours or 7 days. The small button next to it shows the numbers as a table.
- **Offers that fit you**. Tap one to open it on Binance.
- **Better-looking offers that don't count, and why**. Look here when Binance shows a better rate than the app.

**Alerts** lists what the app watches for you. Every alert has its own filters and rules, and you can have up to 10. For example, one for selling with bKash and one for buying with a bank transfer. The switch pauses an alert without deleting it.

**Updates** is the list of everything that happened, with the time and the offer.

**Settings** has the sound, quiet hours, language, colours and buttons to try the alerts. If you use a bot, you also find the link for your friends here.

## Which offers count

On Binance, the offer at the top is often one you can't use: the wrong payment method, a limit that doesn't fit, or a trader with almost no orders. These filters decide what the app treats as "the rate". Open **Alerts**, then **Edit**.

| Filter | What it does | At the start |
| --- | --- | --- |
| **I sell coins / I buy coins** | When you sell, the highest rate is best. When you buy, the lowest is. | I sell coins |
| **Coin** and **Currency** | USDT, USDC, FDUSD, BTC, ETH, BNB, SOL, XRP, DOGE or TRX, and your currency | USDT and BDT |
| **Amount you trade** | Only offers that accept this amount count. It can be in the coin or in your currency. | Empty: all count, except tiny ones |
| **Payment methods** | Only offers with one of these count, for example bKash or Nagad | None chosen: all count |
| **Completed orders, at least** | How many of their orders the trader finishes | 90% |
| **Orders in 30 days, at least** | Offers from traders with very few orders are often bait | 20 |
| **Also count traders who aren't verified** | Off, only verified merchants count, whom Binance has checked. On, you see more offers, but trading with them is riskier. | Off |

**Verified merchants and others.** On the Rates screen, right above the offers, you see who counts at the moment. With **Include others**, the rate, the highs and the alerts also follow traders who aren't verified. The app warns you first, marks their offers with **Not verified**, and says so in every alert. **Verified only** takes you back.

While you change them, a line at the bottom shows the best rate with these filters. Your chart and your highs stay when you change a filter: they move to the new level.

To never see one trader again, tap the block button next to their offer on the Rates screen. You can undo it in the filters of that alert.

## When it tells you

There are four rules. You can turn each one on or off, change its numbers, and choose how it reaches you. A number you leave empty is set automatically to fit the price. The sizes below are for a rate around 134 BDT.

### My target rate

You enter a number, for example 134.00. You get:

1. an alert as soon as the rate is **very close**, from 133.95 on. A rate of 133.96, 133.97 or 133.98 therefore counts too;
2. another one when it **reaches** 134.00.

If the rate then moves clearly away and comes back later, you hear about it again. **Tell me this much early** sets how close is close enough. With `0.10`, the first alert comes at 133.90.

### New highest rate

You get an alert when the rate is higher than in the last 24 hours. You can also compare with 6 hours, 7 days or 30 days.

When the rate climbs in small steps, you don't get a message for each one: at most one every half hour, or at once after a jump of 0.30 or more. If you enter your own number under **Again only if it's better by**, you hear about every step of that size.

### Falling from the top

After a high, the rate often turns quickly. When it is 0.30 below its last peak, you get one alert, so you can still sell before it drops further. The next one comes only after the rate has recovered and turned down again.

### Rate is not moving

When the rate has stayed within 0.40 for 3 hours, you get a **quiet** note. For example, it stays between 133.44 and 133.76 and doesn't go up. This never goes to Telegram unless you choose another level for it.

### And one extra: an offer that stands out

Sometimes one trader offers much more than everyone else, for example 135.00 while all others pay 134.15. That is not the real rate. Often it is gone in seconds, or it has terms that hardly anyone can meet.

So the app leaves such an offer out of the rate, the chart and the highs. If it is still there at the next check and reaches your target or beats the recent high, you get one message: "One offer stands out". Read its terms before you trade.

### When you buy

Everything works the other way round. The rules are then called **New lowest rate** and **Rising from the bottom**, and the target alert comes when the rate gets down to your number.

## Quiet, important, or call me

You choose this for every rule. At the start, everything is important, and only "not moving" is quiet.

| | Quiet | Important | Call me |
| --- | --- | --- | --- |
| **Android app** | A notification without sound | A notification with the sound you chose | Rings until you look, even if the phone is on silent |
| **Chrome extension** | A pop-up without sound | A pop-up with the sound you chose | The sound repeats until you click the pop-up, for up to a minute |
| **Telegram bot** | A line in **Updates**, never a message. With **Quiet notes on this device**, also a small notification without sound. | A message | A message, and your Telegram rings |

**To let Telegram ring,** send `/call` to the bot and follow the two steps. Bots can't call people themselves, so this uses CallMeBot, a free service that isn't ours. You allow it once. It gets your Telegram username and one sentence with the rate, nothing else. If the call doesn't come through, open Telegram's **Settings → Privacy and Security → Calls** and choose **Everybody**. It makes at most one call a minute.

During **Quiet hours**, Telegram stays silent and sends you one summary afterwards. Pop-ups and notifications come without sound. Target alerts still come through, unless you switch that off too.

## Good settings to start with

| You want | Do this |
| --- | --- |
| Only offers you can really use | Choose your payment methods and enter your usual amount. This matters more than anything else. |
| Silence as long as you have nothing to sell | Choose **Only after I get paid** |
| To hear about one price only | Set a target and turn off **New highest rate** and **Falling from the top** |
| Never to miss your target | Choose **Call me** for it |
| Fewer messages about new highs | Compare with 7 days instead of 24 hours, or enter `0.20` under **Again only if it's better by** |
| To hear earlier that it falls | Enter `0.15` under **Tell me once it fell by** |
| Fewer bad offers | Raise the completed orders to 95% and the orders in 30 days to 100 |
| No messages at night | Turn on **Quiet hours** in Settings |

If you get no alerts at all, the alert may be waiting for your next payment, or your filters are too strict. Look at the line at the bottom while you edit: it says when no offer fits.

## On your phone

**Android app.** It looks at the rate every 2 minutes, also while it is closed, and uses a few MB of data a day. While an alert waits for your next payment, it looks every 5 minutes, and at once when you open the app. In **Settings** you can change how often it looks, choose the sound, and tap **Put the rate on my home screen**.

Two permissions make it work: notifications, and working in the background. The app reminds you if one is missing. Some phones close apps to save power, for example Xiaomi, Oppo, Vivo and Realme. If alerts stop after a while, allow *Autostart* for the app in the phone's settings.

It goes on by itself after you restart the phone. When the phone was offline, for example in airplane mode, it looks at the rate as soon as it is back online. What happened in between, it can't know. For alerts at any time, connect it to a [bot](#connect-the-app-or-the-extension-to-a-bot).

**iPhone.** Use the Telegram bot. To have the app on your home screen, send `/app` to the bot, open the link in Safari, tap **Share**, then **Add to Home Screen**.

## In Telegram

**Send a number**, like `134`, to set your target. The bot also tells you whether that is realistic.

| Send | What you get |
| --- | --- |
| `/rate` | The best offers now, and how good the rate is |
| `/paid 500` | You got 500 USDT: your alerts start. Add the rate you want if you like: `/paid 500 134.5` |
| `/sold` | Sold: silent until your next payment |
| `/alerts` | Your alerts, with buttons to start or pause them |
| `/call` | Lets your Telegram ring |
| `/pause` and `/resume` | Turns everything off and on |
| `/app` | A link that opens your alerts in a browser. It works once, for 10 minutes. |
| `/help` | A short overview |

You can also just write "paid 500" or "sold", in English or Bangla. The **Rates** button next to the message field opens the app inside Telegram.

Each alert comes with buttons: **Open this offer**, **All offers**, **Quiet for 1 hour**, after a target alert **Move target to …**, which sets the next target a little better, and **I sold it** if the alert only runs after a payment.

For quiet notes on your phone, send `/app`, open the link in your phone's browser and turn on **Quiet notes on this device** in Settings.

## If the bot is yours

The first person who presses **Start** with the button from the setup page becomes the owner. In the app under **Settings** you then find:

- **Give it to others**: the link for your friends. Everyone gets their own private alerts.
- **People using your bot**: how many people and alerts there are, and **Who can join**. With **I approve each person**, the bot asks you about each new person, and you answer with **Let them in** or **Block**.

`/stats` shows the same numbers in the chat. Only the owner can use it.

To give someone your exact settings, open **Alerts** and tap the share button on an alert. The link contains the filters and rules, but not your amount, its name, or the traders you blocked. It works for 90 days.

The free Cloudflare plan is enough for you and dozens of friends. People with the same filters share one check. If there are very many different filters, the checks come a little less often by themselves, so you stay within the free plan. Should it ever be used up, the server is silent until midnight UTC. Until then, the phones and browsers that are connected go on by themselves.

Please tell the people you invite that you run the server. You see their Telegram names, and their alerts are stored in your Cloudflare account.

## Connect the app or the extension to a bot

Open **Settings** in the app or the extension, enter the server's address under **Telegram, day and night** and press **Connect**. In Telegram, press **Start**, then **Yes, connect it**. Your alerts move to the server, and from then on you see the same ones everywhere. The address can be your own or a friend's.

On the phone, important alerts then come through Telegram, so you don't get them twice. If you want them from the app as well, turn on **Important alerts from this app too**.

**Without a server,** the extension can also send alerts to Telegram while your browser runs. In its Settings, open **Telegram only while this browser runs**. Create a bot with [@BotFather](https://t.me/BotFather), send it any message, and paste its token there. It is quicker to set up, but silent when your computer is off.

**Disconnect** in Settings brings your alerts back to the device.

## Questions and answers

**Binance shows a better rate than the app. Why?**
Look at the green card first: if a better offer doesn't count, it says why, for example because the trader finishes too few orders. You can change that in the filters. If it says nothing, the offer is from a trader who isn't verified, because the app counts verified merchants only. On Binance you see the same if you turn on the filter for verified merchants there, choose your payment method and enter your amount. Rates also change within seconds, and the app looks every minute or two.

**"Binance has no offers in my currency."**
Then it isn't your filters: Binance itself lists nothing for this coin and currency. In some countries, P2P isn't available. Choose another currency, or look whether **Include others** finds something.

**The bot says that Binance doesn't answer this server.**
Binance doesn't answer requests from every place, and some of Cloudflare's servers are refused. Your phone and your browser are ordinary visitors, so they get an answer. [Connect one of them](#connect-the-app-or-the-extension-to-a-bot) and keep it running: it looks at the rates and passes them on, and the bot sends the alerts as usual. If the bot is yours, your device does that for your friends' alerts too. While all of yours are off, friends who have the app or the extension still get their alerts, because their own device looks for them. Friends who only use Telegram hear that the alerts are paused. The bot tries again every ten minutes and goes on alone as soon as Binance answers. `/stats` shows how things stand.

If you want alerts without any device of yours, run the server on a computer that stays on, at home for example. [This is how](../README.md#alerts-day-and-night), at the end of that part.

**The app says that my alert server isn't answering.**
The server was deleted, or its free plan is used up for today. After ten minutes without an answer, the app and the extension go on by themselves: same alerts, but they come on this device and not on Telegram. When the server answers again, they go back to it and take along what you changed. If it is gone for good, press **Disconnect** in Settings.

**My target was 134 and Binance showed 134 for a moment, but I got no alert.**
The app looks every minute or two. An offer that comes and goes in between can't be seen. An offer far above all others must also still be there at the next check, because most of those are bait.

**Can it notice by itself that I got paid?**
No. For that it would need access to your account, and it never asks for one. One tap on **I got paid** is enough.

**The phone app stopped telling me anything.**
Open it. If it shows a reminder at the top, tap **Allow**. Then check *Autostart* and battery saving in the phone's settings. Try it with **Settings → Send an important alert**.

**The extension is switched off, or it's gone.**
Open `chrome://extensions` and turn on **Developer mode**. It has to stay on. If you moved, renamed or deleted the folder, click **Load unpacked** and choose it again. If Chrome asks whether it should turn off developer extensions, keep them on.

**I don't get pop-ups on my computer.**
Click **Send an important alert** in Settings. If nothing appears, allow notifications for your browser. On Windows: **Settings → System → Notifications**. On a Mac: **System Settings → Notifications**. Also check that "Do not disturb" or a focus mode is off.

**The bot doesn't answer.**
Open the address of the server in a browser. If it shows the setup page, the bot isn't connected yet, so paste your token there. If you see the normal page, press **Start** in the bot again.

**I got the message "Rate alerts are paused".**
Nobody could see the rate for a while. The message says why. Either Binance itself doesn't answer: then you don't need to do anything, and you hear when it works again. Or Binance refuses the server and no phone or browser was on to look: then open yours.

**My token got out.**
Send `/revoke` to [@BotFather](https://t.me/BotFather), then open `https://<your address>/setup.html` and paste the new token. Nothing else changes.

**Can it trade for me?**
No. It only reads public offers and has no access to any account. You open the offer and trade on Binance yourself.

**Does it cost anything?**
No. The app and the extension are free, and so are a Telegram bot, the Cloudflare plan it uses, and the calls.

**How do I remove everything?**
Android app: uninstall it. Extension: click **Remove** in `chrome://extensions` and delete the folder. As a user of a bot: open **Settings** there, choose **Delete all my data**, then block the bot. As the owner: delete the Worker `p2p-rate-alert` in your Cloudflare dashboard and send `/deletebot` to @BotFather.
