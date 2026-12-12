// The 6-digit code field every emailed code uses: sign-up, the reset, an email change and a password
// change's reauthentication.
import { useI18n } from '../i18n';
import { TextField, type TextFieldProps } from '../ui/TextField';
import { CODE_LENGTH } from './validation';

type CodeFieldProps = Omit<TextFieldProps, 'label' | 'placeholder' | 'keyboardType' | 'autoComplete' | 'textContentType' | 'maxLength'>;

export function CodeField(props: CodeFieldProps): React.JSX.Element {
  const { t } = useI18n();
  return (
    <TextField
      {...props}
      label={t('auth.field.code')}
      placeholder={t('auth.field.codePlaceholder')}
      keyboardType="number-pad"
      autoComplete="one-time-code"
      textContentType="oneTimeCode"
      maxLength={CODE_LENGTH}
    />
  );
}
