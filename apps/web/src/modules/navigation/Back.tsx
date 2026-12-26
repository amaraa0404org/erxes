import { BackButton } from 'erxes-ui';
import { type ComponentProps, Suspense } from 'react';
import { lazyNamed } from '~/lib/lazyNamed';
import { useCoreTabSide } from './coreTabSide';

// What it takes to know the way back loads beside the page, starting now: until it is here the
// button is in its place, dimmed.
const loadBack = () => import('./CoreTabBack');
const loadScreenBack = () => import('./ScreenBack');

// A failed fetch shows where the button renders, which loads it again.
loadBack().catch(() => undefined);

loadScreenBack().catch(() => undefined);

const LoadedWorkspaceBack = lazyNamed(
  () => loadBack().then(({ WorkspaceBack: Loaded }) => ({ Loaded })),
  'Loaded',
);

const LoadedProfileBack = lazyNamed(
  () => loadBack().then(({ ProfileBack: Loaded }) => ({ Loaded })),
  'Loaded',
);

// A screen that says what failed still says it when this fails too.
const LoadedScreenBack = lazyNamed(
  () => loadScreenBack().catch(() => ({ ScreenBack: () => null })),
  'ScreenBack',
);

const BackInPlace = () => <BackButton side={useCoreTabSide()} />;

/** The bar's first button in a workspace. */
export const WorkspaceBack = (props: ComponentProps<typeof LoadedWorkspaceBack>) => (
  <Suspense fallback={<BackInPlace />}>
    <LoadedWorkspaceBack {...props} />
  </Suspense>
);

/** The bar's first button on Profile. */
export const ProfileBack = (props: ComponentProps<typeof LoadedProfileBack>) => (
  <Suspense fallback={<BackInPlace />}>
    <LoadedProfileBack {...props} />
  </Suspense>
);

/** The same button where there is no bar: a screen that says why the page can't open. */
export const ScreenBack = () => (
  <Suspense fallback={null}>
    <LoadedScreenBack />
  </Suspense>
);
