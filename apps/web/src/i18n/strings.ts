import type { Lang } from '../lib/contracts';

/** UI chrome strings (F-28). Content language comes from the API; this covers navigation and status only. */
const STRINGS: Record<string, Record<string, string>> = {
  'nav.home': { en: 'Home', hi: 'होम' },
  'nav.lens': { en: 'Lens', hi: 'लेंस' },
  'nav.ask': { en: 'Ask', hi: 'पूछें' },
  'nav.guide': { en: 'Guide', hi: 'गाइड' },
  'nav.reports': { en: 'Reports', hi: 'रिपोर्ट' },
  'nav.inbox': { en: 'Approvals', hi: 'मंज़ूरी' },
  'status.online': { en: 'Online · synced', hi: 'ऑनलाइन' },
  'status.offline': { en: 'Offline-ready', hi: 'ऑफ़लाइन' },
  'status.offlineHint': {
    en: 'No network: cached SOPs active. Reports will sync on reconnect.',
    hi: 'नेटवर्क नहीं है: सेव किए SOP चालू हैं। नेटवर्क आने पर रिपोर्ट भेजी जाएगी।',
  },
  'home.greeting': { en: 'Namaste · Shift A', hi: 'नमस्ते · शिफ्ट A' },
  'home.tagline': { en: 'Har Haath Mein Intelligence', hi: 'हर हाथ में इंटेलिजेंस' },
  'home.tapToAsk': { en: 'Tap and ask in your language', hi: 'टैप करें और अपनी भाषा में पूछें' },
  'home.scan': { en: 'Scan hazard', hi: 'खतरा स्कैन करें' },
  'home.scanSub': { en: 'Check against SOP', hi: 'SOP से मिलाएं' },
  'home.ask': { en: 'Ask SOP', hi: 'SOP पूछें' },
  'home.askSub': { en: 'Voice or text', hi: 'बोलें या लिखें' },
  'home.reports': { en: 'My reports', hi: 'मेरी रिपोर्ट' },
  'home.preshift': { en: 'Pre-shift check', hi: 'शिफ्ट से पहले जांच' },
  'home.preshiftSub': { en: 'Defined at flow lock', hi: 'जल्द आ रहा है' },
};

/** Hindi chrome is used for all Devanagari-script languages until per-dialect packs exist (Stage B). */
const CHROME_FALLBACK: Record<string, Lang> = { mewari: 'hi', marwari: 'hi', hne: 'hi' };

export function t(lang: Lang, key: string): string {
  const row = STRINGS[key];
  if (!row) return key;
  return row[lang] ?? row[CHROME_FALLBACK[lang] ?? 'en'] ?? row.en ?? key;
}
