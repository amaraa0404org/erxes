import { paths } from '~/lib/paths';
import { Button, Input, Label, PasswordInput, useFocusFirstField } from 'erxes-ui';
import {
  type ChangeEvent,
  type ReactNode,
  type SubmitEvent,
  useEffect,
  useId,
  useRef,
} from 'react';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { Link } from 'react-router-dom';
import { messageOf } from '@erxes/core-contract/client';
import { AuthenticationLayout } from './AuthenticationLayout';
import { useFieldSize } from './fieldSize';

/** A page's name and a line on what to do there. */
export const AuthHeading = ({ title, subtitle }: { title: string; subtitle?: ReactNode }) => (
  <div className="grid gap-1.5">
    <h1 className="text-3xl leading-tight font-semibold tracking-tight text-balance">{title}</h1>
    {subtitle && <p className="text-sm leading-relaxed text-muted-foreground">{subtitle}</p>}
  </div>
);

/** A page outside the app: its heading, then what it asks for. */
export const AuthShell = ({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
}) => (
  <AuthenticationLayout>
    <AuthHeading title={title} subtitle={subtitle} />
    {children}
  </AuthenticationLayout>
);

/** A thin line with a word on it, between two ways to do the same. */
export const OrDivider = () => {
  const { t } = useAuthWords();

  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      {t('or', 'or')}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
};

/** The form's button, its spinner while the server answers. */
export const SubmitButton = ({
  pending,
  takesFocus = false,
  children,
}: {
  pending: boolean;
  /** The field the cursor was in just went away: Enter goes on from here. */
  takesFocus?: boolean;
  children: ReactNode;
}) => {
  const ref = useRef<HTMLButtonElement>(null);
  const size = useFieldSize();

  useEffect(() => {
    if (takesFocus && document.activeElement === document.body) ref.current?.focus();
  }, [takesFocus]);

  return (
    <Button
      ref={ref}
      type="submit"
      size={size === 'xl' ? 'xl' : 'lg'}
      className="w-full"
      pending={pending}
    >
      {children}
    </Button>
  );
};

/** A quiet action under a form: another way, or back. */
export const TextButton = ({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className="cursor-pointer text-sm font-medium text-primary-text hover:underline disabled:cursor-default disabled:text-muted-foreground disabled:no-underline"
  >
    {children}
  </button>
);

/** A signed-out page's one form, with the cursor in its first field. */
export const AuthForm = ({
  onSubmit,
  className,
  children,
}: {
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  className: string;
  children: ReactNode;
}) => {
  const ref = useRef<HTMLFormElement>(null);

  useFocusFirstField(ref);

  return (
    <form ref={ref} onSubmit={onSubmit} className={className} noValidate>
      {children}
    </form>
  );
};

export const BackToSignIn = () => {
  const { t } = useAuthWords();

  return (
    <Link to={paths.signIn} className="w-fit text-sm font-medium text-primary-text hover:underline">
      {t('back-to-sign-in', 'Back to sign in')}
    </Link>
  );
};

/** What the server said went wrong, over the button. */
export const ErrorLine = ({ error }: { error: Error | null }) =>
  error ? (
    <p role="alert" className="text-sm text-destructive-text">
      {messageOf(error)}
    </p>
  ) : null;

/** A labelled input, as on the sign-in form; `error` shows under it in place of the hint. */
export const AuthField = ({
  label,
  value,
  onChange,
  onBlur,
  type = 'text',
  autoComplete,
  code = false,
  hint,
  error,
  aside,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  type?: string;
  autoComplete?: string;
  /** A recovery code: spaced and centred. */
  code?: boolean;
  /** What the field takes, under the input while it has no error. */
  hint?: ReactNode;
  error?: string | false;
  /** Beside the label, such as "Forgot password?". */
  aside?: ReactNode;
  placeholder?: string;
}) => {
  const id = useId();
  const messageId = `${id}-message`;

  const input = {
    id,
    size: useFieldSize(),
    autoComplete,
    value,
    placeholder,
    'aria-invalid': Boolean(error),
    'aria-describedby': error || hint ? messageId : undefined,
    onChange: (event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value),
    onBlur,
  };

  return (
    <div className="grid gap-2">
      <span className="flex items-baseline justify-between gap-3">
        <Label htmlFor={id}>{label}</Label>
        {aside}
      </span>
      {type === 'password' ? (
        <PasswordInput {...input} />
      ) : (
        <Input {...input} type={type} text={code ? 'otp' : undefined} />
      )}
      {error ? (
        <p id={messageId} className="text-xs text-destructive-text">
          {error}
        </p>
      ) : (
        hint && (
          <p id={messageId} className="text-xs text-muted-foreground">
            {hint}
          </p>
        )
      )}
    </div>
  );
};
