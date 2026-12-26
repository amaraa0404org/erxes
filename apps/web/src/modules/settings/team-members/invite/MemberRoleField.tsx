import { Label, Select } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useInviteRoles } from '../../roles/useRoles';

export const MemberRoleField = ({
  role,
  onChange,
}: {
  role: string;
  onChange: (role: string) => void;
}) => {
  const { t } = useTranslation('settings', { keyPrefix: 'team-member' });
  const { choices } = useInviteRoles();
  const id = useId();
  const hintId = useId();
  const picked = choices.find((choice) => choice.key === role);

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{t('role')}</Label>
      <Select value={role} onValueChange={onChange}>
        <Select.Trigger
          id={id}
          className="w-full"
          aria-describedby={picked?.description ? hintId : undefined}
        >
          <Select.Value placeholder={t('choose-role')} />
        </Select.Trigger>
        <Select.Content>
          {choices.map((choice) => (
            <Select.Item key={choice.key} value={choice.key}>
              {choice.name}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
      {picked?.description && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {picked.description}
        </p>
      )}
      {!choices.length && <p className="text-sm text-muted-foreground">{t('no-roles')}</p>}
    </div>
  );
};
