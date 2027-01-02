// ── Terminal Typing Animation ──

const scenarios = [
  {
    mode: 'lockscreen',
  },
  {
    mode: 'terminal',
    lines: [
      { type: 'command', text: '$ ssh git@github.com' },
      { type: 'spinner', text: 'immurok: touch to sign...' },
      { type: 'success', text: '✓ Authenticated as User (immurok IK-1)' },
    ],
  },
  {
    mode: 'terminal',
    lines: [
      { type: 'command', text: '$ sudo brew upgrade' },
      { type: 'spinner', text: 'immurok: touch to verify...' },
      { type: 'success', text: '✓ Authenticated' },
    ],
  },
];

const CHAR_DELAY = 45;
const SPINNER_DURATION = 1500;
const SUCCESS_PAUSE = 2000;
const CLEAR_PAUSE = 500;

const spinnerFrames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

class TerminalAnimator {
  constructor(el, fpEl) {
    this.el = el;
    this.fpEl = fpEl;
    this.headerEl = el.previousElementSibling;
    this.containerEl = el.closest('.terminal');
    this.currentScenario = 0;
    this.running = false;
    const styles = getComputedStyle(document.documentElement);
    this.colorWarning = '#eab308';
    this.colorSuccess = styles.getPropertyValue('--green').trim() || '#1faa20';
    this.colorText = '#d1d5db';
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.loop();
  }

  stop() {
    this.running = false;
  }

  async loop() {
    while (this.running) {
      const scenario = scenarios[this.currentScenario];
      await this.playScenario(scenario);
      this.currentScenario = (this.currentScenario + 1) % scenarios.length;
      await this.sleep(CLEAR_PAUSE);
    }
  }

  fpShow() {
    if (this.fpEl) this.fpEl.classList.add('active');
  }

  fpHide() {
    if (this.fpEl) this.fpEl.classList.remove('active');
  }

  async playScenario(scenario) {
    if (scenario.mode === 'lockscreen') {
      return this.playLockscreen();
    }
    return this.playTerminal(scenario);
  }

  showHeader() {
    if (this.headerEl) this.headerEl.style.display = '';
  }

  hideHeader() {
    if (this.headerEl) this.headerEl.style.display = 'none';
  }

  async playTerminal(scenario) {
    this.showHeader();
    this.el.innerHTML = '';
    this.el.style.opacity = '1';

    const cmdLine = this.createLine();
    await this.typeText(cmdLine, scenario.lines[0].text, 'cmd');

    this.fpShow();

    const spinnerLine = this.createLine();
    const spinnerSpan = document.createElement('span');
    spinnerSpan.style.color = this.colorWarning;
    spinnerLine.appendChild(spinnerSpan);

    const spinnerChar = document.createElement('span');
    spinnerChar.textContent = spinnerFrames[0];
    spinnerSpan.appendChild(spinnerChar);

    const spinnerText = document.createTextNode(' ' + scenario.lines[1].text);
    spinnerSpan.appendChild(spinnerText);

    let frame = 0;
    const spinnerInterval = setInterval(() => {
      frame = (frame + 1) % spinnerFrames.length;
      spinnerChar.textContent = spinnerFrames[frame];
    }, 80);

    await this.sleep(SPINNER_DURATION);
    clearInterval(spinnerInterval);

    spinnerLine.remove();
    const successLine = this.createLine();
    const successSpan = document.createElement('span');
    successSpan.style.color = this.colorSuccess;
    successSpan.textContent = scenario.lines[2].text;
    successLine.appendChild(successSpan);

    await this.sleep(SUCCESS_PAUSE);

    this.fpHide();
    this.el.style.opacity = '0';
    await this.sleep(300);
    this.el.innerHTML = '';
  }

  async playLockscreen() {
    this.hideHeader();
    this.el.innerHTML = '';
    this.el.style.opacity = '1';

    const wrapper = document.createElement('div');
    wrapper.className = 'lockscreen-ui';
    wrapper.innerHTML = `
      <div class="ls-avatar">
        <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/>
        </svg>
      </div>
      <div class="ls-name">User</div>
      <div class="ls-password-row">
        <div class="ls-password-field">
          <div class="ls-dots"></div>
        </div>
      </div>
      <div class="ls-status"></div>
    `;
    this.el.appendChild(wrapper);

    const dots = wrapper.querySelector('.ls-dots');
    const status = wrapper.querySelector('.ls-status');
    const field = wrapper.querySelector('.ls-password-field');

    await this.sleep(800);

    this.fpShow();
    status.textContent = '⠋ Touch immurok to unlock...';
    status.className = 'ls-status ls-status--waiting';

    await this.sleep(SPINNER_DURATION);

    dots.innerHTML = '••••••••';
    status.textContent = '';

    await this.sleep(400);

    field.style.borderColor = this.colorSuccess;
    status.textContent = '✓ Unlocked';
    status.className = 'ls-status ls-status--success';

    await this.sleep(SUCCESS_PAUSE);

    this.fpHide();
    this.el.style.opacity = '0';
    await this.sleep(300);
    this.el.innerHTML = '';
  }

  createLine() {
    const div = document.createElement('div');
    div.style.lineHeight = '1.8';
    this.el.appendChild(div);
    return div;
  }

