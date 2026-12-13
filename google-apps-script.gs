/**
 * Talai Bagh wedding — Apps Script web app
 * Handles BOTH the RSVP form and the guest "wishes" feed, on the same sheet.
 *
 *  • RSVP (POST, no `type`)  -> appended to the FIRST tab (as before)
 *  • Wishes (POST type=message) -> appended to a "Messages" tab
 *  • Wishes feed (GET ?action=messages&callback=foo) -> JSONP list of recent wishes
 *
 * HOW TO DEPLOY (so the site can both write and read):
 *   1. Open your Google Sheet → Extensions → Apps Script.
 *   2. Replace the whole script with this file's contents and Save.
 *   3. Deploy → Manage deployments → edit your existing Web app deployment
 *      (pencil icon) → Version: "New version" → Deploy.  Keeping the same
 *      deployment preserves the /exec URL the site already uses, so you do
 *      NOT need to change RSVP_ENDPOINT in index.html.
 *      Execute as: Me.   Who has access: Anyone.
 *   (If you create a brand-new deployment instead, copy its new /exec URL
 *    into RSVP_ENDPOINT in index.html.)
 */

var MESSAGES_SHEET = 'Messages';   // guest wishes go here (this tab is created automatically)
var RSVP_SHEET     = '';           // Leave '' to use your existing RSVP tab (the first tab
                                   // that isn't "Messages"). OR, to be explicit, set it to the
                                   // exact name of your RSVP tab, e.g. 'Sheet1' or 'Responses'.
var MAX_FEED = 60;                 // how many recent wishes the site may pull
var DEDUP_WINDOW_MS = 60 * 1000;   // drop an identical name+message resubmitted within this window

// True if the same name + message was already saved within DEDUP_WINDOW_MS.
function isDuplicateWish_(sh, name, message) {
  var last = sh.getLastRow();
  if (last < 2) return false;
  var scan = Math.min(last - 1, 25);            // check only the most recent wishes
  var rows = sh.getRange(last - scan + 1, 1, scan, 3).getValues(); // Timestamp, Name, Message
  var cutoff = Date.now() - DEDUP_WINDOW_MS;
  for (var i = 0; i < rows.length; i++) {
    var ts = rows[i][0];
    var t = (ts instanceof Date) ? ts.getTime() : new Date(ts).getTime();
    if (t >= cutoff && String(rows[i][1]) === name && String(rows[i][2]) === message) return true;
  }
  return false;
}

// Picks the RSVP tab, kept strictly separate from the Messages tab.
function rsvpSheet_(ss) {
  if (RSVP_SHEET) {
    var byName = ss.getSheetByName(RSVP_SHEET);
    if (byName) return byName;
  }
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].getName() !== MESSAGES_SHEET) return sheets[i]; // first non-Messages tab
  }
  return sheets[0];
}

function doPost(e) {
  try {
    var p = (e && e.parameter) || {};
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if ((p.type || '') === 'message') {
      // --- Guest wishes -> the "Messages" tab ---
      var sh = ss.getSheetByName(MESSAGES_SHEET) || ss.insertSheet(MESSAGES_SHEET);
      if (sh.getLastRow() === 0) sh.appendRow(['Timestamp', 'Name', 'Message']);
      var nm = String(p.name || '').slice(0, 80);
      var msg = String(p.message || '').slice(0, 280);
      if (isDuplicateWish_(sh, nm, msg)) return ContentService.createTextOutput('ok'); // skip dup within 60s
      sh.appendRow([new Date(), nm, msg]);
      return ContentService.createTextOutput('ok');
    }

    // --- RSVP -> your existing RSVP tab (never the Messages tab) ---
    var rs = rsvpSheet_(ss);
    rs.appendRow([
      new Date(),
      p.name || '',
      p.attend || '',
      p.guests || '',
      p.celebrations || '',
      p.note || ''
    ]);
    return ContentService.createTextOutput('ok');
  } catch (err) {
    return ContentService.createTextOutput('error');
  }
}

function doGet(e) {
  var p = (e && e.parameter) || {};

  if ((p.action || '') === 'messages') {
    var out = [];
    try {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var sh = ss.getSheetByName(MESSAGES_SHEET);
      if (sh && sh.getLastRow() > 1) {
        var take = Math.min(sh.getLastRow() - 1, MAX_FEED);
        var rows = sh.getRange(sh.getLastRow() - take + 1, 2, take, 2).getValues(); // Name, Message
        out = rows
          .map(function (r) { return { name: String(r[0] || ''), message: String(r[1] || '') }; })
          .filter(function (r) { return r.message; });
      }
    } catch (err) {}

    var json = JSON.stringify(out);
    if (p.callback) {
      // JSONP — the site loads this via a <script> tag, which dodges CORS.
      return ContentService
        .createTextOutput(p.callback + '(' + json + ')')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
  }

  return ContentService.createTextOutput('ok');
}
