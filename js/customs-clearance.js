// Customs clearance data form (/customs-clearance-data/).
//
// Step 1: the backer picks a country. "Somewhere else" ends the flow with a
// "nothing to do" message. Step 2: PledgeBox ID, email, name and the ID
// document that country's customs needs (rules in js/customs-rules.js, which
// the server runs again). Submit POSTs JSON to /api/customs-clearance.

(function () {
  'use strict';
  var rules = window.ikCustomsRules;
  var form = document.getElementById('cc-form');
  if (!form || !rules) return;

  var $ = function (sel) { return form.querySelector(sel); };
  var $$ = function (sel) { return Array.prototype.slice.call(form.querySelectorAll(sel)); };
  var country = '';

  function showStep(n) {
    $$('.cc-panel[data-panel]').forEach(function (p) { p.hidden = p.getAttribute('data-panel') !== String(n); });
    $$('.cc-step').forEach(function (s) {
      var k = +s.getAttribute('data-step');
      s.classList.toggle('is-current', k === n || (n === 3 && k === 2));
      s.classList.toggle('is-done', k < n);
    });
    $('.cc-steps').hidden = n === 3;
    var top = form.getBoundingClientRect().top + window.scrollY - 100;
    if (window.scrollY > top) window.scrollTo({ top: top, behavior: 'smooth' });
  }

  function clearErrors() {
    $$('.cc-error').forEach(function (e) { e.hidden = true; e.textContent = ''; });
    $$('[aria-invalid]').forEach(function (e) { e.removeAttribute('aria-invalid'); });
  }

  function showErrors(errors) {
    var first = null;
    Object.keys(errors).forEach(function (k) {
      var box = $('.cc-error[data-error="' + k + '"]') || $('.cc-error[data-error="form"]');
      box.textContent = errors[k];
      box.hidden = false;
      var input = form.elements[k];
      if (input && input.setAttribute) { input.setAttribute('aria-invalid', 'true'); if (!first) first = input; }
    });
    if (first) first.focus();
  }

  function currentDoc() {
    var c = rules.COUNTRIES[country];
    var keys = Object.keys(c.docs);
    return c.docs[form.elements.id_type.value] || c.docs[keys[0]];
  }

  function updateDocFields() {
    var d = currentDoc();
    $('.cc-id-label').textContent = d.label;
    $('#cc-id-hint').textContent = d.hint;
    form.elements.id_number.placeholder = d.placeholder;
  }

  // The responsibility notice: English by default, one tap to the country's
  // own language and back. The button names the language it switches TO.
  var EN = { lang: 'en', title: 'Please note:', text: '' };
  var showingLocal = false;
  function setWarningLang(local) {
    var w = rules.COUNTRIES[country] && rules.COUNTRIES[country].warning;
    var p = $('.cc-warning-text');
    if (!EN.text) EN.text = p.querySelector('span').textContent;
    showingLocal = !!(local && w);
    var t = showingLocal ? w : EN;
    p.setAttribute('lang', t.lang);
    p.querySelector('strong').textContent = t.title;
    p.querySelector('span').textContent = t.text;
    var btn = $('.cc-lang-toggle');
    btn.hidden = !w;
    if (w) {
      $('.cc-lang-label').textContent = showingLocal ? 'English' : w.label;
      btn.setAttribute('lang', showingLocal ? 'en' : w.lang);
      btn.setAttribute('aria-label', showingLocal ? 'Show this notice in English' : 'Show this notice in ' + w.label);
    }
  }

  function prepareStep2() {
    var c = rules.COUNTRIES[country];
    $$('.cc-country-label').forEach(function (el) { el.textContent = c.name; });
    $('.cc-note').textContent = c.note;
    setWarningLang(false);
    // Some countries need the name in a specific script (Korea: Hangul).
    var n = c.fullName || {};
    var nameLabel = $('.cc-name-label');
    if (!nameLabel.getAttribute('data-default')) nameLabel.setAttribute('data-default', nameLabel.textContent);
    nameLabel.textContent = n.label || nameLabel.getAttribute('data-default');
    form.elements.full_name.placeholder = n.placeholder || '';
    $('#cc-name-hint').textContent = n.hint || '';
    $('#cc-name-hint').hidden = !n.hint;
    // Phone number, only where customs check it against the ID (Korea).
    var ph = c.phone || {};
    $('.cc-phone').hidden = !c.phone;
    $('.cc-phone-label').textContent = ph.label || '';
    $('#cc-phone-hint').textContent = ph.hint || '';
    form.elements.phone.placeholder = ph.placeholder || '';
    // Countries that match the name character for character ask for a tick.
    $('.cc-confirm-text').textContent = n.confirm || '';
    $('.cc-confirm').hidden = !n.confirm;
    form.elements.name_confirmed.checked = false;
    var keys = Object.keys(c.docs);
    var sel = form.elements.id_type;
    sel.innerHTML = '';
    keys.forEach(function (k) {
      var o = document.createElement('option');
      o.value = k;
      o.textContent = c.docs[k].label;
      sel.appendChild(o);
    });
    $('.cc-doctype').hidden = keys.length < 2;
    updateDocFields();
  }

  // Step 1
  $$('input[name="country"]').forEach(function (r) {
    r.addEventListener('change', function () {
      country = r.value;
      clearErrors();
      var other = country === 'OTHER';
      $('.cc-other').hidden = !other;
      $('.cc-next').hidden = other;
      $('.cc-next').disabled = false;
    });
  });
  $('.cc-next').addEventListener('click', function () {
    if (!rules.COUNTRIES[country]) { showErrors({ country: 'Choose your country.' }); return; }
    prepareStep2();
    showStep(2);
    form.elements.pledgebox_id.focus();
  });
  $('.cc-back').addEventListener('click', function () { clearErrors(); showStep(1); });
  form.elements.id_type.addEventListener('change', updateDocFields);
  $('.cc-lang-toggle').addEventListener('click', function () { setWarningLang(!showingLocal); });

  // Upper-case the PBID as it is typed so "pbid…" reads right.
  form.elements.pledgebox_id.addEventListener('blur', function (e) {
    e.target.value = rules.normalizePledgeboxId(e.target.value);
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!rules.COUNTRIES[country]) return;
    clearErrors();
    var data = {
      country: country,
      pledgebox_id: form.elements.pledgebox_id.value,
      email: form.elements.email.value,
      full_name: form.elements.full_name.value,
      phone: rules.COUNTRIES[country].phone ? form.elements.phone.value : '',
      name_confirmed: form.elements.name_confirmed.checked,
      id_type: Object.keys(rules.COUNTRIES[country].docs).length > 1 ? form.elements.id_type.value : '',
      id_number: form.elements.id_number.value,
    };
    var check = rules.validate(data);
    if (!check.ok) { showErrors(check.errors); return; }

    var btn = $('.cc-submit');
    btn.disabled = true;
    btn.classList.add('is-busy');
    btn.textContent = 'Sending…';
    fetch(form.getAttribute('data-endpoint'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) { return { res: res, body: body }; });
    }).then(function (r) {
      if (r.res.ok && r.body.ok) {
        showStep(3);
        if (window.gtag) window.gtag('event', 'customs_data_submit', { country: country });
        return;
      }
      if (r.body.errors) showErrors(r.body.errors);
      else showErrors({ form: r.body.error || 'Something went wrong. Please try again, or email hello@immurok.com.' });
    }).catch(function () {
      showErrors({ form: 'Could not reach the server. Check your connection and try again.' });
    }).then(function () {
      btn.disabled = false;
      btn.classList.remove('is-busy');
      btn.textContent = 'Submit';
    });
  });
})();
