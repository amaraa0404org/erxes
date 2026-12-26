import { BackButton, lazyNamed, LoadingBoundary } from 'erxes-ui';
import { type ComponentProps } from 'react';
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
  <LoadingBoundary fallback={<BackInPlace />}>
    <LoadedWorkspaceBack {...props} />
  </LoadingBoundary>
);

/** The bar's first button on Profile. */
export const ProfileBack = (props: ComponentProps<typeof LoadedProfileBack>) => (
  <LoadingBoundary fallback={<BackInPlace />}>
    <LoadedProfileBack {...props} />
  </LoadingBoundary>
);

/** The same button where there is no bar: a screen that says why the page can't open. */
export const ScreenBack = () => (
  <LoadingBoundary fallback={null}>
    <LoadedScreenBack />
  </LoadingBoundary>
);
