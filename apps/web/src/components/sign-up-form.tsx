import z from "zod";
import { authClient } from "@/lib/auth-client";
import {
  type AuthFieldSpec,
  AuthForm,
  emailField,
  passwordField,
  SwitchForm,
} from "./auth-form";

const nameField: AuthFieldSpec<"name"> = {
  name: "name",
  label: "Name",
  autoComplete: "name",
  rule: z.string().min(2, "Use at least 2 characters"),
};

const FIELDS = [
  nameField,
  emailField,
  { ...passwordField, autoComplete: "new-password" },
];

export default function SignUpForm({
  onSwitchToSignIn,
}: {
  onSwitchToSignIn: () => void;
}) {
  return (
    <AuthForm
      blurb="Your account opens your receipts and license key in one place. The app itself never asks you to sign in."
      fields={FIELDS}
      footer={
        <SwitchForm
          label="Already have an account? Sign in"
          onSwitch={onSwitchToSignIn}
        />
      }
      submit={(value, callbacks) =>
        authClient.signUp.email(
          {
            email: value.email,
            password: value.password,
            name: value.name,
            // Where the link in the verification email lands.
            callbackURL: "/dashboard",
          },
          callbacks
        )
      }
      submitLabel="Create account"
      successTitle="Your account is ready"
      title={
        <>
          Join the <em>company.</em>
        </>
      }
    />
  );
}
