import { Command } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { openPersonalPage, usePersonalPages } from '~/modules/personal/personalLinks';
import { HitItem } from './searchHits';

/** The person's own pages whose name has `needle`, from any page: Profile is outside every organisation. */
export const PersonalPagesGroup = ({ needle, onDone }: { needle: string; onDone: () => void }) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const navigate = useNavigate();
  const pages = usePersonalPages().filter(({ label }) => label.toLowerCase().includes(needle));

  return pages.length ? (
    <Command.Group heading={t('personal-account', 'Personal account')}>
      {pages.map(({ to, label, icon }) => (
        <HitItem
          key={to}
          value={`personal:${to}`}
          icon={icon}
          title={label}
          onSelect={() => {
            openPersonalPage(to, (path) => void navigate(path));
            onDone();
          }}
        />
      ))}
    </Command.Group>
  ) : null;
};
