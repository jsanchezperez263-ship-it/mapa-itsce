import type { CampusNode, ManeuverType, NavigationStep, Point } from '../types/map';

const STRAIGHT_MAX_DEG = 22;
const SLIGHT_MAX_DEG = 65;
const TURN_MAX_DEG = 135;
const DEFAULT_LANDMARK_RADIUS_PX = 35;

export type TurnClassification = Exclude<ManeuverType, 'depart' | 'arrive'>;
export type TurnManeuver = Exclude<TurnClassification, 'straight'>;

const TURN_PHRASE: Readonly<Record<TurnManeuver, string>> = {
  'slight-left': 'Gira levemente a la izquierda',
  'slight-right': 'Gira levemente a la derecha',
  left: 'Gira a la izquierda',
  right: 'Gira a la derecha',
  'u-turn': 'Da vuelta en U',
};

/** Redondea distancias de guía: al múltiplo de 5 m si supera 15 m. */
export function roundDisplayMeters(meters: number): number {
  if (!Number.isFinite(meters) || meters <= 0) return 0;
  return meters > 15 ? Math.round(meters / 5) * 5 : Math.max(1, Math.round(meters));
}

/**
 * Clasifica el ángulo de giro relativo entre dos vectores consecutivos (u = P_i - P_{i-1}, v = P_{i+1} - P_i)
 * en coordenadas Canvas (+X derecha, +Y abajo): cross > 0 implica giro a la derecha, cross < 0 a la izquierda.
 */
export function classifyTurnAngle(u: Point, v: Point): TurnClassification {
  const lenU = Math.hypot(u.x, u.y);
  const lenV = Math.hypot(v.x, v.y);
  if (lenU < 1 || lenV < 1) return 'straight';

  const dot = u.x * v.x + u.y * v.y;
  const cross = u.x * v.y - u.y * v.x;
  const deg = (Math.atan2(cross, dot) * 180) / Math.PI;
  const absDeg = Math.abs(deg);

  if (absDeg < STRAIGHT_MAX_DEG) return 'straight';
  if (absDeg < SLIGHT_MAX_DEG) return deg > 0 ? 'slight-right' : 'slight-left';
  if (absDeg <= TURN_MAX_DEG) return deg > 0 ? 'right' : 'left';
  return 'u-turn';
}

/** Busca el nombre del nodo o el edificio con nombre más cercano dentro de `radiusPx`. */
export function findNearbyLandmark(
  node: CampusNode,
  allBuildings: readonly CampusNode[],
  radiusPx: number = DEFAULT_LANDMARK_RADIUS_PX,
): string | undefined {
  const ownName = node.nombre.trim();
  if (ownName.length > 0) return ownName;

  let bestName: string | undefined;
  let bestDist = radiusPx;
  for (const building of allBuildings) {
    const bName = building.nombre.trim();
    if (!bName) continue;
    const d = Math.hypot(building.x - node.x, building.y - node.y);
    if (d < bestDist) {
      bestDist = d;
      bestName = bName;
    }
  }
  return bestName;
}

function findPassingLandmark(
  nodes: readonly CampusNode[],
  fromIdx: number,
  toIdx: number,
  allBuildings: readonly CampusNode[],
): string | undefined {
  for (let i = fromIdx + 1; i < toIdx; i++) {
    const n = nodes[i];
    if (!n) continue;
    const lm = findNearbyLandmark(n, allBuildings, DEFAULT_LANDMARK_RADIUS_PX);
    if (lm) return lm;
  }
  return undefined;
}

/**
 * Transforma una secuencia de nodos de ruta en instrucciones peatonales Turn-by-Turn en español,
 * fusionando tramos colineales consecutivos y añadiendo referencias de edificios cercanos.
 */
