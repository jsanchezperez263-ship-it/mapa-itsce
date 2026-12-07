import { HIT_RADIUS_MOUSE_PX, HIT_RADIUS_TOUCH_PX, MAX_DEVICE_PIXEL_RATIO, ROUTE_COLORS } from '../config';
import type { GraphIndex } from '../lib/graph';
import type { CampusEdge, CampusNode, GpsCalibrationPoint, GpsFix, NavigationProgress, Point, WorldRect } from '../types/map';
import { SpatialGrid } from './spatial-index';
import type { ViewportController } from './viewport-controller';

export type MarkerState = 'normal' | 'hover' | 'selected' | 'origin' | 'destination';

export interface RenderRoute {
  readonly camino: readonly string[];
}

export interface RenderState {
  /** [0] ruta principal, [1..] alternativas */
  readonly routes: readonly RenderRoute[];
  readonly originId: string | null;
  readonly destinationId: string | null;
  readonly hoverId: string | null;
  readonly selectedId: string | null;
  readonly showAllLabels: boolean;
  /** Dibuja todas las aristas del grafo (depuración / editor) */
  readonly showNetwork: boolean;
  /** Capa reservada para el GPS en tiempo real (Fase 2) */
  readonly gps: GpsFix | null;
  /** Capa visual Admin (pestaña GPS): puntos de control con mira + etiqueta */
  readonly adminGpsPoints: readonly GpsCalibrationPoint[];
  /** Capa visual Admin (pestaña Edificios): nodo/edificio en edición resaltado */
  readonly adminFocusNodeId: string | null;
  /** Capa visual Admin (pestaña Red / Campus): red completa editable (aristas + cruces + accesos) */
  readonly adminNetworkEdit: boolean;
  /** Nodo origen seleccionado en modo "Conectar Nodos" */
  readonly adminConnectFromId: string | null;
  /** Nodo pendiente de confirmación de borrado (2 pasos) */
  readonly adminPendingDeleteNodeId: string | null;
  /** Clave o ID de arista pendiente de confirmación de borrado (2 pasos) */
  readonly adminPendingDeleteEdgeKey: string | null;
  /** Progreso dinámico de navegación Turn-by-Turn */
  readonly navigationProgress: NavigationProgress | null;
}

export interface MapRendererOptions {
  readonly index: GraphIndex;
  /** Nodos dibujados como marcadores e hit-testeables */
  readonly markers: readonly CampusNode[];
  readonly edges: readonly CampusEdge[];
}

interface MarkerStyle {
  readonly radius: number;
  readonly fill: string;
  readonly ring: string | null;
  readonly halo: string | null;
}

type LabelSide = 'top' | 'bottom' | 'right';

const THEME = {
  background: '#000000',
  placeholder: '#121314',
  casing: '#ffffff',
  network: 'rgba(99, 102, 106, 0.8)',
  labelBg: 'rgba(0, 0, 0, 0.92)',
  labelText: '#ffffff',
  gps: '#002F6C',
  gpsAccent: '#2F6DB5',
  gpsAccuracyFill: 'rgba(47, 109, 181, 0.16)',
  gpsAccuracyStroke: 'rgba(47, 109, 181, 0.55)',
  gpsHeading: 'rgba(47, 109, 181, 0.35)',
  gpsOutside: '#f59e0b',
  adminGpsActive: '#34d399',
  adminGpsInactive: '#f59e0b',
  adminFocusRing: '#38bdf8',
  adminFocusHalo: 'rgba(56, 189, 248, 0.24)',
  adminNetEdgeBi: 'rgba(56, 189, 248, 0.72)',
  adminNetEdgeUni: 'rgba(245, 158, 11, 0.8)',
  adminNetEdgeDelete: '#f43f5e',
  adminNetConnect: '#22d3ee',
  adminNetConnectHalo: 'rgba(34, 211, 238, 0.28)',
  adminNetDeleteHalo: 'rgba(244, 63, 94, 0.28)',
  adminNetCruce: '#f59e0b',
  adminNetAcceso: '#10b981',
  adminNetEdificio: '#0ea5e9',
  traversedRoute: 'rgba(148, 163, 184, 0.72)',
  traversedCasing: 'rgba(15, 23, 42, 0.85)',
  maneuverBg: '#002F6C',
  maneuverRing: '#facc15',
  maneuverHalo: 'rgba(250, 204, 21, 0.28)',
  font: 'system-ui, -apple-system, "Segoe UI", Arial, sans-serif',
} as const;

