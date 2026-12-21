import { USER_LINK_NAMES, type UserLinkName } from '@erxes/core-contract';
import {
  IconBrandDiscord,
  IconBrandFacebook,
  IconBrandGithub,
  IconBrandInstagram,
  IconBrandX,
  IconWorld,
  type Icon,
} from '@tabler/icons-react';
import { Input, Label } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

const LINK_ICONS: Record<UserLinkName, Icon> = {
  facebook: IconBrandFacebook,
  twitter: IconBrandX,
  website: IconWorld,
  discord: IconBrandDiscord,
  github: IconBrandGithub,
  instagram: IconBrandInstagram,
};

const LINK_PLACEHOLDERS: Record<UserLinkName, string> = {
  website: 'https://example.com',
  github: 'https://github.com/username',
  twitter: 'https://x.com/username',
  facebook: 'https://facebook.com/username',
  instagram: 'https://instagram.com/username',
  discord: 'username',
};

export type LinkValues = Record<UserLinkName, string>;

export const initialLinkValues = (links: Record<string, string>): LinkValues => ({
  website: links.website ?? '',
  github: links.github ?? '',
  twitter: links.twitter ?? '',
  facebook: links.facebook ?? '',
  instagram: links.instagram ?? '',
  discord: links.discord ?? '',
});

export const linksChanged = (current: LinkValues, initial: LinkValues) =>
  USER_LINK_NAMES.some((name) => current[name].trim() !== initial[name].trim());

export const linksPatch = (current: LinkValues, initial: LinkValues) => {
  const patch: Partial<Record<UserLinkName, string | null>> = {};

  for (const name of USER_LINK_NAMES) {
    const next = current[name].trim();

    if (next !== initial[name].trim()) patch[name] = next || null;
  }

  return Object.keys(patch).length > 0 ? patch : undefined;
};

/** Social and website links shared across every workspace profile. */
export const ProfileLinksFields = ({
  values,
  onChange,
}: {
  values: LinkValues;
  onChange: (name: UserLinkName, value: string) => void;
}) => {
  const { t } = useTranslation('personal');
  const baseId = useId();

  return (
    <div className="grid gap-3 border-t border-border/70 pt-4">
      <div className="space-y-0.5">
        <h3 className="text-sm font-medium">{t('linksTitle')}</h3>
        <p className="text-xs text-muted-foreground">{t('linksHelp')}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {USER_LINK_NAMES.map((name) => {
          const Icon = LINK_ICONS[name];
          const id = `${baseId}-${name}`;

          return (
            <div key={name} className="grid gap-1.5">
              <div className="flex items-center gap-1.5">
                <Icon aria-hidden className="size-3.5 text-muted-foreground" />
                <Label htmlFor={id}>{t(`link_${name}`)}</Label>
              </div>
              <Input
                id={id}
                name={`link-${name}`}
                value={values[name]}
                placeholder={LINK_PLACEHOLDERS[name]}
                onChange={(event) => onChange(name, event.target.value)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};
