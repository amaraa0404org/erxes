import { Avatar } from 'erxes-ui';
import { workspaceInitials } from './workspaces';

/** An organisation's initials in a square, beside its name in the selector and the chooser. */
export const WorkspaceBadge = ({ name, size = 'lg' }: { name: string; size?: 'lg' | 'xl' }) => (
  <Avatar corners="square" size={size} aria-hidden>
    <Avatar.Fallback>{workspaceInitials(name)}</Avatar.Fallback>
  </Avatar>
);
