import type { Point } from './geometry';

export type PixelImage = { width: number; height: number; data: Uint8ClampedArray };
export type TongueTipObservation = { status: 'tracked' | 'uncertain' | 'idle'; point: Point | null };
