/**
 * Orquestador: conecta controles del DOM ↔ SearchBar ↔ BuildingDrawer ↔ ViewportController ↔ MapRenderer ↔ rutas ↔ CampusRepository ↔ GpsTracker.
 */
import './style.css';
import {
  ALTERNATIVE_ROUTES_K,
  HIT_RADIUS_MOUSE_PX,
  HIT_RADIUS_TOUCH_PX,
  MAX_ZOOM,
  ROUTE_COLORS,
  WALKING_SPEED_MPS,
} from './config';
import { MapRenderer } from './engine/map-renderer';
import { ViewportController } from './engine/viewport-controller';
import { buildCampusUrl, resolveActiveCampusSlug } from './lib/campus-resolver';
import { findNearestGraphAnchor } from './lib/geo-transform';
import { buildIndex, planRoutes, type GraphIndex } from './lib/graph';
import { createSearchIndex, type CampusSearchIndex } from './lib/search-index';
import { buildTurnByTurnSteps, roundDisplayMeters } from './lib/turn-by-turn';
import { CampusRepository } from './services/campus-repository';
import { GpsTracker, type GpsTrackerSnapshot } from './services/gps-tracker';
import { NavigationSession } from './services/navigation-session';
import { registerPwaServiceWorker } from './services/pwa';
import { VoiceNavigator } from './services/voice-navigator';
import type { BuildingProfile, CampusConfig, CampusDataSource, CampusDataset, CampusNode, GraphAnchor, Route } from './types/map';
import { createAdminPanel, type AdminPickKind, type GraphToolMode } from './ui/admin-panel';
import { createAiAssistantModal } from './ui/ai-assistant-modal';
import { createBuildingDrawer } from './ui/building-drawer';
import { byId } from './ui/dom';
import { createNavigationBanner } from './ui/navigation-banner';
import { renderRoutePanel, type RouteOriginOverride, type RoutePanelOptions } from './ui/route-panel';
import { initScreens, showError } from './ui/screens';
import { createSearchBar } from './ui/search-bar';

const GPS_ORIGIN_VALUE = '__gps__';
const SIM_DEFAULT_X = 915;
const SIM_DEFAULT_Y = 815;

/* ---------- Datos activos (arranque inmediato con dataset base + hidratación híbrida) ---------- */
const activeCampusSlug = resolveActiveCampusSlug();
let dataset: CampusDataset = CampusRepository.buildLocalDataset();
const METRICS: { metersPerPixel: number; walkingSpeedMps: number } = {
  metersPerPixel: dataset.campus.metersPerPixel,
  walkingSpeedMps: WALKING_SPEED_MPS,
};
let index: GraphIndex = buildIndex(dataset.graph);
let buildings: CampusNode[] = dataset.graph.nodes.filter((n) => n.tipo === 'edificio');
let profilesByNode = new Map<string, BuildingProfile>(dataset.profiles.map((p) => [p.nodeId, p]));
let searchIndex: CampusSearchIndex = createSearchIndex(dataset);

const lookup = (id: string): CampusNode | undefined => index.byId.get(id);

/* ---------- DOM ---------- */
const ui = {
  canvas: byId('mapCanvas', HTMLCanvasElement),
  start: byId('startNode', HTMLSelectElement),
  end: byId('endNode', HTMLSelectElement),
  chkAlternatives: byId('chkAlternativas', HTMLInputElement),
  chkNames: byId('chkNombres', HTMLInputElement),
  tooltip: byId('mapTooltip'),
  tooltipTitle: byId('tooltipTitle'),
  tooltipSub: byId('tooltipSub'),
  coordBox: byId('coordBox'),
  headerTitleShort: byId('headerTitleShort'),
  headerTitleLong: byId('headerTitleLong'),
  campusSwitcher: byId('campusSwitcher', HTMLSelectElement),
  sourceDot: byId('dataSourceDot'),
  sourceText: byId('dataSourceText'),
  btnMyLocation: byId('btnMiUbicacion', HTMLButtonElement),
  btnMyLocationLabel: byId('btnMiUbicacionLabel'),
  gpsBanner: byId('gpsStatusBanner'),
  gpsStatusText: byId('gpsStatusText'),
  btnSimulateGps: byId('btnSimularGps', HTMLButtonElement),
  btnStopGps: byId('btnDetenerGps', HTMLButtonElement),
  plannerPanel: byId('plannerPanel'),
  plannerBackdrop: byId('plannerBackdrop'),
  btnTogglePlanner: byId('btnTogglePlanner', HTMLButtonElement),
  btnClosePlanner: byId('btnClosePlanner', HTMLButtonElement),
  btnMobileSteps: byId('btnMobileSteps', HTMLButtonElement),
  btnMobileClearRoute: byId('btnMobileClearRoute', HTMLButtonElement),
  adminPickBanner: byId('adminPickBanner'),
  adminPickText: byId('adminPickText'),
  btnCancelMapPick: byId('btnCancelMapPick', HTMLButtonElement),
};

const SOURCE_UI: Readonly<Record<CampusDataSource, { readonly label: string; readonly dotClass: string }>> = {
  supabase: { label: 'En línea', dotClass: 'bg-emerald-400' },
  cache: { label: 'Caché local', dotClass: 'bg-amber-400' },
  local: { label: 'Modo base', dotClass: 'bg-gris-claro' },
};

function updateSourceBadge(source: CampusDataSource): void {
  const { label, dotClass } = SOURCE_UI[source];
  ui.sourceText.textContent = label;
  ui.sourceDot.className = `w-1.5 h-1.5 rounded-full ${dotClass}`;
}

