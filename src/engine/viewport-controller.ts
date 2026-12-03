import type { Point, WorldRect } from '../types/map';

export interface TapInfo {
  readonly clientX: number;
  readonly clientY: number;
  readonly pointerType: string;
  readonly shiftKey?: boolean;
}

export interface ViewportHandlers {
  /** El encuadre cambió: hay que redibujar */
  onChange?: () => void;
  /** Toque/clic sin arrastre con un solo puntero */
  onTap?: (tap: TapInfo) => void;
  /** Mouse moviéndose sin arrastrar */
  onHover?: (clientX: number, clientY: number) => void;
  onLeave?: () => void;
  onDragChange?: (dragging: boolean) => void;
}

export interface ViewportOptions {
  readonly worldWidth: number;
  readonly worldHeight: number;
  /** Multiplicador máximo sobre el encuadre completo */
  readonly maxZoom?: number;
  readonly animationMs?: number;
  readonly resolveNode?: (id: string) => Readonly<Point> | undefined;
}

export interface FocusOptions {
  /** Nivel de zoom relativo al encuadre completo (por defecto 4×) */
  readonly zoom?: number;
  readonly animate?: boolean;
}

export interface FitOptions {
  /** Margen en px CSS */
  readonly padding?: number;
  /** Tamaño mínimo del encuadre en px de mundo (evita sobre-zoom en rutas cortas) */
  readonly minSize?: number;
  readonly animate?: boolean;
}

interface Gesture {
  readonly startX: number;
  readonly startY: number;
  readonly pointerType: string;
  moved: boolean;
  multi: boolean;
}

interface Pinch {
  readonly dist: number;
  readonly midX: number;
  readonly midY: number;
}

const TAP_SLOP: Readonly<Record<string, number>> = { mouse: 4, pen: 8, touch: 10 };
const WHEEL_SENSITIVITY = 0.0015;
const WHEEL_PINCH_SENSITIVITY = 0.01; // trackpad (ctrl + wheel)

/**
 * Cámara 2D del mapa. Transformación: pantalla = mundo · scale + offset (px CSS del canvas).
 * Gestiona límites del plano, zoom anclado a cursor/pellizco, pan con PointerEvents y animaciones.
 */
export class ViewportController {
  handlers: ViewportHandlers = {};

  private _scale = 1;
  private _offsetX = 0;
  private _offsetY = 0;
  private vw = 0;
  private vh = 0;
  private worldW: number;
  private worldH: number;
  private fitScale = 1;
  private readonly maxZoom: number;
  private readonly animationMs: number;
  private animFrame = 0;
  private readonly pointers = new Map<number, Point>();
  private gesture: Gesture | null = null;
  private pinch: Pinch | null = null;
  private dragging = false;
  private lastPointerType = 'mouse';
  private readonly abort = new AbortController();
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(
    private readonly el: HTMLElement,
    private readonly opts: ViewportOptions,
  ) {
    this.worldW = opts.worldWidth;
    this.worldH = opts.worldHeight;
    this.maxZoom = opts.maxZoom ?? 15;
    this.animationMs = opts.animationMs ?? 320;
    this.attach();
  }

  /* ---------- Estado público ---------- */
  get scale(): number {
    return this._scale;
  }
  get offsetX(): number {
    return this._offsetX;
  }
  get offsetY(): number {
    return this._offsetY;
  }
  get minScale(): number {
    return this.fitScale;
  }
  get maxScale(): number {
    return this.fitScale * this.maxZoom;
  }
  /** 1 = plano completo */
  get zoomLevel(): number {
    return this._scale / this.fitScale;
  }
  get viewportSize(): { width: number; height: number } {
    return { width: this.vw, height: this.vh };
  }
  get worldSize(): { width: number; height: number } {
    return { width: this.worldW, height: this.worldH };
  }

  /* ---------- Dimensiones ---------- */
  setViewportSize(width: number, height: number): void {
    if (width <= 0 || height <= 0 || (width === this.vw && height === this.vh)) return;
    const primera = this.vw === 0 || this.vh === 0;
    const nivel = this.zoomLevel;
    const centro = this.center();
    this.vw = width;
    this.vh = height;
    this.updateFit();
    if (primera) this.applyCenter(this.fitScale, this.worldW / 2, this.worldH / 2);
    else this.applyCenter(this.fitScale * nivel, centro.x, centro.y);
    this.emit();
  }

  setWorldSize(width: number, height: number): void {
    if (width <= 0 || height <= 0 || (width === this.worldW && height === this.worldH)) return;
    this.worldW = width;
    this.worldH = height;
    this.updateFit();
    this.applyCenter(this.fitScale, width / 2, height / 2);
    this.emit();
  }

