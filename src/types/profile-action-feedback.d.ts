declare module "@/public/profile-action-feedback" {
  const profileActionFeedback: {
    show(anchor: HTMLElement | undefined, message: string, fallbackToViewport?: boolean): void;
    dismiss(): void;
    goingTap(button: HTMLButtonElement | undefined, selected: boolean): void;
    goingConfirmed(button: HTMLButtonElement | undefined, increased: boolean): void;
  };
  export default profileActionFeedback;
}
