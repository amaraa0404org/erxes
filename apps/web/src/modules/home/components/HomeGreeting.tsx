import { useFormat } from 'erxes-ui';
import { useGreeting } from '~/lib/useGreeting';

export const HomeGreeting = () => {
  const fmt = useFormat();
  const { now, greeting } = useGreeting();

  return (
    <div className="space-y-1">
      <p className="text-sm text-muted-foreground">{fmt.date(now, 'EEEE, MMMM d')}</p>
      <h1 className="text-2xl font-semibold tracking-tight">{greeting}</h1>
    </div>
  );
};