  /* ---------- Conversión de coordenadas ---------- */
  screenToWorld(sx: number, sy: number): Point {
    return { x: (sx - this._offsetX) / this._scale, y: (sy - this._offsetY) / this._scale };
  }
  worldToScreen(x: number, y: number): Point {
    return { x: x * this._scale + this._offsetX, y: y * this._scale + this._offsetY };
  }
  clientToLocal(clientX: number, clientY: number): Point {
    const r = this.el.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }
  clientToWorld(clientX: number, clientY: number): Point {
    const l = this.clientToLocal(clientX, clientY);
    return this.screenToWorld(l.x, l.y);
  }
  visibleWorldRect(): WorldRect {
    return { x: -this._offsetX / this._scale, y: -this._offsetY / this._scale, w: this.vw / this._scale, h: this.vh / this._scale };
  }

  /* ---------- Acciones ---------- */
  panBy(dx: number, dy: number): void {
    this.applyPan(dx, dy);
    this.emit();
  }
  /** factor > 1 acerca; (sx, sy) en px CSS locales queda fijo */
  zoomAt(factor: number, sx: number, sy: number): void {
    this.applyZoom(factor, sx, sy);
    this.emit();
  }
  zoomBy(factor: number, animate = true): void {
    const c = this.center();
    this.animateTo(this._scale * factor, c.x, c.y, animate);
  }
  fitToWorld(animate = true): void {
    this.animateTo(this.fitScale, this.worldW / 2, this.worldH / 2, animate);
  }
  /** Centra (animado) la cámara sobre un nodo del grafo. */
  focusOnNode(nodeId: string, { zoom = 4, animate = true }: FocusOptions = {}): boolean {
    const p = this.opts.resolveNode?.(nodeId);
    if (!p) return false;
    this.animateTo(Math.max(this._scale, this.fitScale * zoom), p.x, p.y, animate);
    return true;
  }
  /** Centra (animado) la cámara sobre una coordenada de mundo (ej. ubicación GPS). */
  focusOnPoint(x: number, y: number, targetScale?: number, animate = true): void {
    const scale = targetScale !== undefined ? targetScale : Math.max(this._scale, this.fitScale * 4);
    this.animateTo(scale, x, y, animate);
  }
  /** Encuadra un conjunto de puntos de mundo. */
  fitBounds(points: readonly Readonly<Point>[], { padding = 48, minSize = 220, animate = true }: FitOptions = {}): void {
    if (points.length === 0) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of points) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
    const bw = Math.max(x1 - x0, minSize);
    const bh = Math.max(y1 - y0, minSize);
    const aw = this.vw - 2 * padding;
    const ah = this.vh - 2 * padding;
    const s = aw > 0 && ah > 0 ? Math.min(aw / bw, ah / bh) : this.fitScale;
    this.animateTo(s, (x0 + x1) / 2, (y0 + y1) / 2, animate);
  }
  cancelAnimation(): void {
    if (this.animFrame) cancelAnimationFrame(this.animFrame);
    this.animFrame = 0;
  }
  destroy(): void {
    this.cancelAnimation();
    this.abort.abort();
  }

  /* ---------- Núcleo de la transformación ---------- */
  private emit(): void {
    this.handlers.onChange?.();
  }
  private center(): Point {
    return this.screenToWorld(this.vw / 2, this.vh / 2);
  }
  private updateFit(): void {
    this.fitScale = this.vw > 0 && this.vh > 0 ? Math.min(this.vw / this.worldW, this.vh / this.worldH) : 1;
  }
  private clampScale(s: number): number {
    return Math.min(this.maxScale, Math.max(this.minScale, s));
  }
  /** Impide salir del plano; si el plano es menor que la pantalla, lo centra. */
  private clampOffsets(): void {
    const sw = this.worldW * this._scale;
    const sh = this.worldH * this._scale;
    this._offsetX = sw <= this.vw ? (this.vw - sw) / 2 : Math.min(0, Math.max(this.vw - sw, this._offsetX));
    this._offsetY = sh <= this.vh ? (this.vh - sh) / 2 : Math.min(0, Math.max(this.vh - sh, this._offsetY));
  }
  private applyCenter(s: number, cx: number, cy: number): void {
    this._scale = this.clampScale(s);
    this._offsetX = this.vw / 2 - cx * this._scale;
    this._offsetY = this.vh / 2 - cy * this._scale;
    this.clampOffsets();
  }
  private applyPan(dx: number, dy: number): void {
    this._offsetX += dx;
    this._offsetY += dy;
    this.clampOffsets();
  }
  private applyZoom(factor: number, sx: number, sy: number): void {
    const w = this.screenToWorld(sx, sy);
    this._scale = this.clampScale(this._scale * factor);
    this._offsetX = sx - w.x * this._scale;
    this._offsetY = sy - w.y * this._scale;
    this.clampOffsets();
  }
  private animateTo(s: number, cx: number, cy: number, animate: boolean): void {
    this.cancelAnimation();
    const objetivo = this.clampScale(s);
    if (!animate || this.reducedMotion.matches || this.animationMs <= 0 || this.vw === 0) {
      this.applyCenter(objetivo, cx, cy);
      this.emit();
      return;
    }
    const desde = { s: this._scale, ...this.center() };
    const t0 = performance.now();
    const paso = (ahora: number): void => {
      const p = Math.min(1, (ahora - t0) / this.animationMs);
      const e = 1 - (1 - p) ** 3; // ease-out cubic
      this.applyCenter(desde.s * (objetivo / desde.s) ** e, desde.x + (cx - desde.x) * e, desde.y + (cy - desde.y) * e);
      this.emit();
      this.animFrame = p < 1 ? requestAnimationFrame(paso) : 0;
    };
    this.animFrame = requestAnimationFrame(paso);
  }

  /* ---------- Gestos (PointerEvents + wheel) ---------- */
  private attach(): void {
    const o: AddEventListenerOptions = { signal: this.abort.signal };
    this.el.addEventListener('pointerdown', (e) => this.onPointerDown(e), o);
    this.el.addEventListener('pointermove', (e) => this.onPointerMove(e), o);
    this.el.addEventListener('pointerup', (e) => this.onPointerEnd(e, false), o);
    this.el.addEventListener('pointercancel', (e) => this.onPointerEnd(e, true), o);
    this.el.addEventListener(
      'pointerleave',
      (e) => {
        if (e.pointerType === 'mouse' && this.pointers.size === 0) this.handlers.onLeave?.();
      },
      o,
    );
    this.el.addEventListener('wheel', (e) => this.onWheel(e), { signal: this.abort.signal, passive: false });
    this.el.addEventListener(
      'contextmenu',
      (e) => {
        if (this.lastPointerType !== 'mouse') e.preventDefault(); // pulsación larga en táctil
      },
      o,
    );
  }

  private computePinch(): Pinch | null {
    const it = this.pointers.values();
    const a = it.next().value;
    const b = it.next().value;
    if (!a || !b) return null;
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2 };
  }

  private setDragging(v: boolean): void {
    if (this.dragging === v) return;
    this.dragging = v;
    this.handlers.onDragChange?.(v);
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.lastPointerType = e.pointerType;
    this.cancelAnimation();
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* el puntero ya no está activo */
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 1) {
      this.gesture = { startX: e.clientX, startY: e.clientY, pointerType: e.pointerType, moved: false, multi: false };
    } else {
      if (this.gesture) this.gesture.multi = true;
      this.pinch = this.computePinch();
    }
  }

  private onPointerMove(e: PointerEvent): void {
    const previo = this.pointers.get(e.pointerId);
    if (!previo) {
      if (e.pointerType === 'mouse') this.handlers.onHover?.(e.clientX, e.clientY);
      return;
    }
    const actual: Point = { x: e.clientX, y: e.clientY };
    this.pointers.set(e.pointerId, actual);
    const g = this.gesture;

    if (this.pointers.size >= 2) {
      // Pellizco: zoom anclado al punto medio + pan por desplazamiento del punto medio
      const p = this.computePinch();
      if (!p) return;
      if (this.pinch) {
        this.applyPan(p.midX - this.pinch.midX, p.midY - this.pinch.midY);
        if (this.pinch.dist > 0 && p.dist > 0) {
          const l = this.clientToLocal(p.midX, p.midY);
          this.applyZoom(p.dist / this.pinch.dist, l.x, l.y);
        }
        this.emit();
      }
      this.pinch = p;
      if (g) g.moved = true;
      this.setDragging(true);
      return;
    }

    if (!g) return;
    if (!g.moved) {
      const slop = TAP_SLOP[g.pointerType] ?? 8;
      if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < slop) {
        if (e.pointerType === 'mouse') this.handlers.onHover?.(e.clientX, e.clientY);
        return;
      }
      g.moved = true;
      this.setDragging(true);
    }
    this.panBy(actual.x - previo.x, actual.y - previo.y);
  }

  private onPointerEnd(e: PointerEvent, cancelado: boolean): void {
    if (!this.pointers.delete(e.pointerId)) return;
    try {
      this.el.releasePointerCapture(e.pointerId);
    } catch {
      /* ya liberado */
    }
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size > 0) return;
    const g = this.gesture;
    this.gesture = null;
    this.setDragging(false);
    if (!cancelado && g && !g.moved && !g.multi) {
      this.handlers.onTap?.({
        clientX: e.clientX,
        clientY: e.clientY,
        pointerType: g.pointerType,
        shiftKey: e.shiftKey,
      });
    }
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.cancelAnimation();
    const unidad = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.vh : 1;
    const sens = e.ctrlKey ? WHEEL_PINCH_SENSITIVITY : WHEEL_SENSITIVITY;
    const l = this.clientToLocal(e.clientX, e.clientY);
    this.zoomAt(Math.exp(-e.deltaY * unidad * sens), l.x, l.y);
  }
}
