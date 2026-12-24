# What's new

## 2.3.0

**Made for sharing**
- If your bot's server ever stops answering, the app and the extension go on by themselves after ten minutes, with the same alerts, and tell you. They go back when the server is there again.
- When Binance refuses the server and your own phone and browser are off, friends who have the app or the extension still get their alerts. Their device looks at the rates for them.
- One phone keeps up with many friends: it looks at up to 40 different filters at a time.

**No more guessing why Binance shows something else**
- If Binance shows a better rate that doesn't count, the green card says so and why.
- If Binance has no offers at all for a coin and currency, the app says that, instead of blaming your filters.

**Checked before it reaches you**
- Cloudflare tests every new version of the server before it goes live. If a test fails, the bot goes on with the version it has.
- Once a day, GitHub compares the app with the real Binance and reports any difference.

## 2.2.0

**Only verified merchants**
- The rate, the highs and all alerts now follow verified merchants, the traders Binance has checked. Your existing alerts switch over by themselves and keep their charts.
- To count other traders too, choose **Include others** right above the list of offers. A warning comes first, and from then on their offers are marked, in the app and in every alert.
- The link **All offers on Binance** opens with your payment method.

**When Binance doesn't answer your bot's server**
- Some servers are refused by Binance. Then your phone app or your browser looks at the rates, and the bot sends the alerts as usual, to your friends too. Keep one of them connected and running.
- `/stats` and the Settings say how the bot gets its rates. As soon as Binance answers the server, it goes on alone.

## 2.1.0

**An Android app**
- Works on its own, without a server: it checks the rate in the background and tells you, also when the app is closed.
- Keeps going while the phone sleeps and after it was restarted, and looks at once when the phone is back online.
- Shows the rate in the notification bar, and on your home screen if you like.

**Only after you get paid**
- Each alert can run all the time, or only while you have something to sell. Tap **I got paid** to start it and **I sold it** to let it rest. In Telegram, send `/paid 500` and `/sold`.
- The rate is recorded all the time, so the highs, the lows and the best time of day are there when you need them.

**Is my rate realistic?**
- Below the rate you want, a note says how likely it is, for example "It got there on 5 of the last 7 days" or "Not quite possible right now". It counts only offers that fit your filters, and suggests a better number if yours is out of reach.

**Call me**
- Every rule can now be quiet, important, or ring. The phone rings until you look, Chrome repeats the sound, and Telegram rings like a normal call once you have set it up with `/call`.

**Easier to use**
- New users answer four short questions instead of finding the long form.
- Opening the app, or pressing refresh, always shows the rate of that moment.
- Changing your filters keeps the chart and the highs.
- The main card says how good the rate is right now, for example "Better than 87% of the last 7 days".
- The app and the extension tell you when there is a new version.

## 2.0.0

**Alerts day and night**
- Your own free Telegram bot watches the rate, even when your phone and computer are off.
- Share it with one link. Everyone gets their own private alerts, and you can decide who may join.
- Send the bot a number, like `134`, to set your target.

**Smarter alerts**
- Near your target: with a target of 134.00, the first alert comes at 133.95.
- Falling: one alert when the rate turns down after a high, so you don't miss the moment.
- Not moving: a quiet note when the rate stays the same for hours. No sound, no Telegram.
- Bait doesn't fool it: one offer far above all others is not the rate. If it stays, you get one message about it.
- New highs come at most every half hour while the rate climbs in small steps.

**More to customize**
- Up to 10 alerts, each with its own filters and rules, and every rule can be important or quiet.
- Quiet hours with one summary afterwards, and "Quiet for 1 hour" on every alert.
- 10 coins, many currencies, English and Bangla, light and dark, five colours, five sounds.

**A new look**
- What your amount is worth now, the best time of day to sell, the rate over time, and the reason why an offer doesn't count.

Your settings from version 1 are kept.