  async typeText(container, text, cls) {
    const span = document.createElement('span');
    span.style.color = this.colorText;
    container.appendChild(span);

    const cursor = document.createElement('span');
    cursor.className = 'cursor';
    container.appendChild(cursor);

    for (let i = 0; i < text.length; i++) {
      span.textContent += text[i];
      await this.sleep(CHAR_DELAY);
    }

    cursor.remove();
  }

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// ── Problem section: auth demo animation ──

const BRAILLE = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

const AUTH_SCENES = [
  { type: 'lock' },
  {
    type: 'term',
    cmd: [['$ ', 't-prompt'], ['sudo ', 't-cmd'], ['make install', 't-arg']],
    success: '✓ approved',
  },
  {
    type: 'term',
    cmd: [['$ ', 't-prompt'], ['git ', 't-cmd'], ['push', 't-arg']],
    success: '✓ approved',
    note: '↳ now signing…',
  },
  { type: 'github' },
  { type: 'agent' },
];

// Three-step beat shared by every scene:
//   1. prompt to touch        (PROMPT)
//   2. fingerprint icon shows  (TOUCH)
//   3. success                 (SUCCESS)
const AUTH_PROMPT_MS = 1500;
const AUTH_TOUCH_MS = 1000;
const AUTH_SUCCESS_MS = 500;
const AUTH_FADE_MS = 400;

function cel(tag, cls) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

const USER_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">' +
  '<path stroke-linecap="round" stroke-linejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg>';

const FP_SVG =
  '<svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">' +
  '<path d="M7,5.21a.77.77,0,0,1-.46-1.38A15.46,15.46,0,0,1,16,1c2.66,0,6.48.45,9.5,2.62a.77.77,0,0,1,.18,1.07.78.78,0,0,1-1.08.17A15,15,0,0,0,16,2.53,14,14,0,0,0,7.5,5.05.74.74,0,0,1,7,5.21Z"/>' +
  '<path d="M28.23,12.26a.78.78,0,0,1-.63-.33C25.87,9.49,22.78,6.24,16,6.24a14,14,0,0,0-11.63,5.7.77.77,0,0,1-1.07.17A.76.76,0,0,1,3.15,11,15.54,15.54,0,0,1,16,4.71c5.61,0,9.81,2.08,12.84,6.34a.77.77,0,0,1-.19,1.07A.79.79,0,0,1,28.23,12.26Z"/>' +
  '<path d="M12.28,31a.78.78,0,0,1-.72-.49.75.75,0,0,1,.44-1c4.37-1.68,7-5.12,7-9.21a2.8,2.8,0,0,0-3-3c-1.86,0-2.76,1-3,3.35a4.27,4.27,0,0,1-4.52,3.83,4.27,4.27,0,0,1-4.32-4.59A11.71,11.71,0,0,1,16,8.39a12,12,0,0,1,12,11.93,18.66,18.66,0,0,1-1.39,6.5.78.78,0,0,1-1,.41.76.76,0,0,1-.41-1,17.25,17.25,0,0,0,1.27-5.91A10.45,10.45,0,0,0,16,9.92a10.18,10.18,0,0,0-10.38,10,2.77,2.77,0,0,0,2.79,3.06,2.74,2.74,0,0,0,3-2.48c.36-3.11,1.89-4.69,4.56-4.69a4.31,4.31,0,0,1,4.52,4.56c0,4.74-3,8.72-8,10.63A.92.92,0,0,1,12.28,31Z"/>' +
  '<path d="M19.77,30.28a.81.81,0,0,1-.52-.2.76.76,0,0,1,0-1.08,12.63,12.63,0,0,0,3.54-8.68c0-1.56-.48-6.65-6.7-6.65a6.83,6.83,0,0,0-4.94,1.87A6.17,6.17,0,0,0,9.32,20a.77.77,0,0,1-.77.76h0A.76.76,0,0,1,7.78,20,7.73,7.73,0,0,1,10,14.46a8.34,8.34,0,0,1,6-2.32c6.08,0,8.24,4.4,8.24,8.18A14.09,14.09,0,0,1,20.34,30,.75.75,0,0,1,19.77,30.28Z"/>' +
  '<path d="M8.66,27.74a14.14,14.14,0,0,1-1.56-.09.76.76,0,1,1,.17-1.52c2.49.28,4.45-.16,5.84-1.32a6.37,6.37,0,0,0,2.12-4.53.75.75,0,0,1,.82-.71.78.78,0,0,1,.72.81A7.89,7.89,0,0,1,14.09,26,8.2,8.2,0,0,1,8.66,27.74Z"/></svg>';

const GITHUB_SVG =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
  '<path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>';

class AuthDemoAnimator {
  constructor(el) {
    this.el = el;
    this.stage = el.querySelector('.auth-stage');
    this.running = false;      // desired state: visible & should animate
    this.loopRunning = false;  // a loop() is currently executing
    this.timer = null;
  }

  start() {
    this.running = true;
    // Never spawn a second loop. If one is still draining its current
    // scene, just flip `running` back on — it'll keep going on its own.
    if (this.loopRunning) return;
    this.loop();
  }

  stop() {
    this.running = false;
  }

  async loop() {
    this.loopRunning = true;
    while (this.running) {
      for (const scene of AUTH_SCENES) {
        if (!this.running) break;
        if (scene.type === 'lock') await this.playLock();
        else if (scene.type === 'agent') await this.playAgent();
        else if (scene.type === 'github') await this.playGithub();
        else await this.playTerminal(scene);
        if (!this.running) break;
        await this.sleep(300);
      }
    }
    this.loopRunning = false;
  }

