// Page behavior. All numbers are rendered at build time (rebuilt after each trading day),
// so this only handles the menu, section reveal, referral capture and click events.
(function () {
  'use strict';
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  document.documentElement.classList.add('js');

  // ---------- Referral + events ----------
  const url = new URL(window.location.href);
  const ref = url.searchParams.get('ref') || null;
  if (ref) {
    url.searchParams.delete('ref');
    try { history.replaceState(null, '', url.pathname + url.search + url.hash); } catch (e) { /* file:// */ }
  }
  function track(name, extra) {
    const ev = Object.assign({ event: name, ref }, extra || {});
    const sink = Array.isArray(window.dataLayer) ? window.dataLayer : (window.ekaEvents = window.ekaEvents || []);
    sink.push(ev);
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-evt]');
    if (!a) return;
    const engine = a.getAttribute('data-engine-evt');
    track(a.getAttribute('data-evt'), engine ? { engine } : null);
  });

  // ---------- Menu ----------
  const btn = document.querySelector('.menu-btn'), nav = document.getElementById('nav');
  if (btn && nav) {
    btn.addEventListener('click', () => {
      const open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', String(open));
      nav.classList.toggle('is-open', open);
    });
    nav.addEventListener('click', e => { if (e.target.closest('a')) { btn.setAttribute('aria-expanded', 'false'); nav.classList.remove('is-open'); } });
  }

  // ---------- Reveal ----------
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce && 'IntersectionObserver' in window) {
    document.documentElement.classList.add('reveal-on');
    const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { rootMargin: '0px 0px -8% 0px' });
    $$('.reveal').forEach(s => io.observe(s));
  }

  // ---------- Register-interest form ----------
  // Posts to a form service when one is configured; otherwise opens a pre-filled email.
  const form = document.getElementById('interest-form');
  if (form) {
    const status = form.querySelector('.form__status');
    const say = (msg, kind) => { status.textContent = msg; status.className = 'form__status' + (kind ? ' is-' + kind : ''); };
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (form._gotcha && form._gotcha.value) return; // bots
      if (!form.checkValidity()) {
        const bad = form.querySelector(':invalid');
        say(bad && bad.type === 'checkbox' ? 'Please tick the acknowledgement to continue.' : 'Please fill in your name, a valid email and a portfolio size.', 'error');
        if (bad) bad.focus();
        return;
      }
      const data = Object.fromEntries(new FormData(form).entries());
      delete data._gotcha;
      data.ref = ref || '';
      data.page = 'cash-flow';
      const endpoint = form.getAttribute('data-endpoint');
      const btnEl = form.querySelector('button[type=submit]');
      if (endpoint) {
        btnEl.disabled = true; say('Sending…');
        try {
          // Google Apps Script web apps take a plain form post (no preflight); other services take JSON.
          const gas = /^https:\/\/script\.google\.com\//.test(endpoint);
          const r = await fetch(endpoint, gas
            ? { method: 'POST', body: new URLSearchParams(data) }
            : { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(data) });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const res = await r.json().catch(() => ({ ok: true }));
          if (res && res.ok === false) throw new Error(res.error || 'rejected');
          form.reset();
          say('Thank you. Your interest is registered and we will be in touch.', 'ok');
          track('interest_submit', { portfolio_size: data.portfolio_size });
        } catch (err) {
          say('That did not go through. Please try again, or email ' + form.getAttribute('data-mailto') + '.', 'error');
        } finally { btnEl.disabled = false; }
        return;
      }
      const body = ['Name: ' + data.name, 'Email: ' + data.email, 'Phone: ' + (data.phone || '-'),
        'Portfolio size: ' + data.portfolio_size, 'Timing: ' + (data.timing || '-'), 'Message: ' + (data.message || '-'),
        'Acknowledged: yes', 'Ref: ' + (data.ref || '-')].join('\n');
      window.location.href = 'mailto:' + form.getAttribute('data-mailto') + '?subject=' + encodeURIComponent('Cash-Flow Strategy: register interest') + '&body=' + encodeURIComponent(body);
      say('Your email app should open with your details filled in. Press send to register.', 'ok');
      track('interest_submit', { portfolio_size: data.portfolio_size, via: 'email' });
    });
  }

  const yr = document.querySelector('[data-year]');
  if (yr) yr.textContent = String(new Date().getFullYear());
})();
