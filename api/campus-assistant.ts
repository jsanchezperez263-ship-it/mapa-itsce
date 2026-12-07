import { GoogleGenAI, Type } from '@google/genai';

interface CampusBuildingContext {
  readonly id: string;
  readonly nombre: string;
  readonly codigo?: string;
  readonly descripcion?: string;
  readonly horario?: string;
  readonly tags?: readonly string[];
}

interface CampusOfficeContext {
  readonly nombre: string;
  readonly nodeId: string | null;
  readonly pisoOUbicacion?: string | null;
  readonly horario?: string | null;
  readonly tramites?: readonly string[];
  readonly keywords?: readonly string[];
}

interface AssistantRequestBody {
  readonly question?: unknown;
  readonly campusContext?: {
    readonly buildings?: unknown;
    readonly offices?: unknown;
  };
}

export interface AssistantResponse {
  readonly answer: string;
  readonly targetNodeId: string | null;
  readonly matchedOfficeName: string | null;
  readonly actionLabel: string | null;
}

const MAX_QUESTION_LEN = 300;
const MODEL_ID = 'gemini-2.5-flash';

const SYSTEM_INSTRUCTION = [
  'Eres el Guía IA oficial del Instituto Tecnológico Superior de Centla (ITSCe, TecNM).',
  'Responde en español claro, amable y conciso (máximo 60 palabras).',
  'Usa EXCLUSIVAMENTE el catálogo de edificios y oficinas proporcionado en el contexto JSON.',
  'Si el trámite, oficina o lugar solicitado no aparece en el catálogo, indícalo con honestidad sin inventar oficinas, horarios ni ubicaciones, y devuelve targetNodeId: null.',
  'Cuando recomiendes un lugar, targetNodeId debe ser exactamente uno de los "id" presentes en buildings.',
  'Incluye un actionLabel corto y natural si hay destino (ej. "Ir a Servicios Escolares").',
].join(' ');

function readApiKey(): string | undefined {
  const g = globalThis as { process?: { env?: Record<string, string | undefined> } };
  const raw = g.process?.env?.GEMINI_API_KEY;
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function sanitizeText(raw: string, maxLen: number): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function sanitizeBuildings(raw: unknown): CampusBuildingContext[] {
  if (!Array.isArray(raw)) return [];
  const out: CampusBuildingContext[] = [];
  for (const item of raw.slice(0, 100)) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.nombre !== 'string') continue;
    const id = sanitizeText(item.id, 60);
    const nombre = sanitizeText(item.nombre, 120);
    if (!id || !nombre) continue;
    out.push({
      id,
      nombre,
      codigo: typeof item.codigo === 'string' ? sanitizeText(item.codigo, 24) : undefined,
      descripcion: typeof item.descripcion === 'string' ? sanitizeText(item.descripcion, 240) : undefined,
      horario: typeof item.horario === 'string' ? sanitizeText(item.horario, 100) : undefined,
      tags: Array.isArray(item.tags)
        ? item.tags.filter((t): t is string => typeof t === 'string').slice(0, 12).map((t) => sanitizeText(t, 40))
        : undefined,
    });
  }
  return out;
}

function sanitizeOffices(raw: unknown): CampusOfficeContext[] {
  if (!Array.isArray(raw)) return [];
  const out: CampusOfficeContext[] = [];
  for (const item of raw.slice(0, 150)) {
    if (!isRecord(item) || typeof item.nombre !== 'string') continue;
    const nombre = sanitizeText(item.nombre, 120);
    if (!nombre) continue;
    out.push({
      nombre,
      nodeId: typeof item.nodeId === 'string' ? sanitizeText(item.nodeId, 60) : null,
      pisoOUbicacion: typeof item.pisoOUbicacion === 'string' ? sanitizeText(item.pisoOUbicacion, 120) : null,
      horario: typeof item.horario === 'string' ? sanitizeText(item.horario, 100) : null,
      tramites: Array.isArray(item.tramites)
        ? item.tramites.filter((t): t is string => typeof t === 'string').slice(0, 20).map((t) => sanitizeText(t, 80))
        : undefined,
      keywords: Array.isArray(item.keywords)
        ? item.keywords.filter((k): k is string => typeof k === 'string').slice(0, 20).map((k) => sanitizeText(k, 40))
        : undefined,
    });
  }
  return out;
}

export async function POST(request: Request): Promise<Response> {
  const apiKey = readApiKey();
  if (!apiKey) {
    return jsonResponse({ error: 'Asistente IA no configurado en este entorno.' }, 503);
  }

  let parsed: AssistantRequestBody;
  try {
    const raw: unknown = await request.json();
    if (!isRecord(raw)) return jsonResponse({ error: 'Cuerpo JSON inválido.' }, 400);
    parsed = raw as AssistantRequestBody;
  } catch {
    return jsonResponse({ error: 'No se pudo leer la solicitud JSON.' }, 400);
  }

  if (typeof parsed.question !== 'string') {
    return jsonResponse({ error: 'Falta la pregunta del usuario.' }, 400);
  }

  const rawTrimmed = parsed.question.trim();
  if (rawTrimmed.length === 0) {
    return jsonResponse({ error: 'La pregunta no puede estar vacía.' }, 400);
  }
  if (rawTrimmed.length > MAX_QUESTION_LEN) {
    return jsonResponse({ error: `La pregunta excede el límite de ${MAX_QUESTION_LEN} caracteres.` }, 400);
  }

  const question = sanitizeText(rawTrimmed, MAX_QUESTION_LEN);
  const buildings = sanitizeBuildings(parsed.campusContext?.buildings);
  const offices = sanitizeOffices(parsed.campusContext?.offices);
  const validBuildingIds = new Set(buildings.map((b) => b.id));

  const userPrompt = JSON.stringify({
    pregunta: question,
    catalogoCampus: { buildings, offices },
  });

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: MODEL_ID,
      contents: userPrompt,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: { type: Type.STRING },
            targetNodeId: { type: Type.STRING, nullable: true },
            matchedOfficeName: { type: Type.STRING, nullable: true },
            actionLabel: { type: Type.STRING, nullable: true },
          },
          required: ['answer', 'targetNodeId', 'matchedOfficeName', 'actionLabel'],
        },
      },
    });

    const text = response.text;
    if (!text) {
      return jsonResponse({ error: 'Respuesta vacía del modelo.' }, 502);
    }

    const rawResult: unknown = JSON.parse(text);
    if (!isRecord(rawResult) || typeof rawResult.answer !== 'string') {
      return jsonResponse({ error: 'Formato de respuesta inesperado.' }, 502);
    }

    const candidateNodeId =
      typeof rawResult.targetNodeId === 'string' && validBuildingIds.has(rawResult.targetNodeId)
        ? rawResult.targetNodeId
        : null;

    const result: AssistantResponse = {
      answer: rawResult.answer.trim(),
      targetNodeId: candidateNodeId,
      matchedOfficeName: typeof rawResult.matchedOfficeName === 'string' ? rawResult.matchedOfficeName.trim() || null : null,
      actionLabel:
        candidateNodeId && typeof rawResult.actionLabel === 'string' && rawResult.actionLabel.trim().length > 0
          ? rawResult.actionLabel.trim()
          : candidateNodeId
            ? 'Trazar ruta ahora'
            : null,
    };

    return jsonResponse(result, 200);
  } catch {
    return jsonResponse({ error: 'No fue posible consultar al asistente IA en este momento.' }, 502);
  }
}
