import { USER_LINK_NAMES, type UserLinkName } from '@erxes/core-contract';
import {
  IconBrandDiscord,
  IconBrandFacebook,
  IconBrandGithub,
  IconBrandInstagram,
  IconBrandX,
  IconPlus,
  IconWorld,
  IconX,
  type Icon,
} from '@tabler/icons-react';
import { Button, InputGroup } from 'erxes-ui';
import { useState } from 'react';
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

/** The links the person has, a field each, and a button for each one they could add. */
export const ProfileLinksFields = ({
  values,
  onChange,
}: {
  values: LinkValues;
  onChange: (name: UserLinkName, value: string) => void;
}) => {
  const { t } = useTranslation('personal');
  const [added, setAdded] = useState<UserLinkName[]>([]);
  const shown = USER_LINK_NAMES.filter((name) => values[name] || added.includes(name));
  const absent = USER_LINK_NAMES.filter((name) => !shown.includes(name));

  const remove = (name: UserLinkName) => {
    setAdded(added.filter((one) => one !== name));
    onChange(name, '');
  };

  return (
    <div className="grid gap-3">
      {shown.map((name) => {
        const Icon = LINK_ICONS[name];
        const label = t(`link_${name}`);

        return (
          <InputGroup key={name}>
            <InputGroup.Addon>
              <Icon aria-hidden />
            </InputGroup.Addon>
            <InputGroup.Input
              // Just added: the cursor goes to it.
              ref={(input: HTMLInputElement | null) => {
                if (added.at(-1) === name && !values[name]) input?.focus();
              }}
              name={`link-${name}`}
              aria-label={label}
              value={values[name]}
              placeholder={LINK_PLACEHOLDERS[name]}
              onChange={(event) => onChange(name, event.target.value)}
            />
            <InputGroup.Addon align="end">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                tone="muted"
                aria-label={t('removeLink', { name: label })}
                onClick={() => remove(name)}
              >
                <IconX />
              </Button>
            </InputGroup.Addon>
          </InputGroup>
        );
      })}
      {absent.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {absent.map((name) => {
            const Icon = LINK_ICONS[name];

            return (
              <Button
                key={name}
                type="button"
                variant="outline"
                onClick={() => setAdded([...added, name])}
              >
                <Icon />
                {t(`link_${name}`)}
                <IconPlus className="text-muted-foreground" />
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
};
