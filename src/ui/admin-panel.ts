import type { Session } from '@supabase/supabase-js';
import { METERS_PER_PIXEL } from '../config';
import { fitAffineTransform } from '../lib/geo-transform';
import { normalizeText } from '../lib/search-index';
import { AdminService } from '../services/admin-service';
import type { BuildingProfile, CampusDataset, CampusNode, CampusOffice, GpsCalibrationPoint } from '../types/map';
import { byId } from './dom';

export type AdminPickKind = 'node' | 'gps';
type AdminTab = 'offices' | 'buildings' | 'gps';

export interface AdminCanvasOverlay {
  readonly gpsPoints: readonly GpsCalibrationPoint[];
  readonly focusNodeId: string | null;
}

export interface AdminPanelCallbacks {
  readonly onDataMutated: () => Promise<void>;
  readonly onRequestMapPick: (kind: AdminPickKind, promptLabel: string) => void;
  readonly onFocusNode: (nodeId: string) => void;
  readonly onViewOnMap?: (nodeId: string) => void;
  readonly onCanvasOverlayChange?: (overlay: AdminCanvasOverlay) => void;
  readonly onClose: () => void;
}

export interface AdminPanelController {
  open(): void;
  close(): void;
  isOpen(): boolean;
  setDataset(dataset: CampusDataset): void;
  receiveMapPick(kind: AdminPickKind, x: number, y: number): void;
  destroy(): void;
}

const parseCsv = (raw: string): string[] =>
  raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

/**
 * Panel Administrativo protegido con Supabase Auth:
 * - Pestaña 1: Oficinas y trámites (reubicación rápida de node_id + CRUD)
 * - Pestaña 2: Edificios y nodos (ficha técnica + mover pin en mapa)
 * - Pestaña 3: Calibración GPS en campo (RMS en vivo + captura mapa/GPS)
 */
