# Commitments

A personal commitment tracker: tick off daily and weekly commitments, see planned vs actual hours,
follow your timetable and application deadlines. Works as a home-screen web app on iPhone, in any
browser, and as a native Mac app with a desktop widget.

## Features
- **Commitments:** daily, weekly or one-off (dated); either a *task* (done or not) or a *counter*
  (e.g. 3 messages, 10 hours). Each has a page for notes, links and a Notion page.
- **Today / Week / Calendar:** fast ticking (tap to tick, hold to log minutes), a Mon–Sun grid with
  % ticked and planned vs actual hours, and a day or week timeline.
- **To buy:** a shopping whiteboard on Routine with tick boxes and your own sections; paste a whole list at once.
- **Grow a tree:** a shared tree that grows when you and a buddy finish your day, with a whiteboard for
  messages to each other (run `supabase/board.sql` once, after `supabase/safety.sql`).
- **Calendar import:** paste any iCal (.ics) link (Google, Outlook, iCloud, school timetables).
  Repeating events become *schedule* (shown, not counted as to-dos); one-offs become *tasks*. Mark a
  calendar as "my timetable" to treat all its events as schedule.
- **Applications:** openings, deadlines and next steps on a month calendar, with apply links. Add roles
  by hand, or download the Notion template (`templates/notion-applications.csv`) and import your tracker
  as a CSV. The owner of the deployment can also read their Notion database live.
- **Reminders:** the iPhone and Mac apps notify you before timed tasks and meetings, the day before
  application deadlines, in the evening for tasks and routines not yet ticked, and with a morning briefing.
- **Calendar link:** timed one-offs, project meetings and application dates as a private calendar link
  you add to Google Calendar (or Apple Calendar, Outlook). No Google permissions needed; Google reads
  the link every few hours.
- **Sync** between devices with a private key (no accounts). Per-record merge, so edits on two
  devices don't overwrite each other.
- **Apps and widgets:** native iPhone and Mac apps with home screen and desktop widgets (`mac/`).
- **Offline-first:** data lives in IndexedDB on each device; sign in to keep a copy and sync.

## Layout
| Path | What it is |
|---|---|
| `index.html`, `app.js`, `styles.css` | The app (plain HTML/CSS/JS, no build step, no dependencies) |
| `ics.js` | Calendar parser (recurrence, time zones, exceptions) |
| `studyplan.js` | Academics: sorts a course's Moodle items into your parts and weeks, following your example week |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and home-screen install |
| `server/` | Cloudflare Worker: `/api/ics` (calendar relay), `/api/sync`, `/api/apps` (Notion), `/api/feed` (calendar link), storage on D1 |
| `mac/` | Native iPhone and Mac apps and their widgets (see `mac/README.md`) |
| `scripts/build.mjs` | Copies only the public files into `dist/` for deployment |
| `test/` | `npm test`; `npm run dev` runs the Worker locally |

## Deploy (Cloudflare Workers, free plan)
```bash
npm install
npx wrangler login
npx wrangler d1 create commitments          # put the id in wrangler.toml
npx wrangler d1 execute commitments --remote --file server/schema.sql
npm run deploy
```
Optional live Notion link for the Applications tab (one person, named in `APPS_OWNER_EMAIL`): create a read-only Notion integration, share your database with it, then
```bash
npx wrangler secret put NOTION_TOKEN
npx wrangler secret put NOTION_APPS_DATABASE   # the database link or ID
```

The calendar link needs no setup.
Sign-in uses only Google's basic scopes (openid, email, profile), so the app can be published without
Google's verification review.

For Google's branding verification, prove the site is yours in [Search Console](https://search.google.com/search-console):
add a **URL prefix** property for your app's address, choose **HTML file**, and store the file's name:
`npx wrangler secret put GOOGLE_SITE_VERIFICATION` (e.g. `google1a2b3c4d.html`). The home page links to
`privacy.html` and `terms.html`, which Google asks for.

Open **⋯ → Google Calendar** to make the calendar link.

### Sign in with Apple and Delete account (needed for the App Store)
Apple's rules want **Sign in with Apple** next to Google in the iPhone and Mac apps (guideline 4.8),
and a way to **delete your account** inside the app (5.1.1(v)). Both are built in; they need this setup once:

1. **Apple Developer → Certificates, Identifiers & Profiles → Identifiers →** your app's ID
   (`<BUNDLE_ID_PREFIX>.commitments`) → tick **Sign in with Apple** → Save. (Xcode's automatic
   signing usually does this for you once the entitlement is in the project; check it's ticked.)
2. Tell the server which app may sign in (several bundle IDs: separate them with commas):
   ```bash
   npx wrangler secret put APPLE_CLIENT_IDS   # e.g. com.yourname.commitments
   ```
3. **Supabase → Authentication → Sign In / Providers → Apple →** turn it on and put the same bundle ID
   in **Client IDs**. Nothing else is needed for sign-in from the apps (no Services ID or secret key).
4. **Supabase → SQL Editor:** run `supabase/delete-account.sql` (adds `delete_my_account()`).
5. Deploy (`npm run deploy`), then rebuild the apps: `cd mac && xcodegen`, then Archive in Xcode.

The Apple button appears only in the apps (version 1.2 on), after the server says it's set up. On the
website, sign-in stays Google only. Delete account is on Menu → Account for everyone: it deletes the
Supabase data first, then everything on the server (`DELETE /api/account`), then the copy on that device.
Someone who signs in with Apple and hides their email gets a private relay address, so a buddy can't
invite them by Gmail; they can still send invites to others.

## Report and block

People who share a tree or calendar, or who invite each other, get **Report or block**. Set it up once:
run `supabase/safety.sql` in Supabase → SQL Editor, then add your own sign-in email to `app_admins`
(the line is at the top of that file). Reports arrive in Table Editor → `reports`, and the app shows you a
notice while any are open. The Terms promise a response within 24 hours.

## Privacy
Your data stays on your devices. With sync on, a copy is stored in your own Cloudflare D1 database
under a hash of your private sync key. With the calendar link on, the items
the link shows are stored there too. Calendar links and the sync key are stored on
the device, never in this repository.
