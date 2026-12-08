# Prototype 0.7.1 validation

Checked in desktop Chrome with simulated video streams and the real bundled MediaPipe face model. No physical camera or student images were used.

- **60 automated tests pass**, plus TypeScript and the production build. Existing tests cover geometry normalization, fixed display scales, inclusive selected ranges, non-crossing limits, alert segments, the eye-anchored midline, movement trails and tongue-estimation rules.
- **63 direct-handle browser assertions pass.** Separate native slider rows are absent. The two marks on each measurement bar expose slider roles and current/allowed values, remain keyboard-focusable, and have 44×44px hit areas. Mouse and emulated-touch drags update the intended mark; an off-centre grab does not jump. Both marks remain independently selectable when their hit areas overlap. Endpoints and the 0.01 minimum gap are enforced.
- Arrow, Page Up/Down and Home/End controls pass. Touch cancellation and lost pointer capture end the drag cleanly; subsequent drags work. Clicking a blank part of the bar does not move a limit. Independent opening/spread limits, frozen-value feedback, unknown-tracking clearing and Stop/restart retention pass.
- **50 existing meter/midline browser assertions pass**, including live updates, Freeze/Resume, missing/multiple-face and poor-pose clearing, midline visibility, mirror and mouth/whole view consistency, Stop/restart and accessible readouts.
- Layouts at 1440×960, 1024×768, the reported 555×749 viewport, and 390×844 have no horizontal overflow and zero Axe WCAG A/AA violations in the handle suite. No browser exceptions or external runtime requests occurred. Camera input remains video-only.
- Range comparisons use the same two-decimal value as the displayed reading and fill. Either boundary is inclusive. Green indicates the selected range; amber marks the shortfall/excess. Pointer and keyboard changes are applied immediately, including to a frozen reading.

The tongue estimator and camera pipeline are unchanged from 0.7.0. That release also passed 42 automatic-tracking browser assertions, including positive/negative image fixtures, reappearance, traces and camera-permission lifecycle checks. The complete automatic-tracking suite was not rerun for this control-only change; current unit and meter suites still exercise the unchanged tracking components.

## Limits

Opening and spread are visible 2D ratios using outer-eye-corner distance as the reference. Uniform image scale and in-plane rotation are accounted for, but perspective, occlusion and landmark errors can still affect results. Initial full-scale limits are starting control positions, not prescribed clinical targets. Green feedback does not establish sound correctness. The midline is an observational guide, not an anatomical symmetry diagnosis.

Tongue recognition remains an experimental image-processing estimate, not a trained anatomical model or clinical measure. Flat, sideways, tiny, hidden or ambiguous tips may remain undetected. Lips, gums, lighting, shadows and lookalikes can still produce errors. No dot does not establish correct or incorrect tongue placement.

Physical-camera performance, Safari/iPad operation, student usability and clinical accuracy remain untested. Touch checks use browser emulation, not iPad hardware. There is no sound assessment, tooth-contact measurement or hidden-tongue inference. See [MODEL-NOTES.md](MODEL-NOTES.md) for the method and limits.

The public test photograph is by Roy Zuo, [Berlin man gesturing and sticking out tongue](https://commons.wikimedia.org/wiki/File:(20240831)_Berlin_man_gesturing_and_sticking_out_tongue.jpg), CC BY-SA 4.0. Test crops and synthetic modifications remain development fixtures and are not bundled with the app. `preview.png` shows the camera-off interface. `range-feedback.png` shows only the direct-handle controls during a simulated-video check, with example values and selected limits; one handle has keyboard focus.
