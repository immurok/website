// Download page: dropdown pickers for the Windows / Linux build variants.
(() => {
  const menus = Array.from(document.querySelectorAll('.dl-menu'));
  if (!menus.length) return;

  const setOpen = (menu, open) => {
    menu.classList.toggle('is-open', open);
    menu.querySelector('.dl-menu-toggle').setAttribute('aria-expanded', String(open));
    menu.closest('.download-card')?.classList.toggle('is-menu-open', open);
  };
  const closeAll = (except) => menus.forEach((m) => { if (m !== except) setOpen(m, false); });

  menus.forEach((menu) => {
    const toggle = menu.querySelector('.dl-menu-toggle');
    const items = Array.from(menu.querySelectorAll('[role="menuitem"]'));

    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = !menu.classList.contains('is-open');
      closeAll(menu);
      setOpen(menu, open);
      if (open) items[0]?.focus({ preventScroll: true });
    });

    menu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        setOpen(menu, false);
        toggle.focus();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (!menu.classList.contains('is-open')) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[next].focus();
    });

    // Safari does not focus links on click, so closing on focusout would hide
    // the menu between mousedown and click; outside-click + Escape suffice.
    menu.addEventListener('click', (e) => e.stopPropagation());

    // "Copy" rows (Homebrew): copy the command, keep the menu open, show feedback.
    menu.querySelectorAll('.dl-menu-copy').forEach((row) => {
      const hint = row.querySelector('.dl-menu-copy-hint');
      const idle = hint.textContent;
      row.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(row.dataset.copy);
          hint.textContent = 'Copied';
        } catch {
          hint.textContent = 'Select & copy';
        }
        row.classList.add('is-copied');
        setTimeout(() => { hint.textContent = idle; row.classList.remove('is-copied'); }, 1800);
      });
    });
  });

  document.addEventListener('click', () => closeAll());
})();

// Download page: Stable / Beta switch. Beta adds ?channel=beta to every
// installer link (/download/<target>, see functions/download/[target].js) and
// hides the rows that only exist for stable (Homebrew). Not remembered: the
// page always opens on Stable.
(() => {
  const box = document.querySelector('.dl-channel');
  if (!box) return;
  const buttons = Array.from(box.querySelectorAll('.dl-channel-btn'));
  const note = box.querySelector('.dl-channel-note');
  const links = Array.from(document.querySelectorAll('.download-grid a[href^="/download/"]'));
  const stableOnly = Array.from(document.querySelectorAll('.download-grid [data-stable-only]'));

  const apply = (channel) => {
    const beta = channel === 'beta';
    buttons.forEach((b) => {
      const on = b.dataset.channel === channel;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    links.forEach((a) => {
      const base = a.getAttribute('href').split('?')[0];
      a.setAttribute('href', beta ? `${base}?channel=beta` : base);
    });
    stableOnly.forEach((el) => { el.hidden = beta; });
    document.querySelector('.download-grid')?.classList.toggle('is-beta', beta);
    if (note) note.textContent = beta ? note.dataset.beta : note.dataset.stable;
    showFirmware(beta);
  };

  // Version labels. /download/versions (functions/download/[target].js) gives
  // the current version of each product on both channels; the cards and the
  // firmware row show the one for the selected channel. When it cannot be
  // reached the labels simply stay hidden and the downloads still work.
  const labels = Array.from(document.querySelectorAll('.download-card-version'));
  const fw = document.querySelector('.dl-firmware');
  let versions = null;
  const currentChannel = () => box.querySelector('.dl-channel-btn.is-active')?.dataset.channel || 'stable';
  const renderVersions = () => {
    const channel = currentChannel();
    labels.forEach((el) => {
      const v = versions && versions[el.dataset.product];
      const text = v && (v[channel] || v.stable);
      el.textContent = text ? 'Version ' + text : '';
      el.hidden = !text;
    });
    const f = versions && versions.firmware && versions.firmware.beta;
    if (fw && f) {
      fw.querySelector('.dl-firmware-version').textContent = 'v' + f;
      fw.querySelector('.dl-firmware-link').textContent = 'Download firmware v' + f + ' (.imfw)';
      fw.querySelector('.dl-firmware-release').setAttribute('href', 'https://github.com/immurok/firmware/releases/tag/' + encodeURIComponent(f));
    }
  };
  const showFirmware = (beta) => {
    if (fw) fw.hidden = !beta;
    renderVersions();
  };
  fetch('/download/versions')
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => { if (data && typeof data === 'object') { versions = data; renderVersions(); } })
    .catch(() => {});

  buttons.forEach((b) => b.addEventListener('click', () => apply(b.dataset.channel)));
  box.hidden = false;
})();
