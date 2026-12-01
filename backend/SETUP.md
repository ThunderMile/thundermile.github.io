# Portfolio status

The [GitHub Pages homepage](https://thundermile.github.io/) and [Cloudflare preview](https://thundermile-portfolio.thundermile.workers.dev/) read the [shared status](https://mile-portfolio-status.thundermile.workers.dev/api/status) over HTTPS. A fresh Watch workout takes priority over the current Discord game. The **Since start** timer includes pauses. A workout end clears the timer and restores the next eligible activity. Discord supplies the Playing title and a recognized League of Legends mode when the presence includes one. The Worker verifies application artwork and the homepage uses the pixel gamepad when artwork is unavailable.

## Apple Watch Workout automations

Start and end workouts in Apple's built-in **Workout** app. Apple Fitness records them as usual. The supported way to supply the active workout type to the site is a Shortcuts trigger filtered by type and a preset on the Health Preview action. HealthKit's session recovery and mirroring apply to an app's own workout sessions. [Apple workout recovery](https://developer.apple.com/documentation/healthkit/hkhealthstore/recoveractiveworkoutsession(completion:)) · [Apple Watch Workout triggers](https://support.apple.com/guide/shortcuts/event-triggers-apd932ff833f/ios)

1. In iPhone **Shortcuts → Automation**, tap **+** and add the **Apple Watch Workout** trigger from the **Automation** category. Set the workout type and **Is Started**. Leave **Automation** on in the trigger's expanded settings, or select **Run Immediately** if your iOS version offers that option.
2. Add the **Health Preview → Start Workout** action and tap its type parameter to select the preset below. Save and repeat for each additional type. Where needed, use the shortcut's **Info → Privacy → Allow Running When Locked**. [Apple's automation setup](https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/ios)
3. Reuse **Local Run** for **Running** and **Local End** for **Any Workout → Is Ended → Health Preview → End Workout**. Those shortcuts use the origin and token saved in Health Preview. Keep the existing **Running-web** setup until you have confirmed a native Watch start and end on the public page.

| Watch trigger filter | Health Preview preset |
|---|---|
| Running | Running |
| Traditional Strength Training and Functional Strength Training | Strength Training |
| Swimming, when available in the picker | Swimming |
| Jump Rope | Jump Rope |
| Badminton | Badminton |
| Any Workout (optional fallback) | Generic Workout |

The generic fallback displays **Workout** for any workout with no matching type automation. Use it for swimming if the picker omits Swimming. When both start automations fire within 30 seconds, a specific type can refine the generic start, and the specific label takes priority. The iPhone start and end triggers drive elapsed-since-start time, including pauses.

### Existing POST shortcuts

The production destination is `https://mile-portfolio-status.thundermile.workers.dev/api/events`. In **Get Contents of URL**, use **POST** and **JSON**, with `Content-Type: application/json` and `Authorization` set to `Bearer ` followed by the private write token. Preserve the timezone in `at` and reuse the same timestamp on retry.

| Event | Fields |
|---|---|
| Workout start | `source=workout`, `action=start`, `kind`, `at` |
| Workout end | `source=workout`, `action=end`, `at`. An existing `kind` field is accepted. |

Supported kinds are `running`, `swimming`, `strength`, `jump_rope`, `badminton` and `workout`. An accepted event returns `{"applied":true}`. A duplicate or older event returns `{"applied":false}`.

## iPhone Health Preview

Open `devices/HealthPreview.xcodeproj` in Xcode and select the `HealthPreview` scheme. In **Health Preview → Sync Settings**, save the HTTPS Worker origin and the private write token. The iPhone stores both in Keychain.

Turn on **Share Apple Music** in **Sync Settings** and allow **Media & Apple Music** access. Health Preview reads the built-in Music player's playback state and current track. While the app is active, it reports playback changes and refreshes a playing track about every 30 seconds. A playing observation with both title and artist displays **Now playing · Title — Artist**. Pause or stop clears it on the next successful poll. The Worker and browser expire it 90 seconds after the original observation, including when iOS suspends Health Preview.

