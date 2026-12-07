import type { CampusGraph, CampusNode, PathResult, Point, Route, RouteMetrics } from '../types/map';
import { MinHeap } from './min-heap';

export interface Neighbor {
  readonly id: string;
  readonly largo: number;
}

export interface GraphIndex {
  readonly byId: ReadonlyMap<string, CampusNode>;
  /** Vecinos ordenados por id (iteración determinista) */
  readonly neighbors: ReadonlyMap<string, readonly Neighbor[]>;
  /** Peso por arista dirigida, clave `from>to` */
  readonly weights: ReadonlyMap<string, number>;
}

export interface SearchConstraints {
  readonly bannedNodes?: ReadonlySet<string>;
  /** Claves dirigidas `from>to` */
  readonly bannedEdges?: ReadonlySet<string>;
}

export interface MetricsConfig {
  readonly metersPerPixel: number;
  readonly walkingSpeedMps: number;
}

export const distancia = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
export const edgeKey = (from: string, to: string): string => `${from}>${to}`;

/** Indexa el grafo una sola vez: búsqueda O(1) por id, vecinos y pesos precalculados. */
export function buildIndex(graph: CampusGraph): GraphIndex {
  const byId = new Map<string, CampusNode>();
  const neighbors = new Map<string, Neighbor[]>();
  const weights = new Map<string, number>();
  for (const n of graph.nodes) {
    byId.set(n.id, n);
    neighbors.set(n.id, []);
  }
  const conectar = (from: string, to: string, largo: number): void => {
    const k = edgeKey(from, to);
    const previo = weights.get(k);
    if (previo !== undefined && previo <= largo) return;
    weights.set(k, largo);
    const lista = neighbors.get(from);
    if (!lista) return;
    const i = lista.findIndex((v) => v.id === to);
    if (i >= 0) lista.splice(i, 1);
    lista.push({ id: to, largo });
  };
  for (const e of graph.edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b) throw new Error(`Arista con nodo inexistente: ${e.from} -> ${e.to}`);
    const largo = e.peso ?? distancia(a, b);
    conectar(e.from, e.to, largo);
    if (e.bidireccional) conectar(e.to, e.from, largo);
  }
  for (const lista of neighbors.values()) lista.sort((p, q) => (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
  return { byId, neighbors, weights };
}

interface HeapEntry {
  readonly d: number;
  readonly id: string;
}
const heapLess = (a: HeapEntry, b: HeapEntry): boolean => a.d < b.d || (a.d === b.d && a.id < b.id);

/**
 * Dijkstra con min-heap y borrado perezoso: O((V + E) log V).
 * Desempates por id para resultados deterministas. Devuelve null si no hay ruta.
 */
export function dijkstra(
  idx: GraphIndex,
  origen: string,
  destino: string,
  restricciones: SearchConstraints = {},
): PathResult | null {
  const { bannedNodes, bannedEdges } = restricciones;
  if (!idx.byId.has(origen) || !idx.byId.has(destino)) return null;
  if (bannedNodes?.has(origen) || bannedNodes?.has(destino)) return null;

  const dist = new Map<string, number>([[origen, 0]]);
  const prev = new Map<string, string>();
  const cerrados = new Set<string>();
  const heap = new MinHeap<HeapEntry>(heapLess);
  heap.push({ d: 0, id: origen });

  while (heap.size > 0) {
    const actual = heap.pop();
    if (!actual) break;
    const { d, id: u } = actual;
    if (cerrados.has(u)) continue;
    cerrados.add(u);
    if (u === destino) break;
    for (const v of idx.neighbors.get(u) ?? []) {
      if (cerrados.has(v.id) || bannedNodes?.has(v.id) || bannedEdges?.has(edgeKey(u, v.id))) continue;
      const nd = d + v.largo;
      const conocida = dist.get(v.id);
      if (conocida === undefined || nd < conocida) {
        dist.set(v.id, nd);
        prev.set(v.id, u);
        heap.push({ d: nd, id: v.id });
      }
    }
  }

  const total = dist.get(destino);
  if (total === undefined || !cerrados.has(destino)) return null;
  const camino: string[] = [];
  for (let id: string | undefined = destino; id !== undefined; id = prev.get(id)) camino.push(id);
  camino.reverse();
  return { camino, total };
}

/** Longitud de un camino (Infinity si alguna arista no existe). */
export function costoCamino(idx: GraphIndex, camino: readonly string[]): number {
  let total = 0;
  for (let i = 1; i < camino.length; i++) {
    const w = idx.weights.get(edgeKey(camino[i - 1] as string, camino[i] as string));
    if (w === undefined) return Infinity;
    total += w;
  }
  return total;
}

const claveCamino = (c: readonly string[]): string => c.join('>');
const compararRutas = (a: PathResult, b: PathResult): number => {
  if (a.total !== b.total) return a.total - b.total;
  if (a.camino.length !== b.camino.length) return a.camino.length - b.camino.length;
  const ka = claveCamino(a.camino);
  const kb = claveCamino(b.camino);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
};

export interface KShortestOptions {
  /** Tope duro de búsquedas Dijkstra de desviación (protección de CPU) */
  readonly maxSpurSearches?: number;
}

/**
 * Yen's K-Shortest Loopless Paths. Polinomial: O(K · V · (V + E) log V).
 * Devuelve hasta K rutas simples ordenadas por longitud (la [0] es la óptima).
 */
export function kShortestPaths(
  idx: GraphIndex,
  origen: string,
  destino: string,
  k = 3,
  { maxSpurSearches = 2000 }: KShortestOptions = {},
): PathResult[] {
  const primera = dijkstra(idx, origen, destino);
  if (!primera) return [];
  const A: PathResult[] = [primera];
  const B: PathResult[] = [];
  const vistos = new Set<string>([claveCamino(primera.camino)]);
  let busquedas = 0;

  for (let ki = 1; ki < k; ki++) {
    const previa = A[ki - 1];
    if (!previa) break;
    for (let i = 0; i < previa.camino.length - 1 && busquedas < maxSpurSearches; i++) {
      const spur = previa.camino[i] as string;
      const raiz = previa.camino.slice(0, i + 1);
      const bannedEdges = new Set<string>();
      for (const p of A) {
        if (p.camino.length > i + 1 && raiz.every((id, j) => p.camino[j] === id)) {
          bannedEdges.add(edgeKey(p.camino[i] as string, p.camino[i + 1] as string));
        }
      }
      const bannedNodes = new Set(raiz.slice(0, -1));
      busquedas++;
      const tramo = dijkstra(idx, spur, destino, { bannedNodes, bannedEdges });
      if (!tramo) continue;
      const camino = [...raiz.slice(0, -1), ...tramo.camino];
      const clave = claveCamino(camino);
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      B.push({ camino, total: costoCamino(idx, raiz) + tramo.total });
    }
    if (B.length === 0) break;
    B.sort(compararRutas);
    const siguiente = B.shift();
    if (siguiente) A.push(siguiente);
  }
  return A;
}

/** Métricas de una ruta a partir de su longitud en píxeles. */
export function computeMetrics(pixels: number, cfg: MetricsConfig): RouteMetrics {
  const meters = pixels * cfg.metersPerPixel;
  const seconds = meters / cfg.walkingSpeedMps;
  return { pixels, meters, seconds, minutes: pixels > 0 ? Math.max(1, Math.round(seconds / 60)) : 0 };
}

/** Ruta óptima + hasta k-1 alternativas, con métricas. */
export function planRoutes(
  idx: GraphIndex,
  origen: string,
  destino: string,
  opts: { readonly k: number; readonly metrics: MetricsConfig },
): Route[] {
  return kShortestPaths(idx, origen, destino, Math.max(1, opts.k)).map((r, rank) => ({
    ...r,
    rank,
    metrics: computeMetrics(r.total, opts.metrics),
  }));
}

/** Número de componentes conexas (aristas tratadas como no dirigidas). */
export function contarComponentes(graph: CampusGraph): number {
  const adj = new Map<string, string[]>();
  for (const n of graph.nodes) adj.set(n.id, []);
  for (const e of graph.edges) {
    adj.get(e.from)?.push(e.to);
    adj.get(e.to)?.push(e.from);
  }
  const vis = new Set<string>();
  let comps = 0;
  for (const n of graph.nodes) {
    if (vis.has(n.id)) continue;
    comps++;
    const pila = [n.id];
    vis.add(n.id);
    for (let u = pila.pop(); u !== undefined; u = pila.pop()) {
      for (const v of adj.get(u) ?? []) {
        if (!vis.has(v)) {
          vis.add(v);
          pila.push(v);
        }
      }
    }
  }
  return comps;
}

export interface GraphTopologyHealth {
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly buildingCount: number;
  readonly isolatedNodeIds: readonly string[];
  readonly connectedComponents: number;
}

/** Resume nodos, aristas, componentes conexas y nodos aislados (grado 0) del grafo. */
export function analyzeGraphTopology(graph: CampusGraph): GraphTopologyHealth {
  const degree = new Map<string, number>();
  let buildingCount = 0;
  for (const n of graph.nodes) {
    degree.set(n.id, 0);
    if (n.tipo === 'edificio') buildingCount += 1;
  }
  for (const e of graph.edges) {
    if (degree.has(e.from)) degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    if (degree.has(e.to)) degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }
  const isolatedNodeIds = graph.nodes.filter((n) => (degree.get(n.id) ?? 0) === 0).map((n) => n.id);
  return {
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    buildingCount,
    isolatedNodeIds,
    connectedComponents: contarComponentes(graph),
  };
}
