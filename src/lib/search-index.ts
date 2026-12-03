import type { BuildingProfile, CampusDataset, CampusNode, CampusOffice } from '../types/map';

export type SearchResultKind = 'tramite' | 'oficina' | 'edificio';

export interface SearchResult {
  readonly id: string;
  readonly kind: SearchResultKind;
  readonly title: string;
  readonly subtitle: string;
  readonly nodeId: string;
  readonly horario: string | null;
  readonly officeId?: string;
  readonly highlightedTramite?: string;
  readonly score: number;
}

export interface QuickAccessChip {
  readonly id: string;
  readonly label: string;
  readonly nodeId: string;
  readonly officeId?: string;
  readonly query: string;
}

export interface CampusSearchIndex {
  search(query: string, limit?: number): SearchResult[];
  getQuickChips(): QuickAccessChip[];
}

interface IndexedEntry {
  readonly id: string;
  readonly kind: SearchResultKind;
  readonly title: string;
  readonly subtitle: string;
  readonly nodeId: string;
  readonly horario: string | null;
  readonly officeId?: string;
  readonly highlightedTramite?: string;
  readonly normTitle: string;
  readonly normSecondary: string;
  readonly normTitleWords: readonly string[];
  readonly normSecondaryWords: readonly string[];
}

/** Normaliza texto: elimina diacríticos/tildes, convierte a minúsculas y colapsa espacios. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s/.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Distancia de Levenshtein acotada a 1 edición (tolerancia rápida a typos de 1 carácter). */
function withinOneEdit(a: string, b: string): boolean {
  const lenDiff = Math.abs(a.length - b.length);
  if (lenDiff > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      edits++;
      if (edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

function tokenMatchesEntry(token: string, entry: IndexedEntry): number {
  if (entry.normTitle.includes(token)) return 3;
  if (token.length >= 4) {
    for (const word of entry.normTitleWords) {
      if (word.length >= 4 && withinOneEdit(token, word)) return 2;
    }
  }
  if (entry.normSecondary.includes(token)) return 1;
  if (token.length >= 4) {
    for (const word of entry.normSecondaryWords) {
      if (word.length >= 4 && withinOneEdit(token, word)) return 1;
    }
  }
  return 0;
}

function scoreEntry(normQuery: string, tokens: readonly string[], entry: IndexedEntry): number {
  if (entry.normTitle === normQuery) return 140;
  let score = 0;

  if (entry.normTitle.startsWith(normQuery)) score += 105;
  else if (entry.normTitle.includes(normQuery)) score += 80;
  else if (entry.normSecondary.includes(normQuery)) score += 50;

  let matchedTokens = 0;
  for (const token of tokens) {
    const m = tokenMatchesEntry(token, entry);
    if (m > 0) {
      matchedTokens++;
      score += m === 3 ? 28 : m === 2 ? 20 : 12;
    }
  }

  // Todos los tokens deben coincidir (exacto o difuso) para evitar ruido
  if (matchedTokens < tokens.length) return 0;

  // Prioridad semántica leve: trámites y oficinas primero cuando el usuario busca servicios
  if (entry.kind === 'tramite') score += 6;
  else if (entry.kind === 'oficina') score += 4;

  return score;
}

function buildWords(text: string): string[] {
  return text.split(/[\s/.-]+/).filter((w) => w.length > 0);
}

const QUICK_CHIP_PRESETS: ReadonlyArray<{
  readonly id: string;
  readonly label: string;
  readonly query: string;
  readonly officeMatch: readonly string[];
  readonly fallbackNodeId: string;
}> = [
  {
    id: 'chip-escolares',
    label: 'Servicios Escolares',
    query: 'Servicios Escolares',
    officeMatch: ['servicios escolares', 'escolares'],
    fallbackNodeId: 'admin',
  },
  {
    id: 'chip-caja',
    label: 'Caja',
    query: 'Caja',
    officeMatch: ['caja', 'recursos financieros'],
    fallbackNodeId: 'admin',
  },
  {
    id: 'chip-cedes',
    label: 'CEDES / Vinculación',
    query: 'CEDES',
    officeMatch: ['cedes', 'vinculacion'],
    fallbackNodeId: 'cdti',
  },
  {
    id: 'chip-biblioteca',
    label: 'Biblioteca',
    query: 'Biblioteca',
    officeMatch: ['biblioteca'],
    fallbackNodeId: 'info',
  },
  {
    id: 'chip-direccion',
    label: 'Dirección',
    query: 'Dirección',
    officeMatch: ['direccion academica', 'direccion'],
    fallbackNodeId: 'admin',
  },
];

/** Construye un índice de búsqueda normalizado en memoria a partir del `CampusDataset`. */
export function createSearchIndex(dataset: CampusDataset): CampusSearchIndex {
  const buildingsById = new Map<string, CampusNode>();
  for (const node of dataset.graph.nodes) {
    if (node.tipo === 'edificio') buildingsById.set(node.id, node);
  }

  const profilesByNode = new Map<string, BuildingProfile>();
  for (const profile of dataset.profiles) {
    profilesByNode.set(profile.nodeId, profile);
  }

  const activeOffices: CampusOffice[] = dataset.offices.filter(
    (o) => o.activa && o.nodeId !== null && buildingsById.has(o.nodeId),
  );

  const entries: IndexedEntry[] = [];

  // 1. Trámites y Oficinas
  for (const office of activeOffices) {
    const nodeId = office.nodeId as string;
    const building = buildingsById.get(nodeId) as CampusNode;
    const profile = profilesByNode.get(nodeId);
    const horario = office.horario || profile?.horario || null;
    const officeSubtitle = office.pisoOUbicacion
      ? `${building.nombre} · ${office.pisoOUbicacion}`
      : building.nombre;

    const officeSecondaryRaw = [
      building.nombre,
      building.codigo ?? '',
      office.pisoOUbicacion ?? '',
      ...office.tramites,
      ...office.keywords,
    ].join(' ');
    const normOfficeTitle = normalizeText(office.nombre);
    const normOfficeSec = normalizeText(officeSecondaryRaw);

    entries.push({
      id: `oficina:${office.id}`,
      kind: 'oficina',
      title: office.nombre,
      subtitle: officeSubtitle,
      nodeId,
      horario,
      officeId: office.id,
      normTitle: normOfficeTitle,
      normSecondary: normOfficeSec,
      normTitleWords: buildWords(normOfficeTitle),
      normSecondaryWords: buildWords(normOfficeSec),
    });

    for (const tramite of office.tramites) {
      const normTramite = normalizeText(tramite);
      if (!normTramite) continue;
      const tramiteSecRaw = [
        office.nombre,
        building.nombre,
        building.codigo ?? '',
        office.pisoOUbicacion ?? '',
        ...office.keywords,
      ].join(' ');
      const normTramiteSec = normalizeText(tramiteSecRaw);
      entries.push({
        id: `tramite:${office.id}:${normTramite}`,
        kind: 'tramite',
        title: tramite,
        subtitle: `${office.nombre} · ${building.nombre}`,
        nodeId,
        horario,
        officeId: office.id,
        highlightedTramite: tramite,
        normTitle: normTramite,
        normSecondary: normTramiteSec,
        normTitleWords: buildWords(normTramite),
        normSecondaryWords: buildWords(normTramiteSec),
      });
    }
  }

  // 2. Edificios
  for (const building of buildingsById.values()) {
    const profile = profilesByNode.get(building.id);
    const subtitleParts = [building.codigo, profile?.responsable].filter((s): s is string => Boolean(s));
    const subtitle = subtitleParts.length > 0 ? subtitleParts.join(' · ') : 'Área del campus';
    const normTitle = normalizeText(building.nombre);
    const secRaw = [
      building.codigo ?? '',
      profile?.descripcion ?? '',
      profile?.responsable ?? '',
      ...(profile?.tags ?? []),
    ].join(' ');
    const normSec = normalizeText(secRaw);

    entries.push({
      id: `edificio:${building.id}`,
      kind: 'edificio',
      title: building.nombre,
      subtitle,
      nodeId: building.id,
      horario: profile?.horario || null,
      normTitle,
      normSecondary: normSec,
      normTitleWords: buildWords(normTitle),
      normSecondaryWords: buildWords(normSec),
    });
  }

  // 3. Chips de accesos rápidos resueltos dinámicamente al nodeId actual
  const quickChips: QuickAccessChip[] = [];
  for (const preset of QUICK_CHIP_PRESETS) {
    const matchedOffice = activeOffices.find((office) => {
      const normName = normalizeText(office.nombre);
      return preset.officeMatch.some((needle) => normName.includes(needle));
    });
    const resolvedNodeId = matchedOffice?.nodeId ?? preset.fallbackNodeId;
    if (!buildingsById.has(resolvedNodeId)) continue;
    quickChips.push({
      id: preset.id,
      label: preset.label,
      nodeId: resolvedNodeId,
      officeId: matchedOffice?.id,
      query: preset.query,
    });
  }

  return {
    search(query: string, limit = 12): SearchResult[] {
      const normQuery = normalizeText(query);
      if (!normQuery) return [];
      const tokens = normQuery.split(' ').filter((t) => t.length > 0);
      if (tokens.length === 0) return [];

      const scored: SearchResult[] = [];
      for (const entry of entries) {
        const score = scoreEntry(normQuery, tokens, entry);
        if (score <= 0) continue;
        scored.push({
          id: entry.id,
          kind: entry.kind,
          title: entry.title,
          subtitle: entry.subtitle,
          nodeId: entry.nodeId,
          horario: entry.horario,
          officeId: entry.officeId,
          highlightedTramite: entry.highlightedTramite,
          score,
        });
      }

      scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.title.localeCompare(b.title, 'es');
      });

      return scored.slice(0, limit);
    },

    getQuickChips(): QuickAccessChip[] {
      return quickChips;
    },
  };
}
