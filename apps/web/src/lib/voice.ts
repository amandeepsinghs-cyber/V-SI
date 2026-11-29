import type { Lang } from './contracts';

/** Browser speech tag for a language choice. Any language is accepted; dialects without a
 *  native speech engine use Hindi. Gemini Live (Stage B) replaces this with 99-language native voice. */
const DIALECT_TO_HINDI = new Set(['mewari', 'marwari', 'hne']);
export function speechTag(lang: Lang): string {
  if (!lang || lang === 'auto') return navigator.language || 'en-IN';
  if (DIALECT_TO_HINDI.has(lang)) return 'hi-IN';
  if (lang.includes('-')) return lang;
  return lang === 'en' ? 'en-IN' : `${lang}-IN`;
}

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getRecognitionCtor(): (new () => Recognition) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => Recognition) | null;
}

export const canListen = () => getRecognitionCtor() !== null;

/** Push-to-talk using the browser's speech engine (stand-in for Gemini Live in Stage B). */
export function listen(lang: Lang, onText: (t: string, final: boolean) => void, onEnd: (err?: string) => void) {
  const Ctor = getRecognitionCtor();
  if (!Ctor) {
    onEnd('Voice input is not supported in this browser');
    return () => undefined;
  }
  const rec = new Ctor();
  rec.lang = speechTag(lang);
  rec.interimResults = true;
  rec.continuous = false;
  let finalText = '';
  rec.onresult = (e) => {
    const parts = Array.from(e.results as ArrayLike<ArrayLike<{ transcript: string }>>).map((r) => r[0].transcript);
    finalText = parts.join(' ');
    onText(finalText, false);
  };
  rec.onerror = (e) => onEnd(e.error);
  rec.onend = () => {
    if (finalText) onText(finalText, true);
    onEnd();
  };
  rec.start();
  return () => rec.stop();
}

export function speak(text: string, lang: Lang) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = speechTag(lang);
  u.rate = 0.98;
  window.speechSynthesis.speak(u);
}
