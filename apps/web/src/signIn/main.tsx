import 'erxes-ui/fonts.css';
import '../styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { i18n, i18nReady, isLanguage } from '~/i18n';
import { SignInApp } from './SignInApp';

const root = document.getElementById('root');

if (!root) throw new Error('index.html has no #root element');

/** The language the person's site showed, kept in `?next=` once they choose another here. */
const asked = new URLSearchParams(window.location.search).get('lang');

const start = async () => {
  await i18nReady;

  if (isLanguage(asked) && asked !== i18n.language) await i18n.changeLanguage(asked);

  createRoot(root).render(
    <StrictMode>
      <SignInApp />
    </StrictMode>,
  );
};

void start();
