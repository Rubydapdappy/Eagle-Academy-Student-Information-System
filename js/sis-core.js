/* ===== SIS CORE (replaces js/students.js) =====
   Loaded on every page AFTER the Supabase library and js/config.js.
   Creates the database connection (window.SIS_DB) and shared helpers (window.SIS). */
(function () {
  "use strict";

  var CFG = window.SIS_CONFIG || {};
  var configured = !!(window.supabase && CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY &&
                      !/YOUR-/.test(CFG.SUPABASE_URL + CFG.SUPABASE_ANON_KEY));

  /* "Remember me": keep the login in localStorage (survives closing the browser)
     or in sessionStorage (ends when the tab closes). */
  function rememberOn() { try { return localStorage.getItem("sisRemember") === "1"; } catch (e) { return false; } }
  var storage = {
    getItem: function (k) {
      try { var v = sessionStorage.getItem(k); return v !== null ? v : localStorage.getItem(k); } catch (e) { return null; }
    },
    setItem: function (k, v) {
      try {
        var keep = rememberOn() ? localStorage : sessionStorage;
        var other = rememberOn() ? sessionStorage : localStorage;
        keep.setItem(k, v); other.removeItem(k);
      } catch (e) {}
    },
    removeItem: function (k) {
      try { sessionStorage.removeItem(k); } catch (e) {}
      try { localStorage.removeItem(k); } catch (e) {}
    }
  };

  var sb = configured
    ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
        auth: { storage: storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      })
    : null;

  window.SIS_DB = sb;
  var SIS = window.SIS = window.SIS || {};
  SIS.configured = configured;
  SIS.setRemember = function (on) { try { localStorage.setItem("sisRemember", on ? "1" : "0"); } catch (e) {} };

  if (!configured) {
    document.addEventListener("DOMContentLoaded", function () {
      var b = document.createElement("div");
      b.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:9999;background:#b3261e;color:#fff;padding:12px 16px;font:13px Arial,sans-serif;text-align:center";
      b.textContent = "Database not connected. Open js/config.js and enter your Supabase URL and anon key.";
      document.body.appendChild(b);
    });
  }

  /* ---------- small helpers ---------- */
  SIS.DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
  SIS.fmtTime = function (t) {
    var m = /^(\d{1,2}):(\d{2})/.exec(t || "");
    if (!m) return t || "";
    var h = parseInt(m[1], 10), ap = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return h + ":" + m[2] + " " + ap;
  };
  SIS.timeRange = function (s) { return SIS.fmtTime(s.start) + " - " + SIS.fmtTime(s.end); };
  SIS.dayText = function (s) {
    return SIS.DAYS.filter(function (d) { return (s.days || []).indexOf(d) > -1; }).join(" / ");
  };
  SIS.fmtDate = function (iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    if (!m) return iso || "";
    return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  };
  SIS.peso = function (n) {
    return "\u20B1" + Number(n || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  SIS.errText = function (err, fallback) {
    var m = (err && (err.message || String(err))) || "";
    if (/row-level security|permission denied/i.test(m)) return "You do not have permission to do that.";
    if (/duplicate key|already exists/i.test(m)) return "That record already exists.";
    if (/failed to fetch|networkerror|load failed/i.test(m)) return "Cannot reach the server. Check your internet connection.";
    return m || fallback || "Something went wrong. Please try again.";
  };
  SIS.flash = function (text) { try { sessionStorage.setItem("sisFlash", text); } catch (e) {} };
  SIS.takeFlash = function () {
    try { var f = sessionStorage.getItem("sisFlash"); sessionStorage.removeItem("sisFlash"); return f; } catch (e) { return null; }
  };

  function fail(r) { if (r && r.error) throw r.error; return r; }
  SIS.fail = fail;
  function num(v) { return v === null || v === undefined ? null : Number(v); }
  function hhmm(t) { return String(t || "").slice(0, 5); }

  /* ---------- row mappers (database columns -> the shapes the pages already use) ---------- */
  SIS.map = {
    enrollment: function (e) {
      return {
        id: e.id, studentId: e.student_id, termId: e.term_id,
        code: e.code, name: e.name, units: Number(e.units), days: e.days || [],
        start: hhmm(e.start_time), end: hhmm(e.end_time),
        instructor: e.instructor || "", room: e.room || "",
        grades: [num(e.prelim), num(e.midterm), num(e.finals)]
      };
    },
    payment: function (p) {
      return {
        id: p.id, studentId: p.student_id, termId: p.term_id, paidOn: p.paid_on,
        date: SIS.fmtDate(p.paid_on), description: p.description,
        reference: p.reference, amount: Number(p.amount)
      };
    },
    student: function (s) {
      return {
        uid: s.id, userId: s.user_id, id: s.student_no, name: s.name, email: s.email, contact: s.contact,
        programShort: s.program_short, program: s.program, yearLevel: s.year_level,
        status: s.academic_status, reg: s.registration_status, createdAt: s.created_at
      };
    }
  };

  /* ---------- terms ---------- */
  SIS.getTerms = async function () {
    var r = fail(await sb.from("terms").select("*").order("created_at", { ascending: false }));
    return r.data || [];
  };
  SIS.getCurrentTerm = async function () {
    var r = fail(await sb.from("terms").select("*").eq("is_current", true).maybeSingle());
    return r.data || null;
  };

  /* ---------- student session ---------- */
  SIS.signOut = async function () { try { await sb.auth.signOut(); } catch (e) {} };

  /* Who is logged in, and are they an approved student who has passed BOTH sign-in steps?
     reason: nosession | norecord | pending | rejected | enroll (set up the authenticator) | verify (enter the code) */
  SIS.getStudentAccess = async function () {
    var s = fail(await sb.auth.getSession());
    var session = s.data && s.data.session;
    if (!session) return { reason: "nosession" };

    /* 1. approval status (readable right after the password step) */
    var status = null;
    var st = await sb.rpc("my_registration_status");
    if (!st.error) {
      status = st.data;
    } else {                                   /* database not updated yet: read the row instead */
      var r0 = fail(await sb.from("students").select("registration_status").eq("user_id", session.user.id).maybeSingle());
      status = r0.data ? r0.data.registration_status : null;
    }
    if (!status) return { reason: "norecord", session: session };
    if (status !== "approved") return { reason: status, session: session };

    /* 2. two-step verification */
    var a = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    var d = (a && a.data) || {};
    if ((d.currentLevel || "aal1") !== "aal2") return { reason: d.nextLevel === "aal2" ? "verify" : "enroll", session: session };

    /* 3. the student's own record (only readable once both steps are done) */
    var r = fail(await sb.from("students").select("*").eq("user_id", session.user.id).maybeSingle());
    if (!r.data) return { reason: "norecord", session: session };
    return { ok: true, student: r.data, session: session };
  };
  SIS.accessMessage = function (reason) {
    if (reason === "pending") return "Your registration is waiting for admin approval. Please try again later.";
    if (reason === "rejected") return "Your registration was not approved. Please contact the registrar.";
    if (reason === "norecord") return "This account is not linked to a student record. Please contact the registrar.";
    return "";
  };

  /* ---------- authenticator app (two-step verification) helpers ---------- */
  function mfaFriendly(err) {
    var m = (err && err.message) || "";
    if (/invalid totp|invalid.*code|code.*invalid|mfa verification failed|expired/i.test(m)) return "That code is not correct, or it has expired. Enter the newest 6-digit code from your app.";
    if (/too many|rate limit/i.test(m)) return "Too many attempts. Please wait a minute and try again.";
    return SIS.errText(err, "Something went wrong. Please try again.");
  }
  SIS.mfa = {
    listVerified: async function () {
      var l = await sb.auth.mfa.listFactors();
      if (l.error) throw l.error;
      return (l.data && l.data.totp) || [];
    },
    /* begin linking a device: returns the QR code image and the typed-in key */
    startEnroll: async function () {
      var l = await sb.auth.mfa.listFactors();
      if (l.error) throw l.error;
      var stale = ((l.data && l.data.all) || []).filter(function (f) { return f.factor_type === "totp" && f.status === "unverified"; });
      for (var i = 0; i < stale.length; i++) { await sb.auth.mfa.unenroll({ factorId: stale[i].id }); }
      var stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
      var r = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Eagle Academy Student " + stamp });
      if (r.error) throw r.error;
      return { factorId: r.data.id, qr: r.data.totp.qr_code, secret: r.data.totp.secret };
    },
    confirmEnroll: async function (factorId, code) {
      var v = await sb.auth.mfa.challengeAndVerify({ factorId: factorId, code: code });
      if (v.error) throw v.error;
    },
    verifyLogin: async function (code) {
      var devices = await SIS.mfa.listVerified();
      if (!devices.length) throw new Error("No authenticator is linked to this account.");
      var v = await sb.auth.mfa.challengeAndVerify({ factorId: devices[0].id, code: code });
      if (v.error) throw v.error;
    },
    remove: async function (factorId) {
      var r = await sb.auth.mfa.unenroll({ factorId: factorId });
      if (r.error) throw r.error;
    },
    friendlyError: mfaFriendly
  };

  function buildUser(stu, term, enr, acct, pays) {
    var u = {
      uid: stu.id, id: stu.student_no, number: stu.student_no, name: stu.name,
      email: stu.email, contact: stu.contact,
      programShort: stu.program_short, program: stu.program,
      yearLevel: stu.year_level, status: stu.academic_status,
      schoolYear: term ? term.school_year : "Not set",
      semester: term ? term.semester : "Not set",
      termId: term ? term.id : null
    };
    u.termText = term ? term.semester + ", " + term.school_year : "No active term";
    u.firstName = String(u.name || "").split(/\s+/)[0] || "Student";
    u.subjects = enr.map(SIS.map.enrollment);
    u.grades = {};
    u.subjects.forEach(function (s) { u.grades[s.code] = s.grades; });
    u.tuition = { total: acct ? Number(acct.total) : 0, payments: pays.map(SIS.map.payment) };
    u.enrolledCount = u.subjects.length;
    u.totalUnits = u.subjects.reduce(function (t, s) { return t + (Number(s.units) || 0); }, 0);
    var seen = {};
    u.subjects.forEach(function (s) { (s.days || []).forEach(function (d) { seen[d] = 1; }); });
    var n = Object.keys(seen).length;
    u.classDaysText = n + (n === 1 ? " Day" : " Days");
    return u;
  }

  /* Everything the student pages need for the CURRENT term */
  SIS.loadStudentUser = async function () {
    var a = await SIS.getStudentAccess();
    if (!a.ok) return { reason: a.reason };
    var stu = a.student;
    var term = await SIS.getCurrentTerm();
    var enr = [], acct = null, pays = [];
    if (term) {
      var r = await Promise.all([
        sb.from("enrollments").select("*").eq("student_id", stu.id).eq("term_id", term.id).order("code"),
        sb.from("tuition_accounts").select("total").eq("student_id", stu.id).eq("term_id", term.id).maybeSingle(),
        sb.from("payments").select("*").eq("student_id", stu.id).eq("term_id", term.id)
          .order("paid_on", { ascending: false }).order("created_at", { ascending: false })
      ]);
      r.forEach(fail);
      enr = r[0].data || []; acct = r[1].data; pays = r[2].data || [];
    }
    return { user: buildUser(stu, term, enr, acct, pays) };
  };

  SIS.getAnnouncements = async function () {
    var r = fail(await sb.from("announcements").select("*").order("created_at", { ascending: false }));
    return r.data || [];
  };

  /* Student edits: contact number is saved directly; a new email must be confirmed by email first */
  SIS.saveContact = async function (email, contact) {
    var u = window.SIS_USER;
    if (!u || !u.uid) throw new Error("Not logged in.");
    var r = fail(await sb.from("students").update({ contact: contact }).eq("id", u.uid).select("id"));
    if (!r.data || !r.data.length) throw new Error("Could not save your contact number.");
    u.contact = contact;
    var emailPending = false;
    if (email && email.toLowerCase() !== String(u.email).toLowerCase()) {
      fail(await sb.auth.updateUser({ email: email }));
      emailPending = true;
    }
    return { emailPending: emailPending };
  };

    /* Change password: re-check the current one first.
     The check uses a separate temporary client, so the student's real (2FA-verified)
     session is not replaced and the password update is still allowed. */
  SIS.changePassword = async function (current, next) {
    var u = fail(await sb.auth.getUser()).data.user;

    var checker = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "sis-password-check"
      }
    });
    var chk = await checker.auth.signInWithPassword({ email: u.email, password: current });
    if (chk.error) throw new Error("Your current password is incorrect.");
    try { await checker.auth.signOut({ scope: "local" }); } catch (e) {}

    fail(await sb.auth.updateUser({ password: next }));
  };
})();
