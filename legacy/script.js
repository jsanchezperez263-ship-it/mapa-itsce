/* ---------- 0. NAVEGACIÓN ENTRE PANTALLAS ---------- */
(function () {
  function mostrarAviso(mensaje) {
    let aviso = document.getElementById("avisoError");
    if (!aviso) {
      aviso = document.createElement("div");
      aviso.id = "avisoError";
      aviso.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:9999;background:#be123c;color:#fff;font:13px system-ui,Arial;padding:8px 12px;text-align:center";
      document.body.appendChild(aviso);
    }
    aviso.textContent = "Error en la página: " + mensaje + "  (mándame una captura de este aviso)";
  }

  function mostrarPantalla() {
    const actual = location.hash === "#mapa" ? "Mapa" : "Inicio";
    ["Inicio", "Mapa"].forEach(nombre => {
      document.getElementById("pantalla" + nombre).hidden = nombre !== actual;
    });
    window.scrollTo(0, 0);
    if (actual === "Mapa" && window.__alMostrarMapa) {
      try { window.__alMostrarMapa(); } catch (error) { mostrarAviso(error.message); }
    }
    if (window.lucide) { try { lucide.createIcons(); } catch (error) {} }
  }

  window.__pantalla = mostrarPantalla;
  window.__aviso = mostrarAviso;
  window.addEventListener("hashchange", mostrarPantalla);
  window.addEventListener("error", evento => mostrarAviso(evento.message));
  document.getElementById("btnIniciar").addEventListener("click", evento => {
    evento.preventDefault();
    location.hash = "#mapa";
    mostrarPantalla();
  });
  mostrarPantalla();
})();


/* ---------- 1. DATOS DEL PLANTEL ----------
   nodos:   puntos con su posición (x, y) en píxeles sobre el plano.
            Si "nombre" está vacío es un cruce o esquina.
   aristas: pares de ids que están unidos por un camino. */
let datos = {
  "nodos": [
    {"id": "entrada", "x": 750, "y": 1008, "nombre": "Entrada principal"},
    {"id": "admin", "x": 999, "y": 668, "nombre": "Edificio administrativo"},
    {"id": "edifA", "x": 949, "y": 786, "nombre": "Edificio A"},
    {"id": "edifB", "x": 874, "y": 718, "nombre": "Edificio B"},
    {"id": "cdti", "x": 1095, "y": 797, "nombre": "CDTI"},
    {"id": "cafe", "x": 864, "y": 601, "nombre": "Cafetería"},
    {"id": "usos", "x": 849, "y": 546, "nombre": "Cancha de usos múltiples"},
    {"id": "futbol", "x": 725, "y": 548, "nombre": "Cancha de fútbol"},
    {"id": "caseta", "x": 587, "y": 493, "nombre": "Caseta de vigilancia"},
    {"id": "info", "x": 748, "y": 789, "nombre": "Centro de información"},
    {"id": "explanada", "x": 937, "y": 835, "nombre": "Explanada cívica"},
    {"id": "estac", "x": 785, "y": 895, "nombre": "Estacionamiento"},
    {"id": "servicios", "x": 1102, "y": 588, "nombre": "Servicios generales"},
    {"id": "taller", "x": 1136, "y": 587, "nombre": "Taller electromecánico"},
    {"id": "multi", "x": 1229, "y": 750, "nombre": "Edificio multidisciplinario"},
    {"id": "quimica", "x": 1379, "y": 694, "nombre": "Laboratorio de química ambiental"},
    {"id": "alevines", "x": 1564, "y": 448, "nombre": "Plataforma de alevines"},
    {"id": "carpa", "x": 1715, "y": 369, "nombre": "Proyecto piloto de carpa"},
    {"id": "lagnat", "x": 1624, "y": 157, "nombre": "Laguna de especies nativas"},
    {"id": "lagox", "x": 1507, "y": 260, "nombre": "Laguna de oxidación"},
    {"id": "acuicola", "x": 1771, "y": 496, "nombre": "Zona acuícola"},
    {"id": "r1", "x": 911, "y": 611, "nombre": ""},
    {"id": "r2", "x": 912, "y": 624, "nombre": ""},
    {"id": "r3", "x": 823, "y": 616, "nombre": ""},
    {"id": "r4", "x": 821, "y": 596, "nombre": ""},
    {"id": "r5", "x": 898, "y": 627, "nombre": ""},
    {"id": "r6", "x": 941, "y": 918, "nombre": ""},
    {"id": "r7", "x": 1001, "y": 842, "nombre": ""},
    {"id": "r8", "x": 832, "y": 660, "nombre": ""},
    {"id": "r9", "x": 847, "y": 661, "nombre": ""},
    {"id": "r10", "x": 1118, "y": 836, "nombre": ""},
    {"id": "r11", "x": 817, "y": 731, "nombre": ""},
    {"id": "r12", "x": 820, "y": 663, "nombre": ""},
    {"id": "r13", "x": 1651, "y": 453, "nombre": ""},
    {"id": "r14", "x": 1676, "y": 500, "nombre": ""},
    {"id": "r15", "x": 867, "y": 646, "nombre": ""},
    {"id": "r16", "x": 736, "y": 1005, "nombre": ""},
    {"id": "r17", "x": 903, "y": 750, "nombre": ""},
    {"id": "r18", "x": 947, "y": 763, "nombre": ""},
    {"id": "r19", "x": 1497, "y": 131, "nombre": ""},
    {"id": "r20", "x": 1596, "y": 350, "nombre": ""},
    {"id": "r21", "x": 896, "y": 661, "nombre": ""},
    {"id": "r22", "x": 870, "y": 663, "nombre": ""},
    {"id": "r23", "x": 996, "y": 904, "nombre": ""},
    {"id": "r24", "x": 1564, "y": 689, "nombre": ""},
    {"id": "r25", "x": 929, "y": 645, "nombre": ""},
    {"id": "r26", "x": 1031, "y": 708, "nombre": ""},
    {"id": "r27", "x": 1064, "y": 691, "nombre": ""},
    {"id": "r28", "x": 860, "y": 623, "nombre": ""},
    {"id": "r29", "x": 999, "y": 708, "nombre": ""},
    {"id": "r30", "x": 894, "y": 639, "nombre": ""},
    {"id": "r31", "x": 948, "y": 697, "nombre": ""},
    {"id": "r32", "x": 1775, "y": 237, "nombre": ""},
    {"id": "r33", "x": 605, "y": 526, "nombre": ""},
    {"id": "r34", "x": 634, "y": 648, "nombre": ""},
    {"id": "r36", "x": 1131, "y": 631, "nombre": ""},
    {"id": "r37", "x": 790, "y": 737, "nombre": ""},
    {"id": "r38", "x": 439, "y": 1446, "nombre": ""},
    {"id": "r39", "x": 832, "y": 1309, "nombre": ""},
    {"id": "r40", "x": 937, "y": 674, "nombre": ""},
    {"id": "r41", "x": 1172, "y": 629, "nombre": ""},
    {"id": "r42", "x": 820, "y": 663, "nombre": ""},
    {"id": "r43", "x": 660, "y": 719, "nombre": ""},
    {"id": "r44", "x": 725, "y": 740, "nombre": ""},
    {"id": "r45", "x": 754, "y": 740, "nombre": ""},
    {"id": "r46", "x": 1093, "y": 627, "nombre": ""},
    {"id": "v1", "x": 875, "y": 745, "nombre": ""},
    {"id": "v2", "x": 1093, "y": 836, "nombre": ""},
    {"id": "v3", "x": 817, "y": 971, "nombre": ""},
    {"id": "v4", "x": 1257, "y": 806, "nombre": ""},
    {"id": "v5", "x": 1399, "y": 754, "nombre": ""},
    {"id": "v6", "x": 1478, "y": 418, "nombre": ""},
    {"id": "v7", "x": 1630, "y": 321, "nombre": ""},
    {"id": "v8", "x": 1538, "y": 204, "nombre": ""},
    {"id": "v9", "x": 1563, "y": 270, "nombre": ""},
    {"id": "acc_sur", "x": 692, "y": 735, "nombre": ""}
  ],
  "aristas": [
    ["acuicola", "r14"],
    ["admin", "r29"],
    ["alevines", "v6"],
    ["cafe", "r28"],
    ["carpa", "v7"],
    ["caseta", "r33"],
    ["cdti", "v2"],
    ["edifA", "r18"],
    ["edifB", "v1"],
    ["r22", "edifB"],
    ["explanada", "r7"],
    ["entrada", "r16"],
    ["estac", "v3"],
    ["explanada", "edifA"],
    ["futbol", "r33"],
    ["info", "r45"],
    ["lagnat", "v8"],
    ["lagox", "v9"],
    ["multi", "v4"],
    ["quimica", "v5"],
    ["r1", "r2"],
    ["r10", "v2"],
    ["r11", "r12"],
    ["r11", "r37"],
    ["r11", "r42"],
    ["r12", "r21"],
    ["r13", "r14"],
    ["r13", "r20"],
    ["r15", "r21"],
    ["r15", "r28"],
    ["r15", "r5"],
    ["r15", "r9"],
    ["r16", "r39"],
    ["r16", "v3"],
    ["r17", "r18"],
    ["r17", "v1"],
    ["r19", "v8"],
    ["r2", "r25"],
    ["r2", "r5"],
    ["r20", "v6"],
    ["r20", "v7"],
    ["r20", "v9"],
    ["r21", "r22"],
    ["r21", "r30"],
    ["r21", "r8"],
    ["r23", "r6"],
    ["r23", "v4"],
    ["r24", "v5"],
    ["r25", "r40"],
    ["r26", "r27"],
    ["r26", "r29"],
    ["r27", "r36"],
    ["r27", "r41"],
    ["r28", "r3"],
    ["r28", "r5"],
    ["r29", "r31"],
    ["r29", "r7"],
    ["r3", "r4"],
    ["r3", "r42"],
    ["r30", "r5"],
    ["r31", "r40"],
    ["r32", "v7"],
    ["r33", "r34"],
    ["r34", "r43"],
    ["r36", "r46"],
    ["r37", "r45"],
    ["r37", "v1"],
    ["r38", "r39"],
    ["r41", "v6"],
    ["r42", "r8"],
    ["r43", "acc_sur"],
    ["acc_sur", "r44"],
    ["futbol", "acc_sur"],
    ["r44", "r45"],
    ["r6", "r7"],
    ["r6", "v3"],
    ["r7", "v2"],
    ["r8", "r9"],
    ["servicios", "r46"],
    ["taller", "r36"],
    ["usos", "r4"],
    ["v4", "v5"],
    ["v8", "v9"]
  ]
};


