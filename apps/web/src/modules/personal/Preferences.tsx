import type { PersonalIdentity } from '@erxes/core-contract';
import type { Appearance } from '@erxes/core-contract/authAppearance';
import { messageOf, orpc } from '@erxes/core-contract/client';
import {
  IconAdjustments,
  IconDeviceLaptop,
  IconLayoutSidebarRight,
  IconMaximize,
  IconMoon,
  IconSun,
} from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LANGUAGES, ThemeOption, themeState, ToggleGroup, useToast } from 'erxes-ui';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { paths } from '~/lib/paths';
import { appearanceSaves } from '~/modules/appearance/appearanceSaves';
import { NotificationChannels } from '~/modules/notifications/NotificationChannels';
import {
  type AppearanceEditor,
  FrameSections,
  Section,
} from '~/modules/settings/appearance/AppearanceChoices';
import { RecordOpenMode, recordOpenModeState } from '~/modules/side-panel/useSidePanel';
import { useChangeLanguage, usePersonalSave } from './personalSave';
import { ProfileSection } from './ProfileSection';

const LanguageCode = z.literal(LANGUAGES.map(({ code }) => code));

interface Option {
  value: string;
  label: string;
  icon?: typeof IconSun;
}

/** One choice of a few, as chips under the section's title; `parse` keeps out a stray value. */
const Choice = <T extends string>({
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
}) => (
  <Section title={title} description={description}>
    {(labelledBy) => (
      <ToggleGroup
        aria-labelledby={labelledBy}
        variant="chip"
        className="flex-wrap justify-start"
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
    )}
  </Section>
);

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

/** Language, theme and how records open: this device's look, and the language everywhere. */
const LookChoices = ({ person }: { person: PersonalIdentity }) => {
  const { t, i18n } = useTranslation('personal');
  const { t: org } = useTranslation('organization');
  const [theme, setTheme] = useAtom(themeState);
  const [mode, setMode] = useAtom(recordOpenModeState);
  const changeLanguage = useChangeLanguage();

  return (
    <>
      <Choice
        title={t('language')}
        description={t('languageHelp')}
        options={LANGUAGES.map(({ code, label }) => ({ value: code, label }))}
        value={person.language ?? i18n.language}
        parse={LanguageCode}
        onChange={changeLanguage}
      />
      <Choice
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
      <Choice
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
    </>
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
      <div className="flex flex-col gap-8">
        <LookChoices person={person} />
        <FrameSections editor={editor} />
      </div>
      <NotificationChannels
        email={person.notifyByEmail}
        browser={person.notifyInBrowser}
        pending={save.isPending}
        emailDescription={t('emailHelp')}
        onChange={({ email, browser }) =>
          save.mutate({ notifyByEmail: email, notifyInBrowser: browser })
        }
      />
    </ProfileSection>
  );
};
