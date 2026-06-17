export const TICK_THRESHOLD = 40;
const MAX_TICKS_PER_UPDATE = 4;
const TICK_DURATION_SECONDS = 0.018;

export type ScrollTickTracker = {
  update: (scrollTop: number) => number;
  reset: (scrollTop: number) => void;
  getLastTickScrollTop: () => number;
};

export type MechanicalFeedbackEngine = {
  unlock: () => void;
  tick: (soundEnabled: boolean) => void;
  dispose: () => void;
  isUnlocked: () => boolean;
};

export function createScrollTickTracker(threshold = TICK_THRESHOLD): ScrollTickTracker {
  let lastTickScrollTop = 0;

  return {
    update(scrollTop: number) {
      const delta = scrollTop - lastTickScrollTop;
      const tickCount = Math.min(MAX_TICKS_PER_UPDATE, Math.floor(Math.abs(delta) / threshold));

      if (tickCount === 0) return 0;

      lastTickScrollTop += Math.sign(delta) * tickCount * threshold;
      return tickCount;
    },
    reset(scrollTop: number) {
      lastTickScrollTop = scrollTop;
    },
    getLastTickScrollTop() {
      return lastTickScrollTop;
    },
  };
}

export function createMechanicalFeedbackEngine(): MechanicalFeedbackEngine {
  let context: AudioContext | null = null;
  let unlocked = false;

  function getAudioContext() {
    if (typeof window === 'undefined') return null;

    const AudioContextConstructor =
      window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioContextConstructor) return null;
    context ??= new AudioContextConstructor();
    return context;
  }

  function unlock() {
    const audioContext = getAudioContext();
    unlocked = true;

    if (audioContext?.state === 'suspended') {
      void audioContext.resume().catch(() => {
        // Browsers may still deny audio until a later gesture; the next unlock will retry.
      });
    }
  }

  function tick(soundEnabled: boolean) {
    if (!unlocked) return;

    if ('vibrate' in navigator) {
      navigator.vibrate(5);
    }

    if (!soundEnabled) return;

    try {
      const audioContext = getAudioContext();
      if (!audioContext) return;

      const now = audioContext.currentTime;
      const masterGain = audioContext.createGain();
      const lowClick = audioContext.createOscillator();
      const highClick = audioContext.createOscillator();

      lowClick.type = 'square';
      lowClick.frequency.setValueAtTime(620, now);
      highClick.type = 'triangle';
      highClick.frequency.setValueAtTime(1280, now);

      masterGain.gain.setValueAtTime(0.0001, now);
      masterGain.gain.exponentialRampToValueAtTime(0.026, now + 0.003);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, now + TICK_DURATION_SECONDS);

      lowClick.connect(masterGain);
      highClick.connect(masterGain);
      masterGain.connect(audioContext.destination);

      lowClick.start(now);
      highClick.start(now);
      lowClick.stop(now + TICK_DURATION_SECONDS);
      highClick.stop(now + TICK_DURATION_SECONDS);

      highClick.addEventListener('ended', () => {
        lowClick.disconnect();
        highClick.disconnect();
        masterGain.disconnect();
      });
    } catch {
      // Sound is tactile decoration; unsupported browsers stay silent.
    }
  }

  function dispose() {
    const audioContext = context;
    context = null;
    unlocked = false;
    void audioContext?.close().catch(() => {
      // Some browsers reject close() while switching page lifecycle states.
    });
  }

  return {
    unlock,
    tick,
    dispose,
    isUnlocked: () => unlocked,
  };
}
