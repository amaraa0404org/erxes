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
  IconTip,
  Input,
  PageContainer,
  PageHeader,
  ScrollArea,
} from 'erxes-ui';
import { type SubmitEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { paths } from '~/lib/paths';
import { AgentBloub } from '~/modules/assistant/AgentBloub';
import { BloubPicker } from '~/modules/assistant/BloubPicker';
import { COLORS } from '~/modules/assistant/bloub/colors';
import { useInviteRoles } from '../roles/useRoles';
import { MemberRoleField } from '../team-members/invite/MemberRoleField';
import { useHire } from './useHire';

const FIRST_LOOK: AssistantAppearance = { body: 'squircle', color: 'blue', expression: 'happy' };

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

/** The new employee as it will be: its face, which looks at the cursor, its name and its role. */
const EmployeeCard = ({
  look,
  onLook,
}: {
  look: AssistantAppearance;
  onLook: (look: AssistantAppearance) => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const { defaultRole } = useInviteRoles();
  const { hire, pending } = useHire();
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const role = picked ?? defaultRole;
  const called = name.trim();

  const submit = (event: SubmitEvent) => {
    event.preventDefault();

    if (called && role) hire({ name: called, look, role });
  };

  return (
    <form
      onSubmit={submit}
      className="overflow-hidden rounded-2xl border bg-card shadow-sm md:sticky md:top-6"
    >
      <div
        className="relative flex justify-center bg-linear-to-b from-(--face)/25 to-(--face)/5 py-6 transition-colors duration-500"
        style={{ '--face': COLORS[look.color] }}
      >
        <AgentBloub appearance={look} size="hero" follow />
        <div className="absolute top-3 right-3">
          <IconTip label={t('shuffle', 'Shuffle')}>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={t('shuffle', 'Shuffle')}
              onClick={() => onLook(shuffled(look))}
            >
              <IconArrowsShuffle />
            </Button>
          </IconTip>
        </div>
      </div>
      <div className="grid gap-4 p-5">
        <Input
          size="xl"
          aria-label={t('its-name', 'Its name')}
          placeholder={t('its-name', 'Its name')}
          maxLength={100}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <MemberRoleField role={role} onChange={setPicked} />
        <Button type="submit" size="xl" disabled={!called || !role} pending={pending}>
          <span className="truncate">
            {called ? t('hire', 'Hire {{name}}', { name: called }) : t('hire-unnamed', 'Hire')}
          </span>
        </Button>
      </div>
    </form>
  );
};

/** Home › New AI employee: a face, a name and a team role. Customer agents are Frontline's. */
export const NewAgentPage = () => {
  const { t } = useTranslation('settings', { keyPrefix: 'agents' });
  const [look, setLook] = useState(FIRST_LOOK);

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
        <div className="mx-auto grid max-w-5xl gap-8 p-6 md:grid-cols-5 md:gap-10 md:py-10">
          <h1 className="sr-only">{t('hire-title', 'Hire an AI employee')}</h1>
          <div className="md:col-span-2">
            <EmployeeCard look={look} onLook={setLook} />
          </div>
          <div className="flex flex-col gap-7 md:col-span-3">
            <BloubPicker value={look} onChange={setLook} />
          </div>
        </div>
      </ScrollArea>
    </PageContainer>
  );
};
