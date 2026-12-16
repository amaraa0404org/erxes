import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { PersonalPageLink, usePersonalPages } from '~/modules/personal/personalLinks';
import { useChangeLanguage } from '~/modules/personal/personalSave';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import { paths } from '~/lib/paths';
import {
  IconChevronRight,
  IconDeviceLaptop,
  IconLayoutSidebarRight,
  IconMaximize,
  IconMoon,
  IconSun,
} from '@tabler/icons-react';
import {
  Avatar,
  Button,
  DropdownMenu,
  ThemeOption,
  themeState,
  ToggleGroup,
  Tooltip,
  LANGUAGES,
} from 'erxes-ui';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useSession, useSignOut } from '~/modules/auth/session';
import {
  RecordOpenMode,
  recordOpenModeState,
  type TRecordOpenMode,
} from '~/modules/side-panel/useSidePanel';
import { useCoreTabSide } from './coreTabSide';
import { CoreTabTooltip } from './CoreTabTooltip';

/** Who the menu is for: the person's own name with linked organisations, else the member's. */
interface Identity {
  /** The menu's heading. */
  name: string | null;
  /** The avatar's tooltip and initial. */
  label: string;
  email: string | null;
  avatarUrl?: string | null;
}

/** Name and email at the top of the menu. */
const UserIdentity = ({ identity }: { identity: Identity }) => (
  <div className="flex min-w-0 flex-1 items-center py-2">
    <div className="grid min-w-0 flex-1 text-left text-sm leading-tight">
      <span className="truncate font-semibold">{identity.name}</span>
      <span className="truncate text-xs font-medium text-accent-foreground">{identity.email}</span>
    </div>
  </div>
);

/** Light / dark / system as a three-icon toggle. */
const ThemeSelector = () => {
  const [theme, setTheme] = useAtom(themeState);
  const { t } = useTranslation('organization');

  const options: { value: ThemeOption; label: string; icon: typeof IconSun }[] = [
    { value: 'light', label: t('light'), icon: IconSun },
    { value: 'dark', label: t('dark'), icon: IconMoon },
    { value: 'system', label: t('system'), icon: IconDeviceLaptop },
  ];

  return (
    <div className="flex h-7 items-center gap-2 px-2 text-sm font-medium">
      {t('theme')}
      <Tooltip.Provider delay={100}>
        <ToggleGroup
          variant="outline"
          className="ml-auto"
          onValueChange={([next]) => {
            const option = ThemeOption.safeParse(next);

            if (option.success) setTheme(option.data);
          }}
          size="icon-sm"
          value={[theme]}
        >
          {options.map(({ value, label, icon: Icon }) => (
            <Tooltip key={value}>
              <ToggleGroup.Item render={<Tooltip.Trigger />} value={value}>
                <Icon />
              </ToggleGroup.Item>
              <Tooltip.Content alignOffset={4}>{label}</Tooltip.Content>
            </Tooltip>
          ))}
        </ToggleGroup>
      </Tooltip.Provider>
    </div>
  );
};

/** Whether records open in the side panel or full screen, on their own page. */
const RecordOpenModeSelector = () => {
  const [mode, setMode] = useAtom(recordOpenModeState);
  const { t } = useTranslation('organization');

  const options: { value: TRecordOpenMode; label: string; icon: typeof IconSun }[] = [
    { value: 'panel', label: t('open-in-side-panel'), icon: IconLayoutSidebarRight },
    { value: 'page', label: t('open-full-screen'), icon: IconMaximize },
  ];

  return (
    <div className="flex h-7 items-center gap-2 px-2 text-sm font-medium">
      {t('open-records')}
      <Tooltip.Provider delay={100}>
        <ToggleGroup
          variant="outline"
          className="ml-auto"
          onValueChange={([next]) => {
            const option = RecordOpenMode.safeParse(next);

            if (option.success) setMode(option.data);
          }}
          size="icon-sm"
          value={[mode]}
        >
          {options.map(({ value, label, icon: Icon }) => (
            <Tooltip key={value}>
              <ToggleGroup.Item render={<Tooltip.Trigger />} value={value} aria-label={label}>
                <Icon />
              </ToggleGroup.Item>
              <Tooltip.Content alignOffset={4}>{label}</Tooltip.Content>
            </Tooltip>
          ))}
        </ToggleGroup>
      </Tooltip.Provider>
    </div>
  );
};

