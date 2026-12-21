import type { PersonalIdentity } from '@erxes/core-contract';
import type { Appearance } from '@erxes/core-contract/authAppearance';
import { messageOf, orpc } from '@erxes/core-contract/client';
import {
  IconAdjustments,
  IconDeviceLaptop,
  IconLayout,
  IconLayoutSidebarRight,
  IconMaximize,
  IconMoon,
  IconPalette,
  IconSun,
} from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cn, LANGUAGES, ThemeOption, themeState, ToggleGroup, useToast } from 'erxes-ui';
import { useAtom } from 'jotai';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { paths } from '~/lib/paths';
import { appearanceSaves } from '~/modules/appearance/appearanceSaves';
import { NotificationChannels } from '~/modules/notifications/NotificationChannels';
import {
  type AppearanceEditor,
  FrameSections,
} from '~/modules/settings/appearance/AppearanceChoices';
import { RecordOpenMode, recordOpenModeState } from '~/modules/side-panel/useSidePanel';
import { useChangeLanguage, usePersonalSave } from './personalSave';
import { NotificationCategoriesCard, StartupCard } from './PreferencesCards';
import { PROFILE_SURFACE, ProfileCard, ProfileSection } from './ProfileSection';

const LanguageCode = z.literal(LANGUAGES.map(({ code }) => code));

interface Option {
  value: string;
  label: string;
  icon?: typeof IconSun;
}

/** One horizontal preference row: title and explanation on the left, chip picker on the right. */
const ChoiceRow = <T extends string>({
  title,
  description,
  options,
  value,
  parse,
  onChange,
}: {
  title: string;
  description: string;
  options: Option[];
  value: string;
  parse: z.ZodType<T>;
  onChange: (value: T) => void;
}) => {
  const heading = useId();

  return (
    <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 flex-1 space-y-0.5">
        <h3 id={heading} className="text-sm font-medium">
          {title}
        </h3>
        <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <ToggleGroup
        aria-labelledby={heading}
        variant="chip"
        className="shrink-0 flex-wrap justify-start sm:justify-end"
        value={[value]}
        onValueChange={([next]) => {
          const picked = parse.safeParse(next);

          if (picked.success) onChange(picked.data);
        }}
      >
        {options.map(({ value: option, label, icon: Icon }) => (
          <ToggleGroup.Item key={option} value={option}>
            {Icon && <Icon />}
            {label}
          </ToggleGroup.Item>
        ))}
      </ToggleGroup>
    </div>
  );
};

/**
 * The person's layout and frame, saved to their account: it shows at once here and in every
 * workspace they open next.
 */
const usePersonalAppearance = (person: PersonalIdentity): AppearanceEditor => {
  const client = useQueryClient();
  const { toast } = useToast();

  const update = useMutation({
    mutationFn: (change: Partial<Appearance>) => orpc.personal.update.call({ appearance: change }),
    ...appearanceSaves(client, orpc.personal.get.queryKey()),
    onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
  });

  return { appearance: person.appearance, setAppearance: (change) => update.mutate(change) };
};

/** Language, theme and how records open, grouped cleanly inside one card. */
const DisplayCard = ({ person }: { person: PersonalIdentity }) => {
  const { t, i18n } = useTranslation('personal');
  const { t: org } = useTranslation('organization');
  const [theme, setTheme] = useAtom(themeState);
  const [mode, setMode] = useAtom(recordOpenModeState);
  const changeLanguage = useChangeLanguage();

  return (
    <ProfileCard
      icon={IconPalette}
      title={t('displaySection')}
      description={t('displaySectionHelp')}
    >
      <div className="divide-y divide-border/70 border-t border-border/70 pt-4">
        <ChoiceRow
          title={t('language')}
          description={t('languageHelp')}
          options={LANGUAGES.map(({ code, label }) => ({ value: code, label }))}
          value={person.language ?? i18n.language}
          parse={LanguageCode}
          onChange={changeLanguage}
        />
        <ChoiceRow
          title={t('theme')}
          description={t('themeHelp')}
          options={[
            { value: 'light', label: org('light'), icon: IconSun },
            { value: 'dark', label: org('dark'), icon: IconMoon },
            { value: 'system', label: org('system'), icon: IconDeviceLaptop },
          ]}
          value={theme}
          parse={ThemeOption}
          onChange={setTheme}
        />
        <ChoiceRow
          title={org('open-records')}
          description={t('recordsHelp')}
          options={[
            { value: 'panel', label: org('open-in-side-panel'), icon: IconLayoutSidebarRight },
            { value: 'page', label: org('open-full-screen'), icon: IconMaximize },
          ]}
          value={mode}
          parse={RecordOpenMode}
          onChange={setMode}
        />
      </div>
    </ProfileCard>
  );
};

/** `/profile/preferences`: how erxes looks and how the person hears about things. */
export const PreferencesPage = ({ person }: { person: PersonalIdentity }) => {
  const { t } = useTranslation('personal');
  const save = usePersonalSave();
  const editor = usePersonalAppearance(person);

  return (
    <ProfileSection
      to={paths.personal.preferences}
      title={t('preferences')}
      icon={IconAdjustments}
      help={t('preferencesHelp')}
    >
      <DisplayCard person={person} />
      <StartupCard editor={editor} />
      <ProfileCard
        icon={IconLayout}
        title={t('appearanceSection')}
        description={t('appearanceSectionHelp')}
      >
        <div className="flex flex-col gap-6 border-t border-border/70 pt-4">
          <FrameSections editor={editor} />
        </div>
      </ProfileCard>
      <NotificationChannels
        email={person.notifyByEmail}
        browser={person.notifyInBrowser}
        pending={save.isPending}
        emailDescription={t('emailHelp')}
        className={cn(PROFILE_SURFACE, 'px-5 py-3')}
        onChange={({ email, browser }) =>
          save.mutate({ notifyByEmail: email, notifyInBrowser: browser })
        }
      />
      <NotificationCategoriesCard
        person={person}
        pending={save.isPending}
        onChange={(key, delivery) => save.mutate({ notificationGroups: { [key]: delivery } })}
      />
    </ProfileSection>
  );
};
