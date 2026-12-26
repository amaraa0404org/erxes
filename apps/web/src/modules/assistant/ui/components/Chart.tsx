import { ChartApi } from '@erxes/assistant-catalog';
import { createComponentImplementation } from '@erxes/assistant-catalog/react';
import { lazyNamed, LoadingBoundary, Skeleton } from 'erxes-ui';

const ChartPlot = lazyNamed(async () => {
  const [charts, { chartPlotWith }] = await Promise.all([
    import('recharts'),
    import('./ChartPlot'),
  ]);

  return { ChartPlot: chartPlotWith(charts) };
}, 'ChartPlot');

export const Chart = createComponentImplementation(ChartApi, ({ props }) => (
  <figure className="flex min-w-56 flex-1 flex-col gap-3 rounded-lg border bg-background p-3">
    {props.title && <figcaption className="text-sm font-medium">{props.title}</figcaption>}
    <LoadingBoundary fallback={<Skeleton className="h-52 w-full" />}>
      <ChartPlot kind={props.kind} labels={props.labels} series={props.series} unit={props.unit} />
    </LoadingBoundary>
  </figure>
));
