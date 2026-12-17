import type { ReactNode } from "react";

export function DashboardEmptyState({ title, children, action }: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return <div className="dashboard-empty-state">
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8 9h8m-8 5h5" />
    </svg>
    <strong>{title}</strong>
    <p>{children}</p>
    {action}
  </div>;
}
