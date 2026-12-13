import type { ReactNode } from "react";
import "../components/dashboard-surfaces.css";
import "../../public/profile-media-owner-controls.css";
import "../../public/profile-media-card-feed.css";
import "../../public/profile-photo-crop.css";
import "../../public/profile-video-crop.css";
import "../../public/profile-actions-compact.css";
import "../../public/dancer-profile-layout.css";
import "../../public/dancer-profile-details.css";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return children;
}
