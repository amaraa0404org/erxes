import { paths } from '~/lib/paths';
import { IconEye, IconEyeOff } from '@tabler/icons-react';
import { Button, Input, InputGroup, Label, Spinner, useFocusFirstField } from 'erxes-ui';
import {
  type ChangeEvent,
  type ComponentProps,
  type ReactNode,
  type SubmitEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { messageOf } from '@erxes/core-contract/client';
import { AuthenticationLayout } from './AuthenticationLayout';

/** A page's name and a line on what to do there. */
export const AuthHeading = ({ title, subtitle }: { title: string; subtitle?: ReactNode }) => (
  <div className="grid gap-1.5">
    <h1 className="text-2xl leading-tight font-semibold tracking-tight">{title}</h1>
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
  const { t } = useTranslation('common', { keyPrefix: 'auth' });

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

  useEffect(() => {
    if (takesFocus && document.activeElement === document.body) ref.current?.focus();
  }, [takesFocus]);

  return (
    <Button ref={ref} type="submit" size="lg" className="w-full" disabled={pending}>
      {pending && <Spinner size="sm" />}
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
  const { t } = useTranslation('common', { keyPrefix: 'auth' });

  return (
    <Link to={paths.home} className="w-fit text-sm font-medium text-primary-text hover:underline">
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

const PASSWORD_REVEAL_MS = 10_000;

/** A password with a button that shows it; it hides itself again after 10 seconds. */
const PasswordInput = (props: ComponentProps<typeof InputGroup.Input>) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!shown) return undefined;

    const timer = setTimeout(() => setShown(false), PASSWORD_REVEAL_MS);

    return () => clearTimeout(timer);
  }, [shown]);

  return (
    <InputGroup>
      <InputGroup.Input {...props} type={shown ? 'text' : 'password'} />
      <InputGroup.Addon align="end">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          tone="muted"
          onClick={() => setShown((value) => !value)}
          aria-label={shown ? t('hide-password') : t('show-password')}
          className="size-6"
        >
          {shown ? <IconEyeOff /> : <IconEye />}
        </Button>
      </InputGroup.Addon>
    </InputGroup>
  );
};

/** A labelled input, as on the sign-in form; `error` shows under it in place of the hint. */
export const AuthField = ({
  label,
  value,
  onChange,
  onBlur,
  type = 'text',
  autoComplete,
  code,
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
  /** A one-time code: digits on a phone's keyboard, spaced and centred. */
  code?: 'digits' | 'text';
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
        <Input
          {...input}
          type={type}
          inputMode={code === 'digits' ? 'numeric' : undefined}
          text={code ? 'otp' : undefined}
        />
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
