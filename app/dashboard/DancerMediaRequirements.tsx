import { MIN_DANCER_ONBOARDING_PHOTOS, MIN_DANCER_ONBOARDING_VIDEOS } from "@/src/lib/dancr/media-limits";
import "./dancer-media-upload-rules.css";

export type MediaRequirementProgress = { photos: number; videos: number | null; hasMain: boolean };

export default function DancerMediaRequirements({ progress, confirmed = true }: { progress?: MediaRequirementProgress | null; confirmed?: boolean }) {
  const complete = confirmed && progress?.hasMain && progress.photos >= MIN_DANCER_ONBOARDING_PHOTOS
    && progress.videos !== null && progress.videos >= MIN_DANCER_ONBOARDING_VIDEOS;
  return <div className="dancer-media-required-summary" role={progress !== undefined ? "status" : undefined}
    data-complete={complete || undefined}>
    {progress === undefined ? <span className="dancer-media-requirement-counts">
      {MIN_DANCER_ONBOARDING_PHOTOS} photos · {MIN_DANCER_ONBOARDING_VIDEOS} video · Extras optional
    </span> : <span>Only approved photos and videos are visible to guests.</span>}
  </div>;
}
