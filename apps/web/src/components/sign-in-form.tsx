import { authClient } from "@/lib/auth-client";
import { AuthForm, emailField, passwordField } from "./auth-form";

const FIELDS = [emailField, passwordField];

export default function SignInForm({
  onSwitchToSignUp,
}: {
  onSwitchToSignUp: () => void;
}) {
  return (
    <AuthForm
      fields={FIELDS}
      onSwitch={onSwitchToSignUp}
      submit={(value, callbacks) =>
        authClient.signIn.email(
          { email: value.email, password: value.password },
          callbacks
        )
      }
      submitLabel="Sign In"
      successTitle="Sign in successful"
      switchLabel="Need an account? Sign Up"
      title="Welcome Back"
    />
  );
}
