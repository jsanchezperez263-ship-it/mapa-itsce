const MUTE_STORAGE_KEY = 'itsce_voice_muted';

export interface SpeakOptions {
  readonly priority?: 'high' | 'normal';
  readonly vibratePattern?: readonly number[];
  readonly dedupeKey?: string;
  readonly force?: boolean;
}

/**
 * Servicio de síntesis de voz en español (`es-MX` con fallback) y feedback háptico (`navigator.vibrate`).
 * Gestiona desbloqueo en navegadores móviles (iOS Safari / Android Chrome), persistencia de silencio
 * y deduplicación de locuciones.
 */
export class VoiceNavigator {
  private muted: boolean;
  private selectedVoice: SpeechSynthesisVoice | null = null;
  private unlocked = false;
  private lastSpokenKey: string | null = null;
  private readonly onMuteChange?: (muted: boolean) => void;
  private readonly handleVoicesChanged = (): void => {
    this.pickSpanishVoice();
  };

  constructor(onMuteChange?: (muted: boolean) => void) {
    this.onMuteChange = onMuteChange;
    this.muted = this.readStoredMute();
    if (this.isSupported()) {
      this.pickSpanishVoice();
      window.speechSynthesis.addEventListener('voiceschanged', this.handleVoicesChanged);
    }
  }

  isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    );
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(nextMuted: boolean): void {
    this.muted = nextMuted;
    this.saveStoredMute(nextMuted);
    if (nextMuted) {
      this.cancelSpeechOnly();
    }
    this.onMuteChange?.(nextMuted);
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.unlock();
    }
    return this.muted;
  }

  /**
   * Desbloquea el motor de síntesis de voz en iOS Safari / Android Chrome
   * al invocarse dentro de una interacción directa del usuario (clic / toque).
   */
  unlock(): void {
    if (this.unlocked || !this.isSupported()) return;
    this.unlocked = true;
    try {
      const silent = new SpeechSynthesisUtterance('');
      silent.volume = 0;
      silent.lang = this.selectedVoice?.lang ?? 'es-MX';
      window.speechSynthesis.speak(silent);
    } catch {
      // Ignorar si el navegador bloquea la locución silenciosa
    }
  }

  vibrate(pattern: readonly number[]): void {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    try {
      navigator.vibrate([...pattern]);
    } catch {
      // Algunos navegadores lanzan si no hubo gesto previo
    }
  }

  speak(text: string, options: SpeakOptions = {}): boolean {
    const clean = text.trim();
    if (!clean) return false;

    const { priority = 'normal', vibratePattern, dedupeKey, force = false } = options;
    const key = dedupeKey ?? clean;

    if (!force && this.lastSpokenKey === key) {
      return false;
    }
    this.lastSpokenKey = key;

    if (vibratePattern && vibratePattern.length > 0) {
      this.vibrate(vibratePattern);
    }

    if (this.muted || !this.isSupported()) {
      return false;
    }

    try {
      if (priority === 'high') {
        window.speechSynthesis.cancel();
      }
      if (!this.selectedVoice) {
        this.pickSpanishVoice();
      }
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = this.selectedVoice?.lang ?? 'es-MX';
      if (this.selectedVoice) {
        utterance.voice = this.selectedVoice;
      }
      utterance.rate = 1.0;
      utterance.pitch = 1.0;
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      return false;
    }
  }

  /** Cancela cualquier locución en curso o en cola y limpia deduplicación. */
  cancel(): void {
    this.lastSpokenKey = null;
    this.cancelSpeechOnly();
  }

  resetDedupe(): void {
    this.lastSpokenKey = null;
  }

  destroy(): void {
    this.cancel();
    if (this.isSupported()) {
      window.speechSynthesis.removeEventListener('voiceschanged', this.handleVoicesChanged);
    }
  }

  private cancelSpeechOnly(): void {
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignorar
    }
  }

  private pickSpanishVoice(): void {
    if (!this.isSupported()) return;
    const voices = window.speechSynthesis.getVoices();
    if (voices.length === 0) return;

    const priorities = ['es-mx', 'es-us', 'es-419', 'es-es'];
    for (const target of priorities) {
      const exact = voices.find((v) => v.lang.toLowerCase().replace('_', '-') === target);
      if (exact) {
        this.selectedVoice = exact;
        return;
      }
    }
    const anySpanish = voices.find((v) => v.lang.toLowerCase().startsWith('es'));
    this.selectedVoice = anySpanish ?? null;
  }

  private readStoredMute(): boolean {
    try {
      return localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  private saveStoredMute(muted: boolean): void {
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
    } catch {
      // Modo privado o sin almacenamiento
    }
  }
}
