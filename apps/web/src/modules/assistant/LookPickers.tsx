import {
  type AssistantAppearance,
  AssistantAvatarBody,
  AssistantAvatarColor,
  AssistantAvatarExpression,
} from '@erxes/core-contract';
import { cn, IconTip, ToggleGroup } from 'erxes-ui';
import { type ComponentType, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { BloubAvatar } from './AssistantAvatar';
import { COLORS } from './bloub/colors';

interface Choice {
  id: string;
  label: string;
  look: AssistantAppearance;
}

const Picker = ({
  title,
  value,
  choices,
  onPick,
  className,
  item,
}: {
  title: string;
  value: string;
  choices: Choice[];
  onPick: (next: AssistantAppearance) => void;
  className?: string;
  item: ComponentType<{ choice: Choice }>;
}) => {
  const Item = item;

  const heading = useId();

  return (
    <section className="flex flex-col gap-2">
      <h2 id={heading} className="text-sm font-medium">
        {title}
      </h2>
      <ToggleGroup
        aria-labelledby={heading}
        className={className ?? 'flex-wrap justify-start'}
        value={[value]}
        onValueChange={([next]) => {
          const picked = choices.find((choice) => choice.id === next);

          if (picked) onPick(picked.look);
        }}
      >
        {choices.map((choice) => (
          <Item key={choice.id} choice={choice} />
        ))}
      </ToggleGroup>
    </section>
  );
};

const AvatarItem = ({ choice }: { choice: Choice }) => (
  <IconTip label={choice.label}>
    <ToggleGroup.Item value={choice.id} aria-label={choice.label} size="icon" className="size-12">
      <span className="flex">
        <BloubAvatar size={40} animated={false} appearance={choice.look} />
      </span>
    </ToggleGroup.Item>
  </IconTip>
);

const SwatchItem = ({ choice }: { choice: Choice }) => (
  <IconTip label={choice.label}>
    <ToggleGroup.Item value={choice.id} aria-label={choice.label} size="icon" className="size-10">
      <span
        aria-hidden
        className={cn(
          'size-6 rounded-full ring-1 ring-border',
          choice.look.color === 'ink'
            ? 'bg-linear-135 from-foreground from-50% to-background to-50%'
            : 'bg-(--swatch)',
        )}
        style={{ '--swatch': COLORS[choice.look.color] }}
      />
    </ToggleGroup.Item>
  </IconTip>
);

const FaceItem = ({ choice }: { choice: Choice }) => (
  <ToggleGroup.Item value={choice.id} aria-label={choice.label} className="h-auto">
    <span className="flex flex-col items-center gap-1 py-2">
      <BloubAvatar size={56} animated={false} appearance={choice.look} />
      <span aria-hidden className="text-xs">
        {choice.label}
      </span>
    </span>
  </ToggleGroup.Item>
);

/**
 * The assistant's look: a live preview, then its shape, color and resting expression, each a
 * row of drawn choices. The organisation's assistant and the person's own share it.
 */
export const LookPickers = ({
  appearance,
  onPick,
}: {
  appearance: AssistantAppearance;
  onPick: (next: AssistantAppearance) => void;
}) => {
  const { t } = useTranslation('assistant', { keyPrefix: 'appearance' });

  return (
    <>
      <figure className="flex flex-col items-center gap-3 rounded-lg border py-8">
        <BloubAvatar size={128} appearance={appearance} follow label={t('preview', 'Preview')} />
        <figcaption className="text-sm text-muted-foreground">{t('preview', 'Preview')}</figcaption>
      </figure>
      <Picker
        title={t('body', 'Shape')}
        value={appearance.body}
        onPick={onPick}
        choices={AssistantAvatarBody.options.map((id) => ({
          id,
          label: t(`bodies.${id}`),
          look: { ...appearance, body: id },
        }))}
        item={AvatarItem}
      />
      <Picker
        title={t('color', 'Color')}
        value={appearance.color}
        onPick={onPick}
        choices={AssistantAvatarColor.options.map((id) => ({
          id,
          label: t(`colors.${id}`),
          look: { ...appearance, color: id },
        }))}
        item={SwatchItem}
      />
      <Picker
        title={t('expression', 'Resting expression')}
        value={appearance.expression}
        onPick={onPick}
        className="grid grid-cols-4 sm:grid-cols-8"
        choices={AssistantAvatarExpression.options.map((id) => ({
          id,
          label: t(`expressions.${id}`),
          look: { ...appearance, expression: id },
        }))}
        item={FaceItem}
      />
    </>
  );
};