  fpShow() { this.el.classList.add('fp-active'); }
  fpHide() { this.el.classList.remove('fp-active'); }

  spin(cb) {
    let f = 0;
    cb(BRAILLE[0]);
    return setInterval(() => {
      f = (f + 1) % BRAILLE.length;
      cb(BRAILLE[f]);
    }, 90);
  }

  async setStage(node) {
    if (this.stage.firstChild) {
      this.stage.classList.add('fading');
      await this.sleep(AUTH_FADE_MS);
    }
    this.stage.innerHTML = '';
    this.stage.appendChild(node);
    this.stage.classList.remove('fading');
    await this.sleep(AUTH_FADE_MS);
  }

  async playTerminal(scene) {
    const term = cel('div', 'auth-term');
    const chrome = cel('div', 'term-chrome');
    chrome.innerHTML = '<span></span><span></span><span></span>';
    const body = cel('div', 'term-body');

    const cmdLine = cel('div', 'term-line');
    scene.cmd.forEach(([text, cls]) => {
      const s = cel('span', cls);
      s.textContent = text;
      cmdLine.appendChild(s);
    });

    const vLine = cel('div', 'term-line');
    const spinEl = cel('span', 't-spin');
    const please = cel('span', 't-please');
    please.textContent = ' Please verify your fingerprint...';
    const cursor = cel('span', 't-cursor');
    vLine.append(spinEl, please, cursor);

    body.append(cmdLine, vLine);
    term.append(chrome, body);
    await this.setStage(term);

    const iv = this.spin((c) => { spinEl.textContent = c; });
    // 1. prompt
    await this.sleep(AUTH_PROMPT_MS);
    // 2. touch
    this.fpShow();
    await this.sleep(AUTH_TOUCH_MS);
    clearInterval(iv);
    this.fpHide();

    // 3. success
    cursor.remove();
    vLine.innerHTML = '';
    const ok = cel('span', 't-ok');
    ok.textContent = scene.success;
    vLine.appendChild(ok);
    if (scene.note) {
      const noteLine = cel('div', 'term-line');
      const n = cel('span', 't-note');
      n.textContent = scene.note;
      noteLine.appendChild(n);
      body.appendChild(noteLine);
    }
    await this.sleep(AUTH_SUCCESS_MS);
  }

  async playLock() {
    const lock = cel('div', 'auth-lock');
    lock.innerHTML =
      '<div class="ls-avatar">' + USER_SVG + '</div>' +
      '<div class="ls-name">User</div>' +
      '<div class="ls-field"><span class="ls-dots"></span></div>' +
      '<div class="ls-status">Touch immurok to unlock…</div>';
    await this.setStage(lock);

    const field = lock.querySelector('.ls-field');
    const dots = lock.querySelector('.ls-dots');
    const status = lock.querySelector('.ls-status');

    const iv = this.spin((c) => { status.textContent = c + ' Touch immurok to unlock…'; });
    // 1. prompt
    await this.sleep(AUTH_PROMPT_MS);
    // 2. touch
    this.fpShow();
    await this.sleep(AUTH_TOUCH_MS);
    clearInterval(iv);
    this.fpHide();

    // 3. success
    dots.textContent = '••••••••';
    field.classList.add('ok');
    status.classList.add('ok');
    status.textContent = '✓ Unlocked';
    await this.sleep(AUTH_SUCCESS_MS);
  }

  async playAgent() {
    const wrap = cel('div', 'auth-agent');
    wrap.innerHTML =
      '<div class="agent-term">' +
        '<div class="term-chrome"><span></span><span></span><span></span></div>' +
        '<div class="cc-body">' +
          '<div class="cc-banner">' +
            '<pre class="cc-mascot"> ▟▛▀█▀▜▙\n▝▜█████▛▘\n  ▘▘ ▝▝</pre>' +
            '<div class="cc-meta">' +
              '<div class="cc-meta-1">AI Agent Code v2.1.160</div>' +
              '<div>Open Model 4.8 (1M context) with high effort</div>' +
              '<div>Project neo</div>' +
            '</div>' +
          '</div>' +
          '<div class="cc-line cc-user-line"><span class="cc-arrow">&gt;</span> deploy the latest build</div>' +
          '<div class="cc-line"><span class="cc-dot">⏺</span> <span class="cc-text">Build succeeded in 12.4s</span></div>' +
          '<div class="cc-line"><span class="cc-dot">⏺</span> <span class="cc-text">All 42 tests passed</span></div>' +
          '<div class="cc-line"><span class="cc-dot cc-dot--live">⏺</span> ' +
            '<span class="cc-text cc-text--cur">Now I will deploy to the production environment, asking for your approve.</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="agent-veil"><div class="agent-dialog">' +
        '<div class="agent-app">AI Agent</div>' +
        '<div class="agent-msg">Wants to run a terminal command</div>' +
        '<div class="agent-cmd"><span class="t-prompt">$</span> ./deploy.sh production</div>' +
        '<div class="agent-verify">Verify with immurok to allow…</div>' +
        '<div class="agent-actions">' +
          '<span class="agent-btn">Cancel</span>' +
        '</div>' +
      '</div></div>';
    await this.setStage(wrap);

    const dialog = wrap.querySelector('.agent-dialog');
    const verify = wrap.querySelector('.agent-verify');

    requestAnimationFrame(() => dialog.classList.add('in'));

    const suffix = ' Verify with immurok to allow…';
    const iv = this.spin((c) => { verify.textContent = c + suffix; });
    // 1. prompt
    await this.sleep(AUTH_PROMPT_MS);
    // 2. touch
    this.fpShow();
    await this.sleep(AUTH_TOUCH_MS);
    clearInterval(iv);
    this.fpHide();

    // 3. success
    verify.classList.add('ok');
    verify.textContent = '✓ approved';
    await this.sleep(AUTH_SUCCESS_MS);
  }

