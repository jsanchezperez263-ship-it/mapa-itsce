import type { Point } from '../types/map';

/** Índice espacial de rejilla uniforme para hit-testing O(1) promedio. */
export class SpatialGrid<T extends Readonly<Point>> {
  private readonly cells = new Map<string, T[]>();
  private readonly all: readonly T[];

  constructor(
    items: readonly T[],
    private readonly cellSize = 64,
  ) {
    this.all = items;
    for (const it of items) {
      const k = this.key(Math.floor(it.x / cellSize), Math.floor(it.y / cellSize));
      const celda = this.cells.get(k);
      if (celda) celda.push(it);
      else this.cells.set(k, [it]);
    }
  }

  private key(cx: number, cy: number): string {
    return `${cx}:${cy}`;
  }

  /** Elemento más cercano a (x, y) dentro de `radius` (unidades de mundo), o null. */
  nearest(x: number, y: number, radius: number): T | null {
    if (!(radius > 0)) return null;
    const r2 = radius * radius;
    let best: T | null = null;
    let bestD = r2;
    const visitar = (it: T): void => {
      const d = (it.x - x) ** 2 + (it.y - y) ** 2;
      if (d <= r2 && (best === null || d < bestD)) {
        best = it;
        bestD = d;
      }
    };
    const cs = this.cellSize;
    const x0 = Math.floor((x - radius) / cs);
    const x1 = Math.floor((x + radius) / cs);
    const y0 = Math.floor((y - radius) / cs);
    const y1 = Math.floor((y + radius) / cs);
    // Con radios enormes (zoom muy alejado) es más barato recorrer la lista completa
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > this.cells.size * 2) {
      this.all.forEach(visitar);
      return best;
    }
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) this.cells.get(this.key(cx, cy))?.forEach(visitar);
    }
    return best;
  }
}