/* ---------- 2. COLORES Y AJUSTES ---------- */
const COLORES = {
  ruta: "#69f916",          // ruta más corta
  rutaLarga: "#2F6DB5",     // ruta más larga (punteada)
  lugar: "#002F6C",         // puntos con nombre (Pantone 294 C)
  cruce: "#63666A",         // cruces y esquinas (Cool Gray 10 C)
  origen: "#34d399",
  destino: "#f43f5e",
  seleccion: "#facc15",     // primer punto elegido al unir caminos
  etiquetaFondo: "rgba(0, 0, 0, 0.92)",
  etiquetaTexto: "#ffffff",
};
let metrosPorPixel = 0.58;          // calibrado con la tabla de construcción del plano
const VELOCIDAD_CAMINANDO = 1.3;    // metros por segundo
const ANCHO_LIENZO = 2048;          // resolución interna del dibujo
const IMAGEN_PLANO = "imagenes/mapa.webp";   // el plano del plantel (las mascotas se cargan desde index.html)
const ZOOM_MAXIMO = 15;             // cuántas veces se puede acercar el plano
const ZOOM_INICIAL = 1;             // 1 = plano completo; < 1 acerca al cargar

// Calibración UTM, medida con las líneas de la cuadrícula del plano:
// X = 538,500 está en el píxel 598.5 y Y = 2,049,300 en el píxel 509 (600 m = 1031 px).
// Son coordenadas aproximadas: sirven para ubicarte, no son de topografía.
const UTM = { px0: 598.5, py0: 509, E0: 538500, N0: 2049300, mx: 0.5820, my: 0.5814 };
const aUTM = (x, y) => ({ E: UTM.E0 + (x - UTM.px0) * UTM.mx, N: UTM.N0 - (y - UTM.py0) * UTM.my });
const deUTM = (E, N) => ({ x: UTM.px0 + (E - UTM.E0) / UTM.mx, y: UTM.py0 - (N - UTM.N0) / UTM.my });
const miles = n => Math.round(n).toLocaleString("en-US");
const formatoUTM = (x, y) => { const u = aUTM(x, y); return "E " + miles(u.E) + "  N " + miles(u.N); };

const $ = id => document.getElementById(id);
const lienzo = $("mapCanvas");
const pincel = lienzo.getContext("2d");