const MARKER_STYLES: Readonly<Record<MarkerState, MarkerStyle>> = {
  normal: { radius: 5, fill: '#002F6C', ring: null, halo: null },
  hover: { radius: 8, fill: '#2F6DB5', ring: null, halo: 'rgba(47, 109, 181, 0.35)' },
  selected: { radius: 7, fill: '#002F6C', ring: '#facc15', halo: null },
  origin: { radius: 8, fill: '#34d399', ring: null, halo: 'rgba(52, 211, 153, 0.35)' },
  destination: { radius: 8, fill: '#f43f5e', ring: null, halo: 'rgba(244, 63, 94, 0.35)' },
};
/** Orden de pintado: los estados importantes quedan encima */
const MARKER_ORDER: readonly MarkerState[] = ['normal', 'selected', 'hover', 'destination', 'origin'];

const DEFAULT_STATE: RenderState = {
  routes: [],
  originId: null,
  destinationId: null,
  hoverId: null,
  selectedId: null,
  showAllLabels: false,
  showNetwork: false,
  gps: null,
  adminGpsPoints: [],
  adminFocusNodeId: null,
  adminNetworkEdit: false,
  adminConnectFromId: null,
  adminPendingDeleteNodeId: null,
  adminPendingDeleteEdgeKey: null,
  navigationProgress: null,
};

/**
 * Ciclo de dibujo del mapa en <canvas> 2D con escalado HiDPI (devicePixelRatio).
 * Capas: base → red → rutas alternativas → ruta principal → marcadores → etiquetas → GPS.
 * Todo se dibuja en espacio de mundo; tamaños de trazo/marcador se expresan en px CSS.
 */
