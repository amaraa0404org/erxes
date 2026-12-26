import { BackButton } from 'erxes-ui';
import { paths } from '~/lib/paths';
import { routerBasename } from '~/modules/workspaces/workspaces';
import { useGoBack } from './useGoBack';

/**
 * The bar's back button where there is no bar: a screen that says why the page can't open.
 */
export const ScreenBack = () => {
  const goBack = useGoBack(({ pathname }) =>
    routerBasename === undefined && pathname === paths.home
      ? null
      : { to: paths.home, loads: true },
  );

  return (
    <div className="fixed top-2 left-2.5 z-10 sm:left-3">
      <BackButton href={goBack?.href} onGo={goBack?.go} />
    </div>
  );
};
