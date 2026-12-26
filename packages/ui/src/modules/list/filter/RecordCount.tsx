import { useTranslation } from 'react-i18next';
import { Skeleton } from '../../../components/skeleton';
import { useFormat } from '../../../lib/format';
import { isUndefinedOrNull } from '../../../utils/IsUndefinedOrNull';

/** How many records a list matches, as its list hook gives them. */
export interface Total {
  totalCount?: number | null;
  totalCapped?: boolean;
}

/** The list's count, quietly, after its filter; hidden on narrow screens. */
export const RecordCount = ({ totalCount, totalCapped }: Total) => {
  const { t } = useTranslation('views');
  const fmt = useFormat();

  // One element for both: the bar is animated, and would fade a replaced one out beside the count.
  return (
    <div className="hidden shrink-0 whitespace-nowrap px-1 text-xs tabular-nums text-muted-foreground md:block">
      {isUndefinedOrNull(totalCount) ? (
        <Skeleton className="h-3.5 w-14" />
      ) : (
        t('count', {
          count: totalCapped ? 2 : totalCount,
          formatted: fmt.count(totalCount, totalCapped),
          defaultValue_one: '{{formatted}} record',
          defaultValue_other: '{{formatted}} records',
        })
      )}
    </div>
  );
};
