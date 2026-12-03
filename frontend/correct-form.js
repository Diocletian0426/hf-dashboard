// -----------------------------------------------------------------------------
// correct-form.js — Rule The Times: the office's correction form, shared.
//
// One ruling, two times, a reason the worker reads. The Exceptions page uses
// it inside a row's panel (15 Oct review: no more hopping to the Attendance
// page to rule a time). The Attendance page's Correct Hours form is the same
// shape and switches to this file in its next change, so the rule lives in
// one place. This file is pure: it builds HTML from a shift and reads the
// answer back. The page that owns the elements wires the clicks and calls
// Dash.setDayCorrection.
//
//   var spec = { id: "k1", workDate: "2026-10-14",
//                inAt: <ISO tap>, outAt: <ISO tap or null>,
//                officialInAt, officialOutAt, adjusted };    // the ruling already standing, if any
//   var form = CorrectForm.start(spec);                       // { tIn, tOut, next, why }
//   el.innerHTML = CorrectForm.html(spec, form, { busy, err, invalid, saveLabel });
//   var got = CorrectForm.read(spec, form);                   // { inISO, outISO, why } | { error, field }
//
// Inputs carry data-cf="tIn|tOut|next|why"; the reason chips data-cf-reason;
// the buttons data-cf-save / data-cf-cancel. The page keeps `form` in its own
// state and updates it on input, so a re-render never loses what was typed.
//
// THE NEXT-DAY GUARD (owner, 1 Dec 2026). A worker who forgot to punch out and
// tapped out the next morning opened this form with "Punch Out Was The Next
// Day" already ticked; the office typed the real finish (6:00 PM) and saved a
// 37-hour day, six times in November 2026. Three things stop it, all in this file:
//   1. typing a new Punch Out time UNTICKS the box, unless the office ticked
//      it itself or an office ruling already stands on the next day. A real
//      overnight finish takes one deliberate tick.          -> touch()
//   2. the result is always on screen: "Ends Fri, 6 Nov, 6:00 PM · 37 h".
//                                                            -> resultHtml() / paint()
//   3. a ruling longer than LONG_HOURS is held on the first Save and says
//      so; the second Save sends it.                         -> read()
// The page calls touch() then paint() after storing a typed value.
//
// WHAT GOES TO THE DATABASE (the Attendance page's rule, kept): only the end
// that was changed. An end left as the worker's tap goes as null ("keep the
// tap"); an end the office ruled on before goes as that ruling, because a
// save replaces the whole correction and would otherwise drop it.
// -----------------------------------------------------------------------------
(function () {
  "use strict";

  var REASONS = ["Forgot To Punch Out", "Forgot To Punch In", "Phone Problem", "Punched At The Wrong Time"];
  var LONG_HOURS = 16;                   // a ruled day longer than this is confirmed before it is saved

  var KL = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur", hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  function parts(ts) {
    if (!ts) return null;
    var d = new Date(ts);
    if (isNaN(d)) return null;
    var p = {};
    KL.formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    if (p.hour === "24") p.hour = "00";
    return p;
  }
  function klDate(ts) { var p = parts(ts); return p ? p.year + "-" + p.month + "-" + p.day : ""; }
  function klHHMM(ts) { var p = parts(ts); return p ? p.hour + ":" + p.minute : ""; }
  function addDays(iso, n) {
    var d = new Date(iso + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function nextDay(ts, workDate) { var d = klDate(ts); return !!d && d > String(workDate).slice(0, 10); }

  // the time standing on each end: the office's ruling if one stands, else the tap
  function standing(spec) {
    var same = function (a, b) { return a && b && new Date(a).getTime() === new Date(b).getTime(); };
    var rIn  = spec.adjusted && spec.officialInAt  && !same(spec.officialInAt,  spec.inAt)  ? spec.officialInAt  : null;
    var rOut = spec.adjusted && spec.officialOutAt && !same(spec.officialOutAt, spec.outAt) ? spec.officialOutAt : null;
    return { ruledIn: rIn, ruledOut: rOut, inAt: rIn || spec.inAt || null, outAt: rOut || spec.outAt || null };
  }

  // the chips in the day's order (owner, 27 Oct 2026): the reason the worker's
  // own taps point to comes first — no punch-out, no punch-in, or both there
  // and one of them wrong. spec.inAt / spec.outAt are the taps.
  function reasonsFor(spec) {
    var first = !spec.outAt ? "Forgot To Punch Out" : !spec.inAt ? "Forgot To Punch In" : "Punched At The Wrong Time";
    return [first].concat(REASONS.filter(function (r) { return r !== first; }));
  }

  function start(spec) {
    var s = standing(spec);
    return { tIn: klHHMM(s.inAt), tOut: klHHMM(s.outAt), next: nextDay(s.outAt, spec.workDate), why: "" };
  }

  // the two ends as they would be saved: a changed end from the form, else what stands
  function ends(spec, form) {
    var s = standing(spec), date = String(spec.workDate).slice(0, 10);
    var tIn = form.tIn || "", tOut = form.tOut || "", next = !!form.next;
    var inNew  = (tIn && tIn !== klHHMM(s.inAt)) ? date + "T" + tIn + ":00+08:00" : null;
    var outNew = (tOut && (tOut !== klHHMM(s.outAt) || next !== nextDay(s.outAt, date)))
      ? (next ? addDays(date, 1) : date) + "T" + tOut + ":00+08:00" : null;
    return { inNew: inNew, outNew: outNew, inAt: inNew || s.inAt, outAt: outNew || s.outAt, s: s };
  }

  var END_WORDS = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", weekday: "short", day: "numeric",
    month: "short", hour: "numeric", minute: "2-digit", hour12: true });
  function hoursWords(h) {
    var mins = Math.round(h * 60), hh = Math.floor(mins / 60), mm = mins % 60;
    return hh + " h" + (mm ? " " + mm + " min" : "");
  }
  // what the ruling on screen comes to: null while an end is missing or the pair does not read
  function result(spec, form) {
    var e = ends(spec, form);
    if (!e.inAt || !e.outAt) return null;
    var hours = (new Date(e.outAt).getTime() - new Date(e.inAt).getTime()) / 3600000;
    if (!(hours > 0)) return null;
    var end = END_WORDS.format(new Date(e.outAt)).replace(/\b(am|pm)\b/i, function (m) { return m.toUpperCase(); });
    return { hours: hours, isLong: hours > LONG_HOURS, end: end, text: "Ends " + end + " · " + hoursWords(hours) };
  }
  function resultHtml(spec, form) {
    var r = result(spec, form);
    return '<p class="cf-result' + (r && r.isLong ? " is-long" : "") + '" data-cf-result>' + esc(r ? r.text : "") + "</p>";
  }

  // after the page stored a typed value (key = tIn | tOut | next | why): the guard's first rule.
  // Returns true when it changed the tick, so the page repaints the box (paint does).
  function touch(spec, form, key) {
    if (key === "why") return false;
    form.longOk = false;                               // the times moved: a long day is asked about again
    if (key === "next") { form.nextTouched = true; return false; }
    if (key !== "tOut" || form.nextTouched) return false;
    var s = standing(spec), was = !!form.next, tOut = form.tOut || "";
    // a ruling the office itself placed on the next day keeps its tick; the worker's
    // own late tap does not: a new time is the same day until someone says otherwise
    var officeNext = !!s.ruledOut && nextDay(s.ruledOut, spec.workDate);
    form.next = (!tOut || tOut === klHHMM(s.outAt)) ? nextDay(s.outAt, spec.workDate) : officeNext;
    return was !== form.next;
  }

  // put the form's state back on its elements without redrawing them (focus stays)
  function paint(root, spec, form) {
    if (!root || !root.querySelector) return;
    var box = root.querySelector('[data-cf="next"]');
    if (box && box.checked !== !!form.next) box.checked = !!form.next;
    var line = root.querySelector("[data-cf-result]");
    if (line) {
      var r = result(spec, form);
      line.textContent = r ? r.text : "";
      line.classList.toggle("is-long", !!(r && r.isLong));
    }
  }

  function html(spec, form, ui) {
    ui = ui || {};
    var dis = ui.busy ? " disabled" : "";
    var bad = function (f) { return ui.invalid === f ? ' aria-invalid="true"' : ""; };
    return '<div class="cf" data-cf-id="' + esc(spec.id) + '">' +
      '<div class="cf-times">' +
        '<label>Punch In<input type="time" data-cf="tIn" step="60" value="' + esc(form.tIn) + '"' + bad("tIn") + dis + "></label>" +
        '<label>Punch Out<input type="time" data-cf="tOut" step="60" value="' + esc(form.tOut) + '"' + bad("tOut") + dis + "></label>" +
        '<label class="cf-next"><input type="checkbox" data-cf="next"' + (form.next ? " checked" : "") + dis +
          "> Punch Out Was The Next Day</label>" +
      "</div>" +
      resultHtml(spec, form) +
      '<div class="cf-reasons">' + REASONS.map(function (r) {
        return '<button type="button" data-cf-reason="' + esc(r) + '"' + dis + ">" + esc(r) + "</button>";
      }).join("") + "</div>" +
      '<label class="cf-why">Reason (required)' +
        '<input type="text" data-cf="why" maxlength="500" autocomplete="off" value="' + esc(form.why) + '"' +
        ' placeholder="press a reason above, or write it"' + bad("why") + dis + "></label>" +
      '<div class="cf-err" role="alert">' + esc(ui.err || "") + "</div>" +
      '<div class="cf-actions">' +
        '<button type="button" class="btn btn-primary" data-cf-save' + dis + ">" +
          (ui.busy ? "Saving…" : esc(ui.saveLabel || "Save Ruling")) + "</button>" +
        '<button type="button" class="btn" data-cf-cancel' + dis + ">Cancel</button>" +
        '<span class="muted">The worker will see this reason. Malaysia time.</span>' +
      "</div>" +
    "</div>";
  }

  function read(spec, form) {
    var s = standing(spec), date = String(spec.workDate).slice(0, 10);
    var tIn = form.tIn || "", tOut = form.tOut || "", next = !!form.next, why = String(form.why || "").trim();
    var inISO  = (tIn && tIn !== klHHMM(s.inAt)) ? date + "T" + tIn + ":00+08:00" : s.ruledIn;
    var outISO = (tOut && (tOut !== klHHMM(s.outAt) || next !== nextDay(s.outAt, date)))
      ? (next ? addDays(date, 1) : date) + "T" + tOut + ":00+08:00" : s.ruledOut;
    if (!inISO && !outISO) {
      return { error: "Nothing has been changed yet. Change the time that is wrong, then save.", field: tOut ? "tIn" : "tOut" };
    }
    if (tIn && tOut && !next && tOut <= tIn) {
      return { error: "Punch Out is not after Punch In. If the worker finished after midnight, tick Punch Out Was The Next Day.", field: "tOut" };
    }
    if (!why) return { error: "Give a reason. The worker reads it in their app.", field: "why" };
    // the guard's third rule: a long day is held once and said aloud. form.longOk is
    // set here and cleared by touch() when a time moves, so the next Save sends it.
    var res = result(spec, form);
    if (res && res.isLong && !form.longOk) {
      form.longOk = true;
      return { error: "This makes a " + hoursWords(res.hours) + " day, ending " + res.end + ". Press Save again if that is right.",
               field: "tOut", confirm: true };
    }
    return { inISO: inISO, outISO: outISO, why: why };
  }

  window.CorrectForm = { REASONS: REASONS, reasonsFor: reasonsFor, start: start, html: html, read: read, standing: standing,
                         klHHMM: klHHMM, klDate: klDate,
                         LONG_HOURS: LONG_HOURS, result: result, resultHtml: resultHtml, touch: touch, paint: paint };
})();
