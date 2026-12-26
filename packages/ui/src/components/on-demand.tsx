import {
  lazy,
  Suspense,
  use,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from 'react';
import type { IMaskInput } from 'react-imask';
import { findFirstField } from 'erxes-ui/hooks/use-focus-first-field';
import { cn } from 'erxes-ui/lib/utils';
import type * as CalendarModule from './calendar';
import type { CalendarProps } from './calendar';
import type { OtpInputProps } from './otp-input';
import type * as ResizableModule from './resizable';
import type * as SliderModule from './slider';
import type { SliderProps } from './slider';

// erxes-ui is one shared chunk that every route loads. Components here are fetched the first
// time one renders, because the library behind each serves only that component: Base UI's
// Combobox (37 kB minified) for the multi-select and the people field, its Slider (17 kB) for the
// slider, react-resizable-panels for Resizable, its OTP field (8 kB gzipped) for the code boxes,
// imask for masked inputs, and react-day-picker (21 kB gzipped) for the calendar.

/**
 * A component whose code loads the first time one renders, showing nothing until then: for
 * parts only some pages use (a plugin's record pickers, its report page).
 */
export const onDemand = <P extends object>(load: () => Promise<ComponentType<P>>) => {
  const Loaded = lazy(async () => ({ default: await load() }));

  return (props: P) => (
    <Suspense fallback={null}>
      <Loaded {...props} />
    </Suspense>
  );
};

type MaskInputProps = ComponentProps<typeof IMaskInput>;

const LoadedMaskInput: LazyExoticComponent<ComponentType<MaskInputProps>> = lazy(async () => ({
  default: (await import('react-imask')).IMaskInput,
}));

/**
 * imask's input (numbers with separators, hex colours). Until its code loads, a read-only input
 * with the same value, classes, name and label holds its place, so a form row's label still
 * names it.
 */
export const MaskInput = (props: MaskInputProps) => (
  <Suspense
    fallback={
      <input
        readOnly
        id={props.id}
        name={props.name}
        aria-label={props['aria-label']}
        aria-labelledby={props['aria-labelledby']}
        aria-describedby={props['aria-describedby']}
        aria-invalid={props['aria-invalid']}
        aria-required={props['aria-required']}
        disabled={props.disabled}
        placeholder={props.placeholder}
        className={props.className}
        value={props.value ?? ''}
      />
    }
  >
    <LoadedMaskInput {...props} />
  </Suspense>
);

const Selector = lazy(async () => ({ default: (await import('./multiselect')).MultipleSelector }));

/**
 * Picks several options from a list, shown as removable badges.
 * Picked options leave the list. The code loads the first time one renders.
 */
export const MultipleSelector = (props: ComponentProps<typeof Selector>) => (
  <Suspense fallback={<div className={cn('min-h-7 w-full rounded shadow-xs', props.className)} />}>
    <Selector {...props} />
  </Suspense>
);

/** The field that loaded: it says so once its boxes are on the page, before they are painted. */
const LoadedField = ({ onLoaded, children }: { onLoaded: () => void; children: ReactNode }) => {
  useLayoutEffect(onLoaded, [onLoaded]);

  return children;
};

/**
 * A field whose code loads: until then, a read-only one of the same size holds the cursor for it.
 * The cursor moves over before that one goes, as a dialog takes a cursor that is left nowhere.
 */
const LoadingField = ({
  label,
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) => {
  const [loaded, setLoaded] = useState(false);
  const holding = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);

  const handOver = useCallback(() => {
    if (holding.current && holding.current === document.activeElement) {
      findFirstField(field.current)?.focus({ preventScroll: true });
    }

    setLoaded(true);
  }, []);

  return (
    <>
      <div ref={field} className="contents">
        <Suspense fallback={null}>
          <LoadedField onLoaded={handOver}>{children}</LoadedField>
        </Suspense>
      </div>
      {!loaded && (
        <input
          ref={holding}
          readOnly
          aria-label={label}
          className={cn('w-full bg-background shadow-xs outline-hidden', className)}
        />
      )}
    </>
  );
};

const PeopleField = lazy(async () => ({ default: (await import('./people-input')).PeopleInput }));

/**
 * Picks people in one field, as chips; `options` are the ones found.
 * The caller looks people up; the text itself may become someone, such as an email. Arrow keys and
 * Enter pick, Backspace takes the last one off. The code loads the first time one renders.
 */
export const PeopleInput = (props: ComponentProps<typeof PeopleField>) => (
  <LoadingField label={props['aria-label']} className="h-10 rounded-md">
    <PeopleField {...props} />
  </LoadingField>
);

const OtpBoxes = lazy(async () => ({ default: (await import('./otp-input')).OtpInput }));

/**
 * A one-time code, a box per digit. Paste, a phone's autofill and the arrow keys work across the
 * boxes; `onValueComplete` gets the code as its last digit lands. Until its code loads, a
 * read-only field of the same size holds the cursor for the first box.
 */
export const OtpInput = (props: OtpInputProps) => (
  <LoadingField label={props.label} className={cn('h-13 rounded-lg', props.className)}>
    <OtpBoxes {...props} />
  </LoadingField>
);

let calendarModule: Promise<typeof CalendarModule> | undefined;

/** Fetches the calendar's code before its first render, as the pointer or focus reaches a date field. */
export const preloadCalendar = () =>
  (calendarModule ??= import('./calendar').catch((error: unknown) => {
    // The next render tries again.
    calendarModule = undefined;
    throw error;
  }));

const LoadedCalendar = lazy(async () => ({ default: (await preloadCalendar()).Calendar }));

/**
 * A month grid to pick a day or range, in the UI's language. It has month and year selects;
 * for a field, use `DatePicker`, which puts this in a popover. Years run 1980 to ten ahead.
 */
export const Calendar = ({ className, classNames, ...props }: CalendarProps) => (
  <Suspense fallback={<div className={cn('h-75 w-62', className)} />}>
    <LoadedCalendar className={className} classNames={classNames} {...props} />
  </Suspense>
);

// Slider is generic over its value, which React.lazy would erase, so it reads the module with use().
let sliderModule: Promise<typeof SliderModule> | undefined;

const LoadedSlider = <Value extends number | readonly number[]>(props: SliderProps<Value>) => {
  const { Slider } = use((sliderModule ??= import('./slider')));

  return <Slider {...props} />;
};

/** A draggable slider for one number or a range. Its code loads on first render. */
export const Slider = <Value extends number | readonly number[]>(props: SliderProps<Value>) => (
  <Suspense fallback={<div className="h-4 w-full" />}>
    <LoadedSlider {...props} />
  </Suspense>
);

// The group suspends until the module loads; its panels and handles render inside it, so by
// then use() reads the settled promise without suspending again.
let resizableModule: Promise<typeof ResizableModule> | undefined;

const useResizable = () => use((resizableModule ??= import('./resizable'))).Resizable;

type Parts = typeof ResizableModule.Resizable;

const LoadedPanelGroup = (props: ComponentProps<Parts['PanelGroup']>) => {
  const { PanelGroup } = useResizable();

  return <PanelGroup {...props} />;
};

const ResizablePanelGroup = (props: ComponentProps<Parts['PanelGroup']>) => (
  <Suspense fallback={<div className={cn('size-full', props.className)} />}>
    <LoadedPanelGroup {...props} />
  </Suspense>
);

const ResizablePanel = (props: ComponentProps<Parts['Panel']>) => {
  const { Panel } = useResizable();

  return <Panel {...props} />;
};

const ResizableHandle = (props: ComponentProps<Parts['Handle']>) => {
  const { Handle } = useResizable();

  return <Handle {...props} />;
};

/** Side-by-side panels with handles that drag their sizes. Its code loads on first render. */
export const Resizable = {
  PanelGroup: ResizablePanelGroup,
  Panel: ResizablePanel,
  Handle: ResizableHandle,
};
