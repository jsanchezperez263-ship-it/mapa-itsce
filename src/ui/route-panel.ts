import { distancia, type MetricsConfig } from '../lib/graph';
import type { CampusNode, Route } from '../types/map';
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

const metros = (m: number): string => `${Math.round(m)} m`;

function paso(marca: string, texto: string, color?: string): HTMLLIElement {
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

/** Guía: solo lugares con nombre, con la distancia acumulada de cada tramo. */
function escribirGuia(
  lista: HTMLElement,
  camino: readonly string[],
  opts: RoutePanelOptions,
  originOverride?: RouteOriginOverride,
): void {
  const nodos = camino.map(opts.lookup).filter((n): n is CampusNode => n !== undefined);
  const [primero, ...resto] = nodos;
  if (!primero) return;

  let numero = 1;
  if (originOverride) {
    const objetivo = originOverride.anchorName ? `hacia ${originOverride.anchorName}` : 'hacia el acceso más cercano';
    lista.append(
      paso(
        String(numero++),
        `Desde ${originOverride.label}, camina ~${Math.max(0, Math.round(originOverride.approachMeters))} m ${objetivo}.`,
      ),
    );
    if (resto.length === 0) {
      if (primero.nombre) lista.append(paso(String(numero++), `Llegas a ${primero.nombre}.`));
      return;
    }
  } else {
    if (resto.length === 0) {
      lista.append(paso('✓', 'Ya estás en ese lugar.'));
      return;
    }
    lista.append(paso(String(numero++), `Sal de ${primero.nombre || 'punto de inicio'}.`));
  }

  let acumulado = 0;
  let anterior = primero;
  resto.forEach((n, i) => {
    acumulado += distancia(anterior, n);
    anterior = n;
    if (!n.nombre) return;
    const esFinal = i === resto.length - 1;
    lista.append(
      paso(
        String(numero++),
        `${esFinal ? 'Llegas a' : 'Pasa por'} ${n.nombre} (${metros(acumulado * opts.metrics.metersPerPixel)}).`,
      ),
    );
    acumulado = 0;
  });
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

/**
 * Sincroniza el panel de resumen (desktop/drawer) y la barra compacta móvil con las rutas activas.
 * null = sin ruta (panel oculto, ayuda visible); [] = sin camino posible.
 */
export function renderRoutePanel(
  routes: readonly Route[] | null,
  opts: RoutePanelOptions,
  originOverride?: RouteOriginOverride,
  activeIndex = 0,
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

  if (!routes) {
    mobileBar.classList.add('hidden');
    mobileBar.classList.remove('flex');
    selectorDesktop.replaceChildren();
    selectorMobile.replaceChildren();
    return;
  }

  const safeIdx = activeIndex >= 0 && activeIndex < routes.length ? activeIndex : 0;
  const selected = routes[safeIdx] ?? routes[0];
  const approachMeters = originOverride ? originOverride.approachMeters : 0;
  const totalMeters = (selected?.metrics.meters ?? 0) + approachMeters;
  const totalMinutes = selected ? Math.max(1, Math.round(totalMeters / opts.metrics.walkingSpeedMps / 60)) : 0;
  const distanciaTxt = metros(totalMeters);

  byId('txtDistance').textContent = distanciaTxt;
  byId('badgeDist').textContent = distanciaTxt;
  byId('txtTime').textContent = `${totalMinutes} min`;
  byId('mobileRouteDist').textContent = distanciaTxt;
  byId('mobileRouteTime').textContent = `${totalMinutes} min`;

  const hasValidRoute = selected !== undefined;
  mobileBar.classList.toggle('hidden', !hasValidRoute);
  mobileBar.classList.toggle('flex', hasValidRoute);

  renderSelectorButtons(selectorDesktop, routes, safeIdx, approachMeters, opts.onSelectRoute);
  renderSelectorButtons(selectorMobile, routes, safeIdx, approachMeters, opts.onSelectRoute);

  if (!selected) {
    lista.append(paso('!', 'No hay camino entre esos puntos.'));
    return;
  }

  escribirGuia(lista, selected.camino, opts, originOverride);

  const optima = routes[0];
  if (optima && routes.length > 1) {
    routes.forEach((r, i) => {
      if (i === safeIdx) return;
      const diff = r.metrics.meters - optima.metrics.meters;
      const altTotalMeters = r.metrics.meters + approachMeters;
      const altTotalMinutes = Math.max(1, Math.round(altTotalMeters / opts.metrics.walkingSpeedMps / 60));
      const color = i === 0 ? '#69f916' : opts.alternativeColors[(i - 1) % opts.alternativeColors.length];
      const tag = i === 0 ? 'Ruta óptima' : `Alternativa ${i}`;
      const diffText = diff > 0.5 ? ` (+${metros(diff)})` : '';
      lista.append(paso('≈', `${tag}: ${metros(altTotalMeters)} · ${altTotalMinutes} min${diffText}.`, color));
    });
  }
}
