import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Crosshair,
  Home,
  LocateFixed,
  LogOut,
  MapPin,
  Maximize,
  Mic,
  Minus,
  Navigation,
  Plus,
  RefreshCw,
  RotateCcw,
  Route,
  Search,
  Send,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Upload,
  User,
  Volume2,
  VolumeX,
  X,
  createIcons,
} from 'lucide';
import { byId } from './dom';

export function refreshIcons(): void {
  createIcons({
    icons: {
      MapPin,
      ArrowRight,
      Building2,
      Clock,
      Crosshair,
      Home,
      LocateFixed,
      LogOut,
      Navigation,
      Route,
      RotateCcw,
      CheckCircle2,
      Plus,
      RefreshCw,
      Minus,
      Maximize,
      Mic,
      Search,
      Send,
      Shield,
      SlidersHorizontal,
      Sparkles,
      Upload,
      User,
      Volume2,
      VolumeX,
      X,
    },
  });
}

export function showError(mensaje: string): void {
  let aviso = document.getElementById('avisoError');
  if (!aviso) {
    aviso = document.createElement('div');
    aviso.id = 'avisoError';
    aviso.setAttribute('role', 'alert');
    aviso.style.cssText =
      'position:fixed;top:0;left:0;right:0;z-index:9999;background:#be123c;color:#fff;font:13px system-ui,Arial;padding:8px 12px;text-align:center';
    document.body.appendChild(aviso);
  }
  aviso.textContent = 'Error en la aplicación: ' + mensaje;
}

/** Navegación por hash entre #inicio, #mapa y #admin. */
export function initScreens(onShowMap: () => void, onAdminRoute?: (isAdmin: boolean) => void): void {
  const mostrar = (): void => {
    const isAdmin = location.hash === '#admin';
    const actual = location.hash === '#mapa' || isAdmin ? 'Mapa' : 'Inicio';
    for (const nombre of ['Inicio', 'Mapa']) byId('pantalla' + nombre).hidden = nombre !== actual;
    window.scrollTo(0, 0);
    if (actual === 'Mapa') {
      try {
        onShowMap();
      } catch (error) {
        showError(error instanceof Error ? error.message : String(error));
      }
    }
    onAdminRoute?.(isAdmin);
    refreshIcons();
  };
  window.addEventListener('hashchange', mostrar);
  window.addEventListener('error', (e) => showError(e.message));
  byId('btnIniciar').addEventListener('click', (e) => {
    e.preventDefault();
    location.hash = '#mapa';
  });
  mostrar();
}