/* ---------- Panel móvil de rutas (Bottom Sheet colapsable en < 1024px) ---------- */
let plannerOpen = false;
function setPlannerOpen(open: boolean): void {
  plannerOpen = open;
  ui.plannerPanel.classList.toggle('translate-y-full', !open);
  ui.plannerPanel.classList.toggle('opacity-0', !open);
  ui.plannerPanel.classList.toggle('pointer-events-none', !open);
  ui.plannerBackdrop.classList.toggle('hidden', !open);
  ui.btnTogglePlanner.setAttribute('aria-expanded', String(open));
}

/* ---------- Motor ---------- */
const viewport = new ViewportController(ui.canvas, {
  worldWidth: dataset.campus.boundsWidth,
  worldHeight: dataset.campus.boundsHeight,
  maxZoom: MAX_ZOOM,
  resolveNode: lookup,
});
const renderer = new MapRenderer(ui.canvas, viewport, { index, markers: buildings, edges: dataset.graph.edges });

/* ---------- Estado de ruta (fuente única de verdad para selects, canvas y panel) ---------- */
interface RouteState {
  readonly origin: string | null;
  readonly destination: string | null;
  /** null = sin calcular */
  readonly routes: readonly Route[] | null;
  readonly activeRouteIndex: number;
  readonly resolvedOriginId: string | null;
  readonly originOverride?: RouteOriginOverride;
}
let routeState: RouteState = {
  origin: null,
  destination: null,
  routes: null,
  activeRouteIndex: 0,
  resolvedOriginId: null,
};

const panelOpts: RoutePanelOptions = {
  lookup,
  metrics: METRICS,
  alternativeColors: ROUTE_COLORS.alternatives,
  onSelectRoute: (selectedIdx) => {
    if (!routeState.routes || selectedIdx < 0 || selectedIdx >= routeState.routes.length) return;
    const nextState: RouteState = { ...routeState, activeRouteIndex: selectedIdx };
    syncNavigationForRoute(nextState, false);
    commit(nextState);
    if (gpsSnapshot?.fix?.isInsideCampus) {
      navigationSession.updatePosition({ x: gpsSnapshot.fix.x, y: gpsSnapshot.fix.y });
    }
  },
};

/* ---------- Estado GPS, Voz y Navegación Turn-by-Turn ---------- */
let gpsAnchor: GraphAnchor | null = null;
let gpsSnapshot: GpsTrackerSnapshot;
let autoFocusOnNextFix = false;
const preWarnedSteps = new Set<number>();

const voice = new VoiceNavigator((muted) => {
  navBanner.setMuted(muted);
});

const navBanner = createNavigationBanner({
  onToggleMute: () => {
    voice.toggleMuted();
  },
  onRepeat: () => {
    voice.unlock();
    const text = navBanner.getCurrentInstructionText();
    if (text) {
      voice.speak(text, { priority: 'high', force: true });
    }
  },
  onCenter: () => {
    if (gpsSnapshot.fix?.isInsideCampus) {
      viewport.focusOnPoint(gpsSnapshot.fix.x, gpsSnapshot.fix.y);
      return;
    }
    const activeRoute = routeState.routes?.[routeState.activeRouteIndex] ?? routeState.routes?.[0];
    if (activeRoute) {
      const pts = activeRoute.camino.map(lookup).filter((n): n is CampusNode => n !== undefined);
      viewport.fitBounds(pts);
    }
  },
  onExit: () => {
    reset();
  },
});
navBanner.setMuted(voice.isMuted());

function syncBannerForState(state: RouteState): void {
  const activeRoute = state.routes?.[state.activeRouteIndex] ?? state.routes?.[0];
  if (!activeRoute || !state.destination) {
    navBanner.hide();
    return;
  }
  const destName = lookup(state.destination)?.nombre || 'tu destino';
  const totalMeters = activeRoute.metrics.meters + (state.originOverride?.approachMeters ?? 0);
  navBanner.show({
    destinationName: destName,
    totalMeters,
    steps: navigationSession.getSteps(),
    progress: navigationSession.getProgress(),
  });
}

