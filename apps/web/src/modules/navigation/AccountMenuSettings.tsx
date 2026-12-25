import {
  type Icon,
  IconChevronRight,
  IconDeviceLaptop,
  IconLayoutSidebarRight,
  IconMaximize,
  IconMoon,
  IconSun,
} from '@tabler/icons-react';
import { DropdownMenu, LANGUAGES, ThemeOption, themeState } from 'erxes-ui';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { useChangeLanguage } from '~/modules/personal/personalSave';
import { RecordOpenMode, recordOpenModeState } from '~/modules/side-panel/useSidePanel';

interface PreferenceOption {
  value: string;
  label: string;
  icon?: Icon;
}

/**
 * A preference as a submenu of radio items: its name and current choice on the row, the choices
 * one level in. A menu holds only menu items, so the choices are items, never buttons.
 */
const PreferenceMenu = ({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: PreferenceOption[];
  onChange: (next: string) => void;
}) => (
  <DropdownMenu.Sub>
    <DropdownMenu.SubTrigger className="h-8">
      <span>{label}</span>{' '}
      <span className="ml-auto truncate text-xs text-muted-foreground">
        {options.find((option) => option.value === value)?.label}
      </span>
      <IconChevronRight />
    </DropdownMenu.SubTrigger>
    <DropdownMenu.SubContent className="min-w-48" sideOffset={8}>
      <DropdownMenu.RadioGroup value={value} onValueChange={onChange}>
        {options.map(({ value: option, label: optionLabel, icon: OptionIcon }) => (
          <DropdownMenu.RadioItem key={option} value={option}>
            {OptionIcon && <OptionIcon />}
            {optionLabel}
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.RadioGroup>
    </DropdownMenu.SubContent>
  </DropdownMenu.Sub>
);

/** Light, dark or the system's choice. */
const ThemeSelector = () => {
  const [theme, setTheme] = useAtom(themeState);
  const { t } = useTranslation('organization');

  return (
    <PreferenceMenu
      label={t('theme')}
      value={theme}
      options={[
        { value: 'light', label: t('light'), icon: IconSun },
        { value: 'dark', label: t('dark'), icon: IconMoon },
        { value: 'system', label: t('system'), icon: IconDeviceLaptop },
      ]}
      onChange={(next) => {
        const option = ThemeOption.safeParse(next);

        if (option.success) setTheme(option.data);
      }}
    />
  );
};

/** Whether records open in the side panel or full screen, on their own page. */
const RecordOpenModeSelector = () => {
  const [mode, setMode] = useAtom(recordOpenModeState);
  const { t } = useTranslation('organization');

  return (
    <PreferenceMenu
      label={t('open-records')}
      value={mode}
      options={[
        { value: 'panel', label: t('open-in-side-panel'), icon: IconLayoutSidebarRight },
        { value: 'page', label: t('open-full-screen'), icon: IconMaximize },
      ]}
      onChange={(next) => {
        const option = RecordOpenMode.safeParse(next);

        if (option.success) setMode(option.data);
      }}
    />
  );
};

/** The person's language with linked organisations, this browser's alone. */
const SelectLanguages = () => {
  const { t, i18n } = useTranslation('organization');
  const changeLanguage = useChangeLanguage();

  return (
    <PreferenceMenu
      label={t('language')}
      value={i18n.language}
      options={LANGUAGES.map(({ code, label }) => ({ value: code, label }))}
      onChange={changeLanguage}
    />
  );
};

/** The account menu's own preferences: theme, how records open, language. */
export const AccountMenuSettings = () => (
  <>
    <ThemeSelector />
    <RecordOpenModeSelector />
    <SelectLanguages />
  </>
);
