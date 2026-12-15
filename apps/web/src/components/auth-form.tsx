import { useForm } from "@tanstack/react-form";
import { toast } from "@yusufceng1z/ding-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useRef, useState } from "react";
import z from "zod";
import { authClient } from "@/lib/auth-client";
import {
  click as playClick,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";
import { type Placement, Scene } from "./landing/site/cast";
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

/** The fetch options handed to the better-auth call. */
export interface AuthCallbacks {
  /** Carries the human check's token to the account server. */
  headers: Record<string, string>;
  onError: (context: {
    error: { message?: string; statusText: string };
  }) => void;
  onSuccess: () => void;
}

interface AuthFormProps<Name extends string> {
  /** One line under the title, in the box office window. */
  blurb: ReactNode;
  fields: readonly AuthFieldSpec<Name>[];
  onSwitch: () => void;
  submit: (
    values: Record<Name, string>,
    callbacks: AuthCallbacks
  ) => Promise<unknown>;
  submitLabel: string;
  successTitle: string;
  switchLabel: string;
  title: ReactNode;
}

// Rec and Bot wait by the box office window, with a few props.
const BOX_OFFICE: Placement[] = [
  { name: "rec", size: "clamp(88px, 9vw, 120px)", x: 30, y: 52, rot: -5 },
  { name: "bot", size: "clamp(70px, 7vw, 96px)", x: 62, y: 60, delay: 0.8 },
  { name: "play", size: "40px", x: 84, y: 26, rot: 12, delay: 1.4 },
  { name: "dot", size: "22px", x: 8, y: 20, delay: 0.4 },
];

/**
 * The sign in and sign up page: a box office window with the title, and the
 * counter with a form of `fields`, validated on submit by their rules. Then
 * `submit` runs the auth call, with the token of the human check. Success goes
 * to the dashboard; either outcome shows a toast and plays a sound.
 */
export function AuthForm<Name extends string>({
  blurb,
  fields,
  onSwitch,
  submit,
  submitLabel,
  successTitle,
  switchLabel,
  title,
}: AuthFormProps<Name>) {
  const router = useRouter();
  const { isPending } = authClient.useSession();
  // The human check's token: state for the button, a ref for the submit.
  const [humanCheck, setHumanCheck] = useState<"waiting" | "ready" | "failed">(
    "waiting"
  );
  const captchaToken = useRef<string | null>(null);
  const captcha = useRef<TurnstileHandle>(null);

  const form = useForm({
    defaultValues: Object.fromEntries(
      fields.map((field) => [field.name, ""])
    ) as Record<string, string>,
    onSubmit: async ({ value }) => {
      await submit(value as Record<Name, string>, {
        headers: captchaToken.current
          ? { [CAPTCHA_HEADER]: captchaToken.current }
          : {},
        onSuccess: () => {
          router.push("/dashboard");
          toast.success(successTitle);
          playSuccess();
        },
        onError: (error) => {
          toast.error(error.error.message || error.error.statusText);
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
    <section className="ac-stage">
      <div className="bh-wrap ac-box">
        <div className="ac-window">
          <Scene className="ac-cast" items={BOX_OFFICE} />
          <span className="bh-eyebrow">Box office</span>
          <h1 className="bh-display ac-title">{title}</h1>
          <p className="ac-blurb">{blurb}</p>
        </div>

        <div className="ac-counter">
          {/* While the session loads, the form is drawn as a skeleton of
              itself; the human check only mounts once it is real. */}
          <Skeleton label="Loading the sign in form" loading={isPending}>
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
                {fields.map((spec) => {
                  const name: string = spec.name;
                  return (
                    <form.Field key={name} name={name}>
                      {(field) => {
                        const errors = field.state.meta.errors;
                        const errorId = `${field.name}-error`;
                        return (
                          <div className="ac-field">
                            <label htmlFor={field.name}>{spec.label}</label>
                            <input
                              aria-describedby={
                                errors.length > 0 ? errorId : undefined
                              }
                              aria-invalid={errors.length > 0 || undefined}
                              autoComplete={spec.autoComplete}
                              id={field.name}
                              name={field.name}
                              onBlur={field.handleBlur}
                              onChange={(e) =>
                                field.handleChange(e.target.value)
                              }
                              required
                              type={spec.type ?? "text"}
                              value={field.state.value}
                              {...(spec.type === "email" ? EMAIL_HINTS : {})}
                            />
                            {errors.length > 0 && (
                              <em id={errorId}>
                                {errors
                                  .map((error) => error?.message)
                                  .join(". ")}
                              </em>
                            )}
                          </div>
                        );
                      }}
                    </form.Field>
                  );
                })}

                {!isPending && (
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
                    The check that you are human could not load. Turn off
                    content blockers for this page, then reload it.
                  </p>
                )}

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

              <button
                className="ac-switch"
                onClick={() => {
                  playClick();
                  onSwitch();
                }}
                type="button"
              >
                {switchLabel}
              </button>
            </div>
          </Skeleton>
        </div>
      </div>
    </section>
  );
}
