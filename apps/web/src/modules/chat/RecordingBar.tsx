import { IconArrowUp, IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clock } from './clock';
import type { Recorder } from './VoiceRecorder';

/** In the composer's place while recording: how long it has run, throw it away or send it. */
export const RecordingBar = ({ recorder }: { recorder: Recorder }) => {
  const { t } = useTranslation('chat');
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setSeconds((passed) => passed + 1), 1000);

    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex h-14 items-center gap-3 px-3">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('discard-voice', 'Throw the recording away')}
        onClick={recorder.drop}
      >
        <IconTrash />
      </Button>
      <span className="size-2.5 shrink-0 rounded-full bg-destructive motion-safe:animate-pulse" />
      <span role="timer" className="text-sm font-medium text-foreground tabular-nums">
        {clock(seconds)}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
        {t('recording', 'Recording…')}
      </span>
      <Button
        type="button"
        size="icon"
        aria-label={t('send-voice', 'Send the voice message')}
        onClick={() => void recorder.finish()}
      >
        <IconArrowUp />
      </Button>
    </div>
  );
};