const navigationSession = new NavigationSession({
  metersPerPixel: METRICS.metersPerPixel,
  walkingSpeedMps: WALKING_SPEED_MPS,
  callbacks: {
    onProgress: (progress) => {
      renderer.update({ navigationProgress: progress });
      renderRoutePanel(routeState.routes, panelOpts, routeState.originOverride, routeState.activeRouteIndex, {
        steps: navigationSession.getSteps(),
        progress,
      });
      syncBannerForState(routeState);

      // Pre-aviso de giro (<= 18 m antes de la maniobra si el tramo previo superaba 25 m)
      if (!progress.arrived && progress.nextManeuverStep) {
        const next = progress.nextManeuverStep;
        const legLength = Math.max(
          progress.activeStep.distanceMeters,
          next.cumulativeDistanceMeters - progress.activeStep.cumulativeDistanceMeters,
        );
        if (
          next.maneuver !== 'arrive' &&
          next.maneuver !== 'straight' &&
          !preWarnedSteps.has(next.index) &&
          legLength > 25 &&
          progress.distanceToNextManeuverMeters <= 18 &&
          progress.distanceToNextManeuverMeters >= 8
        ) {
          preWarnedSteps.add(next.index);
          voice.speak(
            `En ${Math.round(progress.distanceToNextManeuverMeters)} metros, ${next.instruction}`,
            {
              priority: 'high',
              vibratePattern: [50],
              dedupeKey: `pre:${next.index}`,
            },
          );
        }
      }
    },
    onStepChange: (step) => {
      if (step.maneuver === 'depart' || step.maneuver === 'arrive') return;
      voice.speak(step.instruction, {
        priority: 'high',
        vibratePattern: [70],
        dedupeKey: `step:${step.index}`,
      });
    },
    onArrive: (destinationNode) => {
      const destName = destinationNode.nombre || 'tu destino';
      voice.speak(`Has llegado a tu destino: ${destName}`, {
        priority: 'high',
        vibratePattern: [120, 80, 180],
        dedupeKey: `arrive:${destinationNode.id}`,
      });
      navBanner.showArrival(destName);
    },
    onOffRoute: () => {
      voice.speak('Te desviaste de la ruta. Recalculando trayecto', {
        priority: 'high',
        vibratePattern: [90, 60, 90],
        dedupeKey: `offroute:${Math.floor(Date.now() / 5000)}`,
      });
      navBanner.showToast('Te desviaste de la ruta · Recalculando trayecto…', 'warning');
      if (routeState.destination && gpsAnchor && lookup(routeState.destination)) {
        computeRoutes(GPS_ORIGIN_VALUE, routeState.destination, {
          fitCamera: false,
          closePlanner: false,
          preserveCooldown: true,
          announceStart: false,
        });
      }
    },
  },
});

function syncNavigationForRoute(state: RouteState, preserveCooldown: boolean): void {
  preWarnedSteps.clear();
  const activeRoute = state.routes?.[state.activeRouteIndex] ?? state.routes?.[0];
  if (!activeRoute) {
    navigationSession.clear();
    return;
  }
  const pathNodes = activeRoute.camino.map(lookup).filter((n): n is CampusNode => n !== undefined);
  const steps = buildTurnByTurnSteps(pathNodes, METRICS.metersPerPixel, buildings);
  navigationSession.setRoute(pathNodes, steps, preserveCooldown);
}

function syncGpsOriginOption(available: boolean): void {
  const existing = ui.start.querySelector<HTMLOptionElement>(`option[value="${GPS_ORIGIN_VALUE}"]`);
  if (available && !existing) {
    const opt = new Option('Mi ubicación actual (GPS)', GPS_ORIGIN_VALUE);
    ui.start.add(opt, 1);
  } else if (!available && existing) {
    existing.remove();
  }
}

function orderedRoutesForCanvas(routes: readonly Route[] | null, activeIndex: number): readonly Route[] {
  if (!routes || routes.length <= 1 || activeIndex <= 0 || activeIndex >= routes.length) {
    return routes ?? [];
  }
  const active = routes[activeIndex];
  if (!active) return routes;
  return [active, ...routes.filter((_, i) => i !== activeIndex)];
}

function commit(next: RouteState): void {
  routeState = next;
  syncGpsOriginOption(gpsAnchor !== null);
  ui.start.value = next.origin ?? '';
  ui.end.value = next.destination ?? '';
  const hasRoute = next.routes !== null && next.routes.length > 0;
  if (!hasRoute) navigationSession.clear();
  const progress = hasRoute ? navigationSession.getProgress() : null;
  renderer.update({
    routes: orderedRoutesForCanvas(next.routes, next.activeRouteIndex),
    originId: next.resolvedOriginId ?? next.origin,
    destinationId: next.destination,
    navigationProgress: progress,
  });
  renderRoutePanel(
    next.routes,
    panelOpts,
    next.originOverride,
    next.activeRouteIndex,
    hasRoute ? { steps: navigationSession.getSteps(), progress } : undefined,
  );
  syncBannerForState(next);
}

function computeRoutes(
  origin: string,
  destination: string,
  options: {
    readonly fitCamera?: boolean;
    readonly closePlanner?: boolean;
    readonly preserveCooldown?: boolean;
    readonly announceStart?: boolean;
  } = {},
): void {
  const { fitCamera = true, closePlanner = true, preserveCooldown = false, announceStart = true } = options;
  const isGpsOrigin = origin === GPS_ORIGIN_VALUE;
  const startNodeId = isGpsOrigin ? (gpsAnchor?.routingNodeId ?? null) : origin;
  if (!startNodeId) {
    flashInvalid(ui.start);
    return;
  }

  if (announceStart) {
    voice.unlock();
  }

  const k = ui.chkAlternatives.checked ? ALTERNATIVE_ROUTES_K : 1;
  const routes = planRoutes(index, startNodeId, destination, { k, metrics: METRICS });
  const originOverride: RouteOriginOverride | undefined =
    isGpsOrigin && gpsAnchor && gpsSnapshot.fix
      ? {
          label: gpsSnapshot.fix.simulated ? 'tu ubicación simulada' : 'tu ubicación actual',
          approachMeters: gpsAnchor.routingDistanceMeters,
          anchorName: lookup(startNodeId)?.nombre || undefined,
        }
      : undefined;

  const nextState: RouteState = {
    origin,
    destination,
    routes,
    activeRouteIndex: 0,
    resolvedOriginId: startNodeId,
    originOverride,
  };
  syncNavigationForRoute(nextState, preserveCooldown);
  commit(nextState);
  if (gpsSnapshot?.fix?.isInsideCampus) {
    navigationSession.updatePosition({ x: gpsSnapshot.fix.x, y: gpsSnapshot.fix.y });
  }

  const primaryRoute = routes[0];
  if (announceStart && primaryRoute) {
    const destName = lookup(destination)?.nombre || 'tu destino';
    const totalM = roundDisplayMeters(primaryRoute.metrics.meters + (originOverride?.approachMeters ?? 0));
    const steps = navigationSession.getSteps();
    const firstInstruction = steps[1]?.instruction ?? steps[0]?.instruction ?? '';
    voice.resetDedupe();
    voice.speak(
      `Iniciando ruta hacia ${destName}. Distancia total ${totalM} metros. ${firstInstruction}`,
      {
        priority: 'high',
        vibratePattern: [60],
        dedupeKey: `start:${startNodeId}>${destination}`,
      },
    );
    navBanner.hideArrival();
    navBanner.showToast(`Navegación iniciada hacia ${destName}`, 'info');
  }

  if (fitCamera) {
    const puntos: Array<{ x: number; y: number }> = routes
      .flatMap((r) => r.camino)
      .map(lookup)
      .filter((n): n is CampusNode => n !== undefined);
    if (isGpsOrigin && gpsSnapshot.fix) puntos.push({ x: gpsSnapshot.fix.x, y: gpsSnapshot.fix.y });
    viewport.fitBounds(puntos);
  }
  if (closePlanner) setPlannerOpen(false);
}

