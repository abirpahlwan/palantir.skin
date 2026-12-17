# Skin Tone Reader

A small installable PWA with one job: ask for camera access, take a photo of skin, verify that skin is actually visible, and return a fine-grained tone index from **0 (very light) to 100 (very dark)**.

The photo never leaves the device. Only anonymous usage counters are stored, in a Cloudflare D1 database.

## Run it

Camera access requires a secure context. `localhost` counts as secure, so:

```bash
python -m http.server 8080
```

Then open <http://localhost:8080>. Note that usage counters live behind the Worker API, so the full flow needs `npx wrangler dev` or a deployed Worker; a plain static server loads the UI but cannot record scans.

There is no build step, package manager or external runtime dependency. See [PLAN.md](./PLAN.md) for planned optional registration.

## Cloudflare setup

1. Create the D1 database:

   ```bash
   npx wrangler d1 create palantir-skin
   ```

2. Copy the returned `database_id` into the `[[d1_databases]]` block of `wrangler.toml`, replacing `REPLACE_WITH_D1_DATABASE_ID`.

3. Apply the schema locally and remotely:

   ```bash
   npx wrangler d1 execute palantir-skin --local --file=./d1/schema.sql
   npx wrangler d1 execute palantir-skin --remote --file=./d1/schema.sql
   ```

4. Run and deploy:

   ```bash
   npx wrangler dev
   npx wrangler deploy
   ```

`.assetsignore` keeps Git data, SQL, tooling, the Worker source and docs out of the asset upload. Once deployed the app is on HTTPS, so camera access and PWA install work on phones. `favicon.ico`, the SVG icon and the PNG app icons are all included.

No pooler is needed: the Worker talks to D1 through a native binding, and the browser only calls the Worker's JSON API.

## Free scan limit

3 free scans per day per guest session. A device UUID is stored in localStorage and sent to the Worker as `X-Device-Id`; all counters live in D1, so the client cannot grant itself extra scans. On the 4th attempt the app explains the daily limit and offers a placeholder ad; watching it grants one extra scan. Network access is required by design — if the API cannot be reached, the scan is refused.

## How it works

1. **Camera** — `getUserMedia` requests the front camera only after the user taps the button. The stream is stopped as soon as a photo is taken.
2. **Skin check (the tiny model)** — a 2-D Gaussian over the `Cb`/`Cr` chrominance channels in YCbCr space, with a luminance gate and a chroma constraint. That's the entire model: a mean, two standard deviations and a threshold — a few bytes, no weights to download, fully offline. A frame is accepted when at least 12% of sampled pixels fall inside the skin distribution. Otherwise the app reports "No skin detected" and does not show a number.
3. **Tone measurement** — accepted pixels are converted to CIELAB. The 10th–90th lightness percentiles are kept to remove shadows and highlights, then the median `L*`, `a*`, `b*` are used to compute the **Individual Typology Angle**: `ITA = atan2(L* − 50, b*)`. ITA is a standard measure in cosmetic and dermatological research. It is interpolated onto the 0–100 index and also shown as the standard ITA category (Very light → Dark) and an approximate Monk 1–10 equivalent.

The selected swatch is the median detected skin colour, converted back to sRGB.

## API

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/session` | GET | Current scan count, ad unlocks and remaining scans for `X-Device-Id` |
| `/api/scan` | POST | Atomically record one successful scan |
| `/api/ad-unlock` | POST | Atomically grant one extra scan after an ad |

## Tuning

All detection thresholds live in `SKIN_MODEL` at the top of `js/skin-model.js`. The ITA-to-index mapping lives in `TONE_ANCHORS` in the same file. Change those two blocks to adjust sensitivity or rescale the output (for example to 0–1000). The daily limit is `FREE_SCANS_PER_DAY` in both `worker.js` and `js/guest-session.js`.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | The three screens (intro, camera, result) and the limit/ad modal |
| `styles.css` | Responsive dark UI |
| `js/skin-model.js` | Skin detector + CIELAB/ITA tone estimator |
| `js/app.js` | Camera lifecycle, capture, rendering, daily limit UI |
| `js/guest-session.js` | Browser client for the Worker session API |
| `sw.js` | Offline app-shell cache |
| `manifest.webmanifest` | PWA metadata and icons |
| `favicon.ico` | Multi-resolution browser tab icon (16/32/48) |
| `icons/` | SVG plus generated 192/512 PNG icons |
| `tools/generate-icons.py` | Regenerates the PNG icons and favicon with no dependencies |
| `worker.js` | Session API + static asset serving |
| `wrangler.toml` | Cloudflare Workers and D1 config |
| `d1/schema.sql` | Guest session table schema |
| `.assetsignore` | Excludes dev files from the Worker asset upload |
| `PLAN.md` | Roadmap, including optional registration |

Regenerate all icons with `python tools/generate-icons.py`.

## Limitations

- A colour model cannot distinguish skin from a skin-coloured wall or wooden surface; framing matters. For stronger rejection, add a face-detection step (e.g. MediaPipe Face Detection) before the colour analysis.
- Lighting, white balance, makeup and exposure shift the result. The app is intended for cosmetic/educational use, not medical diagnosis.
- The Monk equivalent is an approximation derived from the tone index, not a direct Monk scale annotation.
- `X-Device-Id` is a bearer-style identifier: anyone with a device UUID can read or change that device's counters. Add a signed cookie before treating it as real authentication.

# palantir.skin
