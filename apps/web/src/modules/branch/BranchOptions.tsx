import { unitQueries } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { Combobox, Command, useUnits } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { QueryState } from '~/components/QueryState';
import { useSession } from '~/modules/auth/session';
import { useBranchChoice } from './branchChoice';

/** With more branches than this the list gets a search box. */
const SEARCH_FROM = 9;

const NONE = 'none';

/** The workspace's branches to pick one of, the person's own first. A pick shows at once. */
export const BranchOptions = ({ onPicked }: { onPicked: () => void }) => {
  const { t } = useTranslation('branch');
  const me = useSession().user.id;
  const { picked, choose } = useBranchChoice();
  const { units } = useUnits(unitQueries, 'branch');
  const query = useQuery(unitQueries.list('branch'));
  const branches = query.data?.data ?? [];
  const mine = new Set(branches.filter((row) => row.memberIds.includes(me)).map(({ id }) => id));

  if (query.isError) return <QueryState query={query}>{() => null}</QueryState>;

  const pick = (id: string | null) => {
    choose(id);
    onPicked();
  };

  const option = (branch: (typeof units)[number], group: string, depth = 0) => (
    <Command.Item
      key={branch.id}
      value={`${group}:${branch.id}`}
      keywords={[branch.name, branch.code ?? '']}
      onSelect={() => pick(branch.id)}
    >
      <span className="w-(--indent) shrink-0" style={{ '--indent': `${depth * 0.75}rem` }} />
      <span className="truncate">{branch.name}</span>
      <Combobox.Check checked={branch.id === picked} />
    </Command.Item>
  );

  return (
    <Command
      className="w-full sm:w-64"
      label={t('branch')}
      defaultValue={picked ? `all:${picked}` : NONE}
    >
      {units.length >= SEARCH_FROM && <Command.Input placeholder={t('search')} />}
      <Command.List>
        <Command.Empty>{t('no-match')}</Command.Empty>
        <Command.Group>
          <Command.Item value={NONE} keywords={[t('all')]} onSelect={() => pick(null)}>
            <span className="truncate">{t('all')}</span>
            <Combobox.Check checked={picked === null} />
          </Command.Item>
        </Command.Group>
        {mine.size > 0 && (
          <Command.Group heading={t('mine')}>
            {units.filter(({ id }) => mine.has(id)).map((branch) => option(branch, 'mine'))}
          </Command.Group>
        )}
        <Command.Group heading={mine.size > 0 ? t('every') : undefined}>
          {units.map((branch) => option(branch, 'all', branch.order.split('/').length - 2))}
        </Command.Group>
      </Command.List>
    </Command>
  );
};
