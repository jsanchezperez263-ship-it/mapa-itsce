import type { CampusNode, NavigationProgress, NavigationStep, Point } from '../types/map';

const DEFAULT_STEP_ADVANCE_METERS = 8;
const DEFAULT_ARRIVAL_METERS = 10;
const DEFAULT_OFF_ROUTE_METERS = 18;
const DEFAULT_OFF_ROUTE_COOLDOWN_MS = 6000;
const DEPART_AUTO_ADVANCE_METERS = 3;

export interface NavigationSessionCallbacks {
  readonly onProgress?: (progress: NavigationProgress) => void;
  readonly onStepChange?: (step: NavigationStep, progress: NavigationProgress) => void;
  readonly onArrive?: (destinationNode: CampusNode, progress: NavigationProgress) => void;
  readonly onOffRoute?: (crossTrackErrorMeters: number) => void;
}

export interface NavigationSessionOptions {
  readonly metersPerPixel: number;
  readonly walkingSpeedMps: number;
  readonly stepAdvanceMeters?: number;
  readonly arrivalMeters?: number;
  readonly offRouteMeters?: number;
  readonly offRouteCooldownMs?: number;
  readonly callbacks?: NavigationSessionCallbacks;
}

/**
 * Mantiene el estado dinámico de navegación Turn-by-Turn:
 * proyección sobre polilínea, avance automático de pasos, detección de llegada y desvío con cooldown.
 */
export class NavigationSession {
  private metersPerPixel: number;
  private readonly walkingSpeedMps: number;
  private readonly stepAdvanceMeters: number;
  private readonly arrivalMeters: number;
  private readonly offRouteMeters: number;
  private readonly offRouteCooldownMs: number;
  private readonly callbacks: NavigationSessionCallbacks;

  private pathNodes: readonly CampusNode[] = [];
  private segMeters: number[] = [];
  private cumMeters: number[] = [];
  private totalMeters = 0;
  private steps: readonly NavigationStep[] = [];
  private activeStepIndex = 0;
  private arrived = false;
  private lastOffRouteAt = -Infinity;
  private lastProgress: NavigationProgress | null = null;

  constructor(opts: NavigationSessionOptions) {
    this.metersPerPixel = opts.metersPerPixel;
    this.walkingSpeedMps = opts.walkingSpeedMps;
    this.stepAdvanceMeters = opts.stepAdvanceMeters ?? DEFAULT_STEP_ADVANCE_METERS;
    this.arrivalMeters = opts.arrivalMeters ?? DEFAULT_ARRIVAL_METERS;
    this.offRouteMeters = opts.offRouteMeters ?? DEFAULT_OFF_ROUTE_METERS;
    this.offRouteCooldownMs = opts.offRouteCooldownMs ?? DEFAULT_OFF_ROUTE_COOLDOWN_MS;
    this.callbacks = opts.callbacks ?? {};
  }

  setMetersPerPixel(metersPerPixel: number): void {
    if (Number.isFinite(metersPerPixel) && metersPerPixel > 0) {
      this.metersPerPixel = metersPerPixel;
    }
  }

  setRoute(pathNodes: readonly CampusNode[], steps: readonly NavigationStep[], preserveCooldown = false): void {
    this.pathNodes = pathNodes;
    this.steps = steps;
    this.segMeters = [];
    this.cumMeters = [0];
    this.totalMeters = 0;
    this.activeStepIndex = 0;
    this.arrived = false;
    this.lastProgress = null;
    if (!preserveCooldown) {
      this.lastOffRouteAt = -Infinity;
    }

    for (let i = 0; i < pathNodes.length - 1; i++) {
      const a = pathNodes[i];
      const b = pathNodes[i + 1];
      if (!a || !b) continue;
      const d = Math.hypot(b.x - a.x, b.y - a.y) * this.metersPerPixel;
      this.segMeters.push(d);
      this.totalMeters += d;
      this.cumMeters.push(this.totalMeters);
    }
  }

  clear(): void {
    this.pathNodes = [];
    this.segMeters = [];
    this.cumMeters = [];
    this.totalMeters = 0;
    this.steps = [];
    this.activeStepIndex = 0;
    this.arrived = false;
    this.lastOffRouteAt = -Infinity;
    this.lastProgress = null;
  }

  /** Reinicia el progreso dinámico conservando la ruta y pasos estáticos (ej. al apagar el GPS). */
  resetProgress(): void {
    this.activeStepIndex = 0;
    this.arrived = false;
    this.lastProgress = null;
  }

  getSteps(): readonly NavigationStep[] {
    return this.steps;
  }

  getProgress(): NavigationProgress | null {
    return this.lastProgress;
  }

  hasActiveRoute(): boolean {
    return this.pathNodes.length > 0 && this.steps.length > 0;
  }

