import "./dancer-check-in-help.css";

export default function DancerCheckInHelp({ className }: { className: string }) {
  return (
    <details className={className}>
      <summary>How check-in works</summary>
      <dl className="dancer-check-in-answers">
        <div>
          <dt>When do I check in?</dt>
          <dd>Tap the club’s dancer check-in tag at the start of each shift.</dd>
        </div>
        <div>
          <dt>How long does check-in last?</dt>
          <dd><strong>6 hours</strong> from your first tap. Tapping again won’t extend your session.</dd>
        </div>
        <div>
          <dt>When can I check in again at the same club?</dt>
          <dd><strong>12 hours</strong> after your original tap, even if you check out early.</dd>
        </div>
        <div>
          <dt>Can I switch clubs?</dt>
          <dd>Yes. Check out of your current club, then tap at another approved club. You can check in immediately unless that club has its own active cooldown.</dd>
        </div>
      </dl>
    </details>
  );
}
