import z from "zod";
import { authClient } from "@/lib/auth-client";
import {
  type AuthFieldSpec,
  AuthForm,
  emailField,
  passwordField,
} from "./auth-form";

const nameField: AuthFieldSpec<"name"> = {
  name: "name",
  label: "Name",
  rule: z.string().min(2, "Name must be at least 2 characters"),
};

const FIELDS = [nameField, emailField, passwordField];

export default function SignUpForm({
  onSwitchToSignIn,
}: {
  onSwitchToSignIn: () => void;
}) {
  return (
    <AuthForm
      fields={FIELDS}
      onSwitch={onSwitchToSignIn}
      submit={(value, callbacks) =>
        authClient.signUp.email(
          { email: value.email, password: value.password, name: value.name },
          callbacks
        )
      }
      submitLabel="Sign Up"
      successTitle="Sign up successful"
      switchLabel="Already have an account? Sign In"
      title="Create Account"
    />
  );
}
