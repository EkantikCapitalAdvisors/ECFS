// Builds the Airworthy home page (index.html) from the design source
// (airworthy/page.dc.html) and the live record (data/live-record.json).
// Run: node airworthy/build.js            -> writes index.html
//      node airworthy/build.js --check    -> builds, writes nothing
// The GitHub workflow airworthy-record.yml runs this after every upload.
'use strict';
const fs = require('fs');
const path = require('path');
const A = require('./tradovate.js');

const ROOT = path.resolve(__dirname, '..');
const VIEWS = ['day', 'week', 'month', 'quarter'];

function build({ src, record, endpoint }) {
  A.validateRecord(record);
  const helmet = src.slice(src.indexOf('<helmet>') + 8, src.indexOf('</helmet>')).trim();
  let body = src.slice(src.indexOf('</helmet>') + 9, src.indexOf('</x-dc>')).trim();
  const at = src.indexOf('class Component extends DCLogic');
  const logicSrc = src.slice(at, src.indexOf('</script>', at));
  const DCLogic = class { constructor() { this.props = {}; } setState(o) { Object.assign(this.state, o); } };
  const C = new Function('DCLogic', 'return (' + logicSrc.replace(/^class Component/, 'class') + ')')(DCLogic);
  const comp = new C();
  comp.props = { lastUpdated: A.dayName(record.updated), accountUnits: 1, unitUsd: record.unit_usd };
  comp.state.days = record.days.map((d) => [d[0], (d[1] / 100) * record.unit_usd].concat(d.length > 2 ? [(d[2] / 100) * record.unit_usd] : []));

  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  const render = (html, vals) => {
    html = html.replace(/<sc-for list="\{\{\s*([\w.]+)\s*\}\}" as="(\w+)"[^>]*>([\s\S]*?)<\/sc-for>/g, (m, list, as, inner) =>
      (get(vals, list) || []).map((it) => inner.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (mm, p) => {
        if (!p.startsWith(as + '.')) return mm;
        const v = get({ [as]: it }, p); if (v === undefined) throw new Error('missing ' + p); return esc(v);
      })).join(''));
    return html.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, p) => {
      const v = get(vals, p); if (v === undefined || typeof v === 'function') throw new Error('missing ' + p); return esc(v);
    });
  };

  // View buttons switch pre-rendered panels instead of calling the design's handler.
  body = body.replace('onClick="{{ v.pick }}"', 'data-view="{{ v.key }}"');
  if (!body.includes('onSubmit="{{ onInterest }}"')) throw new Error('form handler hole not found');
  body = body.replace('onSubmit="{{ onInterest }}"', endpoint
    ? 'action="' + endpoint + '" method="post" data-endpoint="' + endpoint + '"'
    : 'action="mailto:hd@ekantikcapital.com" method="post"');
  const rs = body.indexOf('<div style="display: flex; flex-direction: column; gap: 14px">\n<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px">');
  const re = body.indexOf('<p style="margin: 0; font-size: 13px; color: #B4BED2">Source: Tradovate');
  if (rs < 0 || re < 0) throw new Error('live record region not found');
  const region = body.slice(rs, re);
  const panels = VIEWS.map((v) => {
    comp.state.view = v;
    const vals = comp.renderVals();
    vals.views = vals.views.map((x, i) => Object.assign({}, x, { key: VIEWS[i] }));
    return '<div data-panel="' + v + '"' + (v === 'day' ? '' : ' hidden') + '>\n' + render(region, vals) + '</div>\n';
  }).join('');
  comp.state.view = 'day';
  const base = comp.renderVals();
  body = render(body.slice(0, rs), base) + panels + render(body.slice(re), base);
  if (/\{\{|<sc-/.test(body)) throw new Error('unrendered template left');
  return PAGE(helmet, body);
}

const PAGE = (helmet, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Airworthy · Ekantik Capital Advisors</title>
<meta name="description" content="Leverage, engineered like an aircraft. A futures strategy built around hard loss limits, with a live record you can watch.">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#131E36">
${helmet}
</head>
<body>
${body}
<script>
(function(){var url=new URL(window.location.href);var ref=url.searchParams.get('ref')||'';if(ref){url.searchParams.delete('ref');try{history.replaceState(null,'',url.pathname+url.search+url.hash);}catch(e){}}
var form=document.getElementById('interest-form');if(!form)return;var status=form.querySelector('.form-status');
function say(m,bad){status.textContent=m;status.style.color=bad?'#9B2C1F':'#1B2A4A';}
form.addEventListener('submit',function(e){e.preventDefault();if(form._gotcha&&form._gotcha.value)return;
if(!form.checkValidity()){var b=form.querySelector(':invalid');say(b&&b.type==='checkbox'?'Please tick the acknowledgement to continue.':'Please fill in your name, a valid email and how much capital you are considering.',true);if(b)b.focus();return;}
var data={};new FormData(form).forEach(function(v,k){data[k]=v;});delete data._gotcha;data.ref=ref;data.page='airworthy';
var endpoint=form.getAttribute('data-endpoint');var btn=form.querySelector('button[type=submit]');
if(endpoint){btn.disabled=true;say('Sending…');
fetch(endpoint,{method:'POST',body:new URLSearchParams(data)}).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json().catch(function(){return{ok:true};});})
.then(function(res){if(res&&res.ok===false)throw new Error(res.error||'rejected');form.reset();say('Thank you. Your interest is registered and we will be in touch.');})
.catch(function(){say('That did not go through. Please try again, or email '+form.getAttribute('data-mailto')+'.',true);})
.then(function(){btn.disabled=false;});return;}
var body=['Name: '+data.name,'Email: '+data.email,'Phone: '+(data.phone||'-'),'Capital: '+data.portfolio_size,'Timing: '+(data.timing||'-'),'Message: '+(data.message||'-'),'Acknowledged: yes','Ref: '+(data.ref||'-')].join('\\n');
window.location.href='mailto:'+form.getAttribute('data-mailto')+'?subject='+encodeURIComponent('Airworthy: register interest')+'&body='+encodeURIComponent(body);
say('Your email app should open with your details filled in. Press send to register.');});})();
document.addEventListener('click',function(e){var b=e.target.closest('button[data-view]');if(!b)return;var v=b.getAttribute('data-view');
document.querySelectorAll('[data-panel]').forEach(function(p){p.hidden=p.getAttribute('data-panel')!==v;});
var n=document.querySelector('[data-panel="'+v+'"] button[data-view="'+v+'"]');if(n)n.focus();});
</script>
</body>
</html>
`;

function main() {
  const src = fs.readFileSync(path.join(__dirname, 'page.dc.html'), 'utf8');
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'live-record.json'), 'utf8'));
  const endpoint = (require(path.join(ROOT, 'config.js')).INTEREST || {}).endpoint || '';
  const html = build({ src, record, endpoint });
  if (process.argv.includes('--check')) { console.log('Build OK, ' + html.length + ' bytes (not written).'); return; }
  fs.writeFileSync(path.join(ROOT, 'index.html'), html);
  console.log('Wrote index.html, ' + html.length + ' bytes, record ' + record.days[0][0] + ' to ' + record.days[record.days.length - 1][0] + '.');
}

if (require.main === module) main();
module.exports = { build };
