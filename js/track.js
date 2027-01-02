// Parcel tracking lookup (/track/).
//
// Two ways in: a tracking number on its own, or an order number plus the
// first name, last name or full name on the order. Order numbers are an online
// store order number with its # (#1025) or a PledgeBox ID (PBID…). The name
// field only shows once the first field looks like one of those. Submit POSTs { q, name } to
// /api/track (functions/api/track.js), which asks the forwarder for the
// events. Everything the server returns is written with textContent: event
// text comes from the carrier.
//
// /track/?n=LP001234567CN fills the field and looks it up straight away, and
// a successful tracking-number lookup puts that link in the address bar.
// /track/?n=PBID… fills the field and waits for the name. ?q= works too.
// (#1025 cannot be passed that way unencoded: # starts the URL fragment.)

(function () {
  'use strict';
  var form = document.getElementById('trk-form');
  var out = document.getElementById('trk-results');
  if (!form || !out) return;

  var input = form.elements.q;
  var nameInput = form.elements.name;
  var nameField = document.getElementById('trk-name-field');
  var btn = form.querySelector('.trk-submit');

  function isPbid(v) { return /^\s*pbid/i.test(v); }
  function isShopOrder(v) { return /^\s*#/.test(v); }
  function isOrder(v) { return isPbid(v) || isShopOrder(v); }

  // The name is only asked for with an order number.
  function syncNameField() { nameField.hidden = !isOrder(input.value); }

  // Order states without a parcel to show.
  var ORDER_TEXT = {
    pending: ['Not shipped yet', 'Your order has not left our warehouse yet. We will email you the tracking number as soon as it ships.'],
    packed: ['Packed, shipping soon', 'Your order is packed and waiting for pickup. We will email you the tracking number as soon as it ships.'],
    hold: ['On hold', 'We need to sort something out before this one can ship. Please email hello@immurok.com and mention your order number.'],
    returned: ['Returned to us', 'This parcel came back to us. Please email hello@immurok.com so we can send it again.'],
    cancelled: ['Cancelled', 'This order is cancelled. If that is not what you expect, email hello@immurok.com.'],
    shipped: ['Shipped', 'Your order has shipped. The tracking number is not in our system yet; check back in a day or two.'],
  };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function showError(field, msg) {
    var box = form.querySelector('.cc-error[data-error="' + field.name + '"]');
    box.textContent = msg;
    box.hidden = false;
    field.setAttribute('aria-invalid', 'true');
    field.focus();
  }

  function clearErrors() {
    [input, nameInput].forEach(function (f) {
      var box = form.querySelector('.cc-error[data-error="' + f.name + '"]');
      box.hidden = true;
      box.textContent = '';
      f.removeAttribute('aria-invalid');
    });
  }

  function parcelCard(p) {
    var card = el('div', 'trk-parcel');
    // The delivering carrier's own number first: that is what the carrier's
    // site or a courier on the phone asks for. N/A until one is assigned.
    var last = el('p', 'trk-number');
    last.style.marginBottom = '0.75rem';
    last.appendChild(el('span', 'trk-label', 'Carrier tracking number'));
    last.appendChild(el('span', 'trk-mono', p.last_mile_number || 'N/A'));
    card.appendChild(last);
    var head = el('div', 'trk-parcel-head');
    var num = el('p', 'trk-number');
    num.appendChild(el('span', 'trk-label', 'Tracking number'));
    num.appendChild(el('span', 'trk-mono', p.tracking_number));
    head.appendChild(num);
    if (p.status_text) head.appendChild(el('span', 'trk-badge' + (p.status === 'CC' ? ' is-delivered' : ''), p.status_text));
    card.appendChild(head);
    if (p.ship_date) card.appendChild(el('p', 'trk-meta', 'Shipped ' + p.ship_date + (p.country ? ' · to ' + p.country : '')));

    if (p.unavailable) {
      card.appendChild(el('p', 'trk-empty', 'Tracking updates are not available right now. Please try again in a little while.'));
      return card;
    }
    if (!p.events.length) {
      card.appendChild(el('p', 'trk-empty', 'No tracking updates yet. The first one usually shows up a few days after shipping.'));
      return card;
    }
    var list = el('ol', 'trk-events');
    p.events.forEach(function (ev, i) {
      var li = el('li', 'trk-event' + (i === 0 ? ' is-latest' : ''));
      li.appendChild(el('p', 'trk-event-text', ev.text));
      li.appendChild(el('p', 'trk-event-meta', [ev.time, ev.location].filter(Boolean).join(' · ')));
      list.appendChild(li);
    });
    card.appendChild(list);
    return card;
  }

  function render(orders) {
    out.textContent = '';
    orders.forEach(function (o) {
      var box = el('section', 'trk-order');
      var id = o.order || o.pledgebox_id;
      if (id) box.appendChild(el('h2', 'trk-order-id', id));
      if (o.parcels.length) {
        o.parcels.forEach(function (p) { box.appendChild(parcelCard(p)); });
      } else {
        var t = ORDER_TEXT[o.status] || ORDER_TEXT.pending;
        var note = el('div', 'cc-done');
        note.appendChild(el('h2', null, t[0]));
        note.appendChild(el('p', null, t[1]));
        box.appendChild(note);
      }
      out.appendChild(box);
    });
    out.hidden = false;
  }

  // Keep the address bar in step: a tracking number is safe to share and
  // bookmark, an order number or a name is not put there.
  function setUrl(number) {
    if (!window.history || !window.history.replaceState) return;
    try {
      window.history.replaceState(null, '', number ? '?n=' + encodeURIComponent(number) : window.location.pathname);
    } catch (e) { /* file:// and friends */ }
  }

  function lookup() {
    var q = input.value.trim();
    var name = nameInput.value.trim();
    var byOrder = isOrder(q);
    clearErrors();
    syncNameField();
    if (!q) { showError(input, 'Enter your tracking number or your order number.'); return; }
    if (byOrder && !name) { showError(nameInput, 'Enter your first name, last name or full name.'); return; }
    btn.disabled = true;
    btn.classList.add('is-busy');
    btn.textContent = 'Looking…';
    fetch(form.getAttribute('data-endpoint'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(byOrder ? { q: q, name: name } : { q: q }),
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) { return { res: res, body: body }; });
    }).then(function (r) {
      if (r.res.ok && r.body.ok) {
        render(r.body.orders || []);
        setUrl(byOrder ? '' : q.toUpperCase().replace(/[\s-]+/g, ''));
        if (window.gtag) window.gtag('event', 'track_lookup', { by: isPbid(q) ? 'pbid' : isShopOrder(q) ? 'order' : 'number' });
        return;
      }
      out.hidden = true;
      if (r.body.need === 'name') nameField.hidden = false;
      showError(r.body.need === 'name' ? nameInput : input,
        r.body.error || 'Something went wrong. Please try again, or email hello@immurok.com.');
    }).catch(function () {
      out.hidden = true;
      showError(input, 'Could not reach the server. Check your connection and try again.');
    }).then(function () {
      btn.disabled = false;
      btn.classList.remove('is-busy');
      btn.textContent = 'Track';
    });
  }

  form.addEventListener('submit', function (e) { e.preventDefault(); lookup(); });
  input.addEventListener('input', syncNameField);

  // Deep link: ?n=<tracking number> looks it up at once; an order number is
  // filled in and the name asked for.
  var pre = '';
  try {
    var params = new URLSearchParams(window.location.search);
    pre = (params.get('n') || params.get('q') || '').trim();
  } catch (e) { /* old browser */ }
  if (pre && pre.length <= 60 && pre.indexOf('@') < 0) {
    input.value = pre;
    syncNameField();
    if (isOrder(pre)) nameInput.focus(); else lookup();
  }
})();
