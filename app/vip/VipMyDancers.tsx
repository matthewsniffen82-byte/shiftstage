"use client";
import VipDancerPhoto from "./VipDancerPhoto";

import { isVipFollowing, vipProfileSlug } from "@/src/lib/dancr/vip-dashboard";
import type { VipDancer } from "@/src/lib/dancr/vip-types";
import "./vip-my-dancers.css";

export function VipWorkingFollowing({ dancers, onOpenProfile, onPrepareProfile, onRequest, onBrowse, busy }: {
  dancers: VipDancer[]; onRequest: (dancer: VipDancer) => void; onBrowse: () => void; busy: boolean;
  onPrepareProfile?: (dancer: VipDancer) => void;
  onOpenProfile: (dancer: VipDancer, photoUrl?: string, sourceCard?: HTMLElement) => boolean;
}) {
  const working = dancers.filter(dancer => isVipFollowing(dancer) && dancer.working_now && dancer.canRequest).slice(0, 4);
  return <section className="vip-working-following" aria-labelledby="vip-working-title">
    <div className="vip-library-heading">
      <div><span className="vip-following-label">Dancers you follow</span><h2 id="vip-working-title">Working Now</h2></div>
      <button type="button" disabled={busy} onClick={onBrowse}>All club dancers <span aria-hidden="true">→</span></button>
    </div>
    {working.length ? <ul className="vip-working-list">{working.map(dancer => {
      const slug = vipProfileSlug(dancer);
      const identity = <><LibraryPhoto key={`${dancer.id}:${dancer.photoUrl || ""}`} dancer={dancer} />
        <div><h3>{dancer.stage_name}</h3><small>Working Now</small></div></>;
      return <li key={dancer.id}>
        {slug && !busy ? <a className="vip-working-profile" href={dancer.profileHref?.includes("?venue=") ? dancer.profileHref : `/?profile=${encodeURIComponent(slug)}`} aria-label={`Open ${dancer.stage_name} profile`} onPointerEnter={() => onPrepareProfile?.(dancer)} onPointerDown={() => onPrepareProfile?.(dancer)} onFocus={() => onPrepareProfile?.(dancer)} onClick={event => {
          if (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey &&
            onOpenProfile(dancer, event.currentTarget.querySelector("img")?.currentSrc, event.currentTarget)) event.preventDefault();
        }}>{identity}</a> : identity}
        <button type="button" className="vip-primary" disabled={busy} aria-label={`Request ${dancer.stage_name}`} onClick={() => onRequest(dancer)}>Request <span aria-hidden="true">→</span></button>
      </li>;
    })}</ul> : <p className="vip-working-empty">No dancers you follow are working at this club right now.</p>}
  </section>;
}

function LibraryPhoto({ dancer }: { dancer: VipDancer }) {
  return <span className="vip-library-photo" aria-hidden="true"><VipDancerPhoto dancer={dancer} width={64} height={80} /></span>;
}
