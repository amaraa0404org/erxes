import { IconX } from '@tabler/icons-react';
import { Button, Dialog } from 'erxes-ui';
import { type ReactNode, use } from 'react';
import { ReturnFocusContext } from './returnFocus';
import { useSecurityWords } from './useSecurityWords';

/** One job over the page: its name, and what it needs. Its content goes when it closes. */
export const SecurityDialog = ({
  title,
  open,
  keep = false,
  onClose,
  children,
}: {
  title: string;
  open: boolean;
  /** Shows something once: only its own button closes it, not a press beside it. */
  keep?: boolean;
  onClose: () => void;
  children: ReactNode;
}) => {
  const { t } = useSecurityWords();
  const onPage = use(ReturnFocusContext);

  return (
    <Dialog
      open={open}
      disablePointerDismissal={keep}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onOpenChangeComplete={(shown) => {
        // By now a dialog this one led to has taken the focus, if there is one.
        const elsewhere = document.activeElement?.closest('[role$="dialog"][data-open]');

        if (!shown && !elsewhere) onPage?.()?.focus();
      }}
    >
      <Dialog.Content className="max-h-svh max-w-md overflow-y-auto">
        <div className="mb-1 flex items-center justify-between gap-3">
          <Dialog.Title>{title}</Dialog.Title>
          {!keep && (
            <Dialog.Close
              aria-label={t('close')}
              render={<Button variant="ghost" size="icon" className="-mr-1.5" />}
            >
              <IconX />
            </Dialog.Close>
          )}
        </div>
        <ReturnFocusContext value={null}>{children}</ReturnFocusContext>
      </Dialog.Content>
    </Dialog>
  );
};
