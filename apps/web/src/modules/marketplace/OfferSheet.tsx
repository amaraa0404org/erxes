import type { ExtensionModule } from '@erxes/core-contract';
import { IconArrowRight, IconShieldCheck } from '@tabler/icons-react';
import { Button, buttonVariants, Sheet, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useCan, useSession } from '~/modules/auth/session';
import { ExtensionView } from '~/modules/extensions/ExtensionView';
import { MadeFor, OfferBadges, OfferMark } from './OfferParts';
import type { Offer } from './offers';
import { PluginScopes } from './PluginScopes';
import { usePluginChange } from './usePluginChange';

/** How the plugin stands in the plan, in a sentence; nothing while all is well. */
const usePlanNote = ({ plan, plugin, needsPlan }: Offer, sold: boolean) => {
  const { t } = useTranslation('marketplace');
  const fmt = useFormat();

  if (plan?.readOnlyUntil) return t('read-only-until', { date: fmt.date(plan.readOnlyUntil) });

  // Where it is sold, its price says so.
  if (needsPlan) return sold ? null : t('not-in-plan');

  return plugin.installation?.statusReason ?? null;
};

/** Adding, approving and removing, for whoever manages plugins. */
const Changes = ({ offer: { plugin, title, actions } }: { offer: Offer }) => {
  const { t } = useTranslation('marketplace');
  const { pending, install, askToUninstall } = usePluginChange(plugin, title);

  return (
    <>
      {actions.includes('uninstall') && (
        <Button variant="ghost" disabled={pending} onClick={askToUninstall}>
          {t('uninstall')}
        </Button>
      )}
      {actions.includes('approve') && (
        <Button disabled={pending} onClick={install}>
          <IconShieldCheck />
          {t('approve')}
        </Button>
      )}
      {actions.includes('install') && (
        <Button disabled={pending} onClick={install}>
          {t('install')}
        </Button>
      )}
    </>
  );
};

/** What it is, and how it stands here. */
const About = ({ offer }: { offer: Offer }) => {
  const { t } = useTranslation('marketplace');
  const version = offer.plugin.manifest?.version;

  return (
    <div className="flex items-start gap-3">
      <OfferMark offer={offer} />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <OfferBadges offer={offer} />
          {version && (
            <span className="text-xs text-muted-foreground">{t('version', { version })}</span>
          )}
        </div>
        {offer.description && <p className="text-sm">{offer.description}</p>}
        <MadeFor offer={offer} />
      </div>
    </div>
  );
};

/** One plugin: what it does, what it may do in the workspace, and adding or removing it. */
export const OfferSheet = ({
  offer,
  shops,
  onClose,
}: {
  offer: Offer;
  /** What sells it here; none on a server that sells nothing. */
  shops: ExtensionModule[];
  onClose: () => void;
}) => {
  const { t } = useTranslation('marketplace');
  const manages = useCan()('plugins.manage');
  const { organization } = useSession();
  const { plugin, title, installed, opens } = offer;
  const note = usePlanNote(offer, shops.length > 0);
  const changes = manages && offer.actions.length > 0;

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <Sheet.View size="lg">
        <Sheet.Header>
          <Sheet.Title>{title}</Sheet.Title>
          <Sheet.Close />
        </Sheet.Header>
        <Sheet.Content>
          <div className="space-y-6">
            <About offer={offer} />
            {note && (
              <p className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
                {note}
              </p>
            )}
            {shops.map((module) => (
              <ExtensionView
                key={`${module.extension}/${module.module}`}
                module={module}
                workspace={{ orgId: organization.id, name: organization.name }}
                plugin={plugin.name}
              />
            ))}
            <PluginScopes plugin={plugin} deciding={changes} />
            {!manages && !installed && (
              <p className="text-sm text-muted-foreground">{t('ask-owner')}</p>
            )}
          </div>
        </Sheet.Content>
        {(changes || opens) && (
          <Sheet.Footer>
            {changes && <Changes offer={offer} />}
            {opens && (
              <Link
                to={opens}
                className={buttonVariants({
                  variant: plugin.needsApproval ? 'outline' : 'default',
                })}
              >
                {t('open')}
                <IconArrowRight />
              </Link>
            )}
          </Sheet.Footer>
        )}
      </Sheet.View>
    </Sheet>
  );
};