export function buildTurnByTurnSteps(
  pathNodes: readonly CampusNode[],
  metersPerPixel: number,
  allBuildings: readonly CampusNode[] = [],
): NavigationStep[] {
  if (pathNodes.length === 0) return [];

  const firstNode = pathNodes[0];
  const lastIdx = pathNodes.length - 1;
  const destNode = pathNodes[lastIdx];
  if (!firstNode || !destNode) return [];

  const destName = destNode.nombre.trim() || 'el destino';

  if (pathNodes.length === 1) {
    return [
      {
        index: 0,
        maneuver: 'arrive',
        instruction: `Has llegado a tu destino: ${destName}`,
        distanceMeters: 0,
        displayDistanceMeters: 0,
        point: { x: destNode.x, y: destNode.y },
        nodeIndex: 0,
        cumulativeDistanceMeters: 0,
        outgoingAngleRad: 0,
        landmark: destName,
      },
    ];
  }

  const segMeters: number[] = [];
  const segAngles: number[] = [];
  const cumMeters: number[] = [0];
  let running = 0;

  for (let i = 0; i < lastIdx; i++) {
    const a = pathNodes[i];
    const b = pathNodes[i + 1];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenM = Math.hypot(dx, dy) * metersPerPixel;
    segMeters.push(lenM);
    segAngles.push(Math.atan2(dy, dx));
    running += lenM;
    cumMeters.push(running);
  }

  const totalMeters = cumMeters[lastIdx] ?? 0;

  interface TurnPoint {
    readonly nodeIndex: number;
    readonly maneuver: TurnManeuver;
  }

  const turns: TurnPoint[] = [];
  for (let i = 1; i < lastIdx; i++) {
    const prev = pathNodes[i - 1];
    const curr = pathNodes[i];
    const next = pathNodes[i + 1];
    if (!prev || !curr || !next) continue;
    const maneuver = classifyTurnAngle(
      { x: curr.x - prev.x, y: curr.y - prev.y },
      { x: next.x - curr.x, y: next.y - curr.y },
    );
    if (maneuver !== 'straight') {
      turns.push({ nodeIndex: i, maneuver });
    }
  }

  const steps: NavigationStep[] = [];
  const firstTurnIdx = turns[0]?.nodeIndex ?? lastIdx;
  const leg0Meters = cumMeters[firstTurnIdx] ?? totalMeters;
  const leg0Display = roundDisplayMeters(leg0Meters);
  const startAngle = segAngles[0] ?? 0;

  // 1. Paso inicial 'depart'
  steps.push({
    index: steps.length,
    maneuver: 'depart',
    instruction: `Inicia el recorrido hacia ${destName} (${roundDisplayMeters(totalMeters)} m)`,
    distanceMeters: leg0Meters,
    displayDistanceMeters: leg0Display,
    point: { x: firstNode.x, y: firstNode.y },
    nodeIndex: 0,
    cumulativeDistanceMeters: 0,
    outgoingAngleRad: startAngle,
    landmark: firstNode.nombre.trim() || undefined,
  });

  // 2. Primer tramo recto fusionado (hasta el primer giro o destino)
  if (leg0Meters > 0.5) {
    const passing = findPassingLandmark(pathNodes, 0, firstTurnIdx, allBuildings);
    const straightText = passing
      ? `Continúa recto ${leg0Display} m pasando por ${passing}`
      : `Continúa recto ${leg0Display} m`;
    steps.push({
      index: steps.length,
      maneuver: 'straight',
      instruction: straightText,
      distanceMeters: leg0Meters,
      displayDistanceMeters: leg0Display,
      point: { x: firstNode.x, y: firstNode.y },
      nodeIndex: 0,
      cumulativeDistanceMeters: 0,
      outgoingAngleRad: startAngle,
      landmark: passing,
    });
  }

  // 3. Giros significativos (tramos colineales intermedios quedan fusionados)
  for (let k = 0; k < turns.length; k++) {
    const turn = turns[k];
    if (!turn) continue;
    const turnNode = pathNodes[turn.nodeIndex];
    if (!turnNode) continue;

    const nextStopIdx = turns[k + 1]?.nodeIndex ?? lastIdx;
    const turnCum = cumMeters[turn.nodeIndex] ?? 0;
    const nextCum = cumMeters[nextStopIdx] ?? totalMeters;
    const legMeters = Math.max(0, nextCum - turnCum);
    const legDisplay = roundDisplayMeters(legMeters);
    const landmark = findNearbyLandmark(turnNode, allBuildings, DEFAULT_LANDMARK_RADIUS_PX);
    const phrase = TURN_PHRASE[turn.maneuver];
    const refPart = landmark ? ` a la altura de ${landmark}` : '';
    const distPart = legMeters > 0.5 ? ` y continúa ${legDisplay} m` : '';

    steps.push({
      index: steps.length,
      maneuver: turn.maneuver,
      instruction: `${phrase}${refPart}${distPart}`,
      distanceMeters: legMeters,
      displayDistanceMeters: legDisplay,
      point: { x: turnNode.x, y: turnNode.y },
      nodeIndex: turn.nodeIndex,
      cumulativeDistanceMeters: turnCum,
      outgoingAngleRad: segAngles[turn.nodeIndex] ?? 0,
      landmark,
    });
  }

  // 4. Paso final 'arrive'
  steps.push({
    index: steps.length,
    maneuver: 'arrive',
    instruction: `Has llegado a tu destino: ${destName}`,
    distanceMeters: 0,
    displayDistanceMeters: 0,
    point: { x: destNode.x, y: destNode.y },
    nodeIndex: lastIdx,
    cumulativeDistanceMeters: totalMeters,
    outgoingAngleRad: segAngles[lastIdx - 1] ?? 0,
    landmark: destName,
  });

  return steps;
}
