import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vite-plus/test';
import { Button } from './button';
import { OtpInput } from './otp-input';
import { passwordStrength } from './password-input';

test('a password is as strong as it is long and mixed', () => {
  const strengths = [
    '',
    'Ab1!',
    'aaaaaaaaaaaaaaaa',
    'password',
    'Password9',
    'Correct-horse-9',
  ].map(passwordStrength);

  expect(strengths).toEqual([0, 1, 1, 1, 3, 4]);
});

const invalidBoxes = (invalid: boolean) =>
  renderToStaticMarkup(<OtpInput label="Code" invalid={invalid} />).match(
    /<input[^>]*inputmode[^>]*aria-invalid="true"/gi,
  )?.length ?? 0;

test('a wrong code marks every box invalid', () => {
  expect(invalidBoxes(false)).toBe(0);
  expect(invalidBoxes(true)).toBe(6);
});

test('a pending button cannot be pressed again', () => {
  expect(renderToStaticMarkup(<Button pending>Save</Button>)).toContain('disabled=""');
  expect(renderToStaticMarkup(<Button>Save</Button>)).not.toContain('disabled=""');
});
