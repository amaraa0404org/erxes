import { IconApps } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { type ComponentType, createElement } from 'react';

type Stroke = [tag: string, attributes: Record<string, string>];

/** What an icon's file draws, without the empty square every one starts with. */
const strokesOf = (svg: string) =>
  [
    ...new DOMParser()
      .parseFromString(svg, 'image/svg+xml')
      .querySelectorAll('svg > :is(path, circle, rect, line, polyline, polygon, ellipse)'),
  ]
    .filter((element) => element.getAttribute('stroke') !== 'none')
    .map((element): Stroke => [
      element.tagName,
      Object.fromEntries([...element.attributes].map(({ name, value }) => [name, value])),
    ]);

/** An icon's file: a manifest names it as the file is (`map-2`) or as its component (`IconMap2`). */
export const iconFile = (name: string) =>
  name.startsWith('Icon')
    ? name
        .slice(4)
        .split(/(?<=[a-z])(?=[A-Z\d])|(?<=[A-Z\d])(?=[A-Z])|(?<=[A-Z])(?=\d)/)
        .join('-')
        .toLowerCase()
    : name;

// A static file of web's own (`output.copy` in rsbuild.config.ts), not an API call.
const iconQuery = (name: string) => ({
  queryKey: ['icon', name],
  queryFn: async () => {
    const response = await fetch(`${import.meta.env.PUBLIC_ICONS}/${iconFile(name)}.svg`);

    return response.ok ? strokesOf(await response.text()) : [];
  },
  staleTime: Infinity,
  gcTime: Infinity,
});

const icons = new Map<string, ComponentType<{ className?: string }>>();

/**
 * The Tabler icon a manifest names, as a component that stays the same between renders.
 * It loads its own file alone; an unknown name draws the apps icon.
 */
export const namedIcon = (name: string) => {
  const known = icons.get(name);

  if (known) return known;

  const NamedIcon = ({ className }: { className?: string }) => {
    const { data, isError } = useQuery(iconQuery(name));

    if (isError || data?.length === 0) return <IconApps className={className} />;

    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={24}
        height={24}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden
      >
        {data?.map(([tag, attributes], index) => createElement(tag, { key: index, ...attributes }))}
      </svg>
    );
  };

  icons.set(name, NamedIcon);

  return NamedIcon;
};
