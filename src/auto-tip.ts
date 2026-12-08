import type { FaceGeometry } from './geometry';
import type { TongueTipObservation } from './tracking-types';
import { AutoTipStabilizer } from './auto-tip-geometry';
import { detectVisibleTongueTip } from './visible-tip';
import { detectInMouthTongueTip } from './in-mouth-tip';

/** Automatic current-frame contour estimates. No saved or user-selected reference. */
export class AutoTongueTipDetector {
  private stabilizer = new AutoTipStabilizer();
  async detect(source: HTMLCanvasElement, face: FaceGeometry, now: number): Promise<TongueTipObservation> {
    const pixels = source.getContext('2d')!.getImageData(0, 0, source.width, source.height);
    // A supported external free tip takes precedence over the part of that
    // same tongue still inside the mouth. Otherwise inspect the aperture.
    const candidate = detectVisibleTongueTip(pixels, face) ?? detectInMouthTongueTip(pixels, face);
    const point = this.stabilizer.update(candidate, face, now);
    return { status: point ? 'tracked' : 'uncertain', point };
  }

  reset(): void { this.stabilizer.reset(); }
}
