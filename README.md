# bbb-breakout-plugin

A [BigBlueButton](https://bigbluebutton.org/) 3.0 plugin that starts **pre-planned breakout rooms** from your LMS or app: room names, who goes where, duration, and options (free join, capture notes/slides, recording, and so on). Moderators start the rooms with one click during the meeting. The official create-API `groups` parameter does not reliably pre-fill the BBB 3.0 breakout panel (the client still opens on 2 rooms / 15 minutes), so this plugin calls the same `breakoutRoomCreate` GraphQL mutation the BBB client uses, in the moderator's own session.

## Features

- Starts planned rooms, duration, and options without using the stock breakout panel
- Assigns people by BBB `extId` first, then by a unique display name (case and Turkish letters ignored). Ambiguous names are not guessed
- People who are not in the meeting are listed as missing; unassigned attendees stay in the main room
- Optional breakout recording (`record: true` on the mutation, together with the meeting's `breakoutRoomsRecord` create parameter)
- If the BBB server rejects a newer mutation shape, the plugin retries older payloads
- Optional server-side Ruby script so recorded breakout rooms can still send analytics callbacks
- Follows the language chosen in BBB: Turkish, English, German, French, Russian and Arabic (right-to-left). Other languages fall back to BBB's fallback locale, then English. Strings live in `src/i18n/locales.ts` and are bundled into the JS file, so there is no extra folder to deploy

## Requirements

- A **BigBlueButton 3.0** server with HTML5 plugins enabled
- HTML5 plugin SDK **0.0.105** on the server (`html5PluginSdkVersion` in BBB properties). This plugin is built with `bigbluebutton-html-plugin-sdk@0.0.105`. `manifest.json` sets `requiredSdkVersion` to `~0.0.105`.
  - **Note:** in standard semver, a `~` / `^` range on `0.0.x` only matches that patch (so `~0.0.105` is `>=0.0.105 <0.0.106`). If the plugin does not load, align `requiredSdkVersion` with the SDK version shipped by your BBB build. We have not verified every 3.0.x release.
- An HTTPS API that returns a breakout plan for a short-lived signed token (see below)
- Node.js **20+** (22 or 24 is also fine) to install, test, and build
- `inheritLockSettings` appeared in BBB 3.0.x around mid-2026; older servers are handled by payload fallbacks

## How it works

1. Your app stores a breakout plan (rooms, people, duration, flags).
2. When the meeting is created, pass `pluginManifests=[{"url":"https://<your-bbb-or-cdn>/plugins/bbb-breakout-plugin/manifest.json"}]` on the BBB `create` call (or set it as the server default).
3. When a **moderator** joins, add two `userdata-` parameters (BBB exposes them only to that user as `user_metadata`):
   - `userdata-breakout_plan_token` — short-lived HMAC token bound to `meetingID` + `userID`
   - `userdata-breakout_plan_url` — `https://` plan endpoint
4. In the meeting, the moderator opens **+** and clicks **Planlı odaları başlat** / Start planned rooms. The plugin `POST`s `{ "token": "..." }` to the plan URL, matches people to BBB users, and shows a confirmation panel.
5. Confirm → `breakoutRoomCreate`.

Never trust `userdata-breakout_plan_*` values sent by the client. Your join URL builder should drop any client-supplied copies and issue a fresh token only for `role=moderator`.

### Optional recording flags on `create`

Breakout recording in BBB 3.0 needs **both** `breakoutRoomCreate.record` (the plugin always sends `true`) **and** `breakoutRoomsRecord=true` on the main meeting.

- Auto-record breakouts: also set `autoStartRecording=true`
- Manual record button in breakouts: `autoStartRecording=false` and `allowStartStopRecording=true`

These parameters only apply the first time the meeting is created.

## Plan endpoint

`POST` the plan URL with JSON. No session cookie (`credentials: 'omit'`).

```http
POST /bbb-plugin/breakout-plan HTTP/1.1
Host: api.example.com
Content-Type: application/json
Accept: application/json

{"token":"v1.1732...."}
```

Suggested responses: `200` with the plan body, `401` if the token is missing/invalid/expired, `404` if there is no plan.

Example `200` body:

```json
{
  "rooms": [
    {
      "name": "Room A",
      "people": [
        { "key": "user-1", "name": "Ada Example", "ext_ids": ["user-1"] },
        { "key": "guest-1", "name": "Guest Example", "ext_ids": ["guest-1"] }
      ]
    },
    { "name": "Room B", "people": [] }
  ],
  "duration_minutes": 15,
  "free_join": false,
  "capture_slides": false,
  "capture_notes": false,
  "send_invite_to_moderators": false,
  "inherit_lock_settings": false,
  "record_breakouts": false
}
```

Unknown fields are ignored. The plugin also accepts a person as a plain string (treated as the key / extId). Validation caps:

- at most **20** rooms (BBB itself defaults to a **16**-room limit; extras are shown as a warning and not created)
- at most **100** people per room
- room names up to 80 characters, ids/names stripped of control characters
- `duration_minutes` must be an integer 1–999; otherwise the plugin uses 15

Recommended limits on the API: about 60 requests/minute/IP and 30/minute/token, plus `Cache-Control: private, no-store`.

## Signing the plan token

The plugin does not choose the token format, but this is the scheme used by the reference integration and the one you should implement unless you change both sides.

- Format: `v1.<expires_unix>.<base64url(meetingID)>.<base64url(userID)>.<hex>`
- Signature: hex HMAC-SHA256 of the five-line message `bbb-breakout-plugin`, `v1`, `<expires>`, `<meetingID>`, `<userID>` joined by newline
- Default lifetime 6 hours (21600 s), maximum 24 hours
- `meetingID` should match `^[A-Za-z0-9_:.-]{1,200}$`; `userID` non-empty, max 128 chars, no control characters
- Secret: a dedicated signing key, or your `BBB_SECRET` if you accept that coupling. Use the **same** secret on the issuer and the plan API. At least 8 characters.

Node.js example:

```js
import crypto from "node:crypto";

function base64Url(value) {
  return Buffer.from(value, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function issuePlanToken(meetingID, userID, secret, ttl = 21600) {
  const expires = String(Math.floor(Date.now() / 1000) + ttl);
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`bbb-breakout-plugin\nv1\n${expires}\n${meetingID}\n${userID}`)
    .digest("hex");
  return `v1.${expires}.${base64Url(meetingID)}.${base64Url(userID)}.${signature}`;
}
```

The plan API must recompute the HMAC, reject expired or malformed tokens, and return only the plan for that `meetingID`.

## Build

```bash
npm ci          # or npm install
npm test
npm run typecheck
npm run build   # writes dist/BbbBreakoutPlugin.js and dist/manifest.json
```

Do not commit `dist/`. Copy it to your web server after a release.

### Build-time environment

| Variable | Where | Meaning |
|---|---|---|
| `BREAKOUT_PLAN_URL` | plugin build | Optional fallback plan URL baked into the bundle, used only when join userdata has no URL. Must be `https://` (the client also allows `http://localhost` in development). Leave empty to disable the fallback. |

Example: `BREAKOUT_PLAN_URL=https://api.example.com/bbb-plugin/breakout-plan npm run build`

A `.env.example` is included. Do not commit a filled `.env`.

**Corpitall operators:** to keep the previous production fallback, build with:

```bash
BREAKOUT_PLAN_URL=https://api.corpitall.com/bbb-plugin/breakout-plan npm run build
```

The live join URL should still send `userdata-breakout_plan_url`; the variable is only a fallback. On the Corpitall Nuxt/API side the related names are `BBB_BREAKOUT_PLUGIN_MANIFEST_URL`, `BBB_PLUGIN_TOKEN_SECRET` (falls back to `BBB_SECRET`), `BBB_PLUGIN_TOKEN_TTL`, `BBB_BREAKOUT_PLAN_URL` / `NUXT_PUBLIC_ASSET_BASE`. Those belong to the LMS, not this repository.

`npm start` serves the plugin at `http://localhost:4701/manifest.json` for local development only.

## Deploy the plugin files

Host `dist/manifest.json` and `dist/BbbBreakoutPlugin.js` together on public HTTPS (no auth). The usual place is the BBB server itself:

```bash
sudo mkdir -p /var/www/bigbluebutton-default/assets/plugins/bbb-breakout-plugin
sudo cp dist/BbbBreakoutPlugin.js dist/manifest.json \
  /var/www/bigbluebutton-default/assets/plugins/bbb-breakout-plugin/
```

Manifest URL (typical BBB 3.0 layout):

```text
https://bbb.example.com/plugins/bbb-breakout-plugin/manifest.json
```

`javascriptEntrypointUrl` is relative, so the JS file must sit next to the manifest. Bump `version` in `manifest.json` when you release, so browsers and BBB caches pick up the new file.

If `/plugins/` returns 404, add something like this under `/etc/bigbluebutton/nginx/` and reload nginx:

```nginx
location /plugins/ {
    alias /var/www/bigbluebutton-default/assets/plugins/;
    add_header Cache-Control "no-cache";
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
```

You can also host the two files on any other HTTPS site (for example `https://lms.example.com/bbb-breakout-plugin/manifest.json`). In that case `bbb-web` must be able to fetch the manifest URL outbound.

### Enable the plugin on meetings

**Per meeting (recommended):** add this create parameter:

```text
pluginManifests=[{"url":"https://bbb.example.com/plugins/bbb-breakout-plugin/manifest.json"}]
```

**Server default** (every meeting), in `/etc/bigbluebutton/bbb-web.properties`:

```properties
pluginManifests=[{"url":"https://bbb.example.com/plugins/bbb-breakout-plugin/manifest.json"}]
```

Then run `sudo bbb-conf --restart`. A server default still needs the signed join userdata, or the button will show an error instead of a plan. Create parameters apply only when the meeting is first created; recreate the room after you change them.

## Backend integration and CORS

The plugin runs in the BBB client origin (e.g. `https://bbb.example.com`) and POSTs to your plan API. Allow that origin, `POST` and `OPTIONS`, and headers `Content-Type` and `Accept`. The request is made with `credentials: 'omit'`; do not require cookies.

Allow only your real BBB / LMS origins (for example `https://bbb.example.com`). The plan URL must be public HTTPS reachable from users' browsers, not `localhost` and not a private Docker hostname.

## Optional: breakout analytics script

Stock BBB does not copy `meta_analytics-callback-url` onto breakout rooms, and it disables the Learning Dashboard there, so breakout `events.xml` files never get the callback. `server/post_events_breakout_analytics.rb` fills that gap: when a **recorded** breakout is processed, it reads the parent meeting's callback URL (Redis, otherwise the parent's `events.xml`) and POSTs BBBEvents data to `<callback>/breakout/<breakout-internal-id>` as a JWT (HS512, BBB `securitySalt`).

```bash
sudo install -m 755 server/post_events_breakout_analytics.rb \
  /usr/local/bigbluebutton/core/scripts/post_events/
# log: /var/log/bigbluebutton/post_events_breakout_analytics.log
```

The `post_events` directory is run automatically; the script must be executable and the log path writable by the `bigbluebutton` user. A full `bbb-conf --restart` is usually not required. Only recorded breakouts are sent (auto-record, or someone pressed Record in the room).

## Verify and troubleshoot

1. `curl -I https://bbb.example.com/plugins/bbb-breakout-plugin/manifest.json` (and the `.js` file) should return **200**.
2. Create a **new** meeting with `pluginManifests` set, join as moderator, open the browser Network panel: `manifest.json` and `BbbBreakoutPlugin.js` load without errors.
3. **+** should contain the planned-rooms action. The plan should load, and confirming should create the rooms.
4. If the plan fails: check CORS (browser origin = your BBB host), that the plan URL is reachable over HTTPS, that issuer and API share the same signing secret, and that the token has not expired.
5. If the JS never loads: compare `requiredSdkVersion` with the server's `html5PluginSdkVersion`, and confirm `bbb-web` can fetch the manifest (`pluginManifestFetchTimeout` defaults to 15s).

## Limits

- BBB default cap is **16** breakout rooms (`public.app.breakouts.breakoutRoomLimit`). The plugin accepts up to 20 in the plan and warns when the server limit is lower; extra rooms are not created.
- The plugin is **not** loaded inside breakout rooms (`enabledForBreakoutRooms: false`).
- Starting is disabled while breakout rooms are already open.
- Recording still depends on the main meeting's `breakoutRoomsRecord` / `autoStartRecording` flags.

## Security notes

- The plan API must accept only the signed token, not a browser session.
- Tokens are bound to one meeting and user and must expire. Issue them only on moderator joins. The plugin keeps the token in memory for the `POST` body; it is not written to `localStorage`.
- The client only calls `https://` plan URLs (or `http://localhost` / `127.0.0.1` during development).
- Do not log tokens, signing secrets, or BBB `securitySalt`. This repository must not contain production `.env` files or keys.
- The optional Ruby script validates meeting ids before using them in file paths and sends callbacks only through BBB's `CallbackDestination` policy (SSRF / HTTPS checks used by stock analytics).

## License

[MIT](LICENSE) © 2026 Nurettin Baş

See [SECURITY.md](SECURITY.md) to report a vulnerability and [CONTRIBUTING.md](CONTRIBUTING.md) if you want to send a change.

---

## Kısa Türkçe özet

Bu eklenti, BBB 3.0 toplantısında önceden planlanmış alt odaları (adlar, kişiler, süre, seçenekler) moderatörün **+** menüsünden tek tıkla açar. Kurulum: `npm run build` çıktısını BBB sunucusundaki `/var/www/bigbluebutton-default/assets/plugins/bbb-breakout-plugin/` klasörüne kopyalayın, manifest adresini `create` içindeki `pluginManifests` (veya `bbb-web.properties`) ile verin, moderatör katılırken imzalı `userdata-breakout_plan_token` ve `https` plan adresini ekleyin. Ayrıntılar ve güvenlik notları yukarıdaki İngilizce bölümlerdedir.

Eklenti, kullanıcının BBB'de seçtiği dilde açılır: Türkçe, İngilizce, Almanca, Fransızca, Rusça ve Arapça. Bu listede olmayan bir dil seçilirse İngilizce açılır. Metinler `src/i18n/locales.ts` dosyasındadır ve derlenen JS dosyasının içine girer, sunucuya ayrı bir dil klasörü kopyalanmaz.

Corpitall üretim derlemesi için: `BREAKOUT_PLAN_URL=https://api.corpitall.com/bbb-plugin/breakout-plan npm run build`. Canlı katılımda plan adresi zaten join userdata ile gider; bu değişken yalnızca yedek içindir.
