import { Combobox } from '@base-ui/react/combobox';
import { IconMail, IconX } from '@tabler/icons-react';
import { type ClipboardEventHandler, type RefObject, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { popupMotion } from 'erxes-ui/lib/surfaces';
import { cn } from 'erxes-ui/lib/utils';
import { readImage } from 'erxes-ui/utils/core';
import { Avatar } from './avatar';
import { Badge } from './badge';
import { Spinner } from './spinner';
import { TextOverflowTooltip } from './text-overflow';

/** Someone a `PeopleInput` offers or has picked: a person, or an email. */
export interface PersonOption {
  id: string;
  /** Their name; an email's address. */
  name: string;
  /** What tells them from a namesake, under the name: their username. */
  detail?: string;
  avatarUrl?: string | null;
  /** An address nobody was found by: a letter stands for the picture. */
  isEmail?: boolean;
  /** Why they can't be picked, such as "On the team". */
  taken?: string;
}

export interface PeopleInputProps {
  value: PersonOption[];
  onChange: (people: PersonOption[]) => void;
  /** Who the text finds now, the picked ones left out. */
  options: PersonOption[];
  text: string;
  onTextChange: (text: string) => void;
  /** Enter with nobody to pick: the text itself. False leaves the key to the form. */
  onEnter?: () => boolean;
  onPaste?: ClipboardEventHandler<HTMLInputElement>;
  onBlur?: () => void;
  /** People are being looked up. */
  loading?: boolean;
  /** Shown when the text finds nobody. */
  emptyText?: string;
  /** What is wrong with the text, under the field. */
  error?: string;
  placeholder?: string;
  'aria-label': string;
}

const PersonAvatar = ({ person, size }: { person: PersonOption; size: 'lg' | 'xl' }) => (
  <Avatar size={size}>
    <Avatar.Image src={person.isEmail ? undefined : readImage(person.avatarUrl)} />
    <Avatar.Fallback>
      {person.isEmail ? <IconMail className="size-1/2" /> : person.name.charAt(0)}
    </Avatar.Fallback>
  </Avatar>
);

const PersonChip = ({ person }: { person: PersonOption }) => {
  const { t } = useTranslation('ui', { keyPrefix: 'multiselect' });

  return (
    <Combobox.Chip
      aria-label={person.name}
      className="flex h-7 max-w-full min-w-0 animate-in items-center gap-1.5 rounded-full bg-accent pr-1 pl-0.5 text-xs font-medium text-foreground outline-hidden duration-150 fade-in-0 zoom-in-95 focus-visible:shadow-focus motion-reduce:animate-none"
    >
      <PersonAvatar person={person} size="lg" />
      <TextOverflowTooltip value={person.name} />
      <Combobox.ChipRemove
        aria-label={t('remove', 'Remove {{name}}', { name: person.name })}
        className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
      >
        <IconX aria-hidden className="size-3" />
      </Combobox.ChipRemove>
    </Combobox.Chip>
  );
};

const PersonRow = ({ person }: { person: PersonOption }) => (
  <Combobox.Item
    value={person}
    disabled={person.taken !== undefined}
    className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm outline-hidden select-none data-disabled:cursor-default data-highlighted:bg-accent"
  >
    <span className={cn('contents', person.taken && '*:opacity-50')}>
      <PersonAvatar person={person} size="xl" />
      <span className="grid min-w-0 flex-1 leading-tight">
        <span className="truncate font-medium">{person.name}</span>
        {person.detail && (
          <span className="truncate text-xs text-muted-foreground">{person.detail}</span>
        )}
      </span>
    </span>
    {person.taken && <Badge variant="secondary">{person.taken}</Badge>}
  </Combobox.Item>
);

/** Who was found, under the field and as wide as it. */
const PeoplePopup = ({
  fieldRef,
  emptyText,
}: {
  fieldRef: RefObject<HTMLDivElement | null>;
  emptyText?: string;
}) => (
  <Combobox.Portal>
    <Combobox.Positioner anchor={fieldRef} sideOffset={6} className="isolate z-50">
      <Combobox.Popup
        className={cn(
          'w-(--anchor-width) overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg outline-hidden',
          popupMotion,
        )}
      >
        <Combobox.Empty className="px-3 py-4 text-center text-sm text-muted-foreground empty:hidden">
          {emptyText}
        </Combobox.Empty>
        <Combobox.List className="max-h-72 overflow-y-auto overscroll-contain p-1 empty:hidden">
          {(person: PersonOption) => <PersonRow key={person.id} person={person} />}
        </Combobox.List>
      </Combobox.Popup>
    </Combobox.Positioner>
  </Combobox.Portal>
);

/** The picked people and the text being typed, in one box. */
const PeopleField = ({
  fieldRef,
  errorId,
  picking,
  shown,
  value,
  onEnter,
  onPaste,
  onBlur,
  loading,
  error,
  placeholder,
  'aria-label': label,
}: Omit<PeopleInputProps, 'onChange' | 'options' | 'text' | 'onTextChange' | 'emptyText'> & {
  fieldRef: RefObject<HTMLDivElement | null>;
  errorId: string;
  /** The list is open. */
  shown: boolean;
  /** It has someone to pick, so Enter is the list's. */
  picking: boolean;
}) => (
  <Combobox.Chips
    ref={fieldRef}
    data-invalid={error ? '' : undefined}
    className="flex min-h-10 w-full cursor-text flex-wrap items-center gap-1.5 rounded-md bg-background p-1.5 shadow-xs transition duration-150 ease-out-quad focus-within:shadow-focus data-invalid:shadow-destructive data-invalid:focus-within:shadow-focus-destructive"
  >
    {value.map((person) => (
      <PersonChip key={person.id} person={person} />
    ))}
    <Combobox.Input
      aria-label={label}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
      autoCapitalize="none"
      autoComplete="off"
      inputMode="email"
      spellCheck={false}
      placeholder={value.length ? undefined : placeholder}
      className="h-7 min-w-32 flex-1 bg-transparent px-1.5 text-sm outline-hidden placeholder:text-accent-foreground"
      onPaste={onPaste}
      onBlur={onBlur}
      onKeyDown={(event) => {
        // With the list shut, Escape is the dialog's, not a way to drop everyone picked.
        if (event.key === 'Escape' && !shown) event.preventBaseUIHandler();

        if (event.key === 'Enter' && !picking && onEnter?.()) {
          event.preventDefault();
          event.preventBaseUIHandler();
        }
      }}
    />
    {loading && <Spinner containerClassName="w-auto flex-none pr-1.5" />}
  </Combobox.Chips>
);

/**
 * Picks people in one field: rows to choose from as you type, and the picked ones as chips.
 * The caller looks people up and gives `options`; it may turn the text itself into someone, such
 * as an email. Arrow keys and Enter pick, Backspace takes the last one off.
 */
export const PeopleInput = ({
  value,
  onChange,
  options,
  text,
  onTextChange,
  loading,
  emptyText,
  error,
  ...field
}: PeopleInputProps) => {
  const fieldRef = useRef<HTMLDivElement>(null);
  const errorId = useId();
  const [open, setOpen] = useState(false);
  const shown = open && text.trim() !== '' && (options.length > 0 || Boolean(emptyText));

  return (
    <div className="grid gap-1.5">
      <Combobox.Root
        multiple
        // The first one is ready for Enter.
        autoHighlight
        // The caller has filtered them already.
        filter={null}
        items={options}
        value={value}
        onValueChange={(people: PersonOption[]) => {
          onChange(people);

          if (people.length > value.length) onTextChange('');
        }}
        inputValue={text}
        // Closing the list or Escape would clear the text: only typing changes it.
        onInputValueChange={(next, { reason }) => {
          if (reason === 'input-change') onTextChange(next);
        }}
        open={shown}
        onOpenChange={setOpen}
        itemToStringLabel={(person: PersonOption) => person.name}
        isItemEqualToValue={(person: PersonOption, picked: PersonOption) => person.id === picked.id}
      >
        <PeopleField
          {...field}
          fieldRef={fieldRef}
          errorId={errorId}
          shown={shown}
          picking={shown && options.some((person) => person.taken === undefined)}
          value={value}
          loading={loading}
          error={error}
        />
        <PeoplePopup fieldRef={fieldRef} emptyText={loading ? undefined : emptyText} />
      </Combobox.Root>
      {error && (
        <p id={errorId} className="text-xs text-destructive-text">
          {error}
        </p>
      )}
    </div>
  );
};
