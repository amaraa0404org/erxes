import { ScrollArea } from 'erxes-ui';
import { SecurityPanel } from './SecurityPanel';

/** Settings › Password & security, on a server whose members have no account of their own. */
export const MemberSecurityPage = () => (
  <ScrollArea className="flex-1">
    <div className="mx-auto w-full max-w-3xl p-6">
      <SecurityPanel owner="auth" />
    </div>
  </ScrollArea>
);
