import { useEffect, useRef, useState } from 'react';
import { Button, Chip, CitationCard, DronaView, Orb, SourceBadge, StepList, type OrbState } from '../../design-system/components';
import { canListen, listen, speak } from '../../lib/voice';
import { useSession } from '../../state/session';
import { useView } from '../../state/useView';

const SUGGESTIONS = [
  'What mitigating actions should I take, step by step?',
  'तेल फैल गया है, अब क्या करूं?',
  'Rail joint gap is more than 9 mm. What is the SOP?',
  'How was this solved before at another site?',
];

export function AskScreen() {
  const view = useView();
  const { chat, chatBusy, ask, lang, setLang, boot } = useSession();
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const stopRef = useRef<() => void>();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Block body on purpose: newer Chrome returns a Promise from scrollIntoView, which React would treat as cleanup.
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.length, chatBusy]);

  const send = (msg: string) => {
    const m = msg.trim();
    if (!m || chatBusy) return;
    setText('');
    void ask(m);
  };

  const toggleMic = () => {
    if (listening) {
      stopRef.current?.();
      return;
    }
    if (!canListen()) {
      useSession.getState().notify('Voice input needs Chrome. Gemini Live voice arrives in Stage B.');
      return;
    }
    setListening(true);
    stopRef.current = listen(
      lang,
      (t, final) => {
        setText(t);
        if (final) send(t);
      },
      (err) => {
        setListening(false);
        if (err && err !== 'no-speech' && err !== 'aborted') useSession.getState().notify(`Mic: ${err}`);
      },
    );
  };

  const orbState: OrbState = listening ? 'listening' : chatBusy ? 'thinking' : 'idle';

  return (
    <div className="stack" style={{ maxWidth: view === 'desktop' ? 900 : undefined }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: view === 'mobile' ? 22 : 24 }}>Ask V-SI</h2>
          <div className="vsi-muted" style={{ fontSize: 13.5 }}>Speak or type in any language. Every answer cites its SOP line.</div>
        </div>
        <select className="select" value={lang} onChange={(e) => setLang(e.target.value as typeof lang)} aria-label="Language">
          {boot?.languages.map((l) => (
            <option key={l.code} value={l.code}>{l.label}</option>
          ))}
        </select>
      </div>

      {chat.length === 0 && (
        <div className="stack" style={{ justifyItems: 'center', padding: '12px 0' }}>
          <Orb state={orbState} size={view === 'mobile' ? 150 : 130} onClick={toggleMic} />
          <div className="vsi-muted" style={{ fontSize: 13 }}>{listening ? 'Listening…' : 'Tap to speak'}</div>
          <div className="stack" style={{ width: '100%', gap: 8 }}>
            {SUGGESTIONS.map((s) => (
              <Chip key={s} onClick={() => send(s)}>{s}</Chip>
            ))}
          </div>
        </div>
      )}

      <div className="stack">
        {chat.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="bubble bubble-user">{m.text}</div>
          ) : (
            <div key={m.id} className="bubble bubble-vsi stack">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="vsi-wordmark" style={{ fontSize: 14 }}>V-SI</span>
                <div className="row">
                  {m.resp && <SourceBadge source={m.resp.dataSource} />}
                  <button type="button" className="icon-btn" onClick={() => speak(m.text, m.resp?.lang ?? lang)} aria-label="Read aloud">🔈</button>
                </div>
              </div>
              <div style={{ fontSize: 15, lineHeight: 1.55 }}>{m.text}</div>
              {m.resp?.steps.length ? <StepList steps={m.resp.steps} /> : null}
              {m.resp?.citations.map((c) => <CitationCard key={c.sopId} c={c} compact />)}
              {m.resp?.drona && <DronaView d={m.resp.drona} />}
              {m.resp?.grounding === 'advisory' && (
                <div className="vsi-muted" style={{ fontSize: 12 }}>Advisory fallback: no Vedanta SOP matched.</div>
              )}
            </div>
          ),
        )}
        {chatBusy && (
          <div className="bubble bubble-vsi row">
            <Orb state="thinking" size={36} />
            <span className="vsi-muted">Searching SOPs and DRONA memory…</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        className="row ask-bar"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <button type="button" className={`mic-btn${listening ? ' on' : ''}`} onClick={toggleMic} aria-label="Voice input">
          🎙
        </button>
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask anything about the job…" />
        <Button variant="gradient" type="submit" disabled={!text.trim() || chatBusy}>Send</Button>
      </form>
    </div>
  );
}
