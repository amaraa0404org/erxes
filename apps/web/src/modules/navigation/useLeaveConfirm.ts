import { useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

/** Asks before leaving a page with unsaved changes, when it is `unsaved`; else goes at once. */
export const useLeaveConfirm = () => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const { confirm } = useConfirm();

  return (unsaved: boolean, then: () => void) => {
    if (!unsaved) return then();

    void confirm({
      message: t('leave-unsaved', 'Leave with unsaved changes?'),
      options: {
        description: t('leave-unsaved-description', 'This page has changes that aren’t saved yet.'),
        okLabel: t('leave-unsaved-ok', 'Leave'),
      },
    }).then(then);
  };
};
