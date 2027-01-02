# Commitments for Mac

A native Mac app around the web app plus a desktop widget.

- **App** (`App/`): a window showing the web app. Exports open a Save panel, restore opens a file picker,
  outside links (Notion, course sites…) open in their own apps. ⌘1–⌘5 switch pages, ⌘R reloads.
- **Widget** (`Widget/`): small / medium / large desktop widget with today's progress and what's left.
  Clicking it opens the app on Today. The app hands the widget its data through a shared app-group
  file whenever your data changes (no network, no key).
- **Desktop pet** (`App/DeskPet.swift`): your animal in a see-through window that floats over other apps.
  Drag it, double-click it to open the app, right-click for a menu; Pet menu (⇧⌘P) turns it off. A note shows
  while Apple Music or Spotify plays (not music in a browser). The app ships with no pictures: load a pet file
  from the progress bar in the app (signed in, your iPhone then shows the same one). While a pet is showing, closing the window leaves the app running.
- **Shared** (`Shared/`): the widget summary model, used by both.

## Build
1. Xcode → Settings → Accounts → **+** → sign in with your Apple ID (a free Personal Team works).
2. Copy `Local.example.xcconfig` to `Local.xcconfig` and fill in your team ID, bundle ID prefix and web app host.
3. `cd mac && xcodegen` (install with `brew install xcodegen`), then open `Commitments.xcodeproj`.
4. Product → Run, or build from the terminal:
   `xcodebuild -project Commitments.xcodeproj -target Commitments -configuration Release -allowProvisioningUpdates SYMROOT="$PWD/build" build`
   and copy `build/Release/Commitments.app` to /Applications.

With a free Personal Team the signature lasts about a year; rebuild when it expires.
Sign in with Apple (`Auth/AppleSignIn.swift`, entitlement `com.apple.developer.applesignin`) needs a paid
Apple Developer account; with a free Personal Team, delete that entitlement from `project.yml` before
running `xcodegen`. Setup for the server and Supabase: see "Sign in with Apple and Delete account" in
the main README.

## iPhone

The same project has an iPhone app (`ICommit`) and its home-screen widget (`ICommitWidget`). It shows the
web app at `APP_HOST`, keeps an offline copy, opens Google sign-in in a Safari sheet, offers Sign in with
Apple, and feeds the widget.

- Simulator: `cd mac && xcodegen`, then run the `ICommit` scheme on an iPhone simulator.
- To try a copy running on this Mac, add the launch argument `-home http://localhost:8766/` (debug builds only).
- A real phone or TestFlight needs the team ID of a paid Apple Developer account in `Local.xcconfig`.

Grow a tree widget (`Widget/TreeWidget.swift`, iPhone only): the shared tree with its day and streak, in small,
medium, large and Lock Screen sizes. The page draws a still of the tree by itself (`Garden3D.picture`) whenever it
would look different; the app saves it with `treeSnapshot()` in the app group (`Shared/Tree.swift`). It
updates while the app is open, so after a day away it says "Open to see today". The gallery's sample picture
is in `iOS/Widget/Assets.xcassets`.

Notifications: the page works out the next reminders and the app schedules them on the device
(`Notify/Reminders.swift`). Turn them on from the card on This week (iPhone), or under Reminders inside the app.
Nudges from your tree buddy come through Apple's push service (`iOS/App/Push.swift`, `server/push.mjs`,
`supabase/push.sql`); a phone's address is saved only while it allows notifications.
