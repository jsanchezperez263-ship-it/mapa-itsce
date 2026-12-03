/** Obtiene un elemento por id validando su tipo en tiempo de ejecución (sin aserciones inseguras). */
export function byId(id: string): HTMLElement;
export function byId<T extends HTMLElement>(id: string, tipo: new () => T): T;
export function byId<T extends HTMLElement>(id: string, tipo?: new () => T): HTMLElement | T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Elemento #${id} no encontrado`);
  if (tipo && !(el instanceof tipo)) throw new Error(`Elemento #${id} no es ${tipo.name}`);
  return el;
}
