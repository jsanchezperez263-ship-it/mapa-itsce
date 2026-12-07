import { MAP_WORLD_SIZE, METERS_PER_PIXEL } from '../config';
import { fitAffineTransform, isInsideBounds, type GeoBounds, type GeoTransform } from '../lib/geo-transform';
import type { GpsCalibrationPoint, GpsError, GpsErrorCode, GpsFix, GpsStatus } from '../types/map';

const DEFAULT_EMA_ALPHA = 0.35;
const EMA_JUMP_RESET_PX = 300;

const GEO_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 3000,
  timeout: 10000,
};

export interface GpsTrackerSnapshot {
  readonly status: GpsStatus;
  readonly fix: GpsFix | null;
  readonly error: GpsError | null;
  readonly isCalibrated: boolean;
  readonly rmsErrorPx: number | null;
  readonly rmsErrorMeters: number | null;
}

export interface GpsTrackerOptions {
  readonly metersPerPixel?: number;
  readonly bounds?: GeoBounds;
  readonly emaAlpha?: number;
  readonly onUpdate: (snapshot: GpsTrackerSnapshot) => void;
}

function mapGeolocationError(err: GeolocationPositionError): GpsError {
  switch (err.code) {
    case err.PERMISSION_DENIED:
      return {
        code: 'PERMISSION_DENIED',
        message: 'Permiso de ubicación denegado. Habilítalo en tu navegador para usar el GPS.',
      };
    case err.POSITION_UNAVAILABLE:
      return {
        code: 'POSITION_UNAVAILABLE',
        message: 'No fue posible determinar tu ubicación GPS actual.',
      };
    case err.TIMEOUT:
      return {
        code: 'TIMEOUT',
        message: 'Tiempo de espera agotado al buscar señal GPS. Reintenta al aire libre.',
      };
    default:
      return {
        code: 'POSITION_UNAVAILABLE',
        message: err.message || 'Error desconocido al consultar el GPS.',
      };
  }
}

/**
 * Servicio de rastreo GPS con suavizado exponencial (EMA), geocerca y modo simulación.
 * Limpia explícitamente `watchPosition` al detenerse o destruirse.
 */
export class GpsTracker {
  private metersPerPixel: number;
  private bounds: GeoBounds;
  private readonly emaAlpha: number;
  private readonly onUpdate: (snapshot: GpsTrackerSnapshot) => void;

  private calibrationPoints: readonly GpsCalibrationPoint[] = [];
  private transform: GeoTransform | null = null;
  private watchId: number | null = null;
  private status: GpsStatus = 'idle';
  private fix: GpsFix | null = null;
  private error: GpsError | null = null;
  private smoothed: { x: number; y: number } | null = null;

  constructor(opts: GpsTrackerOptions) {
    this.metersPerPixel = opts.metersPerPixel ?? METERS_PER_PIXEL;
    this.bounds = opts.bounds ?? { width: MAP_WORLD_SIZE.width, height: MAP_WORLD_SIZE.height, marginPx: 120 };
    this.emaAlpha = opts.emaAlpha ?? DEFAULT_EMA_ALPHA;
    this.onUpdate = opts.onUpdate;
  }

  get isCalibrated(): boolean {
    return this.transform !== null;
  }

  canSimulate(): boolean {
    return import.meta.env.DEV || this.transform === null;
  }

  getSnapshot(): GpsTrackerSnapshot {
    return {
      status: this.status,
      fix: this.fix,
      error: this.error,
      isCalibrated: this.transform !== null,
      rmsErrorPx: this.transform?.rmsErrorPx ?? null,
      rmsErrorMeters: this.transform?.rmsErrorMeters ?? null,
    };
  }

  setConfig(opts: { metersPerPixel?: number; bounds?: GeoBounds }): void {
    if (typeof opts.metersPerPixel === 'number' && Number.isFinite(opts.metersPerPixel) && opts.metersPerPixel > 0) {
      this.metersPerPixel = opts.metersPerPixel;
    }
    if (opts.bounds) {
      this.bounds = opts.bounds;
    }
    if (this.calibrationPoints.length > 0) {
      this.setCalibrationPoints(this.calibrationPoints);
    }
  }

