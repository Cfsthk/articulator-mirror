# Visual estimates — prototype 0.7.1

Choose **Start camera** to begin automatic tracking and opening/spread readouts. Draggable Lower/Upper marks on each bar set user-chosen visual ranges. The prototype combines MediaPipe face landmarks with an experimental visible tongue-tip estimate based on the current image. Tracking requires no calibration. The readouts and range feedback do not assess sound correctness or determine hidden tongue placement.

## Face and lip landmarks

The bundled MediaPipe Face Landmarker supplies the mouth corners, lip centres, lip outlines, chin and upper-face reference. These are model estimates. The chin point is a surface landmark, not a measurement of the jaw joint. Model provenance, hashes and licences are recorded in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Mouth framing uses the upper-face reference so that lip and jaw movement do not drive the camera crop. Movement traces approximately compensate for head translation, scale and in-plane rotation; perspective changes and tracking errors can still affect them.

## Opening, spread and midline

Both bars use the existing facial geometry. **Opening** is the image-plane distance between inner upper/lower lip-centre landmarks 13 and 14, divided by the distance between the outer eye corners. **Spread** is the mouth-corner distance, between landmarks 61 and 291, divided by that same eye span. The eye reference uses landmarks 33 and 263. Distances account for the image's aspect ratio.

The display uses the smoothed geometry and rounds each ratio to two decimal places with `×`. The same rounded value drives the numeric text, accessible reading, bar fill and range comparison, so feedback agrees with the value shown. For example, `0.25×` means one quarter of the measured outer-eye span. It is not an anatomical distance in millimetres. Opening is a lip gap, not an interincisal tooth gap; spread does not establish muscle effort or three-dimensional lip rounding.

The fixed bar-fill maxima are **0.65 for opening** and **1.25 for spread**. Fill and pointer position are clipped at these maxima; the numeric ratio remains unclipped. An above-scale reading stays classified as above range and gains an amber overflow pointer at the right edge, including when Upper equals the display maximum.

Each bar has two interactive Lower/Upper marks positioned at the selected bounds. They support mouse/touch dragging and are focusable controls with the accessible `slider` role. Compact Lower/Upper values remain below the bar; there are no separate slider rows. Arrow keys move by `0.01`, Page Up/Down by `0.10`, and Home/End select the focused mark's permitted minimum/maximum. The bounds start at the full display range, `0.00–0.65` or `0.00–1.25`, without clinically prescribed defaults. Movement uses `0.01` increments and keeps at least `0.01` between the bounds. Moving one bound retains the other. Limits apply inclusively to the displayed two-decimal reading.

**Below:** an amber hatched segment spans the current reading to Lower. **Above:** solid amber spans Upper to the current reading, clipped to the display scale. **In range:** the reading's fill is green. Text labels identify the state as well. These cues reflect the user's selected visible-posture limits, not clinical norms or sound-production correctness.

Both raw and smoothed face geometry must pass framing/pose checks. Missing/invalid geometry, no face, multiple faces, poor pose or Stop makes the bars unavailable: values show `—`, the range-status text is blank, and the reading fill, current pointer and amber alert disappear. Limit marks and controls remain visible; unavailable tracking does not generate an out-of-range alert. These quality checks are heuristics and do not prove measurement accuracy.

Freeze holds the reading with the displayed frame. Limit edits immediately reclassify that frozen reading without resuming capture analysis. Limits stay in page memory through Stop/restart, and reloading restores the full-scale defaults. No settings storage or student profile is added.

The optional **midline** starts off. It is a faint dashed segment from `origin + 0.4 × down` to `origin + 1.6 × down` in the existing eye-centred face reference. The origin is the outer-eye midpoint and one `down` unit spans the same outer-eye distance. The guide follows head position and in-plane tilt, respects the view crop and mirroring, and hides when the measurement geometry is unavailable. It is a visual reference for observing movement, not an independently detected anatomical midline or a diagnostic symmetry measure.

## Automatic tongue-tip estimate

The tongue estimate uses application image-processing rules rather than a trained anatomical tongue model. Each live frame is analysed afresh within a bounded mouth region. The estimator looks for plausible pink/red regions with supported visible contours inside the mouth, alongside the existing checks for a downward-protruding tongue. Colour alone is insufficient evidence for a point.

The inside-mouth path currently requires a rounded upper free edge and a broader lower base, separated from the lip boundary. A clearly supported external downward tip takes precedence over an internal edge of the same protruding tongue. Flat surfaces, other orientations, tiny unresolved edges and competing lobes may therefore remain undetected even when a person can see tongue tissue.

Bright pixels near the mouth may provide context when filtering candidates. The app does not measure teeth or contact between tongue and teeth, and it has no teeth overlay.

Three consecutive supported observations are required before a smoothed dot appears. Loss of current evidence hides the dot and resets acquisition. The estimator does not display a remembered position while a tip is hidden; it can acquire again when sufficient visible evidence returns. Freeze intentionally holds the displayed frame and its overlay until Resume.

A contour candidate can still belong to a lip, gum or other feature. Pink lookalikes, lighting, shadows, skin colour, saliva, teeth, motion blur, viewing angle and low resolution can cause missed or incorrect points. Small visible inside-mouth tips are an intended detection case, not an established accuracy claim. Hidden, occluded or unresolved tips remain unknown. The absence of a dot does not establish incorrect tongue placement.

## Camera detail

Tongue analysis retains the camera's available frame detail up to a longest edge of 1920 pixels. Face tracking and display use a 640-pixel-wide copy of that same captured frame. Mouth view changes only the display crop. Preserving input detail avoids an unnecessary downsampling step; it does not establish better recognition accuracy.

## Processing and limits

All camera processing runs locally. The app has no microphone, recording, upload or account. Camera images and movement traces are temporary in-memory data. Stop releases the camera and clears the view and tracking history. Model/runtime assets are bundled for offline operation after setup.

The automatic tongue estimate has not been clinically validated for Hong Kong P4+ pupils. Software tests and example images cannot establish accuracy on students. The prototype does not establish tooth contact, internal tongue shape, sound-production correctness or therapeutic efficacy. Check the actual image rather than treating a dot as anatomical ground truth. Device and application checks are recorded in [VALIDATION.md](VALIDATION.md).
