import { useTranslation } from 'react-i18next';
import { useConfirm } from './use-confirm';

/** Goes on at once, or asks first when a page or form is `unsaved`. */
export const useLeaveConfirm = () => {
  const { t } = useTranslation('common', { keyPrefix: 'form' });
  const { confirm } = useConfirm();

  return (unsaved: boolean, then: () => void) => {
    if (!unsaved) return then();

    void confirm({
      message: t('leave-title', 'Leave without saving?'),
      options: {
        description: t('leave-description', 'Your changes here are not saved.'),
        okLabel: t('leave', 'Leave'),
        cancelLabel: t('keep-editing', 'Keep editing'),
        variants: { ok: 'destructive' },
      },
    }).then(then);
  };
};
