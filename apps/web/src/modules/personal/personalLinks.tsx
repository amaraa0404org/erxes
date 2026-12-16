import {
  type Icon,
  IconBuilding,
  IconPlug,
  IconSparkles,
  IconUserCircle,
} from '@tabler/icons-react';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/lib/paths';
import { routerBasename } from '~/modules/workspaces/workspaces';

export interface PersonalPage {
  to: string;
  label: string;
  icon: Icon;
}

/** The person's own pages the top bar reaches from anywhere: Profile and what it holds. */
export const usePersonalPages = (): PersonalPage[] => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });

  return [
    { to: paths.personal.root, label: t('personal-profile', 'Profile'), icon: IconUserCircle },
    {
      to: paths.personal.workspaces,
      label: t('personal-workspaces', 'Workspaces'),
      icon: IconBuilding,
    },
    {
      to: paths.personal.integrations,
      label: t('personal-integrations', 'Personal integrations'),
      icon: IconPlug,
    },
    {
      to: paths.personal.assistant,
      label: t('personal-assistant', 'Personal assistant'),
      icon: IconSparkles,
    },
  ];
};

/** Profile is outside every organisation: from a workspace (`/o/<orgId>/`) it loads as a page. */
const awayFromProfile = () => routerBasename !== undefined;

/** Whether `path` must load as a new page: a Profile page reached from a workspace. */
const leavesRouter = (path: string) =>
  awayFromProfile() && (path === paths.personal.root || path.startsWith(`${paths.personal.root}/`));

/** Opens `path`: a Profile page from a workspace as a new page, anything else in the router. */
export const openPersonalPage = (path: string, navigate: (path: string) => void) => {
  if (leavesRouter(path)) window.location.assign(path);
  else navigate(path);
};

type LinkProps = Omit<ComponentProps<'a'>, 'href'> & { to: string };

/** A link that loads `to` as a new page: another workspace, or Profile from a workspace. */
export const PlainLink = ({ to, children, ...props }: LinkProps) => (
  <a href={to} {...props}>
    {children}
  </a>
);

/** A link to `to`: a plain one for a Profile page from a workspace, else the router's. */
export const PersonalPageLink = ({ to, ...props }: LinkProps) =>
  leavesRouter(to) ? <PlainLink to={to} {...props} /> : <Link to={to} {...props} />;