export function createAdminPanel(
  initialDataset: CampusDataset,
  callbacks: AdminPanelCallbacks,
): AdminPanelController {
  let dataset = initialDataset;
  let session: Session | null = null;
  let openState = false;
  let activeTab: AdminTab = 'offices';
  let pendingDeleteGpsId: string | null = null;
  let pendingDeleteTimer: number | null = null;

  // Listas completas (activas + inactivas) cargadas desde Supabase para administración
  let adminOffices: CampusOffice[] = initialDataset.offices;
  let adminGpsPoints: GpsCalibrationPoint[] = initialDataset.gpsCalibrationPoints;
  let editingOfficeId: string | null = null;
  let editingGpsId: string | null = null;
  let feedbackTimer: number | null = null;

  /* ---------- Referencias DOM ---------- */
  const panel = byId('adminPanel');
  const backdrop = byId('adminPanelBackdrop');
  const btnClose = byId('btnCloseAdmin', HTMLButtonElement);
  const offlineNotice = byId('adminOfflineNotice');
  const loginView = byId('adminLoginView');
  const loginForm = byId('adminLoginForm', HTMLFormElement);
  const loginEmail = byId('adminEmail', HTMLInputElement);
  const loginPassword = byId('adminPassword', HTMLInputElement);
  const loginError = byId('adminLoginError');
  const loginBtn = byId('btnAdminLogin', HTMLButtonElement);

  const authView = byId('adminAuthView');
  const userEmailEl = byId('adminUserEmail');
  const btnLogout = byId('btnAdminLogout', HTMLButtonElement);
  const feedbackEl = byId('adminFeedback');

  const tabButtons: Record<AdminTab, HTMLButtonElement> = {
    offices: byId('adminTabOffices', HTMLButtonElement),
    buildings: byId('adminTabBuildings', HTMLButtonElement),
    gps: byId('adminTabGps', HTMLButtonElement),
  };
  const tabSections: Record<AdminTab, HTMLElement> = {
    offices: byId('adminSectionOffices'),
    buildings: byId('adminSectionBuildings'),
    gps: byId('adminSectionGps'),
  };

  // Tab 1: Oficinas
  const officeFilter = byId('adminOfficeFilter', HTMLInputElement);
  const btnNewOffice = byId('btnAdminNewOffice', HTMLButtonElement);
  const officeFormWrap = byId('adminOfficeFormWrap');
  const officeForm = byId('adminOfficeForm', HTMLFormElement);
  const officeFormTitle = byId('adminOfficeFormTitle');
  const officeName = byId('adminOfficeName', HTMLInputElement);
  const officeNode = byId('adminOfficeNode', HTMLSelectElement);
  const officeFloor = byId('adminOfficeFloor', HTMLInputElement);
  const officeHorario = byId('adminOfficeHorario', HTMLInputElement);
  const officeTramites = byId('adminOfficeTramites', HTMLTextAreaElement);
  const officeKeywords = byId('adminOfficeKeywords', HTMLInputElement);
  const officeActive = byId('adminOfficeActive', HTMLInputElement);
  const btnCancelOffice = byId('btnAdminCancelOffice', HTMLButtonElement);
  const officesList = byId('adminOfficesList');

  // Tab 2: Edificios y Nodos
  const nodeSelect = byId('adminNodeSelect', HTMLSelectElement);
  const buildingForm = byId('adminBuildingForm', HTMLFormElement);
  const nodeName = byId('adminNodeName', HTMLInputElement);
  const nodeCode = byId('adminNodeCode', HTMLInputElement);
  const nodeX = byId('adminNodeX', HTMLInputElement);
  const nodeY = byId('adminNodeY', HTMLInputElement);
  const btnPickNode = byId('btnAdminPickNode', HTMLButtonElement);
  const profileFieldsWrap = byId('adminProfileFieldsWrap');
  const profileDesc = byId('adminProfileDesc', HTMLTextAreaElement);
  const profileHorario = byId('adminProfileHorario', HTMLInputElement);
  const profileResp = byId('adminProfileResp', HTMLInputElement);
  const profileImg = byId('adminProfileImg', HTMLInputElement);
  const profileFile = byId('adminProfileFile', HTMLInputElement);
  const btnUploadPhoto = byId('btnAdminUploadPhoto', HTMLButtonElement);
  const photoHint = byId('adminPhotoHint');
  const photoPreview = byId('adminPhotoPreview', HTMLImageElement);
  const profileTags = byId('adminProfileTags', HTMLInputElement);

  // Tab 3: Calibración GPS
  const rmsStatusEl = byId('adminGpsRmsStatus');
  const rmsDetailEl = byId('adminGpsRmsDetail');
  const rmsHintEl = byId('adminGpsRmsHint');
  const gpsForm = byId('adminGpsForm', HTMLFormElement);
  const gpsFormTitle = byId('adminGpsFormTitle');
  const gpsLabel = byId('adminGpsLabel', HTMLInputElement);
  const gpsCanvasX = byId('adminGpsCanvasX', HTMLInputElement);
  const gpsCanvasY = byId('adminGpsCanvasY', HTMLInputElement);
  const gpsLat = byId('adminGpsLat', HTMLInputElement);
  const gpsLng = byId('adminGpsLng', HTMLInputElement);
  const gpsActive = byId('adminGpsActive', HTMLInputElement);
  const btnPickGpsMap = byId('btnAdminPickGpsMap', HTMLButtonElement);
  const btnReadDeviceGps = byId('btnAdminReadDeviceGps', HTMLButtonElement);
  const gpsReadHint = byId('adminGpsReadHint');
  const btnResetGpsForm = byId('btnAdminResetGpsForm', HTMLButtonElement);
  const gpsList = byId('adminGpsList');

  /* ---------- Utilidades UI ---------- */
  function showFeedback(message: string, tone: 'ok' | 'error' | 'info' = 'ok'): void {
    if (feedbackTimer !== null) window.clearTimeout(feedbackTimer);
    const toneClass =
      tone === 'error'
        ? 'bg-rose-950/90 border-rose-500/70 text-rose-200'
        : tone === 'info'
          ? 'bg-azul/40 border-azul-claro/60 text-sky-200'
          : 'bg-emerald-950/90 border-emerald-500/70 text-emerald-200';
    feedbackEl.className = `px-3 py-2 rounded-xl border text-xs font-medium ${toneClass}`;
    feedbackEl.textContent = message;
    feedbackEl.classList.remove('hidden');
    feedbackTimer = window.setTimeout(() => feedbackEl.classList.add('hidden'), 4500);
  }

  function getBuildings(): CampusNode[] {
    return dataset.graph.nodes
      .filter((n) => n.tipo === 'edificio')
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  function getProfile(nodeId: string): BuildingProfile | undefined {
    return dataset.profiles.find((p) => p.nodeId === nodeId);
  }

  function syncCanvasOverlay(): void {
    if (!openState || !session) {
      callbacks.onCanvasOverlayChange?.({ gpsPoints: [], focusNodeId: null });
      return;
    }
    if (activeTab === 'gps') {
      callbacks.onCanvasOverlayChange?.({ gpsPoints: adminGpsPoints, focusNodeId: null });
    } else if (activeTab === 'buildings') {
      callbacks.onCanvasOverlayChange?.({ gpsPoints: [], focusNodeId: nodeSelect.value || null });
    } else {
      callbacks.onCanvasOverlayChange?.({ gpsPoints: [], focusNodeId: null });
    }
  }

  function setTab(tab: AdminTab): void {
    activeTab = tab;
    (Object.keys(tabButtons) as AdminTab[]).forEach((key) => {
      const isSelected = key === tab;
      tabSections[key].classList.toggle('hidden', !isSelected);
      tabButtons[key].className = isSelected
        ? 'flex-1 py-2 px-2 rounded-lg bg-azul text-white border border-azul-claro/60 text-xs font-semibold cursor-pointer transition-colors'
        : 'flex-1 py-2 px-2 rounded-lg bg-gris-oscuro/70 hover:bg-gris-oscuro text-gris-claro hover:text-white border border-gris/40 text-xs font-medium cursor-pointer transition-colors';
      tabButtons[key].setAttribute('aria-selected', String(isSelected));
    });
    syncCanvasOverlay();
  }

  function syncAuthUi(): void {
    const configured = AdminService.isSupabaseConfigured();
    offlineNotice.classList.toggle('hidden', configured);

    if (!configured || !session) {
      loginView.classList.remove('hidden');
      authView.classList.add('hidden');
      loginForm.classList.toggle('hidden', !configured);
      syncCanvasOverlay();
      return;
    }

    loginView.classList.add('hidden');
    authView.classList.remove('hidden');
    userEmailEl.textContent = session.user.email ?? 'Administrador';
    renderAllTabs();
    syncCanvasOverlay();
  }

  async function refreshAdminCatalog(): Promise<void> {
    if (!session) return;
    const res = await AdminService.fetchAdminCatalog();
    if (!res.ok) {
      showFeedback(res.error, 'error');
      return;
    }
    adminOffices = res.data.offices;
    adminGpsPoints = res.data.gpsPoints;
    renderOfficesList();
    renderGpsTab();
    syncCanvasOverlay();
  }

  /* ---------- Tab 1: Oficinas ---------- */
  function fillOfficeNodeSelect(): void {
    const prev = officeNode.value;
    officeNode.length = 1;
    for (const b of getBuildings()) officeNode.add(new Option(b.nombre, b.id));
    if (prev) officeNode.value = prev;
  }

  function openOfficeForm(office?: CampusOffice): void {
    fillOfficeNodeSelect();
    editingOfficeId = office?.id ?? null;
    officeFormTitle.textContent = office ? `Editar: ${office.nombre}` : 'Nueva oficina / ventanilla';
    officeName.value = office?.nombre ?? '';
    officeNode.value = office?.nodeId ?? '';
    officeFloor.value = office?.pisoOUbicacion ?? '';
    officeHorario.value = office?.horario ?? '';
    officeTramites.value = office ? office.tramites.join(', ') : '';
    officeKeywords.value = office ? office.keywords.join(', ') : '';
    officeActive.checked = office ? office.activa : true;
    officeFormWrap.classList.remove('hidden');
    officeName.focus();
  }

  function closeOfficeForm(): void {
    editingOfficeId = null;
    officeFormWrap.classList.add('hidden');
  }

  function renderOfficesList(): void {
    officesList.replaceChildren();
    const q = normalizeText(officeFilter.value);
    const buildings = getBuildings();

    const filtered = adminOffices.filter((o) => {
      if (!q) return true;
      const hay = normalizeText([o.nombre, o.pisoOUbicacion ?? '', ...o.tramites, ...o.keywords].join(' '));
      return hay.includes(q);
    });

    if (filtered.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'text-xs text-gris-claro text-center py-4';
      empty.textContent = 'No se encontraron oficinas con ese filtro.';
      officesList.append(empty);
      return;
    }

    for (const office of filtered) {
      const card = document.createElement('div');
      card.className = office.activa
        ? 'rounded-xl bg-gris-oscuro/70 border border-gris/50 p-3 flex flex-col gap-2'
        : 'rounded-xl bg-gris-oscuro/40 border border-gris/30 p-3 flex flex-col gap-2 opacity-75';

      const top = document.createElement('div');
      top.className = 'flex items-start justify-between gap-2';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'min-w-0';
      const title = document.createElement('p');
      title.className = 'text-xs font-bold text-white truncate';
      title.textContent = office.nombre;
      const meta = document.createElement('p');
      meta.className = 'text-[11px] text-gris-claro truncate';
      meta.textContent = `${office.tramites.length} trámite(s)${office.pisoOUbicacion ? ` · ${office.pisoOUbicacion}` : ''}`;
      titleWrap.append(title, meta);

      const actions = document.createElement('div');
      actions.className = 'flex items-center gap-1.5 shrink-0';

      const btnToggle = document.createElement('button');
      btnToggle.type = 'button';
      btnToggle.className = office.activa
        ? 'px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-semibold cursor-pointer'
        : 'px-2 py-0.5 rounded-md bg-gris/30 text-gris-claro border border-gris/50 text-[10px] font-semibold cursor-pointer';
      btnToggle.textContent = office.activa ? 'Activa' : 'Inactiva';
      btnToggle.addEventListener('click', () => {
        void (async () => {
          const res = await AdminService.toggleOfficeActive(office.id, !office.activa);
          if (!res.ok) return showFeedback(res.error, 'error');
          showFeedback(`Oficina "${office.nombre}" ${!office.activa ? 'activada' : 'desactivada'}.`);
          await callbacks.onDataMutated();
          await refreshAdminCatalog();
        })();
      });

      const btnEdit = document.createElement('button');
      btnEdit.type = 'button';
      btnEdit.className =
        'px-2 py-0.5 rounded-md bg-azul/50 hover:bg-azul text-sky-200 border border-azul-claro/40 text-[10px] font-semibold cursor-pointer';
      btnEdit.textContent = 'Editar';
      btnEdit.addEventListener('click', () => openOfficeForm(office));

      if (office.nodeId) {
        const targetNodeId = office.nodeId;
        const btnView = document.createElement('button');
        btnView.type = 'button';
        btnView.className =
          'px-2 py-0.5 rounded-md bg-black/60 hover:bg-gris text-slate-200 border border-gris/50 text-[10px] font-semibold cursor-pointer';
        btnView.textContent = 'Ver en mapa';
        btnView.addEventListener('click', () => {
          if (window.innerWidth < 1024) close();
          callbacks.onViewOnMap?.(targetNodeId);
        });
        actions.append(btnView);
      }

      actions.append(btnToggle, btnEdit);
      top.append(titleWrap, actions);

      // Selector rápido de reubicación de edificio
      const relocRow = document.createElement('label');
      relocRow.className = 'flex items-center gap-2 text-[11px] text-gris-claro';
      const relocLbl = document.createElement('span');
      relocLbl.className = 'shrink-0';
      relocLbl.textContent = 'Edificio:';

      const relocSelect = document.createElement('select');
      relocSelect.className =
        'flex-1 min-w-0 bg-black/70 border border-gris/60 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-azul-claro';
      relocSelect.add(new Option('-- Sin asignar --', ''));
      for (const b of buildings) relocSelect.add(new Option(b.nombre, b.id));
      relocSelect.value = office.nodeId ?? '';
      relocSelect.addEventListener('change', () => {
        const nextNodeId = relocSelect.value || null;
        void (async () => {
          const res = await AdminService.relocateOffice(office.id, nextNodeId);
          if (!res.ok) {
            relocSelect.value = office.nodeId ?? '';
            return showFeedback(res.error, 'error');
          }
          const targetName = buildings.find((b) => b.id === nextNodeId)?.nombre ?? 'Sin asignar';
          showFeedback(`"${office.nombre}" reubicada en ${targetName}.`);
          await callbacks.onDataMutated();
          await refreshAdminCatalog();
          if (nextNodeId) callbacks.onFocusNode(nextNodeId);
        })();
      });

      relocRow.append(relocLbl, relocSelect);
      card.append(top, relocRow);
      officesList.append(card);
    }
  }

  /* ---------- Tab 2: Edificios y Nodos ---------- */
  function fillNodeSelect(): void {
    const prev = nodeSelect.value;
    nodeSelect.replaceChildren();
    const edificios = getBuildings();
    const cruces = dataset.graph.nodes
      .filter((n) => n.tipo === 'cruce')
      .sort((a, b) => a.id.localeCompare(b.id, 'es'));

    const grpEdif = document.createElement('optgroup');
    grpEdif.label = `Edificios (${edificios.length})`;
    for (const n of edificios) grpEdif.append(new Option(`${n.nombre} (${n.id})`, n.id));

    const grpCruces = document.createElement('optgroup');
    grpCruces.label = `Cruces del grafo (${cruces.length})`;
    for (const n of cruces) grpCruces.append(new Option(`${n.id} (${n.x}, ${n.y})`, n.id));

    nodeSelect.append(grpEdif, grpCruces);
    if (prev && dataset.graph.nodes.some((n) => n.id === prev)) nodeSelect.value = prev;
    loadSelectedNodeForm();
  }

  function loadSelectedNodeForm(): void {
    const node = dataset.graph.nodes.find((n) => n.id === nodeSelect.value);
    if (!node) return;
    const profile = getProfile(node.id);
    const isBuilding = node.tipo === 'edificio';

    nodeName.value = node.nombre;
    nodeName.required = isBuilding;
    nodeCode.value = node.codigo ?? '';
    nodeX.value = String(Math.round(node.x));
    nodeY.value = String(Math.round(node.y));

    profileFieldsWrap.classList.toggle('hidden', !isBuilding);
    profileDesc.value = profile?.descripcion ?? '';
    profileHorario.value = profile?.horario ?? '';
    profileResp.value = profile?.responsable ?? '';
    profileImg.value = profile?.imagenUrl ?? '';
    profileFile.value = '';
    photoHint.textContent = '';
    if (profile?.imagenUrl) {
      photoPreview.src = profile.imagenUrl;
      photoPreview.classList.remove('hidden');
      photoPreview.onerror = () => photoPreview.classList.add('hidden');
    } else {
      photoPreview.classList.add('hidden');
      photoPreview.removeAttribute('src');
    }
    profileTags.value = profile ? profile.tags.join(', ') : '';
    syncCanvasOverlay();
  }

  /* ---------- Tab 3: Calibración GPS ---------- */
  function resetGpsForm(): void {
    editingGpsId = null;
    gpsFormTitle.textContent = 'Nuevo punto de calibración';
    gpsLabel.value = '';
    gpsCanvasX.value = '';
    gpsCanvasY.value = '';
    gpsLat.value = '';
    gpsLng.value = '';
    gpsActive.checked = true;
    gpsReadHint.textContent = '';
  }

  function loadGpsPointToForm(p: GpsCalibrationPoint): void {
    editingGpsId = p.id;
    gpsFormTitle.textContent = `Editar: ${p.etiqueta}`;
    gpsLabel.value = p.etiqueta;
    gpsCanvasX.value = String(Math.round(p.canvasX));
    gpsCanvasY.value = String(Math.round(p.canvasY));
    gpsLat.value = String(p.lat);
    gpsLng.value = String(p.lng);
    gpsActive.checked = p.activo;
    gpsReadHint.textContent = '';
    gpsLabel.focus();
  }

  function renderGpsRmsDiagnostic(): void {
    const activeCount = adminGpsPoints.filter((p) => p.activo).length;
    const transform = fitAffineTransform(adminGpsPoints, { metersPerPixel: METERS_PER_PIXEL });

    if (transform) {
      rmsStatusEl.textContent = `Calibración válida (${activeCount} puntos activos)`;
      rmsStatusEl.className = 'text-xs font-bold text-emerald-300';
      rmsDetailEl.textContent = `Error residual RMS: ${transform.rmsErrorMeters.toFixed(2)} m (${transform.rmsErrorPx.toFixed(1)} px)`;
      if (activeCount === 3) {
        rmsHintEl.textContent =
          'Nota: 3 puntos definen un plano afín exacto sin redundancia (RMS 0.00 m). Captura un 4.º punto de control para medir el error real en terreno.';
        rmsHintEl.classList.remove('hidden');
      } else {
        rmsHintEl.classList.add('hidden');
      }
    } else if (activeCount >= 3) {
      rmsStatusEl.textContent = 'Puntos colineales o inválidos';
      rmsStatusEl.className = 'text-xs font-bold text-rose-300';
      rmsDetailEl.textContent = 'Elige al menos 3 puntos que formen un triángulo amplio en el campus.';
      rmsHintEl.classList.add('hidden');
    } else {
      rmsStatusEl.textContent = `Sin calibrar (${activeCount}/3 puntos activos)`;
      rmsStatusEl.className = 'text-xs font-bold text-amber-300';
      rmsDetailEl.textContent = 'Activa al menos 3 puntos de control distribuidos en el plano.';
      rmsHintEl.classList.add('hidden');
    }
  }

  function renderGpsTab(): void {
    renderGpsRmsDiagnostic();
    gpsList.replaceChildren();

    if (adminGpsPoints.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'text-xs text-gris-claro text-center py-3';
      empty.textContent = 'No hay puntos de control GPS registrados.';
      gpsList.append(empty);
      return;
    }

    for (const pt of adminGpsPoints) {
      const card = document.createElement('div');
      card.className = pt.activo
        ? 'rounded-xl bg-gris-oscuro/70 border border-azul-claro/40 p-2.5 flex flex-col gap-1.5'
        : 'rounded-xl bg-gris-oscuro/40 border border-gris/40 p-2.5 flex flex-col gap-1.5 opacity-80';

      const top = document.createElement('div');
      top.className = 'flex items-start justify-between gap-2';

      const title = document.createElement('p');
      title.className = 'text-xs font-bold text-white leading-snug';
      title.textContent = pt.etiqueta;

      const actions = document.createElement('div');
      actions.className = 'flex items-center gap-1 shrink-0';

      const btnAct = document.createElement('button');
      btnAct.type = 'button';
      btnAct.className = pt.activo
        ? 'px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-semibold cursor-pointer'
        : 'px-2 py-0.5 rounded-md bg-gris/30 text-gris-claro border border-gris/50 text-[10px] font-semibold cursor-pointer';
      btnAct.textContent = pt.activo ? 'Activo' : 'Inactivo';
      btnAct.addEventListener('click', () => {
        void (async () => {
          const res = await AdminService.toggleGpsPointActive(pt.id, !pt.activo);
          if (!res.ok) return showFeedback(res.error, 'error');
          showFeedback(`Punto "${pt.etiqueta}" ${!pt.activo ? 'activado' : 'desactivado'}.`);
          await callbacks.onDataMutated();
          await refreshAdminCatalog();
        })();
      });

      const btnEdit = document.createElement('button');
      btnEdit.type = 'button';
      btnEdit.className =
        'px-2 py-0.5 rounded-md bg-azul/50 hover:bg-azul text-sky-200 border border-azul-claro/40 text-[10px] font-semibold cursor-pointer';
      btnEdit.textContent = 'Editar';
      btnEdit.addEventListener('click', () => loadGpsPointToForm(pt));

      const isConfirming = pendingDeleteGpsId === pt.id;
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = isConfirming
        ? 'px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white border border-rose-300 text-[10px] font-bold cursor-pointer'
        : 'px-2 py-0.5 rounded-md bg-rose-950/70 hover:bg-rose-900 text-rose-200 border border-rose-500/40 text-[10px] font-semibold cursor-pointer';
      btnDel.textContent = isConfirming ? '¿Confirmar?' : 'Borrar';
      btnDel.addEventListener('click', () => {
        if (pendingDeleteGpsId !== pt.id) {
          pendingDeleteGpsId = pt.id;
          if (pendingDeleteTimer !== null) window.clearTimeout(pendingDeleteTimer);
          pendingDeleteTimer = window.setTimeout(() => {
            pendingDeleteGpsId = null;
            renderGpsTab();
          }, 4000);
          renderGpsTab();
          return;
        }
        pendingDeleteGpsId = null;
        if (pendingDeleteTimer !== null) window.clearTimeout(pendingDeleteTimer);
        void (async () => {
          const res = await AdminService.deleteGpsPoint(pt.id);
          if (!res.ok) return showFeedback(res.error, 'error');
          if (editingGpsId === pt.id) resetGpsForm();
          showFeedback(`Punto "${pt.etiqueta}" eliminado.`);
          await callbacks.onDataMutated();
          await refreshAdminCatalog();
        })();
      });

      actions.append(btnAct, btnEdit, btnDel);
      top.append(title, actions);

      const coords = document.createElement('p');
      coords.className = 'text-[11px] font-mono text-gris-claro';
      coords.textContent = `GPS: ${pt.lat.toFixed(6)}, ${pt.lng.toFixed(6)} · Plano: (${Math.round(pt.canvasX)}, ${Math.round(pt.canvasY)})`;

      card.append(top, coords);
      gpsList.append(card);
    }
  }

  function renderAllTabs(): void {
    fillOfficeNodeSelect();
    renderOfficesList();
    fillNodeSelect();
    renderGpsTab();
  }

  /* ---------- Eventos ---------- */
  function open(): void {
    openState = true;
    panel.classList.remove('translate-x-full', 'opacity-0', 'pointer-events-none');
    backdrop.classList.remove('hidden');
    panel.setAttribute('aria-hidden', 'false');
    syncAuthUi();
    if (session) void refreshAdminCatalog();
  }

  function close(): void {
    if (!openState) return;
    openState = false;
    panel.classList.add('translate-x-full', 'opacity-0', 'pointer-events-none');
    backdrop.classList.add('hidden');
    panel.setAttribute('aria-hidden', 'true');
    syncCanvasOverlay();
    callbacks.onClose();
  }

  btnClose.addEventListener('click', close);
  backdrop.addEventListener('click', close);

  (Object.keys(tabButtons) as AdminTab[]).forEach((tab) => {
    tabButtons[tab].addEventListener('click', () => setTab(tab));
  });

  loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    loginError.classList.add('hidden');
    loginBtn.disabled = true;
    loginBtn.textContent = 'Verificando…';
    void (async () => {
      const res = await AdminService.signInAdmin(loginEmail.value, loginPassword.value);
      loginBtn.disabled = false;
      loginBtn.textContent = 'Iniciar sesión';
      if (!res.ok) {
        loginError.textContent = res.error;
        loginError.classList.remove('hidden');
        return;
      }
      session = res.data;
      loginPassword.value = '';
      syncAuthUi();
      await refreshAdminCatalog();
      showFeedback('Sesión administrativa iniciada.');
    })();
  });

  btnLogout.addEventListener('click', () => {
    void (async () => {
      const res = await AdminService.signOutAdmin();
      if (!res.ok) return showFeedback(res.error, 'error');
      session = null;
      syncAuthUi();
    })();
  });

  // Tab 1 events
  officeFilter.addEventListener('input', renderOfficesList);
  btnNewOffice.addEventListener('click', () => openOfficeForm());
  btnCancelOffice.addEventListener('click', closeOfficeForm);
  officeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const payload = {
      nombre: officeName.value,
      nodeId: officeNode.value || null,
      pisoOUbicacion: officeFloor.value || null,
      horario: officeHorario.value || null,
      tramites: parseCsv(officeTramites.value),
      keywords: parseCsv(officeKeywords.value),
      activa: officeActive.checked,
    };
    void (async () => {
      const res = editingOfficeId
        ? await AdminService.updateOffice(editingOfficeId, payload)
        : await AdminService.createOffice(payload);
      if (!res.ok) return showFeedback(res.error, 'error');
      closeOfficeForm();
      showFeedback(`Oficina "${res.data.nombre}" guardada.`);
      await callbacks.onDataMutated();
      await refreshAdminCatalog();
    })();
  });

  // Tab 2 events
  nodeSelect.addEventListener('change', () => {
    loadSelectedNodeForm();
    if (nodeSelect.value) callbacks.onFocusNode(nodeSelect.value);
  });

  btnPickNode.addEventListener('click', () => {
    const node = dataset.graph.nodes.find((n) => n.id === nodeSelect.value);
    if (!node) return;
    panel.classList.add('translate-x-full', 'opacity-0', 'pointer-events-none');
    backdrop.classList.add('hidden');
    callbacks.onRequestMapPick('node', `Toca en el plano la nueva posición para "${node.nombre || node.id}"`);
  });

  btnUploadPhoto.addEventListener('click', () => {
    const node = dataset.graph.nodes.find((n) => n.id === nodeSelect.value);
    const file = profileFile.files?.[0];
    if (!node || node.tipo !== 'edificio') {
      photoHint.textContent = 'Selecciona un edificio válido antes de subir una fotografía.';
      return;
    }
    if (!file) {
      photoHint.textContent = 'Elige primero un archivo de imagen (WebP, JPG o PNG).';
      return;
    }
    btnUploadPhoto.disabled = true;
    photoHint.textContent = 'Optimizando y subiendo fotografía a Supabase Storage…';
    void (async () => {
      const res = await AdminService.uploadBuildingImage(node.id, file);
      btnUploadPhoto.disabled = false;
      if (!res.ok) {
        photoHint.textContent = res.error;
        showFeedback(res.error, 'error');
        return;
      }
      profileImg.value = res.data;
      photoPreview.src = res.data;
      photoPreview.classList.remove('hidden');
      profileFile.value = '';
      photoHint.textContent = 'Fotografía subida y guardada en la ficha del edificio.';
      showFeedback(`Foto actualizada para "${node.nombre}".`);
      await callbacks.onDataMutated();
    })();
  });

  buildingForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const node = dataset.graph.nodes.find((n) => n.id === nodeSelect.value);
    if (!node) return;
    const x = Number.parseFloat(nodeX.value);
    const y = Number.parseFloat(nodeY.value);
    const moved = Math.round(x) !== Math.round(node.x) || Math.round(y) !== Math.round(node.y);
    if (moved && !window.confirm(`¿Confirmar cambio de coordenadas de "${node.nombre || node.id}" a (${Math.round(x)}, ${Math.round(y)})?`)) {
      return;
    }

    void (async () => {
      const res = await AdminService.updateNodeAndProfile({
        id: node.id,
        tipo: node.tipo,
        nombre: nodeName.value,
        codigo: nodeCode.value || null,
        x,
        y,
        descripcion: profileDesc.value,
        horario: profileHorario.value,
        responsable: profileResp.value || null,
        imagenUrl: profileImg.value || null,
        tags: parseCsv(profileTags.value),
      });
      if (!res.ok) return showFeedback(res.error, 'error');
      showFeedback(`"${nodeName.value || node.id}" actualizado correctamente.`);
      await callbacks.onDataMutated();
      loadSelectedNodeForm();
    })();
  });

  // Tab 3 events
  btnPickGpsMap.addEventListener('click', () => {
    panel.classList.add('translate-x-full', 'opacity-0', 'pointer-events-none');
    backdrop.classList.add('hidden');
    const lbl = gpsLabel.value.trim() || 'nuevo punto GPS';
    callbacks.onRequestMapPick('gps', `Toca en el plano la ubicación exacta de "${lbl}"`);
  });

  btnReadDeviceGps.addEventListener('click', () => {
    if (!('geolocation' in navigator)) {
      gpsReadHint.textContent = 'Tu navegador no soporta geolocalización.';
      return;
    }
    btnReadDeviceGps.disabled = true;
    gpsReadHint.textContent = 'Leyendo GPS de alta precisión…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        btnReadDeviceGps.disabled = false;
        gpsLat.value = pos.coords.latitude.toFixed(7);
        gpsLng.value = pos.coords.longitude.toFixed(7);
        gpsReadHint.textContent = `Lectura capturada (±${Math.round(pos.coords.accuracy)} m).`;
      },
      (err) => {
        btnReadDeviceGps.disabled = false;
        gpsReadHint.textContent = `Error GPS: ${err.message || 'no se pudo leer ubicación.'}`;
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  });

  btnResetGpsForm.addEventListener('click', resetGpsForm);

  gpsForm.addEventListener('submit', (e) => {
    e.preventDefault();
    void (async () => {
      const res = await AdminService.upsertGpsPoint({
        id: editingGpsId ?? undefined,
        etiqueta: gpsLabel.value,
        lat: Number.parseFloat(gpsLat.value),
        lng: Number.parseFloat(gpsLng.value),
        canvasX: Number.parseFloat(gpsCanvasX.value),
        canvasY: Number.parseFloat(gpsCanvasY.value),
        activo: gpsActive.checked,
      });
      if (!res.ok) return showFeedback(res.error, 'error');
      resetGpsForm();
      showFeedback(`Punto "${res.data.etiqueta}" guardado.`);
      await callbacks.onDataMutated();
      await refreshAdminCatalog();
    })();
  });

  /* ---------- Suscripción de sesión ---------- */
  const unsubscribeAuth = AdminService.onAuthStateChange((nextSession) => {
    session = nextSession;
    if (openState) {
      syncAuthUi();
      if (session) void refreshAdminCatalog();
    }
  });

  void AdminService.getAdminSession().then((initialSession) => {
    session = initialSession;
    if (openState) {
      syncAuthUi();
      if (session) void refreshAdminCatalog();
    }
  });

  setTab('offices');

  return {
    open,
    close,
    isOpen: () => openState,
    setDataset(nextDataset: CampusDataset): void {
      dataset = nextDataset;
      if (!session) {
        adminOffices = nextDataset.offices;
        adminGpsPoints = nextDataset.gpsCalibrationPoints;
      }
      if (openState && session) {
        fillOfficeNodeSelect();
        fillNodeSelect();
      }
    },
    receiveMapPick(kind: AdminPickKind, x: number, y: number): void {
      if (openState) {
        panel.classList.remove('translate-x-full', 'opacity-0', 'pointer-events-none');
        backdrop.classList.remove('hidden');
      }
      const rx = String(Math.round(x));
      const ry = String(Math.round(y));
      if (kind === 'node') {
        setTab('buildings');
        nodeX.value = rx;
        nodeY.value = ry;
        showFeedback(`Coordenadas capturadas: (${rx}, ${ry}). Pulsa "Guardar cambios" para confirmar.`, 'info');
      } else {
        setTab('gps');
        gpsCanvasX.value = rx;
        gpsCanvasY.value = ry;
        showFeedback(`Punto en plano capturado: (${rx}, ${ry}). Ahora lee el GPS y guarda.`, 'info');
      }
    },
    destroy(): void {
      unsubscribeAuth();
      if (feedbackTimer !== null) window.clearTimeout(feedbackTimer);
      if (pendingDeleteTimer !== null) window.clearTimeout(pendingDeleteTimer);
    },
  };
}