function flashInvalid(el: HTMLSelectElement): void {
  el.classList.add('border-rose-500');
  setTimeout(() => el.classList.remove('border-rose-500'), 1500);
}

function onCalculate(): void {
  const { origin, destination } = routeState;
  if (!origin) flashInvalid(ui.start);
  if (!destination) flashInvalid(ui.end);
  if (origin && destination) computeRoutes(origin, destination);
}

function reset(): void {
  voice.cancel();
  preWarnedSteps.clear();
  navBanner.hide();
  commit({ origin: null, destination: null, routes: null, activeRouteIndex: 0, resolvedOriginId: null });
  buildingDrawer.close();
  searchBar.clear();
  viewport.fitToWorld();
}

/* ---------- Drawer de Ficha Técnica del Edificio ---------- */
function openBuildingSheet(
  nodeId: string,
  highlight?: { readonly officeId?: string; readonly tramite?: string },
): void {
  const node = lookup(nodeId);
  if (!node || node.tipo !== 'edificio') return;
  setPlannerOpen(false);
  renderer.update({ selectedId: node.id });
  buildingDrawer.open({
    node,
    profile: profilesByNode.get(node.id) ?? null,
    offices: dataset.offices,
    highlightedOfficeId: highlight?.officeId,
    highlightedTramite: highlight?.tramite,
  });
}

const buildingDrawer = createBuildingDrawer({
  onRouteTo: (nodeId) => {
    buildingDrawer.close();
    // 1) Si el GPS está activo dentro del campus, rutear automáticamente desde la ubicación del usuario
    if (gpsAnchor !== null) {
      computeRoutes(GPS_ORIGIN_VALUE, nodeId);
      return;
    }
    // 2) Si ya hay un origen distinto seleccionado, trazar inmediatamente
    if (routeState.origin && routeState.origin !== nodeId) {
      computeRoutes(routeState.origin, nodeId);
      return;
    }
    // 3) En caso contrario, fijar destino y pedir punto de partida
    commit({
      origin: routeState.origin === nodeId ? null : routeState.origin,
      destination: nodeId,
      routes: null,
      activeRouteIndex: 0,
      resolvedOriginId: null,
    });
    setPlannerOpen(true);
    flashInvalid(ui.start);
    ui.start.focus();
  },
  onStartFrom: (nodeId) => {
    buildingDrawer.close();
    if (routeState.destination && routeState.destination !== nodeId) {
      computeRoutes(nodeId, routeState.destination);
      return;
    }
    commit({
      origin: nodeId,
      destination: routeState.destination === nodeId ? null : routeState.destination,
      routes: null,
      activeRouteIndex: 0,
      resolvedOriginId: null,
    });
  },
  onClose: () => {
    renderer.update({ selectedId: null });
  },
});

/* ---------- Buscador Flotante + Accesos Rápidos ---------- */
  const mapScreen = byId('pantallaMapa');
  const searchBar = createSearchBar(searchIndex, {
  onSelectResult: (result) => {
    viewport.focusOnNode(result.nodeId, { zoom: 4 });
    openBuildingSheet(result.nodeId, {
      officeId: result.officeId,
      tramite: result.highlightedTramite,
    });
  },
  onSelectChip: (chip) => {
    viewport.focusOnNode(chip.nodeId, { zoom: 4 });
    openBuildingSheet(chip.nodeId, { officeId: chip.officeId });
  },
  onFocusChange: (active) => {
    mapScreen.classList.toggle('search-focus-mobile', active);
  },
});

/* ---------- Guía IA Conversacional ---------- */
const aiModal = createAiAssistantModal({
  getDataset: () => dataset,
  onSpeak: (text) => {
    voice.unlock();
    voice.speak(text, { priority: 'high', force: true });
  },
  onRouteToNode: (nodeId) => {
    viewport.focusOnNode(nodeId, { zoom: 4 });
    if (gpsAnchor !== null) {
      computeRoutes(GPS_ORIGIN_VALUE, nodeId);
      return;
    }
    if (routeState.origin && routeState.origin !== nodeId) {
      computeRoutes(routeState.origin, nodeId);
      return;
    }
    commit({
      origin: routeState.origin === nodeId ? null : routeState.origin,
      destination: nodeId,
      routes: null,
      activeRouteIndex: 0,
      resolvedOriginId: null,
    });
    setPlannerOpen(true);
    flashInvalid(ui.start);
    ui.start.focus();
  },
});

