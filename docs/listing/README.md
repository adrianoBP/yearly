# Listing Yearly

What to paste where, for the Google Workspace Marketplace and the GitHub page. `node docs/screenshots/take.mjs listing`
makes the images in this folder again.

- [Before you start](#before-you-start)
- [Marketplace: app configuration](#marketplace-app-configuration)
- [Marketplace: store listing](#marketplace-store-listing)
- [GitHub](#github)

## Before you start

1. Deploy, then check that <https://yearly.adrianobp.dev/terms> and <https://yearly.adrianobp.dev/about#help> open. The
   listing needs both.
2. In Google Cloud, open **Google Auth Platform** for Yearly's project and check that:
   - the app's name is exactly `Yearly`, the same as in the listing
   - the user type is **External**, and publishing status is **In production**
   - verification is complete for every scope [below](#oauth-scopes). Google won't approve the listing before that, and asks
     for a video showing what each scope is for.
3. Google's setup guide says to turn on billing for the project. If it asks for a card you don't want to add, stop there.
4. Enable the **Google Workspace Marketplace SDK** (not the Marketplace API).

## Marketplace: app configuration

| Field | Value |
|---|---|
| App visibility | **Public**. This can't be changed once saved |
| Installation settings | Individual + Admin Install |
| App integration | Tick **Web app** only. Not **Drive app**: that's for apps that open or create files from Google Drive. Yearly only keeps its settings in a hidden folder there, which the `drive.appdata` scope below covers |
| Universal navigation URL | `https://yearly.adrianobp.dev/` |
| Web app icons | `icon-48.png`, `icon-96.png`, from this folder. Google's guide puts them on the store listing page, with the other icons |
| Developer name | Adriano Boccardo |
| Developer website URL | `https://yearly.adrianobp.dev/about` |
| Developer email | Your own contact address: Google uses it for the review |
| Trader status | Yours to decide: it's a statement under EU consumer law. A trader acts for their trade, business or profession, and must give a postal address. A non-trader acts for non-professional purposes |
| Application website URL (optional) | `https://yearly.adrianobp.dev/about`: a page that describes the app. The navigation URL above is the app itself |

### OAuth scopes

Exactly these four, both here and on the consent screen (**Google Auth Platform → Data Access**), plus `userinfo.email` and
`userinfo.profile`, which Google adds by itself. They are also the ones the app asks for (`googleLoginScopes` in
`src/app/app.config.ts`). Paste the whole addresses: Google's list has narrower calendar scopes with similar names, and with
those the app asks for permissions again after installing, which Google rejects.

Before submitting, install Yearly from the listing with an account that has never used it, open it and click **Continue with
Google**. No second permission screen may appear. **Continue and stay signed in** shows Google's screen again on purpose.

| Scope | Why Yearly needs it (also useful for the verification form) |
|---|---|
| `https://www.googleapis.com/auth/calendar.readonly` | List the user's calendars with their names and colours, and show their events in the year and day views |
| `https://www.googleapis.com/auth/calendar.events` | Create, change, move and delete events when the user does so in Yearly |
| `https://www.googleapis.com/auth/tasks` | Show the user's tasks in the day view, and tick off or delete them when the user asks |
| `https://www.googleapis.com/auth/drive.appdata` | Sync Yearly's own settings between the user's devices, in a hidden folder. It gives no access to other Drive files |

## Marketplace: store listing

**Language:** English

**Application name** (up to 50 characters; no Google product names)

```text
Yearly
```

**Short description** (up to 200 characters)

```text
See your whole year on one page. A free year view for Google Calendar™: all twelve months with every event in its calendar's colour. Plan trips, spot busy weeks and find the best days to take off.
```

**Detailed description** (up to 16,000 characters)

```text
Yearly shows all twelve months of your Google Calendar™ on one page. Every event is a coloured line under its days, so you can see at a glance which weeks are full, which are free, and how long until your next trip.

There's nothing to import. Sign in with Google and your year fills in, in your calendars' own colours. Events you add, change or delete in Yearly are saved in Google Calendar.

SEE YOUR YEAR
• All twelve months on one screen on a computer. On a phone, the months scroll and Yearly opens on today.
• Trips and other long events run as one unbroken line across their days.
• Hover over a day to preview it, or click it to see it hour by hour.
• Choose which calendars to show, and whether to include repeating events, birthdays and events you declined.

PLAN AND EDIT
• Drag across days to add an event, or describe it in words, such as "dinner Friday 8pm at Rosie's".
• In the day view, drag an event to move it, or drag its edge to change how long it lasts.
• Tick off your Google Tasks™ in the day view.
• Undo your last change.
• Search events by title or place, or jump to a date such as "next friday".

HELPFUL EXTRAS
• Leave planner: public holidays for your country, and the best days to book off around them.
• Countdowns: pin an event to see how many days are left.
• Where to be: a day's events on a map, in order, with routes between them.
• Year in review: charts of your busiest months, trips and nights away, from your own calendars.
• Weather warnings for coming events that have a place.
Each of these can be switched off in Settings.

PRIVACY
• Your browser gets your calendar straight from Google. Yearly's server doesn't keep a copy of it.
• If you turn on notifications, the server keeps each upcoming alert, with its event's title, only until it's sent.
• Your settings sync through a hidden folder in your own Google Drive™. Yearly can't see your other files.
• Your data is never sold or used for advertising.
• Logging out deletes that device's sign-in. You can remove Yearly's access at any time in your Google Account.

PRICE
Yearly is free and open source. A few optional extras, such as travel times and live flight status, need an API key that you get for free from the service behind them.

Google Calendar™, Google Tasks™ and Google Drive™ are trademarks of Google LLC. Yearly is an independent project and isn't made or endorsed by Google.
```

| Field | Value |
|---|---|
| Category | **Productivity → Task management**, where other calendar apps are |
| Pricing | **Free of charge** |
| Application icons | `icon-32.png`, `icon-48.png`, `icon-96.png`, `icon-128.png` |
| Application card banner | `card-banner.png` (220×140) |
| Screenshots | In this order: `screenshot-year.png`, `screenshot-day.png`, `screenshot-new-event.png`, `screenshot-leave-planner.png`, `screenshot-search.png`, `screenshot-year-review.png`, `screenshot-where-to-be.png` (2560×1600) |
| Terms of service | `https://yearly.adrianobp.dev/terms` |
| Privacy policy | `https://yearly.adrianobp.dev/privacy-policy` |
| Support | `https://yearly.adrianobp.dev/about#help` |
| Setup (optional) | `https://yearly.adrianobp.dev/about#how` |
| Regions | All regions |

## GitHub

On the repository's page, click the cog next to **About**:

**Description**

```text
Year view for Google Calendar: all 12 months on one page, with every event. Free and open source.
```

**Website:** `https://yearly.adrianobp.dev`

**Topics**

```text
google-calendar calendar year-view yearly-planner calendar-app year-planner annual-leave productivity google-tasks pwa angular typescript
```

Then in **Settings → General → Social preview**, upload `github-social-preview.png`: it's the picture shown when someone
shares the repository's link.
