# Articulator Mirror — visual prototype 0.7.1

A local camera mirror with automatic articulator estimates, adjustable opening/spread ranges and an optional midline guide. Choose **Start camera** to begin; tracking requires no calibration.

## Open on Mac

Double-click **Start Articulator Mirror.command**, then choose **Start camera** in the browser. Keep the Terminal window open. **Stop** releases the camera; Control-C in Terminal closes the local server.

The launcher needs Python 3.9 or newer, with no additional Python packages. If needed, install Python from [python.org](https://www.python.org/downloads/macos/). Keep `app/`, `server.py` and the launcher together. If Finder does not run the launcher, drag it into Terminal after typing `zsh ` and press Return. Do not open `app/index.html` directly.

## Controls

- **Mouth view / Whole view:** switch the single camera view. Mouth framing follows an upper-face reference gradually; lip and jaw movement do not control the crop.
- **Opening / Spread:** read the inner-lip gap and mouth-corner width relative to the distance between the outer eye corners. Values such as `0.25×` are ratios, not millimetres or target scores. Bars show `—` when tracking is unavailable.
- **Lower / Upper:** drag either limit mark directly on its bar with a mouse or touch. Compact values below the bar show the limits. Steps are `0.01×`, with at least `0.01×` between limits. Focus a mark to use arrow keys (`0.01×`), Page Up/Down (`0.10×`), or Home/End (the permitted minimum/maximum). Comparisons use the displayed two-decimal value; either boundary counts as in range.
- **Show midline / Hide midline:** toggle a faint dashed guide through the upper-face reference. It is off initially and follows head position and tilt.
- **Trace movement / Clear trace:** show or reset the last four seconds of movement, approximately compensating for head translation, scale and in-plane rotation.
- **Freeze / Resume:** hold the displayed frame, reading and traces. Editing limits still updates feedback for that frozen reading. The camera stays on until Stop.
- **Hide labels / Show labels**, **Mirror** and layer switches control the overlay.

Green fill means the reading is within your limits. Below Lower, amber hatching shows the shortfall from the reading to Lower; above Upper, solid amber shows the excess. An amber pointer at the right edge indicates a value beyond the bar scale. Green does not mean the sound is correct.

Limits initially span the full display scale: `0.00–0.65×` for opening and `0.00–1.25×` for spread. These are not clinically prescribed defaults. Limits survive Stop/restart on the same page; reloading resets them. Poor framing/pose, no face or Stop clears the reading and feedback to a neutral state, while draggable limit marks remain available.

Tongue estimation runs automatically using visible colour and contour cues inside and around the mouth. A dot appears after repeated supported observations and disappears when evidence is uncertain. Lips, gums, shadows and similar-looking features can cause errors. Hidden or unresolvable tips remain unknown.

All dots are estimates and have **not been clinically validated** for these students. The tongue estimate uses image-processing rules, not a trained anatomical tongue model. It does not determine tooth contact or sound correctness; the chin dot does not measure the jaw joint.

All processing runs locally. There is no microphone, recording, upload or account. Camera images and traces are temporary in-memory data. Stop clears the view and tracking history. No internet connection is needed after setup.

## iPad

The layout adapts to tablet screens. The Mac launcher cannot run on iPad; iPad camera use needs secure HTTPS or native packaging. Actual iPad hardware and Safari execution remain untested.

## Source

Use Node.js 22 or newer. From `source/`:

```sh
npm ci
npm test
npm run build
```

Build dependencies need internet access unless cached. Copy the contents of `source/dist/` into the sibling `app/` folder to update this launcher. `npm run dev` starts a local development server.

See [VALIDATION.md](VALIDATION.md) for checks and limits, [MODEL-NOTES.md](MODEL-NOTES.md) for how the estimates work, and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for component licences.
