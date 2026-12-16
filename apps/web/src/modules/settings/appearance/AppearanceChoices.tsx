import {
  type Appearance,
  AppearanceFrameColor,
  AppearanceLayout,
  AppearanceNavPosition,
} from '@erxes/core-contract/authAppearance';
import { IconCalendarEvent } from '@tabler/icons-react';
import { cn, ToggleGroup } from 'erxes-ui';
import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FRAME_COLORS,
  frameFillVars,
  resolveFrameStyle,
  seasonOf,
} from '~/modules/appearance/frames';
import { useNarrowScreen } from '~/modules/appearance/useAppearance';
import { LayoutPreview } from './LayoutPreview';
import { MotionSwitch } from './MotionSwitch';

type Layout = Appearance['layout'];

type FrameColor = Appearance['frameColor'];

type Edge = Appearance['navPosition'];

/** The appearance being edited and how a change saves: the member's, or the person's own. */
export interface AppearanceEditor {
  appearance: Appearance;
  setAppearance: (change: Partial<Appearance>) => void;
}

const COLORS = AppearanceFrameColor.options.filter((color) => color in FRAME_COLORS);
const THEMES = AppearanceFrameColor.options.filter((color) => !(color in FRAME_COLORS));

/** The edge each position names, for the layout that has one. */
const EDGES: Record<Exclude<Layout, 'default'>, Record<Edge, string>> = {
  notch: { start: 'top', end: 'bottom' },
  sidebar: { start: 'left', end: 'right' },
};

/** A swatch follows the light or dark theme like the frame, unless a theme draws its own. */
const Swatch = ({ color }: { color: FrameColor }) => {
  const { light, dark, swatch } = resolveFrameStyle(color);
  const cssVariables = frameFillVars({ light: swatch ?? light, dark: swatch ?? dark });

  return (
    <span
      aria-hidden
      className="frame-fill flex size-4 items-center justify-center rounded-full border border-foreground/10"
      style={cssVariables}
    >
      {color === 'seasonal' && <IconCalendarEvent className="size-3" />}
    </span>
  );
};

/** A titled block of choices; its heading labels them (`labelledBy`). */
export const Section = ({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: (labelledBy: string) => ReactNode;
}) => {
  const heading = useId();

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 id={heading} className="text-sm font-medium">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children(heading)}
    </section>
  );
};

const FrameChoices = ({
  editor,
  colors,
  label,
}: {
  editor: AppearanceEditor;
  colors: FrameColor[];
  label: string;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'appearance' });
  const { appearance, setAppearance } = editor;

  return (
    <ToggleGroup
      aria-label={label}
      variant="chip"
      className="flex-wrap justify-start"
      disabled={appearance.layout === 'default'}
      value={[appearance.frameColor]}
      onValueChange={([frameColor]) => {
        if (frameColor) setAppearance({ frameColor });
      }}
    >
      {colors.map((color) => (
        <ToggleGroup.Item key={color} value={color}>
          <Swatch color={color} />
          {t(`frames.${color}`)}
          {/* Seasonal names the theme it shows today, so the pick isn't a guess. */}
          {color === 'seasonal' && (
            <span className="text-muted-foreground">· {t(`frames.${seasonOf()}`)}</span>
          )}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup>
  );
};

const LayoutChoices = ({
  editor,
  labelledBy,
}: {
  editor: AppearanceEditor;
  labelledBy: string;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'appearance' });
  const { appearance, setAppearance } = editor;
  const narrow = useNarrowScreen();

  return (
    <>
      {/* Cards, as in the main branch: a preview of each layout, the picked one outlined. */}
      <fieldset aria-labelledby={labelledBy} className="grid min-w-0 grid-cols-3 gap-3">
        {AppearanceLayout.options.map((option) => {
          const picked = appearance.layout === option;

          return (
            <button
              key={option}
              type="button"
              aria-pressed={picked}
              onClick={() => picked || setAppearance({ layout: option })}
              className={cn(
                'flex flex-col gap-2 rounded-lg border p-2 text-sm text-muted-foreground transition-colors hover:bg-accent/50',
                picked && 'border-primary font-medium text-foreground ring-1 ring-primary',
              )}
            >
              <LayoutPreview layout={option} appearance={appearance} />
              {t(`layouts.${option}`)}
            </button>
          );
        })}
      </fieldset>
      {narrow && appearance.layout !== 'default' && (
        <p className="text-sm text-muted-foreground">
          {t(
            'layout-narrow',
            'This window is narrow, so the app shows Default here. Your choice returns on a wider screen.',
          )}
        </p>
      )}
    </>
  );
};

const PositionChoices = ({
  editor,
  labelledBy,
  layout,
}: {
  editor: AppearanceEditor;
  labelledBy: string;
  layout: Exclude<Layout, 'default'>;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'appearance' });
  const { appearance, setAppearance } = editor;

  return (
    <ToggleGroup
      aria-labelledby={labelledBy}
      variant="chip"
      className="justify-start"
      value={[appearance.navPosition]}
      onValueChange={([navPosition]) => {
        if (navPosition) setAppearance({ navPosition });
      }}
    >
      {AppearanceNavPosition.options.map((position) => (
        <ToggleGroup.Item key={position} value={position}>
          {t(`edges.${EDGES[layout][position]}`)}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup>
  );
};

/** Where the app tabs sit, on which edge, and the frame around the app, with its motion. */
export const FrameSections = ({ editor }: { editor: AppearanceEditor }) => {
  const { t } = useTranslation('settings', { keyPrefix: 'appearance' });
  const { layout } = editor.appearance;

  return (
    <>
      <Section
        title={t('layout', 'Layout')}
        description={t(
          'layout-description',
          'Where the app tabs sit. Saved to your account, so it follows you to every device.',
        )}
      >
        {(labelledBy) => <LayoutChoices editor={editor} labelledBy={labelledBy} />}
      </Section>
      {layout !== 'default' && (
        <Section
          title={t('position', 'Position')}
          description={t('position-description', 'Which edge of the frame the app tabs sit on.')}
        >
          {(labelledBy) => (
            <PositionChoices editor={editor} labelledBy={labelledBy} layout={layout} />
          )}
        </Section>
      )}
      <Section
        title={t('frame', 'Frame color')}
        description={
          layout === 'default'
            ? t('frame-unused', 'Used by the Notch and Sidebar layouts.')
            : t('frame-description', 'The color around the app.')
        }
      >
        {(labelledBy) => (
          <fieldset aria-labelledby={labelledBy} className="flex min-w-0 flex-col gap-3">
            <FrameChoices editor={editor} colors={COLORS} label={t('frame', 'Frame color')} />
            <p className="text-sm text-muted-foreground">
              {t(
                'themes-description',
                'Animated themes. Seasonal switches to New Year and March 8 on their dates.',
              )}
            </p>
            <FrameChoices editor={editor} colors={THEMES} label={t('themes', 'Animated themes')} />
            <MotionSwitch editor={editor} />
          </fieldset>
        )}
      </Section>
    </>
  );
};
