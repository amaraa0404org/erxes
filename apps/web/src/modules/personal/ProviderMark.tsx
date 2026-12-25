import type { orpc } from '@erxes/core-contract/client';
import { IconPlug } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { logoUrlOf } from '~/modules/settings/integrations/logos';

export type Vault = Awaited<ReturnType<typeof orpc.personal.vault.call>>;

export type Provider = Vault['providers'][number];

/** The provider's logo as an app's icon; a plug for an MCP server, an initial for the rest. */
export const ProviderMark = ({ provider }: { provider: Provider }) => {
  const url = logoUrlOf(provider.key);

  return (
    <span
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-xl shadow-2xs ring-1 ring-border/80',
        url ? 'bg-white' : 'bg-muted',
      )}
    >
      {url ? (
        <img src={url} alt="" className="size-6 object-contain" />
      ) : provider.key === 'mcp' ? (
        <IconPlug aria-hidden className="size-5 text-muted-foreground" />
      ) : (
        <span aria-hidden className="text-sm font-semibold">
          {provider.name.charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
};
