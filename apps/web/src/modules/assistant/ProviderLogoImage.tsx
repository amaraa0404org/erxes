import { IconSparkles } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { logoUrlOf } from '~/modules/settings/integrations/logos';
import type { ProviderLogoProps } from './ProviderLogo';

/** Who makes a model, by its id: `anthropic/claude-…` through a gateway, `claude-…` directly. */
const FAMILIES: readonly (readonly [logo: string, id: RegExp])[] = [
  ['anthropic', /^(?:~?anthropic\/|claude)/],
  ['openai', /^(?:~?openai\/|(?:chat)?gpt|codex|o\d)/],
  ['google-sign-in', /^(?:~?google\/|gemini|gemma)/],
  ['grok', /^(?:~?x-ai\/|grok)/],
  ['kimi', /^(?:~?moonshot(?:ai)?\/|kimi|moonshot)/],
  ['erxes', /^erxes/],
];

/** What a logo needs on a dark ground: black marks turn white, deep purple gets lighter. */
const ON_DARK: Partial<Record<string, string>> = {
  anthropic: 'dark:invert',
  openai: 'dark:invert',
  grok: 'dark:invert',
  kimi: 'dark:invert',
  'kimi-code': 'dark:invert',
  erxes: 'dark:brightness-175',
};

const logoKeyOf = (provider: string | null | undefined, model: string | null | undefined) => {
  const id = model?.toLowerCase();
  const family = id && FAMILIES.find(([, pattern]) => pattern.test(id))?.[0];

  return [family, provider].find((key) => key && logoUrlOf(key));
};

/** The logo of who makes `model`, else of the `provider` it runs on, else a plain icon. */
export const ProviderLogoImage = ({
  provider,
  model,
  className,
}: ProviderLogoProps & { className: string }) => {
  const key = logoKeyOf(provider, model);

  return key ? (
    <img
      src={logoUrlOf(key)}
      alt=""
      data-logo={key}
      className={cn('shrink-0 object-contain', className, ON_DARK[key])}
    />
  ) : (
    <IconSparkles aria-hidden className={cn('shrink-0 text-muted-foreground', className)} />
  );
};
