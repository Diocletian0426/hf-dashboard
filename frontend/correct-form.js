// -----------------------------------------------------------------------------
// correct-form.js — Correct Times: the office's correction form, shared.
//
// One ruling, two times, a reason the worker reads. The Attendance Issues page uses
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
// THE FINISH DATE IS CHOSEN, NOT TICKED (owner, 3 Dec 2026, on the outside review).
// The tick box is gone. The form shows the two possible finish dates, each with
// the length of day it gives ("Thu 5 Nov · 13 h" / "Fri 6 Nov · 37 h"), and the
// office picks one.                                          -> dateChoiceHtml()
//   * form.next is true (the next day), false (the same day) or NULL: a new
//     Punch Out time was typed where the worker's own tap sat on the next day,
//     so neither date can be assumed. Save then asks for the date.  -> touch() / read()
//   * the result line is large, yellow over WARN_HOURS and red over RED_HOURS;
//     a day over LONG_HOURS is still held on the first Save (form only: the
//     database's own limit stays 48 hours, owner 3 Dec 2026).
//   * pricedHtml() / paintPriced(): the working hours and overtime the ruling
//     would give, asked of the database by the page (Dash.priceShift).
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
  var WARN_HOURS = 16, RED_HOURS = 20;   // the result line: yellow over 16 h, red over 20 h (owner, 3 Dec 2026)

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
    // a new finish time with no date chosen yet: there is no end to show or to save
    if (needsDate(spec, form)) return { inNew: inNew, outNew: null, inAt: inNew || s.inAt, outAt: null, s: s, needDate: true };
    var outNew = (tOut && (tOut !== klHHMM(s.outAt) || next !== nextDay(s.outAt, date)))
      ? (next ? addDays(date, 1) : date) + "T" + tOut + ":00+08:00" : null;
    return { inNew: inNew, outNew: outNew, inAt: inNew || s.inAt, outAt: outNew || s.outAt, s: s };
  }
  // true while the office typed a new Punch Out time and has not said which day it ends on
  function needsDate(spec, form) {
    return form.next === null && !!form.tOut && form.tOut !== klHHMM(standing(spec).outAt);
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
    if (e.needDate) return { needDate: true, level: "ask", text: "Choose The Finish Date" };
    if (!e.inAt || !e.outAt) return null;
    var hours = (new Date(e.outAt).getTime() - new Date(e.inAt).getTime()) / 3600000;
    if (!(hours > 0)) return null;
    var end = END_WORDS.format(new Date(e.outAt)).replace(/\b(am|pm)\b/i, function (m) { return m.toUpperCase(); });
    return { hours: hours, isLong: hours > LONG_HOURS, level: hours > RED_HOURS ? "red" : hours > WARN_HOURS ? "warn" : "",
             end: end, text: "Ends " + end + " · " + hoursWords(hours) };
  }
  function resultClass(r) {
    return "cf-result" + (r && r.level === "red" ? " is-long" : r && r.level === "warn" ? " is-warn" : r && r.level === "ask" ? " is-ask" : "");
  }
  function resultHtml(spec, form) {
    var r = result(spec, form);
    return '<p class="' + resultClass(r) + '" data-cf-result>' + esc(r ? r.text : "") + "</p>";
  }

  // ---- the finish date: two choices, each with the day it would make ----
  var DAY_WORDS = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
  function dayWords(iso) { return DAY_WORDS.format(new Date(iso + "T00:00:00Z")).replace(",", ""); }
  // how long the day would be with the finish on the work-day (next = false) or the day after (true); "" if it does not read
  function optionHours(spec, form, next) {
    var r = result(spec, { tIn: form.tIn, tOut: form.tOut, next: next });
    return r && r.hours ? { words: hoursWords(r.hours), level: r.level } : null;
  }
  function optionText(spec, form, next) {
    var date = String(spec.workDate).slice(0, 10), o = optionHours(spec, form, next);
    return dayWords(next ? addDays(date, 1) : date) + (o ? " · " + o.words : "");
  }
  function optionClass(spec, form, next) {
    var o = optionHours(spec, form, next);
    return "cf-day" + (o && o.level === "red" ? " is-long" : o && o.level === "warn" ? " is-warn" : "") + (!o && form.tOut ? " is-off" : "");
  }
  function dateChoiceHtml(spec, form, dis) {
    var name = "cf-day-" + String(spec.id == null ? "x" : spec.id).replace(/[^A-Za-z0-9_-]/g, "");
    var one = function (next) {
      return '<label class="' + optionClass(spec, form, next) + '" data-cf-day="' + (next ? "1" : "0") + '">' +
        '<input type="radio" name="' + esc(name) + '" data-cf="next" value="' + (next ? "1" : "0") + '"' +
        (form.next === next ? " checked" : "") + (dis || "") + "> <span>" + esc(optionText(spec, form, next)) + "</span></label>";
    };
    return '<div class="cf-days" role="radiogroup" aria-label="Finish Date"><span class="cf-days-k">Finish Date</span>' + one(false) + one(true) + "</div>";
  }
  // what the page stores for a data-cf="next" input (a radio now; a tick box in an older page)
  function nextFromInput(el) {
    if (!el) return null;
    return el.type === "radio" ? el.value === "1" : !!el.checked;
  }

  // ---- the hours the ruling would pay (the page asks the database: Dash.priceShift) ----
  // p = a price_shift row | "pending" | null (nothing to show)
  function pricedText(p) {
    if (p === "pending") return "Pricing\u2026";
    if (!p || typeof p !== "object") return "";
    if (p.working_minutes === null || p.working_minutes === undefined) return "No Figure For These Times";
    var parts = ["Working " + hoursWords(Number(p.working_minutes) / 60)];
    if (Number(p.ot_minutes || 0) > 0) parts.push("Overtime " + hoursWords(Number(p.ot_minutes) / 60));
    if (Number(p.rest_minutes || 0) > 0) parts.push("Rest Day " + hoursWords(Number(p.rest_minutes) / 60));
    if (Number(p.holiday_minutes || 0) > 0) parts.push("Holiday " + hoursWords(Number(p.holiday_minutes) / 60));
    if (parts.length === 1) parts.push("No Overtime");
    return parts.join(" · ");
  }
  function pricedHtml(p) { return '<p class="cf-priced" data-cf-priced>' + esc(pricedText(p)) + "</p>"; }
  function paintPriced(root, p) {
    var el = root && root.querySelector ? root.querySelector("[data-cf-priced]") : null;
    if (el) el.textContent = pricedText(p);
  }
  // the pair of times to price, or null while the form does not read (a stand-in reason: a missing reason stops a save, not the figure)
  function pair(spec, form) {
    var e = ends(spec, form);
    if (e.needDate || !e.inAt || !e.outAt || !(e.inNew || e.outNew)) return null;
    if (!(new Date(e.outAt).getTime() > new Date(e.inAt).getTime())) return null;
    return { inISO: e.inAt, outISO: e.outAt };
  }

  // after the page stored a typed value (key = tIn | tOut | next | why): the guard's first rule.
  // Returns true when it changed the tick, so the page repaints the box (paint does).
  function touch(spec, form, key) {
    if (key === "why") return false;
    form.longOk = false;                               // the times moved: a long day is asked about again
    if (key === "next") { form.nextTouched = true; return false; }
    if (key !== "tOut" || form.nextTouched) return false;
    var s = standing(spec), was = !!form.next, tOut = form.tOut || "";
    // a ruling the office itself placed on the next day keeps its date. The worker's
    // own late tap does not: where his tap sat on the next day, a new time could mean
    // either day, so the date is left unchosen (null) and Save asks for it. Where his
    // tap was on the work-day (or missing), a new time is that same day.
    var officeNext = !!s.ruledOut && nextDay(s.ruledOut, spec.workDate);
    var tapNext = !s.ruledOut && nextDay(s.outAt, spec.workDate);
    form.next = (!tOut || tOut === klHHMM(s.outAt)) ? nextDay(s.outAt, spec.workDate) : officeNext ? true : tapNext ? null : false;
    return was !== !!form.next || form.next === null;
  }

  // put the form's state back on its elements without redrawing them (focus stays)
  function paint(root, spec, form) {
    if (!root || !root.querySelector) return;
    Array.prototype.forEach.call(root.querySelectorAll("[data-cf-day]"), function (lab) {
      var next = lab.getAttribute("data-cf-day") === "1", inp = lab.querySelector("input"), sp = lab.querySelector("span");
      if (inp && inp.checked !== (form.next === next)) inp.checked = form.next === next;
      if (sp) sp.textContent = optionText(spec, form, next);
      lab.className = optionClass(spec, form, next);
    });
    var box = root.querySelector('input[type="checkbox"][data-cf="next"]');     // an older page's tick box
    if (box && box.checked !== !!form.next) box.checked = !!form.next;
    var line = root.querySelector("[data-cf-result]");
    if (line) {
      var r = result(spec, form);
      line.textContent = r ? r.text : "";
      line.className = resultClass(r);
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
      "</div>" +
      dateChoiceHtml(spec, form, dis) +
      resultHtml(spec, form) +
      pricedHtml(ui.priced) +
      '<div class="cf-reasons">' + REASONS.map(function (r) {
        return '<button type="button" data-cf-reason="' + esc(r) + '"' + dis + ">" + esc(r) + "</button>";
      }).join("") + "</div>" +
      '<label class="cf-why">Reason (required)' +
        '<input type="text" data-cf="why" maxlength="500" autocomplete="off" value="' + esc(form.why) + '"' +
        ' placeholder="press a reason above, or write it"' + bad("why") + dis + "></label>" +
      '<div class="cf-err" role="alert">' + esc(ui.err || "") + "</div>" +
      '<div class="cf-actions">' +
        '<button type="button" class="btn btn-primary" data-cf-save' + dis + ">" +
          (ui.busy ? "Saving…" : esc(ui.saveLabel || "Save Correction")) + "</button>" +
        '<button type="button" class="btn" data-cf-cancel' + dis + ">Cancel</button>" +
        '<span class="muted">The worker will see this reason. Malaysia time.</span>' +
      "</div>" +
    "</div>";
  }

  function read(spec, form) {
    var s = standing(spec), date = String(spec.workDate).slice(0, 10);
    var tIn = form.tIn || "", tOut = form.tOut || "", next = !!form.next, why = String(form.why || "").trim();
    if (needsDate(spec, form)) return { error: "Choose the finish date: the same day or the next day.", field: "next" };
    var inISO  = (tIn && tIn !== klHHMM(s.inAt)) ? date + "T" + tIn + ":00+08:00" : s.ruledIn;
    var outISO = (tOut && (tOut !== klHHMM(s.outAt) || next !== nextDay(s.outAt, date)))
      ? (next ? addDays(date, 1) : date) + "T" + tOut + ":00+08:00" : s.ruledOut;
    if (!inISO && !outISO) {
      return { error: "Nothing has been changed yet. Change the time that is wrong, then save.", field: tOut ? "tIn" : "tOut" };
    }
    if (tIn && tOut && !next && tOut <= tIn) {
      return { error: "Punch Out is not after Punch In. If the worker finished after midnight, choose the next day as the finish date.", field: "tOut" };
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
                         LONG_HOURS: LONG_HOURS, WARN_HOURS: WARN_HOURS, RED_HOURS: RED_HOURS,
                         result: result, resultHtml: resultHtml, touch: touch, paint: paint,
                         dateChoiceHtml: dateChoiceHtml, nextFromInput: nextFromInput, needsDate: needsDate,
                         pricedHtml: pricedHtml, paintPriced: paintPriced, pricedText: pricedText, pair: pair };
})();