  async playGithub() {
    const gh = cel('div', 'auth-gh');
    gh.innerHTML =
      '<div class="gh-browser">' +
        '<div class="gh-bar"><span></span><span></span><span></span>' +
          '<div class="gh-url">github.com/login</div></div>' +
        '<div class="gh-page">' +
          '<div class="gh-mark">' + GITHUB_SVG + '</div>' +
          '<div class="gh-title">Sign in to GitHub</div>' +
          '<div class="gh-field"><span class="gh-label">Username</span>' +
            '<div class="gh-input"><span class="gh-val" data-k="user"></span></div></div>' +
          '<div class="gh-field"><span class="gh-label">Password</span>' +
            '<div class="gh-input"><span class="gh-val" data-k="pass"></span></div></div>' +
          '<div class="gh-signin">Sign in</div>' +
        '</div>' +
      '</div>' +
      '<div class="gh-veil"><div class="gh-dialog">' +
        '<div class="gh-dialog-fp">' + FP_SVG + '</div>' +
        '<div class="gh-dialog-title">Verify your fingerprint to input password</div>' +
        '<div class="gh-dialog-spin"></div>' +
      '</div></div>';
    await this.setStage(gh);

    const veil = gh.querySelector('.gh-veil');
    const dialog = gh.querySelector('.gh-dialog');
    const spin = gh.querySelector('.gh-dialog-spin');
    const userVal = gh.querySelector('[data-k="user"]');
    const passVal = gh.querySelector('[data-k="pass"]');
    const page = gh.querySelector('.gh-page');
    const url = gh.querySelector('.gh-url');

    // ── Beat A: password ──
    requestAnimationFrame(() => dialog.classList.add('in'));
    const ivA = this.spin((c) => { spin.textContent = c + ' Waiting for touch…'; });
    // 1. prompt
    await this.sleep(AUTH_PROMPT_MS);
    // 2. touch
    this.fpShow();
    await this.sleep(AUTH_TOUCH_MS);
    clearInterval(ivA);
    this.fpHide();
    // 3. success — fill credentials, dismiss verify window
    spin.classList.add('ok');
    spin.textContent = '✓ Verified';
    userVal.textContent = 'octocat';
    passVal.textContent = '••••••••••';
    veil.classList.add('gone');
    await this.sleep(AUTH_SUCCESS_MS);

    // ── transition to 2FA view ──
    url.textContent = 'github.com/sessions/two-factor';
    page.innerHTML =
      '<div class="gh-mark">' + GITHUB_SVG + '</div>' +
      '<div class="gh-title">Two-factor authentication</div>' +
      '<div class="gh-2fa-sub">Please input your 2FA OTP</div>' +
      '<div class="gh-otp">' +
        '<span class="gh-otp-box"></span><span class="gh-otp-box"></span>' +
        '<span class="gh-otp-box"></span><span class="gh-otp-box"></span>' +
        '<span class="gh-otp-box"></span><span class="gh-otp-box"></span>' +
      '</div>';
    const sub = page.querySelector('.gh-2fa-sub');
    const boxes = Array.prototype.slice.call(page.querySelectorAll('.gh-otp-box'));

    // ── Beat B: OTP ──
    // 1. prompt
    boxes[0].classList.add('active');
    await this.sleep(AUTH_PROMPT_MS);
    // 2. touch
    this.fpShow();
    await this.sleep(AUTH_TOUCH_MS);
    this.fpHide();
    // 3. success — auto-fill PIN and sign in
    boxes[0].classList.remove('active');
    const pin = '009527';
    boxes.forEach((b, i) => { b.textContent = pin[i]; b.classList.add('filled'); });
    sub.classList.add('ok');
    sub.textContent = '✓ Signed in';
    await this.sleep(AUTH_SUCCESS_MS);
  }

  renderStatic() {
    const term = cel('div', 'auth-term');
    const chrome = cel('div', 'term-chrome');
    chrome.innerHTML = '<span></span><span></span><span></span>';
    const body = cel('div', 'term-body');
    const cmdLine = cel('div', 'term-line');
    cmdLine.innerHTML =
      '<span class="t-prompt">$ </span><span class="t-cmd">sudo </span><span class="t-arg">make install</span>';
    const okLine = cel('div', 'term-line');
    okLine.innerHTML = '<span class="t-ok">✓ approved</span>';
    body.append(cmdLine, okLine);
    term.append(chrome, body);
    this.stage.appendChild(term);
  }