// Estado actual de la página
let imagenPlano = null;       // el plano (se carga al arrancar)
let vista = null;             // zona visible {x, y, w, h}; null = encuadre inicial
let rutaCorta = [];           // ids de los puntos de la ruta más corta
let rutaLarga = [];           // ids de los puntos de la ruta más larga
let puntoBajoMouse = null;    // id del punto sobre el que está el mouse
let modo = "ver";             // ver | nodo | union | borrar
let primerPunto = null;       // primer punto elegido al unir (o último punto al trazar un camino)
let cursorPlano = null;       // posición del mouse sobre el plano
let aristaBajoMouse = null;   // camino resaltado en el modo "dividir"
let arrastre = null;          // lo que se está arrastrando: un punto o el mapa
let huboArrastre = false;     // el último clic fue en realidad un arrastre
let distanciaPellizco = 0;    // separación de los dos dedos al hacer zoom en el celular
let contadorIds = 0;
const punteros = new Map();   // dedos o mouse apoyados sobre el mapa
const historial = [];         // copias anteriores del mapa para poder deshacer

const buscarPunto = id => datos.nodos.find(punto => punto.id === id);
const distancia = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const aMetros = pixeles => Math.round(pixeles * metrosPorPixel);
const aMinutos = pixeles => Math.max(1, Math.round(pixeles * metrosPorPixel / VELOCIDAD_CAMINANDO / 60));
const tamanoPlano = () => imagenPlano ? [imagenPlano.naturalWidth, imagenPlano.naturalHeight] : [2350, 1567];


/* ---------- 3. ALGORITMOS ---------- */
// Lista de vecinos de cada punto, con la distancia a cada uno
function construirVecinos() {
  const vecinos = {};
  datos.nodos.forEach(punto => vecinos[punto.id] = []);
  datos.aristas.forEach(([a, b]) => {
    const largo = distancia(buscarPunto(a), buscarPunto(b));
    vecinos[a].push({ id: b, largo });
    vecinos[b].push({ id: a, largo });
  });
  return vecinos;
}

// DIJKSTRA: encuentra el camino más corto entre dos puntos.
// Devuelve { camino: [ids], total: distancia en píxeles } o null si no hay camino.
function rutaMasCorta(origen, destino) {
  const vecinos = construirVecinos();
  const costo = {}, anterior = {}, visitados = new Set();
  datos.nodos.forEach(punto => costo[punto.id] = Infinity);
  costo[origen] = 0;

  while (true) {
    // 1) elegir el punto no visitado que cueste menos llegar
    let actual = null;
    for (const id in costo) {
      if (!visitados.has(id) && (actual === null || costo[id] < costo[actual])) actual = id;
    }
    if (actual === null || costo[actual] === Infinity || actual === destino) break;
    visitados.add(actual);

    // 2) ver si pasando por "actual" se llega más barato a sus vecinos
    for (const vecino of vecinos[actual]) {
      const nuevoCosto = costo[actual] + vecino.largo;
      if (nuevoCosto < costo[vecino.id]) { costo[vecino.id] = nuevoCosto; anterior[vecino.id] = actual; }
    }
  }
  if (costo[destino] === Infinity) return null;

  // 3) reconstruir el camino de atrás hacia adelante
  const camino = [];
  for (let id = destino; id !== undefined; id = anterior[id]) camino.unshift(id);
  return { camino, total: costo[destino] };
}

// BÚSQUEDA EN PROFUNDIDAD: todas las rutas posibles sin repetir puntos.
// Sirve para encontrar la más larga y compararla. Tiene límites de seguridad.
function todasLasRutas(origen, destino, maxRutas = 20000, maxPasos = 400000) {
  const vecinos = construirVecinos();
  const rutas = [], enUso = new Set([origen]), camino = [origen];
  let pasos = 0;

  (function explorar(actual, total) {
    if (rutas.length >= maxRutas || ++pasos > maxPasos) return;
    if (actual === destino) { rutas.push({ camino: [...camino], total }); return; }
    for (const vecino of vecinos[actual]) {
      if (enUso.has(vecino.id)) continue;
      enUso.add(vecino.id); camino.push(vecino.id);
      explorar(vecino.id, total + vecino.largo);
      camino.pop(); enUso.delete(vecino.id);
    }
  })(origen, 0);

  return rutas;
}


/* ---------- 4. DIBUJO DEL MAPA ---------- */
// Pixeles del plano que ocupa cada píxel de pantalla (mantiene los puntos del mismo tamaño al hacer zoom)
function pixelesPorPantalla() {
  return vista ? vista.w / (lienzo.getBoundingClientRect().width || 1) : 1;
}

// Da al lienzo el mayor tamaño que quepa sin deformar el plano
function ajustarLienzo() {
  const [ancho, alto] = tamanoPlano(), proporcion = ancho / alto;
  const contenedor = lienzo.parentElement;
  const altoVentana = Math.max(420, window.innerHeight - 65);
  const maxAncho = Math.max(240, contenedor.clientWidth - 8);
  const maxAlto = Math.max(320, contenedor.clientHeight > 100 ? contenedor.clientHeight - 8 : altoVentana - 8);
  const nuevoAncho = Math.min(maxAncho, maxAlto * proporcion);
  lienzo.style.width = nuevoAncho + "px";
  lienzo.style.height = (nuevoAncho / proporcion) + "px";
}

// Crea la vista inicial encuadrada sobre el plantel (o completa si completo = true)
function crearVistaInicial(completo = false) {
  const [ancho, alto] = tamanoPlano();
  if (completo || ZOOM_INICIAL >= 1) {
    return { x: 0, y: 0, w: ancho, h: alto };
  }
  const w = ancho * ZOOM_INICIAL;
  const h = w * alto / ancho;
  return {
    x: Math.max(0, Math.min(ancho - w, ancho * 0.22)),
    y: Math.max(0, Math.min(alto - h, alto * 0.12)),
    w,
    h
  };
}

// Línea con borde blanco para que siempre se distinga sobre el plano
function trazarLinea(ids, color, grosor, punteada, f) {
  if (ids.length < 2) return;
  const recorrer = () => {
    pincel.beginPath();
    ids.forEach((id, i) => { const p = buscarPunto(id); i ? pincel.lineTo(p.x, p.y) : pincel.moveTo(p.x, p.y); });
    pincel.stroke();
  };
  pincel.lineJoin = pincel.lineCap = "round";
  pincel.setLineDash([]);
  pincel.strokeStyle = "#ffffff"; pincel.lineWidth = (grosor + 4) * f; recorrer();
  pincel.setLineDash(punteada ? [10 * f, 7 * f] : []);
  pincel.strokeStyle = color; pincel.lineWidth = grosor * f; recorrer();
  pincel.setLineDash([]);
}

