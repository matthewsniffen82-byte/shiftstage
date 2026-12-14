type DialogOptions = {
  action: string;
  danger?: boolean;
  field?: string;
  initial?: string;
  notice?: boolean;
};

let openDialog: HTMLDialogElement | null = null;

// Callers include forms, media editors and nested dialogs. A native modal goes
// above all of them, traps focus, and restores focus to the invoking control.
function ask(message: string, options: DialogOptions): Promise<string | null> {
  if (openDialog) return Promise.resolve(null);
  const trigger = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "dashboard-decision";
  dialog.setAttribute("aria-labelledby", "dashboard-decision-title");
  dialog.setAttribute("aria-describedby", "dashboard-decision-message");
  const form = document.createElement("form");
  const heading = document.createElement("h2");
  heading.id = "dashboard-decision-title";
  heading.textContent = options.notice ? "Account update" : options.action;
  const description = document.createElement("p");
  description.id = "dashboard-decision-message";
  description.textContent = message;
  form.append(heading, description);
  const input = options.field ? document.createElement("input") : null;
  if (input && options.field) {
    const label = document.createElement("label");
    label.textContent = options.field;
    input.value = options.initial ?? "";
    input.autocomplete = "off";
    input.required = true;
    label.append(input);
    form.append(label);
  }
  const actions = document.createElement("div");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancel";
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.textContent = options.action;
  submit.className = options.danger ? "decision-danger" : "decision-primary";
  if (!options.notice) actions.append(cancel);
  actions.append(submit);
  form.append(actions);
  dialog.append(form);
  (input || (options.notice ? submit : cancel)).autofocus = true;

  return new Promise(resolve => {
    function finish(result: string | null) {
      if (openDialog !== dialog) return;
      openDialog = null;
      observer.disconnect();
      window.removeEventListener("pagehide", dismiss);
      window.removeEventListener("popstate", dismiss);
      window.removeEventListener("hashchange", dismiss);
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(result);
    }
    const dismiss = () => finish(null);
    const stale = () => !options.notice && trigger && (!trigger.isConnected || trigger.closest("[hidden]"));
    const observer = new MutationObserver(() => { if (stale()) dismiss(); });
    cancel.onclick = dismiss;
    dialog.onclose = dismiss;
    dialog.oncancel = dismiss;
    form.onsubmit = event => {
      event.preventDefault();
      if (stale()) return dismiss();
      if (input && !input.value.trim()) { input.focus(); return; }
      finish(input?.value ?? "");
    };
    openDialog = dialog;
    document.body.append(dialog);
    window.addEventListener("pagehide", dismiss);
    window.addEventListener("popstate", dismiss);
    window.addEventListener("hashchange", dismiss);
    observer.observe(document.body, { subtree: true, childList: true, attributeFilter: ["hidden"] });
    try {
      dialog.showModal();
      input?.select();
    } catch {
      // A detached document cannot confirm a change.
      dismiss();
    }
  });
}

export async function confirmDashboardAction(message: string, action: string, danger = false) {
  return (await ask(message, { action, danger })) !== null;
}

export function promptDashboardAction(message: string, options: DialogOptions & { field: string }) {
  return ask(message, options);
}

export function showDashboardMessage(message: string) {
  return ask(message, { action: "OK", notice: true });
}