  sleep(ms) {
    return new Promise((resolve) => { this.timer = setTimeout(resolve, ms); });
  }
}

// ── Intersection Observer ──

function setupFadeIn() {
  const els = Array.from(document.querySelectorAll('.fade-in'));
  if (!('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('visible'));
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
        }
      });
    },
    { threshold: 0.1 }
  );
  els.forEach((el) => observer.observe(el));

  // Safety net: the entrance animation must never be able to hide content
  // permanently. On some load paths (anchor jumps, prerender, embedders)
  // observer callbacks fail to deliver and everything stays at opacity 0.
  // Shortly after load: if the observer delivered nothing, reveal all;
  // otherwise just catch up any element already inside the viewport.
  const safetyNet = () => {
    if (!els.some((el) => el.classList.contains('visible'))) {
      els.forEach((el) => el.classList.add('visible'));
      return;
    }
    const vh = window.innerHeight;
    els.forEach((el) => {
      if (el.classList.contains('visible')) return;
      const r = el.getBoundingClientRect();
      if (r.top < vh && r.bottom > 0) el.classList.add('visible');
    });
  };
  if (document.readyState === 'complete') {
    setTimeout(safetyNet, 400);
  } else {
    window.addEventListener('load', () => setTimeout(safetyNet, 400));
  }
}

// ── Nav scroll ──

function setupNavScroll() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  const onScroll = () => {
    nav.classList.toggle('scrolled', window.scrollY > 20);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}

// ── Smooth scroll ──

function setupSmoothScroll() {
  document.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener('click', (e) => {
      const target = document.querySelector(link.getAttribute('href'));
      if (target) {
        e.preventDefault();
        if (target.tagName === 'DETAILS') target.open = true;
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });
}

// A hash that points at a collapsed <details> (e.g. the /#specs ad sitelink)
// opens it and scrolls to it; the browser's own jump only scrolls.
function setupHashDetails() {
  const openFromHash = () => {
    const id = decodeURIComponent(location.hash.slice(1));
    const target = id && document.getElementById(id);
    if (!target || target.tagName !== 'DETAILS') return;
    target.open = true;
    // 'instant': html has scroll-behavior: smooth, and layout still shifts while
    // images load, so a smooth scroll started now lands short. Re-run on load.
    target.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  window.addEventListener('hashchange', openFromHash);
  openFromHash();
  if (document.readyState !== 'complete') window.addEventListener('load', openFromHash, { once: true });
}

// ── Mobile nav ──

function setupMobileNav() {
  const toggle = document.querySelector('.nav-toggle');
  const links = document.querySelector('.nav-links');
  if (!toggle || !links) return;
  toggle.addEventListener('click', () => {
    const open = links.classList.toggle('open');
    toggle.setAttribute('aria-expanded', open);
  });
  links.querySelectorAll('a').forEach((a) => {
    a.addEventListener('click', () => {
      links.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
    });
  });
}

// ── Discord link click tracking ──

// GA event on every Discord invite click, tagged by placement so we can see
// which entry point (nav button / footer) actually converts people into the
// community. Links open in a new tab, so firing synchronously here is safe —
// the page stays alive.
function setupDiscordTracking() {
  document.querySelectorAll('a[href*="discord.gg"]').forEach((link) => {
    link.addEventListener('click', () => {
      let location = 'header';
      if (link.closest('footer')) location = 'footer';
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'discord_click', { link_location: location });
      }
    });
  });
}

// ── Download click tracking ──

// /download/<target> is a 302 to a GitHub release asset, so the visitor leaves
// the site in the same tab and a normal pageview never records the outcome.
// Fire an explicit intent event before the navigation, with beacon transport
// so it survives the unload. Search Console counts clicks *to* /download/;
// this counts what people do once they get there.
function setupDownloadTracking() {
  const PLATFORMS = {
    '/download/mac': { platform: 'macos', arch: 'universal' },
    '/download/win-x64': { platform: 'windows', arch: 'x64' },
    '/download/win-arm64': { platform: 'windows', arch: 'arm64' },
  };

  const placement = (link) => (link.closest('footer') ? 'footer' : 'page');

  document.querySelectorAll('a[href^="/download/"]').forEach((link) => {
    const meta = PLATFORMS[link.getAttribute('href')];
    if (!meta) return; // /download/ itself is a normal page, not an installer
    link.addEventListener('click', () => {
      if (typeof window.ikTrack === 'function') {
        window.ikTrack('download_click', {
          platform: meta.platform,
          arch: meta.arch,
          link_location: placement(link),
          source_path: window.location.pathname,
          transport_type: 'beacon',
        });
      }
    });
  });

  // Linux has no installer redirect: the CTA goes straight to GitHub. Count it
  // the same way so the three platforms stay comparable.
  document.querySelectorAll('a[href*="github.com/immurok/app-linux-rs"]').forEach((link) => {
    link.addEventListener('click', () => {
      if (typeof window.ikTrack === 'function') {
        window.ikTrack('download_click', {
          platform: 'linux',
          arch: 'source',
          link_location: placement(link),
          source_path: window.location.pathname,
          transport_type: 'beacon',
        });
      }
    });
  });

  document.querySelectorAll('a[href$=".pdf"]').forEach((link) => {
    link.addEventListener('click', () => {
      if (typeof window.ikTrack === 'function') {
        window.ikTrack('doc_download', {
          file_name: link.getAttribute('href').split('/').pop(),
          transport_type: 'beacon',
        });
      }
    });
  });
}