byId('btnOpenAiGuide').addEventListener('click', () => {
  buildingDrawer.close();
  setPlannerOpen(false);
  aiModal.open();
});

/* ---------- Panel Administrativo (Supabase Auth + captura en mapa) ---------- */
let pendingMapPick: AdminPickKind | null = null;
let activeGraphToolMode: GraphToolMode = 'none';

function showPickBanner(promptLabel: string): void {
  ui.adminPickText.textContent = promptLabel;
  ui.adminPickBanner.classList.remove('hidden');
  ui.adminPickBanner.classList.add('flex');
}

function hidePickBanner(): void {
  ui.adminPickBanner.classList.add('hidden');
  ui.adminPickBanner.classList.remove('flex');
}

function startMapPick(kind: AdminPickKind, promptLabel: string): void {
  pendingMapPick = kind;
  buildingDrawer.close();
  setPlannerOpen(false);
  showPickBanner(promptLabel);
}

function cancelMapPick(): void {
  if (pendingMapPick !== null) {
    pendingMapPick = null;
    hidePickBanner();
    adminPanel.open();
    return;
  }
  if (activeGraphToolMode !== 'none') {
    adminPanel.cancelGraphTool();
  }
}

const adminPanel = createAdminPanel(dataset, {
  onDataMutated: async () => {
    const { data, source } = await CampusRepository.loadCampusData(dataset.campus.slug);
    applyDataset(data, source);
  },
  onRequestMapPick: (kind, promptLabel) => startMapPick(kind, promptLabel),
  onFocusNode: (nodeId) => {
    viewport.focusOnNode(nodeId, { zoom: 4 });
  },
  onViewOnMap: (nodeId) => {
    viewport.focusOnNode(nodeId, { zoom: 4 });
    renderer.update({ selectedId: nodeId });
  },
  onCanvasOverlayChange: (overlay) => {
    activeGraphToolMode = overlay.graphToolMode;
    renderer.update({
      adminGpsPoints: overlay.gpsPoints,
      adminFocusNodeId: overlay.focusNodeId,
      adminNetworkEdit: overlay.networkEdit,
      adminConnectFromId: overlay.connectFromNodeId,
      adminPendingDeleteNodeId: overlay.pendingDeleteNodeId,
      adminPendingDeleteEdgeKey: overlay.pendingDeleteEdgeKey,
    });
    if (pendingMapPick === null) {
      if (overlay.graphToolMode !== 'none' && overlay.graphToolBanner) {
        showPickBanner(overlay.graphToolBanner);
      } else {
        hidePickBanner();
      }
    }
  },
  onClose: () => {
    pendingMapPick = null;
    activeGraphToolMode = 'none';
    hidePickBanner();
    renderer.update({
      adminGpsPoints: [],
      adminFocusNodeId: null,
      adminNetworkEdit: false,
      adminConnectFromId: null,
      adminPendingDeleteNodeId: null,
      adminPendingDeleteEdgeKey: null,
    });
    if (location.hash === '#admin') location.hash = '#mapa';
  },
});

/* ---------- GPS Tracker ---------- */
function updateGpsUi(snapshot: GpsTrackerSnapshot): void {
  const canSim = tracker.canSimulate();
  const baseBtn =
    'flex items-center gap-2 px-3.5 py-2.5 border rounded-xl text-xs font-semibold text-white shadow-xl cursor-pointer transition-colors';

  let btnTone = 'bg-black/85 hover:bg-azul border-gris/60';
  let btnLabel = 'Mi ubicación';
  let bannerText = '';

  switch (snapshot.status) {
    case 'idle':
      break;
    case 'searching':
      btnTone = 'bg-azul/90 border-azul-claro animate-pulse';
      btnLabel = 'Buscando GPS…';
      bannerText = 'Buscando señal GPS…';
      break;
    case 'active': {
      btnTone = 'bg-azul hover:bg-azul-claro border-sky-400/70';
      btnLabel = snapshot.fix?.simulated ? 'Ubicación (Sim.)' : 'Centrar en mí';
      const acc =
        snapshot.fix?.accuracyMeters !== undefined ? `±${Math.round(snapshot.fix.accuracyMeters)} m` : '';
      const anchorName = gpsAnchor ? lookup(gpsAnchor.nearestNodeId)?.nombre : '';
      const cerca = anchorName ? ` · Cerca de ${anchorName}` : '';
      bannerText = `${snapshot.fix?.simulated ? 'GPS simulado' : 'GPS activo'} ${acc}${cerca}`.trim();
      break;
    }
    case 'outside':
      btnTone = 'bg-amber-900/90 hover:bg-amber-800 border-amber-500/70';
      btnLabel = 'Fuera del campus';
      bannerText = 'Tu ubicación está fuera de los límites del campus';
      break;
    case 'uncalibrated':
      btnTone = 'bg-gris-oscuro hover:bg-gris border-amber-500/60';
      btnLabel = 'GPS sin calibrar';
      bannerText = snapshot.error?.message ?? 'GPS aún sin puntos de calibración activos.';
      break;
    case 'error':
      btnTone = 'bg-rose-950/90 hover:bg-rose-900 border-rose-500/70';
      btnLabel = 'Error GPS';
      bannerText = snapshot.error?.message ?? 'No se pudo obtener la ubicación.';
      break;
  }

  ui.btnMyLocation.className = `${baseBtn} ${btnTone}`;
  ui.btnMyLocationLabel.textContent = btnLabel;

  const showBanner = bannerText !== '';
  ui.gpsBanner.classList.toggle('hidden', !showBanner);
  ui.gpsBanner.classList.toggle('flex', showBanner);
  ui.gpsStatusText.textContent = bannerText;
  ui.btnSimulateGps.classList.toggle(
    'hidden',
    !canSim || (snapshot.status !== 'uncalibrated' && snapshot.status !== 'error' && snapshot.status !== 'outside'),
  );
  ui.btnStopGps.classList.toggle('hidden', snapshot.status === 'idle');
}