// Globito con el nombre de un punto. "lado" puede ser "arriba", "abajo" o "der".
function dibujarEtiqueta(texto, x, y, color, lado, f) {
  pincel.font = `600 ${13 * f}px system-ui, Arial`;
  const ancho = pincel.measureText(texto).width + 16 * f, alto = 22 * f;
  const xMax = vista.x + vista.w, yMax = vista.y + vista.h;
  let izq, arr;
  if (lado === "arriba")     { izq = x - ancho / 2; arr = y - 14 * f - alto; }
  else if (lado === "abajo") { izq = x - ancho / 2; arr = y + 14 * f; }
  else { izq = x + 12 * f; arr = y - alto / 2; if (izq + ancho > xMax) izq = x - 12 * f - ancho; }
  izq = Math.max(vista.x + 4 * f, Math.min(xMax - ancho - 4 * f, izq));   // que no se salga de la pantalla
  arr = Math.max(vista.y + 4 * f, Math.min(yMax - alto - 4 * f, arr));

  pincel.fillStyle = COLORES.etiquetaFondo; pincel.strokeStyle = color; pincel.lineWidth = 1.5 * f;
  pincel.beginPath(); pincel.roundRect(izq, arr, ancho, alto, 6 * f); pincel.fill(); pincel.stroke();
  pincel.fillStyle = COLORES.etiquetaTexto; pincel.textBaseline = "middle";
  pincel.fillText(texto, izq + 8 * f, arr + alto / 2 + f);
  pincel.textBaseline = "alphabetic";
}

function dibujarCaminos(f) {   // solo al editar: se ven las uniones entre puntos
  pincel.strokeStyle = "rgba(99, 102, 106, 0.8)"; pincel.lineWidth = 3 * f;
  datos.aristas.forEach(([a, b]) => {
    pincel.beginPath();
    pincel.moveTo(buscarPunto(a).x, buscarPunto(a).y);
    pincel.lineTo(buscarPunto(b).x, buscarPunto(b).y);
    pincel.stroke();
  });
  const marcada = aristaBajoMouse !== null && datos.aristas[aristaBajoMouse];
  if (marcada) {   // camino que se dividirá al hacer clic
    const [a, b] = marcada;
    pincel.strokeStyle = COLORES.seleccion; pincel.lineWidth = 5 * f;
    pincel.beginPath(); pincel.moveTo(buscarPunto(a).x, buscarPunto(a).y); pincel.lineTo(buscarPunto(b).x, buscarPunto(b).y); pincel.stroke();
  }
}

// Cuadrícula UTM encima del plano (cada 100, 50, 20 o 10 m según el zoom)
function dibujarCuadricula(f) {
  const metrosVisibles = vista.w * UTM.mx;
  const paso = metrosVisibles > 800 ? 100 : metrosVisibles > 350 ? 50 : metrosVisibles > 150 ? 20 : 10;
  const abajoIzq = aUTM(vista.x, vista.y + vista.h), arribaDer = aUTM(vista.x + vista.w, vista.y);
  pincel.font = `600 ${11 * f}px system-ui, Arial`;
  pincel.textBaseline = "top"; pincel.lineJoin = "round";
  const rotular = (texto, x, y) => {
    pincel.lineWidth = 3 * f; pincel.strokeStyle = "rgba(0,0,0,0.85)"; pincel.strokeText(texto, x, y);
    pincel.fillStyle = "#9dc3ee"; pincel.fillText(texto, x, y);
  };
  for (let E = Math.ceil(abajoIzq.E / paso) * paso; E <= arribaDer.E; E += paso) {
    const x = deUTM(E, 0).x, principal = E % 100 === 0;
    pincel.strokeStyle = principal ? "rgba(47,109,181,0.8)" : "rgba(47,109,181,0.45)";
    pincel.lineWidth = (principal ? 1.4 : 1) * f;
    pincel.beginPath(); pincel.moveTo(x, vista.y); pincel.lineTo(x, vista.y + vista.h); pincel.stroke();
    rotular("E " + miles(E), x + 3 * f, vista.y + 3 * f);
  }
  for (let N = Math.ceil(abajoIzq.N / paso) * paso; N <= arribaDer.N; N += paso) {
    const y = deUTM(0, N).y, principal = N % 100 === 0;
    pincel.strokeStyle = principal ? "rgba(47,109,181,0.8)" : "rgba(47,109,181,0.45)";
    pincel.lineWidth = (principal ? 1.4 : 1) * f;
    pincel.beginPath(); pincel.moveTo(vista.x, y); pincel.lineTo(vista.x + vista.w, y); pincel.stroke();
    rotular("N " + miles(N), vista.x + 3 * f, y + 3 * f);
  }
  pincel.textBaseline = "alphabetic";
}

// Al trazar un camino: línea punteada desde el último punto hasta el mouse
function dibujarVistaPreviaTrazo(f) {
  if (modo !== "traza" || !primerPunto || !cursorPlano) return;
  const inicio = buscarPunto(primerPunto);
  if (!inicio) return;
  pincel.setLineDash([8 * f, 6 * f]); pincel.strokeStyle = COLORES.seleccion; pincel.lineWidth = 2.5 * f;
  pincel.beginPath(); pincel.moveTo(inicio.x, inicio.y); pincel.lineTo(cursorPlano.x, cursorPlano.y); pincel.stroke();
  pincel.setLineDash([]);
}

function dibujarPuntos(f) {
  const origen = $("startNode").value, destino = $("endNode").value;
  const editando = modo !== "ver" || $("chkCaminos").checked, verTodos = $("chkNombres").checked;
  const etiquetas = [];

  datos.nodos.forEach(punto => {
    const tieneNombre = punto.nombre !== "";
    if (!tieneNombre && !editando) return;               // los cruces solo se ven al editar
    const esOrigen = punto.id === origen, esDestino = punto.id === destino;
    const color = esOrigen ? COLORES.origen : esDestino ? COLORES.destino
                : punto.id === primerPunto ? COLORES.seleccion
                : tieneNombre ? COLORES.lugar : COLORES.cruce;
    const grande = esOrigen || esDestino || punto.id === puntoBajoMouse;

    pincel.beginPath();
    pincel.arc(punto.x, punto.y, (grande ? 8 : tieneNombre ? 5 : 3.5) * f, 0, 7);
    pincel.fillStyle = color; pincel.fill();
    pincel.strokeStyle = "#ffffff"; pincel.lineWidth = 2 * f; pincel.stroke();

    if (esOrigen || esDestino)
      etiquetas.push([(esOrigen ? "Origen: " : "Destino: ") + punto.nombre, punto, color, esOrigen ? "arriba" : "abajo"]);
    else if (tieneNombre && verTodos)
      etiquetas.push([punto.nombre, punto, color, "der"]);
  });
  etiquetas.forEach(([texto, punto, color, lado]) => dibujarEtiqueta(texto, punto.x, punto.y, color, lado, f));
}

