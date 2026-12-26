import type { EmailSender, EmailSettings } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { Button, ScrollArea, Spinner, useToast } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { EmailSetupBanner, useProviderName } from '~/components/EmailSetupBanner';
import { QueryState } from '~/components/QueryState';
import { paths } from '~/lib/paths';
import { useCan } from '~/modules/auth/session';
import { SettingsActions } from '../components/SettingsPage';
import { useIntegrationsSaved } from '../integrations/useIntegrationsSaved';
import { DangerSection } from '../integrations/DangerSection';
import { OverviewSection, useIntegrationTab } from '../integrations/IntegrationLayout';
import { IntegrationStatusBadge } from '../integrations/IntegrationStatusBadge';
import { EmailAddressesTab } from './EmailAddressesTab';
import { EmailDeliveriesTab } from './EmailDeliveriesTab';
import { EventsHelp } from './EmailEvents';
import { EmailForm, PROVIDER_NAMES } from './EmailForm';
import { EmailHaltNotice } from './EmailHaltBanner';
import { EmailLimitsTab } from './EmailLimitsTab';
import { ReplyTosSection } from './ReplyTosSection';
import { ServerSender } from './ServerSender';
import { VerifiedDomains } from './VerifiedDomains';

/** Sends a test email to the member the way the organisation's go out, and says how it went. */
const SendTest = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'integrations.email' });
  const { toast } = useToast();

  const failed = (description?: string) =>
    toast({
      variant: 'destructive',
      title: t('test-failed', 'The test email was not sent'),
      description,
    });

  const test = useMutation(
    orpc.emails.sendTest.mutationOptions({
      onSuccess: (result) =>
        result.ok
          ? toast({ title: t('test-sent', 'Test email sent to you') })
          : failed(result.error ?? undefined),
      onError: (error) => failed(messageOf(error)),
    }),
  );

  return (
    <Button variant="secondary" disabled={test.isPending} onClick={() => test.mutate({})}>
      {test.isPending ? <Spinner size="sm" /> : t('test', 'Send test email')}
    </Button>
  );
};

/** Back to the server's sending, after asking: the danger zone at the end of the settings. */
const RemoveEmail = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'integrations.email' });

  const remove = useMutation(
    orpc.emails.removeSettings.mutationOptions(
      useIntegrationsSaved(t('save-failed', 'Could not save'), undefined, orpc.emails.key()),
    ),
  );

  const message = t('remove-description', 'Emails go out from erxes’s address again.');

  return (
    <DangerSection
      title={t('remove-title', 'Stop sending from your address')}
      description={message}
      confirmMessage={message}
      label={t('remove', 'Remove')}
      pending={remove.isPending}
      onConfirm={() => remove.mutate({})}
    />
  );
};

/** The server's sender and how it sends: "Acme <no-reply@erxes.io> · via SendGrid". */
const ServerSending = ({ sender }: { sender: EmailSender }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'integrations.email' });
  const providerName = useProviderName();

  return (
    <OverviewSection title={t('sending-as', 'Sending as')}>
      <p className="rounded-lg border p-4 text-sm">
        {t('sending-line', '{{name}} <{{address}}> · via {{provider}}', {
          name: sender.name,
          address: sender.address,
          provider: providerName(sender.provider),
        })}
      </p>
    </OverviewSection>
  );
};

