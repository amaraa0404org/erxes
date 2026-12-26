import type { FoundPerson } from '@erxes/core-contract';
import { messageOf, orpc } from '@erxes/core-contract/client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { PersonOption } from 'erxes-ui';
import type { TFunction } from 'i18next';
import { type ClipboardEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDebounce } from 'use-debounce';
import { z } from 'zod';
import { useWorkspaces } from '~/modules/workspaces/workspaces';

const EmailAddress = z.email();
const SEPARATORS = /[\s,;]+/;

const isEmail = (text: string) => EmailAddress.safeParse(text).success;

const emailInvitee = (email: string): PersonOption => ({ id: email, name: email, isEmail: true });

const has = (people: PersonOption[], id: string) => people.some((person) => person.id === id);

const TAKEN = {
  active: 'invite.on-team',
  invited: 'invite.invited',
  disabled: 'invite.declined',
} as const;

/** Someone found, and whether they can still be invited. */
const personInvitee = (person: FoundPerson, t: TFunction): PersonOption => ({
  id: person.id,
  name: person.fullName ?? `@${person.username}`,
  detail: person.fullName ? `@${person.username}` : undefined,
  avatarUrl: person.avatarUrl,
  taken: person.status ? t(TAKEN[person.status]) : undefined,
});

const usernameIn = (text: string) => text.replace(/^@/, '');

/** People on this server the text finds; nobody on a server without accounts. */
const useFoundPeople = (typed: string) => {
  const personal = useWorkspaces()?.personal === true;
  const [query] = useDebounce(typed, 200);
  const enabled = personal && usernameIn(query).length >= 2;

  const found = useQuery(
    orpc.people.search.queryOptions({
      input: { query },
      enabled,
      staleTime: 30_000,
      retry: false,
      placeholderData: keepPreviousData,
    }),
  );

  const settled = !found.isFetching && query === typed;
  const people = enabled ? (found.data?.data ?? []) : [];

  return {
    personal,
    // While the next answer loads, only those of the last one the text still names.
    people: settled
      ? people
      : people.filter(({ username }) => username.startsWith(usernameIn(typed))),
    loading: personal && usernameIn(typed).length >= 2 && !settled,
    searched: enabled && settled && found.isSuccess,
    error: enabled && found.error ? messageOf(found.error) : '',
  };
};

/**
 * Whom to invite: people picked by their username or email, emails typed or pasted, and the text
 * still being typed.
 */
export const useInvitees = () => {
  const { t } = useTranslation('common');
  const [invitees, setInvitees] = useState<PersonOption[]>([]);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const typed = text.trim().toLowerCase();
  const found = useFoundPeople(typed);
  const people = found.people.map((person) => personInvitee(person, t));

  // An address that finds its person is theirs; until then, and when nobody has it, it is itself.
  const options = [
    ...people.filter(({ id }) => !has(invitees, id)),
    ...(isEmail(typed) && !(found.searched && people.length) && !has(invitees, typed)
      ? [emailInvitee(typed)]
      : []),
  ];

  /** Whom a word means: the person found by it, or the email it is. */
  const inviteeOf = (word: string) => {
    const [exact] = people.filter(
      ({ name, detail }) =>
        (word === typed && isEmail(word) && found.searched) ||
        [name, detail].includes(`@${usernameIn(word)}`),
    );

    return exact ?? (isEmail(word) ? emailInvitee(word) : null);
  };

  /** Turns the text into chips; words that are nobody to invite stay. All when none did. */
  const add = (value: string): PersonOption[] | null => {
    const words = [...new Set(value.toLowerCase().split(SEPARATORS).filter(Boolean))].map(
      (word) => ({ word, invitee: inviteeOf(word) }),
    );

    const wrong = words.filter(({ invitee }) => !invitee || invitee.taken);

    const fresh = words.flatMap(({ invitee }) =>
      invitee && !invitee.taken && !has(invitees, invitee.id) ? [invitee] : [],
    );

    const all = [...invitees, ...fresh];
    const unknown = found.personal ? t('invite.unknown') : t('invite.invalid');

    setInvitees(all);
    setText(wrong.map(({ word }) => word).join(' '));

    if (wrong.length) setProblem(wrong[0]?.invitee?.taken ?? unknown);
    else setProblem(words.length && !fresh.length ? t('invite.added') : '');

    return wrong.length ? null : all;
  };

  return {
    invitees,
    empty: !invitees.length && !typed,
    /** Everyone to invite, the email still in the field too; null while the text is nobody. */
    collect: () => add(text),
    remove: (gone: PersonOption[]) =>
      setInvitees((current) => current.filter(({ id }) => !has(gone, id))),
    /** What the field shows and does. */
    field: {
      value: invitees,
      onChange: setInvitees,
      options,
      text,
      onTextChange: (value: string) => {
        setProblem('');

        // A phone's keyboard sends no key for a comma or a space, only the text.
        if (SEPARATORS.test(value.trimStart()) && value.includes('@', 1)) add(value);
        else setText(value.trimStart());
      },
      onEnter: () => {
        if (!typed) return false;

        add(text);

        return true;
      },
      onPaste: (event: ClipboardEvent<HTMLInputElement>) => {
        const pasted = event.clipboardData.getData('text');

        if (!SEPARATORS.test(pasted.trim())) return;

        event.preventDefault();
        add(`${text} ${pasted}`);
      },
      onBlur: () => {
        if (isEmail(typed)) add(text);
      },
      loading: found.loading,
      emptyText: found.searched ? t('invite.nobody') : undefined,
      error: problem || found.error || undefined,
      placeholder: found.personal ? t('invite.person') : t('invite.placeholder'),
    },
  };
};

export type Invitees = ReturnType<typeof useInvitees>;
