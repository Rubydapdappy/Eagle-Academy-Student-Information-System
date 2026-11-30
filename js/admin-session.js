/* =====================================================================
   ADMIN SESSION + TWO-STEP VERIFICATION
   Used by admin-login.html (sign in) and admin.html (guard + log out).

   Sign-in has TWO steps for every admin:
     1. Email + password (checked by Supabase).
     2. A 6-digit code from an authenticator app on the admin's phone.
        First time: the admin scans a QR code to link the app, then enters a code.
   Only after both steps does the session become "aal2", which is what the
   database requires before it will show any admin data (see patch-admin-mfa.sql).
   ===================================================================== */
(function () {
  "use strict";
  var LOGIN_PAGE = "admin-login.html";
  var HOME_PAGE = "admin.html";

  if (!window.SIS || !SIS.configured) return;
  var sb = SIS_DB;

  /* ---------------------------------------------------------------
     WHERE IS THIS PERSON IN THE SIGN-IN PROCESS?
     --------------------------------------------------------------- */
  function nextStep(st) {
    if (!st || !st.session) return "password";      /* not signed in yet */
    if (st.role !== "admin") return "notadmin";     /* signed in, but not an admin */
    if (st.current === "aal2") return "done";       /* password AND code verified */
    if (st.next === "aal2") return "verify";        /* has an authenticator: ask for the code */
    return "enroll";                                /* no authenticator yet: set one up */
  }

  async function getState() {
    var s = await sb.auth.getSession();
    var session = s.data && s.data.session;
    if (!session) return { session: null };
    var r = await sb.from("profiles").select("role, full_name").eq("id", session.user.id).maybeSingle();
    if (r.error) {                      /* the full_name column may not exist yet: ask for the role only */
      r = await sb.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
    }
    var role = (!r.error && r.data) ? r.data.role : null;
    var fullName = (!r.error && r.data && r.data.full_name) ? r.data.full_name : "";
    var a = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    var d = (a && a.data) || {};
    return { session: session, role: role, fullName: fullName, current: d.currentLevel || "aal1", next: d.nextLevel || "aal1" };
  }

  /* ---------------------------------------------------------------
     AUTHENTICATOR (TOTP) HELPERS, also used by the Security page in admin.js
     --------------------------------------------------------------- */
  function friendly(err) {
    var m = (err && err.message) || "";
    if (/invalid totp|invalid.*code|code.*invalid|mfa verification failed|expired/i.test(m)) return "That code is not correct, or it has expired. Enter the newest 6-digit code from your app.";
    if (/too many|rate limit/i.test(m)) return "Too many attempts. Please wait a minute and try again.";
    return SIS.errText(err, "Something went wrong. Please try again.");
  }

  var mfa = {
    /* verified authenticator devices */
    listVerified: async function () {
      var l = await sb.auth.mfa.listFactors();
      if (l.error) throw l.error;
      return (l.data && l.data.totp) || [];
    },

    /* begin linking a new device: returns the QR code image and the typed-in key */
    startEnroll: async function () {
      var l = await sb.auth.mfa.listFactors();
      if (l.error) throw l.error;
      /* remove half-finished attempts so a fresh QR code can be made */
      var stale = ((l.data && l.data.all) || []).filter(function (f) { return f.factor_type === "totp" && f.status === "unverified"; });
      for (var i = 0; i < stale.length; i++) { await sb.auth.mfa.unenroll({ factorId: stale[i].id }); }
      var stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
      var r = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Eagle Academy Admin " + stamp });
      if (r.error) throw r.error;
      return { factorId: r.data.id, qr: r.data.totp.qr_code, secret: r.data.totp.secret };
    },

    /* finish linking: the admin types the first code from the app */
    confirmEnroll: async function (factorId, code) {
      var v = await sb.auth.mfa.challengeAndVerify({ factorId: factorId, code: code });
      if (v.error) throw v.error;
    },

    /* sign-in step 2: check the code for an already linked device */
    verifyLogin: async function (code) {
      var devices = await mfa.listVerified();
      if (!devices.length) throw new Error("No authenticator is linked to this account.");
      var v = await sb.auth.mfa.challengeAndVerify({ factorId: devices[0].id, code: code });
      if (v.error) throw v.error;
    },

    remove: async function (factorId) {
      var r = await sb.auth.mfa.unenroll({ factorId: factorId });
      if (r.error) throw r.error;
    },

    friendlyError: friendly
  };

  /* ---------------------------------------------------------------
     PUBLIC API
     --------------------------------------------------------------- */
  window.SIS_ADMIN = {
    /* Call at the top of every admin page. Resolves to the admin, or null (and redirects). */
    require: async function () {
      document.documentElement.style.visibility = "hidden";
      try {
        var st = await getState();
        var step = nextStep(st);
        if (step === "done") {
          window.SIS_ADMIN_USER = { id: st.session.user.id, email: st.session.user.email, fullName: st.fullName || "", name: st.fullName || st.session.user.email };
          document.documentElement.style.visibility = "";
          return window.SIS_ADMIN_USER;
        }
        if (step === "notadmin") await SIS.signOut();
        /* "verify" / "enroll" / "password": the login page continues from the right step */
      } catch (e) {}
      window.location.replace(LOGIN_PAGE);
      return null;
    },
    logout: async function () {
      await SIS.signOut();
      window.location.replace(LOGIN_PAGE);
    },
    /* save the signed-in admin's display name (the database function checks they are an admin) */
    setName: async function (name) {
      var r = await sb.rpc("set_my_name", { p_name: name });
      if (r.error) throw r.error;
      if (window.SIS_ADMIN_USER) { window.SIS_ADMIN_USER.fullName = r.data; window.SIS_ADMIN_USER.name = r.data; }
      return r.data;
    },
    mfa: mfa,
    _nextStep: nextStep      /* exposed for testing */
  };

  /* ---------------------------------------------------------------
     LOGIN PAGE (only runs on admin-login.html)
     --------------------------------------------------------------- */
  document.addEventListener("DOMContentLoaded", function () {
    var btn = document.getElementById("adminLoginButton");
    if (!btn) return;
    function $(id) { return document.getElementById(id); }
    function message(text, ok) {
      var m = $("adminMessage");
      m.textContent = text;
      m.style.color = ok ? "#1f7a45" : "#b3261e";
    }

    /* look of the extra steps (works on a light or a dark card) */
    var st = document.createElement("style");
    st.textContent =
      ".sis-mfa-help{font-size:13px;line-height:1.55;margin:0 0 14px;opacity:.9;text-align:center}" +
      ".sis-mfa-steps{font-size:13px;line-height:1.6;margin:0 0 12px;padding-left:20px}" +
      ".sis-qr{display:flex;justify-content:center;margin:8px 0 10px}" +
      ".sis-qr img{width:176px;height:176px;background:#fff;padding:8px;border-radius:12px;box-shadow:0 6px 18px rgba(0,0,0,.18)}" +
      ".sis-key{display:block;margin:0 0 14px;font-size:12px;text-align:center;word-break:break-all}" +
      ".sis-key summary{cursor:pointer;font-weight:600;margin-bottom:6px}" +
      ".sis-key code{display:block;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.55);color:#1b2b3c;font-size:13px;letter-spacing:1px}" +
      "#adminCode,#adminEnrollCode{text-align:center;font-size:20px;letter-spacing:6px}";
    document.head.appendChild(st);

    /* Admins sign in with their email address */
    var lab = document.querySelector('label[for="adminUsername"]');
    if (lab) lab.textContent = "Admin Email";
    $("adminUsername").type = "email";
    $("adminUsername").placeholder = "Enter your admin email";
    $("adminUsername").autocomplete = "email";

    var back = document.querySelector("a.admin-login");
    if (back) {
      var fp = document.createElement("a");
      fp.href = "forgot-password.html"; fp.className = "admin-login"; fp.textContent = "Forgot password?";
      back.parentNode.insertBefore(fp, back);
    }

    $("adminToggle").addEventListener("click", function () {
      var pw = $("adminPassword");
      var reveal = pw.type === "password";
      pw.type = reveal ? "text" : "password";
      this.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
    });

    /* ---------- the extra screens (step 2) ---------- */
    function hidePasswordStep() {
      ["adminUsername", "adminPassword"].forEach(function (id) { $(id).closest(".input-group").hidden = true; });
      btn.hidden = true;
      var fp2 = document.querySelector('a[href="forgot-password.html"]'); if (fp2) fp2.hidden = true;
    }
    function mount(html) {
      var host = $("sisMfaStep");
      if (!host) {
        host = document.createElement("div");
        host.id = "sisMfaStep";
        $("adminMessage").parentNode.insertBefore(host, $("adminMessage"));
      }
      host.innerHTML = html;
      message("", true);
      return host;
    }
    function startOver(e) {
      if (e) e.preventDefault();
      SIS.signOut().then(function () { window.location.reload(); });
    }
    function wireEnter(inputId, action) {
      $(inputId).addEventListener("keydown", function (e) { if (e.key === "Enter") action(); });
    }

    var busy = false;

    function showVerify() {
      hidePasswordStep();
      mount(
        '<p class="sis-mfa-help">Two-step verification.<br>Open your authenticator app and enter the 6-digit code for <strong>Eagle Academy</strong>.</p>' +
        '<div class="input-group"><label for="adminCode">Authentication code</label>' +
        '<input type="text" id="adminCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"></div>' +
        '<button type="button" id="adminVerifyButton" class="login-button">Verify</button>' +
        '<a href="#" id="adminMfaCancel" class="admin-login">Use a different account</a>');
      $("adminVerifyButton").addEventListener("click", verifyCode);
      $("adminMfaCancel").addEventListener("click", startOver);
      wireEnter("adminCode", verifyCode);
      $("adminCode").focus();
    }

    async function verifyCode() {
      if (busy) return;
      var code = $("adminCode").value.trim();
      if (!/^\d{6}$/.test(code)) { message("Enter the 6-digit code from your app.", false); return; }
      busy = true; $("adminVerifyButton").disabled = true;
      try {
        await mfa.verifyLogin(code);
        message("Verified! Redirecting...", true);
        window.location.replace(HOME_PAGE);
      } catch (err) {
        message(friendly(err), false);
        $("adminCode").value = ""; $("adminCode").focus();
      } finally {
        busy = false; var b = $("adminVerifyButton"); if (b) b.disabled = false;
      }
    }

    async function showEnroll() {
      hidePasswordStep();
      mount('<p class="sis-mfa-help">Setting up two-step verification...</p>');
      var info;
      try { info = await mfa.startEnroll(); }
      catch (err) { message(friendly(err), false); return; }

      var host = mount(
        '<p class="sis-mfa-help"><strong>Set up two-step verification</strong><br>Admin accounts need it for extra protection.</p>' +
        '<ol class="sis-mfa-steps"><li>Install an authenticator app on your phone (Google Authenticator, Microsoft Authenticator or Authy).</li>' +
        '<li>In the app, choose <em>Add account</em> and scan this QR code.</li>' +
        '<li>Type the 6-digit code the app shows.</li></ol>' +
        '<div class="sis-qr"><img id="sisQr" alt="QR code to link your authenticator app"></div>' +
        '<details class="sis-key"><summary>Can\'t scan? Type this key instead</summary><code id="sisSecret"></code></details>' +
        '<div class="input-group"><label for="adminEnrollCode">6-digit code</label>' +
        '<input type="text" id="adminEnrollCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"></div>' +
        '<button type="button" id="adminEnrollButton" class="login-button">Activate</button>' +
        '<a href="#" id="adminMfaCancel" class="admin-login">Cancel</a>');
      $("sisQr").src = info.qr;                 /* set as a property, never as HTML */
      $("sisSecret").textContent = info.secret;
      $("adminMfaCancel").addEventListener("click", startOver);
      wireEnter("adminEnrollCode", function () { activate(info.factorId); });
      $("adminEnrollButton").addEventListener("click", function () { activate(info.factorId); });
      $("adminEnrollCode").focus();
      return host;
    }

    async function activate(factorId) {
      if (busy) return;
      var code = $("adminEnrollCode").value.trim();
      if (!/^\d{6}$/.test(code)) { message("Enter the 6-digit code from your app.", false); return; }
      busy = true; $("adminEnrollButton").disabled = true;
      try {
        await mfa.confirmEnroll(factorId, code);
        message("Two-step verification is on. Redirecting...", true);
        window.location.replace(HOME_PAGE);
      } catch (err) {
        message(friendly(err), false);
        $("adminEnrollCode").value = ""; $("adminEnrollCode").focus();
      } finally {
        busy = false; var b = $("adminEnrollButton"); if (b) b.disabled = false;
      }
    }

    /* decide what to show after the password step (or when the page opens mid-sign-in) */
    async function route(state) {
      var step = nextStep(state);
      if (step === "done") { message("Welcome! Redirecting...", true); window.location.replace(HOME_PAGE); return; }
      if (step === "notadmin") { await SIS.signOut(); message("This account is not an administrator.", false); return; }
      if (step === "verify") { showVerify(); return; }
      if (step === "enroll") { await showEnroll(); return; }
    }

    /* page opened with a half-finished sign-in? continue from the right step */
    getState().then(route).catch(function () {});

    /* ---------- step 1: email + password ---------- */
    async function login() {
      if (busy) return;
      var email = $("adminUsername").value.trim();
      var pw = $("adminPassword").value;
      if (!email || !pw) { message("Please enter your email and password.", false); return; }
      busy = true; btn.disabled = true;
      try {
        SIS.setRemember(false);   /* admin sessions end when the tab closes */
        var res = await sb.auth.signInWithPassword({ email: email, password: pw });
        if (res.error) {
          message(/not confirmed/i.test(res.error.message) ? "Please verify your email first." :
                  /failed to fetch|network/i.test(res.error.message) ? SIS.errText(res.error) :
                  "Incorrect email or password.", false);
          return;
        }
        await route(await getState());
      } catch (err) {
        message(SIS.errText(err), false);
      } finally {
        busy = false; btn.disabled = false;
      }
    }

    btn.addEventListener("click", login);
    ["adminUsername", "adminPassword"].forEach(function (id) {
      $(id).addEventListener("keydown", function (e) { if (e.key === "Enter") login(); });
    });
  });
})();
