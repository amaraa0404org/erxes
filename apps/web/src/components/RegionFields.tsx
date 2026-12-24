import { currencyOfCountry } from '@erxes/core-contract';
import { Form } from 'erxes-ui';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { CountrySelect, CurrencySelect } from './RegionSelect';

/**
 * Where a workspace works, in a form with `country` and `currency`. Choosing a country also picks
 * its currency, still editable.
 */
export const RegionFields = ({
  disabled,
  currencyHelp,
}: {
  disabled?: boolean;
  currencyHelp?: string;
}) => {
  const { t } = useTranslation('common', { keyPrefix: 'region' });

  const { control, setValue, getValues } = useFormContext<{ country: string; currency: string }>();

  return (
    <div className="grid grid-cols-2 gap-3">
      <Form.Field
        control={control}
        name="country"
        render={({ field }) => (
          <Form.Item>
            <Form.Label>{t('country', 'Country')}</Form.Label>
            <Form.Control>
              <CountrySelect
                value={field.value}
                disabled={disabled}
                onChange={(country) => {
                  field.onChange(country);
                  setValue('currency', currencyOfCountry(country) ?? getValues('currency'), {
                    shouldDirty: true,
                  });
                }}
              />
            </Form.Control>
          </Form.Item>
        )}
      />
      <Form.Field
        control={control}
        name="currency"
        render={({ field }) => (
          <Form.Item>
            <Form.Label>{t('currency', 'Currency')}</Form.Label>
            <Form.Control>
              <CurrencySelect value={field.value} disabled={disabled} onChange={field.onChange} />
            </Form.Control>
            {currencyHelp && <Form.Description>{currencyHelp}</Form.Description>}
          </Form.Item>
        )}
      />
    </div>
  );
};
