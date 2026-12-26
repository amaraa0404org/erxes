import { inTurn } from '~/lib/inTurn';
import { loggedEmails } from '~/modules/email/email';
import type { CoreClient } from './support';

/** The code last emailed to an address, or '' when none was. */
export const emailedCode = (email: string) =>
  loggedEmails
    .findLast((mail) => mail.to === email && /^\d{6} is your/.test(mail.subject))
    ?.subject.slice(0, 6) ?? '';

/** How many codes went to an address. */
export const codesSent = (email: string) =>
  loggedEmails.filter((mail) => mail.to === email && /^\d{6} is your/.test(mail.subject)).length;

/** A code that is not the one emailed. */
export const wrongCode = (email: string) => (emailedCode(email) === '111111' ? '222222' : '111111');

/** Types the code emailed to `email`, as the sign-in page does. */
export const verifyEmail = async (
  api: CoreClient,
  email: string,
  extra: { newPassword?: string } = {},
) => {
  await api.personal.start({ email });

  return api.personal.verify({ email, code: emailedCode(email), ...extra });
};

/** Confirms it is them with a code emailed to `email`, as the page's dialog does. */
export const confirmByCode = async (api: CoreClient, email: string) => {
  await api.personal.sendConfirmCode({});
  await api.personal.confirm({ way: 'code', value: emailedCode(email) });
};

interface NewPerson {
  email: string;
  fullName: string;
  password?: string;
}

/** Signs up someone no workspace knows. */
export const signUp = async (api: CoreClient, { email, fullName, password }: NewPerson) => {
  await verifyEmail(api, email);
  await api.personal.introduce({ fullName, password });
};

/** The token in the last link of this kind emailed to an address. */
export const emailedToken = (email: string, page: string) =>
  loggedEmails
    .findLast((mail) => mail.to === email && mail.text?.includes(`/${page}?token=`))
    ?.text?.match(/\?token=([\w.-]+)/)?.[1] ?? '';

/** Does the same thing `times` times, one after another. */
export const repeat = (times: number, run: () => Promise<unknown>) =>
  inTurn(Array.from({ length: times }), async () => {
    await run();

    return null;
  });