function dibujar() {
  const [ancho, alto] = tamanoPlano();
  if (!vista) vista = crearVistaInicial(false);
  const altoLienzo = Math.round(ANCHO_LIENZO * alto / ancho);
  if (lienzo.width !== ANCHO_LIENZO || lienzo.height !== altoLienzo) { lienzo.width = ANCHO_LIENZO; lienzo.height = altoLienzo; }
  pincel.setTransform(1, 0, 0, 1, 0, 0);
  pincel.clearRect(0, 0, lienzo.width, lienzo.height);
  pincel.setLineDash([]);
  pincel.imageSmoothingQuality = "high";
  const zoom = ANCHO_LIENZO / vista.w;
  pincel.setTransform(zoom, 0, 0, zoom, -vista.x * zoom, -vista.y * zoom);

  if (imagenPlano) pincel.drawImage(imagenPlano, 0, 0);
  else { pincel.fillStyle = "#121314"; pincel.fillRect(0, 0, ancho, alto); }

  const f = pixelesPorPantalla();
  if ($("chkCuadricula").checked) dibujarCuadricula(f);
  if (modo !== "ver" || $("chkCaminos").checked) dibujarCaminos(f);
  trazarLinea(rutaLarga, COLORES.rutaLarga, 4, true, f);
  trazarLinea(rutaCorta, COLORES.ruta, 5, false, f);
  dibujarVistaPreviaTrazo(f);
  dibujarPuntos(f);
}

// Pide un dibujo en el siguiente cuadro (evita redibujar de más al arrastrar o hacer zoom)
let dibujoPendiente = false;
function redibujar() {
  if (dibujoPendiente) return;
  dibujoPendiente = true;
  requestAnimationFrame(() => { dibujoPendiente = false; dibujar(); });
}

// Zoom y desplazamiento
function asegurarVista() {
  if (!vista) vista = crearVistaInicial(false);
}
function moverVista(dx, dy) {
  const [ancho, alto] = tamanoPlano();
  vista.x = Math.max(0, Math.min(ancho - vista.w, vista.x + dx));
  vista.y = Math.max(0, Math.min(alto - vista.h, vista.y + dy));
}
// factor < 1 acerca, factor > 1 aleja; el punto bajo (clientX, clientY) se queda quieto
function zoomEn(factor, clientX, clientY) {
  asegurarVista();
  const [ancho, alto] = tamanoPlano(), caja = lienzo.getBoundingClientRect();
  const fx = clientX === undefined ? 0.5 : (clientX - caja.left) / caja.width;
  const fy = clientY === undefined ? 0.5 : (clientY - caja.top) / caja.height;
  const w = Math.min(ancho, Math.max(ancho / ZOOM_MAXIMO, vista.w * factor)), h = w * alto / ancho;
  const px = vista.x + fx * vista.w, py = vista.y + fy * vista.h;
  vista = { x: px - fx * w, y: py - fy * h, w, h };
  moverVista(0, 0);   // que no se salga del plano
}

// Acerca la vista para que los puntos indicados ocupen bien la pantalla
function enfocar(ids) {
  const [ancho, alto] = tamanoPlano(), puntos = ids.map(buscarPunto);
  const xs = puntos.map(p => p.x), ys = puntos.map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let w = Math.max(x1 - x0, 220) * 1.7, h = Math.max(y1 - y0, 220) * 1.7;   // con margen
  const proporcion = ancho / alto;
  if (w / h < proporcion) w = h * proporcion; else h = w / proporcion;
  w = Math.min(w, ancho); h = Math.min(h, alto);
  vista = { x: Math.max(0, Math.min(ancho - w, (x0 + x1) / 2 - w / 2)),
            y: Math.max(0, Math.min(alto - h, (y0 + y1) / 2 - h / 2)), w, h };
}


/* ---------- 5. CÁLCULO Y RESUMEN DE LA RUTA ---------- */
function crearPaso(numero, texto) {
  const fila = document.createElement("li");
  fila.className = "flex gap-2 items-start";
  const globo = document.createElement("span");
  globo.className = "w-5 h-5 shrink-0 rounded-full bg-azul-claro/20 text-azul-claro text-[10px] font-bold flex items-center justify-center";
  globo.textContent = numero;
  const contenido = document.createElement("span");
  contenido.textContent = texto;
  fila.append(globo, contenido);
  return fila;
}

function mostrarResumen(visible, pixeles = 0) {
  const panel = $("summaryPanel");
  panel.classList.toggle("hidden", !visible);
  panel.classList.toggle("flex", visible);
  $("tarjetaAyuda").classList.toggle("hidden", visible);   // la mascota de ayuda se esconde cuando hay resumen
  if (!visible) return;
  $("txtDistance").textContent = aMetros(pixeles) + " m";
  $("badgeDist").textContent = aMetros(pixeles) + " m";
  $("txtTime").textContent = (pixeles ? aMinutos(pixeles) : 0) + " min";
}

// Guía: solo los lugares con nombre, con la distancia de cada tramo
function escribirGuia(camino) {
  const lista = $("instructionsList");
  if (camino.length === 1) { lista.append(crearPaso("✓", "Ya estás en ese lugar.")); return; }
  let numero = 1, acumulado = 0, anterior = buscarPunto(camino[0]);
  lista.append(crearPaso(numero++, "Sal de " + anterior.nombre + "."));
  camino.slice(1).forEach((id, i) => {
    const punto = buscarPunto(id);
    acumulado += distancia(anterior, punto);
    anterior = punto;
    if (!punto.nombre) return;                      // los cruces no se mencionan
    const esElFinal = i === camino.length - 2;
    lista.append(crearPaso(numero++, (esElFinal ? "Llegas a " : "Pasa por ") + punto.nombre + " (" + aMetros(acumulado) + " m)."));
    acumulado = 0;
  });
}

