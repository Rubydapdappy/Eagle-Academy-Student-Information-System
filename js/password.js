/* ===== FORGOT PASSWORD + RESET PASSWORD pages =====
   forgot-password.html : asks for the email and sends a reset link.
   reset-password.html  : the page the email link opens; sets the new password. */
(function () {
  "use strict";
  if (!window.SIS || !SIS.configured) return;
  var sb = SIS_DB;
  var LIVE_SITE = "https://rubydapdappy.github.io/Eagle-Academy-Student-Information-System/";
  function $(id) { return document.getElementById(id); }
  function message(text, ok) {
    var m = $("resetMessage");
    m.textContent = text;
    m.style.color = ok ? "#1f7a45" : "#b3261e";
  }

  /* ---------- forgot-password.html ---------- */
  if ($("resetButton")) {
    var sending = false;
    var send = async function () {
      if (sending) return;
      var email = $("resetEmail").value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { message("Enter the email address of your account.", false); return; }
      sending = true; $("resetButton").disabled = true;
      try {
        var res = await sb.auth.resetPasswordForEmail(email, {
        redirectTo: "https://rubydapdappy.github.io/Eagle-Academy-Student-Information-System/reset-password.html"
        });
        if (res.error && /failed to fetch|network|rate limit/i.test(res.error.message)) { message(SIS.errText(res.error), false); return; }
        /* Same answer whether or not the email exists, so nobody can probe for accounts */
        message("If that email belongs to an account, a reset link has been sent. Check your inbox.", true);
      } catch (err) {
        message(SIS.errText(err), false);
      } finally {
        sending = false; $("resetButton").disabled = false;
      }
    };
    $("resetButton").addEventListener("click", send);
    $("resetEmail").addEventListener("keydown", function (e) { if (e.key === "Enter") send(); });
  }

  /* ---------- reset-password.html ---------- */
  if ($("saveNewPassword")) {
    if (/error/i.test(window.location.hash)) {
      message("This reset link is invalid or has expired. Please request a new one.", false);
    }
    var saving = false;
var save = async function () {
  if (saving) return;
  var pw = $("newPassword").value, confirm = $("confirmNewPassword").value;
  if (pw.length < 8) { message("Password must be at least 8 characters.", false); return; }
  if (pw !== confirm) { message("Passwords do not match.", false); return; }
  saving = true; $("saveNewPassword").disabled = true;
  try {
    var s = await sb.auth.getSession();
    if (!s.data || !s.data.session) { message("This reset link is invalid or has expired. Please request a new one.", false); return; }

    /* If the account has 2FA, the authenticator code is required first */
    var aal = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal.data && aal.data.nextLevel === "aal2" && aal.data.currentLevel !== "aal2") {
      $("mfaGroup").style.display = "block";
      var code = $("mfaCode").value.trim();
      if (!/^\d{6}$/.test(code)) {
        message("This account uses 2FA. Enter the 6-digit code from your authenticator app, then press Save again.", false);
        $("mfaCode").focus();
        return;
      }
      var fl = await sb.auth.mfa.listFactors();
      var factor = fl.data && fl.data.totp && fl.data.totp[0];
      if (!factor) { message("Could not find your authenticator. Please contact the school.", false); return; }
      var vr = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code });
      if (vr.error) { message("That code is incorrect or has expired. Try the newest code.", false); return; }
    }

    var res = await sb.auth.updateUser({ password: pw });
    if (res.error) { message(SIS.errText(res.error), false); return; }
    await SIS.signOut();
    SIS.flash("Password updated. You can now log in.");
    window.location.replace("index.html");
  } catch (err) {
    message(SIS.errText(err), false);
  } finally {
    saving = false; $("saveNewPassword").disabled = false;
  }
};
    $("saveNewPassword").addEventListener("click", save);
    $("confirmNewPassword").addEventListener("keydown", function (e) { if (e.key === "Enter") save(); });
  }
})();
