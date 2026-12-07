import { askCampusAssistant, type AssistantResponse } from '../services/ai-assistant';
import type { CampusDataset } from '../types/map';
import { byId } from './dom';

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly 0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly results?: {
    readonly 0?: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export interface AiAssistantModalCallbacks {
  readonly getDataset: () => CampusDataset;
  readonly onSpeak: (text: string) => void;
  readonly onRouteToNode: (nodeId: string) => void;
}

export interface AiAssistantModalController {
  open(): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Modal / Bottom Sheet del Guía IA conversacional del campus.
 * Incluye preguntas sugeridas, dictado opcional por micrófono, lectura en voz alta y ruteo directo.
 */
export function createAiAssistantModal(callbacks: AiAssistantModalCallbacks): AiAssistantModalController {
  const backdrop = byId('aiModalBackdrop');
  const modal = byId('aiModal');
  const btnClose = byId('btnCloseAiModal', HTMLButtonElement);
  const form = byId('aiQuestionForm', HTMLFormElement);
  const input = byId('aiQuestionInput', HTMLInputElement);
  const btnSubmit = byId('btnAiSubmit', HTMLButtonElement);
  const btnMic = byId('btnAiMic', HTMLButtonElement);
  const loadingEl = byId('aiLoadingState');
  const answerCard = byId('aiAnswerCard');
  const answerModeBadge = byId('aiAnswerModeBadge');
  const answerText = byId('aiAnswerText');
  const answerOffice = byId('aiAnswerOffice');
  const btnListen = byId('btnAiListen', HTMLButtonElement);
  const btnRoute = byId('btnAiRoute', HTMLButtonElement);
  const btnRouteLabel = byId('btnAiRouteLabel');

  let openState = false;
  let busy = false;
  let lastResponse: AssistantResponse | null = null;
  let recognition: SpeechRecognitionInstance | null = null;
  let listening = false;

  const SpeechCtor = getSpeechRecognitionCtor();
  btnMic.classList.toggle('hidden', SpeechCtor === null);

  function stopMic(): void {
    if (recognition && listening) {
      try {
        recognition.stop();
      } catch {
        // Ignorar
      }
    }
    listening = false;
    btnMic.classList.remove('bg-rose-600', 'border-rose-400', 'animate-pulse');
    btnMic.classList.add('bg-slate-800', 'border-slate-600');
  }

  function renderResponse(res: AssistantResponse): void {
    lastResponse = res;
    answerText.textContent = res.answer;

    if (res.mode === 'offline') {
      answerModeBadge.textContent = 'Modo local';
      answerModeBadge.className =
        'px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[10px] font-semibold';
    } else {
      answerModeBadge.textContent = 'Guía IA';
      answerModeBadge.className =
        'px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-sky-200 text-[10px] font-semibold';
    }

    if (res.matchedOfficeName) {
      answerOffice.textContent = `Área sugerida: ${res.matchedOfficeName}`;
      answerOffice.classList.remove('hidden');
    } else {
      answerOffice.classList.add('hidden');
    }

    if (res.targetNodeId) {
      btnRouteLabel.textContent = res.actionLabel || 'Trazar ruta ahora';
      btnRoute.classList.remove('hidden');
      btnRoute.classList.add('flex');
    } else {
      btnRoute.classList.add('hidden');
      btnRoute.classList.remove('flex');
    }

    answerCard.classList.remove('hidden');
    answerCard.classList.add('flex');
  }

  async function submitQuestion(rawQuestion: string): Promise<void> {
    const q = rawQuestion.trim();
    if (!q || busy) return;
    stopMic();
    busy = true;
    input.value = q;
    btnSubmit.disabled = true;
    loadingEl.classList.remove('hidden');
    loadingEl.classList.add('flex');

    try {
      const response = await askCampusAssistant(q, callbacks.getDataset());
      renderResponse(response);
    } finally {
      busy = false;
      btnSubmit.disabled = false;
      loadingEl.classList.add('hidden');
      loadingEl.classList.remove('flex');
    }
  }

  function open(): void {
    openState = true;
    backdrop.classList.remove('hidden');
    modal.classList.remove('translate-y-full', 'opacity-0', 'pointer-events-none', 'lg:scale-95');
    modal.setAttribute('aria-hidden', 'false');
    window.setTimeout(() => input.focus(), 120);
  }

  function close(): void {
    if (!openState) return;
    openState = false;
    stopMic();
    backdrop.classList.add('hidden');
    modal.classList.add('translate-y-full', 'opacity-0', 'pointer-events-none', 'lg:scale-95');
    modal.setAttribute('aria-hidden', 'true');
  }

  btnClose.addEventListener('click', close);
  backdrop.addEventListener('click', close);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void submitQuestion(input.value);
  });

  modal.querySelectorAll<HTMLButtonElement>('[data-ai-prompt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prompt = btn.dataset.aiPrompt;
      if (prompt) void submitQuestion(prompt);
    });
  });

  btnListen.addEventListener('click', () => {
    if (lastResponse?.answer) {
      callbacks.onSpeak(lastResponse.answer);
    }
  });

  btnRoute.addEventListener('click', () => {
    const nodeId = lastResponse?.targetNodeId;
    if (!nodeId) return;
    close();
    callbacks.onRouteToNode(nodeId);
  });

  btnMic.addEventListener('click', () => {
    if (!SpeechCtor) return;
    if (listening) {
      stopMic();
      return;
    }
    try {
      recognition = new SpeechCtor();
      recognition.lang = 'es-MX';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      listening = true;
      btnMic.classList.remove('bg-slate-800', 'border-slate-600');
      btnMic.classList.add('bg-rose-600', 'border-rose-400', 'animate-pulse');

      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        stopMic();
        if (transcript) {
          input.value = transcript.slice(0, 300);
          void submitQuestion(input.value);
        }
      };
      recognition.onerror = () => stopMic();
      recognition.onend = () => stopMic();
      recognition.start();
    } catch {
      stopMic();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openState) close();
  });

  return {
    open,
    close,
    isOpen: () => openState,
    destroy: stopMic,
  };
}
