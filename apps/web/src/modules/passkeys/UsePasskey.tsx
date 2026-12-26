import { IconFingerprint, IconKey } from '@tabler/icons-react';
import { useOnlySecurityKeys } from './passkeys';

/** What a button that asks for a passkey says: what this browser will ask the person for. */
export const UsePasskey = ({ passkey, securityKey }: { passkey: string; securityKey: string }) =>
  useOnlySecurityKeys() ? (
    <>
      <IconKey />
      {securityKey}
    </>
  ) : (
    <>
      <IconFingerprint />
      {passkey}
    </>
  );
