// Verificación del grafo: ids únicos, aristas válidas, sin coordenadas duplicadas, 1 componente conexa.
// Lee src/data/campus-graph.ts como texto (sin transpilar) y evalúa el literal.
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/data/campus-graph.ts', import.meta.url), 'utf8');
const literal = src.slice(src.indexOf('export const campusGraph'));
const body = literal.slice(literal.indexOf('= {') + 2, literal.lastIndexOf('};') + 1);
const graph = new Function(`return (${body})`)();

const ids = new Set();
const errores = [];
for (const n of graph.nodes) {
  if (ids.has(n.id)) errores.push(`id duplicado: ${n.id}`);
  ids.add(n.id);
}
const coords = new Map();
for (const n of graph.nodes) {
  const k = `${n.x},${n.y}`;
  if (coords.has(k)) errores.push(`coordenadas duplicadas ${k}: ${coords.get(k)} / ${n.id}`);
  coords.set(k, n.id);
}
const grado = Object.fromEntries(graph.nodes.map((n) => [n.id, 0]));
const claves = new Set();
const adj = Object.fromEntries(graph.nodes.map((n) => [n.id, []]));
for (const e of graph.edges) {
  if (!ids.has(e.from) || !ids.has(e.to)) errores.push(`arista rota: ${e.from}-${e.to}`);
  const k = [e.from, e.to].sort().join('|');
  if (claves.has(k)) errores.push(`arista duplicada: ${k}`);
  claves.add(k);
  grado[e.from]++; grado[e.to]++;
  adj[e.from]?.push(e.to); adj[e.to]?.push(e.from);
}
const vis = new Set();
let comps = 0;
for (const n of graph.nodes) {
  if (vis.has(n.id)) continue;
  comps++;
  const st = [n.id]; vis.add(n.id);
  while (st.length) for (const v of adj[st.pop()]) if (!vis.has(v)) { vis.add(v); st.push(v); }
}
const aislados = graph.nodes.filter((n) => grado[n.id] === 0).map((n) => n.id);
const gradoUnoNoMarcados = graph.nodes.filter((n) => n.tipo === 'cruce' && grado[n.id] === 1 && !n.terminal).map((n) => n.id);
const terminales = graph.nodes.filter((n) => n.terminal).map((n) => `${n.id}(g${grado[n.id]})`);
const edificios = graph.nodes.filter((n) => n.tipo === 'edificio').length;

console.log(JSON.stringify({ nodos: graph.nodes.length, aristas: graph.edges.length, edificios, componentes: comps, aislados, gradoUnoNoMarcados, terminales, errores }, null, 1));
process.exit(errores.length || comps !== 1 || aislados.length || gradoUnoNoMarcados.length ? 1 : 0);
