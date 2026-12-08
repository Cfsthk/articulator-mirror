# Articulator Mirror · 構音鏡

A camera-based visual articulation prototype for therapist-supervised practice, developed for Cantonese-speaking students in Primary 4 and above.

**[Open the app](https://cfsthk.github.io/articulator-mirror/)**

Choose **Start camera** and allow camera access. Use the HTTPS site on a Mac or iPad. Camera processing runs in the browser; the application does not upload camera frames, record sessions, capture audio, or require an account. Loading the hosted app downloads its files from GitHub Pages.

## Features

- Mouth corners, inner upper/lower lip centres, lip outlines and chin overlays.
- Experimental automatic visible tongue-tip estimation.
- A stable mouth view or whole view, optional labels and midline, and fading movement traces.
- Opening and spread measurements relative to face size.
- Lower and upper limits adjusted by dragging the two marks directly on each bar. Green indicates the selected range; amber shows the shortfall or excess. Marks also support arrow keys, Page Up/Down and Home/End.
- Freeze/Resume and Stop. Limits remain set through Stop/restart on the same page; reloading resets them.

This is a visual prototype, not a sound-correctness assessment. Tongue estimates can be missed or incorrect, and hidden tongue placement remains unknown. The app has not been clinically validated. Browser layout and emulated touch have been checked; physical iPad/Safari camera testing remains pending. See [model notes](packaging/MODEL-NOTES.md) and [validation](VALIDATION.md).

## Develop locally

Use Node.js 22 or newer:

```sh
npm ci
npm test
npm run dev
```

For a production preview:

```sh
npm run build
npm run preview
```

The model and WebAssembly files are bundled under `public/`. Camera access requires a secure context (HTTPS or localhost). Third-party dependencies are installed by `npm ci`; the app makes no external model or analytics requests at runtime.

## Deployment

GitHub Actions runs tests, builds with the repository's Pages base path, includes third-party notices and deploys after pushes to `main`. The repository's Pages publishing source is **GitHub Actions**. The local development build retains its relative base path.

## Third-party components

MediaPipe runtime, model assets and adapted landmark connections retain their respective Apache 2.0 notices. See [third-party notices](packaging/THIRD-PARTY-NOTICES.md) and the [licence text](packaging/licenses/Apache-2.0.txt). These notices apply to the identified third-party components.
