import './style.css';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { shell } from './shell';
import { getFaceGeometry, LandmarkSmoother, type FaceGeometry, type Point } from './geometry';
import type { TongueTipObservation } from './tracking-types';
import { AutoTongueTipDetector } from './auto-tip';
import { MovementTrails } from './trails';
import { StableMouthView } from './mouth-view';
import { clearView, renderView, type LayerName } from './render';
import { getMouthMeasurements, MOUTH_DISPLAY_MAX } from './measurements';
import { classifyTargetRange, updateTargetRange, type TargetRange } from './target-range';
import { bindRangeHandles } from './range-handles';

document.querySelector<HTMLDivElement>('#app')!.innerHTML = shell;
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => el<HTMLButtonElement>(id);
const canvas = el<HTMLCanvasElement>('mirrorCanvas');
const source = document.createElement('canvas');
source.width = 640; source.height = 480;
const context = source.getContext('2d', { willReadFrequently: true })!;
const detailSource = document.createElement('canvas');
const detailContext = detailSource.getContext('2d', { willReadFrequently: true })!;
const video = document.createElement('video');
video.muted = true; video.autoplay = true; video.playsInline = true;
const autoTipDetector = new AutoTongueTipDetector();
const smoother = new LandmarkSmoother();
const trails = new MovementTrails();
const mouthViewport = new StableMouthView();
const layers: Record<LayerName, boolean> = { corners: true, centres: true, lips: true, jaw: true, tongue: true };
const targetRanges: Record<'opening' | 'spread', TargetRange> = {
  opening: { lower: 0, upper: MOUTH_DISPLAY_MAX.opening },
  spread: { lower: 0, upper: MOUTH_DISPLAY_MAX.spread },
};
let mode: 'idle' | 'loading' | 'live' | 'error' = 'idle';
let stream: MediaStream | null = null;
let model: FaceLandmarker | null = null;
let modelPromise: Promise<FaceLandmarker> | null = null;
let generation = 0;
let frozen = false;
let geometry: FaceGeometry | null = null;
let tip: TongueTipObservation = { status: 'idle', point: null };
let lastVideoTime = -1;
let lastDetection = 0;
let lastFrameAt = 0;
let lastVideoActivity = 0;
let observedVideoTime = -1;
let hasFrame = false;
let repaint = true;
let mouthView = false;
let labels = true;
let midline = false;
let measurementReady = false;
let tracing = false;
let autoTipUnavailable = false;
let processingFrame = false;
let tipRevision = 0;

