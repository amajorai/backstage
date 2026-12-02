import type { ChangeEvent } from "react";

/** One line on the sign-in sheet: a label, a field written on the rule, its errors. */
export function StageField({
  autoComplete,
  errors,
  label,
  name,
  onBlur,
  onChange,
  type = "text",
  value,
}: {
  autoComplete?: string;
  errors: ({ message?: string } | undefined)[];
  label: string;
  name: string;
  onBlur: () => void;
  onChange: (value: string) => void;
  type?: "email" | "password" | "text";
  value: string;
}) {
  const errorId = `${name}-errors`;
  const invalid = errors.length > 0;

  return (
    <div className="lg-field">
      <label className="bs-label" htmlFor={name}>
        {label}
      </label>
      <input
        aria-describedby={invalid ? errorId : undefined}
        aria-invalid={invalid || undefined}
        autoComplete={autoComplete}
        id={name}
        name={name}
        onBlur={onBlur}
        onChange={(e: ChangeEvent<HTMLInputElement>) =>
          onChange(e.target.value)
        }
        type={type}
        value={value}
      />
      {invalid && (
        <div className="lg-errors" id={errorId}>
          {errors.map((error) => (
            <p key={error?.message}>{error?.message}</p>
          ))}
        </div>
      )}
    </div>
  );
}