  updatePosition(point: Point, nowMs: number = Date.now()): NavigationProgress | null {
    if (this.pathNodes.length === 0 || this.steps.length === 0) return null;

    const lastIdx = this.pathNodes.length - 1;
    const destNode = this.pathNodes[lastIdx];
    const firstNode = this.pathNodes[0];
    if (!destNode || !firstNode) return null;

    // Caso degenerado: origen y destino son el mismo nodo
    if (this.pathNodes.length === 1) {
      const distM = Math.hypot(point.x - destNode.x, point.y - destNode.y) * this.metersPerPixel;
      const step = this.steps[0];
      if (!step) return null;
      const arrivedNow = distM < this.arrivalMeters;
      const justArrived = !this.arrived && arrivedNow;
      if (arrivedNow) this.arrived = true;

      const progress: NavigationProgress = {
        activeStepIndex: 0,
        activeStep: step,
        nextManeuverStep: null,
        distanceToNextManeuverMeters: 0,
        remainingDistanceMeters: distM,
        remainingMinutes: arrivedNow ? 0 : Math.max(1, Math.round(distM / this.walkingSpeedMps / 60)),
        crossTrackErrorMeters: distM,
        projectedPoint: { x: destNode.x, y: destNode.y },
        traversedPath: [],
        remainingPath: [{ x: destNode.x, y: destNode.y }],
        arrived: this.arrived,
        offRoute: !this.arrived && distM > this.offRouteMeters,
      };
      this.lastProgress = progress;
      this.callbacks.onProgress?.(progress);
      if (justArrived) this.callbacks.onArrive?.(destNode, progress);
      return progress;
    }

    // Proyección ortogonal sobre cada segmento de la polilínea activa
    let bestSegIdx = 0;
    let bestT = 0;
    let bestProj: Point = { x: firstNode.x, y: firstNode.y };
    let bestDistPx = Infinity;

    for (let i = 0; i < lastIdx; i++) {
      const a = this.pathNodes[i];
      const b = this.pathNodes[i + 1];
      if (!a || !b) continue;
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const lenSq = abx * abx + aby * aby;
      const t = lenSq > 0 ? Math.max(0, Math.min(1, ((point.x - a.x) * abx + (point.y - a.y) * aby) / lenSq)) : 0;
      const px = a.x + t * abx;
      const py = a.y + t * aby;
      const d = Math.hypot(point.x - px, point.y - py);
      if (d < bestDistPx) {
        bestDistPx = d;
        bestSegIdx = i;
        bestT = t;
        bestProj = { x: px, y: py };
      }
    }

    const crossTrackErrorMeters = bestDistPx * this.metersPerPixel;
    const progressMeters = (this.cumMeters[bestSegIdx] ?? 0) + bestT * (this.segMeters[bestSegIdx] ?? 0);
    const remainingDistanceMeters = Math.max(0, this.totalMeters - progressMeters);
    const distToDestMeters = Math.hypot(point.x - destNode.x, point.y - destNode.y) * this.metersPerPixel;

    const traversedPath: Point[] = [];
    for (let i = 0; i <= bestSegIdx; i++) {
      const n = this.pathNodes[i];
      if (n) traversedPath.push({ x: n.x, y: n.y });
    }
    traversedPath.push(bestProj);

    const remainingPath: Point[] = [bestProj];
    for (let i = bestSegIdx + 1; i < this.pathNodes.length; i++) {
      const n = this.pathNodes[i];
      if (n) remainingPath.push({ x: n.x, y: n.y });
    }

    const arriveIdx = this.steps.length - 1;
    const prevStepIdx = this.activeStepIndex;
    const wasArrived = this.arrived;
    let shouldTriggerOffRoute = false;

    if (!this.arrived && (distToDestMeters < this.arrivalMeters || remainingDistanceMeters < this.arrivalMeters)) {
      this.arrived = true;
      this.activeStepIndex = arriveIdx;
    } else if (!this.arrived) {
      let candidateIdx = this.activeStepIndex;
      if (candidateIdx === 0 && arriveIdx >= 2 && progressMeters > DEPART_AUTO_ADVANCE_METERS) {
        candidateIdx = 1;
      }

      for (let j = candidateIdx + 1; j < arriveIdx; j++) {
        const step = this.steps[j];
        if (!step) continue;
        const distToManeuver = step.cumulativeDistanceMeters - progressMeters;
        if (distToManeuver < this.stepAdvanceMeters) {
          candidateIdx = j;
        } else {
          break;
        }
      }
      this.activeStepIndex = candidateIdx;

      if (crossTrackErrorMeters > this.offRouteMeters && nowMs - this.lastOffRouteAt >= this.offRouteCooldownMs) {
        this.lastOffRouteAt = nowMs;
        shouldTriggerOffRoute = true;
      }
    }

    const activeStep = this.steps[this.activeStepIndex] ?? this.steps[0];
    if (!activeStep) return null;

    let nextManeuverStep: NavigationStep | null = null;
    if (!this.arrived) {
      for (let j = this.activeStepIndex + 1; j < this.steps.length; j++) {
        const cand = this.steps[j];
        if (!cand) continue;
        if (cand.maneuver !== 'straight' || cand.cumulativeDistanceMeters > progressMeters) {
          nextManeuverStep = cand;
          break;
        }
      }
    }
    const distanceToNextManeuverMeters =
      this.arrived || !nextManeuverStep
        ? 0
        : Math.max(0, nextManeuverStep.cumulativeDistanceMeters - progressMeters);

    const remainingMinutes = this.arrived
      ? 0
      : remainingDistanceMeters > 0
        ? Math.max(1, Math.round(remainingDistanceMeters / this.walkingSpeedMps / 60))
        : 0;

    const progress: NavigationProgress = {
      activeStepIndex: this.activeStepIndex,
      activeStep,
      nextManeuverStep,
      distanceToNextManeuverMeters,
      remainingDistanceMeters,
      remainingMinutes,
      crossTrackErrorMeters,
      projectedPoint: bestProj,
      traversedPath,
      remainingPath,
      arrived: this.arrived,
      offRoute: !this.arrived && crossTrackErrorMeters > this.offRouteMeters,
    };

    this.lastProgress = progress;
    this.callbacks.onProgress?.(progress);

    if (this.activeStepIndex !== prevStepIdx) {
      this.callbacks.onStepChange?.(activeStep, progress);
    }
    if (!wasArrived && this.arrived) {
      this.callbacks.onArrive?.(destNode, progress);
    }
    if (shouldTriggerOffRoute) {
      this.callbacks.onOffRoute?.(crossTrackErrorMeters);
    }

    return progress;
  }
}
