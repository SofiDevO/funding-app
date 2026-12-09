type MessageTone = "error" | "success";

function showMessage(element: Element | null, message: string, tone: MessageTone = "error"): void {
  if (!(element instanceof HTMLElement)) return;
  element.textContent = message;
  element.className = tone === "error" ? "text-sm text-red-300" : "text-sm text-teal-300";
  element.hidden = false;
}

async function readError(response: Response): Promise<string> {
  const body = await response.json().catch(() => null) as { error?: string } | null;
  return body?.error ?? "No se pudo guardar el cambio.";
}

function setBusy(form: HTMLFormElement, busy: boolean): void {
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (!submit) return;
  submit.disabled = busy;
  submit.setAttribute("aria-busy", String(busy));
}

/** Reads endpoint URLs from the form so donor and admin settings share one client flow. */
function mountProfileForm(): void {
  const form = document.querySelector<HTMLFormElement>("[data-profile-form]");
  if (!form || form.dataset.bound === "true") return;
  form.dataset.bound = "true";

  const message = document.querySelector("[data-profile-message]");
  const avatarInput = document.querySelector<HTMLInputElement>("#avatar-input");
  const avatarPreview = document.querySelector<HTMLImageElement>("#avatar-preview");
  let previewUrl: string | null = null;

  avatarInput?.addEventListener("change", () => {
    const file = avatarInput.files?.[0];
    if (!file || !avatarPreview) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    avatarPreview.src = previewUrl;
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (message instanceof HTMLElement) message.hidden = true;
    setBusy(form, true);

    try {
      const values = new FormData(form);
      const username = String(values.get("username") ?? "").trim();
      const email = String(values.get("email") ?? "").trim().toLowerCase();
      const currentPassword = String(values.get("currentPassword") ?? "");
      const payload: Record<string, string | null> = {};

      if (username !== (form.dataset.initialUsername ?? "")) payload.username = username;
      if (email !== (form.dataset.initialEmail ?? "").toLowerCase()) payload.email = email;
      if (currentPassword) payload.currentPassword = currentPassword;

      const file = avatarInput?.files?.[0];
      if (file) {
        const uploadBody = new FormData();
        uploadBody.append("file", file);
        const upload = await fetch(form.dataset.avatarEndpoint ?? "", {
          method: "POST",
          credentials: "same-origin",
          body: uploadBody,
        });
        if (!upload.ok) {
          showMessage(message, await readError(upload));
          return;
        }
        const result = await upload.json() as { url: string };
        payload.profilePicture = result.url;
      }

      const hasProfileChange = ["username", "email", "profilePicture"]
        .some((field) => Object.hasOwn(payload, field));
      if (!hasProfileChange) {
        showMessage(message, "No hay cambios que guardar.");
        return;
      }

      const response = await fetch(form.dataset.profileEndpoint ?? "", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        showMessage(message, await readError(response));
        return;
      }

      // Update SSR content and the JWT claim rendered in the site shell.
      window.location.reload();
    } catch {
      showMessage(message, "No se pudo conectar con el servidor.");
    } finally {
      setBusy(form, false);
    }
  });
}

function mountPasswordForm(): void {
  const form = document.querySelector<HTMLFormElement>("[data-password-form]");
  if (!form || form.dataset.bound === "true") return;
  form.dataset.bound = "true";
  const message = document.querySelector("[data-password-message]");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (message instanceof HTMLElement) message.hidden = true;
    setBusy(form, true);

    try {
      const values = new FormData(form);
      const currentPassword = String(values.get("currentPassword") ?? "");
      const newPassword = String(values.get("newPassword") ?? "");
      const confirmPassword = String(values.get("confirmPassword") ?? "");
      if (newPassword !== confirmPassword) {
        showMessage(message, "Las contraseñas no coinciden.");
        return;
      }

      const response = await fetch(form.dataset.passwordEndpoint ?? "", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!response.ok) {
        showMessage(message, await readError(response));
        return;
      }

      form.reset();
      showMessage(message, "Contraseña actualizada.", "success");
    } catch {
      showMessage(message, "No se pudo conectar con el servidor.");
    } finally {
      setBusy(form, false);
    }
  });
}

function mountAccountSettings(): void {
  mountProfileForm();
  mountPasswordForm();
}

document.addEventListener("astro:page-load", mountAccountSettings);
mountAccountSettings();