function calcularRuta() {
  const origen = $("startNode").value, destino = $("endNode").value;
  // si falta elegir algo, el menú se marca en rojo un momento
  [["startNode", origen], ["endNode", destino]].forEach(([id, valor]) => {
    if (valor) return;
    $(id).classList.add("border-rose-500");
    setTimeout(() => $(id).classList.remove("border-rose-500"), 1500);
  });
  if (!origen || !destino) return;

  const lista = $("instructionsList");
  lista.innerHTML = "";
  const corta = rutaMasCorta(origen, destino);
  if (!corta) {
    rutaCorta = []; rutaLarga = [];
    lista.append(crearPaso("!", "No hay camino entre esos puntos."));
    mostrarResumen(true, 0); dibujar();
    return;
  }
  rutaCorta = corta.camino;
  escribirGuia(rutaCorta);

  // comparar con la ruta más larga posible (si la casilla está activada)
  rutaLarga = [];
  if ($("chkLarga").checked) {
    const todas = todasLasRutas(origen, destino);
    const larga = todas.reduce((mayor, ruta) => ruta.total > mayor.total ? ruta : mayor, corta);
    if (larga.total > corta.total + 1) {
      rutaLarga = larga.camino;
      lista.append(crearPaso("≈", "La ruta más larga mide " + aMetros(larga.total) + " m (línea azul punteada): ahorras " + aMetros(larga.total - corta.total) + " m."));
    }
  }

  mostrarResumen(true, corta.total);
  enfocar([...rutaCorta, ...rutaLarga]);
  dibujar();
}

function reiniciar() {
  $("startNode").value = $("endNode").value = "";
  rutaCorta = []; rutaLarga = []; vista = crearVistaInicial(false);
  mostrarResumen(false);
  dibujar();
}


/* ---------- 6. INTERACCIÓN: MOUSE, BOTONES Y EDITOR ---------- */
const AYUDA = {
  ver: "Modo ver: elige origen y destino en los menús, o haz clic en los puntos del mapa. Rueda del mouse = zoom; arrastra el fondo para moverte.",
  traza: "Haz clic para marcar el camino punto por punto: cada clic crea un cruce y lo une al anterior. Si haces clic sobre un punto que ya existe, se conecta a él. Termina con doble clic, Enter, Esc o clic derecho.",
  nodo: "Haz clic en el mapa para agregar un punto. Si dejas el nombre vacío, será un cruce o esquina.",
  union: "Haz clic en un punto y luego en otro para unirlos con un camino. Si ya estaban unidos, se quita.",
  mover: "Arrastra un punto para colocarlo en su lugar exacto. Con el zoom puedes acomodarlo con precisión.",
  dividir: "Acerca el cursor a un camino (se marca en amarillo) y haz clic: se crea un punto en medio que luego puedes mover para que el camino siga la curva.",
  borrar: "Haz clic en un punto para eliminarlo junto con sus caminos.",
};
const editando = () => modo !== "ver";
const actualizarJSON = () => { $("jsonBox").value = JSON.stringify(datos); };

// Deshacer: guarda una copia del mapa antes de cada cambio
function guardarHistorial() {
  historial.push(JSON.stringify(datos));
  if (historial.length > 80) historial.shift();
}
function deshacer() {
  if (!historial.length) return;
  datos = JSON.parse(historial.pop());
  primerPunto = null; puntoBajoMouse = null; aristaBajoMouse = null; rutaCorta = []; rutaLarga = [];
  llenarMenus(); mostrarResumen(false); actualizarJSON(); dibujar();
}
function nuevoId() {
  let id;
  do { id = "n" + Date.now().toString(36) + (contadorIds++); } while (buscarPunto(id));
  return id;
}
function mostrarCoordenadas(p) {
  const caja = $("coordBox");
  caja.textContent = `x ${Math.round(p.x)}  y ${Math.round(p.y)}   |   ${formatoUTM(p.x, p.y)}`;
  caja.classList.remove("hidden");
}
// Camino más cercano a una posición (para dividirlo), con el punto exacto sobre la línea
function aristaCercana(posicion) {
  const radio = 14 * pixelesPorPantalla();
  let mejor = null;
  datos.aristas.forEach(([a, b], i) => {
    const A = buscarPunto(a), B = buscarPunto(b);
    const dx = B.x - A.x, dy = B.y - A.y, largo2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((posicion.x - A.x) * dx + (posicion.y - A.y) * dy) / largo2));
    const x = A.x + t * dx, y = A.y + t * dy, d = Math.hypot(posicion.x - x, posicion.y - y);
    if (d < radio && (!mejor || d < mejor.d)) mejor = { i, x, y, d };
  });
  return mejor;
}

// Llena los menús con los lugares (orden alfabético) conservando lo elegido
function llenarMenus() {
  ["startNode", "endNode"].forEach(id => {
    const menu = $(id), elegido = menu.value;
    menu.length = 1;
    datos.nodos.filter(p => p.nombre).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
      .forEach(p => menu.add(new Option(p.nombre, p.id)));
    if (buscarPunto(elegido) && buscarPunto(elegido).nombre) menu.value = elegido;
  });
}

// Posición del mouse en coordenadas del plano
function posicionEnPlano(evento) {
  const caja = lienzo.getBoundingClientRect();
  return { x: vista.x + (evento.clientX - caja.left) / caja.width * vista.w,
           y: vista.y + (evento.clientY - caja.top) / caja.height * vista.h };
}
function puntoCercano(posicion, incluirCruces) {
  const radio = 16 * pixelesPorPantalla();
  return datos.nodos.find(p => (incluirCruces || p.nombre) && Math.hypot(p.x - posicion.x, p.y - posicion.y) < radio);
}

function cambiarModo(nuevoModo) {
  modo = nuevoModo; primerPunto = null; puntoBajoMouse = null;
  rutaCorta = []; rutaLarga = []; aristaBajoMouse = null;
  document.querySelectorAll("[data-modo]").forEach(boton => boton.classList.toggle("ring-2", boton.dataset.modo === nuevoModo));
  $("editHelp").textContent = AYUDA[nuevoModo];
  mostrarResumen(false);
  dibujar();
}

