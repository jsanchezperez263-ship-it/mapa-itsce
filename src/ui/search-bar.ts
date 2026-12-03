import type { CampusSearchIndex, QuickAccessChip, SearchResult, SearchResultKind } from '../lib/search-index';
import { byId } from './dom';

export interface SearchBarCallbacks {
  readonly onSelectResult: (result: SearchResult) => void;
  readonly onSelectChip: (chip: QuickAccessChip) => void;
  readonly onFocusChange?: (active: boolean) => void;
}

const KIND_META: Readonly<Record<SearchResultKind, { readonly label: string; readonly badgeClass: string }>> = {
  tramite: {
    label: 'Trámite',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  },
  oficina: {
    label: 'Oficina',
    badgeClass: 'bg-azul-claro/25 text-sky-300 border-azul-claro/50',
  },
  edificio: {
    label: 'Edificio',
    badgeClass: 'bg-gris/30 text-gris-claro border-gris/60',
  },
};

export interface SearchBarController {
  setIndex(nextIndex: CampusSearchIndex): void;
  clear(): void;
  closeDropdown(): void;
}

/**
 * Barra de búsqueda flotante con resultados agrupados/normalizados y chips de accesos rápidos.
 */
export function createSearchBar(
  initialIndex: CampusSearchIndex,
  callbacks: SearchBarCallbacks,
): SearchBarController {
  let index = initialIndex;
  let currentResults: SearchResult[] = [];
  let activeIdx = -1;

  const container = byId('searchContainer');
  const input = byId('searchInput', HTMLInputElement);
  const clearBtn = byId('btnClearSearch', HTMLButtonElement);
  const dropdown = byId('searchResultsPanel');
  const resultsList = byId('searchResultsList');
  const emptyState = byId('searchEmptyState');
  const chipsRow = byId('quickChipsRow');

  function renderChips(): void {
    chipsRow.replaceChildren();
    for (const chip of index.getQuickChips()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        'shrink-0 px-2.5 py-1 rounded-full bg-black/80 hover:bg-azul border border-gris/60 hover:border-azul-claro text-[11px] font-medium text-slate-200 hover:text-white shadow transition-colors cursor-pointer whitespace-nowrap';
      btn.textContent = chip.label;
      btn.addEventListener('click', () => {
        input.value = chip.label;
        clearBtn.classList.remove('hidden');
        closeDropdown();
        callbacks.onSelectChip(chip);
      });
      chipsRow.append(btn);
    }
  }

  function closeDropdown(): void {
    dropdown.classList.add('hidden');
    activeIdx = -1;
    if (document.activeElement !== input) {
      callbacks.onFocusChange?.(false);
    }
  }

  function openDropdown(): void {
    dropdown.classList.remove('hidden');
    callbacks.onFocusChange?.(true);
  }

  function highlightActive(): void {
    const buttons = resultsList.querySelectorAll<HTMLButtonElement>('button[data-search-idx]');
    buttons.forEach((btn, i) => {
      const active = i === activeIdx;
      btn.classList.toggle('bg-azul/40', active);
      btn.setAttribute('aria-selected', String(active));
      if (active) btn.scrollIntoView({ block: 'nearest' });
    });
  }

  function selectResult(result: SearchResult): void {
    input.value = result.title;
    clearBtn.classList.remove('hidden');
    input.blur();
    closeDropdown();
    callbacks.onFocusChange?.(false);
    callbacks.onSelectResult(result);
  }

  function renderResults(query: string): void {
    const trimmed = query.trim();
    clearBtn.classList.toggle('hidden', trimmed.length === 0);

    if (!trimmed) {
      currentResults = [];
      resultsList.replaceChildren();
      emptyState.classList.add('hidden');
      closeDropdown();
      return;
    }

    currentResults = index.search(trimmed, 10);
    activeIdx = -1;
    resultsList.replaceChildren();

    if (currentResults.length === 0) {
      emptyState.classList.remove('hidden');
      openDropdown();
      return;
    }

    emptyState.classList.add('hidden');
    currentResults.forEach((result, i) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.searchIdx = String(i);
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', 'false');
      btn.className =
        'w-full text-left px-3 py-2.5 hover:bg-gris-oscuro/90 flex items-start justify-between gap-2.5 transition-colors cursor-pointer';

      const left = document.createElement('div');
      left.className = 'min-w-0 flex-1';

      const titleEl = document.createElement('p');
      titleEl.className = 'text-xs font-semibold text-white truncate';
      titleEl.textContent = result.title;

      const subEl = document.createElement('p');
      subEl.className = 'text-[11px] text-gris-claro truncate mt-0.5';
      subEl.textContent = result.subtitle;

      left.append(titleEl, subEl);

      if (result.horario) {
        const hoursEl = document.createElement('p');
        hoursEl.className = 'text-[10px] text-slate-400 truncate mt-0.5';
        hoursEl.textContent = result.horario;
        left.append(hoursEl);
      }

      const meta = KIND_META[result.kind];
      const badge = document.createElement('span');
      badge.className = `shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${meta.badgeClass}`;
      badge.textContent = meta.label;

      btn.append(left, badge);
      btn.addEventListener('click', () => selectResult(result));
      li.append(btn);
      resultsList.append(li);
    });

    openDropdown();
  }

  input.addEventListener('input', () => renderResults(input.value));
  container.addEventListener('focusin', () => {
    if (document.activeElement === input) {
      callbacks.onFocusChange?.(true);
    }
  });
  container.addEventListener('focusout', (e) => {
    const nextTarget = e.relatedTarget;
    if (nextTarget instanceof Node && container.contains(nextTarget)) return;
    if (dropdown.classList.contains('hidden')) {
      callbacks.onFocusChange?.(false);
    }
  });
  input.addEventListener('focus', () => {
    callbacks.onFocusChange?.(true);
    if (input.value.trim().length > 0) renderResults(input.value);
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      input.blur();
      closeDropdown();
      callbacks.onFocusChange?.(false);
      return;
    }
    if (currentResults.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeIdx = (activeIdx + 1) % currentResults.length;
      highlightActive();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeIdx = activeIdx <= 0 ? currentResults.length - 1 : activeIdx - 1;
      highlightActive();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = currentResults[activeIdx >= 0 ? activeIdx : 0];
      if (chosen) selectResult(chosen);
    }
  });

  clearBtn.addEventListener('click', () => {
    input.value = '';
    clearBtn.classList.add('hidden');
    closeDropdown();
    input.focus();
  });

  document.addEventListener('pointerdown', (e) => {
    if (e.target instanceof Node && !container.contains(e.target)) {
      input.blur();
      closeDropdown();
      callbacks.onFocusChange?.(false);
    }
  });

  renderChips();

  return {
    setIndex(nextIndex: CampusSearchIndex): void {
      index = nextIndex;
      renderChips();
      if (document.activeElement === input && input.value.trim()) {
        renderResults(input.value);
      }
    },
    clear(): void {
      input.value = '';
      clearBtn.classList.add('hidden');
      closeDropdown();
    },
    closeDropdown,
  };
}
