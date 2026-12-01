import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

/** SOP viewer (W10 · previous Vi P29): opens a safety-verified SOP scrolled to the cited line, highlighted. */
interface SopLine {
  lineId: string;
  n: number;
  text: string;
  kind?: string;
}
interface SopDoc {
  sopId: string;
  title: string;
  reviewStatus?: string;
  lines: SopLine[];
}

export const SopSheet: React.FC<{ sopId: string; lineN?: number; onClose: () => void }> = ({ sopId, lineN, onClose }) => {
  const [doc, setDoc] = useState<SopDoc | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const hitRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    fetch(`/api/v2/sops/${encodeURIComponent(sopId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setDoc)
      .catch(() => setErr('This SOP could not be opened right now.'));
  }, [sopId]);
  useEffect(() => {
    if (doc) setTimeout(() => hitRef.current?.scrollIntoView({ block: 'center' }), 60);
  }, [doc]);
  return (
    <div className="vi-sop-sheet absolute inset-0 z-[70] bg-black/40 flex items-end" onClick={onClose}>
      <div className="w-full max-h-[85%] bg-white rounded-t-[24px] flex flex-col shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 pt-3 pb-2 border-b border-[#e2e8f0] flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#005298]">{sopId}</div>
            <div className="text-sm font-bold text-[#0f172a] leading-snug">{doc?.title || 'Opening…'}</div>
            {doc && <div className="text-[10px] font-semibold text-[#188038]">✓ Safety-verified SOP</div>}
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-[#f1f5f9] flex items-center justify-center cursor-pointer shrink-0" aria-label="Close SOP">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-4 py-3 space-y-1.5 text-[12px] text-[#334155]">
          {err && <div className="text-[#b91c1c]">{err}</div>}
          {doc?.lines.map((ln) => {
            const hit = lineN != null && ln.n === lineN;
            return (
              <div
                key={ln.lineId}
                ref={hit ? hitRef : undefined}
                data-line={ln.n}
                className={`vi-sop-line flex gap-2 rounded-lg px-2 py-1 ${hit ? 'vi-sop-hit bg-[#fef9c3] border border-[#facc15]' : ''} ${ln.kind === 'nogo' ? 'font-semibold text-[#b91c1c]' : ''}`}
              >
                <span className="text-[10px] text-[#94a3b8] w-6 shrink-0 pt-0.5">{ln.n}</span>
                <span>{ln.text}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/** Parse "VSI-CONV-SOP-01 · line 10 (verified)" → { sopId, n }. */
export function parseSource(src: string): { sopId: string; n: number } | null {
  const m = src.match(/^(VSI-[A-Z0-9-]+?-SOP-\d+)\s*·\s*line\s*(\d+)/);
  return m ? { sopId: m[1], n: parseInt(m[2], 10) } : null;
}
