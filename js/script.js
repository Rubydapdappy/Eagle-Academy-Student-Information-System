/* ===== LOGIN PAGE (index.html) =====

   Students sign in with TWO steps:
     1. ID number + password (checked by Supabase on the server).
     2. A 6-digit code from an authenticator app. On the very first login the student
        scans a QR code to link the app, then types the first code.
   Only after both steps does the database let the student see any records. */
(function () {
  "use strict";
  var HOME_PAGE = "dashboard.html";

  function $(id) { return document.getElementById(id); }
  if (!$("loginButton") || !window.SIS || !SIS.configured) return;
  /* Always send email links to the live site, even when testing on Live Server */
  var LIVE_SITE = "https://rubydapdappy.github.io/Eagle-Academy-Student-Information-System/";
  var sb = SIS_DB;
  var mfa = SIS.mfa;

  function message(text, ok) {
    var m = $("loginMessage");
    m.textContent = text;
    m.style.color = ok ? "#1f7a45" : "#b3261e";
  }

  /* look of the extra step (works on a light or a dark card) */
  var css = document.createElement("style");
  css.textContent =
    ".sis-mfa-help{font-size:13px;line-height:1.55;margin:0 0 14px;opacity:.9;text-align:center}" +
    ".sis-mfa-steps{font-size:13px;line-height:1.6;margin:0 0 12px;padding-left:20px}" +
    ".sis-qr{display:flex;justify-content:center;margin:8px 0 10px}" +
    ".sis-qr img{width:176px;height:176px;background:#fff;padding:8px;border-radius:12px;box-shadow:0 6px 18px rgba(0,0,0,.18)}" +
    ".sis-key{display:block;margin:0 0 14px;font-size:12px;text-align:center;word-break:break-all}" +
    ".sis-key summary{cursor:pointer;font-weight:600;margin-bottom:6px}" +
    ".sis-key code{display:block;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.55);color:#1b2b3c;font-size:13px;letter-spacing:1px}" +
    "#studentCode,#studentEnrollCode{text-align:center;font-size:20px;letter-spacing:6px}";
  document.head.appendChild(css);

  /* Messages from other pages (registration, password reset, approval status) */
  var flash = SIS.takeFlash();
  if (flash) message(flash, /created|updated|sent/i.test(flash));

  $("togglePassword").addEventListener("click", function () {
    var pw = $("password");
    var reveal = pw.type === "password";
    pw.type = reveal ? "text" : "password";
    this.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
  });

  /* ---------- the second step screens ---------- */
  function hidePasswordStep() {
    ["studentId", "password"].forEach(function (id) { $(id).closest(".input-group").hidden = true; });
    document.querySelectorAll(".remember-row, .register-text, a.admin-login:not(.sis-mfa-link)").forEach(function (el) { el.hidden = true; });
    $("loginButton").hidden = true;
  }
  function mount(html) {
    var host = $("sisMfaStep");
    if (!host) {
      host = document.createElement("div");
      host.id = "sisMfaStep";
      $("loginMessage").parentNode.insertBefore(host, $("loginMessage"));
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
      '<div class="input-group"><label for="studentCode">Authentication code</label>' +
      '<input type="text" id="studentCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"></div>' +
      '<button type="button" id="studentVerifyButton" class="login-button">Verify</button>' +
      '<a href="#" id="studentMfaCancel" class="admin-login sis-mfa-link">Use a different account</a>');
    $("studentVerifyButton").addEventListener("click", verifyCode);
    $("studentMfaCancel").addEventListener("click", startOver);
    wireEnter("studentCode", verifyCode);
    $("studentCode").focus();
  }

  async function verifyCode() {
    if (busy) return;
    var code = $("studentCode").value.trim();
    if (!/^\d{6}$/.test(code)) { message("Enter the 6-digit code from your app.", false); return; }
    busy = true; $("studentVerifyButton").disabled = true;
    try {
      await mfa.verifyLogin(code);
      message("Verified! Redirecting...", true);
      window.location.replace(HOME_PAGE);
    } catch (err) {
      message(mfa.friendlyError(err), false);
      $("studentCode").value = ""; $("studentCode").focus();
    } finally {
      busy = false; var b = $("studentVerifyButton"); if (b) b.disabled = false;
    }
  }

  async function showEnroll() {
    hidePasswordStep();
    mount('<p class="sis-mfa-help">Setting up two-step verification...</p>');
    var info;
    try { info = await mfa.startEnroll(); }
    catch (err) { message(mfa.friendlyError(err), false); return; }

    mount(
      '<p class="sis-mfa-help"><strong>Set up two-step verification</strong><br>It protects your grades and records, even if someone learns your password.</p>' +
      '<ol class="sis-mfa-steps"><li>Install an authenticator app on your phone (Google Authenticator, Microsoft Authenticator or Authy).</li>' +
      '<li>In the app, choose <em>Add account</em> and scan this QR code.</li>' +
      '<li>Type the 6-digit code the app shows.</li></ol>' +
      '<div class="sis-qr"><img id="sisQr" alt="QR code to link your authenticator app"></div>' +
      '<details class="sis-key"><summary>Can\'t scan? Type this key instead</summary><code id="sisSecret"></code></details>' +
      '<div class="input-group"><label for="studentEnrollCode">6-digit code</label>' +
      '<input type="text" id="studentEnrollCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"></div>' +
      '<button type="button" id="studentEnrollButton" class="login-button">Activate</button>' +
      '<a href="#" id="studentMfaCancel" class="admin-login sis-mfa-link">Cancel</a>');
    $("sisQr").src = info.qr;                 /* set as a property, never as HTML */
    $("sisSecret").textContent = info.secret;
    $("studentMfaCancel").addEventListener("click", startOver);
    $("studentEnrollButton").addEventListener("click", function () { activate(info.factorId); });
    wireEnter("studentEnrollCode", function () { activate(info.factorId); });
    $("studentEnrollCode").focus();
  }

  async function activate(factorId) {
    if (busy) return;
    var code = $("studentEnrollCode").value.trim();
    if (!/^\d{6}$/.test(code)) { message("Enter the 6-digit code from your app.", false); return; }
    busy = true; $("studentEnrollButton").disabled = true;
    try {
      await mfa.confirmEnroll(factorId, code);
      message("Two-step verification is on. Redirecting...", true);
      window.location.replace(HOME_PAGE);
    } catch (err) {
      message(mfa.friendlyError(err), false);
      $("studentEnrollCode").value = ""; $("studentEnrollCode").focus();
    } finally {
      busy = false; var b = $("studentEnrollButton"); if (b) b.disabled = false;
    }
  }

  /* decide what to show, from what the access check says */
  async function route(access) {
    if (access.ok) {
      message("Welcome, " + String(access.student.name).split(" ")[0] + "! Redirecting...", true);
      window.location.replace(HOME_PAGE);
      return;
    }
    if (access.reason === "verify") { showVerify(); return; }
    if (access.reason === "enroll") { await showEnroll(); return; }
    if (access.reason === "nosession") return;
    await SIS.signOut();
    message(SIS.accessMessage(access.reason) || "You cannot log in yet.", false);
  }

  /* page opened with a half-finished sign-in? continue from the right step */
  SIS.getStudentAccess().then(function (a) {
    if (a.ok || a.reason === "verify" || a.reason === "enroll") route(a);
  }).catch(function () {});

  /* ---------- step 1: ID number + password ---------- */
  async function login() {
    if (busy) return;
    var id = $("studentId").value.trim();
    var pw = $("password").value;
    if (!id || !pw) { message("Please enter your ID number and password.", false); return; }

    busy = true; $("loginButton").disabled = true;
    try {
      SIS.setRemember($("rememberMe").checked);

      /* 1. Turn the ID number into the account email */
      var look = await sb.rpc("login_email", { p_student_no: id });
      if (look.error) throw look.error;
      if (!look.data) { message("Incorrect ID number or password.", false); return; }

      /* 2. The server checks the password */
      var res = await sb.auth.signInWithPassword({ email: look.data, password: pw });
      if (res.error) {
        if (/not confirmed/i.test(res.error.message)) message("Please verify your email first. Check your inbox for the confirmation link.", false);
        else if (/failed to fetch|network/i.test(res.error.message)) message(SIS.errText(res.error), false);
        else message("Incorrect ID number or password.", false);
        return;
      }

      /* 3. Approved? Then ask for the code (or set up the authenticator the first time) */
      await route(await SIS.getStudentAccess());
    } catch (err) {
      message(SIS.errText(err, "Could not log in. Please try again."), false);
    } finally {
      busy = false; $("loginButton").disabled = false;
    }
  }

  $("loginButton").addEventListener("click", login);
  ["studentId", "password"].forEach(function (id) {
    $(id).addEventListener("keydown", function (e) { if (e.key === "Enter") login(); });
  });
})();
