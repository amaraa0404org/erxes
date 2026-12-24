import { orpc } from '@erxes/core-contract/client';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorLine, TextButton } from './components/AuthParts';

const RESEND_SECONDS = 30;

/** Emails another code, once the last one has had time to arrive. */
export const ResendCode = ({ email }: { email: string }) => {
  const { t } = useTranslation('common', { keyPrefix: 'auth' });
  const [left, setLeft] = useState(RESEND_SECONDS);

  const resend = useMutation(
    orpc.personal.start.mutationOptions({ onSuccess: () => setLeft(RESEND_SECONDS) }),
  );

  useEffect(() => {
    if (left <= 0) return undefined;

    const timer = setTimeout(() => setLeft((seconds) => seconds - 1), 1000);

    return () => clearTimeout(timer);
  }, [left]);

  return (
    <div className="grid gap-2">
      <TextButton disabled={left > 0 || resend.isPending} onClick={() => resend.mutate({ email })}>
        {left > 0
          ? t('code-resend-in', 'Send another code in {{left}} s', { left })
          : t('code-resend', 'Send another code')}
      </TextButton>
      <ErrorLine error={resend.error} />
    </div>
  );
};
