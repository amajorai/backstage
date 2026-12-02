import { useForm } from "@tanstack/react-form";
import { useRouter } from "next/navigation";
import { sileo } from "sileo";
import z from "zod";
import { authClient } from "@/lib/auth-client";
import * as sounds from "@/lib/sounds";
import Loader from "./loader";
import { StageField } from "./stage-field";

export default function SignUpForm({
  onSwitchToSignIn,
}: {
  onSwitchToSignIn: () => void;
}) {
  const router = useRouter();
  const { isPending } = authClient.useSession();

  const form = useForm({
    defaultValues: {
      email: "",
      password: "",
      name: "",
    },
    onSubmit: async ({ value }) => {
      await authClient.signUp.email(
        {
          email: value.email,
          password: value.password,
          name: value.name,
        },
        {
          onSuccess: () => {
            router.push("/dashboard");
            sileo.success({ title: "Sign up successful" });
            sounds.success();
          },
          onError: (error) => {
            sileo.error({
              title: error.error.message || error.error.statusText,
            });
            sounds.error();
          },
        }
      );
    },
    validators: {
      onSubmit: z.object({
        name: z.string().min(2, "Name must be at least 2 characters"),
        email: z.email("Invalid email address"),
        password: z.string().min(8, "Password must be at least 8 characters"),
      }),
    },
  });

  if (isPending) {
    return <Loader />;
  }

  return (
    <div className="lg-sheet">
      <span className="bs-label lg-kicker">Stage door</span>
      <h1 className="bs-display">
        Join the <em>company.</em>
      </h1>
      <p className="lg-lead">Make an account to keep your ticket in one place.</p>

      <form
        className="lg-form"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          sounds.click();
          form.handleSubmit();
        }}
      >
        <form.Field name="name">
          {(field) => (
            <StageField
              autoComplete="name"
              errors={field.state.meta.errors}
              label="Name"
              name={field.name}
              onBlur={field.handleBlur}
              onChange={field.handleChange}
              value={field.state.value}
            />
          )}
        </form.Field>

        <form.Field name="email">
          {(field) => (
            <StageField
              autoComplete="email"
              errors={field.state.meta.errors}
              label="Email"
              name={field.name}
              onBlur={field.handleBlur}
              onChange={field.handleChange}
              type="email"
              value={field.state.value}
            />
          )}
        </form.Field>

        <form.Field name="password">
          {(field) => (
            <StageField
              autoComplete="new-password"
              errors={field.state.meta.errors}
              label="Password"
              name={field.name}
              onBlur={field.handleBlur}
              onChange={field.handleChange}
              type="password"
              value={field.state.value}
            />
          )}
        </form.Field>

        <form.Subscribe>
          {(state) => (
            <button
              className="bs-btn bs-btn-primary bs-btn-lg lg-submit"
              disabled={!state.canSubmit || state.isSubmitting}
              type="submit"
            >
              {state.isSubmitting ? "Signing up..." : "Sign up"}
            </button>
          )}
        </form.Subscribe>
      </form>

      <p className="lg-switch">
        Already in the company?{" "}
        <button
          onClick={() => {
            sounds.click();
            onSwitchToSignIn();
          }}
          type="button"
        >
          Sign in
        </button>
      </p>
    </div>
  );
}
