import { GoogleGenAI, Type } from '@google/genai';

interface OfficeEnrichRequest {
  readonly mode: 'office';
  readonly nombre?: unknown;
  readonly edificio?: unknown;
  readonly tramitesActuales?: unknown;
}

interface BuildingEnrichRequest {
  readonly mode: 'building';
  readonly nombre?: unknown;
  readonly codigo?: unknown;
  readonly oficinasAsociadas?: unknown;
}

const MODEL_ID = 'gemini-2.5-flash';

function getEnv(key: string): string | undefined {
  const g = globalThis as { process?: { env?: Record<string, string | undefined> } };
  const val = g.process?.env?.[key];
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;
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

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeStringList(raw: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw.slice(0, maxItems)) {
    const clean = sanitizeText(item, maxLen);
    if (clean) out.push(clean);
  }
  return out;
}

/** Verifica el token Bearer de Supabase Auth contra `GET /auth/v1/user` antes de consumir cuota de IA. */
async function verifySupabaseAdminToken(request: Request): Promise<{ ok: true } | { ok: false; response: Response }> {
  const authHeader = request.headers.get('authorization') ?? request.headers.get('Authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const token = match?.[1]?.trim();

  if (!token) {
    return {
      ok: false,
      response: jsonResponse({ error: 'No autorizado: se requiere sesión administrativa activa.' }, 401),
    };
  }

  const supabaseUrl = getEnv('SUPABASE_URL') ?? getEnv('VITE_SUPABASE_URL');
  const supabaseAnonKey = getEnv('SUPABASE_ANON_KEY') ?? getEnv('VITE_SUPABASE_ANON_KEY');

  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Configuración de Supabase ausente en el servidor.' }, 503),
    };
  }

  try {
    const userEndpoint = `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`;
    const authRes = await fetch(userEndpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
      },
    });

    if (!authRes.ok) {
      return {
        ok: false,
        response: jsonResponse({ error: 'Sesión inválida o expirada. Inicia sesión nuevamente.' }, 401),
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: 'No fue posible verificar la sesión con Supabase Auth.' }, 503),
    };
  }
}

export async function POST(request: Request): Promise<Response> {
  // 1. Verificar sesión autenticada obligatoria antes de usar Gemini
  const authCheck = await verifySupabaseAdminToken(request);
  if (!authCheck.ok) return authCheck.response;

  const apiKey = getEnv('GEMINI_API_KEY');
  if (!apiKey) {
    return jsonResponse({ error: 'Asistente IA no configurado en el servidor.' }, 503);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Cuerpo JSON inválido.' }, 400);
  }

  if (!isRecord(body) || (body.mode !== 'office' && body.mode !== 'building')) {
    return jsonResponse({ error: 'Modo inválido. Se esperaba "office" o "building".' }, 400);
  }

  const ai = new GoogleGenAI({ apiKey });

  try {
    if (body.mode === 'office') {
      const req = body as unknown as OfficeEnrichRequest;
      const nombre = sanitizeText(req.nombre, 120);
      if (!nombre) {
        return jsonResponse({ error: 'Ingresa primero el nombre de la oficina.' }, 400);
      }
      const edificio = sanitizeText(req.edificio, 120);
      const tramitesActuales = sanitizeStringList(req.tramitesActuales, 20, 80);

      const response = await ai.models.generateContent({
        model: MODEL_ID,
        contents: JSON.stringify({ nombre, edificio: edificio || null, tramitesActuales }),
        config: {
          systemInstruction: [
            'Eres un asistente editorial institucional para un Instituto Tecnológico del TecNM (ITSCe).',
            'A partir del nombre de una oficina universitaria, su edificio y sus trámites actuales:',
            '1) Sugiere entre 4 y 6 trámites estudiantiles/administrativos concretos en español (tramitesSugeridos).',
            '2) Genera entre 6 y 10 palabras clave de búsqueda en minúsculas y sin tildes (keywords), incluyendo sinónimos coloquiales estudiantiles.',
            '3) Sugiere una ubicación interna breve plausible como ejemplo editable (ubicacionSugerida, ej. "Planta Baja, Ventanilla de Atención").',
          ].join(' '),
          temperature: 0.3,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              tramitesSugeridos: { type: Type.ARRAY, items: { type: Type.STRING } },
              keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              ubicacionSugerida: { type: Type.STRING },
            },
            required: ['tramitesSugeridos', 'keywords', 'ubicacionSugerida'],
          },
        },
      });

      const text = response.text;
      if (!text) return jsonResponse({ error: 'Respuesta vacía de IA.' }, 502);
      const parsed: unknown = JSON.parse(text);
      if (!isRecord(parsed)) return jsonResponse({ error: 'Formato inesperado de IA.' }, 502);

      return jsonResponse({
        tramitesSugeridos: sanitizeStringList(parsed.tramitesSugeridos, 8, 80),
        keywords: sanitizeStringList(parsed.keywords, 12, 40).map((k) => k.toLowerCase()),
        ubicacionSugerida: sanitizeText(parsed.ubicacionSugerida, 100),
      });
    }

    // mode === 'building'
    const req = body as unknown as BuildingEnrichRequest;
    const nombre = sanitizeText(req.nombre, 120);
    if (!nombre) {
      return jsonResponse({ error: 'Ingresa primero el nombre del edificio.' }, 400);
    }
    const codigo = sanitizeText(req.codigo, 24);
    const oficinasAsociadas = sanitizeStringList(req.oficinasAsociadas, 25, 100);

    const response = await ai.models.generateContent({
      model: MODEL_ID,
      contents: JSON.stringify({ nombre, codigo: codigo || null, oficinasAsociadas }),
      config: {
        systemInstruction: [
          'Eres un redactor institucional del Instituto Tecnológico Superior de Centla (ITSCe, TecNM).',
          'Redacta una descripción institucional clara, objetiva y útil en español de entre 15 y 25 palabras para la ficha técnica del edificio, considerando su nombre, código y oficinas alojadas.',
          'Además, genera entre 4 y 6 etiquetas cortas en minúsculas y sin tildes (tags) para búsqueda.',
        ].join(' '),
        temperature: 0.3,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            descripcion: { type: Type.STRING },
            tags: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['descripcion', 'tags'],
        },
      },
    });

    const text = response.text;
    if (!text) return jsonResponse({ error: 'Respuesta vacía de IA.' }, 502);
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed)) return jsonResponse({ error: 'Formato inesperado de IA.' }, 502);

    return jsonResponse({
      descripcion: sanitizeText(parsed.descripcion, 260),
      tags: sanitizeStringList(parsed.tags, 8, 36).map((t) => t.toLowerCase()),
    });
  } catch {
    return jsonResponse({ error: 'No se pudo generar el contenido con IA en este momento.' }, 502);
  }
}
