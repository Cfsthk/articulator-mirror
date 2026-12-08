# Third-party components

## MediaPipe Tasks Vision

The application bundles `@mediapipe/tasks-vision` **0.10.32**, including its JavaScript and WebAssembly runtime. Its package metadata identifies `mediapipe@google.com` as author and **Apache-2.0** as its licence.

- [Project](https://github.com/google-ai-edge/mediapipe)
- [Package](https://www.npmjs.com/package/@mediapipe/tasks-vision)
- Included licence: [licenses/Apache-2.0.txt](licenses/Apache-2.0.txt)

The runtime is unmodified apart from application bundling. Existing bundled JavaScript notices are retained by the build tools. No endorsement by Google or the MediaPipe authors is implied.

## Face landmark model

`face_landmarker.task` (source: `public/models/`; deployed under `models/`) is the unmodified MediaPipe Face Landmarker float16 bundle, version 1, published by Google. The official model cards identify each neural model as **Apache License, Version 2.0**:

- [BlazeFace short-range detector](https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20%28Short%20Range%29.pdf)
- [MediaPipe Face Mesh V2](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MediaPipe%20Face%20Mesh%20V2.pdf)
- [Blendshape V2](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Blendshape%20V2.pdf)

[Official asset](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task), SHA-256:

```text
64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff
```

The included [Apache 2.0 text](licenses/Apache-2.0.txt) is copied from the [official MediaPipe repository](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE). The upstream [face geometry metadata source](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/modules/face_geometry/data/geometry_pipeline_metadata_landmarks.pbtxt) also states Apache 2.0, Copyright 2020 The MediaPipe Authors.

## Adapted landmark connections

The ordered lip connection arrays in `src/geometry.ts` are adapted from MediaPipe's [face_mesh_connections.py](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/python/solutions/face_mesh_connections.py): **Copyright 2021 The MediaPipe Authors**, licensed under the Apache License, Version 2.0. The application adapts these connections into ordered lip loops. The licence text is included at [licenses/Apache-2.0.txt](licenses/Apache-2.0.txt).

## Development dependencies

The included source uses Vite, TypeScript, tsx, esbuild and their npm dependencies for development/build/testing. They are installed by `npm ci`; their individual licence files remain in `node_modules` when installed. The source lockfile records the dependency versions. The application runtime includes the bundled code and assets identified above; the Python local server uses only Python's standard library.
