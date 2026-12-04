/* =============================================================================
   HF Dashboard — SHARED SHELL (left rail + login guard + page access gates)
   =============================================================================
   Every page (except login.html) includes this AFTER the engine and has:
     <header id="nav"></header>   <- the rail + top bar are injected here
     <main id="main"> ... </main> <- replaced with a notice if access is denied

   What gets injected:
     .rail    — fixed left column: brand, the primary links, sign out
     .topbar  — to the rail's right: burger (phones), global site search,
                account menu (name, job, Change Password, Sign Out)
     .ctxbar  — ONLY on project-scoped pages (project/piles/claims):
                "Projects › [project switcher]  Hub | Piles | Claims"

   PAGE ACCESS (permissions, via Dash.getMyAccess() / Dash.can()):
     - PAGE_ACCESS maps every page to the permission that opens it.
     - DEFAULT-CLOSED: a page not listed is refused for everyone.
     - Before migration 0062 (legacy mode) the old designation rule is
       reproduced exactly, so shipping this frontend ahead of the database
       work changes nothing anyone can see.
   NOTE: for view-only pages this is a convenience layer — the real lock is in
   the database (grants + RLS). Write actions get their own database-side
   permission checks.

   This file deliberately does NOT use window.UI — attendance.html (owned by
   the attendance collaborator, never edited here) loads shell without ui.js.
   ============================================================================= */
