declare module "@/public/profile-action-feedback" {
  type NoticeOptions = { tone?: "success" | "info" | "warning" | "error"; key?: string; dismissible?: boolean; undo?: () => unknown };
  const profileActionFeedback: {
    show(anchor: HTMLElement | undefined, message: string, fallbackToViewport?: boolean, options?: NoticeOptions): void;
    toast(message: string, options?: NoticeOptions): void;
    clearNotices(): void;
    dismiss(key?: string): void;
    switchDancer(panel: HTMLElement | null): Animation | undefined;
    openDeal(sheet: HTMLElement | null, trigger?: HTMLElement | null): Animation | undefined;
    savedPass(card: Element | null): Animation | undefined;
    profileTransition(backdrop: HTMLElement, from?: DOMRectReadOnly, closing?: boolean, options?: { opening?: Animation }): Animation | undefined;
    continueProfileEntrance(dialog: HTMLDialogElement, frame: HTMLIFrameElement | null): void;
    openMediaTransition(viewer: HTMLElement | null, thumb: HTMLElement, index: number): void;
    closeMediaTransition(viewer: HTMLElement | null, index: number, finish: () => void): boolean;
    cancelMediaTransition(viewer: HTMLElement | null): void;
    captureMediaPosition(target?: Element | null): (() => void) | undefined;
    selectionTap(button: HTMLButtonElement | undefined, selected: boolean): ((increasedMetric?: "going" | "followers") => void) | undefined;
    mediaLike(button: HTMLButtonElement, liked: boolean, count: number, pending: boolean): void;
    videoHeart(player: Element | null): void;
    videoTap(video: HTMLVideoElement, playback: () => void, like: () => void): void;
    profileMediaTap(media: HTMLImageElement | HTMLVideoElement, like: () => void, playback?: () => void): void;
  };
  export default profileActionFeedback;
}
