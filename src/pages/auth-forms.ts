type AuthForm = HTMLFormElement & {
  dataset: DOMStringMap & { authBound?: string };
};

function showError(element: HTMLElement | null, message: string): void {
  if (!element) return;
  element.textContent = message;
  element.hidden = false;
}

function setSubmitting(form: HTMLFormElement, submitting: boolean): void {
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (!button) return;

  button.disabled = submitting;
  button.setAttribute("aria-busy", String(submitting));
}

async function submitRegister(form: AuthForm, data: FormData): Promise<void> {
  const error = document.querySelector<HTMLElement>("[data-register-error]");
  const password = String(data.get("password") ?? "");

  if (password !== String(data.get("confirm_password") ?? "")) {
    showError(error, "Las contraseñas no coinciden.");
    return;
  }

  setSubmitting(form, true);
  if (error) error.hidden = true;

  try {
    const response = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        username: String(data.get("username") ?? ""),
        email: String(data.get("email") ?? ""),
        password,
      }),
    });

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as
        | { error?: string }
        | null;
      showError(error, body?.error ?? "No se pudo crear la cuenta.");
      return;
    }

    window.location.assign("/dashboard/donations");
  } catch {
    showError(error, "No se pudo conectar con el servidor.");
  } finally {
    setSubmitting(form, false);
  }
}

async function submitLogin(form: AuthForm, data: FormData): Promise<void> {
  const error = document.querySelector<HTMLElement>("[data-login-error]");
  setSubmitting(form, true);
  if (error) error.hidden = true;

  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        identifier: String(data.get("username") ?? ""),
        password: String(data.get("password") ?? ""),
      }),
    });

    if (!response.ok) {
      showError(error, "Usuario o contraseña incorrectos.");
      return;
    }

    const { user } = (await response.json()) as {
      user: { role: string };
    };
    window.location.assign(
      user.role === "admin" ? "/admin" : "/dashboard/donations",
    );
  } catch {
    showError(error, "No se pudo conectar con el servidor.");
  } finally {
    setSubmitting(form, false);
  }
}

export function mountAuthForms(): void {
  document
    .querySelectorAll<AuthForm>("[data-register-form], [data-login-form]")
    .forEach((form) => {
      if (form.dataset.authBound === "true") return;
      form.dataset.authBound = "true";

      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const data = new FormData(form);

        if (form.matches("[data-register-form]")) {
          void submitRegister(form, data);
        } else {
          void submitLogin(form, data);
        }
      });
    });
}