(function () {
  "use strict";

  // Rail icons: hand-drawn 24x24 strokes. shell.js must stay dependency-free
  // (attendance.html loads it WITHOUT ui.js), so they live here, not in UI.
  var ICONS = {
    overview:   '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/>' +
                '<rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
    projects:   '<path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h4l2 2.4h8a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18z"/>',
    issues:     '<path d="M12 4.6 20.6 19.5H3.4z"/><path d="M12 10v4.2"/><path d="M12 17.2v.4"/>',
    machines:   '<rect x="2.6" y="12.6" width="10" height="6" rx="1.5"/><path d="M12.6 15.2h3.6l3-5.6"/>' +
                '<path d="M19.2 9.6h2.2"/><circle cx="6" cy="20.4" r="1.4"/><circle cx="15.6" cy="20.4" r="1.4"/>',
    // a spanner — the tooling store (augers, buckets, casings), not the fleet
    tooling:    '<path d="M15.2 3.6a5 5 0 0 0-4.4 7.3l-6.6 6.6a1.8 1.8 0 0 0 0 2.5 1.8 1.8 0 0 0 2.5 0' +
                'l6.6-6.6a5 5 0 0 0 7.3-4.4c0-.6-.1-1.2-.3-1.8l-3.2 3.2-2.6-.7-.7-2.6 3.2-3.2' +
                'c-.6-.2-1.2-.3-1.8-.3z"/>',
    // a parcel — what is on its way to a site, not what is already parked there
    delivery:   '<path d="M12 3.2 20.4 7.4v9.2L12 20.8 3.6 16.6V7.4z"/>' +
                '<path d="M3.6 7.4 12 11.6l8.4-4.2"/><path d="M12 11.6v9.2"/>',
    manpower:   '<circle cx="9" cy="7.4" r="3"/><path d="M3.5 20c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5"/>' +
                '<circle cx="17.2" cy="9" r="2.2"/><path d="M17.2 13.4c2.3 0 4.2 1.9 4.2 4.2"/>',
    attendance: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 9.5h17"/>' +
                '<path d="M8 3.5v3M16 3.5v3"/><path d="M8.8 14.6l2 2 3.6-3.8"/>',
    // a clipboard — a worker's written ask, waiting for the office's ruling
    requests:   '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5V3h6v1.5"/>' +
                '<path d="M8.5 10h7M8.5 13.5h7M8.5 17h4"/>',
    // a warning triangle — the shifts the punch system could not settle itself
    leave:      '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M9 15l2 2 4-4"/>',
    exceptions: '<path d="M12 4 3.2 19.3h17.6z"/><path d="M12 10v4.2"/><path d="M12 16.9v.2"/>',
    tests:     '<path d="M9.5 3.5v6.2L4.7 18a1.6 1.6 0 0 0 1.4 2.5h11.8a1.6 1.6 0 0 0 1.4-2.5l-4.8-8.3V3.5"/>' +
                '<path d="M8.6 3.5h6.8"/><path d="M7.6 14.5h8.8"/>',
    // a core sample with its strata lines — the bore log itself
    borelogs:   '<rect x="7" y="3.5" width="10" height="17" rx="2"/>' +
                '<path d="M7 8.5h10M7 12.5h10M7 16.5h10"/>',
    // an ID card — accounts and what each one may do
    users:      '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10.5" r="2.2"/>' +
                '<path d="M5.8 16.5c0-1.8 1.4-3.2 3.2-3.2s3.2 1.4 3.2 3.2"/><path d="M14.5 9.5h4M14.5 13h4"/>',
    signout:    '<path d="M14.5 8V5.5A1.5 1.5 0 0 0 13 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H13a1.5 1.5 0 0 0 1.5-1.5V16"/>' +
                '<path d="M9.5 12h11"/><path d="M17.5 8.8 20.7 12l-3.2 3.2"/>',
    search:     '<circle cx="11" cy="11" r="6.5"/><path d="M15.8 15.8 20.5 20.5"/>'
  };
  function icon(name) {
    return '<svg class="ric" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
           'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + "</svg>";
  }

  var NAV_LINKS = [
    { href: "index.html",           label: "Overview",        icon: "overview"   },
    { href: "projects.html",        label: "Projects",        icon: "projects"   },
    { href: "issues.html",          label: "Issues",          icon: "issues"     },
    { href: "machines.html",        label: "Machines",        icon: "machines"   },
    // the fleet's two neighbours: what tooling is where, and what is still
    // on its way to site. They sit under Machines because that is where the
    // office already goes to ask "what have we got, and where is it".
    { href: "tooling.html",         label: "Tooling",         icon: "tooling"    },
    { href: "delivery-status.html", label: "Delivery Status", icon: "delivery"   },
    { href: "manpower.html",        label: "Manpower",        icon: "manpower"   },
    // ONE entry for the four attendance pages (owner, 30 Nov 2026): Requests,
    // Exceptions and Leave are reached by the tabs at the top of the page
    // (initAttTabs below), not from the menu. The entry opens the first of
    // the four this login may open, and lights up on all of them.
    { href: "attendance.html",      label: "Attendance",      icon: "attendance", group: "att" },
    { href: "tests.html",           label: "Tests",           icon: "tests"      },
    { href: "bore-logs.html",       label: "Bore Logs",       icon: "borelogs"   },
    // only appears for logins holding users.view (the allowed() filter below)
    { href: "users.html",           label: "Users",           icon: "users"      }
  ];

  // page -> the permission needed to open it.
  //
  // DEFAULT-CLOSED. Every page must be listed. A page that is not listed is
  // refused, which is the opposite of how this used to work: unlisted meant
  // "visible to everyone", so each new page was exposed to every signed-in
  // account until somebody remembered to come back here.
  //
  // The database re-checks every read and write regardless (migrations
  // 0059-0066). This map decides what is worth showing, not what is allowed.
  var PAGE_ACCESS = {
    "index.html":      "overview.view",
    "projects.html":   "projects.view",
    "project.html":    "projects.view",
    "piles.html":      "piles.view",
    "issues.html":     "issues.view",
    "machines.html":   "machines.view",
    // Tooling still rides on machines.view — it reads a snapshot of the office
    // spreadsheet, not a database table, so there is no permission of its own
    // to check. Whoever may see the fleet may see what tooling is where.
    "tooling.html":         "machines.view",
    // Deliveries has its own module now (deliveries.view / create / edit /
    // delete), granted to exactly the profiles that already held the matching
    // machines.* — so nobody gained or lost anything the day it moved.
    "delivery-status.html": "deliveries.view",
    "manpower.html":   "manpower.view",
    "attendance.html": "attendance.view",
    "requests.html":   "attendance.view",  // approve/reject buttons need attendance.edit
    "exceptions.html": "attendance.edit",  // the office settles shifts here; every call is DB-gated the same
    "tests.html":      "tests.view",
    "bore-logs.html":  "bore_logs.view",  // inbox + the review screen (?id=…)
    "claims.html":     "claims.view",     // MONEY — the DB re-checks every call too
    "leave.html":      "leave.view",
    "users.html":      "users.view",      // admin — writes carry their own DB gates
    "roles.html":      "users.view"       // read-only reference, reached from users.html
  };

  // the four attendance pages behind the one "Attendance" menu entry, in tab order
  var ATT_GROUP = ["attendance.html", "requests.html", "exceptions.html", "leave.html"];

  // project-scoped pages: they get the context bar and light up "Projects"
  var PROJECT_PAGES = {
    "project.html": "Hub",
    "piles.html":   "Piles",
    "claims.html":  "Claims"
  };

  // tiny local copy (shell must not depend on ui.js — see header).
  // Covers the legacy staff designations AND the access profiles from migration
  // 0059, because either can arrive here depending on whether the database work
  // has been applied yet. Anything unrecognised is sentence-cased rather than
  // shown as a raw code.
  var DESIG_LABELS = {
    // legacy staff.designation values
    management: "Management", office: "Office",
    site_supervisor: "Site Supervisor", site: "Site Crew",
    // access profiles (0059)
    super_admin: "Super Administrator", admin: "Administrator",
    qs: "Quantity Surveyor", project_manager: "Project Manager",
    supervisor: "Site Supervisor", viewer: "Viewer (read only)",
    external_viewer: "External — assigned sites only"
  };
  function desigLabel(d) {
    if (!d) return "";
    if (DESIG_LABELS[d]) return DESIG_LABELS[d];
    var s = String(d).replace(/_/g, " ");
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function escText(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function currentPage() {
    var p = window.location.pathname.split("/").pop();
    return p && p.length ? p : "index.html";
  }

  // `acc` is the verdict from Dash.getMyAccess(), not a bare profile.
  function allowed(page, acc) {
    // no account, or we could not find out: show nothing. An account with no
    // confirmed permissions must see no company information.
    if (!acc || !acc.ok) return false;

    var a = acc.access;
    if (a.status !== "active") return false;

    // Before migration 0062 there is no permission list to consult, so
    // reproduce the OLD rule exactly. That way shipping this frontend ahead of
    // the database work changes nothing anyone can see.
    if (a.legacy) {
      if (page === "claims.html" || page === "leave.html") return !!a.legacy_is_office;
      return true;
    }

    var perm = PAGE_ACCESS[page];
    if (!perm) return false;                      // DEFAULT-CLOSED: unlisted = refused
    return Dash.can(perm);
  }

  function initialsOf(profile, user) {
    var name = profile && profile.full_name ? profile.full_name : (user && user.email) || "?";
    var parts = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(function (w) { return w.length; });
    if (!parts.length) return "?";
    var out = parts[0].charAt(0);
    if (parts.length > 1) out += parts[1].charAt(0);
    return out.toUpperCase();
  }

  /* ---- the project context bar (project-scoped pages only) ---- */

  function buildCtxBar(page, acc) {
    var projectId = new URLSearchParams(window.location.search).get("project") || "";

    var tabs = "";
    if (projectId) {
      tabs = Object.keys(PROJECT_PAGES).map(function (p) {
        // was a second, hand-maintained copy of the money rule; now the same
        // one check every other page uses
        if (!allowed(p, acc)) return "";
        var active = (p === page) ? ' class="active"' : "";
        return '<a href="' + p + "?project=" + encodeURIComponent(projectId) + '"' + active + ">" +
               PROJECT_PAGES[p] + "</a>";
      }).join("");
    }

    return '<div class="ctxbar">' +
             '<a class="ctx-root" href="projects.html">Projects</a>' +
             '<span class="ctx-sep">&rsaquo;</span>' +
             '<select id="ctx-project" class="ctx-switch" aria-label="Switch project">' +
               '<option value="">' + (projectId ? "Loading projects…" : "Choose a project…") + "</option>" +
             "</select>" +
             (tabs ? '<nav class="ctx-tabs">' + tabs + "</nav>" : "") +
           "</div>";
  }

  // fill the switcher once the directory arrives; on failure the breadcrumb
  // simply stays as-is (the bar still works as a "back to Projects" link)
  function fillCtxSwitcher(page) {
    var sel = document.getElementById("ctx-project");
    if (!sel || typeof Dash.getProjectDirectory !== "function") return;
    var projectId = new URLSearchParams(window.location.search).get("project") || "";

    Dash.getProjectDirectory().then(function (rows) {
      // hub/piles/claims are bored-piling pages — sheet-piling-only sites
      // have nothing to show there, so keep them out of the switcher
      rows = (rows || []).filter(function (r) { return r.has_bored_scope !== false; });
      rows = rows.slice().sort(function (a, b) {
        var aa = a.status === "active" ? 0 : 1, bb = b.status === "active" ? 0 : 1;
        if (aa !== bb) return aa - bb;
        return String(a.project_code || "").localeCompare(String(b.project_code || ""));
      });
      var opts = ['<option value=""' + (projectId ? "" : " selected") + ' disabled>Choose a project…</option>'];
      rows.forEach(function (r) {
        var label = (r.project_code || "?") + " — " + (r.project_name || "");
        if (r.status && r.status !== "active") label += " (" + String(r.status).replace(/_/g, " ") + ")";
        opts.push('<option value="' + r.project_id + '"' +
                  (String(r.project_id) === projectId ? " selected" : "") + ">" +
                  escText(label) + "</option>");
      });
      sel.innerHTML = opts.join("");
      sel.addEventListener("change", function () {
        if (!this.value) return;
        window.location.href = page + "?project=" + encodeURIComponent(this.value);
      });
    }).catch(function () { /* keep the plain breadcrumb */ });
  }

  /* ---- the Attendance tabs (owner, 30 Nov 2026) ----
     Attendance, Requests, Exceptions and Leave were four menu entries for one
     job: making each worker's day right for payroll. They are ONE entry now,
     and these tabs sit at the top of each of the four pages:
         Day | Month | Action Required (n) | Leave
     Action Required = what waits for the office: the workers' requests and the
     days the system could not price, as two lists under the one tab.
     The pages themselves are untouched; this only changes how they are
     reached. A tab shows only for a login that may open its page. */

  function attQuery(extra) {
    var demo = new URLSearchParams(window.location.search).get("demo") === "1";
    var parts = (extra ? [extra] : []).concat(demo ? ["demo=1"] : []);
    return parts.length ? "?" + parts.join("&") : "";
  }

  // which tab the page on screen is
  function attTabOf(page) {
    if (page === "leave.html") return "leave";
    if (page === "requests.html" || page === "exceptions.html") return "settle";
    // attendance.html: the view in the address, else the one this person used
    // last (the page itself opens on that one)
    var p = new URLSearchParams(window.location.search), saved = null;
    try { saved = localStorage.getItem("att.view"); } catch (e) { /* private mode */ }
    if (p.get("view") === "month") return "month";
    if (!p.has("view") && !p.has("date") && saved === "month") return "month";
    return "day";
  }

  function buildAttTabs(page, acc) {
    var can = {};
    ATT_GROUP.forEach(function (p) { can[p] = allowed(p, acc); });
    var on = attTabOf(page);
    var settleHref = can["requests.html"] ? "requests.html" : can["exceptions.html"] ? "exceptions.html" : "";
    function tab(key, href, label, extra) {
      return '<a href="' + href + '" data-att-tab="' + key + '"' + (on === key ? ' class="on" aria-current="page"' : "") + ">" +
             label + (extra || "") + "</a>";
    }
    var h = "";
    if (can["attendance.html"]) {
      h += tab("day", "attendance.html" + attQuery("view=day"), "Day");
      h += tab("month", "attendance.html" + attQuery("view=month"), "Month");
    }
    if (settleHref) h += tab("settle", settleHref + attQuery(), "Action Required", '<b class="att-n" id="att-n-settle" hidden></b>');
    if (can["leave.html"]) h += tab("leave", "leave.html" + attQuery(), "Leave");
    // Under Action Required (owner, 3 Dec 2026): Pending | Review | Completed.
    //   Pending   = the office must answer: the workers' requests and the attendance issues,
    //               kept as two lists (his ruling: one list would grow too long)
    //   Review    = shifts still running; nothing to answer
    //   Completed = what the office decided
    var sub = "";
    if (on === "settle") {
      var list = page === "exceptions.html" ? (new URLSearchParams(window.location.search).get("list") || "pending") : "pending";
      if (list !== "review" && list !== "completed") list = "pending";
      var lnk = function (href, isOn, label, nId) {
        return '<a href="' + href + '"' + (isOn ? ' class="on" aria-current="page"' : "") + ">" + label +
               (nId ? '<b class="att-n" id="' + nId + '" hidden></b>' : "") + "</a>";
      };
      sub = '<div class="att-subtabs">' + lnk(settleHref + attQuery(), list === "pending", "Pending", "att-n-pending") +
        (can["exceptions.html"] ? lnk("exceptions.html" + attQuery("list=review"), list === "review", "Review", "att-n-review") +
                                  lnk("exceptions.html" + attQuery("list=completed"), list === "completed", "Completed", "") : "") +
      "</div>";
      if (list === "pending" && can["requests.html"] && can["exceptions.html"]) {
        sub += '<div class="att-subtabs att-subtabs-2">' +
          lnk("requests.html" + attQuery(), page === "requests.html", "Worker Requests", "att-n-req") +
          lnk("exceptions.html" + attQuery(), page === "exceptions.html", "Attendance Issues", "att-n-exc") +
        "</div>";
      }
    }
    return '<nav class="att-tabs" aria-label="Attendance">' + h + "</nav>" + sub;
  }

  // the counts: what waits for the office. A failed read leaves the tab bare.
  function fillAttCounts(page, acc) {
    // ?demo=1: a demo page answers only its OWN reads with invented rows, so only
    // those are asked; any other read would go to the real database
    var demo = new URLSearchParams(window.location.search).get("demo") === "1";
    var DEMO_READS = { "attendance.html": "exc", "requests.html": "req leave", "exceptions.html": "exc", "leave.html": "leave" };
    function may(kind) { return !demo || (" " + (DEMO_READS[page] || "") + " ").indexOf(" " + kind + " ") !== -1; }
    function put(id, n) {
      var el = document.getElementById(id);
      if (!el || n === null) return;
      el.textContent = String(n);
      el.hidden = !(n > 0);
    }
    var jobs = [
      // the workers' attendance requests still waiting
      (may("req") && allowed("requests.html", acc) && typeof Dash.getAttendanceRequests === "function")
        ? Dash.getAttendanceRequests({ status: "pending" }).then(function (r) {
            var rows = Array.isArray(r) ? r : ((r && r.requests) || []);
            return rows.filter(function (x) { return !x.status || x.status === "pending"; }).length;
          }).catch(function () { return null; })
        : Promise.resolve(null),
      // the leave requests still waiting (they are answered on the Requests page)
      (may("leave") && allowed("requests.html", acc) && Dash.can("leave.view") && typeof Dash.getLeaveList === "function")
        ? Dash.getLeaveList({ status: "pending" }).then(function (r) { return (r || []).length; }).catch(function () { return null; })
        : Promise.resolve(null),
      // the days the system could not price
      (may("exc") && allowed("exceptions.html", acc) && typeof Dash.getPunchExceptions === "function")
        ? Dash.getPunchExceptions(null, null).then(function (r) {
            if (!Array.isArray(r)) return null;
            // Pending = a finish to set or a long shift to confirm; Review = a shift still running; an early start is no longer an item
            return { pending: r.filter(function (x) { return x.kind === "missed" || x.kind === "overlong"; }).length,
                     review: r.filter(function (x) { return x.kind === "long_open"; }).length };
          }).catch(function () { return null; })
        : Promise.resolve(null)
    ];
    Promise.all(jobs).then(function (n) {
      var req = (n[0] === null && n[1] === null) ? null : (n[0] || 0) + (n[1] || 0);
      var exc = n[2] ? n[2].pending : null, total = (req === null && exc === null) ? null : (req || 0) + (exc || 0);
      put("att-n-req", req);
      put("att-n-exc", exc);
      put("att-n-pending", total);
      put("att-n-review", n[2] ? n[2].review : null);
      put("att-n-settle", total);
    });
  }

  function initAttTabs(page, acc) {
    if (ATT_GROUP.indexOf(page) === -1) return;
    var main = document.getElementById("main");
    if (!main) return;
    var holder = document.createElement("div");
    holder.className = "att-tabs-wrap";
    holder.innerHTML = buildAttTabs(page, acc);
    main.insertBefore(holder, main.firstChild);
    document.body.classList.add("has-att-tabs");
    holder.addEventListener("click", function (ev) {
      var a = ev.target.closest ? ev.target.closest("a[data-att-tab]") : null;
      if (!a) return;
      var key = a.getAttribute("data-att-tab");
      if (key !== "day" && key !== "month") return;
      // remember the view, as the page's own switch does
      try { localStorage.setItem("att.view", key); } catch (e) { /* private mode */ }
      // on the Attendance page itself the page's own switch does the move: it
      // keeps the day, the site and the filters in the address
      var own = document.querySelector('#view-switch [data-view="' + key + '"]');
      if (page === "attendance.html" && own) { ev.preventDefault(); own.click(); }
    });
    fillAttCounts(page, acc);
  }

  /* ---- global search ----
     Scope is deliberately SITES: it reuses the project directory the context
     switcher already fetches, so it costs one cached call and works on every
     page. Searching issues/machines/workers would mean new engine calls on
     every page load, so those stay on their own pages for now. */

  var _dir = null;                                  // cached directory rows

  function hideSearch() {
    var pop = document.getElementById("gsearch-pop");
    if (pop) { pop.hidden = true; pop.innerHTML = ""; }
  }

  function searchRows(q) {
    q = q.trim().toLowerCase();
    if (!q || !_dir) return [];
    return _dir.filter(function (r) {
      return (String(r.project_code || "") + " " + String(r.project_name || "") + " " +
              String(r.client_name || "")).toLowerCase().indexOf(q) !== -1;
    }).slice(0, 8);
  }

  function initSearch() {
    var input = document.getElementById("gsearch-input");
    var pop = document.getElementById("gsearch-pop");
    if (!input || !pop || typeof Dash.getProjectDirectory !== "function") return;

    function paint() {
      var rows = searchRows(input.value);
      if (!input.value.trim()) { hideSearch(); return; }
      pop.hidden = false;
      pop.innerHTML = rows.length
        ? rows.map(function (r, i) {
            var sub = (r.project_name || "") + (r.status && r.status !== "active"
              ? " · " + String(r.status).replace(/_/g, " ") : "");
            return '<a class="gs-row' + (i === 0 ? " gs-first" : "") +
                   '" href="project.html?project=' + encodeURIComponent(r.project_id) + '">' +
                   '<b>' + escText(r.project_code || "?") + "</b>" +
                   "<span>" + escText(sub) + "</span></a>";
          }).join("")
        : '<div class="gs-none">No site matches that.</div>';
    }

    // load the directory once, on first use — not on every page load
    function ensureDir(then) {
      if (_dir) { then(); return; }
      Dash.getProjectDirectory().then(function (rows) {
        _dir = rows || [];
        then();
      }).catch(function () {
        _dir = [];
        pop.hidden = false;
        pop.innerHTML = '<div class="gs-none">Could not load the site list.</div>';
      });
    }

    input.addEventListener("input", function () { ensureDir(paint); });
    input.addEventListener("focus", function () { ensureDir(paint); });
    input.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") { input.blur(); hideSearch(); return; }
      if (ev.key === "Enter") {
        var first = pop.querySelector(".gs-first");
        if (first) { ev.preventDefault(); window.location.href = first.getAttribute("href"); }
      }
    });
  }

  /* ---- idle sign-out ----
     After IDLE_LOGOUT_MINUTES (config.js) with no activity in ANY open
     dashboard tab, a countdown box appears; when it reaches zero the session
     is revoked for real (signOut), not just hidden.

     Activity is stamped into localStorage so every tab shares one clock —
     typing in the Piles tab keeps the Claims tab signed in, and the tab that
     stamps last speaks for all of them.

     The countdown is always COMPUTED from that stamp, never ticked down with
     a counter, because browsers freeze timers in background tabs and across
     laptop sleep. On wake the next tick recomputes honestly: a sleep that
     overshot the whole window signs out at once instead of replaying a stale
     countdown. */

  var IDLE_KEY = "hf-last-active";

  function initIdleWatch() {
    var cfg = window.DASH_CONFIG || {};
    var idleMin = Number(cfg.IDLE_LOGOUT_MINUTES);
    if (!idleMin || idleMin <= 0) return;                  // switched off
    var idleMs  = idleMin * 60 * 1000;
    var countMs = Math.max(5, Number(cfg.IDLE_COUNTDOWN_SECONDS) || 60) * 1000;

    var lastWrite = 0;     // when THIS tab last wrote the shared clock
    var box = null;        // the warning box, while it is on screen

    function lastActive() {
      var v = Number(localStorage.getItem(IDLE_KEY)) || 0;
      // a stamp from the future means the machine's clock changed; treat as now
      return v > Date.now() ? Date.now() : v;
    }

    function touch(force) {
      var t = Date.now();
      if (!force && t - lastWrite < 5000) return;          // throttle writes
      lastWrite = t;
      try { localStorage.setItem(IDLE_KEY, String(t)); } catch (e) { /* blocked */ }
    }

    function signOutIdle() {
      // quiet variant so WE choose the destination: login.html explains the
      // sign-out was deliberate, otherwise it looks like a crash
      Dash.signOutQuiet().then(function () {
        window.location.replace("login.html?idle=1");
      });
    }

    function hideBox() {
      if (box) { box.remove(); box = null; }
    }

    function showBox(secondsLeft) {
      if (!box) {
        box = document.createElement("div");
        box.className = "modal-back";
        box.innerHTML =
          '<div class="modal-card" role="alertdialog" aria-modal="true" aria-labelledby="idle-title">' +
            '<h3 id="idle-title">Are you still there?</h3>' +
            '<p class="modal-note">Nobody has used this page for a while, so for security you will be ' +
              'signed out in <b id="idle-count"></b>.</p>' +
            '<div class="modal-actions">' +
              '<button type="button" class="btn-plain" id="idle-out">Sign out now</button>' +
              '<button type="button" id="idle-stay">Stay signed in</button>' +
            "</div>" +
          "</div>";
        document.body.appendChild(box);
        box.querySelector("#idle-stay").addEventListener("click", function () {
          touch(true); hideBox();
        });
        box.querySelector("#idle-out").addEventListener("click", signOutIdle);
        box.querySelector("#idle-stay").focus();
      }
      var n = Math.max(1, Math.ceil(secondsLeft));
      box.querySelector("#idle-count").textContent = n + (n === 1 ? " second" : " seconds");
    }

    function check() {
      var idle = Date.now() - lastActive();
      if (idle >= idleMs + countMs) { signOutIdle(); return; }
      if (idle >= idleMs) { showBox((idleMs + countMs - idle) / 1000); return; }
      hideBox();                       // fresh activity (maybe another tab's)
    }

    // While the box is up, moving the mouse must NOT count as "still here" —
    // only the button says that. Otherwise a nudge of the desk dismisses a
    // security prompt nobody read.
    function onActivity() { if (!box) touch(false); }

    var evs = ["mousemove", "mousedown", "keydown", "scroll", "touchstart"];
    for (var i = 0; i < evs.length; i++) {
      window.addEventListener(evs[i], onActivity, { passive: true, capture: true });
    }
    // timers may have been frozen the whole time the tab was hidden — take an
    // honest look the moment it comes back
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) check();
    });

    touch(true);
    setInterval(check, 1000);
  }

  /* ---- change password ----
     Account menu -> "Change Password". It lives in the shell so every page has
     it, including attendance.html (owned by the attendance collaborator and
     never edited here). Dash.changePassword() does the work and classifies
     any failure; this only draws the card and words the outcome.
     Same small-card pattern as the idle box above. */

  var PW_WORDS = {
    wrong_current: "Current password is incorrect.",
    short:         "That password is too short.",
    weak:          "That password is too easy to guess. Choose another.",
    same:          "The new password must be different from the current one.",
    rate_limited:  "Too many attempts. Wait a minute and try again.",
    offline:       "Could not reach the server. Check your connection and try again.",
    error:         "Could not change the password. Please try again."
  };

  function openPasswordBox() {
    if (document.getElementById("pw-box")) return;             // already open
    var box = document.createElement("div");
    box.className = "modal-back";
    box.id = "pw-box";
    box.innerHTML =
      '<form class="modal-card pw-card" role="dialog" aria-modal="true" aria-labelledby="pw-title" novalidate>' +
        '<h3 id="pw-title">Change Password</h3>' +
        '<label>Current Password' +
          '<input type="password" id="pw-cur" autocomplete="current-password" required></label>' +
        '<label>New Password' +
          '<input type="password" id="pw-new" autocomplete="new-password" required></label>' +
        '<label>Confirm New Password' +
          '<input type="password" id="pw-again" autocomplete="new-password" required></label>' +
        '<div class="pw-row">' +
          '<span>At least 8 characters.</span>' +
          '<button type="button" class="auth-link" id="pw-peek" aria-pressed="false">Show Passwords</button>' +
        "</div>" +
        '<div id="pw-msg" class="auth-msg" role="status" aria-live="polite"></div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn-plain" id="pw-cancel">Cancel</button>' +
          '<button type="submit" id="pw-save">Save</button>' +
        "</div>" +
      "</form>";
    document.body.appendChild(box);

    var form  = box.querySelector("form");
    var cur   = box.querySelector("#pw-cur");
    var nw    = box.querySelector("#pw-new");
    var again = box.querySelector("#pw-again");
    var msg   = box.querySelector("#pw-msg");
    var save  = box.querySelector("#pw-save");
    var busy  = false;

    function say(text, kind) {
      msg.textContent = text || "";
      msg.className = "auth-msg" + (kind ? " " + kind : "");
    }
    function bad(field, text) {
      field.setAttribute("aria-invalid", "true");
      field.focus();
      say(text, "bad");
    }
    function close() {
      document.removeEventListener("keydown", onKey);
      box.remove();
    }
    // Escape closes, but never mid-save: the password may already be changing.
    function onKey(ev) { if (ev.key === "Escape" && !busy) close(); }
    document.addEventListener("keydown", onKey);

    box.querySelector("#pw-cancel").addEventListener("click", function () { if (!busy) close(); });

    box.querySelector("#pw-peek").addEventListener("click", function () {
      var showing = cur.type === "text";
      cur.type = nw.type = again.type = showing ? "password" : "text";
      this.textContent = showing ? "Show Passwords" : "Hide Passwords";
      this.setAttribute("aria-pressed", String(!showing));
    });

    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      if (busy) return;
      say("");
      cur.removeAttribute("aria-invalid"); nw.removeAttribute("aria-invalid"); again.removeAttribute("aria-invalid");

      // Local checks first: no round trip for the obvious mistakes. The 8 is
      // the same rule login.html and reset.html state.
      if (!cur.value)               { bad(cur,   "Enter your current password."); return; }
      if (nw.value.length < 8)      { bad(nw,    "Use at least 8 characters."); return; }
      if (nw.value === cur.value)   { bad(nw,    PW_WORDS.same); return; }
      if (nw.value !== again.value) { bad(again, "The two passwords do not match."); return; }

      busy = true; save.disabled = true; save.textContent = "Saving…";
      var res;
      try { res = await Dash.changePassword(cur.value, nw.value); }
      catch (e) { res = { ok: false, reason: "offline" }; }

      if (!res.ok) {
        busy = false; save.disabled = false; save.textContent = "Save";
        bad(res.reason === "wrong_current" ? cur : nw, PW_WORDS[res.reason] || PW_WORDS.error);
        return;
      }

      // Done. Say so in the same card; the note matters because someone's
      // phone will ask for the password again. "Will need to", not "have
      // been": their sessions are revoked now, but each device keeps working
      // until its access token runs out (up to an hour).
      busy = false;
      form.innerHTML =
        '<h3 id="pw-title">Password Updated</h3>' +
        '<p class="modal-note">Other devices will need to sign in again.</p>' +
        '<div class="modal-actions"><button type="button" id="pw-done">Done</button></div>';
      var done = form.querySelector("#pw-done");
      done.addEventListener("click", close);
      done.focus();
    });

    cur.focus();
  }

  /* ---- boot ---- */

  async function boot() {
    // A password-reset link is a real sign-in, so without this the person lands
    // straight in the dashboard and never changes their password. It is checked
    // here and not only on login.html because Supabase falls back to the Site
    // URL — the site root, i.e. index.html — whenever the reset link's redirect
    // is not on its allow-list.
    if (Dash.recoveryPending()) {
      window.location.replace("reset.html");
      return;
    }

    var user = await Dash.requireLogin();
    if (!user) return;                            // redirecting to login.html

    initIdleWatch();                              // signed in -> the idle clock runs

    var acc = await Dash.getMyAccess();

    // An account that exists but has not been switched on yet gets the holding
    // page, not a stripped-down dashboard.
    if (acc.ok && acc.access.status !== "active") {
      window.location.replace("pending.html");
      return;
    }

    // Could not find out. Say so, and DO NOT quietly demote them — the old code
    // treated a network failure as "you have no permissions", which told a
    // director they were not linked to a staff record and emptied their menu.
    if (!acc.ok && acc.reason === "error") {
      var main0 = document.getElementById("main");
      if (main0) {
        main0.innerHTML =
          '<div class="banner banner-red">Could not check your access: ' +
          escText(acc.message || "the server did not respond") +
          '. Please reload. If this keeps happening, tell the office.</div>' + main0.innerHTML;
      }
      return;
    }

    var profile = acc.ok ? acc.access : null;
    var page = currentPage();

    var nav = document.getElementById("nav");
    if (nav) {
      var links = NAV_LINKS
        .map(function (l) {
          if (l.group !== "att") return l;
          // the Attendance entry: the first of its pages this login may open
          var first = ATT_GROUP.filter(function (p) { return allowed(p, acc); })[0];
          return first ? { href: first, label: l.label, icon: l.icon, group: l.group } : null;
        })
        .filter(function (l) { return l && allowed(l.href, acc); })
        .map(function (l) {
          var active = (l.href === page || PROJECT_PAGES[page] !== undefined && l.href === "projects.html" ||
                        l.group === "att" && ATT_GROUP.indexOf(page) !== -1);
          return '<a href="' + l.href + '"' + (active ? ' class="active"' : "") + ">" +
                 icon(l.icon) + "<span>" + l.label + "</span></a>";
        })
        .join("");

      var fullName = profile ? profile.full_name : (user.email || "Signed in");
      // What they ARE (job title) and, once 0062 is applied, what they MAY DO
      // (access profile) — the two things this redesign separates. Before that
      // the profile code is just the old designation, so only one line shows.
      var desig = profile ? desigLabel(profile.designation) : "Not linked to a staff record";
      var profileName = (profile && !profile.legacy)
        ? (profile.access_profile_name || desigLabel(profile.access_profile_code))
        : "";
      if (profileName && profileName !== desig) desig = desig ? desig + " · " + profileName : profileName;

      // The rail is a fixed left column; the top bar sits to its right and
      // carries search + account. body.has-rail turns on the grid in
      // styles.css — login.html has no #nav, so it keeps the plain layout.
      document.body.classList.add("has-rail");

      nav.innerHTML =
        '<aside class="rail">' +
          '<a class="rail-brand" href="index.html">' +
            '<span class="rail-logo">HF</span><span class="rail-word">Nexus</span>' +
          "</a>" +
          '<div class="rail-label">Menu</div>' +
          '<nav class="rail-links">' + links + "</nav>" +
          '<div class="rail-foot">' +
            '<div class="rail-label">General</div>' +
            '<button type="button" class="rail-link signout-btn">' +
              icon("signout") + "<span>Sign Out</span></button>" +
          "</div>" +
        "</aside>" +
        '<div class="topwrap">' +
          '<div class="topbar">' +
            '<button class="nav-burger" type="button" aria-label="Menu" aria-expanded="false">' +
              "<span></span><span></span><span></span>" +
            "</button>" +
            '<div class="gsearch">' +
              icon("search") +
              '<input id="gsearch-input" type="search" autocomplete="off" ' +
                     'placeholder="Search sites by code, name or client…" aria-label="Search sites">' +
              '<div class="gsearch-pop" id="gsearch-pop" hidden></div>' +
            "</div>" +
            '<details class="user-menu">' +
              '<summary title="' + escText(fullName) + '" aria-label="Account menu">' +
                '<span class="avatar">' + escText(initialsOf(profile, user)) + "</span>" +
                '<span class="who"><b>' + escText(fullName) + "</b>" +
                  "<i>" + escText(desig) + "</i></span>" +
              "</summary>" +
              '<div class="user-pop">' +
                '<div class="user-name">' + escText(fullName) + "</div>" +
                '<div class="user-desig">' + escText(desig) + "</div>" +
                '<button type="button" class="btn-menu pw-btn">Change Password</button>' +
                '<button type="button" class="btn-plain signout-btn">Sign Out</button>' +
              "</div>" +
            "</details>" +
          "</div>" +
          (PROJECT_PAGES[page] !== undefined ? buildCtxBar(page, acc) : "") +
        "</div>" +
        // Only ever shown when the server actually said "no account for you" —
        // never because a request failed. See the error branch above.
        (profile ? "" :
          '<div class="banner banner-amber rail-banner">This login is not set up yet — ' +
          "ask the office to finish setting up your account. You will not see " +
          "any company information until they do.</div>");

      // sign out (one in the rail, one in the account menu)
      var outs = nav.querySelectorAll(".signout-btn");
      for (var i = 0; i < outs.length; i++) {
        outs[i].addEventListener("click", function () { Dash.signOut(); });
      }

      // change password (account menu): close the menu, open the card
      var pwBtn = nav.querySelector(".pw-btn");
      if (pwBtn) {
        pwBtn.addEventListener("click", function () {
          var menu = nav.querySelector("details.user-menu[open]");
          if (menu) menu.removeAttribute("open");
          openPasswordBox();
        });
      }

      // burger slides the rail in on phones
      var burger = nav.querySelector(".nav-burger");
      if (burger) {
        burger.addEventListener("click", function () {
          var open = document.body.classList.toggle("rail-open");
          burger.setAttribute("aria-expanded", open ? "true" : "false");
        });
      }

      // click elsewhere closes the account menu, the search results and the
      // phone rail
      document.addEventListener("click", function (ev) {
        var menu = nav.querySelector("details.user-menu[open]");
        if (menu && !menu.contains(ev.target)) menu.removeAttribute("open");
        var box = nav.querySelector(".gsearch");
        if (box && !box.contains(ev.target)) hideSearch();
        var rail = nav.querySelector(".rail");
        if (document.body.classList.contains("rail-open") &&
            rail && !rail.contains(ev.target) && !ev.target.closest(".nav-burger")) {
          document.body.classList.remove("rail-open");
        }
      });

      initSearch();
      if (PROJECT_PAGES[page] !== undefined) fillCtxSwitcher(page);
    }

    // ---- gate the page body ----
    // `acc`, not `profile`: allowed() takes the verdict from getMyAccess(), and
    // a bare access object has no .ok, so passing it refuses everything.
    if (!allowed(page, acc)) {
      var main = document.getElementById("main");
      if (main) {
        main.innerHTML =
          '<div class="banner banner-red">Your account does not have access to this page.</div>';
      }
      return;
    }

    initAttTabs(page, acc);                       // Day | Month | Action Required | Leave, on the four attendance pages

    // page scripts hook their loading here (runs only when access is allowed)
    if (typeof window.onShellReady === "function") window.onShellReady(profile);
  }

  // never fail silently — paint any startup error onto the page
  boot().catch(function (e) {
    var main = document.getElementById("main");
    if (main) {
      main.innerHTML =
        '<div class="banner banner-red">Dashboard failed to start: ' +
        (e && e.message ? e.message : e) +
        "<br>Try a hard refresh (Ctrl+F5). If it persists, send this message to the office.</div>";
    }
  });
})();
