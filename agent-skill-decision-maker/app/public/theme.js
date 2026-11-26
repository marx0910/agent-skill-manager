(() => {
  let preference;
  try {
    preference = localStorage.getItem('skill-dock-theme');
  } catch { /* Use the system preference if storage is unavailable. */ }
  const system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const theme = preference === 'light' || preference === 'dark' ? preference : system;
  document.documentElement.dataset.theme = theme;
  const icon = document.getElementById('site-icon');
  const href = icon?.dataset[theme];
  if (href) icon.href = href;
})();
