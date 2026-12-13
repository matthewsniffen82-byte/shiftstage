import "./club-progress.css";

const stages = ["Email confirmation", "Business verification", "Page preparation", "Your review", "Go live"];

export default function ClubProgress({ stage }: {
  stage: "email" | "verification" | "rejected" | "preparing" | "changes" | "review" | "live";
}) {
  const active = { email: 0, verification: 1, rejected: 1, preparing: 2, changes: 2, review: 3, live: 5 }[stage];
  const action = { email: "Check inbox", verification: "In progress", rejected: "Not approved",
    preparing: "In progress", changes: "Updating", review: "Ready", live: "Complete" }[stage];
  return <ol className="club-progress" aria-label="Club application progress">
    {stages.map((label, index) => <li key={label} aria-current={index === active ? "step" : undefined}
      data-state={index < active ? "done" : index === active ? stage === "rejected" ? "declined" : "current" : "pending"}>
      <span aria-hidden="true">{index < active ? "✓" : index + 1}</span>
      <span>{label}</span>
      <small>{index < active ? "Complete" : index === active ? action : "Pending"}</small>
    </li>)}
  </ol>;
}
