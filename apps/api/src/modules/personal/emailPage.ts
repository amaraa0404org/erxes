/** An email the server itself writes to a person, in the sign-in page's colours: a title over rows. */
export const emailPage = (title: string, rows: string[]) =>
  `<!doctype html><html lang="en"><head><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:32px 16px;background:#f3f3fb;font-family:Inter,-apple-system,Segoe UI,Roboto,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden">
<tr><td style="padding:28px 32px;background:#1c1552;background-image:linear-gradient(120deg,#4f46e5,#2f5fb3 55%,#1c1552);color:#ffffff;font-size:26px;font-weight:600;letter-spacing:-.02em">erxes</td></tr>
<tr><td style="padding:36px 32px 8px;font-size:22px;font-weight:600;letter-spacing:-.01em">${title}</td></tr>
${rows.join('\n')}
</table></body></html>`;