const tracker = new GpsTracker({
  metersPerPixel: METRICS.metersPerPixel,
  bounds: { width: dataset.campus.boundsWidth, height: dataset.campus.boundsHeight, marginPx: 120 },
  onUpdate: (snapshot) => {
    const prevStatus = gpsSnapshot?.status;
    gpsSnapshot = snapshot;
    renderer.update({ gps: snapshot.fix });

    gpsAnchor =
      snapshot.fix && snapshot.fix.isInsideCampus
        ? findNearestGraphAnchor(snapshot.fix.x, snapshot.fix.y, dataset.graph, METRICS.metersPerPixel)
        : null;

    syncGpsOriginOption(gpsAnchor !== null);

    if (!gpsAnchor && routeState.origin === GPS_ORIGIN_VALUE) {
      commit({
        origin: null,
        destination: routeState.destination,
        routes: null,
        activeRouteIndex: 0,
        resolvedOriginId: null,
      });
    }

    if (snapshot.status === 'active' && snapshot.fix && (autoFocusOnNextFix || prevStatus === 'searching')) {
      autoFocusOnNextFix = false;
      viewport.focusOnPoint(snapshot.fix.x, snapshot.fix.y);
    }

    if (navigationSession.hasActiveRoute()) {
      if (snapshot.fix?.isInsideCampus) {
        navigationSession.updatePosition({ x: snapshot.fix.x, y: snapshot.fix.y });
      } else if (!snapshot.fix) {
        navigationSession.resetProgress();
        renderer.update({ navigationProgress: null });
        renderRoutePanel(routeState.routes, panelOpts, routeState.originOverride, routeState.activeRouteIndex, {
          steps: navigationSession.getSteps(),
          progress: null,
        });
        syncBannerForState(routeState);
      }
    }

    updateGpsUi(snapshot);
  },
});

gpsSnapshot = tracker.getSnapshot();
tracker.setCalibrationPoints(dataset.gpsCalibrationPoints);
gpsSnapshot = tracker.getSnapshot();

let currentPlanoUrl = '';

function loadMapImage(url: string): void {
  const targetUrl = url.trim();
  if (!targetUrl || targetUrl === currentPlanoUrl) return;
  currentPlanoUrl = targetUrl;
  const plano = new Image();
  plano.decoding = 'async';
  plano.onload = () => {
    if (currentPlanoUrl === targetUrl) {
      renderer.setImage(plano);
    }
  };
  plano.onerror = () => {
    if (currentPlanoUrl === targetUrl) {
      showError(`No se encontró "${targetUrl}".`);
    }
  };
  plano.src = targetUrl;
}

function syncCampusHeader(active: CampusConfig, available: readonly CampusConfig[]): void {
  ui.headerTitleShort.textContent = active.nombreCorto;
  ui.headerTitleLong.textContent = active.slug === 'itsce' ? 'MAPA TecNM Centla' : `MAPA ${active.nombreCorto}`;
  document.title = `Mapa Interactivo — ${active.nombre}`;

  ui.campusSwitcher.replaceChildren();
  if (available.length > 1) {
    for (const c of available) {
      const opt = new Option(c.nombreCorto, c.slug);
      opt.title = c.nombre;
      ui.campusSwitcher.add(opt);
    }
    ui.campusSwitcher.value = active.slug;
    ui.campusSwitcher.classList.remove('hidden');
  } else {
    ui.campusSwitcher.classList.add('hidden');
  }
}

ui.campusSwitcher.addEventListener('change', () => {
  const nextSlug = ui.campusSwitcher.value;
  if (!nextSlug || nextSlug === dataset.campus.slug) return;
  window.location.assign(buildCampusUrl(nextSlug, window.location.hash));
});

function applyDataset(nextData: CampusDataset, source: CampusDataSource): void {
  const savedOrigin = routeState.origin ?? (ui.start.value || null);
  const savedDestination = routeState.destination ?? (ui.end.value || null);

  dataset = nextData;
  METRICS.metersPerPixel = dataset.campus.metersPerPixel;
  index = buildIndex(dataset.graph);
  buildings = dataset.graph.nodes.filter((n) => n.tipo === 'edificio');
  profilesByNode = new Map(dataset.profiles.map((p) => [p.nodeId, p]));
  searchIndex = createSearchIndex(dataset);
  searchBar.setIndex(searchIndex);
  adminPanel.setDataset(dataset);

  viewport.setWorldSize(dataset.campus.boundsWidth, dataset.campus.boundsHeight);
  navigationSession.setMetersPerPixel(METRICS.metersPerPixel);
  renderer.setGraph({ index, markers: buildings, edges: dataset.graph.edges });
  tracker.setConfig({
    metersPerPixel: METRICS.metersPerPixel,
    bounds: { width: dataset.campus.boundsWidth, height: dataset.campus.boundsHeight, marginPx: 120 },
  });
  tracker.setCalibrationPoints(dataset.gpsCalibrationPoints);
  if (gpsSnapshot.fix?.isInsideCampus) {
    gpsAnchor = findNearestGraphAnchor(gpsSnapshot.fix.x, gpsSnapshot.fix.y, dataset.graph, METRICS.metersPerPixel);
  }
  syncCampusHeader(dataset.campus, dataset.availableCampuses);
  loadMapImage(dataset.campus.planoUrl);
  fillSelects();
  updateSourceBadge(source);

  const openNodeId = buildingDrawer.getOpenNodeId();
  if (openNodeId && lookup(openNodeId)) {
    openBuildingSheet(openNodeId);
  }

  const origin =
    savedOrigin === GPS_ORIGIN_VALUE
      ? gpsAnchor
        ? GPS_ORIGIN_VALUE
        : null
      : savedOrigin && lookup(savedOrigin)
        ? savedOrigin
        : null;
  const destination = savedDestination && lookup(savedDestination) ? savedDestination : null;

  if (origin && destination && origin !== destination) {
    computeRoutes(origin, destination, { fitCamera: false, closePlanner: false, announceStart: false });
  } else {
    commit({ origin, destination, routes: null, activeRouteIndex: 0, resolvedOriginId: null });
  }
}