// ── Init ──

document.addEventListener('DOMContentLoaded', () => {
  const terminalBody = document.getElementById('hero-terminal');
  const fpTouch = document.getElementById('fp-touch');
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (terminalBody && !prefersReducedMotion) {
    const animator = new TerminalAnimator(terminalBody, fpTouch);
    animator.start();
  }

  setupMobileNav();
  setupDiscordTracking();
  setupDownloadTracking();
  setupFadeIn();
  setupNavScroll();
  setupSmoothScroll();
  setupHashDetails();
  setupSpecs3DVisibility();
  setupAuthDemo(prefersReducedMotion);
  setupAdMarquee(prefersReducedMotion);
  setupGalleryVideo();
  setupObfuscatedEmail();
});

// Anti-scrape email: the address is stored as reversed user/domain parts in
// data-eu / data-ed (no literal address, "@", or mailto: in the HTML source).
// Reassemble at runtime so real visitors get a working mailto link while
// harvesters that read the static HTML come up empty.
function setupObfuscatedEmail() {
  const rev = (s) => s.split('').reverse().join('');
  document.querySelectorAll('a[data-eu][data-ed]').forEach((a) => {
    const addr = `${rev(a.dataset.eu)}@${rev(a.dataset.ed)}`;
    a.href = `mailto:${addr}`;
    a.textContent = addr;
    a.removeAttribute('data-eu');
    a.removeAttribute('data-ed');
  });
}

// Gallery: a native horizontally-scrolling filmstrip of product shots.
// Click the left/right half to step to the previous/next image; drag also
// works. Vertical wheel is left alone so the page scrolls normally.
function setupAdMarquee() {
  const strip = document.getElementById('photo-gallery');
  if (!strip) return;
  const imgs = strip.querySelectorAll('img');

  // Don't let the browser's native image drag / selection hijack the gesture.
  imgs.forEach((img) => {
    img.addEventListener('dragstart', (e) => e.preventDefault());
    img.addEventListener('selectstart', (e) => e.preventDefault());
  });

  // Distance between two consecutive centered images (image width + gap).
  const step = () => (imgs.length > 1 ? imgs[1].offsetLeft - imgs[0].offsetLeft : strip.clientWidth);

  let down = false;
  let startX = 0;
  let startScroll = 0;
  let dragged = false;
  // Pointer capture below retargets the click to the strip itself, so the
  // video slide's own click listener never fires; remember it here instead.
  let downOnVideo = null;

  strip.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    down = true;
    dragged = false;
    downOnVideo = e.target.closest('.gallery-video-item');
    startX = e.clientX;
    startScroll = strip.scrollLeft;
    strip.setPointerCapture(e.pointerId);
    strip.classList.add('dragging');
  });

  strip.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (Math.abs(dx) > 4) dragged = true;
    strip.scrollLeft = startScroll - dx;
  });

  const release = (e) => {
    if (!down) return;
    down = false;
    strip.classList.remove('dragging');
    try { strip.releasePointerCapture(e.pointerId); } catch (_) {}
  };
  strip.addEventListener('pointerup', release);
  strip.addEventListener('pointercancel', release);

  // Click left/right half → previous/next image (ignored if it was a drag).
  strip.addEventListener('click', (e) => {
    if (dragged) { e.preventDefault(); e.stopPropagation(); return; }
    if (downOnVideo) {
      downOnVideo.dispatchEvent(new CustomEvent('gallery-video-open'));
      downOnVideo = null;
      return;
    }
    const rect = strip.getBoundingClientRect();
    const dir = e.clientX < rect.left + rect.width / 2 ? -1 : 1;
    strip.scrollBy({ left: dir * step(), behavior: 'smooth' });
  });
}

// Gallery video: the first gallery slide is a YouTube thumbnail that opens
// a lightbox with the video embedded, instead of stepping the filmstrip.
function setupGalleryVideo() {
  const trigger = document.querySelector('.gallery-video-item');
  const modal = document.getElementById('video-modal');
  if (!trigger || !modal) return;
  const iframe = document.getElementById('video-modal-iframe');
  const videoId = trigger.dataset.youtubeId;

  const open = (e) => {
    // Keyboard activation (Enter/Space) arrives here directly as a click;
    // stop it so the strip doesn't also step to the next slide.
    e.stopPropagation();
    if (modal.classList.contains('is-open')) return;
    iframe.src = `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0`;
    modal.hidden = false;
    requestAnimationFrame(() => modal.classList.add('is-open'));
  };

  const close = () => {
    modal.classList.remove('is-open');
    iframe.src = '';
    setTimeout(() => { if (!modal.classList.contains('is-open')) modal.hidden = true; }, 250);
  };

  trigger.addEventListener('click', open);
  trigger.addEventListener('gallery-video-open', open);
  modal.querySelectorAll('[data-video-close]').forEach((el) => el.addEventListener('click', close));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal.classList.contains('is-open')) close();
  });
}

// Problem-section auth demo: animate only while on-screen; honor reduced motion.
function setupAuthDemo(prefersReducedMotion) {
  const demoEl = document.getElementById('auth-demo');
  if (!demoEl) return;
  const animator = new AuthDemoAnimator(demoEl);
  if (prefersReducedMotion) {
    animator.renderStatic();
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) animator.start();
        else animator.stop();
      });
    },
    { threshold: 0.25 }
  );
  io.observe(demoEl);
}

