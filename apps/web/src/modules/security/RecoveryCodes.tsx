import { messageOf } from '@erxes/core-contract/client';
import { IconCheck, IconCopy, IconDownload } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, useToast } from 'erxes-ui';
import { saveFile } from '~/lib/files';
import { useSecurityWords } from './useSecurityWords';

/** The codes, shown this once: to copy or keep as a file. */
export const RecoveryCodes = ({ codes, onClose }: { codes: string[]; onClose: () => void }) => {
  const { t } = useSecurityWords();
  const { toast } = useToast();
  const text = `${codes.join('\n')}\n`;

  const copy = useMutation({
    mutationFn: () => navigator.clipboard.writeText(text),
    onError: (error) => toast({ variant: 'destructive', title: messageOf(error) }),
    gcTime: 0,
  });

  return (
    <div className="grid gap-5">
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg border bg-muted/40 p-4 font-mono text-sm">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => copy.mutate()}>
          {copy.isSuccess ? <IconCheck /> : <IconCopy />}
          {copy.isSuccess ? t('copied') : t('copy')}
        </Button>
        <Button
          variant="outline"
          onClick={() =>
            saveFile(new Blob([text], { type: 'text/plain' }), 'erxes-recovery-codes.txt')
          }
        >
          <IconDownload />
          {t('download')}
        </Button>
        <Button className="ml-auto" onClick={onClose}>
          {t('done')}
        </Button>
      </div>
    </div>
  );
};
