import { lazyNamed } from '~/lib/lazyNamed';
import { useWorkspaceTargets } from '~/modules/workspaces/useWorkspaceTargets';
import { SearchDialog } from './SearchDialog';

const PersonalSearchResults = lazyNamed(
  () => import('./PersonalSearchResults'),
  'PersonalSearchResults',
);

/**
 * Profile's search: the person's own pages and every organisation they work in, each searched
 * through its own client, with no organisation's session on the page.
 */
export const PersonalSearch = () => {
  const targets = useWorkspaceTargets() ?? [];

  return (
    <SearchDialog targets={targets}>
      {({ text, scope, close }) => (
        <PersonalSearchResults text={text} targets={targets} scope={scope} onDone={close} />
      )}
    </SearchDialog>
  );
};
