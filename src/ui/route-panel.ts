import type { MetricsConfig } from '../lib/graph';
import type { CampusNode, ManeuverType, NavigationProgress, NavigationStep, Route } from '../types/map';
import { byId } from './dom';

export interface RoutePanelOptions {
  readonly lookup: (id: string) => CampusNode | undefined;
  readonly metrics: MetricsConfig;
  readonly alternativeColors: readonly string[];
  readonly onSelectRoute?: (index: number) => void;
}

export interface RouteOriginOverride {
  readonly label: string;
  readonly approachMeters: number;
  readonly anchorName?: string;
}

export interface NavigationRenderData {
  readonly steps: readonly NavigationStep[];
  readonly progress: NavigationProgress | null;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const metros = (m: number): string => `${Math.max(0, Math.round(m))} m`;

function createManeuverIcon(maneuver: ManeuverType): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.25');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'w-3.5 h-3.5');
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

function pasoTexto(marca: string, texto: string, color?: string): HTMLLIElement {
  const fila = document.createElement('li');
  fila.className = 'flex gap-2 items-start';
  const globo = document.createElement('span');
  globo.className =
    'w-5 h-5 shrink-0 rounded-full bg-azul-claro/20 text-azul-claro text-[10px] font-bold flex items-center justify-center';
  if (color) {
    globo.style.backgroundColor = color;
    globo.style.color = '#ffffff';
  }
  globo.textContent = marca;
  const contenido = document.createElement('span');
  contenido.textContent = texto;
  fila.append(globo, contenido);
  return fila;
}

function renderNavigationStepItem(
  step: NavigationStep,
  progress: NavigationProgress | null,
): HTMLLIElement {
  const isTracking = progress !== null;
  const activeIdx = progress?.activeStepIndex ?? 0;
  const isActive = isTracking && step.index === activeIdx;
  const isCompleted = isTracking && step.index < activeIdx;
  const isNextCountdown =
    progress !== null && !progress.arrived && progress.nextManeuverStep?.index === step.index;

  const fila = document.createElement('li');
  if (isActive) {
    fila.className =
      'flex gap-2.5 items-start rounded-lg bg-azul/30 border border-azul-claro/70 px-2 py-1.5 text-white';
  } else if (isCompleted) {
    fila.className = 'flex gap-2.5 items-start px-2 py-1 text-slate-500 line-through';
  } else {
    fila.className = 'flex gap-2.5 items-start px-2 py-1 text-slate-200';
  }

  const iconBox = document.createElement('span');
  if (step.maneuver === 'arrive' && isActive) {
    iconBox.className =
      'w-6 h-6 shrink-0 rounded-full bg-emerald-500 text-white flex items-center justify-center';
  } else if (isActive) {
    iconBox.className =
      'w-6 h-6 shrink-0 rounded-full bg-azul-claro text-white flex items-center justify-center';
  } else if (isCompleted) {
    iconBox.className =
      'w-6 h-6 shrink-0 rounded-full bg-gris-oscuro text-slate-500 flex items-center justify-center';
  } else {
    iconBox.className =
      'w-6 h-6 shrink-0 rounded-full bg-azul-claro/20 text-azul-claro flex items-center justify-center';
  }
  iconBox.append(createManeuverIcon(step.maneuver));

  const body = document.createElement('div');
  body.className = 'min-w-0 flex-1 flex flex-col gap-0.5';

  const textEl = document.createElement('span');
  textEl.className = isActive ? 'text-xs font-semibold leading-snug' : 'text-xs leading-snug';
  textEl.textContent = step.instruction;
  body.append(textEl);

  if (isNextCountdown && progress) {
    const countdown = document.createElement('span');
    countdown.className = 'text-[10px] font-mono font-semibold text-amber-300';
    countdown.textContent = `Siguiente giro en ${metros(progress.distanceToNextManeuverMeters)}`;
    body.append(countdown);
  } else if (isActive && progress && !progress.arrived && progress.nextManeuverStep) {
    const countdown = document.createElement('span');
    countdown.className = 'text-[10px] font-mono text-sky-300';
    countdown.textContent = `Próxima maniobra en ${metros(progress.distanceToNextManeuverMeters)}`;
    body.append(countdown);
  }

  fila.append(iconBox, body);
  return fila;
}

function renderSelectorButtons(
  container: HTMLElement,
  routes: readonly Route[],
  activeIndex: number,
  approachMeters: number,
  onSelect?: (index: number) => void,
): void {
  container.replaceChildren();
  const show = routes.length > 1;
  container.classList.toggle('hidden', !show);
  container.classList.toggle('flex', show);
  if (!show) return;

  routes.forEach((route, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isActive = i === activeIndex;
    btn.className = isActive
      ? 'px-2.5 py-1 rounded-lg bg-azul text-white border border-azul-claro text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap'
      : 'px-2.5 py-1 rounded-lg bg-gris-oscuro/90 hover:bg-gris text-gris-claro hover:text-white border border-gris/50 text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap';
    const label = i === 0 ? 'Óptima' : `Alt ${i}`;
    btn.textContent = `${label} · ${metros(route.metrics.meters + approachMeters)}`;
    btn.setAttribute('aria-pressed', String(isActive));
    btn.addEventListener('click', () => onSelect?.(i));
    container.append(btn);
  });
}

function updateMobileNextInstruction(
  navigation: NavigationRenderData | undefined,
  originOverride: RouteOriginOverride | undefined,
): void {
  const el = byId('mobileNextInstruction');
  const progress = navigation?.progress ?? null;
  const steps = navigation?.steps ?? [];

  let text = '';
  if (progress?.arrived) {
    text = progress.activeStep.instruction;
  } else if (progress && progress.nextManeuverStep) {
    text = `En ${metros(progress.distanceToNextManeuverMeters)}: ${progress.nextManeuverStep.instruction}`;
  } else if (progress) {
    text = progress.activeStep.instruction;
  } else if (steps.length > 0) {
    const firstHint = steps[1] ?? steps[0];
    if (firstHint) text = firstHint.instruction;
  } else if (originOverride) {
    const target = originOverride.anchorName ? `hacia ${originOverride.anchorName}` : 'al acceso más cercano';
    text = `Camina ~${metros(originOverride.approachMeters)} ${target}`;
  }

  el.textContent = text;
  el.classList.toggle('hidden', text.length === 0);
}

/**
 * Sincroniza el panel de resumen (desktop/drawer) y la barra compacta móvil con las rutas activas
 * y los pasos dinámicos Turn-by-Turn.
 */
export function renderRoutePanel(
  routes: readonly Route[] | null,
  opts: RoutePanelOptions,
  originOverride?: RouteOriginOverride,
  activeIndex = 0,
  navigation?: NavigationRenderData,
): void {
  const panel = byId('summaryPanel');
  const mobileBar = byId('mobileRouteBar');
  const visible = routes !== null;
  panel.classList.toggle('hidden', !visible);
  panel.classList.toggle('flex', visible);
  byId('tarjetaAyuda').classList.toggle('hidden', visible);

  const lista = byId('instructionsList');
  lista.replaceChildren();

  const selectorDesktop = byId('routeSelectorBar');
  const selectorMobile = byId('mobileRouteChoices');
  const mobileNext = byId('mobileNextInstruction');

  if (!routes) {
    mobileBar.classList.add('hidden');
    mobileBar.classList.remove('flex');
    mobileNext.textContent = '';
    mobileNext.classList.add('hidden');
    selectorDesktop.replaceChildren();
    selectorMobile.replaceChildren();
    return;
  }

  const safeIdx = activeIndex >= 0 && activeIndex < routes.length ? activeIndex : 0;
  const selected = routes[safeIdx] ?? routes[0];
  const progress = navigation?.progress ?? null;
  const approachMeters = originOverride ? originOverride.approachMeters : 0;

  const totalMeters = progress
    ? progress.remainingDistanceMeters
    : (selected?.metrics.meters ?? 0) + approachMeters;
  const totalMinutes = progress
    ? progress.remainingMinutes
    : selected
      ? Math.max(1, Math.round(totalMeters / opts.metrics.walkingSpeedMps / 60))
      : 0;
  const distanciaTxt = metros(totalMeters);

  byId('txtDistance').textContent = distanciaTxt;
  byId('badgeDist').textContent = distanciaTxt;
  byId('txtTime').textContent = `${totalMinutes} min`;
  byId('mobileRouteDist').textContent = distanciaTxt;
  byId('mobileRouteTime').textContent = `${totalMinutes} min`;

  const hasValidRoute = selected !== undefined;
  mobileBar.classList.toggle('hidden', !hasValidRoute);
  mobileBar.classList.toggle('flex', hasValidRoute);

  renderSelectorButtons(selectorDesktop, routes, safeIdx, progress ? 0 : approachMeters, opts.onSelectRoute);
  renderSelectorButtons(selectorMobile, routes, safeIdx, progress ? 0 : approachMeters, opts.onSelectRoute);

  if (!selected) {
    mobileNext.textContent = '';
    mobileNext.classList.add('hidden');
    lista.append(pasoTexto('!', 'No hay camino entre esos puntos.'));
    return;
  }

  if (originOverride && originOverride.approachMeters >= 5 && (!progress || progress.activeStepIndex === 0)) {
    const target = originOverride.anchorName ? `hacia ${originOverride.anchorName}` : 'hacia el acceso más cercano';
    lista.append(
      pasoTexto('•', `Desde ${originOverride.label}, camina ~${metros(originOverride.approachMeters)} ${target}.`),
    );
  }

  const steps = navigation?.steps ?? [];
  for (const step of steps) {
    lista.append(renderNavigationStepItem(step, progress));
  }

  updateMobileNextInstruction(navigation, originOverride);

  const optima = routes[0];
  if (optima && routes.length > 1) {
    routes.forEach((r, i) => {
      if (i === safeIdx) return;
      const diff = r.metrics.meters - optima.metrics.meters;
      const altTotalMeters = r.metrics.meters + (progress ? 0 : approachMeters);
      const altTotalMinutes = Math.max(1, Math.round(altTotalMeters / opts.metrics.walkingSpeedMps / 60));
      const color = i === 0 ? '#69f916' : opts.alternativeColors[(i - 1) % opts.alternativeColors.length];
      const tag = i === 0 ? 'Ruta óptima' : `Alternativa ${i}`;
      const diffText = diff > 0.5 ? ` (+${metros(diff)})` : '';
      lista.append(pasoTexto('≈', `${tag}: ${metros(altTotalMeters)} · ${altTotalMinutes} min${diffText}.`, color));
    });
  }
}
