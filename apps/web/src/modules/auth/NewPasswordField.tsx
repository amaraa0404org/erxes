import { PasswordStrength } from 'erxes-ui';
import { AuthField } from './components/AuthParts';

/** A password being chosen, with bars that fill as it gets harder to guess. */
export const NewPasswordField = ({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | false;
}) => (
  <div className="grid gap-2.5">
    <AuthField
      label={label}
      type="password"
      autoComplete="new-password"
      value={value}
      onChange={onChange}
      error={error}
    />
    <PasswordStrength password={value} />
  </div>
);
