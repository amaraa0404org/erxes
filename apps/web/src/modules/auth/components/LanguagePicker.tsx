import { LANGUAGES, Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

/** The page's language, where no app menu has it. */
export const LanguagePicker = () => {
  const { t, i18n } = useTranslation('organization');
  const current = LANGUAGES.find(({ code }) => code === i18n.language) ?? LANGUAGES[0];

  return (
    <Select value={current.code} onValueChange={(code) => void i18n.changeLanguage(code)}>
      <Select.Trigger aria-label={t('language')} className="w-auto">
        <Select.Value>{current.label}</Select.Value>
      </Select.Trigger>
      <Select.Content>
        {LANGUAGES.map(({ code, label }) => (
          <Select.Item key={code} value={code}>
            {label}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};
