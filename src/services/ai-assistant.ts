import { createSearchIndex, normalizeText } from '../lib/search-index';
import type { BuildingProfile, CampusDataset } from '../types/map';

export interface AssistantResponse {
  readonly answer: string;
  readonly targetNodeId: string | null;
  readonly matchedOfficeName: string | null;
  readonly actionLabel: string | null;
  /** Indica si la respuesta vino del servidor Gemini o del fallback offline local */
  readonly mode?: 'ai' | 'offline';
}

const ASSISTANT_ENDPOINT = '/api/campus-assistant';
const ADMIN_ENRICH_ENDPOINT = '/api/admin-enrich';
const REQUEST_TIMEOUT_MS = 8000;
const ADMIN_ENRICH_TIMEOUT_MS = 10000;
const MAX_QUESTION_LENGTH = 300;

export interface OfficeEnrichResult {
  readonly tramitesSugeridos: string[];
  readonly keywords: string[];
  readonly ubicacionSugerida: string;
}

export interface BuildingEnrichResult {
  readonly descripcion: string;
  readonly tags: string[];
}

export type AdminEnrichResponse<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: string };

const STOP_WORDS = new Set([
  'hola',
  'buenos',
  'buenas',
  'dias',
  'tardes',
  'soy',
  'nuevo',
  'ingreso',
  'necesito',
  'quiero',
  'donde',
  'puedo',
  'hacer',
  'como',
  'voy',
  'para',
  'una',
  'uno',
  'unos',
  'unas',
  'con',
  'del',
  'las',
  'los',
  'que',
  'por',
  'favor',
  'esta',
  'estan',
  'hay',
  'mi',
  'mis',
  'me',
  'al',
  'el',
  'la',
  'en',
  'de',
  'un',
  'ir',
  'a',
  'y',
  'o',
]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function buildCompactContext(dataset: CampusDataset) {
  const profilesByNode = new Map<string, BuildingProfile>(dataset.profiles.map((p) => [p.nodeId, p]));

  const buildings = dataset.graph.nodes
    .filter((n) => n.tipo === 'edificio')
    .map((n) => {
      const profile = profilesByNode.get(n.id);
      return {
        id: n.id,
        nombre: n.nombre,
        codigo: n.codigo,
        descripcion: profile?.descripcion,
        horario: profile?.horario,
        tags: profile?.tags,
      };
    });

  const offices = dataset.offices
    .filter((o) => o.activa)
    .map((o) => ({
      nombre: o.nombre,
      nodeId: o.nodeId,
      pisoOUbicacion: o.pisoOUbicacion,
      horario: o.horario,
      tramites: o.tramites,
      keywords: o.keywords,
    }));

  return { buildings, offices };
}

/** Fallback local determinista usando `createSearchIndex()` cuando no hay red o el endpoint falla. */
export function resolveAssistantOffline(question: string, dataset: CampusDataset): AssistantResponse {
  const searchIndex = createSearchIndex(dataset);

  // 1. Intento directo con la consulta completa
  let results = searchIndex.search(question, 5);

  // 2. Si es una pregunta larga en lenguaje natural, extraer tokens significativos
  if (results.length === 0) {
    const tokens = normalizeText(question)
      .split(' ')
      .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));

    // Probar pares consecutivos (ej. "servicio social", "constancia estudios") y luego tokens individuales
    for (let i = 0; i < tokens.length - 1 && results.length === 0; i++) {
      const bigram = `${tokens[i]} ${tokens[i + 1]}`;
      results = searchIndex.search(bigram, 5);
    }
    if (results.length === 0) {
      for (const token of tokens) {
        const hits = searchIndex.search(token, 5);
        if (hits.length > 0) {
          results = hits;
          break;
        }
      }
    }
  }

  const top = results[0];
  if (!top) {
    return {
      answer:
        'No encontré ese trámite o área en el catálogo local del ITSCe. Prueba preguntar por Servicios Escolares, Caja, Biblioteca, Servicio Social o CEDES.',
      targetNodeId: null,
      matchedOfficeName: null,
      actionLabel: null,
      mode: 'offline',
    };
  }

  const building = dataset.graph.nodes.find((n) => n.id === top.nodeId);
  const office = top.officeId ? dataset.offices.find((o) => o.id === top.officeId) : undefined;
  const buildingName = building?.nombre ?? top.subtitle;
  const horarioPart = top.horario ? ` Horario: ${top.horario}.` : '';

  if (top.kind === 'tramite' && office) {
    const ubic = office.pisoOUbicacion ? ` (${office.pisoOUbicacion})` : '';
    return {
      answer: `Para "${top.title}", acude a ${office.nombre} en ${buildingName}${ubic}.${horarioPart}`,
      targetNodeId: top.nodeId,
      matchedOfficeName: office.nombre,
      actionLabel: `Ir a ${office.nombre}`,
      mode: 'offline',
    };
  }

  if (top.kind === 'oficina' && office) {
    const ubic = office.pisoOUbicacion ? ` (${office.pisoOUbicacion})` : '';
    return {
      answer: `${office.nombre} se encuentra en ${buildingName}${ubic}.${horarioPart}`,
      targetNodeId: top.nodeId,
      matchedOfficeName: office.nombre,
      actionLabel: `Ir a ${office.nombre}`,
      mode: 'offline',
    };
  }

  return {
    answer: `Puedes dirigirte a ${buildingName}.${horarioPart}`,
    targetNodeId: top.nodeId,
    matchedOfficeName: null,
    actionLabel: `Ir a ${buildingName}`,
    mode: 'offline',
  };
}

