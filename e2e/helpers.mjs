// Page errors plus console errors, ignoring the browser's automatic favicon.ico 404.
export const collectPageErrors = (page) => {
  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (message.location().url.endsWith('/favicon.ico')) return;
    errors.push(message.text());
  });
  return errors;
};
