import { useRef, useState } from 'react';
import {
  Button,
  Chip,
  CitationCard,
  DetectionOverlay,
  DronaView,
  SectionTitle,
  SourceBadge,
  StepList,
  VerdictBanner,
} from '../../design-system/components';
import { useSession } from '../../state/session';
import { useView } from '../../state/useView';
import { Camera } from './Camera';


export function LensScreen() {
  const view = useView();
  const { boot, sceneId, selectScene, scan, scanStatus, vision, generateReport, go, lang, lensSource, setLensSource } = useSession();
  const [cameraOn, setCameraOn] = useState(false);
  const [uploadSrc, setUploadSrc] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const scene = boot?.scenes.find((s) => s.sceneId === sceneId);
  const scanning = scanStatus === 'scanning';
  const imgSrc = uploadSrc ?? vision?.scene.photoUrl ?? scene?.photoUrl ?? '';

  const onFile = (f: File | undefined) => {
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      setUploadSrc(url);
      void scan({ imageBase64: url.split(',')[1] });
    };
    reader.readAsDataURL(f);
  };

  const presets = (
    <div className={view === 'mobile' ? 'scroll-x' : 'row wrap'}>
      {boot?.scenes.map((s) => (
        <Chip
          key={s.sceneId}
          active={s.sceneId === sceneId && !uploadSrc}
          onClick={() => {
            setUploadSrc(null);
            selectScene(s.sceneId);
          }}
        >
          {s.title.replace(/^.*?·\s*/, '').split('—')[0].slice(0, 40)}
        </Chip>
      ))}
    </div>
  );

  const actions = (
    <div className="row wrap">
      {view === 'mobile' && (
        <Button variant="gradient" onClick={() => setCameraOn(true)} disabled={scanning}>
          ◎ Live camera
        </Button>
      )}
      <Button variant={view === 'mobile' ? 'ghost' : 'gradient'} onClick={() => void scan()} disabled={scanning || !scene}>
        {scanning ? 'V-SI is analysing…' : view === 'mobile' ? 'Scan preset' : lensSource === 'cctv' ? '◎ Analyse CCTV frame' : '◎ Analyse scene'}
      </Button>
      <Button variant="ghost" onClick={() => fileRef.current?.click()} disabled={scanning}>
        ⇪ Upload photo
      </Button>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
    </div>
  );

  const results = vision && scanStatus === 'done' && (
    <div className="stack">
      <VerdictBanner verdict={vision.verdict} headline={vision.headline} severity={vision.severity} />
      <SectionTitle aside={<SourceBadge source={vision.dataSource} />}>Governing SOP</SectionTitle>
      <CitationCard c={vision.citation} compact={view === 'mobile'} />
      <SectionTitle>Do this now · step by step</SectionTitle>
      <StepList steps={vision.steps} />
      <SectionTitle>How it was solved before</SectionTitle>
      <DronaView d={vision.drona} lang={lang} />
      <div className="row wrap">
        <Button variant="green" block={view === 'mobile'} onClick={() => void generateReport()}>
          ▤ Generate {vision.scene.reportCode} report
        </Button>
        <Button variant="ghost" onClick={() => go('ask')}>✦ Ask a follow-up</Button>
      </div>
    </div>
  );

  if (view === 'mobile') {
    return (
      <div className="stack">
        <div>
          <h2 style={{ margin: '0 0 4px', fontSize: 22 }}>Lens</h2>
          <div className="vsi-muted" style={{ fontSize: 13.5 }}>Point at the work area. V-SI checks it against Vedanta SOPs.</div>
        </div>
        {cameraOn ? (
          <Camera
            onClose={() => setCameraOn(false)}
            onCapture={(b64) => {
              setCameraOn(false);
              setUploadSrc(`data:image/jpeg;base64,${b64}`);
              void scan({ imageBase64: b64 });
            }}
          />
        ) : (
          <>
            {imgSrc && <DetectionOverlay src={imgSrc} alt={scene?.title ?? 'Field scene'} detections={uploadSrc ? [] : vision?.detections} scanning={scanning} />}
            {presets}
            {actions}
          </>
        )}
        {results}
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 24 }}>Lens · Visual SOP Guardrail</h2>
          <div className="vsi-muted" style={{ fontSize: 14 }}>
            Worker camera today, existing plant CCTV / T-Pulse tomorrow. Same vision brain.
          </div>
        </div>
        {actions}
      </div>
      <div className="row wrap" style={{ justifyContent: 'space-between' }}>
        <div className="segmented" role="tablist" aria-label="Camera source">
          <button type="button" role="tab" aria-selected={lensSource === 'camera'} className={lensSource === 'camera' ? 'on' : ''} onClick={() => setLensSource('camera')}>
            📱 Worker camera
          </button>
          <button type="button" role="tab" aria-selected={lensSource === 'cctv'} className={lensSource === 'cctv' ? 'on' : ''} onClick={() => setLensSource('cctv')}>
            📹 Plant CCTV · T-Pulse
          </button>
        </div>
      </div>
      {presets}
      {imgSrc && (
        <div style={{ maxWidth: 980 }}>
          <DetectionOverlay
            src={imgSrc}
            alt={scene?.title ?? 'Field scene'}
            detections={uploadSrc ? [] : vision?.detections}
            scanning={scanning}
            hud={lensSource === 'cctv' && !uploadSrc ? `CAM-${(scene?.sceneId ?? 'X').split('_')[0].toUpperCase()}-0${(boot?.scenes.findIndex((x) => x.sceneId === sceneId) ?? 0) + 1} · RTSP` : undefined}
          />
          {scene && (
            <div className="vsi-muted mono" style={{ fontSize: 12, marginTop: 8 }}>
              {scene.site} · persona {scene.personaId}
            </div>
          )}
        </div>
      )}
      {vision && scanStatus === 'done' && (
        <div style={{ maxWidth: 980 }} className="stack">
          <VerdictBanner verdict={vision.verdict} headline={vision.headline} severity={vision.severity} />
          <SectionTitle aside={<SourceBadge source={vision.dataSource} />}>Do this now · step by step</SectionTitle>
          <StepList steps={vision.steps} />
          <div className="row">
            <Button variant="green" onClick={() => void generateReport()}>▤ Generate {vision.scene.reportCode} report</Button>
            <Button variant="ghost" onClick={() => go('guide')}>☰ Open guided runner</Button>
          </div>
        </div>
      )}
    </div>
  );
}
