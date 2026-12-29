import { useForm } from "@tanstack/react-form";
import { toast } from "@yusufceng1z/ding-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useRef, useState, useSyncExternalStore } from "react";
import z from "zod";
import {
  click as playClick,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";
import { AuthStage } from "./auth-stage";
import { Skeleton } from "./skeleton";
import { CAPTCHA_HEADER, Turnstile, type TurnstileHandle } from "./turnstile";

// Email fields: the email keyboard on phones, and no capitals or
// corrections from the phone's keyboard.
const EMAIL_HINTS = {
  autoCapitalize: "none",
  autoCorrect: "off",
  inputMode: "email",
  spellCheck: false,
} as const;

/** One input of an auth form: its value key, label, input type and rule. */
export interface AuthFieldSpec<Name extends string> {
  autoComplete: string;
  label: string;
  name: Name;
  rule: z.ZodType<string, string>;
  type?: "email" | "password";
}

export const emailField: AuthFieldSpec<"email"> = {
  name: "email",
  label: "Email",
  type: "email",
  autoComplete: "email",
  rule: z.email("Enter a valid email address"),
};

export const passwordField: AuthFieldSpec<"password"> = {
  name: "password",
  label: "Password",
  type: "password",
  autoComplete: "current-password",
  rule: z.string().min(8, "Use at least 8 characters"),
};

/** What went wrong, from the account server or on the way to it. */
export interface AuthError {
  code?: string;
  message?: string;
  statusText: string;
}

/** The fetch options handed to the better-auth call. */
export interface AuthCallbacks {
  /** Carries the human check's token to the account server. */
  headers: Record<string, string>;
  onError: (context: { error: AuthError }) => void;
  onSuccess: () => void;
}

interface AuthFormProps<Name extends string> {
  /** Shown between the fields and the button, such as a link or an error. */
  aside?: ReactNode;
  /** One line under the title, in the box office window. */
  blurb: ReactNode;
  fields: readonly AuthFieldSpec<Name>[];
  /** Under the form: the way to the other forms. */
  footer: ReactNode;
  /** Runs the human check. Off where the account server asks for none. */
  humanCheck?: boolean;
  /** What the fields hold at the start. */
  initial?: Partial<Record<Name, string>>;
  /** Shows the error. Without it, the error is a toast. */
  onError?: (error: AuthError) => void;
  /** Where success leads. Without it, to the dashboard. */
  onSuccess?: () => void;
  submit: (
    values: Record<Name, string>,
    callbacks: AuthCallbacks
  ) => Promise<unknown>;
  submitLabel: string;
  /** The toast on success. */
  successTitle?: string;
  title: ReactNode;
}

// True once React runs the page in the browser, false in the server's HTML.
const neverChanges = () => () => undefined;
const isBrowser = () => true;
const isServer = () => false;

/**
 * One input with its label and error. The skeleton's copy is not `real`: it
 * stays in the page while it fades, so it has no id or name that a label, a
 * focus call or a password manager could take for the real input's.
 */
function AuthInput({
  error,
  onBlur,
  onChange,
  real,
  spec,
  value,
}: {
  error: string;
  onBlur: () => void;
  onChange: (value: string) => void;
  real: boolean;
  spec: AuthFieldSpec<string>;
  value: string;
}) {
  if (!real) {
    return (
      <div className="ac-field">
        <span>{spec.label}</span>
        <input disabled />
      </div>
    );
  }
  const errorId = `${spec.name}-error`;
  return (
    <div className="ac-field">
      <label htmlFor={spec.name}>{spec.label}</label>
      <input
        aria-describedby={error ? errorId : undefined}
        aria-invalid={error ? true : undefined}
        autoComplete={spec.autoComplete}
        id={spec.name}
        name={spec.name}
        onBlur={onBlur}
        onChange={(e) => onChange(e.target.value)}
        required
        type={spec.type ?? "text"}
        value={value}
        {...(spec.type === "email" ? EMAIL_HINTS : {})}
      />
      {error && <em id={errorId}>{error}</em>}
    </div>
  );
}

/** The quiet button under a form that swaps it for another one. */
export function SwitchForm({
  label,
  onSwitch,
}: {
  label: string;
  onSwitch: () => void;
}) {
  return (
    <button
      className="ac-switch"
      onClick={() => {
        playClick();
        onSwitch();
      }}
      type="button"
    >
      {label}
    </button>
  );
}

/**
 * An account form at the box office: `fields`, validated on submit by their
 * rules. Then `submit` runs the auth call, with the token of the human check.
 * Either outcome plays a sound. Success goes to the dashboard and an error is
 * a toast, unless the page handles them itself.
 */
export function AuthForm<Name extends string>({
  aside,
  blurb,
  fields,
  footer,
  humanCheck: checksHuman = true,
  initial = {},
  onError,
  onSuccess,
  submit,
  submitLabel,
  successTitle,
  title,
}: AuthFormProps<Name>) {
  const router = useRouter();
  const ready = useSyncExternalStore(neverChanges, isBrowser, isServer);
  // The human check's token: state for the button, a ref for the submit.
  const [humanCheck, setHumanCheck] = useState<"waiting" | "ready" | "failed">(
    checksHuman ? "waiting" : "ready"
  );
  const captchaToken = useRef<string | null>(null);
  const captcha = useRef<TurnstileHandle>(null);

  const form = useForm({
    defaultValues: Object.fromEntries(
      fields.map((field) => [field.name, initial[field.name] ?? ""])
    ) as Record<string, string>,
    onSubmit: async ({ value }) => {
      await submit(value as Record<Name, string>, {
        headers: captchaToken.current
          ? { [CAPTCHA_HEADER]: captchaToken.current }
          : {},
        onSuccess: () => {
          if (onSuccess) {
            onSuccess();
          } else {
            router.push("/dashboard");
          }
          if (successTitle) {
            toast.success(successTitle);
          }
          playSuccess();
        },
        onError: ({ error }) => {
          if (onError) {
            onError(error);
          } else {
            toast.error(error.message || error.statusText);
          }
          playError();
          // A token works once, so the next try needs a new one.
          captcha.current?.reset();
        },
      });
    },
    validators: {
      onSubmit: z.object(
        Object.fromEntries(fields.map((field) => [field.name, field.rule]))
      ),
    },
    // A failed submit puts the cursor in the first field that needs a fix.
    onSubmitInvalid: ({ formApi }) => {
      const bad = fields.find(
        (field) => (formApi.getFieldMeta(field.name)?.errors.length ?? 0) > 0
      );
      if (bad) {
        document.getElementById(bad.name)?.focus();
      }
    },
  });

  return (
    <AuthStage blurb={blurb} title={title}>
      {/* Until the page runs, the form is drawn as a skeleton of itself; the
          human check only mounts once it is real. */}
      <Skeleton
        data={ready || undefined}
        label="Loading the form"
        sample={false}
      >
        {(real) => (
          <div className="ac-counter-body">
            <form
              className="ac-form"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                e.stopPropagation();
                playClick();
                form.handleSubmit();
              }}
            >
              {fields.map((spec) => (
                <form.Field key={spec.name} name={spec.name as string}>
                  {(field) => (
                    <AuthInput
                      error={field.state.meta.errors
                        .map((error) => error?.message)
                        .join(". ")}
                      onBlur={field.handleBlur}
                      onChange={field.handleChange}
                      real={real}
                      spec={spec}
                      value={field.state.value}
                    />
                  )}
                </form.Field>
              ))}

              {checksHuman && real && (
                <Turnstile
                  onError={() => setHumanCheck("failed")}
                  onToken={(token) => {
                    captchaToken.current = token;
                    setHumanCheck(token ? "ready" : "waiting");
                  }}
                  ref={captcha}
                />
              )}
              {humanCheck === "failed" && (
                <p className="ac-captcha-note" role="alert">
                  The check that you are human could not load. Turn off content
                  blockers for this page, then reload it.
                </p>
              )}

              {aside}

              <form.Subscribe>
                {(state) => (
                  <button
                    className="bh-btn ac-submit"
                    data-look="velvet"
                    disabled={state.isSubmitting || humanCheck !== "ready"}
                    type="submit"
                  >
                    {state.isSubmitting ? "One moment..." : submitLabel}
                  </button>
                )}
              </form.Subscribe>
            </form>

            {footer}
          </div>
        )}
      </Skeleton>
    </AuthStage>
  );
}
