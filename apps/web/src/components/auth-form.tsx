import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { Label } from "@repo/ui/label";
import { useForm } from "@tanstack/react-form";
import { useRouter } from "next/navigation";
import { sileo } from "sileo";
import z from "zod";
import { authClient } from "@/lib/auth-client";
import * as sounds from "@/lib/sounds";
import Loader from "./loader";

/** One input of an auth form: its value key, label, input type and rule. */
export interface AuthFieldSpec<Name extends string> {
  label: string;
  name: Name;
  rule: z.ZodType<string, string>;
  type?: "email" | "password";
}

export const emailField: AuthFieldSpec<"email"> = {
  name: "email",
  label: "Email",
  type: "email",
  rule: z.email("Invalid email address"),
};

export const passwordField: AuthFieldSpec<"password"> = {
  name: "password",
  label: "Password",
  type: "password",
  rule: z.string().min(8, "Password must be at least 8 characters"),
};

/** The fetch callbacks handed to the better-auth call. */
export interface AuthCallbacks {
  onError: (context: {
    error: { message?: string; statusText: string };
  }) => void;
  onSuccess: () => void;
}

interface AuthFormProps<Name extends string> {
  fields: readonly AuthFieldSpec<Name>[];
  onSwitch: () => void;
  submit: (
    values: Record<Name, string>,
    callbacks: AuthCallbacks
  ) => Promise<unknown>;
  submitLabel: string;
  successTitle: string;
  switchLabel: string;
  title: string;
}

/**
 * The sign in and sign up page: a titled form of `fields`, validated on submit
 * by their rules, then `submit` runs the auth call. Success goes to the
 * dashboard; either outcome shows a toast and plays a sound.
 */
export function AuthForm<Name extends string>({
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

  const form = useForm({
    defaultValues: Object.fromEntries(
      fields.map((field) => [field.name, ""])
    ) as Record<string, string>,
    onSubmit: async ({ value }) => {
      await submit(value as Record<Name, string>, {
        onSuccess: () => {
          router.push("/dashboard");
          sileo.success({ title: successTitle });
          sounds.success();
        },
        onError: (error) => {
          sileo.error({
            title: error.error.message || error.error.statusText,
          });
          sounds.error();
        },
      });
    },
    validators: {
      onSubmit: z.object(
        Object.fromEntries(fields.map((field) => [field.name, field.rule]))
      ),
    },
  });

  if (isPending) {
    return <Loader />;
  }

  return (
    <div className="mx-auto mt-10 w-full max-w-md p-6">
      <h1 className="mb-6 text-center font-bold text-3xl">{title}</h1>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          sounds.click();
          form.handleSubmit();
        }}
      >
        {fields.map((spec) => {
          const name: string = spec.name;
          return (
            <div key={name}>
              <form.Field name={name}>
                {(field) => (
                  <div className="space-y-2">
                    <Label htmlFor={field.name}>{spec.label}</Label>
                    <Input
                      id={field.name}
                      name={field.name}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      type={spec.type}
                      value={field.state.value}
                    />
                    {field.state.meta.errors.map((error) => (
                      <p className="text-red-500" key={error?.message}>
                        {error?.message}
                      </p>
                    ))}
                  </div>
                )}
              </form.Field>
            </div>
          );
        })}

        <form.Subscribe>
          {(state) => (
            <Button
              className="w-full"
              disabled={!state.canSubmit || state.isSubmitting}
              type="submit"
            >
              {state.isSubmitting ? "Submitting..." : submitLabel}
            </Button>
          )}
        </form.Subscribe>
      </form>

      <div className="mt-4 text-center">
        <Button
          className="text-indigo-600 hover:text-indigo-800"
          onClick={() => {
            sounds.click();
            onSwitch();
          }}
          variant="link"
        >
          {switchLabel}
        </Button>
      </div>
    </div>
  );
}
