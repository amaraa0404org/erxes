import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { IconArrowLeft } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants } from 'erxes-ui';
import { parseAsString, useQueryState } from 'nuqs';
import { useEffect } from 'react';
import { FullScreenError, FullScreenSpinner, LoadPage } from '~/components/FullScreen';
import { LanguagePicker } from '~/modules/auth/components/LanguagePicker';
import { Logo } from '~/modules/auth/components/Logo';
import { isSignedOut } from '~/modules/auth/session';
import { ProfileAvatar } from '~/modules/personal/ProfileAvatar';
import { SecurityPanel } from '~/modules/security/SecurityPanel';
import { useSecurityWords } from '~/modules/security/useSecurityWords';
import { enterAddress, SECURITY, wayBack } from './request';

/** Where they came from, whose page it is, and its language. */
const Bar = ({ person, back }: { person: PersonalIdentity; back: string | null }) => {
  const { t } = useSecurityWords();

  return (
    <header className="sticky top-0 z-10 border-b border-border/70 bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
        <a href={wayBack(back)} className={buttonVariants({ variant: 'ghost' })}>
          <IconArrowLeft />
          <span className="max-sm:sr-only">{t('back')}</span>
        </a>
        <Logo aria-hidden className="h-6 w-auto shrink-0" />
        <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
          <LanguagePicker />
          <span className="min-w-0 truncate text-sm">{person.email}</span>
          <ProfileAvatar {...person} size="sm" />
        </div>
      </div>
    </header>
  );
};

/** The person's Password & security page, for erxes and every site that signs people in here. */
export const SecurityScreen = () => {
  const { t } = useSecurityWords();
  const [back] = useQueryState('back');
  const [lang, setLang] = useQueryState('lang', parseAsString);
  const me = useQuery(orpc.personal.get.queryOptions({ retry: false }));

  useEffect(() => {
    // Read before the page showed: another language they pick here stays on a reload.
    if (lang !== null) void setLang(null, { history: 'replace', shallow: true });
  }, [lang, setLang]);

  if (me.isPending) return <FullScreenSpinner />;

  if (me.isError && !isSignedOut(me.error))
    return <FullScreenError error={me.error} onRetry={() => void me.refetch()} />;

  if (!me.data) {
    const here = `${SECURITY}${back === null ? '' : `?back=${encodeURIComponent(back)}`}`;

    return <LoadPage href={enterAddress(here)} />;
  }

  return (
    <div className="min-h-dvh bg-sidebar/55 dark:bg-background">
      <Bar person={me.data} back={back} />
      <main className="mx-auto grid max-w-3xl gap-6 px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t('title')}</h1>
        <SecurityPanel owner="personal" />
      </main>
    </div>
  );
};
