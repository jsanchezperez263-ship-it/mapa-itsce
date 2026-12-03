# Mapa Interactivo ITSCe (TecNM Campus Centla)

Aplicación web progresiva (**PWA Offline-First**) de orientación estudiantil para el **Instituto Tecnológico Superior de Centla (ITSCe)**. Permite buscar trámites, oficinas y edificios sin tildes/con tolerancia a errores tipográficos, consultar fichas técnicas, calcular las `K = 3` rutas peatonales más cortas y visualizar la ubicación GPS en tiempo real sobre el plano del campus (`2350×1567 px`).

---

## Stack Técnico

- **Build & Tipado:** Vite 8 + TypeScript estricto (`strict: true`, `noUncheckedIndexedAccess: true`, cero `any`).
- **Estilos e Iconografía:** Tailwind CSS v4 compilado (`@tailwindcss/vite`) + `lucide` local.
- **Motor Espacial:** HTML5 Canvas 2D HiDPI (`devicePixelRatio`), cámara con gestos `PointerEvent` (pan + pinch-to-zoom), índice espacial en rejilla (`SpatialGrid`), ruteo **Dijkstra** con `MinHeap` + **Yen K-Shortest Paths** (`K = 3`).
- **Persistencia Híbrida & Auth:** `@supabase/supabase-js` con Row Level Security (RLS), snapshot local en `localStorage` (`itsce_campus_snapshot_v1`) y fallback estático embebido.
- **PWA Offline-First:** `manifest.webmanifest` + Service Worker (`sw.js`) generado en compilación con precaché de shell, bundles y `/imagenes/mapa.webp` (`Cache-First`), manteniendo llamadas a `*.supabase.co` en `Network-Only`.

---

## Comandos Principales

```bash
# Instalar dependencias
npm install

# Servidor de desarrollo con HMR
npm run dev

# Verificación estricta de tipos TypeScript
npm run typecheck

# Validación topológica del grafo base (75 nodos, 82 aristas, 1 componente conexa)
npm run verify:graph

# Compilación de producción + emisión de Service Worker en dist/
npm run build

# Previsualizar build de producción (con PWA activa)
npm run preview
```

---

## Configuración de Supabase y Panel Administrativo

La aplicación funciona de inmediato sin variables de entorno usando el dataset local (`Modo base`). Para habilitar datos dinámicos y el panel administrativo (`En línea`):

1. **Variables de entorno:** Copia `.env.example` a `.env.local` y asigna las credenciales públicas del proyecto:
   ```ini
   VITE_SUPABASE_URL=https://<tu-proyecto>.supabase.co
   VITE_SUPABASE_ANON_KEY=<tu-anon-public-key>
   ```
   *(Nunca coloques `service_role` ni `sb_secret_` en el cliente).*

2. **Esquema y políticas RLS:** En el **SQL Editor** de Supabase, ejecuta:
   - `supabase/migrations/001_initial_schema.sql` (tablas `campus_nodes`, `campus_edges`, `building_profiles`, `campus_offices`, `gps_calibration_points` y políticas RLS: `SELECT` público, escritura exclusiva para `authenticated`).

3. **Datos iniciales (idempotente):** Ejecuta `supabase/seed.sql` para poblar los 75 nodos, 82 aristas, 11 fichas de edificios, 8 oficinas/trámites y 3 puntos GPS base.

4. **Usuario Administrador:** En el dashboard de Supabase ve a **Authentication → Users → Add user → Create new user** e ingresa el correo institucional y contraseña. Accede en la webapp desde el botón **Admin** o navegando a `/#admin`.

---

## Calibración GPS en Campo y Simulación

1. **Calibración real en el campus:**
   - Inicia sesión en `/#admin` y abre la pestaña **GPS**.
   - Colócate físicamente en al menos **3 puntos de referencia no colineales** bien distribuidos en el plantel (ej. Entrada principal, Edificio administrativo, Zona acuícola).
   - Para cada punto: pulsa **Capturar punto en el mapa** (toca el lugar exacto en el plano), luego pulsa **Leer GPS actual** (captura `lat, lng` con `enableHighAccuracy: true`), marca **Punto activo** y guarda.
   - El panel calculará automáticamente la transformación afín 2D por mínimos cuadrados y mostrará el **error residual RMS en metros**.

2. **Modo simulación (pruebas en escritorio o sin calibrar):**
   - Pulsa **Mi ubicación** → **Simular** (o ejecuta en consola `window.__gpsSimulate(x, y, accuracyMeters)`).
   - Con la simulación activa, usa **Shift + Clic** sobre cualquier punto del plano para desplazar la posición simulada y probar el enrutamiento desde *"Mi ubicación actual (GPS)"*.
