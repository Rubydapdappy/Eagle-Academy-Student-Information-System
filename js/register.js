/* ===== Show/hide password eye buttons (work even before the database is configured) ===== */
(function () {
  "use strict";
  document.querySelectorAll(".password-toggle[data-target]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var input = document.getElementById(btn.getAttribute("data-target"));
      if (!input) return;
      var reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      var what = btn.getAttribute("data-target") === "confirmPassword" ? "confirm password" : "password";
      btn.setAttribute("aria-label", (reveal ? "Hide " : "Show ") + what);
      btn.style.opacity = reveal ? "1" : "";
    });
  });
})();

/* ===== REGISTRATION PAGE (register.html) =====
   Creates the account on the server. The student must (1) confirm their email and
   (2) be approved by an admin before they can log in. */
(function () {
  "use strict";
  var LOGIN_PAGE = "index.html";
  var LIVE_SITE = "https://rubydapdappy.github.io/Eagle-Academy-Student-Information-System/";
  var ID_ERROR = "ID number must contain numbers only.";

  var form = document.getElementById("studentRegisterForm");
  if (!form || !window.SIS || !SIS.configured) return;
  var sb = SIS_DB;

  function $(id) { return document.getElementById(id); }
  function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function message(text, ok) {
    var m = $("registerMessage");
    m.textContent = text;
    m.style.color = ok ? "#1f7a45" : "#b3261e";
  }

  /* Warn right away when something other than a number is typed in the ID field */
  $("registerStudentId").addEventListener("input", function () {
    if (/\D/.test(this.value)) {
      message(ID_ERROR, false);
    } else if ($("registerMessage").textContent === ID_ERROR) {
      message("", true);
    }
  });

  var busy = false;
  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    if (busy) return;

    var name = clean($("registerFullname").value);
    var id = $("registerStudentId").value.trim();
    var email = $("registerEmail").value.trim();
    var pw = $("registerPassword").value;
    var confirm = $("confirmPassword").value;

    if (!name || !id || !email || !pw || !confirm) { message("Please fill in all fields.", false); return; }
    if (name.split(" ").length < 2) { message("Please enter your first and last name.", false); return; }
    if (!/^\d+$/.test(id)) { message(ID_ERROR, false); return; }
    if (id.length < 4 || id.length > 20) { message("ID number must be 4 to 20 digits.", false); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { message("Enter a valid email address.", false); return; }
    if (pw.length < 8) { message("Password must be at least 8 characters.", false); return; }
    if (pw !== confirm) { message("Passwords do not match.", false); return; }

    busy = true;
    var btn = form.querySelector("button[type=submit]");
    if (btn) btn.disabled = true;

    try {
      /* 1. Ask the database whether the ID number or email is really taken,
            so the message names the real problem (needs supabase/fix-registration.sql). */
      try {
        var chk = await sb.rpc("registration_conflict", { p_student_no: id, p_email: email });
        if (!chk.error && chk.data === "id") { message("That ID number is already registered.", false); return; }
        if (!chk.error && chk.data === "email") { message("That email address is already registered.", false); return; }
      } catch (ignore) { /* check not installed yet: fall through to sign-up */ }

      /* 2. Create the account */
      var res = await sb.auth.signUp({
        email: email,
        password: pw,
        options: {
          data: { student_no: id, name: name },
          emailRedirectTo: LIVE_SITE + "index.html"
        }
      });

      if (res.error) {
        var em = res.error.message || "";
        var code = res.error.code || "";
        var status = res.error.status;

        if (/failed to fetch|network/i.test(em)) {
          message(SIS.errText(res.error), false);
        } else if (code === "over_email_send_rate_limit" || status === 429 || /rate limit|too many|security purposes/i.test(em)) {
          message("Too many sign-up emails were sent. Please wait a few minutes (or an hour) and try again.", false);
        } else if (code === "user_already_exists" || /already (registered|been registered)/i.test(em)) {
          message("That email address is already registered.", false);
        } else if (/weak_password|password/i.test(code + " " + em)) {
          message(em, false);
        } else if (/email.*(invalid|address)|validate/i.test(code + " " + em)) {
          message("Enter a valid email address.", false);
        } else if (/ID number is already registered/i.test(em)) {
          message("That ID number is already registered.", false);
        } else {
          console.error("Sign-up error:", res.error);
          message("Could not create account: " + (em || "unknown error"), false);
        }
        return;
      }

      /* Supabase hides existing confirmed emails: it "succeeds" but returns no identities. */
      if (res.data && res.data.user && Array.isArray(res.data.user.identities) && res.data.user.identities.length === 0) {
        message("That email address is already registered.", false);
        return;
      }

      SIS.flash("Account created. You can log in once the school approves your registration.");
      message("Account created! Redirecting...", true);
      setTimeout(function () { window.location.replace(LOGIN_PAGE); }, 2500);

    } catch (err) {
      message(SIS.errText(err), false);
    } finally {
      busy = false;
      if (btn) btn.disabled = false;
    }
  });
})();
