import {
  type AssistantAppearance,
  AssistantAvatarBody,
  AssistantAvatarColor,
  AssistantAvatarExpression,
} from '@erxes/core-contract';
import { IconArrowsShuffle } from '@tabler/icons-react';
import {
  AppBreadcrumb,
  Button,
  Collapsible,
  IconTip,
  lazyNamed,
  LoadingBoundary,
  PageContainer,
  PageHeader,
  ScrollArea,
  useConfirm,
} from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OptionCards } from '~/components/OptionCards';
import { paths } from '~/lib/paths';
import { AgentBloub } from '~/modules/assistant/AgentBloub';
import { COLORS } from '~/modules/assistant/bloub/colors';
import { hasAiProvider, useAssistantProviders } from '~/modules/assistant/providers';
import { useInviteRoles } from '../roles/useRoles';
import { MemberRoleField } from '../team-members/invite/MemberRoleField';
import { JobField, NameField } from './BriefFields';
import { CUSTOM, type HirePreset, useHirePresets } from './hirePresets';
import { useHire } from './useHire';

const BloubPicker = lazyNamed(() => import('~/modules/assistant/BloubPicker'), 'BloubPicker');
const KeyNotice = lazyNamed(() => import('~/modules/assistant/KeyNotice'), 'KeyNotice');

/** One of `options`, never the one it is now. */
const another = <T,>(options: readonly T[], now: T): T => {
  const others = options.filter((option) => option !== now);

  return others[Math.floor(Math.random() * others.length)] ?? now;
};

const shuffled = ({ body, color, expression }: AssistantAppearance): AssistantAppearance => ({
  body: another(AssistantAvatarBody.options, body),
  color: another(AssistantAvatarColor.options, color),
  expression: another(AssistantAvatarExpression.options, expression),
});

/** The new employee as it will be: its face, which looks at the cursor, and the way to change it. */
const Face = ({
  look,
  onLook,
}: {
  look: AssistantAppearance;
  onLook: (look: AssistantAppearance) => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const shuffle = t('shuffle', 'Shuffle');

  return (
    <Collapsible>
      <div
        className="relative flex justify-center bg-linear-to-b from-(--face)/25 to-(--face)/5 py-4 transition-colors duration-500"
        style={{ '--face': COLORS[look.color] }}
      >
        <AgentBloub appearance={look} size="hero" follow />
        <div className="absolute top-3 right-3">
          <IconTip label={shuffle}>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={shuffle}
              onClick={() => onLook(shuffled(look))}
            >
              <IconArrowsShuffle />
            </Button>
          </IconTip>
        </div>
      </div>
      <Collapsible.Trigger
        render={<Button type="button" variant="ghost" tone="muted" className="w-full" />}
      >
        <Collapsible.TriggerIcon className="size-3" />
        {t('look', 'Look')}
      </Collapsible.Trigger>
      <Collapsible.Panel>
        <div className="flex flex-col gap-3 px-5 pt-1 pb-4">
          <LoadingBoundary>
            <BloubPicker compact value={look} onChange={onLook} />
          </LoadingBoundary>
        </div>
      </Collapsible.Panel>
    </Collapsible>
  );
};

/** The roles, each by the face it would have. */
const Presets = ({
  presets,
  picked,
  onPick,
}: {
  presets: HirePreset[];
  picked: string;
  onPick: (preset: HirePreset) => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const label = t('position', 'Position');

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">{label}</h2>
      <OptionCards
        look="art"
        label={label}
        options={presets.map(({ key, role, look }) => ({
          key,
          label: role,
          art: <AgentBloub appearance={look} size="lg" animated={false} />,
        }))}
        selected={[picked]}
        // An arrow moves on without filling the form in again at each step.
        arrowsPick={false}
        onPick={(key) => {
          const preset = presets.find((each) => each.key === key);

          if (preset) onPick(preset);
        }}
      />
    </section>
  );
};

/** The form's fields. A role fills them in, but never over a name or a job someone wrote. */
const useHireForm = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const { confirm } = useConfirm();
  const presets = useHirePresets();
  const [preset, setPreset] = useState(CUSTOM);
  const [look, setLook] = useState(CUSTOM.look);
  const [name, setName] = useState('');
  const [job, setJob] = useState('');

  const fill = (picked: HirePreset) => {
    setPreset(picked);
    setLook(picked.look);
    setJob(picked.job);

    if (!name.trim() || name === preset.name) setName(picked.name);
  };

  const pick = (picked: HirePreset) => {
    if (!job.trim() || job === preset.job) {
      fill(picked);

      return;
    }

    void confirm({
      message: t('replace-job', 'Replace the job you wrote?'),
      options: { okLabel: t('replace', 'Replace') },
    }).then(() => fill(picked));
  };

  return { presets, picked: preset.key, pick, look, setLook, name, setName, job, setJob };
};

const HireForm = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const { defaultRole } = useInviteRoles();
  const { hire, pending } = useHire();
  const { presets, picked, pick, look, setLook, name, setName, job, setJob } = useHireForm();
  const [pickedRole, setRole] = useState<string | null>(null);
  // What is blank is named once they tried to hire.
  const [tried, setTried] = useState(false);
  const role = pickedRole ?? defaultRole;
  const called = name.trim();
  const instructions = job.trim();

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setTried(true);

    if (called && instructions && role) hire({ name: called, instructions, look, role });
  };

  return (
    <form onSubmit={submit} className="grid items-start gap-6 md:grid-cols-5 md:gap-8">
      <div className="flex flex-col gap-6 md:col-span-3">
        <Presets presets={presets} picked={picked} onPick={pick} />
        <JobField
          value={job}
          missing={tried && !instructions}
          rows={13}
          placeholder={t(
            'instructions-placeholder-team',
            'Each morning, check unpaid invoices and remind the owner of each one.',
          )}
          onChange={setJob}
        />
      </div>
      <div className="overflow-hidden rounded-2xl border bg-card shadow-sm md:sticky md:top-6 md:col-span-2">
        <Face look={look} onLook={setLook} />
        <div className="grid gap-4 border-t p-5">
          <NameField value={name} missing={tried && !called} onChange={setName} />
          <MemberRoleField role={role} onChange={setRole} />
          <Button type="submit" size="xl" disabled={!role} pending={pending}>
            <span className="truncate">
              {called ? t('hire', 'Hire {{name}}', { name: called }) : t('hire-unnamed', 'Hire')}
            </span>
          </Button>
        </div>
      </div>
    </form>
  );
};

/** Home › New AI employee: a role, its job, a face and a name. Customer agents are Frontline's. */
export const NewAgentPage = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const providers = useAssistantProviders();

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <AppBreadcrumb
            items={[
              { label: t('today', 'Today'), to: paths.home },
              { label: t('add', 'New AI employee'), to: paths.aiTeam.new },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ScrollArea className="flex-1">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 p-6 md:py-8">
          <h1 className="sr-only">{t('hire-title', 'Hire an AI employee')}</h1>
          {providers.isSuccess && !hasAiProvider(providers.data) && (
            <LoadingBoundary>
              <KeyNotice />
            </LoadingBoundary>
          )}
          <HireForm />
        </div>
      </ScrollArea>
    </PageContainer>
  );
};
