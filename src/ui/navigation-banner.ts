import type { ManeuverType, NavigationProgress, NavigationStep } from '../types/map';
import { byId } from './dom';

export interface NavigationBannerCallbacks {
  readonly onToggleMute: () => void;
  readonly onRepeat: () => void;
  readonly onCenter: () => void;
  readonly onExit: () => void;
}

export interface NavigationBannerState {
  readonly destinationName: string;
  readonly totalMeters: number;
  readonly steps: readonly NavigationStep[];
  readonly progress: NavigationProgress | null;
}

export interface NavigationBannerController {
  show(state: NavigationBannerState): void;
  hide(): void;
  setMuted(muted: boolean): void;
  showToast(message: string, tone?: 'info' | 'warning'): void;
  showArrival(destinationName: string): void;
  hideArrival(): void;
  getCurrentInstructionText(): string;
  destroy(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function buildLargeManeuverSvg(maneuver: ManeuverType): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'w-7 h-7');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  switch (maneuver) {
    case 'depart':
      path.setAttribute('d', 'M12 19V5m0 0-5 5m5-5 5 5');
      break;
    case 'straight':
      path.setAttribute('d', 'M12 19V5m0 0-4 4m4-4 4 4');
      break;
    case 'slight-left':
      path.setAttribute('d', 'M15 20v-6l-6-7m0 0h5m-5 0v5');
      break;
    case 'slight-right':
      path.setAttribute('d', 'M9 20v-6l6-7m0 0h-5m5 0v5');
      break;
    case 'left':
      path.setAttribute('d', 'M16 20v-9a2 2 0 0 0-2-2H5m0 0 4-4m-4 4 4 4');
      break;
    case 'right':
      path.setAttribute('d', 'M8 20v-9a2 2 0 0 1 2-2h9m0 0-4-4m4 4-4 4');
      break;
    case 'u-turn':
      path.setAttribute('d', 'M17 20V9a5 5 0 0 0-10 0v7m0 0-3-3m3 3 3-3');
      break;
    case 'arrive':
      path.setAttribute('d', 'M20 6 9 17l-5-5');
      break;
  }
  svg.append(path);
  return svg;
}

/**
 * Banner superior de navegación activa tipo Google Maps + toast de inicio/desvío + tarjeta de llegada.
 * Oculta `#searchContainer` mientras la guía está activa para evitar solapamientos en móvil.
 */
export function createNavigationBanner(callbacks: NavigationBannerCallbacks): NavigationBannerController {
  const searchContainer = byId('searchContainer');
  const banner = byId('navBanner');
  const iconWrap = byId('navBannerIcon');
  const distEl = byId('navBannerDist');
  const instructionEl = byId('navBannerInstruction');
  const destEl = byId('navBannerDest');
  const btnMute = byId('btnNavMute', HTMLButtonElement);
  const iconVolOn = byId('navIconVolOn');
  const iconVolOff = byId('navIconVolOff');
  const btnRepeat = byId('btnNavRepeat', HTMLButtonElement);
  const btnCenter = byId('btnNavCenter', HTMLButtonElement);
  const btnExit = byId('btnNavExit', HTMLButtonElement);

  const toastEl = byId('navToast');
  const arrivalCard = byId('navArrivalCard');
  const arrivalTitle = byId('navArrivalTitle');
  const btnFinish = byId('btnNavFinish', HTMLButtonElement);

  let currentInstruction = '';
  let toastTimer: number | null = null;

  function setMuted(muted: boolean): void {
    btnMute.setAttribute('aria-pressed', String(muted));
    btnMute.title = muted ? 'Activar voz' : 'Silenciar voz';
    btnMute.setAttribute('aria-label', muted ? 'Activar voz' : 'Silenciar voz');
    iconVolOn.classList.toggle('hidden', muted);
    iconVolOff.classList.toggle('hidden', !muted);
  }

  function show(state: NavigationBannerState): void {
    const { destinationName, totalMeters, steps, progress } = state;

    let displayManeuver: ManeuverType = 'depart';
    let distText = `${Math.max(0, Math.round(totalMeters))} m`;
    let instructionText = steps[0]?.instruction ?? `Ruta hacia ${destinationName}`;

    if (progress) {
      if (progress.arrived) {
        displayManeuver = 'arrive';
        distText = '0 m';
        instructionText = progress.activeStep.instruction;
      } else if (progress.nextManeuverStep) {
        displayManeuver = progress.nextManeuverStep.maneuver;
        distText = `En ${Math.max(0, Math.round(progress.distanceToNextManeuverMeters))} m`;
        instructionText = progress.nextManeuverStep.instruction;
      } else {
        displayManeuver = progress.activeStep.maneuver;
        distText = `${Math.max(0, Math.round(progress.remainingDistanceMeters))} m`;
        instructionText = progress.activeStep.instruction;
      }
    } else if (steps.length > 1) {
      const firstAction = steps[1];
      if (firstAction) {
        displayManeuver = firstAction.maneuver;
        distText = `${Math.max(0, Math.round(totalMeters))} m`;
        instructionText = firstAction.instruction;
      }
    }

    currentInstruction = instructionText;
    iconWrap.replaceChildren(buildLargeManeuverSvg(displayManeuver));
    distEl.textContent = distText;
    instructionEl.textContent = instructionText;
    destEl.textContent = `Destino: ${destinationName}`;

    banner.classList.remove('hidden');
    banner.classList.add('flex');
    searchContainer.classList.add('hidden');
  }

  function hide(): void {
    currentInstruction = '';
    banner.classList.add('hidden');
    banner.classList.remove('flex');
    searchContainer.classList.remove('hidden');
    hideArrival();
  }

  function showToast(message: string, tone: 'info' | 'warning' = 'info'): void {
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastEl.className =
      tone === 'warning'
        ? 'absolute top-28 lg:top-32 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100%-2rem)] px-3.5 py-2 rounded-xl bg-amber-950/95 border border-amber-400/70 text-amber-100 text-xs font-semibold shadow-2xl text-center pointer-events-none'
        : 'absolute top-28 lg:top-32 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100%-2rem)] px-3.5 py-2 rounded-xl bg-emerald-950/95 border border-emerald-400/70 text-emerald-100 text-xs font-semibold shadow-2xl text-center pointer-events-none';
    toastEl.textContent = message;
    toastTimer = window.setTimeout(() => {
      toastEl.classList.add('hidden');
    }, 3600);
  }

  function showArrival(destinationName: string): void {
    arrivalTitle.textContent = `¡Has llegado a ${destinationName}!`;
    arrivalCard.classList.remove('hidden');
    arrivalCard.classList.add('flex');
  }

  function hideArrival(): void {
    arrivalCard.classList.add('hidden');
    arrivalCard.classList.remove('flex');
  }

  btnMute.addEventListener('click', () => callbacks.onToggleMute());
  btnRepeat.addEventListener('click', () => callbacks.onRepeat());
  btnCenter.addEventListener('click', () => callbacks.onCenter());
  btnExit.addEventListener('click', () => callbacks.onExit());
  btnFinish.addEventListener('click', () => callbacks.onExit());

  return {
    show,
    hide,
    setMuted,
    showToast,
    showArrival,
    hideArrival,
    getCurrentInstructionText: () => currentInstruction,
    destroy(): void {
      if (toastTimer !== null) window.clearTimeout(toastTimer);
    },
  };
}
