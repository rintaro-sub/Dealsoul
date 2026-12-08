// Public login-page installation UI. No game state or credentials are stored.
(() => {
  const button = document.getElementById('install-app');
  const status = document.getElementById('install-status');
  const help = document.getElementById('install-help');
  const standalone = window.matchMedia('(display-mode: standalone)');
  let pending = null;
  function installed() {
    pending = null;
    button.hidden = true;
    help.hidden = true;
    status.textContent = 'アプリとして利用できます。ホーム画面の Dealsoul から起動してください。';
  }
  if (standalone.matches) installed();
  window.addEventListener('appinstalled', installed);
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    if (standalone.matches) return;
    pending = event;
    button.hidden = false;
  });
  button.addEventListener('click', async () => {
    if (!pending) return;
    const prompt = pending;
    pending = null;
    button.disabled = true;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'dismissed') status.textContent = 'インストールを見送りました。Chrome のメニューからいつでも追加できます。';
    } catch {
      status.textContent = 'Chrome のメニューからインストールしてください。';
    } finally {
      button.hidden = true;
      button.disabled = false;
    }
  });
  if ('serviceWorker' in navigator && window.isSecureContext) {
    const base = new URL(document.baseURI);
    void navigator.serviceWorker.register(new URL('sw.js', base), {
      scope: base.pathname, updateViaCache: 'none'
    }).catch(() => {});
  }
})();
