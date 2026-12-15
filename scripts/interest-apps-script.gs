/**
 * Cash-Flow Strategy: register-interest form -> Google Sheet.
 *
 * Setup (one time, about 5 minutes):
 *  1. Open the Google Sheet that should hold the responses.
 *  2. Extensions -> Apps Script. Delete what is there, paste this whole file, save.
 *  3. Deploy -> New deployment -> type "Web app".
 *       Execute as: Me        Who has access: Anyone
 *     Deploy, approve the permissions, and copy the Web app URL (ends in /exec).
 *  4. Put that URL in config.js -> INTEREST.endpoint and push (or send it to Claude).
 *
 * After editing this script later, use Deploy -> Manage deployments -> Edit -> New version,
 * so the same URL keeps working.
 */

const NOTIFY_EMAIL = 'info@ekantikcapital.com'; // '' to turn off the email on each new response
const FIELDS = ['received_at', 'name', 'email', 'phone', 'portfolio_size', 'timing', 'message', 'acknowledged', 'ref', 'page'];

function doPost(e) {
  const p = (e && e.parameter) || {};
  if (p._gotcha) return json_({ ok: true }); // bot trap: pretend success, store nothing
  if (!p.name || !p.email || !p.portfolio_size || p.acknowledged !== 'yes') {
    return json_({ ok: false, error: 'missing_fields' });
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheets()[0]; // responses go to the first tab
    if (sh.getLastRow() === 0) {
      sh.appendRow(FIELDS);
      sh.setFrozenRows(1);
    }
    sh.appendRow([new Date()].concat(FIELDS.slice(1).map(f => clean_(p[f]))));
  } finally {
    lock.releaseLock();
  }
  if (NOTIFY_EMAIL) {
    try {
      MailApp.sendEmail(NOTIFY_EMAIL, 'New interest: ' + clean_(p.name) + ' (' + clean_(p.portfolio_size) + ')',
        FIELDS.slice(1).map(f => f + ': ' + clean_(p[f])).join('\n'));
    } catch (err) { /* the row is saved even if the email fails */ }
  }
  return json_({ ok: true });
}

// A quick check that the deployment is live: open the /exec URL in a browser.
function doGet() {
  return json_({ ok: true, service: 'cash-flow interest form' });
}

// Plain text only, length-limited, and never interpreted as a spreadsheet formula.
function clean_(v) {
  return String(v == null ? '' : v).slice(0, 2000).replace(/^[=+\-@]/, "'$&");
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
