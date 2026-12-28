import type { AssistantProvider } from '@erxes/core-contract';
import { lazyNamed, LoadingBoundary } from 'erxes-ui';

const ProviderLogoImage = lazyNamed(() => import('./ProviderLogoImage'), 'ProviderLogoImage');

const SIZES = { sm: 'size-4', md: 'size-5' } as const;

export interface ProviderLogoProps {
  provider?: AssistantProvider | null;
  model?: string | null | undefined;
}

/** The logo of who makes a model. The logos load on first use, in a space already their size. */
export const ProviderLogo = ({
  size = 'sm',
  ...of
}: ProviderLogoProps & { size?: keyof typeof SIZES }) => (
  <span aria-hidden className={`inline-flex shrink-0 ${SIZES[size]}`}>
    <LoadingBoundary>
      <ProviderLogoImage {...of} className={SIZES[size]} />
    </LoadingBoundary>
  </span>
);