// Pause the 3D viewer's render loop when its iframe leaves the viewport so
// scrolling stays smooth (constant WebGL rendering on a hidden iframe was
// causing perceptible jank).
function setupSpecs3DVisibility() {
  const iframe = document.querySelector('.specs-3d iframe');
  if (!iframe) return;
  const post = (visible) => {
    if (iframe.contentWindow) {
      iframe.contentWindow.postMessage({ type: 'ik1-visibility', visible }, '*');
    }
  };
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => post(e.isIntersecting));
  }, { threshold: 0 });
  io.observe(iframe);
  // Initial probe — iframe likely off-screen on first load.
  const rect = iframe.getBoundingClientRect();
  const onscreen = rect.bottom > 0 && rect.top < window.innerHeight;
  iframe.addEventListener('load', () => post(onscreen), { once: true });
}

// ── Shipping status notice ──
// Yellow notice at the very top of every page that loads main.js. It sits in
// normal flow above the fixed nav (the nav follows it via --notice-offset and
// settles at the top once the notice has scrolled away). Closing it only lasts
// for the current tab session (sessionStorage): it is back on the next visit.
// To change the message edit SHIP_NOTICE; to retire it set SHIP_NOTICE_ON = false.
const SHIP_NOTICE_ON = false;
const SHIP_NOTICE_KEY = 'immurok-ship-notice-closed';
const SHIP_NOTICE_EMAIL = 'support@immurok.com';
// {email} is replaced with a mailto link.
const SHIP_NOTICE = {
  en: ['Shipping update', 'Close',
    'All Kickstarter orders have shipped, except those with a tax ID or address issue or an unfinished survey. Website orders up to #1745 have shipped; orders before #2730 are expected to ship by December 20, and all website orders placed before December by December 30. We apologize for the delay caused by production setbacks. You can get a full refund at any time before your order ships: {email}'],
  'zh-hans': ['发货进度', '关闭',
    'Kickstarter 订单已全部发货（税号或地址有问题、未完成 survey 的订单除外）。官网订单已发到 #1745，预计 12 月 20 日前发出 #2730 之前的订单，12 月 30 日前发出 12 月之前下单的全部官网订单。因生产延误造成发货延迟，敬请谅解。发货前随时可以全额退款，请联系 {email}'],
  'zh-hant': ['出貨進度', '關閉',
    'Kickstarter 訂單已全部出貨（稅號或地址有問題、未完成 survey 的訂單除外）。官網訂單已出貨至 #1745，預計 12 月 20 日前寄出 #2730 之前的訂單，12 月 30 日前寄出 12 月之前下單的全部官網訂單。因生產延誤造成出貨延遲，敬請見諒。出貨前隨時可以全額退款，請聯絡 {email}'],
  ja: ['発送状況', '閉じる',
    'Kickstarter のご注文は、納税者番号や住所に不備があるもの、サーベイ未回答のものを除き、すべて発送済みです。公式サイトのご注文は #1745 まで発送済みで、#2730 より前のご注文は 12 月 20 日までに、11 月までにいただいた公式サイトのご注文はすべて 12 月 30 日までに発送する予定です。生産の遅れにより発送が遅れており、申し訳ございません。発送前であればいつでも全額返金いたします。お問い合わせ: {email}'],
  ko: ['배송 현황', '닫기',
    'Kickstarter 주문은 세금 식별번호나 주소에 문제가 있거나 설문을 완료하지 않은 주문을 제외하고 모두 발송되었습니다. 공식 사이트 주문은 #1745까지 발송되었으며, #2730 이전 주문은 12월 20일까지, 12월 이전에 접수된 공식 사이트 주문은 모두 12월 30일까지 발송할 예정입니다. 생산 지연으로 배송이 늦어진 점 양해 부탁드립니다. 발송 전에는 언제든지 전액 환불받으실 수 있습니다. 문의: {email}'],
  de: ['Versandstatus', 'Schließen',
    'Alle Kickstarter-Bestellungen wurden versandt, außer bei Problemen mit Steuernummer oder Adresse oder bei nicht ausgefüllter Umfrage. Website-Bestellungen bis #1745 sind verschickt; Bestellungen vor #2730 gehen voraussichtlich bis zum 20. Dezember raus, alle vor Dezember aufgegebenen Website-Bestellungen bis zum 30. Dezember. Wir bitten um Entschuldigung für die Verzögerung durch Produktionsprobleme. Bis zum Versand ist jederzeit eine volle Rückerstattung möglich: {email}'],
  es: ['Estado de los envíos', 'Cerrar',
    'Todos los pedidos de Kickstarter ya se han enviado, salvo los que tienen problemas con el número fiscal o la dirección o la encuesta sin completar. Los pedidos de la web hasta el #1745 ya han salido; los anteriores al #2730 se enviarán previsiblemente antes del 20 de diciembre, y todos los pedidos de la web realizados antes de diciembre, antes del 30 de diciembre. Lamentamos el retraso causado por la producción. Puedes pedir el reembolso íntegro en cualquier momento antes del envío: {email}'],
  id: ['Info pengiriman', 'Tutup',
    'Semua pesanan Kickstarter sudah dikirim, kecuali yang bermasalah pada nomor pajak atau alamat, atau yang surveinya belum diisi. Pesanan situs web hingga #1745 sudah dikirim; pesanan sebelum #2730 diperkirakan dikirim paling lambat 20 Desember, dan semua pesanan situs web yang dibuat sebelum Desember paling lambat 30 Desember. Mohon maaf atas keterlambatan akibat kendala produksi. Pengembalian dana penuh bisa diminta kapan saja sebelum pesanan dikirim: {email}'],
  nl: ['Verzendstatus', 'Sluiten',
    'Alle Kickstarter-bestellingen zijn verzonden, behalve bij problemen met het belastingnummer of adres of een niet-ingevulde survey. Websitebestellingen tot en met #1745 zijn verzonden; bestellingen vóór #2730 gaan naar verwachting uiterlijk 20 december de deur uit, en alle websitebestellingen van vóór december uiterlijk 30 december. Onze excuses voor de vertraging door productieproblemen. Tot het moment van verzending kun je altijd het volledige bedrag terugkrijgen: {email}'],
  pl: ['Status wysyłki', 'Zamknij',
    'Wszystkie zamówienia z Kickstartera zostały wysłane, z wyjątkiem tych z problemem dotyczącym numeru podatkowego lub adresu albo z niewypełnioną ankietą. Zamówienia ze strony do numeru #1745 są już wysłane; zamówienia przed #2730 planujemy wysłać do 20 grudnia, a wszystkie zamówienia ze strony złożone przed grudniem do 30 grudnia. Przepraszamy za opóźnienie spowodowane problemami w produkcji. Do chwili wysyłki w każdej chwili możesz otrzymać pełny zwrot pieniędzy: {email}'],
  pt: ['Estado dos envios', 'Fechar',
    'Todos os pedidos do Kickstarter já foram enviados, exceto os que têm problemas com o número fiscal ou o endereço ou a pesquisa não preenchida. Os pedidos do site até o #1745 já saíram; os anteriores ao #2730 devem ser enviados até 20 de dezembro, e todos os pedidos do site feitos antes de dezembro até 30 de dezembro. Pedimos desculpas pelo atraso causado pela produção. O reembolso total pode ser solicitado a qualquer momento antes do envio: {email}'],
  ru: ['Статус отправки', 'Закрыть',
    'Все заказы с Kickstarter отправлены, кроме заказов с проблемами в налоговом номере или адресе и с незаполненным опросом. Заказы с сайта до #1745 включительно уже отправлены; заказы до #2730 планируем отправить до 20 декабря, а все заказы с сайта, оформленные до декабря, до 30 декабря. Приносим извинения за задержку из-за производства. До отправки заказа в любой момент можно получить полный возврат средств: {email}'],
};

