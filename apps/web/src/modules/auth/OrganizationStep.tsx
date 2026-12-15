import { Button, Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorLine } from './components/AuthParts';
import { type OrganizationChoice, useSignIn } from './useSignIn';

/**
 * The email and password are right in several organisations: the member picks one and signs in
 * there by its id. Only organisations this password opens are listed.
 */
export const OrganizationStep = ({
  choice,
  onChallenge,
  onChoose,
  onBack,
}: {
  choice: OrganizationChoice;
  onChallenge: (challenge: string) => void;
  onChoose: (choice: OrganizationChoice) => void;
  onBack: () => void;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const { signIn, submit } = useSignIn({ onChallenge, onChoose });

  return (
    <div className="mx-auto grid w-full gap-4">
      <p className="text-center text-sm text-muted-foreground">
        {t('choose-organization', 'Choose the organization to sign in to.')}
      </p>
      <ul className="grid gap-2">
        {choice.organizations.map((organization) => (
          <li key={organization.id}>
            <Button
              type="button"
              variant="outline"
              className="h-9 w-full justify-start"
              disabled={signIn.isPending}
              onClick={() =>
                submit({
                  email: choice.email,
                  password: choice.password,
                  organizationId: organization.id,
                })
              }
            >
              {signIn.isPending && signIn.variables.organizationId === organization.id && (
                <Spinner size="sm" />
              )}
              {organization.name}
            </Button>
          </li>
        ))}
      </ul>
      <ErrorLine error={signIn.error} />
      <button
        type="button"
        className="text-center text-sm text-muted-foreground hover:underline"
        onClick={onBack}
      >
        {t('back', 'Back')}
      </button>
    </div>
  );
};
