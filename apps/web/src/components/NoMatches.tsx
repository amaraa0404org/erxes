import { IconSearch } from '@tabler/icons-react';
import { Empty } from 'erxes-ui';

/** In place of a list a search or filter emptied: what matched nothing. */
export const NoMatches = ({ title }: { title: string }) => (
  <Empty>
    <Empty.Header>
      <Empty.Media variant="icon">
        <IconSearch />
      </Empty.Media>
      <Empty.Title>{title}</Empty.Title>
    </Empty.Header>
  </Empty>
);
