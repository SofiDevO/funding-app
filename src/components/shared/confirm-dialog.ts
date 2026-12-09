export interface ConfirmDialogOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Styles the confirm button as a destructive action. */
  danger?: boolean;
}

const STYLE_ID = "confirm-dialog-styles";
let openDialog: HTMLDialogElement | null = null;

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .confirm-dialog {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      max-width: none;
      padding: 0;
      border: 0;
      background: transparent;
      color: inherit;
      height: 100%;
      }

      .confirm-dialog::backdrop {
        display:flex;
        items:center;
        justify-content:center;
      background: rgb(2 6 23 / 72%);
      backdrop-filter: blur(3px);
    }

    .confirm-dialog__panel {
      padding: 1.5rem;
      border: 1px solid rgb(148 163 184 / 35%);
      border-radius: 0.75rem;
      background: #1f0842de;
      color: #06ff7a;
      box-shadow: 0 24px 60px rgb(2 6 23 / 35%);
      margin: auto;
      width: 40rem;
    }

    .confirm-dialog__title {
      margin: 0;
      color: #06ff7a;
      font-size: 1.1rem;
      font-weight: 700;
    }

    .confirm-dialog__message {
      margin: 0.65rem 0 0;
      color: #a0bce5;
      font-size: 0.9rem;
      line-height: 1.55;
      overflow-wrap: anywhere;
    }

    .confirm-dialog__actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
      margin-top: 1.5rem;
    }

    .confirm-dialog__button {
      min-height: 2.35rem;
      padding: 0.5rem 0.9rem;
      border-radius: 0.4rem;
      font-size: 0.82rem;
      font-weight: 700;
      cursor: pointer;
      transition: background-color 150ms ease, color 150ms ease;
    }

    .confirm-dialog__button:focus-visible {
      outline: 2px solid var(--color-amethyst-500, #a730f6);
      outline-offset: 2px;
    }

    .confirm-dialog__cancel {
      border: 1px solid #cbd5e1;
      background: #ba7af3f2;
      color: white;
    }

    .confirm-dialog__cancel:hover {
      background: #2e1065;
    }

    .confirm-dialog__confirm {
      border: 0;
      background: var(--color-amethyst-950, #2e1065);
      color: #fff;
    }

    .confirm-dialog__confirm:hover {
      background: var(--color-amethyst-800, #5b21b6);
    }

    .confirm-dialog__confirm--danger {
      background: #be123c;
    }

    .confirm-dialog__confirm--danger:hover {
      background: #9f1239;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Shows a native modal `<dialog>` and resolves `true` only when the user
 * confirms. Reusable from any client script; the dialog is created lazily and
 * removed after closing.
 */
export function confirmDialog(options: ConfirmDialogOptions): Promise<boolean> {
  // Only one confirmation at a time: cancel the previous one.
  openDialog?.close("cancel");
  ensureStyles();

  return new Promise((resolve) => {
    const titleId = `confirm-dialog-title-${crypto.randomUUID()}`;
    const messageId = `confirm-dialog-message-${crypto.randomUUID()}`;

    const dialog = document.createElement("dialog");
    dialog.className = "confirm-dialog";
    dialog.setAttribute("aria-labelledby", titleId);
    dialog.setAttribute("aria-describedby", messageId);

    const panel = document.createElement("div");
    panel.className = "confirm-dialog__panel";

    const title = document.createElement("h2");
    title.id = titleId;
    title.className = "confirm-dialog__title";
    title.textContent = options.title ?? "Confirmar acción";

    const message = document.createElement("p");
    message.id = messageId;
    message.className = "confirm-dialog__message";
    message.textContent = options.message;

    const actions = document.createElement("div");
    actions.className = "confirm-dialog__actions";

    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "confirm-dialog__button confirm-dialog__cancel";
    cancelButton.textContent = options.cancelLabel ?? "Cancelar";

    const confirmButton = document.createElement("button");
    confirmButton.type = "button";
    confirmButton.className = `confirm-dialog__button confirm-dialog__confirm${
      options.danger ? " confirm-dialog__confirm--danger" : ""
    }`;
    confirmButton.textContent = options.confirmLabel ?? "Confirmar";

    actions.appendChild(cancelButton);
    actions.appendChild(confirmButton);
    panel.appendChild(title);
    panel.appendChild(message);
    panel.appendChild(actions);
    dialog.appendChild(panel);

    const previousOverflow = document.body.style.overflow;

    const finish = (confirmed: boolean) => {
      if (!dialog.open) return;
      dialog.close(confirmed ? "confirm" : "cancel");
    };

    cancelButton.addEventListener("click", () => finish(false));
    confirmButton.addEventListener("click", () => finish(true));
    // Clicking the backdrop targets the dialog element itself.
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) finish(false);
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      if (openDialog === dialog) openDialog = null;
      document.body.style.overflow = previousOverflow;
      resolve(dialog.returnValue === "confirm");
    });

    document.body.appendChild(dialog);
    openDialog = dialog;
    document.body.style.overflow = "hidden";
    dialog.showModal();

    // Destructive actions focus "Cancel" first to avoid accidental confirms.
    (options.danger ? cancelButton : confirmButton).focus();
  });
}