function setupShipNotice() {
  if (!SHIP_NOTICE_ON || document.getElementById('ship-notice')) return;
  try { if (sessionStorage.getItem(SHIP_NOTICE_KEY)) return; } catch (e) { /* private mode */ }

  const lang = (document.documentElement.lang || 'en').toLowerCase();
  const [title, closeLabel, text] =
    SHIP_NOTICE[lang] || SHIP_NOTICE[lang.split('-')[0]] || SHIP_NOTICE.en;

  const bar = document.createElement('div');
  bar.id = 'ship-notice';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', title);
  bar.innerHTML =
    '<div class="ship-notice-inner">' +
      '<svg class="ship-notice-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">' +
        '<path d="M12 2.6 1.4 21h21.2L12 2.6z" fill="#f5b700" stroke="#b98900" stroke-width="1" stroke-linejoin="round"/>' +
        '<path d="M12 9.2v5.6" stroke="#1f1a00" stroke-width="2" stroke-linecap="round"/>' +
        '<circle cx="12" cy="17.6" r="1.2" fill="#1f1a00"/>' +
      '</svg>' +
      '<p class="ship-notice-text"><strong></strong> <span></span></p>' +
      '<button type="button" class="ship-notice-close"><span aria-hidden="true">&times;</span></button>' +
    '</div>';
  bar.querySelector('strong').textContent = title;
  const span = bar.querySelector('.ship-notice-text span');
  const parts = text.split('{email}');
  span.append(parts[0]);
  const mail = document.createElement('a');
  mail.href = 'mailto:' + SHIP_NOTICE_EMAIL;
  mail.textContent = SHIP_NOTICE_EMAIL;
  span.append(mail, parts[1] || '');
  const closeBtn = bar.querySelector('.ship-notice-close');
  closeBtn.setAttribute('aria-label', closeLabel);
  closeBtn.title = closeLabel;

  // The nav is position: fixed at top 0; keep it just below whatever part of
  // the notice is still on screen.
  const root = document.documentElement;
  const sync = () => {
    const visible = bar.isConnected ? Math.max(0, bar.offsetHeight - window.scrollY) : 0;
    root.style.setProperty('--notice-offset', visible + 'px');
  };
  closeBtn.addEventListener('click', () => {
    try { sessionStorage.setItem(SHIP_NOTICE_KEY, '1'); } catch (e) { /* ignore */ }
    bar.remove();
    sync();
    window.removeEventListener('scroll', sync);
    window.removeEventListener('resize', sync);
  });

  document.body.insertBefore(bar, document.body.firstChild);
  sync();
  window.addEventListener('scroll', sync, { passive: true });
  window.addEventListener('resize', sync);
}
setupShipNotice();
