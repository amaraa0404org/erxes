import type { AssistantAppearance } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';

import { lazyNamed, LoadingBoundary } from 'erxes-ui';
import { useWorkspaces } from '~/modules/workspaces/workspaces';
import type { BloubAvatarProps } from './bloub/BloubAvatar';

export const BloubAvatar = lazyNamed(() => import('./bloub/BloubAvatar'), 'BloubAvatar');

const DEFAULT_APPEARANCE: AssistantAppearance = {
  body: 'circle',
  color: 'ink',
  expression: 'neutral',
};

export const appearanceQuery = () =>
  orpc.assistant.appearance.queryOptions({ staleTime: Number.POSITIVE_INFINITY });

const useAppearance = (): AssistantAppearance => {
  const personal = useWorkspaces()?.personal === true;
  const org = useQuery({ ...appearanceQuery(), enabled: !personal });

  const profile = useQuery(
    orpc.personal.get.queryOptions({ enabled: personal, retry: false, staleTime: 60000 }),
  );

  if (personal && profile.data) {
    return {
      body: profile.data.assistantBody,
      color: profile.data.assistantColor,
      expression: profile.data.assistantExpression,
    };
  }

  return org.data ?? DEFAULT_APPEARANCE;
};

/** The avatar, holding its place while its code loads, so nothing around it moves. */
export const SteadyBloub = (props: BloubAvatarProps) => (
  <LoadingBoundary
    fallback={
      <span
        aria-hidden
        className="inline-block size-(--avatar-size) shrink-0"
        style={{ '--avatar-size': `${props.size}px` }}
      />
    }
  >
    <BloubAvatar {...props} />
  </LoadingBoundary>
);

export const AssistantAvatar = ({
  appearance,
  ...props
}: Omit<BloubAvatarProps, 'appearance'> & { appearance?: AssistantAppearance }) => {
  const mine = useAppearance();

  return <SteadyBloub appearance={appearance ?? mine} {...props} />;
};
