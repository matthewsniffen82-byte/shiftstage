import Link from "next/link";
import { DashboardProfileViewer } from "../../CustomerProfileViewer";
import DancerTvStudio from "../../DancerTvStudio";
import DancerAgeVerificationGate from "../../DancerAgeVerificationGate";
import { DancerStudioHelp } from "../../../components/DashboardHelp";
import { DashboardHelpProvider } from "../../../components/dashboard-help-scope";
import "../../dancer-dashboard.css";
import { homeDiscoveryHref } from "@/src/lib/dancr/navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function DancerMyDancrTvStudioPage() {
  return (
    <DashboardHelpProvider>
      <nav className="tv-studio-page-nav">
        <Link href="/">mydancr</Link>
        <div>
          <DancerStudioHelp />
          <Link href="/?dancr_dashboard=dancer">Dancer dashboard</Link>
          <Link href={homeDiscoveryHref("tv")}>MyDancr TV</Link>
        </div>
      </nav>
      <DancerAgeVerificationGate><DashboardProfileViewer><DancerTvStudio /></DashboardProfileViewer></DancerAgeVerificationGate>
      <style>{`
        .tv-studio-page-nav { position: relative; z-index: 2; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 18px clamp(14px, 4vw, 54px) 0; background: #050507; font-family: Inter, ui-sans-serif, system-ui, sans-serif; }
        .tv-studio-page-nav > a { color: #fff; font-weight: 700; text-decoration: none; }
        .tv-studio-page-nav { flex-wrap: wrap; }
        .tv-studio-page-nav div { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
        .tv-studio-page-nav div a { min-height: 38px; display: inline-flex; align-items: center; padding: 0 12px; border: 1px solid rgba(255,255,255,.12); border-radius: 999px; color: #fff; background: rgba(255,255,255,.04); font-size: 12px; font-weight: 700; text-decoration: none; }
      `}</style>
    </DashboardHelpProvider>
  );
}
