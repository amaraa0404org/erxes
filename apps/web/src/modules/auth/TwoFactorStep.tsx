import { useMutation } from '@tanstack/react-query';
import { type SubmitEvent, useState } from 'react';
import { useAuthWords } from '~/modules/auth/useAuthWords';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { AuthField, AuthForm, AuthHeading, SubmitButton, TextButton } from './components/AuthParts';
import { CodeField } from './components/CodeField';
import { enterAsPerson } from './signInFlow';
import { useSignedIn } from './session';

/** The sign-in's second step: the app's 6-digit code, or a recovery code. */
export const TwoFactorStep = ({ challenge, onBack }: { challenge: string; onBack: () => void }) => {
  const { t } = useAuthWords();
  const signedIn = useSignedIn();
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [refused, setRefused] = useState(0);

  const verify = useMutation(
    orpc.auth.signInTwoFactor.mutationOptions({
      onSuccess: (answer) => {
        if ('personal' in answer) enterAsPerson();
        else signedIn(answer);
      },
      onError: () => {
        setCode('');
        setSubmitted(false);
        setRefused((count) => count + 1);
      },
    }),
  );

  const wrong = code === '' && verify.error ? messageOf(verify.error) : false;
  const incomplete = recovery ? code.trim().length < 8 : code.length !== 6;
  const missing = submitted && incomplete;

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setSubmitted(true);

    if (incomplete) return;

    verify.mutate(recovery ? { challenge, recoveryCode: code.trim() } : { challenge, code });
  };

  return (
    <>
      <AuthHeading title={t('second-title', 'One more step')} />
      {/* A new form per kind of code and wrong try, so the cursor is in its first field again. */}
      <AuthForm key={`${recovery}-${refused}`} onSubmit={submit} className="grid gap-5">
        {recovery ? (
          <AuthField
            code
            label={t('recovery-code', 'Recovery code')}
            value={code}
            autoComplete="one-time-code"
            onChange={setCode}
            error={wrong || (missing && t('recovery-code-required', 'Enter a recovery code'))}
          />
        ) : (
          <CodeField
            labelled
            label={t('app-code', 'Code from your authenticator app')}
            value={code}
            onChange={setCode}
            onComplete={(digits) => {
              if (!verify.isPending) verify.mutate({ challenge, code: digits });
            }}
            error={wrong || (missing && t('app-code-required', 'Enter the 6 digits from the app'))}
          />
        )}
        <SubmitButton pending={verify.isPending || verify.isSuccess}>
          {t('verify', 'Verify')}
        </SubmitButton>
      </AuthForm>
      <div className="flex justify-between gap-3">
        <TextButton onClick={onBack}>{t('back', 'Back')}</TextButton>
        <TextButton
          onClick={() => {
            setRecovery(!recovery);
            setCode('');
            setSubmitted(false);
            verify.reset();
          }}
        >
          {recovery
            ? t('use-app', 'Use the app instead')
            : t('use-recovery', 'Use a recovery code')}
        </TextButton>
      </div>
    </>
  );
};
