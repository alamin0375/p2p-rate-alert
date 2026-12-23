# How to use P2P Rate Alert

[বাংলায় পড়ুন](guide.bn.md) · [Back to the start page](../README.md)

Not installed yet? Start with [the Chrome extension](../README.md#install-the-chrome-extension) or [your own Telegram bot](../README.md#alerts-day-and-night). Everything below works the same in both.

- [The four screens](#the-four-screens)
- [Which offers count](#which-offers-count)
- [When it tells you](#when-it-tells-you)
- [Good settings to start with](#good-settings-to-start-with)
- [Important or quiet](#important-or-quiet)
- [In Telegram](#in-telegram)
- [If the bot is yours](#if-the-bot-is-yours)
- [Telegram and the extension together](#telegram-and-the-extension-together)
- [Questions and answers](#questions-and-answers)

## The four screens

**Rates** shows how things look right now:

- **Best rate to sell** on the green card. This is the best offer that fits your filters. Click the pencil to change your target.
- **Highest** and **Lowest** of the last 24 hours. The small number in the box is how far the rate is from there now.
- What your amount is worth at this moment, and whether that is more or less than a day ago.
- **Best time to sell**: the time of day when the rate is usually best. It needs three full days of checks before it can tell.
- **Rate over time** for 24 hours or 7 days. The small button next to it shows the numbers as a table.
- **Offers that fit you**. Click one to open it on Binance.
- **Better-looking offers that don't count, and why**. Look here when Binance shows a better rate than the app.

**Alerts** lists what the app watches for you. Every alert has its own filters and rules, and you can have up to 10. For example, one for selling with bKash and one for buying with a bank transfer. The switch pauses an alert without deleting it.

**Updates** is the list of everything that happened, with the time and the offer.

**Settings** has the sound, quiet hours, language, colours and a test button. If you use a bot, you also find the link for your friends here.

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
| **Verified merchants only** | Merchants are checked more closely by Binance, but there are fewer of them | Off |

While you change them, a line at the bottom shows the best rate with these filters.

To never see one trader again, click the block button next to their offer on the Rates screen. You can undo it in the filters of that alert.

## When it tells you

There are four rules. You can turn each one on or off, change its numbers, and choose **Important** or **Quiet**. A number you leave empty is set automatically to fit the price. The sizes below are for a rate around 134 BDT.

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

When the rate has stayed within 0.40 for 3 hours, you get a **quiet** note. For example, it stays between 133.44 and 133.76 and doesn't go up. This never goes to Telegram unless you switch it to **Important**.

### And one extra: an offer that stands out

Sometimes one trader offers much more than everyone else, for example 135.00 while all others pay 134.15. That is not the real rate. Often it is gone in seconds, or it has terms that hardly anyone can meet.

So the app leaves such an offer out of the rate, the chart and the highs. If it is still there at the next check and reaches your target or beats the recent high, you get one message: "One offer stands out". Read its terms before you trade.

### When you buy

Everything works the other way round. The rules are then called **New lowest rate** and **Rising from the bottom**, and the target alert comes when the rate gets down to your number.

## Good settings to start with

| You want | Do this |
| --- | --- |
| Only offers you can really use | Choose your payment methods and enter your usual amount. This matters more than anything else. |
| To hear about one price only | Set a target and turn off **New highest rate** and **Falling from the top** |
| Fewer messages about new highs | Compare with 7 days instead of 24 hours, or enter `0.20` under **Again only if it's better by** |
| To hear earlier that it falls | Enter `0.15` under **Tell me once it fell by** |
| Fewer bad offers | Raise the completed orders to 95% and the orders in 30 days to 100 |
| No messages at night | Turn on **Quiet hours** in Settings. Target alerts still come through, unless you switch that off too. |

If you get no alerts at all, your filters may be too strict. Look at the line at the bottom while you edit: it says when no offer fits.

## Important or quiet

| Where you use it | Important | Quiet |
| --- | --- | --- |
| Telegram bot | A Telegram message | A line in **Updates**. If you turn on **Quiet notes on this device**, also a small notification without sound. |
| Extension | A pop-up with the sound you chose | A pop-up without sound |
| Both together | Telegram message and pop-up with sound | A pop-up without sound |

The number on the extension's icon turns yellow when there is something you haven't seen.

During **Quiet hours**, Telegram stays silent and sends you one summary afterwards. Pop-ups come without sound.

## In Telegram

**Send a number**, like `134`, to set your target. That is all most people need.

| Send | What you get |
| --- | --- |
| `/rate` | The best offers now |
| `/alerts` | Your alerts, with buttons to pause them |
| `/pause` and `/resume` | Turns everything off and on |
| `/app` | A link that opens your alerts in a browser. It works once, for 10 minutes. |
| `/help` | A short overview |

The **Rates** button next to the message field opens the app inside Telegram.

Each alert comes with buttons: **Open this offer**, **All offers**, **Quiet for 1 hour**, and after a target alert **Move target to …**, which sets the next target a little better.

For quiet notes on your phone, send `/app`, open the link in your phone's browser and turn on **Quiet notes on this device** in Settings. On an iPhone, first add the page to your home screen and open it from there.

## If the bot is yours

The first person who presses **Start** with the button from the setup page becomes the owner. In the app under **Settings** you then find:

- **Give it to others**: the link for your friends. Everyone gets their own private alerts.
- **People using your bot**: how many people and alerts there are, and **Who can join**. With **I approve each person**, the bot asks you about each new person, and you answer with **Let them in** or **Block**.

`/stats` shows the same numbers in the chat. Only the owner can use it.

To give someone your exact settings, open **Alerts** and click the share button on an alert. The link contains the filters and rules, but not your amount, its name, or the traders you blocked. It works for 90 days.

The free Cloudflare plan is enough for you and dozens of friends. People with the same filters share one check. If there are very many different filters, the checks come a little less often by themselves, so you stay within the free plan.

Please tell the people you invite that you run the server. You see their Telegram names, and their alerts are stored in your Cloudflare account.

## Telegram and the extension together

**With a bot that runs day and night:** in the extension, open **Settings**, enter the server's address under **Telegram, day and night** and click **Connect**. In Telegram, press **Start**, then **Yes, connect it**. Your alerts move to the server, and from then on you see the same ones everywhere. The address can be your own or a friend's.

**Without a server:** in the extension's Settings, open **Telegram only while this browser runs**. Create a bot with [@BotFather](https://t.me/BotFather), send it any message, and paste its token there. It is quicker to set up, but silent when your computer is off.

**Disconnect** in Settings brings your alerts back into the browser.

## Questions and answers

**Binance shows a better rate than the app. Why?**
Binance puts promoted offers at the top and shows all payment methods and limits. On the Rates screen, open **Better-looking offers that don't count, and why**. Every offer there has its reason next to it.

**My target was 134 and Binance showed 134 for a moment, but I got no alert.**
The app checks once a minute. An offer that comes and goes in between can't be seen. An offer far above all others must also still be there at the next check, because most of those are bait.

**The extension is switched off, or it's gone.**
Open `chrome://extensions` and turn on **Developer mode**. It has to stay on. If you moved, renamed or deleted the folder, click **Load unpacked** and choose it again. If Chrome asks whether it should turn off developer extensions, keep them on.

**I don't get pop-ups.**
Click **Send an important alert** in Settings. If nothing appears, allow notifications for your browser. On Windows: **Settings → System → Notifications**. On a Mac: **System Settings → Notifications**. Also check that "Do not disturb" or a focus mode is off.

**The bot doesn't answer.**
Open the address of the server in a browser. If it shows the setup page, the bot isn't connected yet, so paste your token there. If you see the normal page, press **Start** in the bot again.

**I got the message "Rate alerts are paused".**
Binance hasn't answered for ten minutes. The app keeps trying and tells you when it works again. You don't need to do anything.

**My token got out.**
Send `/revoke` to [@BotFather](https://t.me/BotFather), then open `https://<your address>/setup.html` and paste the new token. Nothing else changes.

**Can it trade for me?**
No. It only reads public offers and has no access to any account. You open the offer and trade on Binance yourself.

**Does it cost anything?**
No. The extension is free, and so are a Telegram bot and the Cloudflare plan it uses.

**How do I remove everything?**
Extension: click **Remove** in `chrome://extensions` and delete the folder. As a user of a bot: click **Delete all my data** in Settings, then block the bot. As the owner: delete the Worker `p2p-rate-alert` in your Cloudflare dashboard and send `/deletebot` to @BotFather.
