import { MOUTH_DISPLAY_MAX } from './measurements';

const mouthMeter = (kind: 'opening' | 'spread', title: string) => `
  <div class="mouth-measurement">
    <div class="mouth-meter" id="${kind}Meter" role="group" aria-label="${title} unavailable" data-state="unavailable" data-range="unavailable">
      <div class="meter-heading"><span>${title}</span><span class="meter-range-status" id="${kind}RangeStatus"></span><span class="meter-value" id="${kind}Value">—</span></div>
    </div>
    <div class="meter-control" id="${kind}Range" role="group" aria-label="${title} limits">
      <div class="meter-track" id="${kind}Track" aria-hidden="true">
        <span class="meter-fill" id="${kind}Fill"></span><span class="meter-alert" id="${kind}Alert"></span>
        <span class="meter-current" id="${kind}Current"></span>
      </div>
      <div tabindex="0" class="meter-limit-mark" id="${kind}LowerMark" role="slider" aria-label="${title} lower limit" aria-orientation="horizontal" aria-valuemin="0" aria-valuemax="${MOUTH_DISPLAY_MAX[kind] - .01}" aria-valuenow="0"><span class="limit-grip" aria-hidden="true"></span></div>
      <div tabindex="0" class="meter-limit-mark" id="${kind}UpperMark" role="slider" aria-label="${title} upper limit" aria-orientation="horizontal" aria-valuemin="0.01" aria-valuemax="${MOUTH_DISPLAY_MAX[kind]}" aria-valuenow="${MOUTH_DISPLAY_MAX[kind]}"><span class="limit-grip" aria-hidden="true"></span></div>
    </div>
    <div class="limit-values">
      <span>Lower <span id="${kind}LowerValue">0.00×</span></span>
      <span>Upper <span id="${kind}UpperValue">${MOUTH_DISPLAY_MAX[kind].toFixed(2)}×</span></span>
    </div>
  </div>`;

export const shell = `
<div class="app-shell">
  <header class="topbar">
    <a class="brand" href="./" aria-label="Articulator Mirror home">
      <span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 40 40"><path d="M5 21 Q12 10 20 15 Q28 10 35 21 Q20 36 5 21Z"/><path d="M5 21 Q20 15 35 21 Q20 27 5 21Z"/></svg></span>
      <span>Articulator Mirror <small>構音鏡</small></span>
    </a>
    <div class="header-tools"><span class="mode"><span class="status-dot" aria-hidden="true"></span><span id="modeLabel">Camera off</span></span><button class="icon-button" id="help" aria-label="Help">?</button></div>
  </header>
  <main class="workspace" aria-label="Articulator mirror">
    <div class="view-toolbar" aria-label="Camera and view controls">
      <div class="camera-controls"><button class="button primary" id="start">Start camera</button><button class="button quiet" id="stop" disabled>Stop</button></div>
      <div class="view-controls"><button class="button secondary" id="viewToggle" aria-pressed="false">Mouth view</button><button class="button secondary" id="labelsToggle" aria-pressed="true">Hide labels</button><button class="button secondary" id="midlineToggle" aria-pressed="false">Show midline</button></div>
    </div>
    <div class="stage" id="stage">
      <canvas id="mirrorCanvas" tabindex="-1" aria-label="Camera view with articulator tracking"></canvas>
      <div class="stage-empty" id="empty"><svg aria-hidden="true" viewBox="0 0 48 48"><rect x="7" y="13" width="25" height="23" rx="5"/><path d="m32 20 9-5v19l-9-5"/></svg><span>Start camera</span></div>
      <div class="frame-badge" id="frameBadge" hidden></div>
      <div class="stage-message" id="stageMessage" hidden></div>
    </div>
    <div class="mouth-meters" id="mouthMeters" data-state="unavailable" aria-label="Mouth measurements">
      ${mouthMeter('opening', 'Opening')}
      ${mouthMeter('spread', 'Spread')}
    </div>
    <div class="mirror-controls">
      <div class="movement-controls" aria-label="Movement controls">
        <button class="button secondary" id="freeze" aria-pressed="false" disabled>Freeze</button>
        <button class="button secondary" id="trailsToggle" aria-pressed="false">Trace movement</button>
        <button class="button quiet" id="clearTrails" disabled>Clear trace</button>
        <label class="compact-check"><input type="checkbox" id="mirrorToggle" checked><span>Mirror</span></label>
      </div>
      <div class="layer-controls" role="group" aria-label="Visible tracking layers">
        <label class="layer-option" style="--layer:#69e0c2"><input type="checkbox" data-layer="corners" checked><span class="layer-dot" aria-hidden="true"></span><span>Corners</span></label>
        <label class="layer-option" style="--layer:#ff9f8a"><input type="checkbox" data-layer="centres" checked><span class="layer-dot" aria-hidden="true"></span><span>Lip centres</span></label>
        <label class="layer-option" style="--layer:#89c7ff"><input type="checkbox" data-layer="lips" checked><span class="layer-dot" aria-hidden="true"></span><span>Lips</span></label>
        <label class="layer-option" style="--layer:#c0a2ff"><input type="checkbox" data-layer="jaw" checked><span class="layer-dot" aria-hidden="true"></span><span>Chin</span></label>
        <label class="layer-option" style="--layer:#f498cc"><input type="checkbox" data-layer="tongue" checked><span class="layer-dot" aria-hidden="true"></span><span>Tongue tip</span></label>
      </div>
    </div>
    <div class="tip-controls" aria-label="Automatic tongue tracking status">
      <span class="tip-status" id="tipStatus">Tongue tracking · automatic</span>
      <p class="tip-note">* Tongue tip is an estimate.</p>
    </div>
    <span class="sr-only" id="liveStatus" role="status" aria-live="polite">Camera off.</span>
  </main>
  <dialog id="helpDialog" aria-labelledby="helpTitle">
    <div class="dialog-heading"><h2 id="helpTitle">Using the mirror</h2><button class="icon-button" id="closeHelp" aria-label="Close help">×</button></div>
    <ul>
      <li><strong>Tongue tip:</strong> detection starts with the camera and searches again when the tongue reappears. The dot is hidden when the visible edge is uncertain.</li>
      <li><strong>Opening / Spread:</strong> show the inner-lip gap and mouth width relative to the distance between the outer eye corners (1×).</li>
      <li><strong>Lower / Upper:</strong> drag the two marks directly on each bar to set the limits. You can also focus a mark and use the arrow keys. Green means the displayed value is inside your limits, including either boundary. Amber marks the shortfall below Lower or the excess above Upper. The small pointer shows the current reading.</li>
      <li>Limits start at the full display range and stay set until the page is reloaded. Comparisons use the displayed two-decimal values. Green indicates your selected posture range, not sound correctness.</li>
      <li><strong>Midline:</strong> an optional guide through the centre of the upper-face reference. It follows head position and tilt so you can observe sideways lip or chin movement.</li>
      <li><strong>Trace movement:</strong> traces show movement relative to a face reference. Clear them to begin again.</li>
      <li><strong>On your device:</strong> local processing, no audio and no recording.</li>
    </ul>
    <button class="button primary" id="doneHelp">Done</button>
  </dialog>
</div>`;
