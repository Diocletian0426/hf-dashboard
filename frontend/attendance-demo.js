// -----------------------------------------------------------------------------
// DEV DEMO DATA — attendance page only. NOT part of the app.
//
// Off by default. Turn it on by adding ?demo=1 to the URL:
//     attendance.html?demo=1
//     attendance.html?demo=1&view=month&month=2026-08
//
// It replaces the three attendance READ commands with fakes so the page can be
// seen full — a crew across three sites, a month of days, and every state the
// table is supposed to handle (overtime, a missing punch out, a punch outside
// the fence, a shift left running overnight).
//
// IT WRITES NOTHING. No database call is made while this is on; the real
// Dash.* functions are shadowed for this page load only. The punch write path
// is not ours to touch (ATTENDANCE-HANDOFF §1), and test writes may only ever
// go against TEST-AVENGERS (§12) — so nothing here goes near either.
//
// Names are the Avengers test crew, the convention the real test rows already
// use, so a demo row can never be mistaken for a real worker.
//
// TO REMOVE BEFORE THE PILOT: delete this file and its <script> tag in
// attendance.html.
// -----------------------------------------------------------------------------
(function () {
  "use strict";

  if (new URLSearchParams(location.search).get("demo") !== "1") return;   // self-gate

  var SITES = [
    { id: "demo-site-1", code: "HF-SGR-004", name: "UMECH - RAWANG (DEMO)" },
    { id: "demo-site-2", code: "HF-KDH-002A", name: "MCS SIK BRIDGE 2 (DEMO)" },
    { id: "demo-site-3", code: "HF-JHR-001", name: "SA SETIA - ULU TIRAM (DEMO)" }
  ];

  var CREW = [
    { name: "Iron-Man (demo)",        site: 0, start: 8.0,  len: 9.2 },
    { name: "Captain America (demo)", site: 0, start: 7.9,  len: 10.8 },   // steady overtime
    { name: "Black Widow (demo)",     site: 0, start: 8.1,  len: 8.9 },
    { name: "Hulk (demo)",            site: 1, start: 7.75, len: 11.5 },   // heavy overtime
    { name: "Thor (demo)",            site: 1, start: 8.2,  len: 9.0 },
    { name: "Hawkeye (demo)",         site: 1, start: 8.0,  len: 7.4 },    // short days
    { name: "Falcon (demo)",          site: 2, start: 7.85, len: 9.6, company: "Hai Fu" },
    { name: "Scarlet Witch (demo)",   site: 2, start: 8.05, len: 9.1, company: "Hai Fu" }
  ];

  // A fixed wobble per worker per day — no Math.random, so a reload shows the
  // same month and a screenshot keeps matching the screen.
  function wobble(name, iso, spread) {
    var h = 0, str = name + iso;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 100000;
    return ((h % 1000) / 1000 - 0.5) * spread;
  }

  // hours from the day's midnight, as a real timestamp: minutes that round up
  // to 60 carry into the hour, and a time past 24:00 lands on the next day (a
  // night shift) — written as "16:60" or "33:24" they were not dates at all
  function stamp(iso, hours) {
    return new Date(Date.parse(iso + "T00:00:00+08:00") + Math.round(hours * 60) * 60000).toISOString();
  }

  function dayOf(iso) { return new Date(iso + "T00:00:00+08:00").getDay(); }

  // THE DEMO'S STAND-IN FOR THE DATABASE. The real page does no hours
  // arithmetic — every real row arrives priced by fn_shift_minutes (0091) as
  // working_minutes / ot_minutes. Fake rows have no database behind them, so
  // this prices them the way the server would, for the demo only. It is NOT a
  // second copy of the rule for the app: nothing outside ?demo=1 can reach it.
  function fakeServerPrice(inHours, outHours) {
    var start = Math.round(inHours * 60), end = Math.round(outHours * 60);
    if (end - start > 22 * 60) return null;                  // over the limit: unpriced
    // DB 0104: count from 08:00 (or the later punch-in), lunch out past 6 h,
    // 8 h normal, the rest overtime — by the total
    var span = Math.max(0, end - Math.max(start, 8 * 60));
    var worked = span > 6 * 60 ? span - 60 : span;
    return { working: Math.min(worked, 8 * 60), ot: Math.max(0, worked - 8 * 60) };
  }

  // ---- Remove Shift in the demo (DB 0128) -----------------------------------
  // Every demo row carries the 0128 shape (shifts[], removed_count, all_removed),
  // so the Remove Shift menu, drawer and panel can be tried with ?demo=1. Three
  // cases sit on DEMO_DAY, the last working day before today: a one-minute double
  // tap (Scarlet Witch), a real second shift in the evening (Captain America),
  // and a day already removed (Hawkeye). A removal lives in this page's memory
  // only — a reload brings every shift back.
  var DEMO_DAY = (function () {
    var d = new Date(Dash.todayKL() + "T00:00:00Z");
    do { d.setUTCDate(d.getUTCDate() - 1); } while (d.getUTCDay() === 0);
    return d.toISOString().slice(0, 10);
  })();
  var REMOVED = {};                                   // "staff|date|shift" -> { reason, by, at }
  REMOVED["demo-Hawkeye (demo)|" + DEMO_DAY + "|1"] = { reason: "Test Punch", by: "Nick Fury (demo)", at: DEMO_DAY + "T18:05:00+08:00" };
  function priceSpans(spans) {                        // the same demo pricing, over several shifts
    var total = 0;
    for (var i = 0; i < spans.length; i++) {
      if (spans[i][1] === null) return null;
      total += Math.max(0, Math.round(spans[i][1] * 60) - Math.max(Math.round(spans[i][0] * 60), 8 * 60));
    }
    var worked = total > 6 * 60 ? total - 60 : total;
    return { working: Math.min(worked, 8 * 60), ot: Math.max(0, worked - 8 * 60) };
  }
  function hoursOfStamp(ts, iso) {                    // a stamp back to hours of the work day
    var d = new Date(ts), base = new Date(iso + "T00:00:00+08:00");
    return (d - base) / 3600000;
  }

  // One worker's day. Sundays off, and a handful of scripted problem days so
  // every badge on the page has something to point at.
  function shiftFor(w, iso) {
    if (dayOf(iso) === 0) return null;                       // no Sunday work
    var dom = Number(iso.slice(8, 10));
    if ((dom + w.name.length) % 11 === 0) return null;       // the odd day off

    var inAt  = w.start + wobble(w.name, iso, 0.25);
    var len   = w.len + wobble(w.name, iso + "x", 1.2);
    var outAt = inAt + len;

    var siteRow = SITES[w.site];
    var price = fakeServerPrice(inAt, outAt);
    var row = {
      staff_id: "demo-" + w.name,      // real rows carry a uuid; the page keys on it
      working_minutes: price ? price.working : null,
      ot_minutes: price ? price.ot : null,
      company_code: w.company || "HF-BP",
      day_kind: dayOf(iso) === 6 && dom % 9 === 4 ? "rest" : "normal",   // the odd Saturday stands in for a rest day
      full_name: w.name,
      project_id: siteRow.id,
      project_name: siteRow.name,
      work_date: iso,
      first_in_at: stamp(iso, inAt),
      last_out_at: stamp(iso, outAt),
      in_count: 1,
      out_count: 1,
      hours_on_site: Math.round(len * 100) / 100,
      has_anomaly: false,
      overlong_shift: false
    };

    // forgot to punch out — the shift runs on and the day cannot be counted
    if (dom === 12 && w.name.indexOf("Hulk") === 0) {
      row.last_out_at = null; row.out_count = 0; row.hours_on_site = null;
      row.working_minutes = null; row.ot_minutes = null;      // open = unpriced
    }
    // punched out the next morning: the overlong flag's whole reason to exist
    if (dom === 19 && w.name.indexOf("Thor") === 0) {
      row.last_out_at = stamp(iso, 24 + 9.4);
      row.hours_on_site = Math.round((24 + 9.4 - inAt) * 100) / 100;
      row.long_shift = true;                                  // 0124/0126: over 16 h, waits for Confirm Attendance
      row.overlong_shift = false;                             // 0126 retired the old 22 h flag (always false now)
      row.working_minutes = null; row.ot_minutes = null;      // over the limit = unpriced
    }
    // punched from outside the fence
    if (dom % 7 === 3 && w.site === 2) row.has_anomaly = true;
    // moved to another site during the day (DB 0102): the day stays ONE row,
    // started here, ended there
    if (dom === 14 && w.name.indexOf("Iron") === 0) {
      var other = SITES[(w.site + 1) % SITES.length];
      row.out_project_id = other.id; row.out_project_name = other.name;
    }
    // still on site right now (today only)
    if (iso === Dash.todayKL() && w.name.indexOf("Falcon") === 0) {
      row.last_out_at = null; row.out_count = 0; row.hours_on_site = null;
      row.working_minutes = null; row.ot_minutes = null;
    }

    // 0128: the day's shifts — one, or the DEMO_DAY cases
    var spans = [[hoursOfStamp(row.first_in_at, iso), row.last_out_at ? hoursOfStamp(row.last_out_at, iso) : null]];
    if (iso === DEMO_DAY && w.name.indexOf("Scarlet") === 0) spans = [[inAt - 2 / 60, inAt - 1 / 60], [inAt, outAt]];   // a one-minute double tap first
    if (iso === DEMO_DAY && w.name.indexOf("Captain") === 0) spans = [[inAt, outAt], [19.5, 22.0]];                    // a real second shift
    row.shifts = spans.map(function (s, k) {
      var a = stamp(iso, s[0]), b = s[1] === null ? null : stamp(iso, s[1]);
      return { shift_no: k + 1, in_at: a, out_at: b, raw_in_at: a, raw_out_at: b, corrected: false, missed: false,
               entered_by_office: false, removed: false, removed_reason: null, removed_by_name: null, removed_at: null, _span: s };
    });
    row.shift_count = row.shifts.length;
    if (spans.length > 1) {
      var pm = priceSpans(spans);
      row.first_in_at = row.shifts[0].raw_in_at; row.last_out_at = row.shifts[row.shifts.length - 1].raw_out_at;
      row.in_count = row.out_count = spans.length;
      row.working_minutes = pm ? pm.working : null; row.ot_minutes = pm ? pm.ot : null;
    }
    // the office's removals, as 0128's view would price them
    var live = [];
    row.shifts.forEach(function (x) {
      var rm = REMOVED[row.staff_id + "|" + iso + "|" + x.shift_no];
      if (rm) { x.removed = true; x.removed_reason = rm.reason; x.removed_by_name = rm.by; x.removed_at = rm.at; }
      else live.push(x);
    });
    row.removed_count = row.shifts.length - live.length;
    row.all_removed = row.removed_count > 0 && live.length === 0;
    if (row.all_removed) {
      row.working_minutes = 0; row.ot_minutes = 0; row.first_in_at = null; row.last_out_at = null;
      row.in_count = 0; row.out_count = 0; row.has_anomaly = false;
    } else if (row.removed_count) {
      var pl = priceSpans(live.map(function (x) { return x._span; }));
      row.first_in_at = live[0].raw_in_at; row.last_out_at = live[live.length - 1].raw_out_at;
      row.in_count = row.out_count = live.length;
      row.working_minutes = pl ? pl.working : null; row.ot_minutes = pl ? pl.ot : null;
    }
    return row;
  }

  function punchesFor(row) {
    var out = [];
    var far = row.has_anomaly;
    if (row.shifts && (row.shifts.length > 1 || row.removed_count)) {     // 0128: each shift's own taps
      row.shifts.forEach(function (x) {
        [["in", x.raw_in_at], ["out", x.raw_out_at]].forEach(function (k) {
          if (!k[1]) return;
          out.push({ staff_id: row.staff_id, punched_by: "worker", synced_late: false, wrong_site: false,
                     punched_at: k[1], full_name: row.full_name, punch_type: k[0], project_name: row.project_name,
                     gps_lat: 3.3215, gps_lng: 101.5771, distance_m: 20, verification_status: "verified" });
        });
      });
      return out;
    }
    out.push({
      staff_id: row.staff_id, punched_by: "worker",
      // one late-synced tap, so its badge has a home; the "far" tap is a weak-signal
      // punch found near another site than the assigned one (the page shows the site
      // the punch was found at, never the assigned one: owner, 9 Dec 2026)
      synced_late: row.full_name.indexOf("Hawkeye") === 0,
      wrong_site: far, project_id: row.project_id,
      detected_project_id: far ? SITES[0].id : null, detected_project_code: far ? SITES[0].code : null,
      detected_project_name: far ? SITES[0].name : null, detected_distance_m: far ? 988 : null,
      punched_at: row.first_in_at, full_name: row.full_name, punch_type: "in",
      project_name: row.project_name,
      gps_lat: 3.3215 + wobble(row.full_name, row.work_date, 0.004),
      gps_lng: 101.5771 + wobble(row.full_name, row.work_date + "y", 0.004),
      distance_m: far ? 84709 : Math.round(12 + Math.abs(wobble(row.full_name, row.work_date, 60))),
      verification_status: far ? "low_accuracy" : "verified"
    });
    if (row.last_out_at) {
      // Black Widow's punch-outs are office-entered, Thor's are auto-closed —
      // the two kinds of punch the worker did NOT tap
      var office = row.full_name.indexOf("Black Widow") === 0;
      var system = row.full_name.indexOf("Thor") === 0 && !row.overlong_shift;
      out.push({
        staff_id: row.staff_id,
        punched_by: office ? "office" : system ? "system" : "worker",
        entered_by_name: office ? "Nick Fury (demo)" : null,
        entry_note: office ? "forgot phone, supervisor confirmed" : null,
        punched_at: row.last_out_at, full_name: row.full_name, punch_type: "out",
        project_name: row.project_name, project_id: row.project_id,
        gps_lat: 3.3216 + wobble(row.full_name, row.work_date + "o", 0.004),
        gps_lng: 101.5773 + wobble(row.full_name, row.work_date + "p", 0.004),
        // Hawkeye's punch-outs are outside every circle: filed at the nearest site, with its distance
        distance_m: row.full_name.indexOf("Hawkeye") === 0 ? 2202 : Math.round(15 + Math.abs(wobble(row.full_name, row.work_date + "o", 60))),
        verification_status: row.full_name.indexOf("Hawkeye") === 0 ? "outside_geofence" : "verified"
      });
    }
    return out;
  }

  function shiftsOn(iso, projectId) {
    var rows = [];
    CREW.forEach(function (w) {
      if (projectId && SITES[w.site].id !== projectId) return;
      var r = shiftFor(w, iso);
      if (r) rows.push(r);
    });
    return rows;
  }

  // ---- shadow the three read commands this page uses ------------------------
  var realShifts = Dash.getShifts;
  Dash.getShifts = async function (date, projectId) {
    return shiftsOn(date, projectId || null);
  };
  // The month view reads a whole range in one call when it can. Left alone,
  // that call would go to the REAL database and the demo month would show real
  // workers. Answer it from the same fake crew instead, day by day.
  Dash.getShiftsRange = async function (from, to, projectId) {
    var out = [], d = new Date(from + "T00:00:00Z"), end = new Date(to + "T00:00:00Z");
    for (; d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
      out = out.concat(shiftsOn(d.toISOString().slice(0, 10), projectId || null));
    }
    return out;
  };
  // the staff list is a real read too: the demo crew's own, with a role each
  // (More Filters) and no employee codes
  var ROLES = { "Iron-Man (demo)": "crane_operator", "Captain America (demo)": "site_supervisor", "Black Widow (demo)": "welder",
                "Hulk (demo)": "general_worker", "Thor (demo)": "boring_operator", "Hawkeye (demo)": "welder",
                "Falcon (demo)": "vibro_operator", "Scarlet Witch (demo)": "welder" };
  Dash.getManpowerBySite = async function () {
    return CREW.map(function (w) {
      return { staff_id: "demo-" + w.name, full_name: w.name, role: ROLES[w.name] || "general_worker", company: w.company || "HF-BP",
               employee_code: null, is_active: true, project_code: SITES[w.site].code, current_project_id: SITES[w.site].id };
    });
  };
  // the site picker's list: the demo's own three sites, not the real directory
  Dash.getProjectDirectory = async function () {
    return SITES.map(function (s) { return { project_id: s.id, project_code: s.code, project_name: s.name, status: "active" }; });
  };
  function dayPunches(date, projectId) {
    var out = [];
    shiftsOn(date, projectId || null).forEach(function (r) { out = out.concat(punchesFor(r)); });
    out.forEach(function (p) { p.punch_id = "demo-" + p.staff_id + "-" + p.punch_type + "-" + p.punched_at; });
    return out;
  }
  Dash.getRecentPunches = async function (date, projectId) {
    return dayPunches(date, projectId).sort(function (a, b) { return a.punched_at < b.punched_at ? 1 : -1; });  // newest first, as the real one does
  };
  // 0138: the punch photos. The worker's own taps carry one; Hawkeye is excused
  // (none), and Falcon's punch-in file is gone. The pictures are drawn here.
  Dash.getPunchPhotos = async function (date) {
    return dayPunches(date, null).map(function (p) {
      var own = p.punched_by === "worker", excused = p.full_name.indexOf("Hawkeye") === 0;
      var gone = p.full_name.indexOf("Falcon") === 0 && p.punch_type === "in";
      return { punch_id: p.punch_id, staff_id: p.staff_id, employee_code: "", full_name: p.full_name, project_name: p.project_name,
               punch_type: p.punch_type, punched_at: p.punched_at, photo: own && !excused ? "photo" : "not_needed",
               path: own && !excused ? (gone ? "gone/" : "ok/") + encodeURIComponent(p.punch_id) + ".jpg" : null };
    });
  };
  Dash.punchPhotoUrls = async function (paths) {
    var out = {};
    (paths || []).forEach(function (path) {
      if (path.indexOf("gone/") === 0) return;                      // a file that is gone gets no link
      var name = decodeURIComponent(path).replace(/^ok\/demo-demo-/, "").replace(/\.jpg$/, "");
      var hue = 0; for (var i = 0; i < name.length && name.charAt(i) !== "("; i++) hue = (hue * 7 + name.charCodeAt(i)) % 360;
      var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="640">' +
        '<rect width="100%" height="100%" fill="hsl(' + hue + ',45%,82%)"/>' +
        '<circle cx="240" cy="260" r="110" fill="hsl(' + hue + ',40%,55%)"/>' +
        '<rect x="90" y="400" width="300" height="240" rx="120" fill="hsl(' + hue + ',40%,55%)"/>' +
        '<text x="240" y="70" font-family="Georgia" font-size="22" text-anchor="middle" fill="#0f172a">' + name.slice(0, 34).replace(/[<&]/g, "") + "</text></svg>";
      out[path] = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
    return out;
  };
  // 0124 (15 Oct review): the payroll-close read the Download Excel panel asks —
  // two unpriced days this month, so the tick shows
  Dash.getUnpricedDays = async function (from, to) {
    var m = String(from || Dash.todayKL()).slice(0, 7);
    return [
      { staff_id: "demo-Hulk (demo)", employee_code: "", full_name: "Hulk (demo)", company_code: "HF-BP", work_date: m + "-12", why: "open" },
      { staff_id: "demo-Thor (demo)", employee_code: "", full_name: "Thor (demo)", company_code: "HF-BP", work_date: m + "-19", why: "overlong" }
    ].filter(function (u) { return (!from || u.work_date >= from) && (!to || u.work_date <= to); });
  };
  // 0124 (Koon Sheng's review, 15 Oct): the never-punched-out line counts the
  // queue — one Missing Punch-Out shift of Thor's, two days back
  Dash.getPunchExceptions = async function () {
    var d = new Date(Dash.todayKL() + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 2);
    var day = d.toISOString().slice(0, 10);
    return [{ kind: "missed", staff_id: "demo-Thor (demo)", employee_code: "", full_name: "Thor (demo)", company_code: "HF-BP",
              flexible_hours: false, project_id: SITES[0].id, project_name: SITES[0].name, work_date: day, shift_no: 1,
              in_at: day + "T07:55:00+08:00", out_at: null, hours: 0, off_site_out: false, worker_note: null,
              request_id: null, declared_out_at: null, request_pending: false }];
  };
  Dash.getOpenShifts = async function () { return []; };   // the old list: not asked once the queue answers
  Dash.getSitesMissingGeofence = async function () {
    return [{ project_name: SITES[1].name, active_workers_assigned: 3 }];
  };

  // 0128 in memory: remove, restore, and the before/after — nothing is written
  function demoRow(staffId, date) {
    var w = CREW.filter(function (c) { return "demo-" + c.name === staffId; })[0];
    return w ? shiftFor(w, date) : null;
  }
  function demoShift(staffId, date, n) {
    var r = demoRow(staffId, date);
    return r ? r.shifts.filter(function (x) { return x.shift_no === Number(n); })[0] || null : null;
  }
  Dash.removeShift = async function (staffId, date, n, reason) {
    var x = demoShift(staffId, date, n);
    if (!x) return { ok: false, code: "no_such_shift", message: "That shift is not on the record." };
    if (x.removed) return { ok: false, code: "already_removed", message: "That shift is already removed." };
    if (!String(reason || "").trim()) return { ok: false, code: "reason_required", message: "Give the reason — the worker sees it." };
    if (!x.out_at && !x.missed) return { ok: false, code: "shift_open", message: "That shift is still open on the worker's phone." };
    REMOVED[staffId + "|" + date + "|" + Number(n)] = { reason: String(reason).trim(), by: "You (demo)", at: new Date().toISOString() };
    var r = demoRow(staffId, date);
    return { ok: true, work_date: date, shift_no: Number(n), working_minutes: r.working_minutes, ot_minutes: r.ot_minutes };
  };
  Dash.restoreShift = async function (staffId, date, n) {
    var k = staffId + "|" + date + "|" + Number(n);
    if (!REMOVED[k]) return { ok: false, code: "not_removed", message: "That shift is not removed." };
    delete REMOVED[k];
    var r = demoRow(staffId, date);
    return { ok: true, work_date: date, shift_no: Number(n), working_minutes: r.working_minutes, ot_minutes: r.ot_minutes };
  };
  Dash.previewShiftRemoval = async function (staffId, date, n, action) {
    var k = staffId + "|" + date + "|" + Number(n), had = REMOVED[k];
    var b = demoRow(staffId, date);
    if (action === "restore") delete REMOVED[k]; else REMOVED[k] = { reason: "preview", by: "", at: "" };
    var a = demoRow(staffId, date);
    if (had) REMOVED[k] = had; else delete REMOVED[k];
    var pick = function (r) { return { working_minutes: r.working_minutes, ot_minutes: r.ot_minutes, day_kind: r.day_kind, all_removed: r.all_removed }; };
    return { ok: true, action: action || "remove", work_date: date, shift_no: Number(n), before: pick(b), after: pick(a), sunday: null };
  };
  // the demo crew is not in the database: every other office write stops here
  var DEMO_REFUSED = { ok: false, code: "demo", message: "Demo data — nothing is saved." };
  ["setDayCorrection", "clearDayCorrection", "acceptShiftAsPunched", "clearShiftAcceptance"].forEach(function (f) {
    Dash[f] = async function () { return DEMO_REFUSED; };
  });
  Dash.priceShift = async function () { return null; };
  // who has no punch that day (DB 0136 + 0143): three invented workers, so the grey rows and the count line can be seen
  Dash.getAttendanceGaps = async function (from) {
    var today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());
    var d = String(from).slice(0, 10), noWord = d === today ? "not_punched" : "absent";
    var row = function (name, code, co, status, site, extra) {
      return Object.assign({ staff_id: "demo-gap-" + code, full_name: name, employee_code: code, company_code: co, project_id: null, project_name: null,
        work_date: d, status: status, leave_type: null, half_day: false, leave_request_id: null, has_punch: false,
        last_site_id: site ? site.id : null, last_site_name: site ? site.name : null, last_punch_date: site ? "2026-10-13" : null }, extra || {});
    };
    return [row("Ant-Man (demo)", "DM-901", "HF-BP", noWord, SITES[0]), row("Wasp (demo)", "DM-902", "Hai Fu", noWord, SITES[1]),
            row("Groot (demo)", "DM-903", "HF-BP", noWord, null), row("Rocket (demo)", "DM-904", "Hai Fu", "on_leave", SITES[2], { leave_type: "annual" }),
            row("Nebula (demo)", "DM-905", "HF-BP", "leave_pending", SITES[0], { leave_type: "leave" })];
  };

  // a banner, so nobody mistakes this screen for the real one
  window.addEventListener("DOMContentLoaded", function () {
    var main = document.getElementById("main");
    if (!main) return;
    var b = document.createElement("div");
    b.className = "banner banner-amber";
    b.style.cssText = "margin:0 0 16px";
    b.innerHTML = "<strong>Demo data</strong> — this page is showing an invented crew so the " +
      "layout can be reviewed before the punch pilot starts. Nothing here is real and nothing " +
      "was written to the database. Drop <code>?demo=1</code> from the URL for the real page." +
      "<br><strong>Remove Shift</strong> — try it on " + DEMO_DAY + ": Scarlet Witch (a one-minute double tap), " +
      "Captain America (two real shifts), Hawkeye (already removed). A removal lasts until you reload.";
    main.insertBefore(b, main.querySelector(".att-when, .filters"));
  });

  console.log("[demo] attendance reads replaced with fake data. Nothing hits the database.");
  void realShifts;
})();