/**
 * Consulta al asistente IA (`/api/campus-assistant`) con timeout de 8 s
 * y fallback automático al buscador local cuando no haya red o el servicio responda con error.
 */
export async function askCampusAssistant(question: string, dataset: CampusDataset): Promise<AssistantResponse> {
  const trimmed = question.trim().slice(0, MAX_QUESTION_LENGTH);
  if (!trimmed) {
    return {
      answer: 'Escribe una pregunta sobre trámites, oficinas o edificios del campus.',
      targetNodeId: null,
      matchedOfficeName: null,
      actionLabel: null,
      mode: 'offline',
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return resolveAssistantOffline(trimmed, dataset);
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(ASSISTANT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: trimmed,
        campusContext: buildCompactContext(dataset),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return resolveAssistantOffline(trimmed, dataset);
    }

    const raw: unknown = await response.json();
    if (!isRecord(raw) || typeof raw.answer !== 'string') {
      return resolveAssistantOffline(trimmed, dataset);
    }

    const validNodeIds = new Set(dataset.graph.nodes.filter((n) => n.tipo === 'edificio').map((n) => n.id));
    const targetNodeId =
      typeof raw.targetNodeId === 'string' && validNodeIds.has(raw.targetNodeId) ? raw.targetNodeId : null;

    return {
      answer: raw.answer.trim(),
      targetNodeId,
      matchedOfficeName: typeof raw.matchedOfficeName === 'string' ? raw.matchedOfficeName : null,
      actionLabel: typeof raw.actionLabel === 'string' ? raw.actionLabel : targetNodeId ? 'Trazar ruta ahora' : null,
      mode: 'ai',
    };
  } catch {
    return resolveAssistantOffline(trimmed, dataset);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

async function postAdminEnrich(
  payload: Record<string, unknown>,
  accessToken: string,
): Promise<AdminEnrichResponse<Record<string, unknown>>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, error: 'Sin conexión a internet. Puedes completar los campos manualmente.' };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), ADMIN_ENRICH_TIMEOUT_MS);

  try {
    const res = await fetch(ADMIN_ENRICH_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const raw: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const msg =
        isRecord(raw) && typeof raw.error === 'string'
          ? raw.error
          : res.status === 503
            ? 'Servicio de IA no disponible en este entorno. Edita manualmente.'
            : 'No fue posible autocompletar con IA.';
      return { ok: false, error: msg };
    }

    if (!isRecord(raw)) {
      return { ok: false, error: 'Respuesta inválida del asistente editorial.' };
    }
    return { ok: true, data: raw };
  } catch {
    return { ok: false, error: 'Servicio de IA no disponible en este momento. Puedes editar manualmente.' };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function enrichOfficeWithAi(
  input: { readonly nombre: string; readonly edificio: string | null; readonly tramitesActuales: readonly string[] },
  accessToken: string,
): Promise<AdminEnrichResponse<OfficeEnrichResult>> {
  const res = await postAdminEnrich(
    {
      mode: 'office',
      nombre: input.nombre,
      edificio: input.edificio,
      tramitesActuales: input.tramitesActuales,
    },
    accessToken,
  );
  if (!res.ok) return res;

  const tramitesSugeridos = Array.isArray(res.data.tramitesSugeridos)
    ? res.data.tramitesSugeridos.filter((t): t is string => typeof t === 'string')
    : [];
  const keywords = Array.isArray(res.data.keywords)
    ? res.data.keywords.filter((k): k is string => typeof k === 'string')
    : [];
  const ubicacionSugerida = typeof res.data.ubicacionSugerida === 'string' ? res.data.ubicacionSugerida : '';

  return {
    ok: true,
    data: { tramitesSugeridos, keywords, ubicacionSugerida },
  };
}

export async function enrichBuildingWithAi(
  input: { readonly nombre: string; readonly codigo: string | null; readonly oficinasAsociadas: readonly string[] },
  accessToken: string,
): Promise<AdminEnrichResponse<BuildingEnrichResult>> {
  const res = await postAdminEnrich(
    {
      mode: 'building',
      nombre: input.nombre,
      codigo: input.codigo,
      oficinasAsociadas: input.oficinasAsociadas,
    },
    accessToken,
  );
  if (!res.ok) return res;

  const descripcion = typeof res.data.descripcion === 'string' ? res.data.descripcion : '';
  const tags = Array.isArray(res.data.tags)
    ? res.data.tags.filter((t): t is string => typeof t === 'string')
    : [];

  return {
    ok: true,
    data: { descripcion, tags },
  };
}