export class MapRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private grid: SpatialGrid<CampusNode>;
  private allNodesGrid: SpatialGrid<CampusNode>;
  private opts: MapRendererOptions;
  private readonly resizeObserver: ResizeObserver;
  private image: HTMLImageElement | null = null;
  private state: RenderState = DEFAULT_STATE;
  private dpr = 1;
  private frame = 0;
  private pulseFrame = 0;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private dprQuery: MediaQueryList | null = null;
  private readonly onDprChange = (): void => {
    this.watchDpr();
    this.resize();
  };
  private readonly onVisibilityChange = (): void => {
    this.syncPulseLoop();
  };
  private readonly onVisualViewportResize = (): void => {
    window.scrollTo(0, 0);
    this.resize();
  };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly viewport: ViewportController,
    opts: MapRendererOptions,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D no disponible');
    this.ctx = ctx;
    this.opts = opts;
    this.grid = new SpatialGrid(opts.markers);
    this.allNodesGrid = new SpatialGrid(Array.from(opts.index.byId.values()));
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    if (canvas.parentElement) this.resizeObserver.observe(canvas.parentElement);
    window.visualViewport?.addEventListener('resize', this.onVisualViewportResize);
    window.visualViewport?.addEventListener('scroll', this.onVisualViewportResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.watchDpr();
    this.resize();
  }

  /* ---------- API ---------- */
  setImage(img: HTMLImageElement): void {
    this.image = img;
    this.viewport.setWorldSize(img.naturalWidth, img.naturalHeight);
    this.requestRender();
  }

  /** Reemplaza el grafo e índice espacial tras carga dinámica (Supabase / caché). */
  setGraph(opts: MapRendererOptions): void {
    this.opts = opts;
    this.grid = new SpatialGrid(opts.markers);
    this.allNodesGrid = new SpatialGrid(Array.from(opts.index.byId.values()));
    this.requestRender();
  }

  update(patch: Partial<RenderState>): void {
    this.state = { ...this.state, ...patch };
    this.syncPulseLoop();
    this.requestRender();
  }

  getState(): RenderState {
    return this.state;
  }

  /** Ajusta el backing store al tamaño CSS × devicePixelRatio y redibuja de inmediato. */
  resize(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w === 0 || h === 0) return; // pantalla oculta
    this.dpr = Math.min(window.devicePixelRatio || 1, MAX_DEVICE_PIXEL_RATIO);
    const bw = Math.round(w * this.dpr);
    const bh = Math.round(h * this.dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    this.viewport.setViewportSize(w, h);
    this.renderNow();
  }

  /** Coalesce de redibujos a un frame por requestAnimationFrame. */
  requestRender(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  renderNow(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.render();
  }

  /**
   * Hit-testing: marcador más cercano al punto de pantalla dentro de `hitRadius` px CSS.
   * Para punteros no-mouse se garantiza un radio mínimo de HIT_RADIUS_TOUCH_PX.
   */
  findNodeAtScreenPoint(
    clientX: number,
    clientY: number,
    hitRadius: number = HIT_RADIUS_MOUSE_PX,
    pointerType = 'mouse',
  ): CampusNode | null {
    const radio = pointerType === 'mouse' ? hitRadius : Math.max(hitRadius, HIT_RADIUS_TOUCH_PX);
    const p = this.viewport.clientToWorld(clientX, clientY);
    return this.grid.nearest(p.x, p.y, radio / this.viewport.scale);
  }

  /** Hit-testing sobre TODOS los nodos del grafo (edificios, accesos y cruces) para el Graph Builder. */
  findAnyNodeAtScreenPoint(
    clientX: number,
    clientY: number,
    hitRadius: number = HIT_RADIUS_MOUSE_PX,
    pointerType = 'mouse',
  ): CampusNode | null {
    const radio = pointerType === 'mouse' ? hitRadius : Math.max(hitRadius, HIT_RADIUS_TOUCH_PX);
    const p = this.viewport.clientToWorld(clientX, clientY);
    return this.allNodesGrid.nearest(p.x, p.y, radio / this.viewport.scale);
  }

  /** Hit-testing de aristas por distancia punto-segmento en el plano (Graph Builder). */
  findEdgeAtScreenPoint(
    clientX: number,
    clientY: number,
    hitRadius: number = HIT_RADIUS_MOUSE_PX,
    pointerType = 'mouse',
  ): CampusEdge | null {
    const radio = pointerType === 'mouse' ? hitRadius : Math.max(hitRadius, HIT_RADIUS_TOUCH_PX);
    const p = this.viewport.clientToWorld(clientX, clientY);
    const maxDistSq = (radio / this.viewport.scale) ** 2;
    let best: CampusEdge | null = null;
    let bestSq = maxDistSq;

    for (const e of this.opts.edges) {
      const a = this.node(e.from);
      const b = this.node(e.to);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq)) : 0;
      const projX = a.x + t * dx;
      const projY = a.y + t * dy;
      const dSq = (p.x - projX) ** 2 + (p.y - projY) ** 2;
      if (dSq <= bestSq) {
        bestSq = dSq;
        best = e;
      }
    }

    return best;
  }

  destroy(): void {
    this.resizeObserver.disconnect();
    this.dprQuery?.removeEventListener('change', this.onDprChange);
    window.visualViewport?.removeEventListener('resize', this.onVisualViewportResize);
    window.visualViewport?.removeEventListener('scroll', this.onVisualViewportResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    if (this.frame) cancelAnimationFrame(this.frame);
    if (this.pulseFrame) cancelAnimationFrame(this.pulseFrame);
    this.pulseFrame = 0;
  }

  private syncPulseLoop(): void {
    const activePulse =
      this.state.gps !== null &&
      this.state.gps.isInsideCampus &&
      !this.reducedMotion.matches &&
      !document.hidden;

    if (!activePulse) {
      if (this.pulseFrame) {
        cancelAnimationFrame(this.pulseFrame);
        this.pulseFrame = 0;
      }
      return;
    }

    if (this.pulseFrame) return;
    const tick = (): void => {
      this.pulseFrame = 0;
      if (!this.state.gps || !this.state.gps.isInsideCampus || this.reducedMotion.matches || document.hidden) {
        return;
      }
      this.requestRender();
      this.pulseFrame = requestAnimationFrame(tick);
    };
    this.pulseFrame = requestAnimationFrame(tick);
  }

  /* ---------- Internos ---------- */
  private watchDpr(): void {
    this.dprQuery?.removeEventListener('change', this.onDprChange);
    this.dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    this.dprQuery.addEventListener('change', this.onDprChange);
  }

  private node(id: string): CampusNode | undefined {
    return this.opts.index.byId.get(id);
  }

  private render(): void {
    const { ctx, canvas, dpr, viewport } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = THEME.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (canvas.clientWidth === 0) return;

    const s = viewport.scale;
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * viewport.offsetX, dpr * viewport.offsetY);
    const k = 1 / s; // unidades de mundo por px CSS
    const visible = viewport.visibleWorldRect();

    this.drawBase();
    if (this.state.showNetwork && !this.state.adminNetworkEdit) this.drawNetwork(k);
    if (this.state.adminNetworkEdit) this.drawAdminNetworkEdges(k);
    this.drawRoutes(k);
    this.drawMarkers(k);
    if (this.state.adminNetworkEdit) this.drawAdminNetworkNodes(k, visible);
    this.drawNextManeuverMarker(k);
    this.drawAdminFocusNode(k);
    this.drawLabels(k, visible);
    this.drawAdminGpsPoints(k, visible);
    this.drawGps(k, visible);
  }

  private drawBase(): void {
    const { ctx } = this;
    if (this.image) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.image, 0, 0);
    } else {
      const { width, height } = this.viewport.worldSize;
      ctx.fillStyle = THEME.placeholder;
      ctx.fillRect(0, 0, width, height);
    }
  }

  private drawNetwork(k: number): void {
    const { ctx } = this;
    ctx.setLineDash([]);
    ctx.strokeStyle = THEME.network;
    ctx.lineWidth = 3 * k;
    ctx.beginPath();
    for (const e of this.opts.edges) {
      const a = this.node(e.from);
      const b = this.node(e.to);
      if (!a || !b) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
  }

  private drawRoutes(k: number): void {
    const [principal, ...alternativas] = this.state.routes;
    const colores = ROUTE_COLORS.alternatives;
    // Alternativas debajo (de la última a la primera) y punteadas
    for (let i = alternativas.length - 1; i >= 0; i--) {
      const r = alternativas[i];
      if (r) this.strokePath(r.camino, colores[i % colores.length] ?? colores[0], 4, k, [10, 7]);
    }
    const nav = this.state.navigationProgress;
    if (nav) {
      if (nav.traversedPath.length >= 2) {
        this.strokePointPath(nav.traversedPath, THEME.traversedRoute, THEME.traversedCasing, 4.5, k, null);
      }
      if (nav.remainingPath.length >= 2) {
        this.strokePointPath(nav.remainingPath, ROUTE_COLORS.main, THEME.casing, 5, k, null);
      }
      return;
    }
    if (principal) this.strokePath(principal.camino, ROUTE_COLORS.main, 5, k, null);
  }

  private strokePath(ids: readonly string[], color: string, ancho: number, k: number, guion: readonly number[] | null): void {
    const pts: Point[] = [];
    for (const id of ids) {
      const p = this.node(id);
      if (p) pts.push({ x: p.x, y: p.y });
    }
    this.strokePointPath(pts, color, THEME.casing, ancho, k, guion);
  }

  private strokePointPath(
    pts: readonly Point[],
    color: string,
    casingColor: string,
    ancho: number,
    k: number,
    guion: readonly number[] | null,
  ): void {
    if (pts.length < 2) return;
    const { ctx } = this;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash([]);
    ctx.strokeStyle = casingColor;
    ctx.lineWidth = (ancho + 4) * k;
    ctx.stroke();
    ctx.setLineDash(guion ? guion.map((d) => d * k) : []);
    ctx.strokeStyle = color;
    ctx.lineWidth = ancho * k;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private markerState(id: string): MarkerState {
    const s = this.state;
    if (id === s.originId) return 'origin';
    if (id === s.destinationId) return 'destination';
    if (id === s.selectedId) return 'selected';
    if (id === s.hoverId) return 'hover';
    return 'normal';
  }

  private drawMarkers(k: number): void {
    const grupos: Record<MarkerState, CampusNode[]> = { normal: [], hover: [], selected: [], origin: [], destination: [] };
    for (const n of this.opts.markers) grupos[this.markerState(n.id)].push(n);
    for (const estado of MARKER_ORDER) {
      const estilo = MARKER_STYLES[estado];
      for (const n of grupos[estado]) this.drawMarker(n, estilo, k);
    }
  }

  private drawMarker(n: CampusNode, st: MarkerStyle, k: number): void {
    const { ctx } = this;
    if (st.halo) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, (st.radius + 6) * k, 0, Math.PI * 2);
      ctx.fillStyle = st.halo;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(n.x, n.y, st.radius * k, 0, Math.PI * 2);
    ctx.fillStyle = st.fill;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2 * k;
    ctx.stroke();
    if (st.ring) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, (st.radius + 3.5) * k, 0, Math.PI * 2);
      ctx.strokeStyle = st.ring;
      ctx.lineWidth = 2 * k;
      ctx.stroke();
    }
  }

  private drawLabels(k: number, vis: WorldRect): void {
    const s = this.state;
    const dentro = (n: CampusNode): boolean => n.x >= vis.x && n.x <= vis.x + vis.w && n.y >= vis.y && n.y <= vis.y + vis.h;
    if (s.showAllLabels) {
      for (const n of this.opts.markers) {
        if (n.id === s.originId || n.id === s.destinationId || !dentro(n)) continue;
        this.drawLabel(n.nombre, n, MARKER_STYLES.normal.fill, 'right', k, vis);
      }
    }
    const destino = s.destinationId ? this.node(s.destinationId) : undefined;
    if (destino && destino.nombre) {
      this.drawLabel('Destino: ' + destino.nombre, destino, MARKER_STYLES.destination.fill, 'bottom', k, vis);
    }
    const origen = s.originId ? this.node(s.originId) : undefined;
    if (origen && origen.nombre) {
      this.drawLabel('Origen: ' + origen.nombre, origen, MARKER_STYLES.origin.fill, 'top', k, vis);
    }
  }

  private drawLabel(texto: string, n: Readonly<Point>, color: string, lado: LabelSide, k: number, vis: WorldRect): void {
    const { ctx } = this;
    ctx.font = `600 ${13 * k}px ${THEME.font}`;
    const ancho = ctx.measureText(texto).width + 16 * k;
    const alto = 22 * k;
    const xMax = vis.x + vis.w;
    const yMax = vis.y + vis.h;
    let izq: number;
    let arr: number;
    if (lado === 'top') {
      izq = n.x - ancho / 2;
      arr = n.y - 14 * k - alto;
    } else if (lado === 'bottom') {
      izq = n.x - ancho / 2;
      arr = n.y + 14 * k;
    } else {
      izq = n.x + 12 * k;
      arr = n.y - alto / 2;
      if (izq + ancho > xMax) izq = n.x - 12 * k - ancho;
    }
    izq = Math.max(vis.x + 4 * k, Math.min(xMax - ancho - 4 * k, izq));
    arr = Math.max(vis.y + 4 * k, Math.min(yMax - alto - 4 * k, arr));

    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(izq, arr, ancho, alto, 6 * k);
    else ctx.rect(izq, arr, ancho, alto);
    ctx.fillStyle = THEME.labelBg;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5 * k;
    ctx.stroke();
    ctx.fillStyle = THEME.labelText;
    ctx.textBaseline = 'middle';
    ctx.fillText(texto, izq + 8 * k, arr + alto / 2 + k);
    ctx.textBaseline = 'alphabetic';
  }

  private drawGps(k: number, vis: WorldRect): void {
    const g = this.state.gps;
    if (!g) return;
    const { ctx } = this;

    if (!g.isInsideCampus) {
      const margin = 24 * k;
      const clamped: Point = {
        x: Math.max(vis.x + margin, Math.min(vis.x + vis.w - margin, g.x)),
        y: Math.max(vis.y + margin, Math.min(vis.y + vis.h - margin, g.y)),
      };
      ctx.beginPath();
      ctx.arc(clamped.x, clamped.y, 7 * k, 0, Math.PI * 2);
      ctx.fillStyle = THEME.gpsOutside;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5 * k;
      ctx.stroke();
      this.drawLabel('Fuera del campus', clamped, THEME.gpsOutside, 'top', k, vis);
      return;
    }

    if (g.accuracyPx !== undefined && g.accuracyPx > 0) {
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.accuracyPx, 0, Math.PI * 2);
      ctx.fillStyle = THEME.gpsAccuracyFill;
      ctx.fill();
      ctx.strokeStyle = THEME.gpsAccuracyStroke;
      ctx.lineWidth = k;
      ctx.stroke();
    }

    if (typeof g.heading === 'number' && Number.isFinite(g.heading)) {
      const ang = ((g.heading - 90) * Math.PI) / 180; // 0° = norte (arriba en el plano)
      ctx.beginPath();
      ctx.moveTo(g.x, g.y);
      ctx.arc(g.x, g.y, 26 * k, ang - Math.PI / 6, ang + Math.PI / 6);
      ctx.closePath();
      ctx.fillStyle = THEME.gpsHeading;
      ctx.fill();
    }

    if (!this.reducedMotion.matches) {
      const phase = (performance.now() % 2000) / 2000;
      const pulseRadius = (8 + phase * 18) * k;
      const alpha = ((1 - phase) * 0.55).toFixed(3);
      ctx.beginPath();
      ctx.arc(g.x, g.y, pulseRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(47, 109, 181, ${alpha})`;
      ctx.lineWidth = 2 * k;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(g.x, g.y, 7.5 * k, 0, Math.PI * 2);
    ctx.fillStyle = THEME.gps;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3 * k;
    ctx.stroke();

    this.drawLabel('Estás aquí', g, THEME.gpsAccent, 'top', k, vis);
  }

  /** Dibuja una flecha direccional destacada en el próximo punto de giro Turn-by-Turn. */
  private drawNextManeuverMarker(k: number): void {
    const nav = this.state.navigationProgress;
    if (!nav || nav.arrived) return;

    const active = nav.activeStep;
    const isTurnActive =
      active.maneuver === 'slight-left' ||
      active.maneuver === 'slight-right' ||
      active.maneuver === 'left' ||
      active.maneuver === 'right' ||
      active.maneuver === 'u-turn';
    const step = isTurnActive ? active : nav.nextManeuverStep;
    if (!step) return;

    const { ctx } = this;
    const { x, y } = step.point;

    ctx.beginPath();
    ctx.arc(x, y, 16 * k, 0, Math.PI * 2);
    ctx.fillStyle = THEME.maneuverHalo;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x, y, 10.5 * k, 0, Math.PI * 2);
    ctx.fillStyle = THEME.maneuverBg;
    ctx.fill();
    ctx.strokeStyle = THEME.maneuverRing;
    ctx.lineWidth = 2.5 * k;
    ctx.stroke();

    // Flecha blanca apuntando en la dirección de salida del giro (o bandera/círculo si es llegada)
    ctx.save();
    ctx.translate(x, y);
    if (step.maneuver === 'arrive') {
      ctx.beginPath();
      ctx.arc(0, 0, 4 * k, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else {
      ctx.rotate(step.outgoingAngleRad);
      ctx.beginPath();
      ctx.moveTo(6 * k, 0);
      ctx.lineTo(-3.5 * k, -4.5 * k);
      ctx.lineTo(-1.5 * k, 0);
      ctx.lineTo(-3.5 * k, 4.5 * k);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
    ctx.restore();
  }

  /** Resalta con anillo luminoso y mira el edificio/nodo seleccionado en el panel Admin. */
  private drawAdminFocusNode(k: number): void {
    const id = this.state.adminFocusNodeId;
    if (!id) return;
    const n = this.node(id);
    if (!n) return;
    const { ctx } = this;

    ctx.beginPath();
    ctx.arc(n.x, n.y, 18 * k, 0, Math.PI * 2);
    ctx.fillStyle = THEME.adminFocusHalo;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(n.x, n.y, 14 * k, 0, Math.PI * 2);
    ctx.strokeStyle = THEME.adminFocusRing;
    ctx.lineWidth = 2.5 * k;
    ctx.stroke();

    // Si es cruce (sin marcador de edificio), dibuja un punto central para ubicarlo claramente
    if (n.tipo === 'cruce') {
      ctx.beginPath();
      ctx.arc(n.x, n.y, 5 * k, 0, Math.PI * 2);
      ctx.fillStyle = THEME.adminFocusRing;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5 * k;
      ctx.stroke();
    }
  }

  /** Dibuja miras (+) y etiquetas de los puntos de calibración GPS cuando la pestaña GPS está abierta. */
  private drawAdminGpsPoints(k: number, vis: WorldRect): void {
    const pts = this.state.adminGpsPoints;
    if (pts.length === 0) return;
    const { ctx } = this;

    for (const pt of pts) {
      const color = pt.activo ? THEME.adminGpsActive : THEME.adminGpsInactive;
      const arm = 10 * k;

      // Aro externo
      ctx.beginPath();
      ctx.arc(pt.canvasX, pt.canvasY, 8 * k, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2 * k;
      ctx.stroke();

      // Mira en cruz (+)
      ctx.beginPath();
      ctx.moveTo(pt.canvasX - arm, pt.canvasY);
      ctx.lineTo(pt.canvasX + arm, pt.canvasY);
      ctx.moveTo(pt.canvasX, pt.canvasY - arm);
      ctx.lineTo(pt.canvasX, pt.canvasY + arm);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2 * k;
      ctx.stroke();

      this.drawLabel(pt.etiqueta, { x: pt.canvasX, y: pt.canvasY }, color, 'top', k, vis);
    }
  }

  private isPendingDeleteEdge(edge: CampusEdge): boolean {
    const pendingKey = this.state.adminPendingDeleteEdgeKey;
    if (!pendingKey) return false;
    if (edge.id && edge.id === pendingKey) return true;
    return `${edge.from}>${edge.to}` === pendingKey || `${edge.to}>${edge.from}` === pendingKey;
  }

  /** Dibuja todas las aristas en modo edición (cian/ámbar discontinuas y rosa si pendiente de borrar). */
  private drawAdminNetworkEdges(k: number): void {
    const { ctx } = this;
    ctx.lineCap = 'round';

    for (const e of this.opts.edges) {
      const a = this.node(e.from);
      const b = this.node(e.to);
      if (!a || !b) continue;
      const isPendingDelete = this.isPendingDeleteEdge(e);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      if (isPendingDelete) {
        ctx.setLineDash([]);
        ctx.strokeStyle = THEME.adminNetEdgeDelete;
        ctx.lineWidth = 4.5 * k;
      } else {
        ctx.setLineDash([8 * k, 5 * k]);
        ctx.strokeStyle = e.bidireccional ? THEME.adminNetEdgeBi : THEME.adminNetEdgeUni;
        ctx.lineWidth = 2.5 * k;
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  /** Dibuja todos los nodos clicables (cruces, accesos y edificios) y selecciones activas del Graph Builder. */
  private drawAdminNetworkNodes(k: number, vis: WorldRect): void {
    const { ctx } = this;
    for (const n of this.opts.index.byId.values()) {
      const isAcceso = n.tipo === 'edificio' && n.codigo === 'ACC';
      const isCruce = n.tipo === 'cruce';
      const radius = isCruce ? 5.5 : isAcceso ? 7.5 : 6.5;
      const fill = isCruce ? THEME.adminNetCruce : isAcceso ? THEME.adminNetAcceso : THEME.adminNetEdificio;

      ctx.beginPath();
      ctx.arc(n.x, n.y, radius * k, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.75 * k;
      ctx.stroke();
    }

    const connectFrom = this.state.adminConnectFromId ? this.node(this.state.adminConnectFromId) : undefined;
    if (connectFrom) {
      ctx.beginPath();
      ctx.arc(connectFrom.x, connectFrom.y, 17 * k, 0, Math.PI * 2);
      ctx.fillStyle = THEME.adminNetConnectHalo;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(connectFrom.x, connectFrom.y, 12.5 * k, 0, Math.PI * 2);
      ctx.strokeStyle = THEME.adminNetConnect;
      ctx.lineWidth = 2.5 * k;
      ctx.stroke();

      this.drawLabel(`Origen A: ${connectFrom.nombre || connectFrom.id}`, connectFrom, THEME.adminNetConnect, 'top', k, vis);
    }

    const pendingDel = this.state.adminPendingDeleteNodeId ? this.node(this.state.adminPendingDeleteNodeId) : undefined;
    if (pendingDel) {
      ctx.beginPath();
      ctx.arc(pendingDel.x, pendingDel.y, 17 * k, 0, Math.PI * 2);
      ctx.fillStyle = THEME.adminNetDeleteHalo;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pendingDel.x, pendingDel.y, 12.5 * k, 0, Math.PI * 2);
      ctx.strokeStyle = THEME.adminNetEdgeDelete;
      ctx.lineWidth = 2.5 * k;
      ctx.stroke();

      this.drawLabel('¿Borrar nodo? Toca de nuevo', pendingDel, THEME.adminNetEdgeDelete, 'top', k, vis);
    }
  }
}
