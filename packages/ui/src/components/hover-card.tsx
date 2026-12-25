import { PreviewCard as PreviewCardPrimitive } from '@base-ui/react/preview-card';
import { popupMotion } from '../lib/surfaces';
import { cn } from '../lib/utils';

/** Opens after 700ms, the delay Radix's hover card had. */
const HoverCardTrigger = ({ delay = 700, ...props }: PreviewCardPrimitive.Trigger.Props) => (
  <PreviewCardPrimitive.Trigger delay={delay} {...props} />
);

const HoverCardContent = ({
  className,
  side = 'bottom',
  sideOffset = 4,
  align = 'center',
  alignOffset = 0,
  ...props
}: PreviewCardPrimitive.Popup.Props &
  Pick<PreviewCardPrimitive.Positioner.Props, 'side' | 'sideOffset' | 'align' | 'alignOffset'>) => (
  <PreviewCardPrimitive.Portal>
    <PreviewCardPrimitive.Positioner
      className="isolate z-50"
      side={side}
      sideOffset={sideOffset}
      align={align}
      alignOffset={alignOffset}
      collisionPadding={0}
    >
      <PreviewCardPrimitive.Popup
        className={cn(
          'w-64 rounded-lg bg-background p-4 text-foreground shadow-lg outline-hidden',
          popupMotion,
          className,
        )}
        {...props}
      />
    </PreviewCardPrimitive.Positioner>
  </PreviewCardPrimitive.Portal>
);

/** A preview card that opens when the pointer rests on a link, after 700ms. */
export const HoverCard = Object.assign(PreviewCardPrimitive.Root, {
  Trigger: HoverCardTrigger,
  Content: HoverCardContent,
});
