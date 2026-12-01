/* ===== ADMIN DASHBOARD LOGIC (admin.html) =====
   Needs js/sis-core.js and js/admin-session.js loaded first.
   All data lives in the Supabase database, so every device sees the same thing.
   The database (not this file) decides who may read or change what. */
(function () {
  "use strict";
  if (!window.SIS_DB || !window.SIS_ADMIN) return;
  var sb = SIS_DB, fail = SIS.fail, peso = SIS.peso;

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text !== undefined && text !== null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function msg(id, text, ok) { var m = $(id); if (!m) return; m.textContent = text || ""; m.className = "msg" + (ok ? " ok" : ""); }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  var toastTimer;
  function toast(text, error) {
    var t = $("toast");
    t.textContent = text;
    t.className = "toast show" + (error ? " error" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = "toast"; }, 3000);
  }

  SIS_ADMIN.require().then(function (admin) { if (admin) start(admin); });

  function start(admin) {

    /* ---------- state (loaded from the database) ---------- */
    var S = { students: [], terms: [], term: null, enroll: [], accounts: {}, payments: [], anns: [], refMax: 0, audit: [] };

    function approved() { return S.students.filter(function (s) { return s.reg === "approved"; }); }
    function find(uid) { return S.students.filter(function (s) { return s.uid === uid; })[0]; }
    function enrollOf(uid) { return S.enroll.filter(function (e) { return e.studentId === uid; }); }
    function paymentsOf(uid) { return S.payments.filter(function (p) { return p.studentId === uid; }); }
    function totalOf(uid) { return S.accounts[uid] || 0; }
    function paidOf(uid) { return paymentsOf(uid).reduce(function (t, p) { return t + p.amount; }, 0); }

    async function loadAll() {
      var r = await Promise.all([
        sb.from("students").select("*").order("created_at"),
        sb.from("terms").select("*").order("created_at", { ascending: false }),
        sb.from("announcements").select("*").order("created_at", { ascending: false }),
        sb.from("payments").select("reference").order("created_at", { ascending: false }).limit(300)
      ]);
      r.forEach(fail);
      S.students = (r[0].data || []).map(SIS.map.student);
      S.terms = r[1].data || [];
      S.term = S.terms.filter(function (t) { return t.is_current; })[0] || null;
      S.anns = r[2].data || [];
      S.refMax = 0;
      (r[3].data || []).forEach(function (p) {
        var m = /(\d+)$/.exec(p.reference || "");
        if (m) S.refMax = Math.max(S.refMax, parseInt(m[1], 10));
      });
      S.enroll = []; S.accounts = {}; S.payments = [];
      if (S.term) {
        var q = await Promise.all([
          sb.from("enrollments").select("*").eq("term_id", S.term.id).order("code"),
          sb.from("tuition_accounts").select("*").eq("term_id", S.term.id),
          sb.from("payments").select("*").eq("term_id", S.term.id)
            .order("paid_on", { ascending: false }).order("created_at", { ascending: false })
        ]);
        q.forEach(fail);
        S.enroll = (q[0].data || []).map(SIS.map.enrollment);
        (q[1].data || []).forEach(function (a) { S.accounts[a.student_id] = Number(a.total); });
        S.payments = (q[2].data || []).map(SIS.map.payment);
      }
    }
    async function refresh() { await loadAll(); renderAll(); }

    /* Run a database action, then reload and redraw. Shows errors instead of failing silently. */
    async function act(fn, okText, errTarget) {
      try {
        await fn();
        await refresh();
        if (okText) toast(okText);
        return true;
      } catch (e) {
        var text = SIS.errText(e);
        if (errTarget) msg(errTarget, text); else toast(text, true);
        return false;
      }
    }

    /* ---------- modals ---------- */
    function openModal(id) { $(id).classList.add("show"); }
    function closeModal(id) { $(id).classList.remove("show"); }
    var confirmAction = null;
    function askConfirm(title, text, onYes) {
      $("confirmTitle").textContent = title;
      $("confirmText").textContent = text;
      confirmAction = onYes;
      openModal("confirmModal");
    }
    $("confirmNo").addEventListener("click", function () { closeModal("confirmModal"); });
    $("confirmYes").addEventListener("click", function () {
      closeModal("confirmModal");
      var fn = confirmAction; confirmAction = null;
      if (fn) fn();
    });
    var MODALS = ["studentModal", "subjectModal", "confirmModal", "logoutModal"];
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") MODALS.forEach(closeModal); });
    MODALS.forEach(function (id) { $(id).addEventListener("click", function (e) { if (e.target === $(id)) closeModal(id); }); });

    /* ---------- adjust the existing page for the database version ---------- */
    $("adminName").textContent = admin.name || admin.email;
    /* passwords are no longer set by the admin; school year / semester now come from the active term */
    ["sPassword", "sSchoolYear", "sSemester"].forEach(function (id) { $(id).closest(".form-row").hidden = true; });
    $("payDate").type = "date";
    $("statRegistered").parentNode.querySelector(".summary-label").textContent = "Pending Approval";
    $("statRegistered").parentNode.querySelector(".summary-note").textContent = "Registrations waiting for you";
    $("studentModal").querySelector(".modal-box").insertBefore(
      (function () {
        var p = el("p", "Adding a student here creates an approved record. The student then goes to the Register page with the same ID number and email to set their password.");
        p.style.marginBottom = "12px";
        p.id = "studentHint";
        return p;
      })(), $("studentModalTitle").nextSibling);

    /* print grade slip button next to Save Grades */
    var slipBtn = el("button", "Print Grade Slip", "btn ghost");
    slipBtn.type = "button"; slipBtn.style.marginLeft = "8px";
    $("saveGradesBtn").parentNode.insertBefore(slipBtn, $("gradeMsg"));
    slipBtn.addEventListener("click", function () {
      var uid = $("gradeStudent").value;
      if (!uid || !S.term) return;
      window.location.href = "print.html?type=slip&student=" + encodeURIComponent(uid) + "&term=" + encodeURIComponent(S.term.id);
    });

    /* ---------- extra views: Approvals, Terms, Audit Log ---------- */
    var VIEWS = ["dashboard", "students", "approvals", "subjects", "grades", "tuition", "announcements", "terms", "audit", "security"];
    var navEl = document.querySelector(".nav");
    function addNav(view, label, beforeView) {
      var a = el("a", label); a.href = "#" + view; a.setAttribute("data-view", view);
      var ref = beforeView ? navEl.querySelector('[data-view="' + beforeView + '"]') : null;
      navEl.insertBefore(a, ref);
      return a;
    }
    var approvalsNav = addNav("approvals", "Approvals", "subjects");
    addNav("terms", "Semester / Year");
    addNav("audit", "Audit Log");
    addNav("security", "Security");

    function addView(id, html) {
      var d = el("div", null, "view"); d.id = "view-" + id; d.hidden = true; d.innerHTML = html;
      document.querySelector("section.content").appendChild(d);
    }
    addView("approvals",
      '<div class="page-heading"><div><div class="breadcrumb">Admin / Approvals</div><h1>Registration Approvals</h1>' +
      '<p>Students who registered on their own appear here. They can log in only after they confirm their email and you approve them.</p></div></div>' +
      '<div class="panel"><div class="table-wrap"><table><thead><tr><th>ID Number</th><th>Name</th><th>Email</th><th>Registered</th><th>Status</th><th></th></tr></thead>' +
      '<tbody id="approvalBody"></tbody></table></div><div class="empty-state" id="approvalEmpty">No registrations are waiting for approval.</div></div>');
    addView("terms",
      '<div class="page-heading"><div><div class="breadcrumb">Admin / Semester / Year</div><h1>Semester &amp; School Year</h1>' +
      '<p>The active term is what students see on their Courses, Schedule, Grades and Tuition pages. Starting a new term keeps every old record.</p></div></div>' +
      '<div class="summary-grid"><article class="summary-card"><div class="summary-label">Active Term</div><div class="summary-value" id="termCurrent" style="font-size:21px">-</div><div class="summary-note">Shown to all students</div></article></div>' +
      '<div class="section-heading"><h2>Start a New Term</h2></div>' +
      '<div class="panel pad"><div class="row-form">' +
      '<div class="form-row"><label for="termYear">School year</label><input class="input" id="termYear" type="text" placeholder="2026-2027"></div>' +
      '<div class="form-row"><label for="termSem">Semester</label><select class="input" id="termSem"><option>1st Semester</option><option>2nd Semester</option><option>Summer</option></select></div>' +
      '<div class="form-row"><label class="days" style="margin-top:22px"><span><input type="checkbox" id="termCopy"> Copy each student\'s subjects (grades are not copied)</span></label></div>' +
      '<button type="button" class="btn" id="termStartBtn">Start New Term</button></div><div class="msg" id="termMsg"></div></div>' +
      '<div class="section-heading"><h2>All Terms</h2></div>' +
      '<div class="panel"><div class="table-wrap"><table><thead><tr><th>School Year</th><th>Semester</th><th>Status</th><th></th></tr></thead><tbody id="termBody"></tbody></table></div></div>');
    addView("audit",
      '<div class="page-heading"><div><div class="breadcrumb">Admin / Audit Log</div><h1>Audit Log</h1>' +
      '<p>A permanent record of who changed what and when. It is written by the database and cannot be edited from this website.</p></div></div>' +
      '<div class="section-heading"><div><h2>Recent Changes</h2><p>Showing the latest 300 entries.</p></div>' +
      '<div class="tools"><select class="input" id="auditTable"><option value="">All records</option><option value="students">Students</option><option value="enrollments">Subjects &amp; grades</option><option value="payments">Payments</option><option value="tuition_accounts">Tuition totals</option><option value="announcements">Announcements</option><option value="terms">Terms</option></select>' +
      '<input type="search" class="input" id="auditSearch" placeholder="Search..." aria-label="Search audit log"></div></div>' +
      '<div class="panel"><div class="table-wrap"><table style="min-width:900px"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Details</th></tr></thead><tbody id="auditBody"></tbody></table></div>' +
      '<div class="empty-state" id="auditEmpty">No entries to show.</div></div>');

    addView("security",
      '<div class="page-heading"><div><div class="breadcrumb">Admin / Security</div><h1>Security</h1>' +
      '<p>Two-step verification protects the admin account: after the password, a 6-digit code from your phone is required.</p></div></div>' +
      '<div class="section-heading"><h2>Your name</h2></div>' +
      '<div class="panel pad"><p class="summary-note" style="margin:0 0 12px">This name appears at the top right of every admin page.</p>' +
      '<div class="row-form"><div class="form-row"><label for="secName">Full name</label><input class="input" id="secName" type="text" maxlength="80" autocomplete="name" placeholder="First and last name"></div>' +
      '<button type="button" class="btn" id="secNameSave">Save name</button></div><div class="msg" id="secNameMsg"></div></div>' +
      '<div class="summary-grid"><article class="summary-card"><div class="summary-label">Two-step verification</div><div class="summary-value" id="secStatus" style="font-size:21px">-</div><div class="summary-note" id="secNote"></div></article></div>' +
      '<div class="section-heading"><h2>Your authenticator devices</h2></div>' +
      '<div class="panel"><div class="table-wrap"><table><thead><tr><th>Device</th><th>Added</th><th></th></tr></thead><tbody id="secBody"></tbody></table></div><div class="empty-state" id="secEmpty">No devices found.</div></div>' +
      '<div class="section-heading"><h2>Add a backup device</h2></div>' +
      '<div class="panel pad"><p class="summary-note" style="margin:0 0 12px">Link a second phone so you can still sign in if you lose the first one.</p>' +
      '<button type="button" class="btn" id="secAddBtn">Add a device</button>' +
      '<div id="secEnroll" hidden style="margin-top:16px;max-width:420px">' +
      '<p class="summary-note" style="margin-bottom:10px">In your authenticator app choose <em>Add account</em>, scan this code, then type the 6-digit code it shows.</p>' +
      '<div style="margin:8px 0 10px"><img id="secQr" alt="QR code to link your authenticator app" style="width:176px;height:176px;background:#fff;padding:8px;border:1px solid #e6edf1;border-radius:12px"></div>' +
      '<p class="summary-note" style="margin:0 0 12px">Can\'t scan? Type this key: <code id="secSecret"></code></p>' +
      '<div class="form-row"><label for="secCode">6-digit code</label><input class="input" id="secCode" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000"></div>' +
      '<div class="modal-actions" style="justify-content:flex-start"><button type="button" class="btn" id="secConfirmButton">Activate device</button><button type="button" class="btn ghost" id="secCancelBtn">Cancel</button></div>' +
      '</div><div class="msg" id="secMsg"></div></div>');

    /* ---------- navigation ---------- */
    function showView(v) {
      if (VIEWS.indexOf(v) < 0) v = "dashboard";
      VIEWS.forEach(function (x) { $("view-" + x).hidden = x !== v; });
      document.querySelectorAll(".nav a").forEach(function (a) { a.classList.toggle("active", a.getAttribute("data-view") === v); });
      if (location.hash !== "#" + v) history.replaceState(null, "", "#" + v);
      window.scrollTo(0, 0);
      if (v === "audit") loadAudit();
      if (v === "security") loadSecurity();
    }
    document.querySelectorAll("[data-view]").forEach(function (a) {
      a.addEventListener("click", function (e) { e.preventDefault(); showView(a.getAttribute("data-view")); });
    });

    /* ---------- dashboard ---------- */
    function renderDashboard() {
      var list = approved(), paid = 0, due = 0;
      list.forEach(function (s) { var p = paidOf(s.uid); paid += p; due += Math.max(totalOf(s.uid) - p, 0); });
      $("statStudents").textContent = list.length;
      $("statRegistered").textContent = S.students.filter(function (s) { return s.reg === "pending"; }).length;
      $("statPaid").textContent = peso(paid);
      $("statDue").textContent = peso(due);
      var body = $("recentBody");
      body.innerHTML = "";
      list.slice(-5).reverse().forEach(function (s) {
        var tr = document.createElement("tr");
        tr.appendChild(el("td", s.id));
        tr.appendChild(el("td", s.name, "strong"));
        tr.appendChild(el("td", s.programShort || s.program));
        tr.appendChild(el("td", s.yearLevel));
        body.appendChild(tr);
      });
    }

    /* ---------- students ---------- */
    function renderStudents() {
      var q = $("studentSearch").value.toLowerCase().trim();
      var body = $("studentBody");
      body.innerHTML = "";
      var rows = approved().filter(function (s) {
        return [s.name, s.id, s.program, s.programShort, s.email].join(" ").toLowerCase().indexOf(q) > -1;
      });
      rows.forEach(function (s) {
        var tr = document.createElement("tr");
        tr.appendChild(el("td", s.id));
        tr.appendChild(el("td", s.name, "strong"));
        tr.appendChild(el("td", s.programShort || s.program));
        tr.appendChild(el("td", s.yearLevel));
        tr.appendChild(el("td", s.userId ? s.status : s.status + " (no login yet)"));
        var act = el("td", null, "actions");
        var edit = el("button", "Edit", "btn ghost sm"); edit.type = "button";
        edit.addEventListener("click", function () { openStudent(s); });
        act.appendChild(edit);
        if (s.userId) {
          var reset = el("button", "Reset Password", "btn ghost sm"); reset.type = "button";
          reset.addEventListener("click", function () {
            askConfirm("Send password reset?", "A reset link will be emailed to " + s.email + ".", async function () {
              var r = await sb.auth.resetPasswordForEmail(s.email, { redirectTo: new URL("reset-password.html", window.location.href).href });
              if (r.error) toast(SIS.errText(r.error), true); else toast("Reset link sent to " + s.email + ".");
            });
          });
          act.appendChild(reset);
          var reset2fa = el("button", "Reset 2FA", "btn ghost sm"); reset2fa.type = "button";
          reset2fa.addEventListener("click", function () {
            askConfirm("Reset two-step verification?", s.name + " will have to set up the authenticator app again the next time they log in. Use this only after you have confirmed who they are.", async function () {
              var r = await sb.rpc("admin_reset_student_mfa", { p_student_id: s.uid });
              if (r.error) {
                var text = SIS.errText(r.error);
                if (/could not find the function|admin_reset_student_mfa/i.test(text)) text = "The database is missing this feature. Run supabase/patch-student-mfa.sql first.";
                toast(text, true);
              } else {
                toast("Two-step verification reset for " + s.name + ".");
              }
            });
          });
          act.appendChild(reset2fa);
        }
        var del = el("button", "Delete", "btn danger sm"); del.type = "button";
        del.addEventListener("click", function () {
          askConfirm("Delete student?", "This removes " + s.name + " (" + s.id + ") with their subjects, grades and payments from the system. The Audit Log keeps a copy. This cannot be undone.", function () {
            act2(async function () { fail(await sb.rpc("delete_student_account", { p_student_id: s.uid })); }, "Student deleted.");
          });
        });
        act.appendChild(del); tr.appendChild(act);
        body.appendChild(tr);
      });
      $("studentEmpty").style.display = rows.length ? "none" : "block";
    }
    function act2(fn, okText, errTarget) { return act(fn, okText, errTarget); }

    var editingUid = null;
    var F = { name: "sName", id: "sId", email: "sEmail", contact: "sContact", programShort: "sProgramShort", program: "sProgram", yearLevel: "sYear", status: "sStatus" };

    function openStudent(s) {
      editingUid = s ? s.uid : null;
      $("studentModalTitle").textContent = s ? "Edit Student" : "Add Student";
      $("studentHint").hidden = !!s;
      Object.keys(F).forEach(function (k) {
        var val = s ? (s[k] || "") : "";
        if (!s && /yearLevel|status/.test(k)) val = "Not set";
        if (s && s[k] === "Not set" && /contact|programShort|program/.test(k)) val = "";
        $(F[k]).value = val;
      });
      $("sId").disabled = !!s;
      $("sEmail").disabled = !!(s && s.userId);   /* a linked login's email is changed by the student, with confirmation */
      msg("studentFormMsg", "");
      openModal("studentModal");
      $("sName").focus();
    }

    async function saveStudent() {
      var v = {};
      Object.keys(F).forEach(function (k) { v[k] = clean($(F[k]).value); });
      var err = "";
      if (!v.name || v.name.split(" ").length < 2) err = "Enter the student's first and last name.";
      else if (!/^[A-Za-z0-9-]{4,20}$/.test(v.id)) err = "ID number must be 4-20 letters, numbers, or hyphens.";
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) err = "Enter a valid email address.";
      else if (v.contact && !/^[0-9+\-\s()]{7,20}$/.test(v.contact)) err = "Enter a valid contact number.";
      else if (!editingUid && S.students.some(function (s) { return s.id.toLowerCase() === v.id.toLowerCase(); })) err = "That ID number is already registered.";
      else if (S.students.some(function (s) { return s.uid !== editingUid && s.email.toLowerCase() === v.email.toLowerCase(); })) err = "That email address is already used by another student.";
      if (err) { msg("studentFormMsg", err); return; }

      var row = {
        name: v.name,
        contact: v.contact || "Not set",
        program_short: v.programShort || v.program || "Not set",
        program: v.program || v.programShort || "Not set",
        year_level: v.yearLevel || "Not set",
        academic_status: v.status || "Not set"
      };
      var ok = await act(async function () {
        if (editingUid) {
          var cur = find(editingUid);
          if (!cur.userId) row.email = v.email;
          var r = fail(await sb.from("students").update(row).eq("id", editingUid).select("id"));
          if (!r.data || !r.data.length) throw new Error("Could not save. You may not have permission.");
        } else {
          row.student_no = v.id; row.email = v.email; row.registration_status = "approved";
          fail(await sb.from("students").insert(row));
        }
      }, editingUid ? "Student updated." : "Student added. They can now register with this ID number and email.", "studentFormMsg");
      if (ok) closeModal("studentModal");
    }

    $("addStudentBtn").addEventListener("click", function () { openStudent(null); });
    $("closeStudentModal").addEventListener("click", function () { closeModal("studentModal"); });
    $("saveStudentBtn").addEventListener("click", saveStudent);
    $("studentSearch").addEventListener("input", renderStudents);

    /* ---------- approvals ---------- */
    function renderApprovals() {
      var rows = S.students.filter(function (s) { return s.reg === "pending" || s.reg === "rejected"; });
      var pending = rows.filter(function (s) { return s.reg === "pending"; }).length;
      approvalsNav.textContent = pending ? "Approvals (" + pending + ")" : "Approvals";
      var body = $("approvalBody");
      body.innerHTML = "";
      rows.forEach(function (s) {
        var tr = document.createElement("tr");
        tr.appendChild(el("td", s.id));
        tr.appendChild(el("td", s.name, "strong"));
        tr.appendChild(el("td", s.email));
        tr.appendChild(el("td", SIS.fmtDate(String(s.createdAt).slice(0, 10))));
        tr.appendChild(el("td", s.reg === "pending" ? "Pending" : "Rejected"));
        var a = el("td", null, "actions");
        var ok = el("button", "Approve", "btn sm"); ok.type = "button";
        ok.addEventListener("click", function () { setReg(s, "approved", "Approved " + s.name + "."); });
        a.appendChild(ok);
        if (s.reg === "pending") {
          var no = el("button", "Reject", "btn danger sm"); no.type = "button";
          no.addEventListener("click", function () {
            askConfirm("Reject registration?", s.name + " (" + s.id + ") will not be able to log in.", function () { setReg(s, "rejected", "Registration rejected."); });
          });
          a.appendChild(no);
        }
        tr.appendChild(a);
        body.appendChild(tr);
      });
      $("approvalEmpty").style.display = rows.length ? "none" : "block";
    }
    function setReg(s, status, text) {
      return act(async function () {
        var r = fail(await sb.from("students").update({ registration_status: status }).eq("id", s.uid).select("id"));
        if (!r.data || !r.data.length) throw new Error("Could not save. You may not have permission.");
      }, text);
    }

    /* ---------- student pickers ---------- */
    function fillSelect(sel) {
      var cur = sel.value;
      sel.innerHTML = "";
      approved().forEach(function (s) {
        var o = el("option", s.name + " (" + s.id + ")");
        o.value = s.uid;
        sel.appendChild(o);
      });
      if (cur && find(cur)) sel.value = cur;
    }
    function needTerm(emptyEl) {
      if (S.term) return false;
      toast("There is no active term. Start one under Semester / Year first.", true);
      return true;
    }

    /* ---------- grades ---------- */
    function renderGrades() {
      var s = find($("gradeStudent").value);
      var body = $("gradeBody");
      body.innerHTML = "";
      msg("gradeMsg", "");
      if (!s) return;
      var subs = enrollOf(s.uid);
      if (!subs.length) {
        var empty = document.createElement("tr");
        var td0 = el("td", S.term ? "This student has no subjects yet. Add them on the Subjects page first." : "There is no active term.");
        td0.colSpan = 4;
        empty.appendChild(td0);
        body.appendChild(empty);
        return;
      }
      subs.forEach(function (sub) {
        var tr = document.createElement("tr");
        var c = el("td", null, "strong");
        c.appendChild(el("div", sub.code));
        var nm = el("div", sub.name);
        nm.style.cssText = "font-weight:400;color:#7b8795;font-size:11px;margin-top:3px";
        c.appendChild(nm);
        tr.appendChild(c);
        for (var i = 0; i < 3; i++) {
          var td = el("td", null, "c");
          var inp = el("input", null, "input gin");
          inp.type = "number"; inp.min = "0"; inp.max = "100"; inp.step = "0.01";
          inp.setAttribute("data-id", sub.id); inp.setAttribute("data-i", i);
          inp.value = sub.grades[i] === null ? "" : sub.grades[i];
          td.appendChild(inp); tr.appendChild(td);
        }
        body.appendChild(tr);
      });
    }

    $("saveGradesBtn").addEventListener("click", async function () {
      var uid = $("gradeStudent").value;
      if (!find(uid)) return;
      var byId = {}, bad = false;
      document.querySelectorAll("#gradeBody .gin").forEach(function (inp) {
        var id = inp.getAttribute("data-id"), i = Number(inp.getAttribute("data-i"));
        byId[id] = byId[id] || [null, null, null];
        if (inp.value === "") return;
        var n = parseFloat(inp.value);
        if (isNaN(n) || n < 0 || n > 100) { bad = true; return; }
        byId[id][i] = n;
      });
      if (bad) { msg("gradeMsg", "Grades must be numbers from 0 to 100."); return; }
      var changed = enrollOf(uid).filter(function (e) {
        var g = byId[e.id]; if (!g) return false;
        return g[0] !== e.grades[0] || g[1] !== e.grades[1] || g[2] !== e.grades[2];
      });
      if (!changed.length) { msg("gradeMsg", "No changes to save.", true); return; }
      var ok = await act(async function () {
        var rs = await Promise.all(changed.map(function (e) {
          var g = byId[e.id];
          return sb.from("enrollments").update({ prelim: g[0], midterm: g[1], finals: g[2] }).eq("id", e.id).select("id");
        }));
        rs.forEach(function (r) { fail(r); if (!r.data || !r.data.length) throw new Error("A grade could not be saved. You may not have permission."); });
      }, null, "gradeMsg");
      if (ok) msg("gradeMsg", "Grades saved. The student sees them on the Grades page.", true);
    });
    $("gradeStudent").addEventListener("change", renderGrades);

    /* ---------- tuition ---------- */
    function renderTuition() {
      var s = find($("tuitionStudent").value);
      var body = $("paymentBody");
      body.innerHTML = "";
      if (!s) return;
      var total = totalOf(s.uid), paid = paidOf(s.uid);
      $("tTotal").textContent = peso(total);
      $("tPaid").textContent = peso(paid);
      $("tBalance").textContent = peso(Math.max(total - paid, 0));
      $("tTotalInput").value = total;
      $("payDate").value = todayISO();
      $("payRef").value = "TXN-" + String(S.refMax + 1).padStart(5, "0");
      $("payAmount").value = "";
      msg("tuitionMsg", "");
      var pays = paymentsOf(s.uid);
      pays.forEach(function (p) {
        var tr = document.createElement("tr");
        tr.appendChild(el("td", p.date));
        tr.appendChild(el("td", p.description));
        tr.appendChild(el("td", p.reference));
        tr.appendChild(el("td", peso(p.amount), "strong"));
        var a = el("td", null, "actions");
        var pr = el("button", "Receipt", "btn ghost sm"); pr.type = "button";
        pr.addEventListener("click", function () { window.location.href = "print.html?type=receipt&ref=" + encodeURIComponent(p.reference); });
        var del = el("button", "Delete", "btn danger sm"); del.type = "button";
        del.addEventListener("click", function () {
          askConfirm("Delete payment?", "Remove " + p.reference + " (" + peso(p.amount) + ") from this student's history? The Audit Log keeps a record.", function () {
            act(async function () { fail(await sb.from("payments").delete().eq("id", p.id)); }, "Payment deleted.");
          });
        });
        a.appendChild(pr); a.appendChild(del); tr.appendChild(a);
        body.appendChild(tr);
      });
      $("paymentEmpty").style.display = pays.length ? "none" : "block";
    }

    $("saveTotalBtn").addEventListener("click", function () {
      var uid = $("tuitionStudent").value;
      if (!find(uid) || needTerm()) return;
      var n = parseFloat($("tTotalInput").value);
      if (isNaN(n) || n < 0) { msg("tuitionMsg", "Enter a total tuition of 0 or more."); return; }
      act(async function () {
        fail(await sb.from("tuition_accounts").upsert({ student_id: uid, term_id: S.term.id, total: n }, { onConflict: "student_id,term_id" }));
      }, "Total tuition saved.", "tuitionMsg");
    });

    $("addPaymentBtn").addEventListener("click", function () {
      var uid = $("tuitionStudent").value;
      if (!find(uid) || needTerm()) return;
      var date = $("payDate").value, desc = clean($("payDesc").value), ref = clean($("payRef").value);
      var amount = parseFloat($("payAmount").value);
      var total = totalOf(uid), balance = Math.max(total - paidOf(uid), 0);
      var err = "";
      if (!total) err = "Set this student's total tuition first.";
      else if (!date || !desc || !ref) err = "Fill in the date, description, and reference number.";
      else if (isNaN(amount) || amount <= 0) err = "Enter a payment amount greater than 0.";
      else if (amount > balance) err = "That is more than the remaining balance (" + peso(balance) + ").";
      if (err) { msg("tuitionMsg", err); return; }
      act(async function () {
        var r = await sb.from("payments").insert({ student_id: uid, term_id: S.term.id, paid_on: date, description: desc, reference: ref, amount: amount });
        if (r.error && /duplicate|unique/i.test(r.error.message)) throw new Error("That reference number is already used.");
        fail(r);
      }, "Payment recorded.", "tuitionMsg");
    });
    $("tuitionStudent").addEventListener("change", renderTuition);

    /* ---------- announcements ---------- */
    function renderAnnouncements() {
      var box = $("annList");
      box.innerHTML = "";
      S.anns.forEach(function (a) {
        var row = el("div", null, "ann");
        var left = el("div");
        left.appendChild(el("h3", a.title));
        left.appendChild(el("p", a.body));
        left.appendChild(el("div", a.label + (a.event_date ? " \u00B7 Event Date: " + SIS.fmtDate(a.event_date) : ""), "meta"));
        var del = el("button", "Delete", "btn danger sm"); del.type = "button";
        del.addEventListener("click", function () {
          askConfirm("Delete announcement?", "Students will no longer see \"" + a.title + "\".", function () {
            act(async function () { fail(await sb.from("announcements").delete().eq("id", a.id)); }, "Announcement deleted.");
          });
        });
        row.appendChild(left); row.appendChild(del);
        box.appendChild(row);
      });
      $("annEmpty").style.display = S.anns.length ? "none" : "block";
    }

    $("postAnnBtn").addEventListener("click", async function () {
      var title = clean($("annTitle").value), body = clean($("annBody").value);
      if (!title || !body) { msg("annMsg", "Enter a title and a message."); return; }
      var ok = await act(async function () {
        fail(await sb.from("announcements").insert({ title: title, body: body, label: $("annType").value, event_date: $("annDate").value || null }));
      }, null, "annMsg");
      if (ok) {
        $("annTitle").value = ""; $("annBody").value = ""; $("annDate").value = "";
        msg("annMsg", "Posted. Students see it on their dashboard.", true);
      }
    });

    /* ---------- subjects ---------- */
    var DAYS = SIS.DAYS;
    function toMin(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ""); return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : NaN; }

    function renderSubjects() {
      var s = find($("subjectStudent").value);
      var body = $("subjectBody");
      body.innerHTML = "";
      if (!s) { $("subjectSummary").textContent = ""; $("subjectEmpty").style.display = "block"; return; }
      var subs = enrollOf(s.uid);
      var units = subs.reduce(function (t, x) { return t + (Number(x.units) || 0); }, 0);
      $("subjectSummary").textContent = (S.term ? S.term.semester + ", " + S.term.school_year + " \u00B7 " : "No active term \u00B7 ") +
        subs.length + " subject" + (subs.length === 1 ? "" : "s") + " \u00B7 " + units + " total units";
      subs.forEach(function (sub) {
        var tr = document.createElement("tr");
        tr.appendChild(el("td", sub.code, "strong"));
        tr.appendChild(el("td", sub.name));
        tr.appendChild(el("td", SIS.dayText(sub)));
        tr.appendChild(el("td", SIS.timeRange(sub)));
        tr.appendChild(el("td", sub.units, "c"));
        tr.appendChild(el("td", sub.instructor || "-"));
        tr.appendChild(el("td", sub.room || "-"));
        var a = el("td", null, "actions");
        var edit = el("button", "Edit", "btn ghost sm"); edit.type = "button";
        edit.addEventListener("click", function () { openSubject(sub); });
        var del = el("button", "Delete", "btn danger sm"); del.type = "button";
        del.addEventListener("click", function () {
          askConfirm("Remove subject?", "Remove " + sub.code + " (and its grades) from " + s.name + "'s enrolled subjects?", function () {
            act(async function () { fail(await sb.from("enrollments").delete().eq("id", sub.id)); }, "Subject removed.");
          });
        });
        a.appendChild(edit); a.appendChild(del); tr.appendChild(a);
        body.appendChild(tr);
      });
      $("subjectEmpty").style.display = subs.length ? "none" : "block";
    }

    var editingSubj = null;
    function openSubject(sub) {
      if (!find($("subjectStudent").value) || needTerm()) return;
      editingSubj = sub ? sub.id : null;
      $("subjModalTitle").textContent = sub ? "Edit Subject" : "Add Subject";
      $("subjCode").value = sub ? sub.code : "";
      $("subjName").value = sub ? sub.name : "";
      $("subjUnits").value = sub ? sub.units : 3;
      $("subjStart").value = sub ? sub.start : "";
      $("subjEnd").value = sub ? sub.end : "";
      $("subjInstructor").value = sub ? sub.instructor : "";
      $("subjRoom").value = sub ? sub.room : "";
      document.querySelectorAll(".subjDay").forEach(function (cb) { cb.checked = !!sub && sub.days.indexOf(cb.value) > -1; });
      msg("subjFormMsg", "");
      openModal("subjectModal");
      $("subjCode").focus();
    }

    async function saveSubject() {
      var uid = $("subjectStudent").value;
      if (!find(uid) || needTerm()) return;
      var sub = {
        code: clean($("subjCode").value), name: clean($("subjName").value),
        units: parseFloat($("subjUnits").value), days: [],
        start: $("subjStart").value, end: $("subjEnd").value,
        instructor: clean($("subjInstructor").value), room: clean($("subjRoom").value)
      };
      document.querySelectorAll(".subjDay").forEach(function (cb) { if (cb.checked) sub.days.push(cb.value); });

      var err = "";
      if (!sub.code) err = "Enter the subject code.";
      else if (!sub.name) err = "Enter the subject name.";
      else if (isNaN(sub.units) || sub.units <= 0 || sub.units > 12) err = "Units must be a number from 0.5 to 12.";
      else if (!sub.days.length) err = "Choose at least one day.";
      else if (!sub.start || !sub.end) err = "Enter the start and end time.";
      else if (toMin(sub.end) <= toMin(sub.start)) err = "End time must be after the start time.";
      if (!err) {
        enrollOf(uid).forEach(function (x) {
          if (x.id === editingSubj || err) return;
          if (x.code.toLowerCase() === sub.code.toLowerCase()) { err = sub.code + " is already in this student's subjects."; return; }
          var sameDay = x.days.some(function (d) { return sub.days.indexOf(d) > -1; });
          if (sameDay && toMin(sub.start) < toMin(x.end) && toMin(x.start) < toMin(sub.end)) err = "This overlaps with " + x.code + " on the same day.";
        });
      }
      if (err) { msg("subjFormMsg", err); return; }

      var row = { code: sub.code, name: sub.name, units: sub.units, days: sub.days, start_time: sub.start, end_time: sub.end, instructor: sub.instructor, room: sub.room };
      var ok = await act(async function () {
        if (editingSubj) {
          var r = fail(await sb.from("enrollments").update(row).eq("id", editingSubj).select("id"));
          if (!r.data || !r.data.length) throw new Error("Could not save. You may not have permission.");
        } else {
          row.student_id = uid; row.term_id = S.term.id;
          fail(await sb.from("enrollments").insert(row));
        }
      }, editingSubj ? "Subject updated." : "Subject added.", "subjFormMsg");
      if (ok) closeModal("subjectModal");
    }

    $("addSubjectBtn").addEventListener("click", function () { openSubject(null); });
    $("closeSubjModal").addEventListener("click", function () { closeModal("subjectModal"); });
    $("saveSubjBtn").addEventListener("click", saveSubject);
    $("subjectStudent").addEventListener("change", renderSubjects);

    /* ---------- terms (new semester / school year) ---------- */
    function renderTerms() {
      $("termCurrent").textContent = S.term ? S.term.semester + ", " + S.term.school_year : "None";
      var body = $("termBody");
      body.innerHTML = "";
      S.terms.forEach(function (t) {
        var tr = document.createElement("tr");
        tr.appendChild(el("td", t.school_year, "strong"));
        tr.appendChild(el("td", t.semester));
        tr.appendChild(el("td", t.is_current ? "Active" : "Past"));
        var a = el("td", null, "actions");
        if (!t.is_current) {
          var b = el("button", "Make Active", "btn ghost sm"); b.type = "button";
          b.addEventListener("click", function () {
            askConfirm("Switch the active term?", "Students will see " + t.semester + ", " + t.school_year + " on their pages.", function () {
              act(async function () { fail(await sb.rpc("set_current_term", { p_id: t.id })); }, "Active term changed.");
            });
          });
          a.appendChild(b);
        }
        tr.appendChild(a);
        body.appendChild(tr);
      });
    }

    $("termStartBtn").addEventListener("click", function () {
      var year = clean($("termYear").value), sem = $("termSem").value, copy = $("termCopy").checked;
      var m = /^(\d{4})-(\d{4})$/.exec(year);
      if (!m || +m[2] !== +m[1] + 1) { msg("termMsg", "Enter the school year like 2026-2027."); return; }
      if (S.terms.some(function (t) { return t.school_year === year && t.semester === sem; })) { msg("termMsg", "That term already exists. Use Make Active in the list below."); return; }
      msg("termMsg", "");
      askConfirm("Start " + sem + ", " + year + "?",
        "This becomes the active term. Students will see an empty schedule and no grades until you enroll them" + (copy ? " (their current subjects will be copied over)" : "") +
        ". Everything from earlier terms is kept and can still be printed.",
        function () {
          act(async function () {
            fail(await sb.rpc("start_new_term", { p_school_year: year, p_semester: sem, p_copy_subjects: copy }));
          }, "New term started.", "termMsg").then(function (ok) { if (ok) $("termYear").value = ""; });
        });
    });

    /* ---------- audit log ---------- */
    var TABLE_NAMES = { students: "Student", enrollments: "Subject / grades", payments: "Payment", tuition_accounts: "Tuition total", announcements: "Announcement", terms: "Term" };
    var ACTION_NAMES = { INSERT: "Added", UPDATE: "Changed", DELETE: "Deleted", MFA_RESET: "Reset 2FA" };
    var SKIP = { id: 1, created_at: 1, user_id: 1, created_by: 1, student_id: 1, term_id: 1 };

    function who(sid) { var s = find(sid); return s ? s.name + " (" + s.id + ")" : null; }
    function show(v) {
      if (v === null || v === undefined || v === "") return "empty";
      if (Array.isArray(v)) return v.join(", ");
      return String(v);
    }
    function auditLabel(r) {
      var d = r.new_data || r.old_data || {}, w = d.student_id ? who(d.student_id) : null;
      switch (r.table_name) {
        case "students": return d.name + " (" + d.student_no + ")";
        case "enrollments": return d.code + (w ? " for " + w : "");
        case "payments": return d.reference + ", " + peso(d.amount) + (w ? " for " + w : "");
        case "tuition_accounts": return "Tuition" + (w ? " for " + w : "");
        case "announcements": return d.title;
        case "terms": return d.semester + ", " + d.school_year;
      }
      return r.record_id || "";
    }
    function auditChanges(r) {
      if (r.action === "MFA_RESET") return "Two-step verification was reset by an admin";
      if (r.action === "INSERT") {
        var n = r.new_data || {};
        if (r.table_name === "tuition_accounts") return "Total set to " + peso(n.total);
        return "";
      }
      if (r.action === "DELETE") return "";
      var o = r.old_data || {}, n2 = r.new_data || {}, out = [];
      Object.keys(n2).forEach(function (k) {
        if (SKIP[k]) return;
        if (JSON.stringify(o[k]) !== JSON.stringify(n2[k])) out.push(k.replace(/_/g, " ") + ": " + show(o[k]) + " \u2192 " + show(n2[k]));
      });
      return out.slice(0, 5).join("; ");
    }

    async function loadAudit() {
      try {
        var r = fail(await sb.from("audit_log").select("*").order("at", { ascending: false }).limit(300));
        S.audit = r.data || [];
        renderAudit();
      } catch (e) { toast(SIS.errText(e), true); }
    }
    function renderAudit() {
      var tbl = $("auditTable").value, q = $("auditSearch").value.toLowerCase().trim();
      var body = $("auditBody");
      body.innerHTML = "";
      var rows = S.audit.filter(function (r) {
        if (tbl && r.table_name !== tbl) return false;
        if (!q) return true;
        return [r.actor_email, ACTION_NAMES[r.action], TABLE_NAMES[r.table_name], auditLabel(r), auditChanges(r)].join(" ").toLowerCase().indexOf(q) > -1;
      });
      rows.forEach(function (r) {
        var tr = document.createElement("tr");
        tr.appendChild(el("td", new Date(r.at).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" })));
        tr.appendChild(el("td", r.actor_email || (r.actor_id ? "A student" : "System")));
        tr.appendChild(el("td", ACTION_NAMES[r.action] || r.action, "strong"));
        tr.appendChild(el("td", (TABLE_NAMES[r.table_name] || r.table_name) + ": " + auditLabel(r)));
        tr.appendChild(el("td", auditChanges(r)));
        body.appendChild(tr);
      });
      $("auditEmpty").style.display = rows.length ? "none" : "block";
    }
    $("auditTable").addEventListener("change", renderAudit);
    $("auditSearch").addEventListener("input", renderAudit);

    /* ---------- security: two-step verification devices ---------- */
    var pendingFactor = null;

    async function loadSecurity() {
      try {
        $("secName").value = (window.SIS_ADMIN_USER && window.SIS_ADMIN_USER.fullName) || "";
        var devices = await SIS_ADMIN.mfa.listVerified();
        $("secStatus").textContent = devices.length ? "On" : "Off";
        $("secNote").textContent = devices.length + (devices.length === 1 ? " device linked" : " devices linked");
        var body = $("secBody");
        body.innerHTML = "";
        devices.forEach(function (d) {
          var tr = document.createElement("tr");
          tr.appendChild(el("td", d.friendly_name || "Authenticator", "strong"));
          tr.appendChild(el("td", d.created_at ? new Date(d.created_at).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" }) : ""));
          var a = el("td", null, "actions");
          var rm = el("button", "Remove", "btn danger sm"); rm.type = "button";
          if (devices.length <= 1) { rm.disabled = true; rm.title = "Add another device before removing the last one."; rm.style.opacity = ".5"; rm.style.cursor = "not-allowed"; }
          rm.addEventListener("click", function () {
            askConfirm("Remove this device?", "Codes from \"" + (d.friendly_name || "this device") + "\" will stop working.", async function () {
              try { await SIS_ADMIN.mfa.remove(d.id); toast("Device removed."); loadSecurity(); }
              catch (e) { toast(SIS_ADMIN.mfa.friendlyError(e), true); }
            });
          });
          a.appendChild(rm); tr.appendChild(a);
          body.appendChild(tr);
        });
        $("secEmpty").style.display = devices.length ? "none" : "block";
      } catch (e) { toast(SIS.errText(e, "Could not load security settings."), true); }
    }

    function closeEnroll() {
      pendingFactor = null;
      $("secEnroll").hidden = true;
      $("secCode").value = "";
      msg("secMsg", "");
    }
    $("secNameSave").addEventListener("click", async function () {
      msg("secNameMsg", "");
      try {
        var saved = await SIS_ADMIN.setName($("secName").value.trim());
        $("adminName").textContent = saved;
        msg("secNameMsg", "Saved. Your name now shows at the top of the page.", true);
      } catch (e) {
        var text = SIS.errText(e);
        if (/could not find the function|set_my_name/i.test(text)) text = "The database is missing the name feature. Run supabase/patch-admin-name.sql first.";
        msg("secNameMsg", text);
      }
    });
    $("secAddBtn").addEventListener("click", async function () {
      msg("secMsg", "");
      try {
        var info = await SIS_ADMIN.mfa.startEnroll();
        pendingFactor = info.factorId;
        $("secQr").src = info.qr;
        $("secSecret").textContent = info.secret;
        $("secEnroll").hidden = false;
        $("secCode").focus();
      } catch (e) { msg("secMsg", SIS_ADMIN.mfa.friendlyError(e)); }
    });
    $("secCancelBtn").addEventListener("click", closeEnroll);
    $("secConfirmButton").addEventListener("click", async function () {
      if (!pendingFactor) return;
      try {
        await SIS_ADMIN.mfa.confirmEnroll(pendingFactor, $("secCode").value.trim());
        closeEnroll();
        toast("New device added.");
        loadSecurity();
      } catch (e) { msg("secMsg", SIS_ADMIN.mfa.friendlyError(e)); }
    });

    /* ---------- logout ---------- */
    $("logoutBtn").addEventListener("click", function () { openModal("logoutModal"); $("logoutCancel").focus(); });
    $("logoutCancel").addEventListener("click", function () { closeModal("logoutModal"); });
    $("logoutConfirm").addEventListener("click", function () { SIS_ADMIN.logout(); });
    SIS_DB.auth.onAuthStateChange(function (evt) { if (evt === "SIGNED_OUT") window.location.replace("admin-login.html"); });

    /* ---------- start ---------- */
    function renderAll() {
      fillSelect($("subjectStudent"));
      fillSelect($("gradeStudent"));
      fillSelect($("tuitionStudent"));
      renderDashboard();
      renderStudents();
      renderApprovals();
      renderSubjects();
      renderGrades();
      renderTuition();
      renderAnnouncements();
      renderTerms();
    }

    refresh().then(function () {
      showView(location.hash.replace("#", ""));
      window.addEventListener("hashchange", function () { showView(location.hash.replace("#", "")); });
    }).catch(function (e) {
      toast(SIS.errText(e, "Could not load data."), true);
      showView("dashboard");
    });
  }
})();
