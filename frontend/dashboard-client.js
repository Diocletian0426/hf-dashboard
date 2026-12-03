/* =============================================================================
   HF Dashboard — THE ENGINE ("plumbing")
   =============================================================================
   This file is owned by the BACKEND team. The UI should NOT need to change it.
   Pages call the ready-made commands on `window.Dash` below and render what
   they return. The engine handles login sessions and every database call —
   the UI never talks to Supabase directly.

   AUTH COMMANDS
   -----------------------------------------------------------------------------
   await Dash.signIn(email, password) -> { ok:true } or { ok:false, message }
   await Dash.changePassword(current, next)
                                      -> { ok:true } or { ok:false, reason, message }
                                         reason: wrong_current | short | weak |
                                         same | rate_limited | offline | error.
                                         Signs every OTHER device out; this
                                         browser stays signed in.
   await Dash.signOut()               -> clears the session, goes to login.html
   await Dash.getUser()               -> the signed-in user or null (no network)
   await Dash.requireLogin()          -> redirects to login.html when signed out
   await Dash.getMyAccess()           -> { ok:true, access:{ full_name, designation,
                                         role, status, access_profile_code,
                                         access_profile_name, scope_all_projects,
                                         permissions[], project_ids[] } }
                                      or { ok:false, reason:'no_account' | 'error' }.
                                      Falls back to the old profile call, in
                                      "legacy" mode, until migration 0062 is
                                      applied.
   Dash.can('piles.edit')             -> boolean. Buttons only — the database
                                         refuses the write regardless.

   await Dash.getMyProfile()          -> { full_name, designation, role } for the
                                         signed-in person's staff record, or null
                                         if the account isn't linked yet.
                                         designation: management | office |
                                         site_supervisor | site  (drives which
                                         pages the nav shows — see shell.js)

   DATA COMMANDS (each returns an array of rows — or throws with .message)
   -----------------------------------------------------------------------------
   await Dash.getProjectPulse()                   -> one row per ACTIVE project: progress,
                                                     issues, last-report date, machines/workers
                                                     on site (the Overview page's cards)
   await Dash.getOverview()                       -> ONE row of company-wide "today" stats
   await Dash.getProjects()                       -> per-project progress rows (BP line, all statuses)
   await Dash.getPileRegister(projectId, status?) -> per-pile design-vs-actual rows
   await Dash.getProjectSupervisors()             -> active supervisors per project (one string)
   await Dash.getProjectDailyOutput()             -> last 28 days of per-project daily output
                                                     (piles cast/bored-on, metres bored)
   await Dash.getIssues(status?)                  -> issue board ('open' default = open+in_progress,
                                                     'all', or an exact status)
   await Dash.getMachines()                       -> machine fleet rows
   await Dash.getMachineServiceHistory()          -> all servicing records (newest first)
   await Dash.getMachineActivity()                -> last 14 days of daily machine reports
   await Dash.getShifts(dateYYYYMMDD, projectId?) -> who worked that day (punch data)
   await Dash.getShiftsRange(from, to, projectId?) -> the same rows over a date range (max 62
                                                     days), read a week at a time and paged, checked
                                                     against the database's count — complete or it
                                                     throws (code incomplete_read); resolves to null
                                                     when the database has no such function (pre-0101)
   await Dash.getSitesMissingGeofence()           -> active sites with workers but no GPS set
   await Dash.getRecentPunches(dateYYYYMMDD, projectId?, limit?) -> raw punch list
   await Dash.getLeaveBalances(year)              -> per-worker leave balance rows
   await Dash.getLeaveRequests(year, status?)     -> leave requests ('pending' default, 'all', ...)
   await Dash.getAttendanceRequests(opts?)        -> { ok, requests, counts } missed-shift / change-times asks
   await Dash.reviewAttendanceRequest(id, decision, note?) -> { ok, status, message } | { ok:false, code, message }
   await Dash.revokeAttendanceRequest(id, note)   -> undo an approval (turns Rejected); same result shape
   await Dash.getPunchExceptions(from, to)        -> the office's Exceptions queue (DB 0124): one row per
                                                     shift AND kind — missed / long_open / overlong /
                                                     early_start; both dates null = every unresolved
                                                     shift since the rule's start date; null before 0124
   await Dash.priceShift(staffId, date, inISO, outISO, realStart?, shiftNo?) -> the figure a ruling WOULD give (DB 0127),
                                                     one row { working_minutes, ot_minutes, … }, or null before 0127
   await Dash.getUnpricedDays(from, to)           -> the payroll-close list: worker days with no figure
                                                     or a request waiting; null before 0124
   await Dash.acceptShiftAsPunched(staffId, date, shiftNo, 'long'|'early'|'early_keep', note)
                                                     (note required for long and early)
                                                  -> { ok, mark, working_minutes } or { ok:false, code, message }
   await Dash.clearShiftAcceptance(staffId, date, shiftNo, 'long'|'early') -> undo the acceptance
   await Dash.removeShift(staffId, date, shiftNo, reason)  -> one shift out of the day's pay (DB 0128):
                                                     { ok, working_minutes, ot_minutes } or { ok:false, code, message }
   await Dash.restoreShift(staffId, date, shiftNo)        -> undo it: { ok, … } or { ok:false, code:'not_removed' }
   await Dash.previewShiftRemoval(staffId, date, shiftNo, 'remove'|'restore')
                                                  -> { ok, before, after, sunday } from the real day view
                                                     (nothing written), or null before 0128
   await Dash.getTests(showAll?)                  -> pile test tracker (hides completed/passed
                                                     unless showAll is true)
   await Dash.getTestTypes()                      -> test type directory (CSL/MLT/PDA/PIT:
                                                     id, code, name, default curing days)
   await Dash.getProjectTestSpecs()               -> per-project test specs with coverage:
                                                     percentage => implied tests vs assigned
                                                     vs done (base tables stay locked)

   TEST OPERATIONS (management/office only — database-enforced; each returns
   { ok, ... } or throws with .message = the database's error code)
   -----------------------------------------------------------------------------
   await Dash.setPileTestRequirement(pileId, testTypeId, remove?)
                                           -> require a test on a pile (inserts
                                              as 'pending') or remove the
                                              requirement — removal refused once
                                              done or a result exists
                                              ('requirement_in_use')
   await Dash.bookTest(reqId, date|null)   -> set the scheduled date (status ->
                                              'scheduled'); null = unbook (back
                                              to 'pending'). Done tests refuse;
                                              booking a failed test = a retest.
   await Dash.recordTestResult(reqId, {testDate, resultStatus, reportUrl?, remarks?})
                                           -> file the result (passed/failed/
                                              inconclusive/pending_review),
                                              flip the requirement; the pile's
                                              testing_status recomputes itself
   await Dash.setProjectTestSpec(projectId, testTypeId, {percentage?, remarks?, remove?})
                                           -> upsert/remove one project's spec
                                              row (percentage 0–100)

   PILE REGISTER WRITES (0055; management/office only — database-enforced; each
   returns { ok, ... } or throws with .message = the database's error code and,
   where noted, .details = specifics)
   -----------------------------------------------------------------------------
   await Dash.addPiles(projectId, {marks, diameterMm, zone?, depthM?, socketM?,
                                   grade?, capacityKn?, reinforcement?,
                                   drawingNo?, drawingRev?, drawingDate?, remarks?})
                                           -> BULK create: every mark gets a
                                              piling_records row + an identical
                                              pile_designs row; steel/concrete
                                              compute in the database. All-or-
                                              nothing — 'duplicate_marks' lists
                                              the conflicting marks in .details
   await Dash.updatePileIdentity(pileId, {mark?, zone?, clearZone?, diameterMm?})
                                           -> partial update of mark / zone /
                                              register Ø (null = leave unchanged)
   await Dash.setPileDesign(pileId, {diameterMm, depthM?, socketM?, grade?,
                                     capacityKn?, reinforcement?, drawingNo?,
                                     drawingRev?, drawingDate?, remarks?})
                                           -> FULL-REPLACE upsert of the design
                                              row — always submit complete
                                              state; omitted fields are cleared
   await Dash.deletePile(pileId)           -> typo eraser: refuses unless the
                                              pile is still 'planned' with zero
                                              child records ('pile_started' /
                                              'pile_in_use' with the blocking
                                              table in .details)
   await Dash.previewPileSteel(diameterMm, depthM, reinforcement)
                                           -> what a save WOULD store: steel
                                              breakdown + total t + concrete m³,
                                              same math as the generated columns
                                              (any signed-in login may call)
   await Dash.getProjectZones(projectId)   -> the project's REGISTERED zones +
                                              pile counts (zero-pile zones
                                              included — the Add Piles dropdown
                                              source; any signed-in login)
   await Dash.addZone(projectId, zone)     -> register a zone name for the
                                              project ('duplicate_zone' when it
                                              exists); zones are created BEFORE
                                              piles go into them
   await Dash.deleteZone(projectId, zone)  -> remove a zone NO pile uses
                                              ('zone_in_use' otherwise)
   await Dash.deleteZoneAndPiles(projectId, zone)
                                           -> batch-undo: delete the zone AND
                                              its piles — refused unless EVERY
                                              pile is still planned with zero
                                              records ('zone_piles_started' /
                                              'zone_piles_in_use', offending
                                              mark in .details); all-or-nothing
   await Dash.getManpowerBySite()                 -> active staff: name/role/company + current
                                                     site (whereabouts only — no IC/phone)
   await Dash.getProjectDirectory()               -> every project id/code/name/status (ALL
                                                     lines, for move pickers — pulse is BP-only)
   await Dash.getProjectQuantities()              -> per-project design-vs-actual consumption
                                                     rollup (0053): design/committed/verified
                                                     boring metres, concrete m³, steel t +
                                                     coverage counters ("committed" = cast
                                                     piles at design quantities; bore-log
                                                     columns fill as real logs are captured)

   MANPOWER WRITE COMMANDS (management/office only — database-enforced; each
   returns { ok, ... } or throws with .message = the database's error code)
   -----------------------------------------------------------------------------
   await Dash.moveStaff(staffId, projectId|null, remarks?, effectiveDate?)
                                                  -> reassign a worker (null =
                                                     unassigned); every applied move
                                                     lands in transfer_log with
                                                     effectiveDate as the "happened
                                                     on" date (omitted = today —
                                                     backdate for catch-up moves)
   await Dash.moveMachine(machineId, projectId|null, remarks?, effectiveDate?)
                                                  -> same for machines. Stamps
                                                     mobilised_date = effectiveDate
                                                     (YYYY-MM-DD, when the move
                                                     REALLY happened — backdate for
                                                     corrections) or today when
                                                     omitted. The transfer log keeps
                                                     its own entry timestamp.
   await Dash.getTransferLog(limit?)              -> the movement history, ordered by
                                                     effective_date (when it really
                                                     happened; moved_at = entry time),
                                                     management/office only
   await Dash.updateTransfer(transferId, {effectiveDate?, remarks?})
                                           -> fix a history row's date/remarks
                                              (omitted = unchanged). Wrong sites?
                                              delete the row + addPastMove instead.
   await Dash.deleteTransfer(transferId)   -> remove a mistaken history row (any
                                              plan linked to it stays executed,
                                              just unlinked)
   await Dash.addPastMove({staffId? | machineId?, fromProjectId?, toProjectId?,
                           effectiveDate, remarks?})
                                           -> backfill pre-dashboard history
                                              (exactly one subject; null project =
                                              unassigned side). HISTORY ONLY — the
                                              current site / mobilised date are NOT
                                              touched; use moveStaff/moveMachine
                                              for the current stint.
   await Dash.getMovementPlans()           -> every movement plan (staff AND
                                              machine, all statuses, earliest
                                              planned date first). Pages show
                                              the status='planned' rows; a
                                              planned row whose date is past =
                                              overdue (amber). Any signed-in
                                              login may read (whereabouts).
   await Dash.addMovementPlan({staffId? | machineId?, plannedDate,
                               toProjectId?, remarks?})
                                           -> record an INTENDED move (exactly
                                              one of staffId/machineId;
                                              toProjectId null = mob out /
                                              demob to unassigned — yard trips
                                              use the HF-YARD-001 project).
                                              Plans NEVER auto-apply on their
                                              date — the office executes them.
   await Dash.executeMovementPlan(planId)  -> the move really happened: applies
                                              it through moveStaff/moveMachine
                                              rules (same validation, transfer
                                              log, mobilised_date stamp) and
                                              links the resulting transfer row
   await Dash.cancelMovementPlan(planId)   -> planned -> cancelled. Executed
                                              plans are immutable history.
   await Dash.addStaff({fullName, role, companyCode, employeeCode?, projectId?,
                        designation?, dateJoined?, contactNumber?,
                        countryOrigin?, allowDuplicate?})
                                           -> register a new worker. Throws
                                              'duplicate_name' (active same-name
                                              worker exists — retry with
                                              allowDuplicate after confirming) or
                                              'duplicate_employee_code'
   await Dash.addMachine({machineCode, machineType, brand?, model?,
                          registrationNo?, projectId?, serviceIntervalHours?})
                                           -> register a new machine. Throws
                                              'duplicate_machine_code'
   await Dash.setStaffActive(staffId, active) -> mark a worker left (false) or
                                              reactivate (true). Departure also
                                              locks their phone out of the punch
                                              app — intended.
   await Dash.getStaffDetail(staffId)      -> one worker's editable facts for
                                              the edit form (incl. contact/date
                                              joined — management/office only;
                                              whatsapp_name comes back read-only)
   await Dash.getWorkerDevices(staffId?)   -> punch-app enrolment state per worker
                                              (devices.view): is_enrolled, device
                                              label/bound_at/last_seen_at, and
                                              has_live_code + code_expires_at.
                                              Never returns the token or the code.
   await Dash.issueEnrolmentCode(staffId, hours?)
                                           -> { ok, enrolment_code_display,
                                              expires_at_local } (devices.manage).
                                              The code is shown ONCE and cannot be
                                              read back — reissue if it is lost.
                                              { ok:false, code:'worker_already_bound' }
                                              means release their phone first.
   await Dash.revokeEnrolmentCode(staffId) -> cancel a code issued by mistake
   await Dash.releaseDevice(staffId)       -> unbind a worker's phone (devices.manage)
                                              so a replacement can be enrolled
   await Dash.updateStaff(staffId, {fullName?, role?, companyCode?, employeeCode?,
                                    designation?, dateJoined?, contactNumber?,
                                    countryOrigin?, allowDuplicate?})
                                           -> partial update (omitted/blank field
                                              = unchanged). Throws duplicate_name /
                                              duplicate_employee_code like addStaff.
   await Dash.updateMachine(machineId, {machineType?, brand?, model?,
                            registrationNo?, serialNumber?, yearManufactured?,
                            serviceIntervalHours?, status?, mobilisedDate?,
                            clearMobilised?})
                                           -> partial machine edit (blank =
                                              unchanged). mobilisedDate is a
                                              CORRECTION — moves stamp it
                                              themselves; clearMobilised nulls
                                              it. machine_code is NOT editable
                                              — bot matching key. (next-move
                                              editing removed in 0049 — plan
                                              moves via addMovementPlan.)
   await Dash.addServiceRecord(machineId, {serviceDate, serviceType, description?,
                               hourMeter?, parts?, costTotal?, vendor?, remarks?})
                                           -> log a service/repair; machines
                                              mirror columns update via trigger
   await Dash.setMachineHourMeter(machineId, hours, date?)
                                           -> manual hour-meter reading (writes
                                              the daily log; machine must be
                                              assigned to a site) — lights the
                                              service-due engine
   await Dash.getMachineUtilization()      -> per machine, last 30 days: days
                                              operating/standby/breakdown, hours,
                                              fuel
   await Dash.getMachineProductivity()     -> per machine: tagged boring metres,
                                              piles, last activity date
   NOTE: adding/editing/deactivating and readings are for dashboard logins
   only — the bot's key is deliberately refused (it reports through its own
   tables; it never edits identity data).

   ISSUE COMMANDS (writes = management/office, database-enforced; the status
   audit trail is enforced by construction — updates go through issue_updates
   and a trigger propagates status + stamps resolved_date)
   -----------------------------------------------------------------------------
   await Dash.getIssueUpdates()            -> every issue's full update trail
                                              (newest first, with updater name)
   await Dash.addIssueUpdate(issueId, {comment, newStatus?, effectiveDate?})
                                           -> add a progress note and/or change
                                              status (in_progress/resolved/
                                              closed/open=reopen). effectiveDate
                                              (YYYY-MM-DD) = when it was REALLY
                                              fixed — stamps resolved_date
   await Dash.setIssueMeta(issueId, {priority?, category?, assignedToId?,
                                     clearAssignee?})
                                           -> triage; the change is also written
                                              into the trail automatically
   await Dash.addIssue({projectId, title, description?, category?, priority?,
                        machineId?, assignedToId?})
                                           -> office-raised issue; numbering is
                                              max+1 (the sequence is unreliable)

   MONEY COMMANDS (management/office designations only — the DATABASE refuses
   everyone else with 'not_authorised'; pages must render these sections
   silently absent when the call throws, never an error banner)
   -----------------------------------------------------------------------------
   await Dash.getClaimSummaries()          -> one row per project that has BQ/claim
                                              data: contract sum (orig + VO), claimed/
                                              certified to date, retention held,
                                              claimed-not-certified gap, last claim
   await Dash.getClaimRegister(projectId)  -> that project's progress claims, newest
                                              first (claimed vs certified per claim)
   await Dash.getBqStatus(projectId)       -> that project's BQ lines with cumulative
                                              claimed / certified qtys and %
   await Dash.getClaimLines(projectId)     -> every claim's lines for the project
                                              (newest claim first), each with
                                              previous / this-claim / cumulative qty
                                              — the paper IPC's PREVIOUS WD /
                                              CURRENT WD / GROSS WD columns

   MONEY WRITE COMMANDS (same management/office database gate; each returns
   { ok, ... } or throws with .message = the database's error code)
   -----------------------------------------------------------------------------
   await Dash.createClaim(projectId, {periodTo, submittedDate, retentionPct,
                                      retentionCapPct, remarks})
                                           -> { ok, claim_id, claim_no } — number
                                              auto-assigned (next in sequence)
   await Dash.setClaimLine(claimId, bqItemId, qtyClaimed, remarks?)
                                           -> add/correct one line's THIS-period
                                              qty; qty 0 on an uncertified line
                                              removes it
   await Dash.updateClaim(claimId, {periodTo, submittedDate, retentionPct,
                                    retentionCapPct, remarks})
                                           -> fix header facts (null = unchanged)
   await Dash.certifyClaimLine(claimId, bqItemId, qtyCertified|null)
                                           -> record certified qty (null clears)
   await Dash.setClaimStatus(claimId, status, certifiedDate?)
                                           -> submitted | certified | paid
   await Dash.deleteClaim(claimId)         -> latest claim of its project ONLY

   USER ADMINISTRATION COMMANDS (0070/0071 — users.html / roles.html)
   The database enforces everything: reads need the users.view permission,
   account changes users.edit/create/approve, permission changes users.manage
   (owner-only today). Three rules it will refuse on, so the UI should not
   offer: you cannot change your own access; you can only manage people MORE
   JUNIOR than yourself; you can only hand out profiles BELOW your own rank.
   -----------------------------------------------------------------------------
   await Dash.getUserAccounts(status?)     -> every dashboard account with its
                                              names AND ids (profile/company/
                                              department/designation — ids feed
                                              the edit form), site + override
                                              counts, last seen. Optional
                                              status filter ('pending' etc.)
   await Dash.getUserEffectiveAccess(userId)
                                           -> all 76 permissions for ONE person:
                                              granted yes/no + SOURCE ('profile',
                                              'granted for this person',
                                              'removed for this person',
                                              'not granted') + the reason text.
                                              The permission editor's read.
   await Dash.getAdminReference()          -> ONE object with the dropdown
                                              lists: access_profiles (each with
                                              assignable=true when the caller
                                              may hand it out — filter on it,
                                              never show refusable options),
                                              departments, designations,
                                              companies, modules (plain-language
                                              group headings), my_rank
   await Dash.getUnlinkedLogins()          -> logins created in the Supabase
                                              console that have no dashboard
                                              account yet — the "to set up" tab
   await Dash.createUserAccount(userId, {fullName, companyId, accessProfileId,
                                         departmentId?, designationId?, staffId?})
                                           -> turn an unlinked login into an
                                              ACTIVE account in one step ("set
                                              up a login"). Throws
                                              login_not_found /
                                              account_already_exists /
                                              staff_already_linked /
                                              no_access_profile
   await Dash.updateUserAccount(userId, {fullName?, departmentId?, designationId?,
                                         companyId?, staffId?, clearStaff?})
                                           -> edit WHO somebody is (identity
                                              only — never what they may do;
                                              omitted = unchanged). Editing
                                              your own row is allowed.
   await Dash.approveUserAccount(userId, {accessProfileId, designationId?,
                                          departmentId?, staffId?, companyId?})
                                           -> approve a pending account and
                                              switch it on (kept for when
                                              signups return; today accounts
                                              are born active via
                                              createUserAccount)
   await Dash.setUserStatus(userId, status, reason?)
                                           -> active | suspended | disabled |
                                              pending. Suspend/disable stores
                                              the reason.
   await Dash.setUserAccessProfile(userId, accessProfileId)
                                           -> change what somebody may do —
                                              owner-only today (users.manage)
   await Dash.getUserProjectAssignments(userId)
                                           -> that person's assigned sites WITH
                                              the assignment_id that
                                              unassignUserProject needs
   await Dash.assignUserProject(userId, projectId, role?, endsOn?)
                                           -> put somebody on a site (role:
                                              member | supervisor |
                                              project_manager; endsOn optional)
   await Dash.unassignUserProject(assignmentId) -> take them off it
   await Dash.setUserPermissionOverride(userId, permissionCode, effect, reason,
                                        {expiresAt?, projectId?})
                                           -> one exception for one person:
                                              effect 'grant' | 'deny'. reason
                                              is REQUIRED (shown next to the
                                              permission forever). projectId
                                              only on site-scoped permissions.
                                              You cannot grant what you do not
                                              hold yourself.
   await Dash.clearUserPermissionOverride(userId, permissionCode)
                                           -> back to the profile default
   await Dash.resetUserPermissions(userId) -> clear ALL of somebody's
                                              exceptions ("use role default")
   await Dash.getAccessProfilePermissions(accessProfileId)
                                           -> what one access profile grants,
                                              in plain words (roles.html loads
                                              this when a card opens)

   HELPERS
   -----------------------------------------------------------------------------
   Dash.todayKL()        -> 'YYYY-MM-DD' for TODAY in Malaysia time (never use
                            new Date().toISOString() — that is UTC and is wrong
                            for 8 hours every evening)
   Dash.currentYearKL()  -> e.g. 2026
   Dash.klTime(ts)       -> '07:45 AM'      (Malaysia time)
   Dash.klDateTime(ts)   -> '02 Jul, 07:45 AM'
   ============================================================================= */