/** Language submenu: the person's language with linked organisations, this browser's alone. */
const SelectLanguages = () => {
  const { t, i18n } = useTranslation('organization');
  const changeLanguage = useChangeLanguage();

  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger className="h-7">
        {t('language')}
        <IconChevronRight className="ml-auto" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.SubContent className="min-w-56" sideOffset={8}>
        <DropdownMenu.RadioGroup value={i18n.language} onValueChange={changeLanguage}>
          {LANGUAGES.map((language) => (
            <DropdownMenu.RadioItem key={language.code} value={language.code}>
              {language.label}
            </DropdownMenu.RadioItem>
          ))}
        </DropdownMenu.RadioGroup>
      </DropdownMenu.SubContent>
    </DropdownMenu.Sub>
  );
};

/** With linked organisations: the person's own pages, under their name. */
const PersonalItems = () => {
  const [, ...pages] = usePersonalPages();

  return (
    <>
      <DropdownMenu.Separator />
      {pages.map(({ to, label, icon: Icon }) => (
        <DropdownMenu.LinkItem key={to} className="h-7" render={<PersonalPageLink to={to} />}>
          <Icon />
          {label}
        </DropdownMenu.LinkItem>
      ))}
    </>
  );
};

/**
 * The avatar at the end of the top bar. With linked organisations (`personal`) it is the
 * person's: their own name, their pages and their language, saved to their account.
 */
const UserMenu = ({ identity, personal }: { identity: Identity; personal: boolean }) => {
  const signOut = useSignOut();
  const { t } = useTranslation('organization');
  const { t: sidebarT } = useTranslation('common', { keyPrefix: 'sidebar' });
  const side = useCoreTabSide();

  return (
    <DropdownMenu>
      <CoreTabTooltip label={identity.label}>
        <DropdownMenu.Trigger
          render={
            <Button
              aria-label={sidebarT('profile')}
              className="relative shrink-0"
              size="icon"
              variant="nav"
            />
          }
        >
          <Avatar corners="square" className="size-6">
            {identity.avatarUrl && <Avatar.Image src={identity.avatarUrl} alt={identity.label} />}
            <Avatar.Fallback>{identity.label.charAt(0)}</Avatar.Fallback>
          </Avatar>
        </DropdownMenu.Trigger>
      </CoreTabTooltip>
      <DropdownMenu.Content align="end" className="w-56 min-w-56!" side={side} sideOffset={8}>
        <DropdownMenu.LinkItem
          aria-label={personal ? sidebarT('profile') : undefined}
          render={
            personal ? (
              <PersonalPageLink to={paths.personal.root} />
            ) : (
              <Link to={paths.settings.profile} />
            )
          }
        >
          <UserIdentity identity={identity} />
          <IconChevronRight className="text-muted-foreground" />
        </DropdownMenu.LinkItem>
        {personal && <PersonalItems />}
        <DropdownMenu.Separator />
        <ThemeSelector />
        <RecordOpenModeSelector />
        <SelectLanguages />
        <DropdownMenu.Separator />
        <DropdownMenu.Item
          className="h-7"
          disabled={signOut.isPending}
          onClick={() => signOut.mutate()}
        >
          {t('logout')}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

/** In a workspace: the member's session, named by the person's own profile when organisations link. */
const SessionUserMenu = () => {
  const { user } = useSession();
  const { t } = useTranslation('common', { keyPrefix: 'sidebar' });
  const personal = useWorkspaces()?.enabled === true;
  const profile = useQuery(orpc.personal.get.queryOptions({ enabled: personal }));
  const name = profile.data?.fullName || user.fullName || user.email;

  const identity = {
    name,
    label: (personal ? name : user.fullName) || t('profile'),
    email: profile.data?.email ?? user.email,
    avatarUrl: user.avatarUrl,
  };

  return <UserMenu identity={identity} personal={personal} />;
};

/** The avatar at the end of the top bar: in a workspace, or on Profile for `person`. */
export const CoreTabUserMenu = ({ person }: { person?: PersonalIdentity }) => {
  if (!person) return <SessionUserMenu />;

  const name = person.fullName || person.email;

  return <UserMenu identity={{ name, label: name, email: person.email }} personal />;
};
