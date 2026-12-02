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
      blurb="Sign in to see what you own, your receipts and your license key."
      fields={FIELDS}
      onSwitch={onSwitchToSignUp}
      submit={(value, callbacks) =>
        authClient.signIn.email(
          { email: value.email, password: value.password },
          callbacks
        )
      }
      submitLabel="Sign in"
      successTitle="Welcome back"
      switchLabel="New here? Create an account"
      title={
        <>
          Welcome <em>back.</em>
        </>
      }
    />
  );
}
