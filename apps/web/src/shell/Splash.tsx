/** Boot splash (F-06): V-SI lockup while bootstrap loads. */
export function Splash() {
  return (
    <div className="splash" role="status" aria-label="Loading V-SI">
      <div className="splash-orb" />
      <div className="vsi-wordmark" style={{ fontSize: 44, lineHeight: 1 }}>V-SI</div>
      <div style={{ fontWeight: 600, letterSpacing: '0.04em' }}>Vedanta Super Intelligence</div>
      <div className="vsi-muted" style={{ fontSize: 13 }}>Intelligence in your language · built for every worker</div>
      <div className="splash-foot mono vsi-muted">Powered by Google Cloud</div>
    </div>
  );
}
