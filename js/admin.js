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

    /* department filter for the Students list (added next to the existing search box) */
    var deptSelect = el("select", null, "input");
    deptSelect.id = "studentDept";
    deptSelect.setAttribute("aria-label", "Filter students by department");
    var clearBtn = el("button", "Clear", "btn ghost sm");
    clearBtn.type = "button";
    var countEl = el("span", "");
    countEl.id = "studentCount";
    countEl.style.cssText = "font-size:12px;color:#7b8795;white-space:nowrap;align-self:center";
    var searchBox = $("studentSearch");
    searchBox.parentNode.insertBefore(deptSelect, searchBox);
    searchBox.parentNode.insertBefore(clearBtn, searchBox.nextSibling);
    searchBox.parentNode.insertBefore(countEl, clearBtn.nextSibling);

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
      '<div class="page-heading"><div><div class="breadcrumb">Admin / Security</div><h1>Security