// Mouse sobre el mapa: resalta el punto, muestra su nombre y las coordenadas
lienzo.addEventListener("mousemove", evento => {
  if (!vista) return;
  const posicion = posicionEnPlano(evento), globo = $("mapTooltip");
  cursorPlano = posicion;
  mostrarCoordenadas(posicion);
  if (arrastre && (arrastre.movido || arrastre.activo)) { globo.classList.add("hidden"); return; }

  const punto = puntoCercano(posicion, editando());
  let hayCambio = false;
  lienzo.style.cursor = punto ? (modo === "mover" ? "move" : "pointer") : "crosshair";
  const id = punto ? punto.id : null;
  if (id !== puntoBajoMouse) { puntoBajoMouse = id; hayCambio = true; }
  if (modo === "dividir") {
    const cercana = punto ? null : aristaCercana(posicion);
    const indice = cercana ? cercana.i : null;
    if (indice !== aristaBajoMouse) { aristaBajoMouse = indice; hayCambio = true; }
  }
  if (modo === "traza" && primerPunto) hayCambio = true;   // la línea de vista previa sigue al mouse
  if (hayCambio) redibujar();
  if (!punto) { globo.classList.add("hidden"); return; }

  const caja = lienzo.parentElement.getBoundingClientRect();
  globo.style.left = (evento.clientX - caja.left) + "px";
  globo.style.top = (evento.clientY - caja.top - 10) + "px";
  $("tooltipTitle").textContent = punto.nombre || "Cruce / esquina";
  $("tooltipSub").textContent = editando() ? `x ${Math.round(punto.x)}  y ${Math.round(punto.y)}  |  ${formatoUTM(punto.x, punto.y)}`
    : ($("startNode").value ? "Clic: ir hacia aquí" : "Clic: elegir como origen");
  globo.classList.remove("hidden");
});
lienzo.addEventListener("mouseleave", () => {
  $("mapTooltip").classList.add("hidden");
  $("coordBox").classList.add("hidden");
  cursorPlano = null;
  if (puntoBajoMouse || aristaBajoMouse !== null) { puntoBajoMouse = null; aristaBajoMouse = null; redibujar(); }
});

// Arrastrar: mover el mapa (o un punto en modo "mover") y pellizcar para hacer zoom en el celular
lienzo.addEventListener("pointerdown", evento => {
  if (evento.pointerType === "mouse" && evento.button !== 0) return;
  try { lienzo.setPointerCapture(evento.pointerId); } catch (error) {}
  punteros.set(evento.pointerId, { x: evento.clientX, y: evento.clientY });
  huboArrastre = false;
  if (punteros.size === 2) {
    const [a, b] = [...punteros.values()];
    distanciaPellizco = Math.hypot(a.x - b.x, a.y - b.y);
    arrastre = null;
    return;
  }
  asegurarVista();
  const punto = modo === "mover" ? puntoCercano(posicionEnPlano(evento), true) : null;
  arrastre = punto ? { tipo: "punto", id: punto.id, movido: false }
                   : { tipo: "mapa", inicioX: evento.clientX, inicioY: evento.clientY, activo: false };
});
lienzo.addEventListener("pointermove", evento => {
  const previo = punteros.get(evento.pointerId);
  if (!previo) return;
  punteros.set(evento.pointerId, { x: evento.clientX, y: evento.clientY });

  if (punteros.size === 2) {   // pellizco: zoom en el centro de los dos dedos
    const [a, b] = [...punteros.values()], distanciaNueva = Math.hypot(a.x - b.x, a.y - b.y);
    if (distanciaPellizco && distanciaNueva) zoomEn(distanciaPellizco / distanciaNueva, (a.x + b.x) / 2, (a.y + b.y) / 2);
    distanciaPellizco = distanciaNueva; huboArrastre = true;
    redibujar();
    return;
  }
  if (!arrastre) return;

  if (arrastre.tipo === "punto") {
    if (!arrastre.movido) { guardarHistorial(); arrastre.movido = true; }
    huboArrastre = true;
    const [ancho, alto] = tamanoPlano(), punto = buscarPunto(arrastre.id), posicion = posicionEnPlano(evento);
    punto.x = Math.round(Math.max(0, Math.min(ancho, posicion.x)));
    punto.y = Math.round(Math.max(0, Math.min(alto, posicion.y)));
    mostrarCoordenadas(punto);
    redibujar();
  } else {
    if (!arrastre.activo && Math.hypot(evento.clientX - arrastre.inicioX, evento.clientY - arrastre.inicioY) < 6) return;
    arrastre.activo = true; huboArrastre = true;
    const caja = lienzo.getBoundingClientRect();
    moverVista(-(evento.clientX - previo.x) / caja.width * vista.w, -(evento.clientY - previo.y) / caja.height * vista.h);
    lienzo.style.cursor = "grabbing";
    redibujar();
  }
});
function soltarPuntero(evento) {
  if (!punteros.delete(evento.pointerId)) return;
  if (punteros.size < 2) distanciaPellizco = 0;
  if (arrastre && arrastre.tipo === "punto" && arrastre.movido) actualizarJSON();
  if (!punteros.size) arrastre = null;
  lienzo.style.cursor = "crosshair";
}
lienzo.addEventListener("pointerup", soltarPuntero);
lienzo.addEventListener("pointercancel", soltarPuntero);

// Rueda del mouse = zoom
lienzo.addEventListener("wheel", evento => {
  evento.preventDefault();
  zoomEn(Math.exp(evento.deltaY * 0.0015), evento.clientX, evento.clientY);
  redibujar();
}, { passive: false });

// Terminar de trazar un camino
function terminarTrazo() { primerPunto = null; redibujar(); }
lienzo.addEventListener("dblclick", () => { if (modo === "traza") terminarTrazo(); });
lienzo.addEventListener("contextmenu", evento => { if (modo === "traza") { evento.preventDefault(); terminarTrazo(); } });
document.addEventListener("keydown", evento => {
  if ($("pantallaMapa").hidden || evento.target.matches("input, textarea, select")) return;
  if ((evento.ctrlKey || evento.metaKey) && evento.key.toLowerCase() === "z") { evento.preventDefault(); deshacer(); }
  else if ((evento.key === "Escape" || evento.key === "Enter") && primerPunto) terminarTrazo();
});

