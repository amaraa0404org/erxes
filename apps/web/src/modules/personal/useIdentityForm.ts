import type { PersonalIdentity } from '@erxes/core-contract';
import { localTimeZone } from 'erxes-ui';
import { useState } from 'react';
import { initialLinkValues, linksChanged, linksPatch } from './ProfileLinksFields';
import { useUsername } from './useUsername';

/** The person's own details as the profile edits them, and what saving them sends. */
export const useIdentityForm = (person: PersonalIdentity) => {
  const initial = {
    name: person.fullName ?? '',
    username: person.username ?? '',
    // Nobody chose one yet: the browser's, there to change.
    zone: person.timezone ?? localTimeZone() ?? '',
    phone: person.phone ?? '',
    bio: person.description ?? '',
    links: initialLinkValues(person.links),
  };

  const [name, setName] = useState(initial.name);
  const [username, setUsername] = useState(initial.username);
  const usernameCheck = useUsername(username, person.username);
  const [zone, setZone] = useState(initial.zone);
  const [phone, setPhone] = useState(initial.phone);
  const [bio, setBio] = useState(initial.bio);
  const [links, setLinks] = useState(initial.links);

  const trimmedName = name.trim();

  const dirty =
    trimmedName !== initial.name.trim() ||
    (usernameCheck.username ?? username) !== initial.username ||
    zone !== initial.zone ||
    phone.trim() !== initial.phone.trim() ||
    bio.trim() !== initial.bio.trim() ||
    linksChanged(links, initial.links);

  const reset = () => {
    setName(initial.name);
    setUsername(initial.username);
    setZone(initial.zone);
    setPhone(initial.phone);
    setBio(initial.bio);
    setLinks(initial.links);
  };

  const payload = () => ({
    fullName: trimmedName,
    username: usernameCheck.username ?? undefined,
    timezone: zone || null,
    phone: phone.trim() || null,
    description: bio.trim() || null,
    links: linksPatch(links, initial.links),
  });

  return {
    name,
    username,
    usernameCheck,
    zone,
    phone,
    bio,
    links,
    dirty,
    canSave: Boolean(trimmedName) && !usernameCheck.error,
    setName,
    setUsername,
    setZone,
    setPhone,
    setBio,
    setLinks,
    reset,
    payload,
  };
};

export type IdentityFormState = ReturnType<typeof useIdentityForm>;
