import { lazyNamed, LoadingBoundary } from 'erxes-ui';
import { i18n } from '~/i18n';
import { useNarrowScreen } from '~/modules/appearance/useAppearance';

// Loaded beside the page, with its words: the bar is in every page's shell.
const BranchControl = lazyNamed(async () => {
  const [control] = await Promise.all([import('./BranchControl'), i18n.loadNamespaces('branch')]);

  return control;
}, 'BranchControl');

/** The branch in the top bar, after the workspace's name. */
export const BranchInBar = () =>
  !useNarrowScreen() && (
    <LoadingBoundary fallback={null}>
      <BranchControl place="bar" />
    </LoadingBoundary>
  );

/** The branch on a line over the page, where the bar has no room for words: a phone, a rail. */
export const BranchLine = ({ rail }: { rail: boolean }) => {
  const narrow = useNarrowScreen();

  return (
    (narrow || rail) && (
      <LoadingBoundary fallback={null}>
        <BranchControl place={narrow ? 'phone' : 'line'} />
      </LoadingBoundary>
    )
  );
};
