import "./dancer-check-in-help.css";

export default function DancerCheckInHelp({ className, questions = false }: { className: string; questions?: boolean }) {
  if (questions) return (
    <div className={className}>
      <h3>How check-ins work</h3>
      <details><summary>How do I check in?</summary>
        <p>Tap the club’s dancer check-in tag, sign in if prompted, choose who can see you and confirm.</p>
        <p>Each club approves your profile and media separately. If all approvals arrive within <strong>6 hours</strong> of your tap, you’re checked in for the time left. Otherwise, tap again after approval.</p>
      </details>
      <details><summary>How long does it last?</summary>
        <p>Up to <strong>6 hours</strong> from your first tap. Tapping again won’t extend your shift.</p>
      </details>
      <details><summary>When can I return to the same club?</summary>
        <p>You can check in again <strong>12 hours after your original tap</strong>, even if you check out early.</p>
      </details>
      <details><summary>Can I switch clubs?</summary>
        <p>Check out, then tap at another approved club. You can start immediately unless that club has its own cooldown.</p>
      </details>
      <details><summary>Who can see me?</summary>
        <p>Choose Club roster only, Public MyDancr only, or Both at each check-in. The club roster includes invited VIPs who may be viewing remotely.</p>
      </details>
    </div>
  );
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
