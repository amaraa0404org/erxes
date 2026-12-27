import { useTranslation } from 'react-i18next';

/** What an empty date shows: the order of year, month and day as the member's language writes it. */
export const useDayPlaceholder = () => {
  const { t } = useTranslation('ui');

  return t('date.format', 'YYYY/MM/DD');
};
