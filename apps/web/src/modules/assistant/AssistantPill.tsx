import { IconSparkles } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useCoreTabVertical } from '~/modules/navigation/coreTabSide';
import { barControl } from '~/modules/navigation/coreTabStyles';

/**
 * The assistant's pill in the top bar, a workspace's button or Profile's link: tinted primary,
 * stronger while its drawer is open or its page is the one shown. On a frame's ground it turns
 * frosted, and solid when open, so its primary text keeps AA contrast on any frame.
 */
export const useAssistantPillClass = () => {
  const vertical = useCoreTabVertical();

  return barControl(
    cn(
      'w-8 border border-primary/20 bg-primary/8 text-primary-text hover:border-primary/35 hover:bg-primary/15',
      'aria-expanded:border-primary/45 aria-expanded:bg-primary/15 aria-[current=page]:border-primary/45 aria-[current=page]:bg-primary/15',
      'group-data-[framed=true]/layout:bg-background/75 group-data-[framed=true]/layout:backdrop-blur-sm group-data-[framed=true]/layout:hover:bg-background/90 group-data-[framed=true]/layout:aria-expanded:bg-background group-data-[framed=true]/layout:aria-[current=page]:bg-background',
      !vertical && 'lg:w-auto lg:px-2.5',
    ),
  );
};

/**
 * The pill's face: the sparkles, and from `lg` up in a bar its name beside them. The word
 * shown is the button's name, so a person who says what they see reaches it.
 */
export const AssistantPillFace = () => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const vertical = useCoreTabVertical();

  return (
    <>
      <IconSparkles className={vertical ? 'size-4' : 'size-4 lg:size-3.5'} />
      {!vertical && (
        <span aria-hidden className="hidden text-xs lg:inline">
          {t('assistant', 'Assistant')}
        </span>
      )}
    </>
  );
};
