declare module "@/public/profile-action-feedback" {
  const profileActionFeedback: {
    show(anchor: HTMLElement | undefined, message: string, fallbackToViewport?: boolean): void;
    dismiss(): void;
    profileTransition(backdrop: HTMLElement, from?: DOMRectReadOnly, closing?: boolean): Animation | undefined;
    captureMediaPosition(target?: Element | null): (() => void) | undefined;
    goingTap(button: HTMLButtonElement | undefined, selected: boolean): void;
    goingConfirmed(button: HTMLButtonElement | undefined, increased: boolean): void;
    mediaLike(button: HTMLButtonElement, liked: boolean, count: number, pending: boolean): void;
    videoHeart(player: Element | null): void;
    videoTap(video: HTMLVideoElement, playback: () => void, like: () => void): void;
    profileMediaTap(media: HTMLImageElement | HTMLVideoElement, like: () => void, playback?: () => void): void;
  };
  export default profileActionFeedback;
}
