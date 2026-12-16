import { clubAccountStatus } from "./admin-club-stage";

export default function AdminClubIdentity({ venue, detail = false }: { venue: Record<string, unknown>; detail?: boolean }) {
  const name = String(venue.name || "Club");
  const { stage, label } = clubAccountStatus(venue);
  const location = [venue.city, venue.state].filter(Boolean).join(", ");
  const logo = String(venue.logo_image_url || "");
  return <div className="club-account-identity">
    {logo ? <img src={logo} data-club-logo="" width={52} height={52} loading={detail ? "eager" : "lazy"} alt="" />
      : <span className="club-account-initial" aria-hidden="true">{name.trim()[0]?.toUpperCase()}</span>}
    <div className="club-account-name">
      {detail ? <h2>{name}</h2> : <strong>{name}</strong>}
      <small>{location || "Location needed"}</small>
      <div className="club-account-badges">
        <span data-club-stage={stage}>{label}</span>
        <span>{venue.owner_user_id || venue.ownerUserId ? "Manager connected" : "Manager needed"}</span>
      </div>
    </div>
  </div>;
}
