# Skin Tone Reader

A small installable PWA with one job: ask for camera access, take a photo of skin, verify that skin is actually visible, and return a fine-grained tone index from **0 (very light) to 100 (very dark)**.

Everything runs in the browser. The photo is never uploaded.

## Run it

Camera access requires a secure context. `localhost` counts as secure, so:

```bash
python -m http.server 8080
```

Then open <http://localhost:8080>. To test on a phone, serve the folder over HTTPS (or use an HTTPS tunnel such as `cloudflared`/`ngrok`), then use the browser's **Add to Home Screen** / **Install app** option.

There is no build step, no package manager and no runtime dependencies.

## How it works

1. **Camera** — `getUserMedia` requests the front camera only after the user taps the button. The stream is stopped as soon as a photo is taken.
2. **Skin check (the tiny model)** — a 2-D Gaussian over the `Cb`/`Cr` chrominance channels in YCbCr space, with a luminance gate and a chroma constraint. That's the entire model: a mean, two standard deviations and a threshold — a few bytes, no weights to download, fully offline. A frame is accepted when at least 12% of sampled pixels fall inside the skin distribution. Otherwise the app reports "No skin detected" and does not show a number.
3. **Tone measurement** — accepted pixels are converted to CIELAB. The 10th–90th lightness percentiles are kept to remove shadows and highlights, then the median `L*`, `a*`, `b*` are used to compute the **Individual Typology Angle**: `ITA = atan2(L* − 50, b*)`. ITA is a standard measure in cosmetic and dermatological research. It is interpolated onto the 0–100 index and also shown as the standard ITA category (Very light → Dark) and an approximate Monk 1–10 equivalent.

The selected swatch is the median detected skin colour, converted back to sRGB.

## Tuning

All detection thresholds live in `SKIN_MODEL` at the top of `js/skin-model.js`. The ITA-to-index mapping lives in `TONE_ANCHORS` in the same file. Change those two blocks to adjust sensitivity or rescale the output (for example to 0–1000).

## Files

| File | Purpose |
| --- | --- |
| `index.html` | The three screens (intro, camera, result) |
| `styles.css` | Responsive dark UI |
| `js/skin-model.js` | Skin detector + CIELAB/ITA tone estimator |
| `js/app.js` | Camera lifecycle, capture, rendering, service worker |
| `sw.js` | Offline app-shell cache |
| `manifest.webmanifest` | PWA metadata and icons |
| `icons/` | SVG plus generated 192/512 PNG icons |
| `tools/generate-icons.py` | Regenerates the PNG icons with no dependencies |

Regenerate icons with `python tools/generate-icons.py`.

## Limitations

- A colour model cannot distinguish skin from a skin-coloured wall or wooden surface; framing matters. For stronger rejection, add a face-detection step (e.g. MediaPipe Face Detection) before the colour analysis.
- Lighting, white balance, makeup and exposure shift the result. The app is intended for cosmetic/educational use, not medical diagnosis.
- The Monk equivalent is an approximation derived from the tone index, not a direct Monk scale annotation.
# palantir.skin