  setCalibrationPoints(points: readonly GpsCalibrationPoint[]): void {
    this.calibrationPoints = points;
    this.transform = fitAffineTransform(points, {
      metersPerPixel: this.metersPerPixel,
      bounds: this.bounds,
    });
    if (this.status === 'uncalibrated' && this.transform !== null) {
      this.status = 'idle';
      this.error = null;
      this.emit();
    }
  }

  start(): boolean {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      this.clearWatch();
      this.status = 'error';
      this.fix = null;
      this.error = {
        code: 'UNSUPPORTED',
        message: 'Tu navegador no soporta geolocalización GPS.',
      };
      this.emit();
      return false;
    }

    if (!this.transform) {
      this.clearWatch();
      this.status = 'uncalibrated';
      this.fix = null;
      this.error = {
        code: 'UNCALIBRATED',
        message: 'El mapa aún no cuenta con al menos 3 puntos de calibración GPS activos.',
      };
      this.emit();
      return false;
    }

    this.clearWatch();
    this.smoothed = null;
    this.error = null;
    this.status = 'searching';
    this.emit();

    this.watchId = navigator.geolocation.watchPosition(
      (pos) => this.handlePosition(pos),
      (err) => this.handleError(err),
      GEO_OPTIONS,
    );
    return true;
  }

  simulatePosition(canvasX: number, canvasY: number, accuracyMeters = 10): boolean {
    if (!this.canSimulate()) return false;
    if (!Number.isFinite(canvasX) || !Number.isFinite(canvasY)) return false;

    this.clearWatch();
    const safeAccuracyMeters = Number.isFinite(accuracyMeters) && accuracyMeters > 0 ? accuracyMeters : 10;
    const nextPos = this.fix?.simulated ? this.applyEma(canvasX, canvasY) : { x: canvasX, y: canvasY };
    this.smoothed = nextPos;

    const isInsideCampus = isInsideBounds(nextPos.x, nextPos.y, this.bounds);
    this.error = null;
    this.status = isInsideCampus ? 'active' : 'outside';
    this.fix = {
      x: nextPos.x,
      y: nextPos.y,
      accuracyMeters: safeAccuracyMeters,
      accuracyPx: safeAccuracyMeters / this.metersPerPixel,
      heading: null,
      isInsideCampus,
      simulated: true,
    };
    this.emit();
    return true;
  }

  stop(): void {
    this.clearWatch();
    this.smoothed = null;
    this.status = 'idle';
    this.fix = null;
    this.error = null;
    this.emit();
  }

  destroy(): void {
    this.clearWatch();
    this.smoothed = null;
  }

  private clearWatch(): void {
    if (this.watchId !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(this.watchId);
    }
    this.watchId = null;
  }

  private applyEma(rawX: number, rawY: number): { x: number; y: number } {
    if (!this.smoothed) return { x: rawX, y: rawY };
    const jump = Math.hypot(rawX - this.smoothed.x, rawY - this.smoothed.y);
    if (jump > EMA_JUMP_RESET_PX) return { x: rawX, y: rawY };
    return {
      x: this.smoothed.x + this.emaAlpha * (rawX - this.smoothed.x),
      y: this.smoothed.y + this.emaAlpha * (rawY - this.smoothed.y),
    };
  }

  private handlePosition(pos: GeolocationPosition): void {
    if (!this.transform) return;
    const raw = this.transform.projectLatLngToCanvas(pos.coords.latitude, pos.coords.longitude);
    const smooth = this.applyEma(raw.x, raw.y);
    this.smoothed = smooth;

    const isInsideCampus = isInsideBounds(smooth.x, smooth.y, this.bounds);
    const accuracyMeters = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : undefined;
    const heading =
      typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading) ? pos.coords.heading : null;

    this.error = null;
    this.status = isInsideCampus ? 'active' : 'outside';
    this.fix = {
      x: smooth.x,
      y: smooth.y,
      accuracyMeters,
      accuracyPx: accuracyMeters !== undefined ? accuracyMeters / this.metersPerPixel : undefined,
      heading,
      isInsideCampus,
      simulated: false,
    };
    this.emit();
  }

  private handleError(err: GeolocationPositionError): void {
    const mapped = mapGeolocationError(err);
    const code: GpsErrorCode = mapped.code;
    if (code === 'PERMISSION_DENIED') {
      this.clearWatch();
      this.fix = null;
      this.smoothed = null;
    }
    this.error = mapped;
    this.status = 'error';
    this.emit();
  }

  private emit(): void {
    this.onUpdate(this.getSnapshot());
  }
}
