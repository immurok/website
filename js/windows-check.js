/*
 * /windows/check/ : "Will immurok work on my PC?" step-by-step check.
 *
 * Every step and every ending is already in the page (so it reads and
 * indexes without JavaScript). This file shows one at a time:
 *   1 Windows 10/11?            yes -> 2,  no -> no-windows
 *   2 Bluetooth?                yes -> 3,  no -> no-bluetooth
 *   3 How do you unlock?        password -> works,  PIN/face/key -> 4
 *   4 Password option on lock?  yes -> works,  no -> 5
 *   5 PowerShell password test (command + result table)
 *
 * Buying is only suggested where fingerprint unlock will work: the "works"
 * ending, and step 5 for a Result: OK (user decision 2026-12-09).
 *
 * The step 5 command mirrors app-win ImmurokClient/Services/LogonCheck.cs
 * (LogonUser, type 7 = unlock) and ImmurokCommon/Security/LogonNameFormat.cs
 * (Entra = AzureAD\UPN). Keep them in step.
 */
(function () {
  'use strict';

  var wizard = document.getElementById('wc-wizard');
  if (!wizard) return;

  var steps = wizard.querySelectorAll('.wc-step');
  var nav = document.getElementById('wc-nav');
  var progress = document.getElementById('wc-progress');
  var backBtn = nav.querySelector('[data-back]');
  var trail = [];
  var TOTAL = 5;

  function track(name, params) {
    if (typeof window.ikTrack === 'function') window.ikTrack(name, params || {});
  }

  function show(id, focus) {
    var current = null;
    for (var i = 0; i < steps.length; i++) {
      var on = steps[i].getAttribute('data-step') === id;
      steps[i].hidden = !on;
      if (on) current = steps[i];
    }
    if (!current) return;

    var n = parseInt(id, 10);
    if (n) {
      progress.textContent = 'Step ' + n + ' of ' + TOTAL;
      progress.hidden = false;
    } else {
      progress.hidden = true;
    }
    nav.hidden = trail.length === 0;
    backBtn.hidden = trail.length === 0;

    if (focus) {
      var h = current.querySelector('h2');
      if (h) {
        h.setAttribute('tabindex', '-1');
        h.focus({ preventScroll: true });
      }
      var top = wizard.getBoundingClientRect().top + window.pageYOffset - 100;
      if (window.pageYOffset > top) window.scrollTo(0, top);
    }

    if (!n || n === TOTAL) track('windows_check_result', { verdict: n === TOTAL ? 'test-command' : id });
  }

  wizard.addEventListener('click', function (e) {
    var go = e.target.closest('[data-go]');
    if (go) {
      var from = wizard.querySelector('.wc-step:not([hidden])');
      if (from) trail.push(from.getAttribute('data-step'));
      show(go.getAttribute('data-go'), true);
      return;
    }
    if (e.target.closest('[data-back]') && trail.length) {
      show(trail.pop(), true);
      return;
    }
    if (e.target.closest('[data-restart]')) {
      trail = [];
      show('1', true);
    }
  });

  // Copy button for the PowerShell command.
  var copyBtn = wizard.querySelector('.wc-cmd-copy');
  if (copyBtn && navigator.clipboard) {
    copyBtn.hidden = false;
    copyBtn.addEventListener('click', function () {
      var text = document.getElementById(copyBtn.getAttribute('data-copy-target')).textContent;
      navigator.clipboard.writeText(text).then(function () {
        copyBtn.textContent = 'Copied';
        setTimeout(function () { copyBtn.textContent = 'Copy'; }, 2000);
        track('windows_check_copy_command');
      }).catch(function () {});
    });
  }

  wizard.classList.add('is-ready');
  show('1', false);
})();