function text(id: string, value: string) {
  const target = el(id);
  if (target.textContent !== value) target.textContent = value;
}
function announce(value: string) { text('liveStatus', value); }
function message(value = '') { text('stageMessage', value); el('stageMessage').hidden = !value; }
function updateLimitControls(kind: 'opening' | 'spread') {
  const range = targetRanges[kind];
  el(`${kind}LowerMark`).setAttribute('aria-valuemax', (range.upper - .01).toFixed(2));
  el(`${kind}UpperMark`).setAttribute('aria-valuemin', (range.lower + .01).toFixed(2));
  for (const bound of ['lower', 'upper'] as const) {
    const suffix = bound === 'lower' ? 'Lower' : 'Upper';
    const value = range[bound];
    text(`${kind}${suffix}Value`, `${value.toFixed(2)}×`);
    const handle = el(`${kind}${suffix}Mark`);
    handle.setAttribute('aria-valuenow', value.toFixed(2));
    handle.setAttribute('aria-valuetext', `${value.toFixed(2)} times face reference`);
    handle.style.left = `${value / MOUTH_DISPLAY_MAX[kind] * 100}%`;
  }
}
function updateMeasurements() {
  const measurement = mode === 'live' && hasFrame && measurementReady ? getMouthMeasurements(geometry) : null;
  const state = measurement ? frozen ? 'frozen' : 'live' : 'unavailable';
  el('mouthMeters').dataset.state = state;
  for (const kind of ['opening', 'spread'] as const) {
    const meter = el(`${kind}Meter`);
    const label = kind === 'opening' ? 'Mouth opening' : 'Lip spread';
    // Compare the same precision the user sees and can set on the sliders.
    const value = measurement ? Number(measurement[kind].toFixed(2)) : undefined;
    const fraction = value === undefined ? 0 : Math.min(1, value / MOUTH_DISPLAY_MAX[kind]);
    const feedback = classifyTargetRange(value, targetRanges[kind], MOUTH_DISPLAY_MAX[kind]);
    const status = { below: 'Below', within: 'In range', above: 'Above', unavailable: '' }[feedback.status];
    meter.dataset.state = state;
    meter.dataset.range = feedback.status;
    meter.parentElement!.dataset.state = state;
    meter.parentElement!.dataset.range = feedback.status;
    meter.setAttribute('role', value === undefined ? 'group' : 'meter');
    meter.setAttribute('aria-label', value === undefined ? `${label} unavailable` : label);
    if (value === undefined) {
      for (const name of ['aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext']) meter.removeAttribute(name);
    } else {
      meter.setAttribute('aria-valuemin', '0');
      meter.setAttribute('aria-valuemax', String(MOUTH_DISPLAY_MAX[kind]));
      meter.setAttribute('aria-valuenow', String(Math.min(value, MOUTH_DISPLAY_MAX[kind])));
      meter.setAttribute('aria-valuetext', `${value.toFixed(2)} times face reference, ${status.toLowerCase()}${frozen ? ', frozen' : ''}`);
    }
    text(`${kind}Value`, value === undefined ? '—' : `${value.toFixed(2)}×`);
    text(`${kind}RangeStatus`, status);
    el(`${kind}Fill`).style.transform = `scaleX(${fraction})`;
    el(`${kind}Alert`).style.left = `${feedback.alertStart * 100}%`;
    el(`${kind}Alert`).style.width = `${feedback.alertFraction * 100}%`;
    el(`${kind}Current`).style.left = `${fraction * 100}%`;
    el(`${kind}Current`).dataset.overflow = String(value !== undefined && value > MOUTH_DISPLAY_MAX[kind]);
  }
}
function updateControls() {
  const live = mode === 'live';
  button('start').hidden = live;
  button('start').disabled = mode === 'loading';
  text('start', mode === 'loading' ? 'Starting…' : 'Start camera');
  button('stop').hidden = !live && mode !== 'loading';
  button('stop').disabled = !live && mode !== 'loading';
  button('freeze').disabled = !live || !hasFrame;
  text('freeze', frozen ? 'Resume' : 'Freeze');
  button('freeze').setAttribute('aria-pressed', String(frozen));
  button('clearTrails').disabled = !trails.hasPoints();
  text('viewToggle', mouthView ? 'Whole view' : 'Mouth view');
  button('viewToggle').setAttribute('aria-label', mouthView ? 'Switch to whole view' : 'Switch to mouth view');
  button('viewToggle').setAttribute('aria-pressed', String(mouthView));
  text('labelsToggle', labels ? 'Hide labels' : 'Show labels');
  button('labelsToggle').setAttribute('aria-pressed', String(labels));
  text('midlineToggle', midline ? 'Hide midline' : 'Show midline');
  button('midlineToggle').setAttribute('aria-pressed', String(midline));
  text('trailsToggle', tracing ? 'Stop trace' : 'Trace movement');
  button('trailsToggle').setAttribute('aria-pressed', String(tracing));
  el('empty').hidden = hasFrame || mode === 'loading';
  const badge = frozen && live ? 'Frozen · camera on' : '';
  text('frameBadge', badge); el('frameBadge').hidden = !badge;
  text('modeLabel', mode === 'loading' ? 'Starting' : live ? frozen ? 'Frozen' : 'Live' : mode === 'error' ? 'Camera unavailable' : 'Camera off');
  text('tipStatus', !live ? 'Tongue tracking · automatic' : autoTipUnavailable ? 'Tongue tracking unavailable'
    : tip.status === 'tracked' ? 'Tongue tip · estimate' : 'Tongue not visible / uncertain');
  document.body.dataset.mode = mode;
  document.body.dataset.face = geometry ? 'present' : 'missing';
  document.body.dataset.frozen = String(frozen);
  document.body.dataset.view = mouthView ? 'mouth' : 'whole';
  document.body.dataset.labels = String(labels);
  document.body.dataset.midline = midline ? 'on' : 'off';
  document.body.dataset.tip = tip.status;
  document.body.dataset.trace = tracing ? 'on' : 'off';
  document.body.dataset.tracePoints = String(trails.hasPoints());
  document.body.classList.toggle('is-live', live);
  updateMeasurements();
  repaint = true;
}
function setMode(next: typeof mode) { mode = next; updateControls(); }
function clearTip() {
  tipRevision++; autoTipDetector.reset(); tip = { status: 'idle', point: null }; trails.clear('tongueTip');
}
function resetTracking() {
  geometry = null; measurementReady = false; smoother.reset(); clearTip(); trails.clear();
}
function stop(notice = 'Camera off') {
  generation++;
  const oldStream = stream; stream = null;
  oldStream?.getTracks().forEach(track => track.stop());
  video.pause(); video.srcObject = null;
  frozen = false; hasFrame = false; lastVideoTime = -1;
  resetTracking(); mouthViewport.reset(); context.clearRect(0, 0, source.width, source.height);
  detailContext.clearRect(0, 0, detailSource.width, detailSource.height);
  clearView(canvas);
  message(); announce(notice); setMode('idle');
}
async function loadModel() {
  if (model) return model;
  if (!modelPromise) modelPromise = (async () => {
    const files = await FilesetResolver.forVisionTasks(new URL('wasm', document.baseURI).href);
    const options = { runningMode: 'VIDEO' as const, numFaces: 2, minFaceDetectionConfidence: .6, minFacePresenceConfidence: .6, minTrackingConfidence: .6, outputFaceBlendshapes: false, outputFacialTransformationMatrixes: false };
    const modelAssetPath = new URL('models/face_landmarker.task', document.baseURI).href;
    try { return await FaceLandmarker.createFromOptions(files, { ...options, baseOptions: { modelAssetPath, delegate: 'GPU' } }); }
    catch { return await FaceLandmarker.createFromOptions(files, { ...options, baseOptions: { modelAssetPath, delegate: 'CPU' } }); }
  })();
  try { model = await modelPromise; return model; }
  catch (error) { modelPromise = null; throw error; }
}
async function startCamera() {
  stop(); const token = generation;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    setMode('error'); message('Open with the Mac launcher or an HTTPS address.'); return;
  }
  setMode('loading'); message('Loading tracker…');
  try {
    await loadModel(); autoTipUnavailable = false;
    if (token !== generation) return;
    message('Allow camera access.');
    const nextStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    if (token !== generation) { nextStream.getTracks().forEach(track => track.stop()); return; }
    stream = nextStream; video.srcObject = stream;
    stream.getVideoTracks().forEach(track => {
      for (const event of ['ended', 'mute']) track.addEventListener(event, () => {
        if (token === generation) { stop('Camera interrupted'); message('Camera interrupted. Start again.'); }
      }, { once: true });
    });
    await video.play(); if (token !== generation) return;
    source.width = 640; source.height = Math.round(640 * (video.videoHeight || 480) / (video.videoWidth || 640));
    lastVideoTime = -1; observedVideoTime = -1; lastDetection = 0; lastFrameAt = lastVideoActivity = performance.now();
    setMode('live'); message('Face the camera.'); announce('');
  } catch (error) {
    if (token !== generation) return;
    stop(); setMode('error');
    const name = error instanceof Error ? error.name : '';
    const detail = name === 'NotAllowedError' ? 'Camera denied. Allow access in browser settings, then start again.'
      : name === 'NotFoundError' ? 'Connect a camera, then start again.'
      : name === 'NotReadableError' ? 'Close other apps using the camera, then start again.'
      : 'Tracker could not start. Reopen with the Mac launcher and try again.';
    message(detail); announce(detail);
  }
}
function missingFace(reason: string) {
  resetTracking();
  message(reason); announce(reason); updateControls();
}
function pointInDisplayFrame(point: Point, raw: FaceGeometry, displayed: FaceGeometry): Point {
  const { origin, right, down } = raw.reference;
  const dx = point.x - origin.x; const dy = point.y - origin.y;
  const determinant = right.x * down.y - right.y * down.x;
  const x = (dx * down.y - dy * down.x) / determinant;
  const y = (right.x * dy - right.y * dx) / determinant;
  const target = displayed.reference;
  return { x: target.origin.x + x * target.right.x + y * target.down.x,
    y: target.origin.y + x * target.right.y + y * target.down.y };
}
async function processFrame(now: number) {
  const token = generation;
  const revision = tipRevision;
  // Capture once so tongue pixels and face landmarks refer to the same frame.
  // Keep camera detail for the tongue without enlarging low-resolution inputs.
  const detailScale = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight));
  const detailWidth = Math.max(1, Math.round(video.videoWidth * detailScale));
  const detailHeight = Math.max(1, Math.round(video.videoHeight * detailScale));
  if (detailSource.width !== detailWidth || detailSource.height !== detailHeight) {
    detailSource.width = detailWidth; detailSource.height = detailHeight;
  }
  detailContext.drawImage(video, 0, 0, detailWidth, detailHeight);
  context.drawImage(detailSource, 0, 0, source.width, source.height); hasFrame = true; lastFrameAt = now;
  const result = model!.detectForVideo(source, now);
  if (result.faceLandmarks.length !== 1) {
    missingFace(result.faceLandmarks.length > 1 ? 'Keep one face in view.' : 'Face not found.'); return;
  }
  const rawGeometry = getFaceGeometry(result.faceLandmarks[0], source.width, source.height);
  geometry = getFaceGeometry(smoother.update(result.faceLandmarks[0], now), source.width, source.height);
  if (!geometry || !rawGeometry) { missingFace('Keep your face in view.'); return; }
  // Raw pose must pass too: a smoothed pose must not conceal a new head turn.
  measurementReady = rawGeometry.quality === 'good' && geometry.quality === 'good';
  if (rawGeometry.quality === 'good') {
    // Update framing only on fresh video frames. Mouth/jaw motion never drives it.
    mouthViewport.update(rawGeometry, source.width, source.height, now);
    tip = { status: 'uncertain', point: null };
    try {
      const automatic = await autoTipDetector.detect(detailSource, rawGeometry, now);
      // Stop, freeze or a reset invalidates an in-flight result.
      if (token !== generation || revision !== tipRevision || frozen || mode !== 'live') return;
      tip = automatic; autoTipUnavailable = false;
    } catch {
      if (token !== generation || revision !== tipRevision || frozen || mode !== 'live') return;
      autoTipUnavailable = true; autoTipDetector.reset();
      tip = { status: 'uncertain', point: null };
    }
    // Use the same display reference for the tip, face dots and their histories.
    if (tip.point) tip = { ...tip, point: pointInDisplayFrame(tip.point, rawGeometry, geometry) };
    if (tip.status !== 'tracked') trails.clear('tongueTip');
    if (tracing) trails.update(geometry, tip.point, now);
    message(); announce('');
  } else {
    clearTip(); trails.clear(); message(rawGeometry.reason); announce(rawGeometry.reason);
  }
  updateControls();
}
function paint(now: number) {
  if (!hasFrame) { clearView(canvas); repaint = false; return; }
  // Keep the last complete camera/overlay pair while the next frame is analysed.
  if (processingFrame && !frozen) return;
  const time = frozen ? lastFrameAt : now;
  const paths = tracing && geometry ? trails.get(geometry, time) : undefined;
  renderView(canvas, source, geometry, tip, {
    mirrored: el<HTMLInputElement>('mirrorToggle').checked,
    labels, layers, midline: midline && measurementReady,
    crop: mouthView ? mouthViewport.get() ?? undefined : undefined,
    paths, now: time,
  });
  button('clearTrails').disabled = !trails.hasPoints();
  document.body.dataset.tracePoints = String(trails.hasPoints());
  repaint = false;
}
function tick(now: number) {
  requestAnimationFrame(tick);
  if (mode === 'live' && !frozen && video.readyState >= 2 && video.currentTime !== observedVideoTime) {
    observedVideoTime = video.currentTime; lastVideoActivity = now;
  }
  if (mode === 'live' && !frozen && !processingFrame && video.readyState >= 2 && video.currentTime !== lastVideoTime && now - lastDetection >= 66) {
    lastVideoTime = video.currentTime; lastDetection = now;
    processingFrame = true;
    const token = generation;
    processFrame(now).catch(() => {
      if (token === generation) { stop(); setMode('error'); message('Tracking stopped. Start again.'); }
    }).finally(() => {
      processingFrame = false;
      if (token === generation && mode === 'live') paint(performance.now());
    });
  }
  if (mode === 'live' && !frozen && now - lastVideoActivity > 2000) { stop(); message('Camera interrupted. Start again.'); }
  if (repaint || (tracing && hasFrame && geometry && !frozen)) paint(now);
}
function resume() { tipRevision++; autoTipDetector.reset(); frozen = false; lastVideoTime = -1; lastFrameAt = lastVideoActivity = performance.now(); trails.clear(); }
button('start').addEventListener('click', startCamera);
button('stop').addEventListener('click', () => stop());
button('freeze').addEventListener('click', () => {
  if (frozen) resume(); else { tipRevision++; frozen = true; }
  updateControls();
});
button('viewToggle').addEventListener('click', () => { mouthView = !mouthView; updateControls(); });
button('labelsToggle').addEventListener('click', () => { labels = !labels; updateControls(); });
button('midlineToggle').addEventListener('click', () => { midline = !midline; updateControls(); });
for (const kind of ['opening', 'spread'] as const) {
  updateLimitControls(kind);
  bindRangeHandles({
    surface: el(`${kind}Range`), track: el(`${kind}Track`),
    lower: el(`${kind}LowerMark`), upper: el(`${kind}UpperMark`),
    getRange: () => targetRanges[kind], max: MOUTH_DISPLAY_MAX[kind],
    onChange: (bound, value) => {
      targetRanges[kind] = updateTargetRange(targetRanges[kind], bound, value, MOUTH_DISPLAY_MAX[kind]);
      updateLimitControls(kind); updateMeasurements();
    },
  });
}
button('trailsToggle').addEventListener('click', () => { tracing = !tracing; trails.clear(); updateControls(); });
button('clearTrails').addEventListener('click', () => { trails.clear(); updateControls(); });
el<HTMLInputElement>('mirrorToggle').addEventListener('change', () => { repaint = true; });
document.querySelectorAll<HTMLInputElement>('[data-layer]').forEach(input => input.addEventListener('change', () => { layers[input.dataset.layer as LayerName] = input.checked; repaint = true; }));
const dialog = el<HTMLDialogElement>('helpDialog');
button('help').addEventListener('click', () => dialog.showModal());
for (const id of ['closeHelp', 'doneHelp']) button(id).addEventListener('click', () => dialog.close());
new ResizeObserver(() => { repaint = true; }).observe(el('stage'));
window.addEventListener('pagehide', () => stop());
document.addEventListener('visibilitychange', () => { if (document.hidden && (mode === 'live' || mode === 'loading')) stop('Camera off'); });
setMode('idle'); requestAnimationFrame(tick);
