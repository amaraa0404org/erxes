import type { ExtraProps } from 'streamdown';

export const ReplyTable = ({ children }: React.JSX.IntrinsicElements['table'] & ExtraProps) => (
  <div className="overflow-x-auto rounded-xl border border-border/60">
    <table className="w-full divide-y divide-border/60 [&_thead]:bg-muted/50">{children}</table>
  </div>
);