(function () {
  "use strict";

  var cfg = window.DASH_CONFIG;

  // A password-reset link arrives as  ...#access_token=…&type=recovery  and is a
  // REAL SIGN-IN: supabase-js turns it into an ordinary session that carries no
  // marker saying "this person only came here to change their password". So the
  // only trustworthy signal is the URL itself — and the library erases it.
  //
  // Timing (checked against the vendored build, supabase-js 2.108.2):
  //   * createClient only STARTS the async initialise, so the hash is still
  //     intact on the line below;
  //   * initialise then fetches /auth/v1/user and sets location.hash = "",
  //     so the hash is gone after the first await anywhere in the app.
  // Hence: read it here, synchronously, before createClient. Every page loads
  // this file before its own script, so one capture covers the whole app.
  //
  // Supabase's PASSWORD_RECOVERY event is deliberately NOT used: it fires once
  // from a setTimeout and is never replayed, so any code that awaits a session
  // first misses it permanently.
  var _initialHash = (window.location.hash || "");

  var sb  = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);
  // supabase-js keeps the login session in localStorage and refreshes it
  // automatically — nothing to manage here.

  // Did this page load from a password-reset link?
  function recoveryPending() {
    return /(^|[#&])type=recovery(&|$)/.test(_initialHash);
  }

  // Supabase reports a dead link by redirecting with an error in the hash and
  // no token at all, e.g.
  //   #error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired
  // Returns that description in readable form, or null when the link was fine.
  function linkError() {
    if (!/(^|[#&])error/.test(_initialHash)) return null;
    var params = new URLSearchParams(_initialHash.replace(/^#/, ""));
    // error_description is prose; error is a code like "server_error", so
    // underscores become spaces too when we have to fall back to it.
    var desc = params.get("error_description") || params.get("error") || "";
    desc = desc.replace(/\+/g, " ").replace(/_/g, " ").trim();
    if (!desc) return "That link is no longer valid.";
    return desc.charAt(0).toUpperCase() + desc.slice(1) + ".";
  }

  // ---- auth ----------------------------------------------------------------
  async function signIn(email, password) {
    var res = await sb.auth.signInWithPassword({ email: email, password: password });
    if (res.error) return { ok: false, message: res.error.message };
    return { ok: true };
  }

  async function signOut() {
    await sb.auth.signOut();
    window.location.replace("login.html");
  }

  // Sign out WITHOUT choosing where to go next — the caller redirects. Used by
  // reset.html, which needs to land on login.html?reset=1 to show its
  // confirmation. Never throws: if the sign-out call fails the session is
  // stale anyway, and the caller still wants to move on.
  async function signOutQuiet() {
    try { await sb.auth.signOut(); } catch (e) { /* already gone */ }
  }

  async function getUser() {
    // Usually a local read. NOT always free: on a page opened from a magic /
    // recovery link this awaits the library's initialise, which calls
    // /auth/v1/user before the session exists.
    var res = await sb.auth.getSession();
    return (res.data && res.data.session) ? res.data.session.user : null;
  }

  async function requireLogin() {
    var user = await getUser();
    if (!user) { window.location.replace("login.html"); return null; }
    return user;
  }

  // Create an account. This does NOT grant any access: the new auth user has no
  // row in user_accounts, so every database gate refuses them until an
  // administrator approves and assigns an access profile. See migration 0059.
  async function signUp(email, password) {
    var res = await sb.auth.signUp({
      email: email,
      password: password,
      options: { emailRedirectTo: window.location.origin + basePath() + "pending.html" }
    });
    if (res.error) return { ok: false, message: res.error.message };
    // Supabase returns a user with no session when email confirmation is on
    var needsConfirm = !(res.data && res.data.session);
    return { ok: true, needsConfirm: needsConfirm };
  }

  // Hand off to Google / Microsoft. The provider must be enabled in the Supabase
  // dashboard first — see AUTH_PROVIDERS in config.js. Supabase validates the
  // redirect against its own allow-list, which is what stops an open redirect.
  async function signInWithProvider(provider) {
    var res = await sb.auth.signInWithOAuth({
      provider: provider,
      options: { redirectTo: window.location.origin + basePath() + "index.html" }
    });
    if (res.error) return { ok: false, message: res.error.message };
    return { ok: true };            // the browser is navigating away
  }

  // Sends the "set a new password" email. It must land on reset.html, NOT on
  // login.html — login.html bounces anyone holding a session to the dashboard,
  // and a recovery link is a session, so pointing it there means the password
  // never actually gets changed.
  // NOTE this URL must also be on Supabase's Redirect URLs allow-list, or
  // Supabase ignores it and falls back to the Site URL.
  async function resetPassword(email) {
    var res = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + basePath() + "reset.html"
    });
    if (res.error) return { ok: false, message: res.error.message };
    return { ok: true };
  }

  // Used by reset.html. Needs the session the recovery link just created.
  async function updatePassword(newPassword) {
    var res = await sb.auth.updateUser({ password: newPassword });
    if (res.error) return { ok: false, message: res.error.message };
    return { ok: true };
  }

  // Change the signed-in person's password from inside the dashboard (the
  // account menu in shell.js). Three steps, in order:
  //   1. prove the CURRENT password by signing in with it again. Supabase has
  //      no "check this password" call, and a fresh sign-in is also exactly
  //      what its optional "secure password change" setting demands, so this
  //      works whichever way that setting is switched;
  //   2. save the new one;
  //   3. sign out every OTHER device (scope "others"): a lost phone cannot
  //      renew its session once the password is changed at the office. It
  //      keeps working only until its current access token runs out (the
  //      Supabase JWT, up to an hour) — not instantly, so the card says
  //      "will need to sign in again". THIS browser keeps its session (the
  //      owner chose "stay signed in").
  // Why ask for the current password at all: sessions never expire on their
  // own (only the idle timer signs people out), so an unattended laptop must
  // not let a passer-by lock the real user out.
  // Returns { ok:true } or { ok:false, reason, message }; reason is one of
  //   wrong_current | short | weak | same | rate_limited | offline | error
  // and message is Supabase's own wording, for a fallback the caller may show.
  async function changePassword(currentPassword, newPassword) {
    var user = await getUser();
    if (!user || !user.email) return { ok: false, reason: "error", message: "Not signed in." };

    var check = await sb.auth.signInWithPassword({ email: user.email, password: currentPassword });
    if (check.error) {
      return { ok: false, reason: passwordErrorReason(check.error, true), message: check.error.message };
    }

    var res = await sb.auth.updateUser({ password: newPassword });
    if (res.error) {
      return { ok: false, reason: passwordErrorReason(res.error, false), message: res.error.message };
    }

    // Best effort: if this call fails the password is still changed, and the
    // other devices simply keep working until their own session ends.
    try { await sb.auth.signOut({ scope: "others" }); } catch (e) { /* see above */ }
    return { ok: true };
  }

  // Supabase's auth errors carry a short code (err.code) on current builds and
  // only a sentence on older ones. Test both, code first.
  function passwordErrorReason(err, checkingCurrent) {
    var code = (err && err.code) || "";
    var msg  = String((err && err.message) || "");
    if (code === "invalid_credentials" || /invalid login credentials/i.test(msg)) {
      return checkingCurrent ? "wrong_current" : "error";
    }
    if (code === "same_password" || /different from the old|same as the old/i.test(msg)) return "same";
    if (/should be at least|too short/i.test(msg)) return "short";
    // "weak_password" also covers the leaked-password (HaveIBeenPwned) check
    if (code === "weak_password" || /weak|easy to guess|pwned|leaked/i.test(msg)) return "weak";
    if (code === "over_request_rate_limit" || /rate limit|too many|for security purposes/i.test(msg)) return "rate_limited";
    if ((err && err.status === 0) || /failed to fetch|network|load failed/i.test(msg)) return "offline";
    return "error";
  }

  // the directory the app is served from — "/" locally, "/hf-dashboard/" on Pages
  function basePath() {
    var p = window.location.pathname;
    return p.slice(0, p.lastIndexOf("/") + 1);
  }

  // ---- who am I, and what may I do ------------------------------------------
  //
  // ONE call answers both. getMyAccess() returns a verdict, never a bare null,
  // because "the server said you have no account" and "the network dropped" are
  // completely different situations that used to look identical:
  //
  //     { ok: true,  access: {...} }
  //     { ok: false, reason: "no_account" }   -> signed in, not set up yet
  //     { ok: false, reason: "error", message } -> could not tell; assume nothing
  //
  // The old code collapsed all three into null, so a moment of bad wifi told a
  // director they were "not linked to a staff record" and stripped their menu.
  // Only SUCCESS is cached — an error must not stick for the life of the page.
  var _access;
  async function getMyAccess() {
    if (_access !== undefined) return _access;

    var res;
    try {
      res = await sb.rpc("get_my_access");
    } catch (e) {
      return { ok: false, reason: "error", message: String(e && e.message || e) };
    }

    if (res.error) {
      // get_my_access() arrives with migration 0062. Until that is applied the
      // function does not exist, so fall back to the old profile call and run
      // in legacy mode. This is what lets the frontend ship before or after the
      // database work without a flag day.
      if (isMissingFunction(res.error)) return await legacyAccess();
      return { ok: false, reason: "error", message: res.error.message };
    }

    if (!res.data || res.data.length === 0) {
      _access = { ok: false, reason: "no_account" };
      return _access;
    }

    var a = res.data[0];
    a.permissions = a.permissions || [];
    a.project_ids = a.project_ids || [];
    a.legacy = false;
    _access = { ok: true, access: a };
    return _access;
  }

  function isMissingFunction(err) {
    // PostgREST says PGRST202 for "no function matches"; older/edge cases show
    // up as a 404 or the phrase itself.
    var code = (err && err.code) || "";
    var msg  = String((err && err.message) || "");
    return code === "PGRST202" || code === "404" || /could not find the function/i.test(msg);
  }

  // Pre-0062 behaviour, expressed through the new shape so callers need no
  // special case. Permissions are unknown, so can() falls back to the old
  // two-tier rule (see below).
  async function legacyAccess() {
    var res;
    try {
      res = await sb.rpc("get_my_profile");
    } catch (e) {
      return { ok: false, reason: "error", message: String(e && e.message || e) };
    }
    if (res.error) return { ok: false, reason: "error", message: res.error.message };
    if (!res.data || res.data.length === 0) {
      _access = { ok: false, reason: "no_account" };
      return _access;
    }
    var p = res.data[0];
    _access = { ok: true, access: {
      full_name: p.full_name,
      designation: p.designation,
      role: p.role,
      status: "active",
      access_profile_code: p.designation,
      access_profile_name: null,
      scope_all_projects: true,
      permissions: [],
      project_ids: [],
      legacy: true,
      legacy_is_office: (p.designation === "management" || p.designation === "office")
    }};
    return _access;
  }

  // May the signed-in person do this? e.g. Dash.can("piles.edit")
  //
  // Buttons only. The database refuses the write regardless — see the gates in
  // migrations 0059-0066. Hiding a control the person cannot use stops the
  // interface lying to them; it is not what keeps them out.
  //
  // Call getMyAccess() once before using this (shell.js does it on boot).
  function can(permission) {
    if (!_access || !_access.ok) return false;
    var a = _access.access;
    if (a.status !== "active") return false;
    // before 0062 there is no permission list, so behave exactly as the old
    // dashboard did rather than guessing
    if (a.legacy) return !!a.legacy_is_office;
    return a.permissions.indexOf(permission) !== -1;
  }

  // Kept for the pages that already use it, and for shell.js's fallback path.
  // Same three-column shape as before: { full_name, designation, role } or null.
  async function getMyProfile() {
    var r = await getMyAccess();
    if (!r.ok) return null;
    return {
      full_name: r.access.full_name,
      designation: r.access.designation,
      role: r.access.role
    };
  }

  // ---- tiny query helper: unwrap data or throw the error --------------------
  async function q(builder) {
    var res = await builder;
    if (res.error) {
      // An expired or revoked login used to surface as a red "could not load"
      // banner on every panel. Send them back to sign in instead.
      if (isAuthExpired(res.error)) { await signOutQuiet(); window.location.replace("login.html"); }
      throw res.error;
    }
    return res.data;
  }

  function isAuthExpired(err) {
    var code   = (err && err.code) || "";
    var status = (err && err.status) || 0;
    var msg    = String((err && err.message) || "");
    return status === 401 || code === "PGRST301" ||
           /jwt expired|invalid jwt|jwt.*malformed/i.test(msg);
  }

  // ---- data ------------------------------------------------------------------
  function getOverview() {
    return q(sb.from("v_company_overview").select("*").single());
  }

  function getProjectPulse() {
    return q(sb.from("v_project_pulse").select("*")
      .eq("project_status", "active")
      .order("project_code"));
  }

  function getProjects() {
    // v_project_pulse = bored-piling projects only (all statuses) — the whole
    // dashboard is scoped to the HF Bored Piles line for now.
    return q(sb.from("v_project_pulse").select("*")
      .order("project_status").order("project_code"));
  }

  function getPileRegister(projectId, status) {
    var b = sb.from("v_pile_register").select("*")
      .eq("project_id", projectId)
      .order("pile_mark_no");
    if (status && status !== "all") b = b.eq("construction_status", status);
    return q(b);
  }

  function getProjectSupervisors() {
    return q(sb.from("v_project_supervisors").select("*"));
  }

  function getProjectDailyOutput() {
    // last 28 days, newest first (view is pre-filtered and pre-ordered)
    return q(sb.from("v_project_daily_output").select("*"));
  }

  function getIssues(status) {
    var b = sb.from("v_issue_board").select("*");
    if (!status || status === "open") b = b.in("status", ["open", "in_progress"]);
    else if (status !== "all")        b = b.eq("status", status);
    return q(b.order("priority_sort").order("raised_date", { ascending: false }));
  }

  function getMachines() {
    // the view orders by machine code (since 0030)
    return q(sb.from("v_machine_fleet").select("*"));
  }

  function getMachineServiceHistory() {
    // full servicing history, newest first (view is pre-ordered)
    return q(sb.from("v_machine_service_history").select("*"));
  }

  function getMachineActivity() {
    // last 14 days of daily machine reports, newest first (view is pre-ordered)
    return q(sb.from("v_machine_recent_activity").select("*"));
  }

  // ---- deliveries ----------------------------------------------------------
  // What went out, where it went, who drove it, and whether it landed. A
  // delivery is a TRIP — one lorry-load, one D.O., a LIST of items — so each
  // row comes back with its items nested. The page used to read a static file
  // written on the office machine; it is a table now, so the published
  // dashboard can add a trip too and the record is no longer readable by
  // anyone who guesses the URL.
  //
  // ONE CALL returns the lines, the driver list AND whether this login may
  // change any of it — the page draws all three, and a second round trip is
  // one more chance for it to render half of itself.
  function getDeliveries(fromDate, toDate) {
    return q(sb.rpc("get_deliveries", {
      p_from: fromDate || null, p_to: toDate || null
    }));
  }

  // Send the WHOLE trip every time — header AND the full item list. This is an
  // upsert of one delivery, not a merge: the items are REPLACED, because the
  // list on screen is the list that was on the lorry, and an item the office
  // deleted must not survive because the payload forgot to mention it.
  //
  // No id = a new trip (deliveries.create); an id = an edit (deliveries.edit).
  // The database stamps arrived_at the first time the tick goes on and clears
  // it if the tick comes off.
  function saveDelivery(row) {
    return q(sb.rpc("save_delivery", {
      p_delivery_id: row.id || null,
      p_date:    row.date   || null,
      p_from:    row.from   || "",
      p_to:      row.to     || "",
      p_driver:  row.driver || "",
      p_do:      row.doNum  || "",
      p_remark:  row.remark || "",
      p_arrived: !!row.received,
      p_items:  (row.items || []).map(function (i) {
        return { item: String(i.item || ""), qty: String(i.qty || "") };
      })
    }));
  }

  function deleteDelivery(deliveryId) {
    return q(sb.rpc("delete_delivery", { p_delivery_id: deliveryId }));
  }

  // The driver list, grouped in the office's own order (loader, cargo, lorry).
  // Adding a name that was taken off before puts it back rather than failing;
  // removing one only deactivates it, so the deliveries that name already
  // drove keep the name they were written with.
  function saveDeliveryDriver(name, vehicle) {
    return q(sb.rpc("save_delivery_driver", {
      p_name: name, p_vehicle: vehicle || "Lorry"
    }));
  }

  function deleteDeliveryDriver(name) {
    return q(sb.rpc("delete_delivery_driver", { p_name: name }));
  }

  function getShifts(date, projectId) {
    // ALWAYS pass a date — null would return every day ever recorded
    return q(sb.rpc("get_daily_shifts", {
      p_work_date: date, p_project_id: projectId || null
    }));
  }

  // The same rows as getShifts, over a date range (DB 0101) — COMPLETE, or an
  // error. Never a short answer.
  //
  // Why (27 Oct 2026): the API hands back at most a set number of rows per
  // request (Supabase "Max Rows", 1,000 today) and drops the rest WITHOUT an
  // error. October 2026 passed 1,000 worker-days across all sites, and the
  // Month view and the payroll Excel quietly stopped part-way through the
  // 21st. So the range is read in pieces of a week, each piece is paged, and
  // the database's own row count (count=exact) is the test of completeness:
  //   - each piece is read until its rows reach the count, in a fixed order
  //     (work day, then worker), so pages cannot overlap or skip;
  //   - the count changing while a piece is read (a punch landed) re-reads
  //     that piece, up to three times;
  //   - no count, a page that stops short, a row outside the piece's dates or
  //     the same worker-day twice FAILS the whole read (code incomplete_read).
  // The pages print that error instead of totals, so a short month is never
  // shown and a short payroll file is never built. The page size is only an
  // ask: a server that answers fewer rows per request is paged just the same.
  //
  // Resolves to NULL — not an error — when the database does not have the
  // function yet (pre-0101), so the caller falls back to asking day by day.
  // Every other failure (not authorised, range too long, expired login)
  // still throws as usual.
  var RANGE_PIECE_DAYS = 7;
  var RANGE_PAGE_ROWS = 1000;
  function incompleteRead(why) {
    var e = new Error("The month could not be read in full, so nothing is shown. Try again.");
    e.code = "incomplete_read";
    e.details = why;
    return e;
  }
  function rangePieces(from, to) {
    var out = [], d = new Date(from + "T00:00:00Z"), end = new Date(to + "T00:00:00Z");
    while (d <= end) {
      var a = d.toISOString().slice(0, 10);
      var b = new Date(Math.min(end.getTime(), d.getTime() + (RANGE_PIECE_DAYS - 1) * 86400000)).toISOString().slice(0, 10);
      out.push([a, b]);
      d = new Date(b + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1);
    }
    return out;
  }
  // A count-neutral change between pages (fix 7, 28 Oct 2026): a row out and
  // another in keeps the count yet shifts the rows under the pages, so a live
  // row is skipped and the gone one kept — and nothing above can see it. So a
  // piece that took more than one page is read a second time (check), and both
  // reads must name the same worker-days in the same order; a difference reads
  // the piece again, counted with the re-reads above, and still changing after
  // three fails closed the same way. One page is one snapshot: no second read.
  function rangeKeys(rows) {
    return rows.map(function (r) { return r.staff_id + "|" + String(r.work_date || "").slice(0, 10); }).join(",");
  }
  async function readRangePiece(from, to, projectId, attempt, check) {
    var rows = [], total = null, pages = 0;
    for (;;) {
      var res = await sb.rpc("get_shifts_range", { p_from: from, p_to: to, p_project_id: projectId || null }, { count: "exact" })
        .order("work_date", { ascending: true }).order("staff_id", { ascending: true })
        .range(rows.length, rows.length + RANGE_PAGE_ROWS - 1);
      if (res.error) {
        if (isAuthExpired(res.error)) { await signOutQuiet(); window.location.replace("login.html"); }
        throw res.error;
      }
      if (!Number.isFinite(res.count) || res.count < 0) throw incompleteRead("no row count for " + from + ".." + to);
      if (total === null) total = res.count;
      else if (res.count !== total) {              // the range changed between pages: read the piece again
        if ((attempt || 1) < 3) return readRangePiece(from, to, projectId, (attempt || 1) + 1, check);
        throw incompleteRead("still changing after 3 reads: " + from + ".." + to);
      }
      var page = res.data || [];
      pages++;
      rows = rows.concat(page);
      if (rows.length >= total) break;
      if (!page.length) throw incompleteRead("stopped at " + rows.length + " of " + total + ": " + from + ".." + to);
    }
    if (rows.length !== total) throw incompleteRead(rows.length + " rows for a count of " + total + ": " + from + ".." + to);
    rows.forEach(function (r) {
      var day = String(r.work_date || "").slice(0, 10);
      if (day < from || day > to) throw incompleteRead("a row for " + day + " in " + from + ".." + to);
    });
    if (pages > 1 && !check) {
      var again = await readRangePiece(from, to, projectId, attempt, true);
      if (rangeKeys(again) !== rangeKeys(rows)) {
        if ((attempt || 1) < 3) return readRangePiece(from, to, projectId, (attempt || 1) + 1);
        throw incompleteRead("still changing after 3 reads: " + from + ".." + to);
      }
    }
    return rows;
  }
  async function getShiftsRange(from, to, projectId) {
    var pieces = rangePieces(from, to), got;
    try {
      got = await Promise.all(pieces.map(function (p) { return readRangePiece(p[0], p[1], projectId); }));
    } catch (e) {
      if (isMissingFunction(e)) return null;
      throw e;
    }
    var all = [], seen = {};
    got.forEach(function (rows) { all = all.concat(rows); });
    all.forEach(function (r) {
      var k = r.staff_id + "|" + String(r.work_date).slice(0, 10);
      if (seen[k]) throw incompleteRead("twice: " + k);
      seen[k] = true;
    });
    // the function's own order: work day, then name (the pages group and sort from here)
    return all.sort(function (a, b) {
      var da = String(a.work_date).slice(0, 10), db = String(b.work_date).slice(0, 10);
      if (da !== db) return da < db ? -1 : 1;
      var na = String(a.full_name || ""), nb = String(b.full_name || "");
      if (na !== nb) return na < nb ? -1 : 1;
      return String(a.staff_id) < String(b.staff_id) ? -1 : 1;
    });
  }

  // ---- forgotten punch-outs (0084) ---------------------------------------
  // Shifts a worker never closed, from finished days. The list only: since
  // 0088 the system closes them at 06:05 the next morning, and the office
  // sets the real knock-off time through setDayCorrection (0090) like any
  // other wrong day. closeShift / reopenShift were retired with DB 0113.
  function getOpenShifts() {
    return q(sb.rpc("get_open_shifts"));
  }

  // ---- office corrections to a day's hours (0090–0092) --------------------
  // A worker's punch rows are NEVER edited or deleted — "else they would say we
  // are taking advantage." The office's ruling on a day's true hours lives in
  // its own layer on top, one row per person per day, and both stay visible:
  // "tapped 7:58 · office set 8:30 — reason".
  //
  // Send the WHOLE ruling every time. This is an upsert of the day, not a merge
  // into the previous correction, so prefill the form from the current one or a
  // re-save will silently drop the end you left out. A null time means "keep
  // the worker's raw punch for that end"; the two laid together must still make
  // a complete pair. The reason is required and the worker reads it in their
  // own app history, so it is written for them, not for us.
  // shiftNo (optional): rule ONE shift of a day that holds several (the
  // Exceptions page always names it). Left out, the database rules the
  // day's only shift and refuses a day with more than one.
  function setDayCorrection(staffId, workDate, inAtISO, outAtISO, reason, shiftNo) {
    var args = {
      p_staff_id: staffId,
      p_work_date: workDate,
      p_in_at:  inAtISO  || null,
      p_out_at: outAtISO || null,
      p_reason: reason
    };
    if (shiftNo != null && shiftNo !== "") args.p_shift_no = Number(shiftNo);
    return q(sb.rpc("set_day_correction", args));
  }

  // Drops the ruling; the worker's raw punches stand again. Both this and the
  // set above are audit-logged old→new by the database.
  // shiftNo (optional, 28 Oct 2026): drop the rulings on ONE shift of a day that
  // holds several (clear_shift_correction) — the Attendance page names it on a
  // day whose other shift the office removed, where a whole-day ruling cannot
  // stand (0128). Left out, the day's whole-day ruling, as before.
  function clearDayCorrection(staffId, workDate, shiftNo) {
    if (shiftNo != null && shiftNo !== "") {
      return q(sb.rpc("clear_shift_correction", { p_staff_id: staffId, p_work_date: workDate, p_shift_no: Number(shiftNo) }));
    }
    return q(sb.rpc("clear_day_correction", {
      p_staff_id: staffId, p_work_date: workDate
    }));
  }

  function getSitesMissingGeofence() {
    return q(sb.rpc("get_sites_missing_geofence"));
  }

  // Set a site's GPS centre + fence radius (attendance.manage). Until a site has
  // this, every punch there records as 'no_geofence' — verified by nothing — and
  // the punch cannot tell the office which site a worker was really at.
  function setSiteCoords(projectId, lat, lng, radiusM) {
    return q(sb.rpc("set_site_coords", {
      p_project_id: projectId,
      p_lat: Number(lat),
      p_lng: Number(lng),
      p_radius: (radiusM === undefined || radiusM === null || radiusM === "") ? null : Number(radiusM),
      p_set_by: null                       // ignored for a signed-in user; the DB uses their own id
    }));
  }

  function getRecentPunches(date, projectId, limit) {
    return q(sb.rpc("get_recent_punches", {
      p_project_id: projectId || null, p_work_date: date, p_limit: limit || 200
    }));
  }

  function getLeaveBalances(year) {
    return q(sb.rpc("get_leave_balance", { p_staff_id: null, p_year: year }));
  }

  function getLeaveRequests(year, status) {
    return q(sb.rpc("get_leave_requests", {
      p_staff_id: null,
      p_status: (status && status !== "all") ? status : null,
      p_year: year
    }));
  }

  // ---- worker requests: missed shifts + time changes (requests.html) -------
  // A worker asks from the punch app; the office rules on the dashboard. One
  // call returns the rows (newest first) AND the pending/approved/rejected
  // counts. opts: { status, projectId, from, to, limit } — status null or
  // "all" = every status. The *_local fields are Malaysia time, ready to show.
  function getAttendanceRequests(opts) {
    opts = opts || {};
    return q(sb.rpc("get_attendance_requests", {
      p_status: (opts.status && opts.status !== "all") ? opts.status : null,
      p_project_id: opts.projectId || null,
      p_from: opts.from || null,
      p_to: opts.to || null,
      p_limit: opts.limit || 300
    }));
  }

  // decision: 'approved' | 'rejected'. A refusal (already reviewed, overlaps
  // an existing shift, …) comes back as DATA — { ok:false, code, message } —
  // not as a thrown error, so the caller shows the message as it is.
  function reviewAttendanceRequest(requestId, decision, note) {
    return q(sb.rpc("review_attendance_request", {
      p_request_id: requestId, p_decision: decision, p_note: note || null
    }));
  }

  // Undo an APPROVED request: it turns Rejected and the approval is withdrawn.
  // The note (why) is required. Same shape: { ok:true, status, message } or
  // { ok:false, code, message } — not_approved, note_required,
  // punches_changed, not_found — as data, not a thrown error.
  function revokeAttendanceRequest(requestId, note) {
    return q(sb.rpc("revoke_attendance_request", {
      p_request_id: requestId, p_note: note || null
    }));
  }

  // ---- the punch Exceptions queue (DB 0124, exceptions.html) ---------------
  // Since 0124 nothing is auto-closed; what the punch system cannot settle on
  // its own lands here for the office. One row per shift AND kind, for the
  // dates from..to (both inclusive; null = the last 31 days):
  //   missed       left without a punch-out (the worker said so, or 48 h passed)
  //   long_open    still open 20 h or more (0130; was 16 h)
  //   overlong     closed over the long-shift line of its day and not accepted: unpriced (0131: 20 h to 31 Oct 2026, 24 h from 1 Nov)
  //   early_start  a site worker's start before 06:00, not accepted: counts from the day's start (both rules; D26, 10 Nov 2026)
  // A finish time the worker declared rides on the row as request_id /
  // declared_out_at / request_pending (it is a Change Times request). Each row
  // also carries the shift AS RULED (official_in_at, official_out_at, adjusted,
  // adjust_reason) so the office can rule a time in place. Both dates null =
  // every unresolved shift since the rule's start date (the database's floor).
  // Off-site punch-outs sort first within a kind. Compare With Crew is
  // getShifts(work_date, project_id). Resolves to NULL — not an error — when
  // the database predates 0124, so the page can ship before the migration.
  async function getPunchExceptions(from, to) {
    try {
      return await q(sb.rpc("get_punch_exceptions", { p_from: from || null, p_to: to || null }));
    } catch (e) {
      if (isMissingFunction(e)) return null;
      throw e;
    }
  }

  // The payroll-close list: every worker day in from..to that would reach
  // payroll with no figure (why = missed / open / overlong / unpriced) or with a
  // request still waiting (pending_request). NULL before 0124, as above.
  async function getUnpricedDays(from, to) {
    try {
      return await q(sb.rpc("get_unpriced_days", { p_from: from, p_to: to }));
    } catch (e) {
      if (isMissingFunction(e)) return null;
      throw e;
    }
  }

  // 0131: the work rules (company_work_rules) — every time word on the pages
  // (the chip's hover, the legend's prose, the Excel note, the Exceptions
  // helper) comes from the rule in force for a company and a date, never from
  // fixed text. Asked once per page load; an older database (no function)
  // answers [] and the pages fall back to generic words.
  var rulesPromise = null;
  function getWorkRules(fresh) {
    if (fresh) rulesPromise = null;          // the Settings page re-reads after a write
    if (!rulesPromise) {
      rulesPromise = q(sb.rpc("get_work_rules")).then(function (rows) { return rows || []; }).catch(function (e) {
        rulesPromise = null;
        if (isMissingFunction(e)) return [];
        throw e;
      });
    }
    return rulesPromise;
  }
  // the rule in force on a date for a company: the newest start date at or
  // before it; a company with no rows follows HF-BP; a date before every row
  // takes the oldest; nothing known = null
  function ruleFor(rules, companyCode, dateIso) {
    if (!rules || !rules.length) return null;
    var d = String(dateIso || "").slice(0, 10), code = companyCode;
    if (!rules.some(function (r) { return r.company_code === code; })) code = "HF-BP";
    var best = null;
    rules.forEach(function (r) {
      if (r.company_code !== code || (d && String(r.effective_from) > d)) return;
      if (!best || String(r.effective_from) > String(best.effective_from)) best = r;
    });
    if (!best) rules.forEach(function (r) {
      if (r.company_code === code && (!best || String(r.effective_from) < String(best.effective_from))) best = r;
    });
    return best;
  }
  // "17:00:00" -> "5:00 PM"
  function clockWord(t) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(t || ""));
    if (!m) return "";
    var h = Number(m[1]);
    return ((h % 12) || 12) + ":" + m[2] + " " + (h < 12 ? "AM" : "PM");
  }

  // 0132: the payroll months and the rule writes behind the Settings page.
  // close / reopen / set / delete answer { ok, code, message, ... } like every
  // office write; the page shows the message as it is.
  async function getPayrollPeriods() {
    try {
      return (await q(sb.rpc("get_payroll_periods"))) || [];
    } catch (e) {
      if (isMissingFunction(e)) return [];
      throw e;
    }
  }
  function closePayrollMonth(companyCode, monthIso, note) {
    return q(sb.rpc("close_payroll_month", { p_company_code: companyCode, p_month: monthIso, p_note: note || null }));
  }
  function reopenPayrollMonth(companyCode, monthIso, reason) {
    return q(sb.rpc("reopen_payroll_month", { p_company_code: companyCode, p_month: monthIso, p_reason: reason }));
  }
  function setWorkRule(r) {
    return q(sb.rpc("set_work_rule", {
      p_company_code: r.company_code, p_effective_from: r.effective_from, p_mode: r.mode,
      p_day_start: r.day_start, p_day_end: r.day_end, p_rest_minutes: r.rest_minutes, p_grace_minutes: r.grace_minutes,
      p_round_minutes: r.round_minutes, p_overlong_hours: r.overlong_hours, p_question_hours: r.question_hours,
      p_normal_minutes: r.normal_minutes, p_rest_gate_minutes: r.rest_gate_minutes, p_note: r.note || null,
      p_ot_rate: r.ot_rate, p_rest_day_rate: r.rest_day_rate, p_holiday_rate: r.holiday_rate }));   // 0132 (9 Nov): the three rates ride with the rule
  }
  function deleteWorkRule(ruleId) {
    return q(sb.rpc("delete_work_rule", { p_rule_id: ruleId }));
  }
  // 0132 (9 Nov): the public holiday calendar (Penang, the list fn_day_kind prices by)
  // and the Settings page's History (the audit rows its writes leave). The reads
  // answer [] on an older database, like getWorkRules.
  async function getPublicHolidays(fromIso) {
    try {
      return (await q(sb.rpc("get_public_holidays", { p_from: fromIso || null }))) || [];
    } catch (e) {
      if (isMissingFunction(e)) return [];
      throw e;
    }
  }
  function addPublicHoliday(dateIso, name, inLieu) {
    return q(sb.rpc("add_public_holiday", { p_date: dateIso, p_name: name, p_in_lieu: !!inLieu }));
  }
  function deletePublicHoliday(dateIso) {
    return q(sb.rpc("delete_public_holiday", { p_date: dateIso }));
  }
  async function getSettingsHistory(limit) {
    try {
      return (await q(sb.rpc("get_settings_history", { p_limit: limit || 100 }))) || [];
    } catch (e) {
      if (isMissingFunction(e)) return [];
      throw e;
    }
  }

  // The figure a ruling WOULD give, before it is saved (DB 0127 price_shift,
  // attendance.edit): the same hours rule the day view uses, on the pair of
  // times the office is about to rule. One row, or null when the database
  // predates 0127 — the Correct Hours panel then shows no preview.
  // realStart (optional): price as if the early start were credited (true) or
  // not (false); left out, the shift's own marks decide, as the day view does.
  // shiftNo (optional, 28 Oct 2026): the shift the ruling is on, whose early-start
  // mark counts (price_shift looked at shift 1 only). Sent only when it is not 1,
  // so the page still works against a price_shift that predates p_shift_no.
  async function priceShift(staffId, workDate, inISO, outISO, realStart, shiftNo) {
    try {
      var args = {
        p_staff_id: staffId, p_work_date: workDate, p_in_at: inISO, p_out_at: outISO,
        p_real_start: (realStart === undefined || realStart === null) ? null : !!realStart
      };
      if (shiftNo != null && shiftNo !== "" && Number(shiftNo) !== 1) args.p_shift_no = Number(shiftNo);
      var rows = await q(sb.rpc("price_shift", args));
      return Array.isArray(rows) ? (rows[0] || null) : (rows || null);
    } catch (e) {
      if (isMissingFunction(e)) return null;
      throw e;
    }
  }

  // kind 'long'  = accept a shift over the long-shift line as punched (it prices as tapped; 0131: 24 h from 1 Nov 2026, 20 h before);
  // kind 'early' = credit a site worker's start before 06:00 from the punch-in;
  // kind 'early_keep' = looked at, kept counted from 08:00 (settled, no pay change).
  // A reason is required for long and early (note_required). Nobody settles
  // their own shift (self_review; Super Administrator excepted); a shift the
  // office already ruled answers already_ruled.
  // The punches are untouched: a mark sits beside them (shift_marks) and an
  // audit row names who accepted. Refusals come back as DATA — { ok:false,
  // code, message }: no_such_shift, shift_open, not_overlong, not_early,
  // flexible_hours, bad_kind, note_required, already_ruled, self_review. Success: { ok:true, mark, working_minutes } with
  // the DAY's priced minutes after the acceptance.
  function acceptShiftAsPunched(staffId, workDate, shiftNo, kind, note) {
    return q(sb.rpc("accept_shift_as_punched", {
      p_staff_id: staffId, p_work_date: workDate, p_shift_no: Number(shiftNo) || 1,
      p_kind: kind, p_note: note || null
    }));
  }

  // Takes the acceptance back (audited). { ok:true } or { ok:false, code } (not_found, bad_kind).
  function clearShiftAcceptance(staffId, workDate, shiftNo, kind) {
    return q(sb.rpc("clear_shift_acceptance", {
      p_staff_id: staffId, p_work_date: workDate, p_shift_no: Number(shiftNo) || 1, p_kind: kind
    }));
  }

  // ---- Remove Shift (DB 0128) ------------------------------------------------
  // One shift out of a day's pay: zero, still listed, reversible. The punches
  // stay, and every ruling on the shift is frozen until it is restored.
  // Refusals come back as DATA { ok:false, code, message }: self_review,
  // reason_required, work_day_not_finished, no_such_shift, already_removed,
  // shift_running, shift_open, request_pending, day_has_whole_day_ruling,
  // not_removed.
  function removeShift(staffId, workDate, shiftNo, reason) {
    return q(sb.rpc("remove_shift", {
      p_staff_id: staffId, p_work_date: workDate, p_shift_no: Number(shiftNo), p_reason: reason
    }));
  }
  function restoreShift(staffId, workDate, shiftNo) {
    return q(sb.rpc("restore_shift", { p_staff_id: staffId, p_work_date: workDate, p_shift_no: Number(shiftNo) }));
  }
  // what removing / restoring WOULD do — the database applies it, reads the
  // real day view and rolls it back; null before 0128
  async function previewShiftRemoval(staffId, workDate, shiftNo, action) {
    try {
      return await q(sb.rpc("preview_shift_removal", {
        p_staff_id: staffId, p_work_date: workDate, p_shift_no: Number(shiftNo), p_action: action || "remove"
      }));
    } catch (e) {
      if (isMissingFunction(e)) return null;
      throw e;
    }
  }

  function getTests(showAll) {
    var b = sb.from("v_test_tracker").select("*");
    if (!showAll) b = b.not("status", "in", '("completed","passed")');
    return q(b.order("priority_bucket").order("scheduled_test_date", { ascending: true }));
  }

  // ---- test operations (0052) — the office runs the testing pipeline --------
  function getTestTypes() {
    return q(sb.from("v_test_types").select("*").order("test_code"));
  }

  function getProjectTestSpecs() {
    return q(sb.from("v_project_test_specs").select("*")
      .order("project_code").order("test_code"));
  }

  function setPileTestRequirement(pileId, testTypeId, remove) {
    return q(sb.rpc("set_pile_test_requirement", {
      p_pile_id: pileId, p_test_type_id: testTypeId, p_remove: !!remove
    }));
  }

  function bookTest(reqId, date) {
    return q(sb.rpc("book_test", {
      p_test_req_id: reqId, p_scheduled_date: date || null
    }));
  }

  function recordTestResult(reqId, o) {
    o = o || {};
    return q(sb.rpc("record_test_result", {
      p_test_req_id: reqId,
      p_test_date: o.testDate,
      p_result_status: o.resultStatus,
      p_report_url: o.reportUrl || null,
      p_remarks: o.remarks || null
    }));
  }

  function setProjectTestSpec(projectId, testTypeId, o) {
    o = o || {};
    return q(sb.rpc("set_project_test_spec", {
      p_project_id: projectId,
      p_test_type_id: testTypeId,
      p_percentage: numOrNull(o.percentage),
      p_remarks: o.remarks || null,
      p_remove: !!o.remove
    }));
  }

  // ---- pile register writes (0055) — the database re-checks the caller's
  // designation on every call; these wrappers just shape the parameters. ------
  function addPiles(projectId, o) {
    o = o || {};
    return q(sb.rpc("add_piles", {
      p_project_id: projectId,
      p_marks: o.marks || [],
      p_diameter_mm: numOrNull(o.diameterMm),
      p_zone: o.zone || null,
      p_depth_m: numOrNull(o.depthM),
      p_socket_m: numOrNull(o.socketM),
      p_grade: o.grade || null,
      p_capacity_kn: numOrNull(o.capacityKn),
      p_reinforcement: o.reinforcement || null,
      p_drawing_no: o.drawingNo || null,
      p_drawing_rev: o.drawingRev || null,
      p_drawing_date: o.drawingDate || null,
      p_remarks: o.remarks || null
    }));
  }

  function updatePileIdentity(pileId, o) {
    o = o || {};
    return q(sb.rpc("update_pile_identity", {
      p_pile_id: pileId,
      p_mark: o.mark || null,
      p_zone: o.zone || null,
      p_clear_zone: !!o.clearZone,
      p_diameter_mm: numOrNull(o.diameterMm)
    }));
  }

  function setPileDesign(pileId, o) {
    o = o || {};
    return q(sb.rpc("set_pile_design", {
      p_pile_id: pileId,
      p_diameter_mm: numOrNull(o.diameterMm),
      p_depth_m: numOrNull(o.depthM),
      p_socket_m: numOrNull(o.socketM),
      p_grade: o.grade || null,
      p_capacity_kn: numOrNull(o.capacityKn),
      p_reinforcement: o.reinforcement || null,
      p_drawing_no: o.drawingNo || null,
      p_drawing_rev: o.drawingRev || null,
      p_drawing_date: o.drawingDate || null,
      p_remarks: o.remarks || null
    }));
  }

  function deletePile(pileId) {
    return q(sb.rpc("delete_pile", { p_pile_id: pileId }));
  }

  function previewPileSteel(diameterMm, depthM, reinforcement) {
    return q(sb.rpc("preview_pile_steel", {
      p_diameter_mm: numOrNull(diameterMm),
      p_depth_m: numOrNull(depthM),
      p_reinforcement: reinforcement || null
    }));
  }

  function getProjectZones(projectId) {
    return q(sb.from("v_project_zones").select("*")
      .eq("project_id", projectId).order("zone_name"));
  }

  function addZone(projectId, zone) {
    return q(sb.rpc("add_zone", { p_project_id: projectId, p_zone: zone }));
  }

  function deleteZone(projectId, zone) {
    return q(sb.rpc("delete_zone", { p_project_id: projectId, p_zone: zone }));
  }

  function deleteZoneAndPiles(projectId, zone) {
    return q(sb.rpc("delete_zone_and_piles", { p_project_id: projectId, p_zone: zone }));
  }

  // ---- manpower (whereabouts + office-adjustable moves, 0039) ---------------
  function getManpowerBySite() {
    return q(sb.from("v_manpower_by_site").select("*").order("full_name"));
  }

  function getProjectDirectory() {
    return q(sb.from("v_project_directory").select("*").order("project_code"));
  }

  function getProjectQuantities() {
    // design-vs-actual material rollup per project (0053)
    return q(sb.from("v_project_quantities").select("*").order("project_code"));
  }

  function moveStaff(staffId, projectId, remarks, effectiveDate) {
    return q(sb.rpc("move_staff", {
      p_staff_id: staffId, p_project_id: projectId || null,
      p_remarks: remarks || null,
      p_effective_date: effectiveDate || null   // null = today (KL)
    }));
  }

  function moveMachine(machineId, projectId, remarks, effectiveDate) {
    return q(sb.rpc("move_machine", {
      p_machine_id: machineId, p_project_id: projectId || null,
      p_remarks: remarks || null,
      p_effective_date: effectiveDate || null   // null = today (KL)
    }));
  }

  function getTransferLog(limit) {
    return q(sb.rpc("get_transfer_log", { p_limit: limit || 100 }));
  }

  // ---- transfer history maintenance (0050) — the office owns its history ----
  function updateTransfer(transferId, o) {
    o = o || {};
    return q(sb.rpc("update_transfer", {
      p_transfer_id: transferId,
      p_effective_date: o.effectiveDate || null,   // null = unchanged
      p_remarks: o.remarks || null                 // null = unchanged
    }));
  }

  function deleteTransfer(transferId) {
    return q(sb.rpc("delete_transfer", { p_transfer_id: transferId }));
  }

  function addPastMove(o) {
    o = o || {};
    return q(sb.rpc("add_past_move", {
      p_staff_id: o.staffId || null,
      p_machine_id: o.machineId || null,
      p_from_project_id: o.fromProjectId || null,
      p_to_project_id: o.toProjectId || null,
      p_effective_date: o.effectiveDate,
      p_remarks: o.remarks || null
    }));
  }

  // ---- movement planning (0048) — intended moves; NEVER auto-applied --------
  function getMovementPlans() {
    return q(sb.from("v_movement_plans").select("*")
      .order("planned_date").order("created_at"));
  }

  function addMovementPlan(o) {
    o = o || {};
    return q(sb.rpc("add_movement_plan", {
      p_staff_id: o.staffId || null,
      p_machine_id: o.machineId || null,
      p_planned_date: o.plannedDate,
      p_to_project_id: o.toProjectId || null,
      p_remarks: o.remarks || null
    }));
  }

  function cancelMovementPlan(planId) {
    return q(sb.rpc("cancel_movement_plan", { p_plan_id: planId }));
  }

  function executeMovementPlan(planId) {
    return q(sb.rpc("execute_movement_plan", { p_plan_id: planId }));
  }

  function addStaff(o) {
    o = o || {};
    return q(sb.rpc("add_staff", {
      p_full_name: o.fullName,
      p_role: o.role,
      p_company_code: o.companyCode,
      p_employee_code: o.employeeCode || null,
      p_project_id: o.projectId || null,
      p_designation: o.designation || "site",
      p_date_joined: o.dateJoined || null,
      p_contact_number: o.contactNumber || null,
      p_country_origin: o.countryOrigin || null,
      p_allow_duplicate: !!o.allowDuplicate
    }));
  }

  function addMachine(o) {
    o = o || {};
    return q(sb.rpc("add_machine", {
      p_machine_code: o.machineCode,
      p_machine_type: o.machineType,
      p_brand: o.brand || null,
      p_model: o.model || null,
      p_registration_no: o.registrationNo || null,
      p_project_id: o.projectId || null,
      p_service_interval_hours: (o.serviceIntervalHours === undefined ||
        o.serviceIntervalHours === null || o.serviceIntervalHours === "")
        ? null : Number(o.serviceIntervalHours)
    }));
  }

  function setStaffActive(staffId, active) {
    return q(sb.rpc("set_staff_active", { p_staff_id: staffId, p_active: !!active }));
  }

  function getStaffDetail(staffId) {
    return q(sb.rpc("get_staff_detail", { p_staff_id: staffId }));
  }

  // ---- punch-app phone enrolment (0082) ----------------------------------
  // The office authorises a phone by issuing a one-time code FOR a worker; the
  // worker types only that code. Nothing here ever exposes a device token or a
  // live code value — issueEnrolmentCode returns the code once and that is the
  // only time it exists outside the database.
  function getWorkerDevices(staffId) {
    return q(sb.rpc("get_worker_devices", { p_staff_id: staffId || null }));
  }

  function issueEnrolmentCode(staffId, hours) {
    return q(sb.rpc("issue_enrolment_code", {
      p_staff_id: staffId,
      p_hours: (hours === undefined || hours === null || hours === "") ? null : Number(hours)
    }));
  }

  function revokeEnrolmentCode(staffId) {
    return q(sb.rpc("revoke_enrolment_code", { p_staff_id: staffId }));
  }

  function releaseDevice(staffId) {
    return q(sb.rpc("release_device", {
      p_staff_id: staffId, p_device_uid: null, p_device_id: null, p_reason: null
    }));
  }

  function updateMachine(machineId, o) {
    o = o || {};
    return q(sb.rpc("update_machine", {
      p_machine_id: machineId,
      p_machine_type: o.machineType || null,
      p_brand: o.brand || null,
      p_model: o.model || null,
      p_registration_no: o.registrationNo || null,
      p_serial_number: o.serialNumber || null,
      p_year_manufactured: numOrNull(o.yearManufactured),
      p_service_interval_hours: numOrNull(o.serviceIntervalHours),
      p_status: o.status || null,
      p_mobilised_date: o.mobilisedDate || null,
      p_clear_mobilised: !!o.clearMobilised
    }));
  }

  function addServiceRecord(machineId, o) {
    o = o || {};
    return q(sb.rpc("add_service_record", {
      p_machine_id: machineId,
      p_service_date: o.serviceDate,
      p_service_type: o.serviceType,
      p_description: o.description || null,
      p_hour_meter: numOrNull(o.hourMeter),
      p_parts: (o.parts && o.parts.length) ? o.parts : null,
      p_cost_total: numOrNull(o.costTotal),
      p_vendor: o.vendor || null,
      p_remarks: o.remarks || null,
      p_performed_by_id: null
    }));
  }

  function setMachineHourMeter(machineId, hours, date) {
    return q(sb.rpc("set_machine_hour_meter", {
      p_machine_id: machineId, p_hour_meter: Number(hours), p_reading_date: date || null
    }));
  }

  function getMachineUtilization() {
    return q(sb.from("v_machine_utilization_30d").select("*"));
  }

  function getMachineProductivity() {
    return q(sb.from("v_machine_productivity").select("*"));
  }

  // ---- issue operations (0046) — status changes ALWAYS via issue_updates ----
  function getIssueUpdates() {
    return q(sb.from("v_issue_updates").select("*"));
  }

  function addIssueUpdate(issueId, o) {
    o = o || {};
    return q(sb.rpc("add_issue_update", {
      p_issue_id: issueId,
      p_comment: o.comment || null,
      p_new_status: o.newStatus || null,
      // date-only input -> noon Malaysia time (the skill's resolved-date convention)
      p_effective_at: o.effectiveDate ? o.effectiveDate + "T12:00:00+08:00" : null
    }));
  }

  function setIssueMeta(issueId, o) {
    o = o || {};
    return q(sb.rpc("set_issue_meta", {
      p_issue_id: issueId,
      p_priority: o.priority || null,
      p_category: o.category || null,
      p_assigned_to_id: o.assignedToId || null,
      p_clear_assignee: !!o.clearAssignee,
      p_machine_id: o.machineId || null,
      p_clear_machine: !!o.clearMachine,
      p_pile_id: o.pileId || null,          // must belong to the issue's project (DB-guarded)
      p_clear_pile: !!o.clearPile
    }));
  }

  function getAllPiles() {
    // lightweight pile directory for project-scoped pickers.
    //
    // zone + project_name added for the bore-log picker, which narrows
    // site -> zone -> pile (267 piles in one flat list is unusable, and every
    // pile in the register carries a zone). Both are additive — existing
    // callers read fields by name and are unaffected.
    return q(sb.from("v_pile_register")
      .select("pile_id,project_id,project_code,project_name,zone,pile_mark_no")
      .order("pile_mark_no"));
  }

  function addIssue(o) {
    o = o || {};
    return q(sb.rpc("add_issue", {
      p_project_id: o.projectId,
      p_title: o.title,
      p_description: o.description || null,
      p_category: o.category || null,
      p_priority: o.priority || null,
      p_machine_id: o.machineId || null,
      p_pile_id: o.pileId || null,
      p_assigned_to_id: o.assignedToId || null
    }));
  }

  function updateStaff(staffId, o) {
    o = o || {};
    return q(sb.rpc("update_staff", {
      p_staff_id: staffId,
      p_full_name: o.fullName || null,
      p_role: o.role || null,
      p_company_code: o.companyCode || null,
      p_employee_code: o.employeeCode || null,
      p_designation: o.designation || null,
      p_date_joined: o.dateJoined || null,
      p_contact_number: o.contactNumber || null,
      p_country_origin: o.countryOrigin || null,
      p_allow_duplicate: !!o.allowDuplicate,
      // DB 0106: true / false sets "paid overtime"; anything else leaves it as it is
      p_ot_eligible: typeof o.otEligible === "boolean" ? o.otEligible : null
    }));
  }

  // ---- claims (MONEY) --------------------------------------------------------
  // All three call designation-gated database functions (0035): the database
  // itself raises 'not_authorised' unless the signed-in staff row is
  // management/office. UI buttons/ifs alone are never the guard.
  function getClaimSummaries() {
    return q(sb.rpc("get_claim_summaries"));
  }

  function getClaimRegister(projectId) {
    return q(sb.rpc("get_claim_register", { p_project_id: projectId }));
  }

  function getBqStatus(projectId) {
    return q(sb.rpc("get_bq_status", { p_project_id: projectId }));
  }

  function getClaimLines(projectId) {
    return q(sb.rpc("get_claim_lines", { p_project_id: projectId }));
  }

  // money WRITES (0037) — the database re-checks the caller's designation on
  // every call; these wrappers just shape the parameters.
  function numOrNull(v) {
    return (v === undefined || v === null || v === "") ? null : Number(v);
  }

  function createClaim(projectId, o) {
    o = o || {};
    return q(sb.rpc("create_claim", {
      p_project_id: projectId,
      p_period_to: o.periodTo || null,
      p_submitted_date: o.submittedDate || null,
      p_retention_pct: numOrNull(o.retentionPct),
      p_retention_cap_pct: numOrNull(o.retentionCapPct),
      p_remarks: o.remarks || null
    }));
  }

  function setClaimLine(claimId, bqItemId, qtyClaimed, remarks) {
    return q(sb.rpc("set_claim_line", {
      p_claim_id: claimId, p_bq_item_id: bqItemId,
      p_qty_claimed: qtyClaimed, p_remarks: remarks || null
    }));
  }

  function updateClaim(claimId, o) {
    o = o || {};
    return q(sb.rpc("update_claim", {
      p_claim_id: claimId,
      p_period_to: o.periodTo || null,
      p_submitted_date: o.submittedDate || null,
      p_retention_pct: numOrNull(o.retentionPct),
      p_retention_cap_pct: numOrNull(o.retentionCapPct),
      p_remarks: o.remarks || null
    }));
  }

  function certifyClaimLine(claimId, bqItemId, qtyCertified) {
    return q(sb.rpc("certify_claim_line", {
      p_claim_id: claimId, p_bq_item_id: bqItemId,
      p_qty_certified: numOrNull(qtyCertified)
    }));
  }

  function setClaimStatus(claimId, status, certifiedDate) {
    return q(sb.rpc("set_claim_status", {
      p_claim_id: claimId, p_status: status,
      p_certified_date: certifiedDate || null
    }));
  }

  function deleteClaim(claimId) {
    return q(sb.rpc("delete_claim", { p_claim_id: claimId }));
  }

  // ---- user administration (0070/0071) ---------------------------------------
  // The database checks the caller's PERMISSIONS on every call (users.view /
  // users.edit / users.create / users.manage) plus the rank rules — these
  // wrappers only shape parameters. See the header block for the rules the
  // database will refuse on, so pages can avoid offering refusable actions.

  function getUserAccounts(status) {
    return q(sb.rpc("get_user_accounts", { p_status: status || null }));
  }

  function getUserEffectiveAccess(userId) {
    return q(sb.rpc("get_user_effective_access", { p_user_id: userId }));
  }

  function getAdminReference() {
    // returns ONE object (not an array): { my_rank, access_profiles,
    // departments, designations, companies, modules }
    return q(sb.rpc("get_admin_reference"));
  }

  function getUnlinkedLogins() {
    return q(sb.rpc("get_unlinked_logins"));
  }

  function createUserAccount(userId, o) {
    o = o || {};
    return q(sb.rpc("create_user_account", {
      p_user_id: userId,
      p_full_name: o.fullName || null,
      p_company_id: o.companyId || null,
      p_access_profile_id: o.accessProfileId || null,
      p_department_id: o.departmentId || null,
      p_designation_id: o.designationId || null,
      p_staff_id: o.staffId || null
    }));
  }

  function updateUserAccount(userId, o) {
    o = o || {};
    return q(sb.rpc("update_user_account", {
      p_user_id: userId,
      p_full_name: o.fullName || null,
      p_department_id: o.departmentId || null,
      p_designation_id: o.designationId || null,
      p_company_id: o.companyId || null,
      p_staff_id: o.staffId || null,
      p_clear_staff: !!o.clearStaff
    }));
  }

  function approveUserAccount(userId, o) {
    o = o || {};
    return q(sb.rpc("approve_user_account", {
      p_user_id: userId,
      p_access_profile_id: o.accessProfileId || null,
      p_designation_id: o.designationId || null,
      p_department_id: o.departmentId || null,
      p_staff_id: o.staffId || null,
      p_company_id: o.companyId || null
    }));
  }

  function setUserStatus(userId, status, reason) {
    return q(sb.rpc("set_user_status", {
      p_user_id: userId, p_status: status, p_reason: reason || null
    }));
  }

  function setUserAccessProfile(userId, accessProfileId) {
    return q(sb.rpc("set_user_access_profile", {
      p_user_id: userId, p_access_profile_id: accessProfileId
    }));
  }

  function getUserProjectAssignments(userId) {
    return q(sb.rpc("get_user_project_assignments", { p_user_id: userId }));
  }

  function assignUserProject(userId, projectId, role, endsOn) {
    return q(sb.rpc("assign_user_project", {
      p_user_id: userId, p_project_id: projectId,
      p_role: role || "member", p_ends_on: endsOn || null
    }));
  }

  function unassignUserProject(assignmentId) {
    return q(sb.rpc("unassign_user_project", { p_assignment_id: assignmentId }));
  }

  function setUserPermissionOverride(userId, permissionCode, effect, reason, o) {
    o = o || {};
    return q(sb.rpc("set_user_permission_override", {
      p_user_id: userId,
      p_permission_code: permissionCode,
      p_effect: effect,
      p_reason: reason,
      p_expires_at: o.expiresAt || null,
      p_project_id: o.projectId || null
    }));
  }

  function clearUserPermissionOverride(userId, permissionCode) {
    return q(sb.rpc("clear_user_permission_override", {
      p_user_id: userId, p_permission_code: permissionCode
    }));
  }

  function resetUserPermissions(userId) {
    return q(sb.rpc("reset_user_permissions", { p_user_id: userId }));
  }

  function getAccessProfilePermissions(accessProfileId) {
    return q(sb.rpc("get_access_profile_permissions", {
      p_access_profile_id: accessProfileId
    }));
  }

  // FUTURE (write actions — deliberately not wired up in the view-only MVP):
  //   approveLeave(requestId)        -> sb.rpc("approve_leave", { p_request_id: requestId })
  //   rejectLeave(requestId, reason) -> sb.rpc("reject_leave",  { p_request_id: requestId, p_reason: reason })
  // When enabled, the database functions themselves will also check the
  // caller's designation (management/office) — UI buttons alone are not the guard.

  // ---- Malaysia-time helpers -------------------------------------------------
  var KL = "Asia/Kuala_Lumpur";

  function todayKL() {
    // en-CA gives YYYY-MM-DD directly
    return new Intl.DateTimeFormat("en-CA", { timeZone: KL }).format(new Date());
  }

  function currentYearKL() {
    return parseInt(todayKL().slice(0, 4), 10);
  }

  function klTime(ts) {
    if (!ts) return "";
    return new Intl.DateTimeFormat("en-MY", {
      timeZone: KL, hour: "2-digit", minute: "2-digit", hour12: true
    }).format(new Date(ts));
  }

  function klDateTime(ts) {
    if (!ts) return "";
    return new Intl.DateTimeFormat("en-MY", {
      timeZone: KL, day: "2-digit", month: "short",
      hour: "2-digit", minute: "2-digit", hour12: true
    }).format(new Date(ts));
  }

  // ---- the public commands the UI uses ---------------------------------------
  // ---- bore logs (0073 / 0074) -----------------------------------------------
  // A bore log arrives either as an office scan uploaded here, or from the
  // WhatsApp bot. Either way it lands in bore_log_submissions as a DRAFT and
  // stays there until a person checks it against the original image and
  // approves it — only then is a bore_logs row written.
  //
  // This is the ONLY place in this file that touches Supabase Storage;
  // everything else is RPCs and views. The bucket is PRIVATE, so viewing a scan
  // means asking Storage for a short-lived signed URL. That URL is never stored
  // anywhere — a saved one is a dead link waiting to happen (0073).

  var BORE_BUCKET = "bore-logs";

  function getBoreLogSubmissions(o) {
    o = o || {};
    return q(sb.rpc("get_bore_log_submissions", {
      p_status: o.status || null,
      p_project_id: o.projectId || null,
      p_limit: o.limit || null
    }));
  }

  function getBoreLogSubmission(submissionId) {
    return q(sb.rpc("get_bore_log_submission", { p_submission_id: submissionId }));
  }

  // FULL REPLACE of the draft (the set_pile_design precedent): the form always
  // submits complete state, so clearing a field has to work. Never touches
  // bore_logs — nothing here is official yet.
  function saveBoreLogDraft(submissionId, fields, o) {
    o = o || {};
    return q(sb.rpc("save_bore_log_draft", {
      p_submission_id: submissionId,
      p_fields: fields,
      p_pile_id: o.pileId || null,
      p_clear_pile: !!o.clearPile
    }));
  }

  function approveBoreLogSubmission(submissionId, note) {
    return q(sb.rpc("approve_bore_log_submission", {
      p_submission_id: submissionId, p_note: note || null
    }));
  }

  function rejectBoreLogSubmission(submissionId, reason) {
    return q(sb.rpc("reject_bore_log_submission", {
      p_submission_id: submissionId, p_reason: reason
    }));
  }

  // The object path is submissions/{id}/…, so the id must exist BEFORE the file
  // goes up — hence generated here rather than by the database.
  function newSubmissionId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;          // version 4
    b[8] = (b[8] & 0x3f) | 0x80;          // variant 1
    var h = [];
    for (var i = 0; i < 16; i++) h.push(("0" + b[i].toString(16)).slice(-2));
    return h.slice(0, 4).join("") + "-" + h.slice(4, 6).join("") + "-" +
           h.slice(6, 8).join("") + "-" + h.slice(8, 10).join("") + "-" +
           h.slice(10, 16).join("");
  }

  // Storage object keys are not a place for spaces, slashes or Chinese
  // characters. The original name is kept intact on the row.
  function safeObjectName(name) {
    var s = String(name || "file").replace(/[^A-Za-z0-9._-]/g, "_");
    return s.length > 80 ? s.slice(-80) : s;
  }

  // sha-256, hex. Lets the office be told "this same scan is already in the
  // system" instead of quietly creating a second submission for it.
  // crypto.subtle needs a secure origin; on plain http it is simply absent, and
  // a missing hash is not worth failing an upload over.
  async function fileHash(file) {
    if (!(window.crypto && crypto.subtle && file)) return null;
    try {
      var digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      var bytes = new Uint8Array(digest), out = "";
      for (var i = 0; i < bytes.length; i++) out += ("0" + bytes[i].toString(16)).slice(-2);
      return out;
    } catch (e) { return null; }
  }

  // Upload the file(s) FIRST, then create the row that points at them.
  //
  // If the upload succeeds and the row creation then fails, the objects are
  // orphaned — but harmlessly: the Storage read policy only grants access to
  // paths a submission row actually references, so an orphan is unreadable by
  // anyone and invisible in the inbox.
  async function uploadBoreLog(files, o) {
    o = o || {};
    if (!files || !files.length) throw new Error("Choose a file to upload.");

    var submissionId = newSubmissionId();
    var paths = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var path = "submissions/" + submissionId + "/" + (i + 1) + "-" + safeObjectName(f.name);
      var up = await sb.storage.from(BORE_BUCKET).upload(path, f, {
        contentType: f.type || "application/octet-stream",
        upsert: false
      });
      if (up.error) throw up.error;
      paths.push(path);
    }

    await q(sb.rpc("create_bore_log_submission", {
      p_submission_id: submissionId,
      p_source: "dashboard",
      p_storage_paths: paths,
      p_project_id: o.projectId || null,
      p_pile_id: o.pileId || null,
      p_file_hash: await fileHash(files[0]),
      p_original_filename: files[0].name || null,
      p_mime_type: files[0].type || null,
      p_file_size_bytes: files[0].size || null,
      p_wa_message_id: null,
      p_wa_sender: null,
      p_captured_at: null
    }));

    return submissionId;
  }

  // Five minutes is plenty to look at one scan, and keeps a copied link from
  // being useful for long afterwards.
  async function boreLogFileUrl(path, seconds) {
    var res = await sb.storage.from(BORE_BUCKET).createSignedUrl(path, seconds || 300);
    if (res.error) throw res.error;
    return res.data.signedUrl;
  }

  window.Dash = {
    signIn: signIn,
    signUp: signUp,
    signInWithProvider: signInWithProvider,
    resetPassword: resetPassword,
    updatePassword: updatePassword,
    changePassword: changePassword,
    recoveryPending: recoveryPending,
    linkError: linkError,
    signOutQuiet: signOutQuiet,
    signOut: signOut,
    getUser: getUser,
    requireLogin: requireLogin,
    getMyProfile: getMyProfile,
    getMyAccess: getMyAccess,
    can: can,

    getOverview: getOverview,
    getProjectPulse: getProjectPulse,
    getProjects: getProjects,
    getPileRegister: getPileRegister,
    getProjectSupervisors: getProjectSupervisors,
    getProjectDailyOutput: getProjectDailyOutput,
    getIssues: getIssues,
    getMachines: getMachines,
    getMachineServiceHistory: getMachineServiceHistory,
    getMachineActivity: getMachineActivity,

    getDeliveries: getDeliveries,
    saveDelivery: saveDelivery,
    deleteDelivery: deleteDelivery,
    saveDeliveryDriver: saveDeliveryDriver,
    deleteDeliveryDriver: deleteDeliveryDriver,

    getShifts: getShifts,
    getShiftsRange: getShiftsRange,
    getOpenShifts: getOpenShifts,
    setDayCorrection: setDayCorrection,
    clearDayCorrection: clearDayCorrection,
    getSitesMissingGeofence: getSitesMissingGeofence,
    setSiteCoords: setSiteCoords,
    getRecentPunches: getRecentPunches,
    getLeaveBalances: getLeaveBalances,
    getLeaveRequests: getLeaveRequests,
    getAttendanceRequests: getAttendanceRequests,
    reviewAttendanceRequest: reviewAttendanceRequest,
    revokeAttendanceRequest: revokeAttendanceRequest,
    getPunchExceptions: getPunchExceptions,
    getUnpricedDays: getUnpricedDays,
    getWorkRules: getWorkRules, ruleFor: ruleFor, clockWord: clockWord,   // 0131
    getPayrollPeriods: getPayrollPeriods, closePayrollMonth: closePayrollMonth, reopenPayrollMonth: reopenPayrollMonth,   // 0132
    setWorkRule: setWorkRule, deleteWorkRule: deleteWorkRule,
    getPublicHolidays: getPublicHolidays, addPublicHoliday: addPublicHoliday, deletePublicHoliday: deletePublicHoliday,   // 0132 (9 Nov)
    getSettingsHistory: getSettingsHistory,
    priceShift: priceShift,
    acceptShiftAsPunched: acceptShiftAsPunched,
    clearShiftAcceptance: clearShiftAcceptance,
    removeShift: removeShift,
    restoreShift: restoreShift,
    previewShiftRemoval: previewShiftRemoval,
    getTests: getTests,
    getTestTypes: getTestTypes,
    getProjectTestSpecs: getProjectTestSpecs,
    setPileTestRequirement: setPileTestRequirement,
    bookTest: bookTest,
    recordTestResult: recordTestResult,
    setProjectTestSpec: setProjectTestSpec,

    addPiles: addPiles,
    updatePileIdentity: updatePileIdentity,
    setPileDesign: setPileDesign,
    deletePile: deletePile,
    previewPileSteel: previewPileSteel,
    getProjectZones: getProjectZones,
    addZone: addZone,
    deleteZone: deleteZone,
    deleteZoneAndPiles: deleteZoneAndPiles,

    getManpowerBySite: getManpowerBySite,
    getProjectDirectory: getProjectDirectory,
    getProjectQuantities: getProjectQuantities,
    moveStaff: moveStaff,
    moveMachine: moveMachine,
    getTransferLog: getTransferLog,
    updateTransfer: updateTransfer,
    deleteTransfer: deleteTransfer,
    addPastMove: addPastMove,
    getMovementPlans: getMovementPlans,
    addMovementPlan: addMovementPlan,
    cancelMovementPlan: cancelMovementPlan,
    executeMovementPlan: executeMovementPlan,
    addStaff: addStaff,
    addMachine: addMachine,
    setStaffActive: setStaffActive,
    getStaffDetail: getStaffDetail,
    getWorkerDevices: getWorkerDevices,
    issueEnrolmentCode: issueEnrolmentCode,
    revokeEnrolmentCode: revokeEnrolmentCode,
    releaseDevice: releaseDevice,
    updateStaff: updateStaff,
    updateMachine: updateMachine,
    addServiceRecord: addServiceRecord,
    setMachineHourMeter: setMachineHourMeter,
    getMachineUtilization: getMachineUtilization,
    getMachineProductivity: getMachineProductivity,
    getIssueUpdates: getIssueUpdates,
    addIssueUpdate: addIssueUpdate,
    setIssueMeta: setIssueMeta,
    addIssue: addIssue,
    getAllPiles: getAllPiles,

    getClaimSummaries: getClaimSummaries,
    getClaimRegister: getClaimRegister,
    getBqStatus: getBqStatus,
    getClaimLines: getClaimLines,
    createClaim: createClaim,
    setClaimLine: setClaimLine,
    updateClaim: updateClaim,
    certifyClaimLine: certifyClaimLine,
    setClaimStatus: setClaimStatus,
    deleteClaim: deleteClaim,

    getBoreLogSubmissions: getBoreLogSubmissions,
    getBoreLogSubmission: getBoreLogSubmission,
    saveBoreLogDraft: saveBoreLogDraft,
    approveBoreLogSubmission: approveBoreLogSubmission,
    rejectBoreLogSubmission: rejectBoreLogSubmission,
    uploadBoreLog: uploadBoreLog,
    boreLogFileUrl: boreLogFileUrl,

    getUserAccounts: getUserAccounts,
    getUserEffectiveAccess: getUserEffectiveAccess,
    getAdminReference: getAdminReference,
    getUnlinkedLogins: getUnlinkedLogins,
    createUserAccount: createUserAccount,
    updateUserAccount: updateUserAccount,
    approveUserAccount: approveUserAccount,
    setUserStatus: setUserStatus,
    setUserAccessProfile: setUserAccessProfile,
    getUserProjectAssignments: getUserProjectAssignments,
    assignUserProject: assignUserProject,
    unassignUserProject: unassignUserProject,
    setUserPermissionOverride: setUserPermissionOverride,
    clearUserPermissionOverride: clearUserPermissionOverride,
    resetUserPermissions: resetUserPermissions,
    getAccessProfilePermissions: getAccessProfilePermissions,

    todayKL: todayKL,
    currentYearKL: currentYearKL,
    klTime: klTime,
    klDateTime: klDateTime
  };

  // ---- leave (DB 0134-0136; owner, 14 Nov 2026) -----------------------------
  // Kept as one block at the end of the file. A worker asks for Leave or MC on
  // the punch app; the office approves (and decides the kind), rejects or
  // cancels here. There is NO balance and no entitlement. Refusals come back as
  // DATA - { ok:false, code, message } - like the attendance calls.
  //
  //   await Dash.getLeaveList({ status?, from?, to?, staffId?, year? })
  //       -> rows: request_id, staff_id, full_name, employee_code, company_code,
  //          project_id, project_name (the worker's present site), leave_type
  //          ('leave' = kind not decided | annual | mc | unpaid | emergency),
  //          start_date, end_date, days, half_day, reason, status (pending |
  //          approved | rejected | cancelled), review_remarks, reviewed_by_name,
  //          reviewed_at, cancelled_at, cancel_reason, source (worker | office),
  //          proof_path (ONLY for a login holding leave.manage - the office; null
  //          for others), has_proof, proof_seen, proof_seen_by_name, proof_seen_at,
  //          requested_type (what was first asked), created_at. from / to =
  //          requests touching those dates.
  //   await Dash.approveLeave(id, asType?, note?)  asType is REQUIRED for a
  //          'leave' request (annual | unpaid | emergency | mc); an MC needs its
  //          proof (the worker's file, or Proof Seen) -> proof_required.
  //   await Dash.rejectLeave(id, note)             note required
  //   await Dash.cancelLeave(id, note)             pending or approved; note required
  //   await Dash.addLeave({ staffId, type, start, end, halfDay?, reason?, approve?, proofSeen? })
  //   await Dash.setLeaveProofSeen(id, seen)       the slip was shown in person
  //   await Dash.leaveProofUrl(path)               a 5-minute link to the photo / PDF
  //   await Dash.getAttendanceGaps(from, to, projectId?)
  //       -> rows: staff_id, full_name, employee_code, company_code, project_id,
  //          project_name, work_date, status (on_leave | leave_pending |
  //          request_pending | absent), leave_type, half_day, leave_request_id,
  //          has_punch. null when the database does not have it yet.
  function getLeaveList(opts) {
    opts = opts || {};
    return q(sb.rpc("get_leave_requests", {
      p_staff_id: opts.staffId || null,
      p_status: (opts.status && opts.status !== "all") ? opts.status : null,
      p_year: opts.year || null,
      p_from: opts.from || null,
      p_to: opts.to || null
    }));
  }
  function approveLeave(requestId, asType, note) {
    return q(sb.rpc("approve_leave", { p_request_id: requestId, p_as_type: asType || null, p_note: note || null }));
  }
  function rejectLeave(requestId, note) {
    return q(sb.rpc("reject_leave", { p_request_id: requestId, p_note: note || null }));
  }
  function cancelLeave(requestId, note) {
    return q(sb.rpc("cancel_leave", { p_request_id: requestId, p_note: note || null }));
  }
  function addLeave(o) {
    o = o || {};
    return q(sb.rpc("add_leave_request", {
      p_staff_id: o.staffId, p_leave_type: o.type, p_start_date: o.start, p_end_date: o.end,
      p_half_day: !!o.halfDay, p_reason: o.reason || null, p_approve: !!o.approve, p_proof_seen: !!o.proofSeen
    }));
  }
  function setLeaveProofSeen(requestId, seen) {
    return q(sb.rpc("set_leave_proof_seen", { p_request_id: requestId, p_seen: seen !== false }));
  }
  async function leaveProofUrl(path, seconds) {
    var res = await sb.storage.from("leave-proof").createSignedUrl(path, seconds || 300);
    if (res.error) throw res.error;
    return res.data.signedUrl;
  }
  async function getAttendanceGaps(from, to, projectId) {
    try {
      return await q(sb.rpc("get_attendance_gaps", { p_from: from, p_to: to, p_project_id: projectId || null }));
    } catch (e) {
      if (isMissingFunction(e)) return null;
      throw e;
    }
  }
  window.Dash.getLeaveList = getLeaveList;
  window.Dash.approveLeave = approveLeave;
  window.Dash.rejectLeave = rejectLeave;
  window.Dash.cancelLeave = cancelLeave;
  window.Dash.addLeave = addLeave;
  window.Dash.setLeaveProofSeen = setLeaveProofSeen;
  window.Dash.leaveProofUrl = leaveProofUrl;
  window.Dash.getAttendanceGaps = getAttendanceGaps;

  // ---- punch photos (DB 0138) -------------------------------------------------
  // The photo a worker takes at punch in and punch out. Read only, and only for
  // a login holding selfie.view (the office): the database checks it in
  // get_punch_selfies, and the file store checks it again before signing a link.
  //
  //   await Dash.getPunchPhotos(date, { projectId?, staffId? })
  //       -> rows, one a punch of that work day: punch_id, staff_id,
  //          employee_code, full_name, project_id, project_name, punch_type
  //          (in | out), shift_no, punched_at, photo (photo | no_photo |
  //          not_needed = the office or the system made the punch, or the worker
  //          is excused), path (the file in the private punch-selfie bucket),
  //          photo_at.
  //   await Dash.punchPhotoUrls(paths, seconds?)
  //       -> { path: link } - short-lived signed links (an hour unless told),
  //          asked for in one call. A file that is gone has no entry. The links
  //          are never stored.
  function getPunchPhotos(date, opts) {
    opts = opts || {};
    return q(sb.rpc("get_punch_selfies", {
      p_date: date, p_project_id: opts.projectId || null, p_staff_id: opts.staffId || null
    }));
  }
  async function punchPhotoUrls(paths, seconds) {
    var out = {};
    if (!paths || !paths.length) return out;
    var res = await sb.storage.from("punch-selfie").createSignedUrls(paths, seconds || 3600);
    if (res.error) throw res.error;
    (res.data || []).forEach(function (d) { if (d && d.path && d.signedUrl && !d.error) out[d.path] = d.signedUrl; });
    return out;
  }
  window.Dash.getPunchPhotos = getPunchPhotos;
  window.Dash.punchPhotoUrls = punchPhotoUrls;
})();
