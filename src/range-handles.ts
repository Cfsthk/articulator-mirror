import type { TargetRange } from './target-range.ts';

type Bound = 'lower' | 'upper';

export interface RangeHandlesOptions {
  /** Common ancestor of the bar and both handles; bind once per surface. */
  surface: HTMLElement;
  /** Its bounding rect is the full horizontal measurement scale, without padding. */
  track: HTMLElement;
  /** Handle centres sit at bound/max. Give each a 44px hit area and touch-action:none. */
  lower: HTMLElement;
  upper: HTMLElement;
  getRange: () => TargetRange;
  max: number;
  /** Caller clamps/rounds with updateTargetRange and refreshes position/ARIA values. */
  onChange: (bound: Bound, value: number) => void;
}

/** Drag either marker directly on one bar; keyboard interaction follows slider conventions. */
export function bindRangeHandles({ surface, track, lower, upper, getRange, max, onChange }: RangeHandlesOptions): void {
  if (!Number.isFinite(max) || max < 0.01) return;
  const handles = { lower, upper };
  let active: { pointerId: number; bound: Bound; grabOffset: number } | null = null;

  const currentRange = (): TargetRange | null => {
    const range = getRange();
    return range && Number.isFinite(range.lower) && Number.isFinite(range.upper) ? range : null;
  };
  const containsPointer = (element: HTMLElement, event: PointerEvent): boolean => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && event.clientX >= rect.left && event.clientX <= rect.right
      && event.clientY >= rect.top && event.clientY <= rect.bottom;
  };
  const finish = (event: PointerEvent): void => {
    if (!active || active.pointerId !== event.pointerId) return;
    const handle = handles[active.bound];
    active = null;
    delete handle.dataset.dragging;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
  };

  surface.addEventListener('pointerdown', (event) => {
    if (active || !event.isPrimary || event.button !== 0) return;
    const range = currentRange();
    const rect = track.getBoundingClientRect();
    if (!range || rect.width <= 0) return;
    const hits = (['lower', 'upper'] as const).filter((bound) => containsPointer(handles[bound], event));
    if (!hits.length) return; // Clicking a blank section of the bar does not move a marker.
    const markerX = (bound: Bound): number => rect.left + range[bound] / max * rect.width;
    let bound = hits[0];
    if (hits.length === 2) {
      const lowerDistance = Math.abs(event.clientX - markerX('lower'));
      const upperDistance = Math.abs(event.clientX - markerX('upper'));
      // The upper handle may cover the lower in DOM stacking order. Choose by
      // visible marker proximity; use the actual hit target only for a tie.
      const targetIsUpper = event.target instanceof Node && upper.contains(event.target);
      bound = Math.abs(lowerDistance - upperDistance) < 0.01
        ? (targetIsUpper ? 'upper' : 'lower')
        : (lowerDistance < upperDistance ? 'lower' : 'upper');
    }
    const handle = handles[bound];
    active = { pointerId: event.pointerId, bound, grabOffset: event.clientX - markerX(bound) };
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
      active = null;
      return;
    }
    event.preventDefault();
    handle.dataset.dragging = 'true';
    handle.focus({ preventScroll: true });
  }, { capture: true });

  surface.addEventListener('pointermove', (event) => {
    if (!active || active.pointerId !== event.pointerId) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    event.preventDefault();
    const position = event.clientX - active.grabOffset - rect.left;
    onChange(active.bound, position / rect.width * max);
  }, { capture: true });
  surface.addEventListener('pointerup', finish, { capture: true });
  surface.addEventListener('pointercancel', finish, { capture: true });
  surface.addEventListener('lostpointercapture', finish, { capture: true });

  for (const bound of ['lower', 'upper'] as const) {
    const handle = handles[bound];
    handle.setAttribute('role', 'slider');
    if (!handle.hasAttribute('tabindex')) handle.tabIndex = 0;
    handle.setAttribute('aria-orientation', 'horizontal');
    handle.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const range = currentRange();
      if (!range) return;
      let value: number;
      switch (event.key) {
        case 'ArrowRight': case 'ArrowUp': value = range[bound] + 0.01; break;
        case 'ArrowLeft': case 'ArrowDown': value = range[bound] - 0.01; break;
        case 'PageUp': value = range[bound] + 0.1; break;
        case 'PageDown': value = range[bound] - 0.1; break;
        case 'Home': value = bound === 'lower' ? 0 : range.lower + 0.01; break;
        case 'End': value = bound === 'lower' ? range.upper - 0.01 : max; break;
        default: return;
      }
      event.preventDefault();
      onChange(bound, value);
    });
  }
}