/* ---------- Interacción con el mapa ---------- */
let hoverId: string | null = null;

function hideTooltip(): void {
  ui.tooltip.classList.add('hidden');
}

viewport.handlers = {
  onChange: () => renderer.requestRender(),
  onDragChange: (dragging) => {
    ui.canvas.style.cursor = dragging ? 'grabbing' : 'crosshair';
    if (dragging) hideTooltip();
  },
  onLeave: () => {
    hideTooltip();
    ui.coordBox.textContent = '';
    if (hoverId !== null) {
      hoverId = null;
      renderer.update({ hoverId });
    }
  },
  onHover: (clientX, clientY) => {
    const w = viewport.clientToWorld(clientX, clientY);
    ui.coordBox.textContent = `x ${Math.round(w.x)}  y ${Math.round(w.y)}`;

    const isGraphEditing = activeGraphToolMode !== 'none';
    const node = isGraphEditing
      ? renderer.findAnyNodeAtScreenPoint(clientX, clientY, HIT_RADIUS_MOUSE_PX)
      : renderer.findNodeAtScreenPoint(clientX, clientY, HIT_RADIUS_MOUSE_PX);
    const id = node?.id ?? null;
    if (id !== hoverId) {
      hoverId = id;
      renderer.update({ hoverId });
    }

    if (isGraphEditing && !node && activeGraphToolMode === 'delete') {
      const edge = renderer.findEdgeAtScreenPoint(clientX, clientY, HIT_RADIUS_MOUSE_PX);
      ui.canvas.style.cursor = edge ? 'pointer' : 'crosshair';
      if (!edge) return hideTooltip();
      const contenedor = (ui.tooltip.parentElement ?? ui.canvas).getBoundingClientRect();
      ui.tooltip.style.left = `${clientX - contenedor.left}px`;
      ui.tooltip.style.top = `${clientY - contenedor.top - 10}px`;
      ui.tooltipTitle.textContent = `Tramo (${edge.from} ↔ ${edge.to})`;
      ui.tooltipSub.textContent = 'Clic: seleccionar tramo para eliminar';
      ui.tooltip.classList.remove('hidden');
      return;
    }

    ui.canvas.style.cursor = node ? 'pointer' : 'crosshair';
    if (!node) return hideTooltip();
    const contenedor = (ui.tooltip.parentElement ?? ui.canvas).getBoundingClientRect();
    ui.tooltip.style.left = `${clientX - contenedor.left}px`;
    ui.tooltip.style.top = `${clientY - contenedor.top - 10}px`;
    ui.tooltipTitle.textContent = node.nombre || node.id;
    ui.tooltipSub.textContent = isGraphEditing
      ? node.tipo === 'cruce'
        ? 'Cruce peatonal (Graph Builder)'
        : node.codigo === 'ACC'
          ? 'Acceso peatonal (Graph Builder)'
          : 'Edificio (Graph Builder)'
      : 'Clic: ver ficha y opciones de ruta';
    ui.tooltip.classList.remove('hidden');
  },
  onTap: ({ clientX, clientY, pointerType, shiftKey }) => {
    searchBar.closeDropdown();

    if (pendingMapPick !== null) {
      const kind = pendingMapPick;
      pendingMapPick = null;
      hidePickBanner();
      const w = viewport.clientToWorld(clientX, clientY);
      adminPanel.receiveMapPick(kind, w.x, w.y);
      return;
    }

    if (activeGraphToolMode !== 'none') {
      const w = viewport.clientToWorld(clientX, clientY);
      const radio = pointerType === 'mouse' ? HIT_RADIUS_MOUSE_PX : HIT_RADIUS_TOUCH_PX;
      const node = renderer.findAnyNodeAtScreenPoint(clientX, clientY, radio, pointerType);
      const edge = node ? null : renderer.findEdgeAtScreenPoint(clientX, clientY, radio, pointerType);
      adminPanel.handleGraphCanvasTap({ x: w.x, y: w.y, node, edge });
      return;
    }

    if (shiftKey && tracker.canSimulate() && gpsSnapshot.fix?.simulated) {
      const w = viewport.clientToWorld(clientX, clientY);
      tracker.simulatePosition(w.x, w.y, 10);
      return;
    }

    const radio = pointerType === 'mouse' ? HIT_RADIUS_MOUSE_PX : HIT_RADIUS_TOUCH_PX;
    const node = renderer.findNodeAtScreenPoint(clientX, clientY, radio, pointerType);
    if (!node) {
      if (buildingDrawer.getOpenNodeId() !== null) buildingDrawer.close();
      return;
    }

    viewport.focusOnNode(node.id, { zoom: 3.5 });
    openBuildingSheet(node.id);
  },
};

