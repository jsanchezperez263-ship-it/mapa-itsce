import { normalizeText } from '../lib/search-index';
import type { BuildingProfile, CampusNode, CampusOffice } from '../types/map';
import { byId } from './dom';

export interface BuildingDrawerData {
  readonly node: CampusNode;
  readonly profile: BuildingProfile | null;
  readonly offices: readonly CampusOffice[];
  readonly highlightedOfficeId?: string;
  readonly highlightedTramite?: string;
}

export interface BuildingDrawerCallbacks {
  readonly onRouteTo: (nodeId: string) => void;
  readonly onStartFrom: (nodeId: string) => void;
  readonly onClose: () => void;
}

export interface BuildingDrawerController {
  open(data: BuildingDrawerData): void;
  close(): void;
  getOpenNodeId(): string | null;
}

/**
 * Drawer / Bottom Sheet de Ficha Técnica del Edificio y catálogo de oficinas/trámites.
 */
export function createBuildingDrawer(callbacks: BuildingDrawerCallbacks): BuildingDrawerController {
  const drawer = byId('buildingDrawer');
  const drawerBody = byId('drawerBody');
  const backdrop = byId('buildingDrawerBackdrop');
  const btnClose = byId('btnCloseDrawer', HTMLButtonElement);
  const imgWrap = byId('drawerImageWrap');
  const imgEl = byId('drawerImage', HTMLImageElement);
  const titleEl = byId('drawerTitle');
  const codeBadge = byId('drawerCode');
  const descEl = byId('drawerDescription');
  const horarioRow = byId('drawerHorarioRow');
  const horarioEl = byId('drawerHorario');
  const respRow = byId('drawerResponsableRow');
  const respEl = byId('drawerResponsable');
  const tagsRow = byId('drawerTags');
  const officesSection = byId('drawerOfficesList');
  const officesEmpty = byId('drawerOfficesEmpty');
  const btnGoTo = byId('btnDrawerGoTo', HTMLButtonElement);
  const btnStartFrom = byId('btnDrawerStartFrom', HTMLButtonElement);

  let currentNodeId: string | null = null;

  function close(): void {
    if (currentNodeId === null) return;
    currentNodeId = null;
    drawer.classList.add('translate-y-full', 'lg:translate-x-[120%]', 'lg:translate-y-0', 'pointer-events-none', 'opacity-0');
    backdrop.classList.add('hidden');
    drawer.setAttribute('aria-hidden', 'true');
    callbacks.onClose();
  }

  function open(data: BuildingDrawerData): void {
    const { node, profile, offices, highlightedOfficeId, highlightedTramite } = data;
    currentNodeId = node.id;

    // Imagen opcional con fallback limpio
    if (profile?.imagenUrl) {
      imgEl.src = profile.imagenUrl;
      imgEl.alt = node.nombre;
      imgWrap.classList.remove('hidden');
      imgEl.onerror = () => imgWrap.classList.add('hidden');
    } else {
      imgWrap.classList.add('hidden');
      imgEl.removeAttribute('src');
    }

    // Encabezado y ficha básica
    titleEl.textContent = node.nombre;
    if (node.codigo) {
      codeBadge.textContent = node.codigo;
      codeBadge.classList.remove('hidden');
    } else {
      codeBadge.classList.add('hidden');
    }

    descEl.textContent =
      profile?.descripcion || node.descripcion || 'Área o instalación dentro del campus del ITSCe.';

    if (profile?.horario) {
      horarioEl.textContent = profile.horario;
      horarioRow.classList.remove('hidden');
    } else {
      horarioRow.classList.add('hidden');
    }

    if (profile?.responsable) {
      respEl.textContent = profile.responsable;
      respRow.classList.remove('hidden');
    } else {
      respRow.classList.add('hidden');
    }

    // Etiquetas (tags)
    tagsRow.replaceChildren();
    const tags = profile?.tags ?? [];
    tagsRow.classList.toggle('hidden', tags.length === 0);
    for (const tag of tags) {
      const span = document.createElement('span');
      span.className =
        'px-2 py-0.5 rounded-full bg-gris-oscuro border border-gris/50 text-[10px] font-medium text-gris-claro';
      span.textContent = `#${tag}`;
      tagsRow.append(span);
    }

    // Oficinas y trámites en este edificio
    officesSection.replaceChildren();
    const activeOffices = offices.filter((o) => o.activa && o.nodeId === node.id);
    officesEmpty.classList.toggle('hidden', activeOffices.length > 0);

    const normHighlight = highlightedTramite ? normalizeText(highlightedTramite) : null;
    let scrollTarget: HTMLElement | null = null;

    for (const office of activeOffices) {
      const isOfficeMatch = highlightedOfficeId === office.id;
      const card = document.createElement('div');
      card.className = isOfficeMatch
        ? 'rounded-xl bg-azul/20 border border-azul-claro/70 p-3 flex flex-col gap-2 shadow-inner'
        : 'rounded-xl bg-gris-oscuro/70 border border-gris/50 p-3 flex flex-col gap-2';

      const header = document.createElement('div');
      header.className = 'flex items-start justify-between gap-2';

      const nameEl = document.createElement('h4');
      nameEl.className = 'text-xs font-bold text-white leading-snug';
      nameEl.textContent = office.nombre;
      header.append(nameEl);

      if (isOfficeMatch) {
        const matchPill = document.createElement('span');
        matchPill.className =
          'shrink-0 px-1.5 py-0.5 rounded bg-azul-claro/30 text-sky-200 text-[10px] font-semibold';
        matchPill.textContent = 'Coincidencia';
        header.append(matchPill);
        scrollTarget = card;
      }

      card.append(header);

      const metaLines: string[] = [];
      if (office.pisoOUbicacion) metaLines.push(office.pisoOUbicacion);
      if (office.horario) metaLines.push(office.horario);
      if (metaLines.length > 0) {
        const metaEl = document.createElement('p');
        metaEl.className = 'text-[11px] text-gris-claro leading-snug';
        metaEl.textContent = metaLines.join(' · ');
        card.append(metaEl);
      }

      if (office.tramites.length > 0) {
        const listWrap = document.createElement('div');
        listWrap.className = 'flex flex-wrap gap-1.5 pt-0.5';
        for (const tramite of office.tramites) {
          const isTramiteMatch = normHighlight !== null && normalizeText(tramite) === normHighlight;
          const badge = document.createElement('span');
          badge.className = isTramiteMatch
            ? 'px-2 py-0.5 rounded-md bg-emerald-500/25 border border-emerald-400/70 text-emerald-200 text-[11px] font-semibold'
            : 'px-2 py-0.5 rounded-md bg-black/50 border border-gris/50 text-slate-200 text-[11px]';
          badge.textContent = tramite;
          if (isTramiteMatch) scrollTarget = card;
          listWrap.append(badge);
        }
        card.append(listWrap);
      }

      officesSection.append(card);
    }

    // Mostrar drawer y reiniciar scroll del cuerpo desplazable
    drawer.classList.remove('translate-y-full', 'lg:translate-x-[120%]', 'pointer-events-none', 'opacity-0');
    backdrop.classList.remove('hidden');
    drawer.setAttribute('aria-hidden', 'false');
    drawerBody.scrollTop = 0;

    if (scrollTarget) {
      requestAnimationFrame(() => scrollTarget?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    }
  }

  btnClose.addEventListener('click', close);
  backdrop.addEventListener('click', close);
  btnGoTo.addEventListener('click', () => {
    if (currentNodeId) callbacks.onRouteTo(currentNodeId);
  });
  btnStartFrom.addEventListener('click', () => {
    if (currentNodeId) callbacks.onStartFrom(currentNodeId);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && currentNodeId !== null) close();
  });

  return {
    open,
    close,
    getOpenNodeId: () => currentNodeId,
  };
}
