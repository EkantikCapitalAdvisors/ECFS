// Registration notice and the "Important disclosures" text, generated from config.js so the
// wording changes in one place when the registration status changes.
// Have counsel review this wording before the page is promoted.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ECA_COMPLIANCE = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const pct = v => (Math.round(v * 1000) / 10).toString().replace(/\.0$/, '') + '%';
  const usd = v => '$' + Math.round(v).toLocaleString('en-US');

  function registrationSentence(C) {
    if (C.status === 'registered') {
      return C.firm + ' is registered with the ' + C.regulator + ' as a ' + C.registration + ' and is a member of the ' + C.sro + ' (NFA ID ' + C.nfaId + ').';
    }
    const now = C.firm + ' is not currently registered with the ' + C.regulator + ' as a ' + C.registration + ' and is not a member of the ' + C.sro + '.';
    return C.status === 'filed'
      ? now + ' It has applied for registration and NFA membership; the application is pending and may not be approved.'
      : now + ' It is preparing to apply for registration and NFA membership and has not yet filed. Registration may not be obtained.';
  }

  function fundsSentence(C) {
    if (C.status === 'registered') return '';
    return C.acceptingFunds ? '' : 'Until registration is effective, no accounts are opened, managed, advised or funded for this strategy, and no money is accepted.';
  }

  // Short notice: top-of-page bar and next to the interest form.
  function notice(C) {
    if (C.status === 'registered') return '';
    return [registrationSentence(C), fundsSentence(C), 'This page only collects expressions of interest; it is not an offer of advisory services.'].filter(Boolean).join(' ');
  }

  // Full footer disclosures: [{h, p}]
  function disclosures(CFG) {
    const C = CFG.COMPLIANCE, T = CFG.TARGET;
    const out = [];
    out.push({ h: 'Registration status', p: registrationSentence(C) + ' ' + fundsSentence(C) +
      ' Registration with the CFTC and membership in the NFA would not mean that either has approved, passed on the merits of, or endorsed the firm or this strategy.' });
    out.push({ h: 'Not an offer', p: 'This page is for information only. It is not an offer to sell, or a solicitation of an offer to buy, any security, interest in a commodity pool or advisory service, and it is not investment, tax or legal advice. Registering interest creates no obligation for you or for us. It records the order in which interest arrived; it is not a commitment that a place will be available. If the firm becomes registered, any advisory relationship would begin only after you receive and acknowledge the firm’s CTA Disclosure Document and sign an advisory agreement. Fees, risks and conflicts of interest would be set out in that Disclosure Document.' });
    out.push({ h: 'Targets are not forecasts', p: 'The ' + pct(T.monthlyYieldPct) + ' monthly yield (net of fees), the ' + pct(T.quarterReturnPct) + ' quarterly campaign return (before fees) and the ' + pct(T.maxDrawdownPct) + ' drawdown limit are targets. They are not forecasts, projections or promises. Many months and quarters may miss them, some quarters may not be traded, and losses can exceed the drawdown limit. The buffer described on this page may not be enough to sustain the monthly yield. Each quarter is a separate campaign: this is not a compounding strategy, and quarterly results should not be added together or converted to an annual figure.' });
    out.push({ h: 'Live campaign results', p: 'Live campaign figures come from a single ' + CFG.LIVE.broker + ' account that is a proprietary account of the firm’s principal, not a client account. They are time-weighted, exclude deposits and withdrawals, and are after commissions but before any advisory fees. A client account would have different fees, size, timing and fills, and its results would differ.' });
    out.push({ h: 'Hypothetical performance', p: 'The targets were derived from backtests and from demo (paper-traded) records of the two engines, which are hypothetical. ' + CFG.HYPOTHETICAL });
    out.push({ h: 'Risk of loss', p: 'Trading futures and options involves substantial risk of loss and is not suitable for every investor. Futures are leveraged: you can lose more than your initial deposit. Options can lose the full premium paid. Loss limits stop new trades; they are not floors, and markets can gap past them. Only risk capital should be used. Past performance, whether actual or hypothetical, is not indicative of future results.' });
    out.push({ h: 'Capacity', p: 'Total capital for the strategy is limited to ' + usd(T.capacityUsd) + ' because a short-horizon futures and options strategy can only take so much capital before fills worsen. Places would be offered in the order interest is registered, subject to registration, eligibility and a signed advisory agreement.' });
    out.push({ h: 'Your information', p: 'Details you submit through the interest form are used only to contact you about this strategy. They are not sold or shared.' });
    return out;
  }

  // One-line versions for the FAQ and the form's acknowledgement.
  function short(C) {
    if (C.status === 'registered') return 'Any advisory relationship begins only after you receive the firm’s CTA Disclosure Document and sign an advisory agreement.';
    const st = C.status === 'filed' ? 'has applied to register' : 'is preparing to register';
    return 'The firm ' + st + ' as a commodity trading advisor; no accounts are opened or funded, and no money is accepted, until that registration is effective.';
  }
  function ack(C) {
    if (C.status === 'registered') return 'I understand this registers interest only and is not an advisory agreement.';
    return 'I understand this registers interest only. The firm is not yet registered as a commodity trading advisor and accepts no money for this strategy until it is.';
  }

  // Problems that should stop a production build.
  function problems(CFG) {
    const C = CFG.COMPLIANCE || {};
    const errs = [];
    if (!['preparing', 'filed', 'registered'].includes(C.status)) errs.push("COMPLIANCE.status must be 'preparing', 'filed' or 'registered'");
    if (C.status === 'registered' && !C.nfaId) errs.push('COMPLIANCE.nfaId is required once status is registered');
    if (C.status !== 'registered' && C.acceptingFunds) errs.push('COMPLIANCE.acceptingFunds cannot be true before registration is effective');
    return errs;
  }

  return { notice, disclosures, registrationSentence, problems, short, ack };
});