/* ---------- Controles ---------- */
function fillSelects(): void {
  const ordenados = [...buildings].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  for (const menu of [ui.start, ui.end]) {
    const previo = menu.value;
    menu.length = 1;
    if (menu === ui.start) syncGpsOriginOption(gpsAnchor !== null);
    for (const n of ordenados) menu.add(new Option(n.nombre, n.id));
    if (previo === GPS_ORIGIN_VALUE && menu === ui.start && gpsAnchor !== null) menu.value = previo;
    else if (previo && lookup(previo)) menu.value = previo;
  }
}

for (const [menu, campo] of [
  [ui.start, 'origin'],
  [ui.end, 'destination'],
] as const) {
  menu.addEventListener('change', () => {
    const valor = menu.value || null;
    const nextOrigin = campo === 'origin' ? valor : routeState.origin;
    const nextDestination = campo === 'destination' ? valor : routeState.destination;

    if (nextOrigin && nextDestination && nextOrigin !== nextDestination) {
      computeRoutes(nextOrigin, nextDestination);
      return;
    }

    commit({
      ...routeState,
      [campo]: valor,
      routes: null,
      activeRouteIndex: 0,
      resolvedOriginId: null,
      originOverride: undefined,
    });
    if (valor === GPS_ORIGIN_VALUE && gpsSnapshot.fix) {
      viewport.focusOnPoint(gpsSnapshot.fix.x, gpsSnapshot.fix.y);
    } else if (valor) {
      viewport.focusOnNode(valor, { zoom: 3 });
    }
  });
}

byId('calcRouteBtn').addEventListener('click', onCalculate);
byId('resetBtn').addEventListener('click', reset);
ui.chkAlternatives.addEventListener('change', () => {
  const { origin, destination, routes } = routeState;
  if (routes && origin && destination) computeRoutes(origin, destination);
});
ui.chkNames.addEventListener('change', () => renderer.update({ showAllLabels: ui.chkNames.checked }));
byId('btnZoomMas').addEventListener('click', () => viewport.zoomBy(1.5));
byId('btnZoomMenos').addEventListener('click', () => viewport.zoomBy(1 / 1.5));
byId('btnZoomTodo').addEventListener('click', () => viewport.fitToWorld());

ui.btnTogglePlanner.addEventListener('click', () => {
  buildingDrawer.close();
  setPlannerOpen(!plannerOpen);
});
ui.btnClosePlanner.addEventListener('click', () => setPlannerOpen(false));
ui.plannerBackdrop.addEventListener('click', () => setPlannerOpen(false));
ui.btnMobileSteps.addEventListener('click', () => {
  buildingDrawer.close();
  setPlannerOpen(true);
});
ui.btnMobileClearRoute.addEventListener('click', reset);
ui.btnCancelMapPick.addEventListener('click', cancelMapPick);

ui.btnMyLocation.addEventListener('click', () => {
  if (gpsSnapshot.status === 'active' && gpsSnapshot.fix) {
    viewport.focusOnPoint(gpsSnapshot.fix.x, gpsSnapshot.fix.y);
    return;
  }
  if (gpsSnapshot.status === 'outside') {
    viewport.fitToWorld();
    return;
  }
  autoFocusOnNextFix = true;
  tracker.start();
});

ui.btnSimulateGps.addEventListener('click', () => {
  autoFocusOnNextFix = true;
  if (tracker.simulatePosition(SIM_DEFAULT_X, SIM_DEFAULT_Y, 10)) {
    viewport.focusOnPoint(SIM_DEFAULT_X, SIM_DEFAULT_Y);
  }
});

ui.btnStopGps.addEventListener('click', () => {
  autoFocusOnNextFix = false;
  tracker.stop();
});

if (import.meta.env.DEV || !tracker.isCalibrated) {
  window.__gpsSimulate = (canvasX: number, canvasY: number, accuracyMeters = 10): boolean => {
    autoFocusOnNextFix = true;
    const ok = tracker.simulatePosition(canvasX, canvasY, accuracyMeters);
    if (ok) viewport.focusOnPoint(canvasX, canvasY);
    return ok;
  };
}

window.addEventListener('beforeunload', () => {
  voice.destroy();
  navBanner.destroy();
  aiModal.destroy();
  tracker.destroy();
  adminPanel.destroy();
});

/* ---------- Arranque ---------- */
syncCampusHeader(dataset.campus, dataset.availableCampuses);
fillSelects();
commit(routeState);
updateSourceBadge('local');
updateGpsUi(gpsSnapshot);
renderer.update({ showAllLabels: ui.chkNames.checked });
loadMapImage(dataset.campus.planoUrl);

initScreens(
  () => renderer.resize(),
  (isAdmin) => {
    if (isAdmin) {
      buildingDrawer.close();
      setPlannerOpen(false);
      adminPanel.open();
    } else if (adminPanel.isOpen()) {
      adminPanel.close();
    }
  },
);

void CampusRepository.loadCampusData(activeCampusSlug).then(({ data, source }) => {
  if (source !== 'local') applyDataset(data, source);
  else updateSourceBadge(source);
});

registerPwaServiceWorker();
