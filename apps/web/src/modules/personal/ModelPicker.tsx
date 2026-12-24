import { IconCheck, IconSelector } from '@tabler/icons-react';
import { Button, Command, Popover } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePersonalSave } from './personalSave';

interface Model {
  id: string;
  name: string;
}

/** Searchable model list inside the picker popover, including a free-text fallback. */
const ModelList = ({
  models,
  current,
  search,
  onSearch,
  onPick,
}: {
  models: Model[];
  current: string;
  search: string;
  onSearch: (next: string) => void;
  onPick: (id: string) => void;
}) => {
  const { t } = useTranslation('personal');
  const typed = search.trim();
  const listed = models.some(({ id }) => id === typed);

  return (
    <Command>
      <Command.Input
        value={search}
        onValueChange={onSearch}
        placeholder={t('modelSearch')}
        aria-label={t('modelSearch')}
      />
      <Command.List className="max-h-popup">
        <Command.Empty>{t('modelNone')}</Command.Empty>
        <Command.Group>
          {models.map((model) => (
            <Command.Item
              key={model.id}
              value={model.id}
              keywords={[model.name]}
              onSelect={() => onPick(model.id)}
            >
              <span className="grid min-w-0 flex-1">
                <span className="truncate">{model.name}</span>
                {model.name !== model.id && (
                  <span className="truncate text-xs text-muted-foreground">{model.id}</span>
                )}
              </span>
              {model.id === current && <IconCheck aria-hidden className="size-4" />}
            </Command.Item>
          ))}
        </Command.Group>
        {typed && !listed && (
          <Command.Group heading={t('modelOther')}>
            <Command.Item value={`custom:${typed}`} onSelect={() => onPick(typed)}>
              {t('modelUse', { model: typed })}
            </Command.Item>
          </Command.Group>
        )}
      </Command.List>
    </Command>
  );
};

/**
 * The model the person's assistant uses with `provider`: a search over the models erxes knows
 * for it, the picked one checked. A model the list doesn't have yet can be typed in. Picking
 * one saves it at once and makes the provider the default.
 */
export const ModelPicker = ({
  provider,
  models,
  current,
}: {
  provider: string;
  models: Model[];
  /** The model in use with this provider, or the provider's default. */
  current: string;
}) => {
  const { t } = useTranslation('personal');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const save = usePersonalSave();
  const labelId = useId();
  const valueId = useId();
  const name = models.find(({ id }) => id === current)?.name ?? current;

  const pick = (assistantModel: string) => {
    save.mutate({ assistantProvider: provider, assistantModel });
    setOpen(false);
    setSearch('');
  };

  return (
    <div className="grid gap-1.5">
      <span id={labelId} className="text-sm font-medium">
        {t('model')}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          disabled={save.isPending}
          aria-labelledby={`${labelId} ${valueId}`}
          render={<Button variant="outline" className="w-full justify-between sm:w-80" />}
        >
          <span id={valueId} className="truncate">
            {name}
          </span>
          <IconSelector aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </Popover.Trigger>
        <Popover.Content variant="flush" align="start" className="w-80">
          <ModelList
            models={models}
            current={current}
            search={search}
            onSearch={setSearch}
            onPick={pick}
          />
        </Popover.Content>
      </Popover>
    </div>
  );
};