// Clic sobre el mapa
lienzo.addEventListener("click", evento => {
  if (huboArrastre) { huboArrastre = false; return; }   // fue un arrastre, no un clic
  if (modo === "ver") {   // primer clic = origen, los siguientes = destino
    if (!puntoBajoMouse) return;
    if (!$("startNode").value) { $("startNode").value = puntoBajoMouse; rutaCorta = []; rutaLarga = []; dibujar(); }
    else if (puntoBajoMouse !== $("startNode").value) { $("endNode").value = puntoBajoMouse; calcularRuta(); }
    return;
  }
  if (modo === "mover") return;

  const posicion = posicionEnPlano(evento), punto = puntoCercano(posicion, true);
  if (modo === "nodo") {
    const nombre = prompt("Nombre del lugar (vacío = cruce o esquina):", "");
    if (nombre === null) return;
    guardarHistorial();
    datos.nodos.push({ id: nuevoId(), x: Math.round(posicion.x), y: Math.round(posicion.y), nombre: nombre.trim() });
    llenarMenus();
  } else if (modo === "traza") {
    // cada clic: usa el punto que ya existe ahí, o crea un cruce nuevo, y lo une con el anterior
    const yaUnidos = punto && primerPunto && datos.aristas.some(([a, b]) => (a === primerPunto && b === punto.id) || (b === primerPunto && a === punto.id));
    const hayCambio = !punto || (primerPunto && primerPunto !== punto.id && !yaUnidos);
    if (hayCambio) guardarHistorial();
    let destino = punto;
    if (!destino) {
      destino = { id: nuevoId(), x: Math.round(posicion.x), y: Math.round(posicion.y), nombre: "" };
      datos.nodos.push(destino);
    }
    if (primerPunto && primerPunto !== destino.id && !yaUnidos) datos.aristas.push([primerPunto, destino.id]);
    primerPunto = destino.id;
  } else if (modo === "dividir") {
    const corte = punto ? null : aristaCercana(posicion);
    if (!corte) return;
    guardarHistorial();
    const [a, b] = datos.aristas[corte.i], id = nuevoId();
    datos.nodos.push({ id, x: Math.round(corte.x), y: Math.round(corte.y), nombre: "" });
    datos.aristas.splice(corte.i, 1, [a, id], [id, b]);
    aristaBajoMouse = null;
  } else if (modo === "union") {
    if (!punto) primerPunto = null;
    else if (!primerPunto) primerPunto = punto.id;
    else if (primerPunto !== punto.id) {
      guardarHistorial();
      const unido = ([a, b]) => (a === primerPunto && b === punto.id) || (b === primerPunto && a === punto.id);
      const posicionUnion = datos.aristas.findIndex(unido);
      if (posicionUnion >= 0) datos.aristas.splice(posicionUnion, 1);   // ya estaban unidos: se quita
      else datos.aristas.push([primerPunto, punto.id]);
      primerPunto = null;
    }
  } else if (modo === "borrar" && punto) {
    guardarHistorial();
    datos.nodos = datos.nodos.filter(p => p.id !== punto.id);
    datos.aristas = datos.aristas.filter(([a, b]) => a !== punto.id && b !== punto.id);
    puntoBajoMouse = null;
    llenarMenus();
  }
  actualizarJSON();
  dibujar();
});

// Botones y opciones
$("calcRouteBtn").addEventListener("click", calcularRuta);
$("resetBtn").addEventListener("click", reiniciar);
["startNode", "endNode"].forEach(id => $(id).addEventListener("change", () => { rutaCorta = []; rutaLarga = []; dibujar(); }));
document.querySelectorAll("[data-modo]").forEach(boton => boton.addEventListener("click", () => cambiarModo(boton.dataset.modo)));
$("chkNombres").addEventListener("change", dibujar);
$("chkCaminos").addEventListener("change", dibujar);
$("chkCuadricula").addEventListener("change", dibujar);
$("btnDeshacer").addEventListener("click", deshacer);
$("btnZoomMas").addEventListener("click", () => { zoomEn(1 / 1.5); dibujar(); });
$("btnZoomMenos").addEventListener("click", () => { zoomEn(1.5); dibujar(); });
$("btnZoomTodo").addEventListener("click", () => { vista = crearVistaInicial(true); dibujar(); });
$("chkLarga").addEventListener("change", () => { if (rutaCorta.length) calcularRuta(); });
$("escalaInput").addEventListener("input", () => {
  metrosPorPixel = parseFloat($("escalaInput").value) || 0.58;
  if (rutaCorta.length) calcularRuta();
});
window.addEventListener("resize", () => { ajustarLienzo(); dibujar(); });

// Guardar y cargar el mapa como texto (JSON)
$("btnCopiar").addEventListener("click", () => { $("jsonBox").select(); document.execCommand("copy"); });
$("btnCargar").addEventListener("click", () => {
  try {
    const nuevos = JSON.parse($("jsonBox").value);
    if (!Array.isArray(nuevos.nodos) || !Array.isArray(nuevos.aristas)) throw new Error("formato");
    const ids = new Set(nuevos.nodos.map(p => p.id));
    nuevos.aristas = nuevos.aristas.filter(([a, b]) => ids.has(a) && ids.has(b));   // quita uniones rotas
    guardarHistorial();
    datos = nuevos;
    llenarMenus(); reiniciar(); actualizarJSON();
  } catch (error) { alert("El JSON no es válido."); }
});
$("btnVaciar").addEventListener("click", () => {
  if (!confirm("¿Borrar todos los puntos y caminos?")) return;
  guardarHistorial();
  datos = { nodos: [], aristas: [] };
  llenarMenus(); reiniciar(); cambiarModo("nodo"); actualizarJSON();
});


/* ---------- 6B. AJUSTE POR CÓDIGO (ESCALA, DESPLAZAMIENTO Y CONEXIONES) ---------- */
// Ajusta todos los nodos de golpe: escala (sx, sy) y desplazamiento (dx, dy) en píxeles
function transformarNodos(sx = 1, sy = 1, dx = 0, dy = 0) {
  guardarHistorial();
  datos.nodos = datos.nodos.map(p => ({
    ...p,
    x: Math.round(p.x * sx + dx),
    y: Math.round(p.y * sy + dy)
  }));
  actualizarJSON();
  dibujar();
}

// Conecta en cadena una lista de IDs de nodos si no están unidos aún
function conectarCadena(ids) {
  guardarHistorial();
  const existentes = new Set(datos.aristas.map(([a, b]) => [a, b].sort().join("|")));
  for (let i = 0; i < ids.length - 1; i++) {
    const a = ids[i], b = ids[i + 1];
    if (!buscarPunto(a) || !buscarPunto(b) || a === b) continue;
    const clave = [a, b].sort().join("|");
    if (!existentes.has(clave)) {
      datos.aristas.push([a, b]);
      existentes.add(clave);
    }
  }
  actualizarJSON();
  dibujar();
}


/* ---------- 7. ARRANQUE ---------- */
llenarMenus();
actualizarJSON();

const plano = new Image();
plano.onload = () => {
  imagenPlano = plano;
  vista = crearVistaInicial(false);
  ajustarLienzo();
  dibujar();
};
plano.onerror = () => window.__aviso && window.__aviso('No se encontró "' + IMAGEN_PLANO + '". Revisa que la carpeta "imagenes" esté junto a index.html.');
plano.src = IMAGEN_PLANO;
ajustarLienzo();
cambiarModo("ver");

// Al entrar a la pantalla del mapa: reacomodar y dibujar (Tailwind aplica sus estilos un instante después)
window.__alMostrarMapa = () => { ajustarLienzo(); dibujar(); setTimeout(() => { ajustarLienzo(); dibujar(); }, 150); };
window.addEventListener("load", () => { ajustarLienzo(); dibujar(); });
window.__pantalla();
if (window.lucide) lucide.createIcons();