const Overview = ({ sender, saved }: { sender: EmailSender; saved: EmailSettings | null }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'integrations.email' });

  if (!sender.ownSending) {
    return (
      <div className="space-y-6">
        <EmailSetupBanner settingsLink={false} />
        <EmailHaltNotice />
        <ServerSending sender={sender} />
      </div>
    );
  }

  const server =
    saved?.provider === 'smtp' ? `${saved.smtpHost}:${saved.smtpPort}` : saved?.region || null;

  return (
    <div className="space-y-6">
      <EmailSetupBanner settingsLink={false} />
      <EmailHaltNotice />
      {saved ? (
        <OverviewSection title={t('sending-as', 'Sending as')}>
          <dl className="grid grid-cols-3 gap-x-6 gap-y-1.5 rounded-lg border p-4 text-sm">
            <dt className="text-muted-foreground">{t('field.fromEmail', 'From address')}</dt>
            <dd className="col-span-2 truncate">
              {saved.fromName ? `${saved.fromName} <${saved.fromEmail}>` : saved.fromEmail}
            </dd>
            <dt className="text-muted-foreground">{t('field.provider', 'Send through')}</dt>
            <dd className="col-span-2">
              {t(`provider.${saved.provider}`, PROVIDER_NAMES[saved.provider])}
            </dd>
            {server && (
              <>
                <dt className="text-muted-foreground">{t('server', 'Server')}</dt>
                <dd className="col-span-2 truncate">{server}</dd>
              </>
            )}
          </dl>
        </OverviewSection>
      ) : (
        <ServerSending sender={sender} />
      )}
      {saved && saved.provider !== 'smtp' && <VerifiedDomains saved={saved} />}
      {saved && <EventsHelp saved={saved} />}
    </div>
  );
};

/** The settings tab: managed email shows erxes' sender, otherwise your own; both list the Reply-To addresses. */
const SettingsTab = ({ sender, saved }: { sender: EmailSender; saved: EmailSettings | null }) =>
  sender.ownSending ? (
    <div className="space-y-6">
      <EmailForm key={saved?.updatedAt ?? 'new'} saved={saved} />
      <ReplyTosSection byLink={false} />
      {saved && <RemoveEmail />}
    </div>
  ) : (
    <div className="space-y-6">
      <ServerSender sender={sender} />
      <ReplyTosSection byLink />
    </div>
  );

/** What the header offers: a test once set up, else the way to set it up; SaaS: nothing to set up. */
const HeaderAction = ({
  sender,
  saved,
  onSetUp,
}: {
  sender: EmailSender;
  saved: EmailSettings | null;
  onSetUp: () => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'integrations' });

  if (!sender.ownSending) return null;

  return saved ? (
    <SendTest />
  ) : (
    <Button onClick={onSetUp}>{t('email.set-up-short', 'Set up')}</Button>
  );
};

const EmailPage = ({ sender, saved }: { sender: EmailSender; saved: EmailSettings | null }) => {
  const [tab, setTab] = useIntegrationTab('overview');

  const contents: Record<string, ReactNode> = {
    settings: <SettingsTab sender={sender} saved={saved} />,
    activity: <EmailDeliveriesTab />,
    addresses: <EmailAddressesTab />,
    limits: <EmailLimitsTab />,
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <SettingsActions>
        <IntegrationStatusBadge
          status={{
            state:
              sender.canDeliver && (saved !== null || !sender.ownSending)
                ? 'connected'
                : 'not-set-up',
          }}
        />
        <HeaderAction sender={sender} saved={saved} onSetUp={() => setTab('settings')} />
      </SettingsActions>
      {contents[tab] ?? <Overview sender={sender} saved={saved} />}
    </div>
  );
};

/** Settings › Email: how erxes' own emails go out for the organisation, and its settings. */
export const EmailSettingsPage = () => {
  const canManage = useCan()('integrations.manage');

  const settings = useQuery(
    orpc.emails.settings.queryOptions({ input: canManage ? undefined : skipToken }),
  );

  const sender = useQuery(
    orpc.emails.sender.queryOptions({ input: canManage ? undefined : skipToken }),
  );

  if (!canManage) return <Navigate to={paths.settings.root} replace />;

  return (
    <ScrollArea className="flex-1" fitWidth>
      <QueryState query={sender} className="py-12">
        {(from) => (
          <QueryState query={settings} className="py-12">
            {(saved) => <EmailPage sender={from} saved={saved} />}
          </QueryState>
        )}
      </QueryState>
    </ScrollArea>
  );
};
