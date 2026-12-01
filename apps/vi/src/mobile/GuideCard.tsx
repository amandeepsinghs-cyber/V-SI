import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { speak, stopSpeaking } from '../platform/media';

/**
 * Guided SOP mode (W19 · previous Vi D38): safety rules (NO-GO) first, then one verified step at a time, in the language the
 * worker is using (checked translations; verified English otherwise). Back / Repeat / Done; each step spoken in Vi's voice,
 * or read by Live when Live is on.
 */
interface Step {
  lineId: string;
  n: number;
  kind: string;
  text: string;
  original: string;
}

export const GuideCard: React.FC<{ sopId: string; lang: string; like?: string; liveSay?: (text: string) => boolean; onClose: () => void }> = ({
  sopId,
  lang,
  like = '',
  liveSay,
  onClose,
}) => {
  const [g, setG] = useState<{ sopId: string; title: string; lang: string; steps: Step[] } | null>(null);
  const [i, setI] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const l = lang && !/any language|auto/i.test(lang) ? lang : '';
    fetch(`/api/v2/guide/${encodeURIComponent(sopId)}?lang=${encodeURIComponent(l)}&like=${encodeURIComponent(like)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        setG(d);
        setI(0);
      })
      .catch(() => setErr('The guided steps could not be opened right now.'));
    return () => stopSpeaking();
  }, [sopId, lang, like]);
  const st = g?.steps[i];
  const say = (s?: Step) => {
    if (!s || !g) return;
    if (liveSay && liveSay(`[system update] Read this SOP step to the worker in ${g.lang}, exactly, in one breath, then wait: ${s.text}`)) return;
    void speak(s.text);
  };
  useEffect(() => {
    say(st);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g, i]);
  const nogos = g?.steps.filter((x) => x.kind === 'nogo').length || 0;
  return (
    <div className="vi-guide absolute inset-0 z-[65] bg-black/40 flex items-end" onClick={onClose}>
      <div className="w-full bg-white rounded-t-[24px] p-4 space-y-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#005298]">Step by step · {sopId}</div>
            <div className="text-sm font-bold text-[#0f172a] leading-snug">{g?.title || 'Opening…'}</div>
            {g && <div className="text-[10px] text-[#64748b]">{g.lang === 'English' ? 'Verified English text' : `Checked translation into ${g.lang}`} · ✓ safety-verified SOP</div>}
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-[#f1f5f9] flex items-center justify-center cursor-pointer shrink-0" aria-label="Close guide">
            <X className="w-4 h-4" />
          </button>
        </div>
        {err && <div className="text-xs text-[#b91c1c]">{err}</div>}
        {g && st && (
          <>
            <div className="h-1.5 rounded-full bg-[#e2e8f0] overflow-hidden">
              <div className="h-full bg-[#188038]" style={{ width: `${((i + 1) / g.steps.length) * 100}%` }} />
            </div>
            <div className={`vi-guide-step rounded-2xl p-3.5 border ${st.kind === 'nogo' ? 'bg-[#fef2f2] border-[#fca5a5]' : 'bg-[#f8fafc] border-[#e2e8f0]'}`} data-kind={st.kind}>
              <div className={`text-[10px] font-bold uppercase tracking-wider mb-1 ${st.kind === 'nogo' ? 'text-[#b91c1c]' : 'text-[#005298]'}`}>
                {st.kind === 'nogo' ? `Safety rule ${i + 1} of ${nogos}` : `Step ${i + 1 - nogos} of ${g.steps.length - nogos}`} · line {st.n}
              </div>
              <div className="text-[13px] font-semibold text-[#0f172a] leading-snug" dir="auto">{st.text}</div>
              {st.text !== st.original && <div className="mt-1.5 text-[10.5px] text-[#64748b]">{st.original}</div>}
            </div>
            <div className="flex gap-2">
              <button disabled={i === 0} onClick={() => setI((x) => Math.max(0, x - 1))} className="vi-guide-back flex-1 py-2.5 rounded-full bg-[#f1f5f9] text-[#334155] text-xs font-bold disabled:opacity-40 cursor-pointer">◀ Back</button>
              <button onClick={() => say(st)} className="vi-guide-repeat flex-1 py-2.5 rounded-full bg-[#e8f0fe] text-[#1a73e8] text-xs font-bold cursor-pointer">🔊 Repeat</button>
              {i < g.steps.length - 1 ? (
                <button onClick={() => setI((x) => x + 1)} className="vi-guide-done flex-[1.4] py-2.5 rounded-full bg-[#188038] text-white text-xs font-bold cursor-pointer">Done ✓</button>
              ) : (
                <button onClick={onClose} className="vi-guide-finish flex-[1.4] py-2.5 rounded-full bg-[#188038] text-white text-xs font-bold cursor-pointer">All {g.steps.length} done ✓</button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