When Apple Music has no fresh playing track, the same row shows **Played today · Title — Artist**. The Worker uses its `QQMUSIC_API_KEY` secret to fetch QQ Music Skills' daily report every 15 minutes. It caches the report and rotates one distinct song across visitors every five minutes. The report day rolls over at midnight in China (UTC+8). With no songs from the new day, the row stays hidden until the report has a usable song. [Tencent's daily report](https://github.com/tencentmusic/qqmusic-skills/blob/main/qqmusic/me.md)

The heart is independent of the fox activity. **Share heart rate** in the iPhone app and `PUBLIC_HEART_RATE=true` on the Worker enable display of recent authorized Apple Watch samples from the iPhone's HealthKit store. The page shows BPM and the measurement age for two hours from the original Watch measurement and includes that time in **Last update**. At expiry, the open page shows a stationary `♥ --`. HealthKit determines when Watch readings reach the iPhone and when the app may read them. The app queues the reading for retry if transport fails and checks again when protected data becomes available after unlock. [Apple Watch sampling](https://support.apple.com/en-lamr/120277) · [HealthKit background delivery](https://developer.apple.com/documentation/healthkit/hkhealthstore/enablebackgrounddelivery(for:frequency:withcompletion:))

While heart-rate sharing is enabled, Health Preview also requests a background check even with an empty upload queue. The requested eligibility is 15 minutes out, or sooner for pending retries. iOS decides when to run it. On a Debug build, **Sync Settings → Health Delivery Timing** shows the next eligible time and the last time iOS launched the task. [Apple background tasks](https://developer.apple.com/documentation/uikit/using-background-tasks-to-update-your-app)

To confirm a background delivery, keep the app in the background and watch the measurement and receipt times, then repeat with the phone locked. A new measurement timestamp and a corresponding receipt before the app is reopened prove that exact sample reached the Worker. The visible page polls every 12 seconds.

```sh
curl -fsS https://mile-portfolio-status.thundermile.workers.dev/api/status |
  jq '.heart | if . then {measuredAt, receivedAt} | map_values(if . then (. / 1000 | todateiso8601) else null end) else null end'
```

### Sleep Focus and Last sleep

In iPhone **Shortcuts → Automation**, create a trigger for the **Sleep** Focus turning on and add **Health Preview → Start Bedtime**. Create a second for the Sleep Focus turning off with **Health Preview → End Bedtime**, and leave both automations enabled. If your setup uses only Sleep Schedule, use **Sleep → Bedtime Begins → Start Scheduled Sleep** and **Sleep → Waking Up → End Bedtime**. The end action clears the status, with a 12-hour expiry if it fails to arrive.

In **Health Preview → Sync Settings**, turn on **Share last sleep** and grant sleep read access. While the right-hand activity card shows **Bedtime** or **Scheduled sleep**, the same card shows the latest completed main sleep. The public API omits the summary outside those states. The app prefers Watch samples, excludes recorded awake and in-bed-only intervals, and picks the longest completed session on the latest day with a main sleep. A candidate needs at least two hours asleep and a 90-minute gap after the last related observation. Times on the site use Central Time. **Sync Saved Run** and **Sync Last Sleep** continue to send private summaries to `POST /api/health/summaries`.

### Physical device preview

1. Select the connected iPhone as the **HealthPreview** run destination. In **Signing & Capabilities**, select the development team that can provision HealthKit. Build the Debug configuration and open the app.
2. From `backend`, run `PORTFOLIO_WIFI_IP=<Mac-private-IPv4> PUBLIC_HEART_RATE=true node preview.mjs --device`. The Mac browser uses [http://127.0.0.1:8768/](http://127.0.0.1:8768/). The preview listens for authenticated writes at the specified private IP and runs with temporary Worker state and a dedicated test token. It reads game presence from the same Discord account as the public site.
3. In **Sync Settings**, save `http://<Mac-private-IPv4>:8768` and the private token from `backend/.preview-data/device-write-token`. Allow local network access when prompted. **Development → Check Local Backend** confirms connectivity and authentication without changing activity. Release builds use HTTPS.
4. Authorize reading in Health Preview and enable **Share heart rate** for the test backend. In **Health Delivery Timing**, enable **Record Watch delivery timing**. The app records each sample's observation interval and when it first became readable to the app. **Read Available Samples** checks the last hour of readable heart-rate data. Backend receipt times are in the ignored `backend/.preview-data/device-delivery-*.jsonl` files.

For an overnight test, on the Watch use **Settings → Sleep → Sleep Tracking**. Charge the Watch to at least 30 percent and wear it to bed. Open the iPhone's **Health Delivery Timing** and enable recording before locking the phone. In the morning compare **Sleep** in the iPhone Health app against the interval and first-read times in Health Preview. The timing view records background versus active reads and protected-data availability. Stage sharing can stay off during this test.

### Location and local Bilibili preview

Install the updated iPhone app for the new rules. Existing Home and School pins carry over. In **Sync Settings → Location Sharing**, use **Set Home Here** and **Set School Here** to adjust the pins on the phone. A campus pin near the center of your regular buildings gives the best coverage. The **School coverage** picker sets the radius to 1.2, 1.6 (default), or 2.0 km.

| Setting | Default |
|---|---|
| Home zone | 180 m, checked before School, with a 75 m exit margin |
| School zone | Selected radius, with a 175 m exit margin |
| Madison area | 18 km from a rounded city center independent of the private pins |
| Travel confirmation | Two fixes at least 45 seconds apart and within 30 minutes, each certainly beyond 20 km |
| Fix quality | Up to 250 m reported uncertainty and at most 120 seconds old |

The app uses the reported accuracy when checking boundaries. **Allow Background Updates** uses Always authorization for geofence and significant-location notifications. In the background, confirming Travel depends on when iOS delivers the next fix. The **Update Location Now** button is available when sharing is on. The phone sends the coarse label, a city name for Travel and the fix timestamp. Home and School centers stay on the iPhone, and the public label expires after 24 hours without an update. [Apple Core Location](https://developer.apple.com/documentation/corelocation/getting-the-current-location-of-a-device)

Run the representative classifier cases from the repository root with a temporary output path.

```sh
xcrun swiftc devices/HealthPreview/LocationClassification.swift devices/Tests/LocationClassificationTests.swift -o /tmp/portfolio-location-tests
/tmp/portfolio-location-tests
```

The local preview enables the Bilibili app-open signal. In iPhone **Shortcuts → Automation**, create **App → 哔哩哔哩 → Is Opened → Run Immediately → Health Preview → Set Bilibili Presence** with **App Is Open** on. Create a second automation with **Is Closed** and **App Is Open** off. The signal has a 90-minute timeout and tells the preview only whether the app was opened or left.

## Isolated simulator demo

From `backend`, run `node preview.mjs --ephemeral` and open `http://127.0.0.1:8768/` in a Mac browser. In the iPhone simulator's **Sync Settings**, set the URL to `http://127.0.0.1:8768` and privately enter the local token from `backend/.preview-data/simulator-write-token`. Use **Start Workout · Running** and **End Workout** in the simulator settings to send test events. Simulator builds accept only a loopback backend. `pnpm test` covers the heart display with synthetic samples.

## Local preview and deployment

From `backend`, run `pnpm install --frozen-lockfile`, `pnpm test`, then `pnpm preview` using Node 24. The desktop preview is [http://127.0.0.1:8768/](http://127.0.0.1:8768/). Private preview state stays under the ignored `.preview-data` directory.

The status Worker uses a SQLite-backed Durable Object, the configured Lanyard account and `MUSIC_PROVIDER=push`. It uses `WRITE_TOKEN` for existing shortcuts, `IPHONE_WRITE_TOKEN` for Health Preview, and `QQMUSIC_API_KEY` for the Tencent report. Set each secret privately with `pnpm exec wrangler secret put` and its binding name. To deploy a reviewed backend change, use `pnpm exec wrangler login` followed by `pnpm exec wrangler deploy --keep-vars` in `backend`.

GitHub Pages publishes the repository root of `main`. The independent copy is served by the `thundermile-portfolio` Worker using [Cloudflare Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/). Both hosts use the existing status Worker. The portfolio pages and media are static and are served even when live status is unavailable.

From the repository root, install the backend dependencies and sign in to Wrangler, then run `pnpm --dir backend deploy:site --preview`. It deploys static files from the local commit to Cloudflare, including the preview-only Arts template. Run without `--preview` to mirror the public pages. Add `--dry-run` to check the archive and Worker setup before publishing.

After choosing a domain, add it as a Cloudflare zone and activate it with the registrar. In **Workers & Pages → thundermile-portfolio → Settings → Domains & Routes**, add the selected hostname as a **Custom Domain**. Cloudflare creates its DNS record and issues the certificate. Verify the new HTTPS URL and add the selected route to the deployment configuration for future deploys. [Cloudflare Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
