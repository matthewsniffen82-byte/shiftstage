declare module "@/public/profile-action-feedback" {
  const profileActionFeedback: {
    show(anchor: HTMLElement | undefined, message: string, fallbackToViewport?: boolean): void;
    dismiss(): void;
    profileTransition(backdrop: HTMLElement, from?: DOMRectReadOnly, closing?: boolean): Animation | undefined;
    captureMediaPosition(target?: Element | null): (() => void) | undefined;
    selectionTap(button: HTMLButtonElement | undefined, selected: boolean): ((increasedMetric?: "going" | "followers") => void) | undefined;
    mediaLike(button: HTMLButtonElement, liked: boolean, count: number, pending: boolean): void;
    videoHeart(player: Element | null): void;
    videoTap(video: HTMLVideoElement, playback: () => void, like: () => void): void;
    profileMediaTap(media: HTMLImageElement | HTMLVideoElement, like: () => void, playback?: () => void): void;
  };
  export default profileActionFeedback;
}
