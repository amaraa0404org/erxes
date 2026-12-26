import { RelativeDateDisplay } from 'erxes-ui';

/** How long ago, with the date and time on hover. */
export const When = ({ at }: { at: string }) => (
  <RelativeDateDisplay value={at} render={<span />}>
    <RelativeDateDisplay.Value value={at} />
  </RelativeDateDisplay>
);
