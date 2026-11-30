/* =====================================================================
   FORM VALIDATION: every login and registration form
   Load this LAST on each page (after the page's other scripts) with css/validation.css.

   What it does
   - Checks each field while the person types, when they leave it, and when they submit.
   - Shows a clear message under the field and a red outline.
   - BLOCKS the form (login, register, save, reset...) until every field is valid.
   - Stops obviously wrong characters from being typed (for example, letters in an ID number
     are allowed but spaces and symbols are not; digits are not allowed in names).

   It works in front of your existing scripts, so they keep working and act as a second check.
   IMPORTANT: browser checks are for helping people. They can be bypassed, so real security
   still needs the server/database rules (the Supabase version already has them).
   ===================================================================== */
(function () {
  "use strict";
  var root = typeof window !== "undefined" ? window : globalThis;

  /* ---------------------------------------------------------------
     RULES: each returns "" when the value is fine, or a message
     --------------------------------------------------------------- */
  function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }

  var RULES = {
    name: function (v) {
      v = clean(v);
      if (!v) return "Enter your full name.";
      if (/\d/.test(v)) return "A name cannot contain numbers.";
      if (!/^[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F.'\u2019\- ]*$/.test(v)) return "A name can only have letters, spaces, periods, apostrophes and hyphens.";
      var words = v.split(" ").filter(function (w) { return /[A-Za-z\u00C0-\u024F]/.test(w); });
      if (words.length < 2) return "Enter your first and last name.";
      if (v.length > 80) return "That name is too long (80 characters maximum).";
      return "";
    },

    id: function (v) {
      v = String(v || "").trim();
      if (!v) return "Enter your ID number.";
      if (/\s/.test(v)) return "An ID number cannot contain spaces.";
      if (!/^[A-Za-z0-9-]+$/.test(v)) return "An ID number can only have letters, numbers and hyphens.";
      if (v.length < 4) return "An ID number must be at least 4 characters.";
      if (v.length > 20) return "An ID number can be at most 20 characters.";
      return "";
    },

    email: function (v) {
      v = String(v || "").trim();
      if (!v) return "Enter your email address.";
      if (/\s/.test(v)) return "An email address cannot contain spaces.";
      var at = v.indexOf("@");
      if (at === -1) return "An email address must contain an @ symbol (example: name@email.com).";
      if (at !== v.lastIndexOf("@")) return "An email address can only contain one @ symbol.";
      var local = v.slice(0, at), domain = v.slice(at + 1);
      if (!local) return "Enter the part before the @ (example: name@email.com).";
      if (!domain) return "Enter the part after the @ (example: name@email.com).";
      if (!/^[A-Za-z0-9._%+\-]+$/.test(local) || /^\.|\.$|\.\./.test(local)) return "The part before the @ has invalid characters.";
      if (domain.indexOf(".") === -1) return "The part after the @ needs a dot (example: email.com).";
      if (!/^[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)+$/.test(domain) || /(^-|-$|\.-|-\.)/.test(domain)) return "Enter a valid domain after the @ (example: email.com).";
      var tld = domain.slice(domain.lastIndexOf(".") + 1);
      if (!/^[A-Za-z]{2,}$/.test(tld)) return "The ending of the email (like .com) must be at least 2 letters.";
      if (v.length > 254) return "That email address is too long.";
      return "";
    },

    contact: function (v, optional) {
      v = String(v || "").trim();
      if (!v) return optional ? "" : "Enter your contact number.";
      if (!/^[0-9+\-\s()]+$/.test(v)) return "A contact number can only have digits, spaces and + - ( ).";
      var digits = v.replace(/\D/g, "").length;
      if (digits < 7 || digits > 15) return "A contact number must have 7 to 15 digits.";
      return "";
    },

    /* a NEW password (registration, reset, change) */
    newpass: function (v) {
      v = String(v || "");
      if (!v) return "Create a password.";
      if (v.length < 8) return "Password must be at least 8 characters.";
      if (v.length > 64) return "Password can be at most 64 characters.";
      if (/\s/.test(v)) return "Password cannot contain spaces.";
      if (!/[A-Za-z]/.test(v)) return "Password needs at least one letter.";
      if (!/\d/.test(v)) return "Password needs at least one number.";
      return "";
    },

    /* 6-digit code from an authenticator app (admin two-step verification) */
    code: function (v) {
      v = String(v || "").trim();
      if (!v) return "Enter the 6-digit code from your authenticator app.";
      if (!/^\d{6}$/.test(v)) return "The code must be exactly 6 digits.";
      return "";
    },

    required: function (v, label) {
      return String(v || "") ? "" : "Enter your " + (label || "password") + ".";
    },

    /* admin login: a username, or an email when the field is an email field */
    username: function (v, isEmail) {
      v = String(v || "").trim();
      if (isEmail) return RULES.email(v);
      if (!v) return "Enter your admin username.";
      if (/\s/.test(v)) return "A username cannot contain spaces.";
      if (!/^[A-Za-z0-9._-]+$/.test(v)) return "A username can only have letters, numbers and . _ -";
      if (v.length < 3) return "A username must be at least 3 characters.";
      if (v.length > 30) return "A username can be at most 30 characters.";
      return "";
    }
  };

  /* characters that are simply not allowed while typing */
  var FILTERS = {
    digits:  { re: /\D/g,                                    msg: "The code can only have digits." },
    id:      { re: /[^A-Za-z0-9-]/g,                        msg: "An ID number can only have letters, numbers and hyphens." },
    email:   { re: /\s/g,                                    msg: "An email address cannot contain spaces." },
    contact: { re: /[^0-9+\-\s()]/g,                         msg: "A contact number can only have digits, spaces and + - ( )." },
    name:    { re: /[0-9_@#$%^&*=+<>\/\\|~`!?;:,"(){}\[\]]/g, msg: "A name cannot contain numbers or symbols." }
  };

  /* ---------------------------------------------------------------
     WHICH FIELD USES WHICH RULE (by element id)
     --------------------------------------------------------------- */
  var MAP = {
    /* student login */
    studentId:          { rule: "id", filter: "id", max: 20 },
    password:           { rule: "required", label: "password" },

    /* student registration */
    registerFullname:   { rule: "name", filter: "name", max: 80 },
    registerStudentId:  { rule: "id", filter: "id", max: 20 },
    registerEmail:      { rule: "email", filter: "email", max: 254 },
    registerPassword:   { rule: "newpass", max: 64, dependents: ["confirmPassword"] },
    confirmPassword:    { rule: "match", of: "registerPassword" },

    /* admin login */
    adminUsername:      { rule: "username", max: 254 },
    adminPassword:      { rule: "required", label: "password" },

    /* forgot / reset password */
    resetEmail:         { rule: "email", filter: "email", max: 254 },
    newPassword:        { rule: "newpass", max: 64, dependents: ["confirmNewPassword"] },
    confirmNewPassword: { rule: "match", of: "newPassword" },

    /* change password (logged-in student) */
    curPw:              { rule: "required", label: "current password", dependents: ["newPw"] },
    newPw:              { rule: "newpass", differFrom: "curPw", max: 64, dependents: ["newPw2"] },
    newPw2:             { rule: "match", of: "newPw" },

    /* profile: edit contact info */
    fEmail:             { rule: "email", filter: "email", max: 254 },
    fContact:           { rule: "contact", filter: "contact", max: 20 },

    /* admin: add / edit student */
    sName:              { rule: "name", filter: "name", max: 80 },
    sId:                { rule: "id", filter: "id", max: 20 },
    sEmail:             { rule: "email", filter: "email", max: 254 },
    sContact:           { rule: "contact", filter: "contact", optional: true, max: 20 },
    sPassword:          { rule: "adminpass", max: 64 },

    /* admin two-step verification */
    adminCode:          { rule: "code", filter: "digits", max: 6 },
    adminEnrollCode:    { rule: "code", filter: "digits", max: 6 },
    secCode:            { rule: "code", filter: "digits", max: 6 },
    secName:            { rule: "name", filter: "name", max: 80 },

    /* student two-step verification */
    studentCode:        { rule: "code", filter: "digits", max: 6 },
    studentEnrollCode:  { rule: "code", filter: "digits", max: 6 },
    stuSecCode:         { rule: "code", filter: "digits", max: 6 }
  };

  /* WHICH BUTTON / FORM SUBMITS WHICH FIELDS */
  var FORMS = [
    { trigger: "loginButton",      fields: ["studentId", "password"] },
    { trigger: "adminLoginButton", fields: ["adminUsername", "adminPassword"] },
    { form: "studentRegisterForm", fields: ["registerFullname", "registerStudentId", "registerEmail", "registerPassword", "confirmPassword"] },
    { trigger: "resetButton",      fields: ["resetEmail"] },
    { trigger: "adminVerifyButton", fields: ["adminCode"] },
    { trigger: "adminEnrollButton", fields: ["adminEnrollCode"] },
    { trigger: "secConfirmButton",  fields: ["secCode"] },
    { trigger: "secNameSave",       fields: ["secName"] },
    { trigger: "studentVerifyButton", fields: ["studentCode"] },
    { trigger: "studentEnrollButton", fields: ["studentEnrollCode"] },
    { trigger: "stuSecConfirm",       fields: ["stuSecCode"] },
    { trigger: "saveNewPassword",  fields: ["newPassword", "confirmNewPassword"] },
    { trigger: "pwSave",           fields: ["curPw", "newPw", "newPw2"] },
    { trigger: "saveBtn",          fields: ["fEmail", "fContact"] },
    { trigger: "saveStudentBtn",   fields: ["sName", "sId", "sEmail", "sContact", "sPassword"] }
  ];

  /* ---------------------------------------------------------------
     CHECKING ONE FIELD
     --------------------------------------------------------------- */
  function check(el) {
    var cfg = MAP[el.id];
    if (!cfg) return "";
    var v = el.value, other;
    switch (cfg.rule) {
      case "name":     return RULES.name(v);
      case "id":       return RULES.id(v);
      case "email":    return RULES.email(v);
      case "contact":  return RULES.contact(v, cfg.optional);
      case "code":     return RULES.code(v);
      case "required": return RULES.required(v, cfg.label);
      case "username": return RULES.username(v, el.type === "email");
      case "newpass": {
        var m = RULES.newpass(v);
        if (m) return m;
        if (cfg.differFrom) {
          other = document.getElementById(cfg.differFrom);
          if (other && other.value && other.value === v) return "The new password must be different from the current one.";
        }
        return "";
      }
      case "match":
        other = document.getElementById(cfg.of);
        if (!v) return "Confirm your password.";
        return other && other.value === v ? "" : "Passwords do not match.";
      case "adminpass": {
        /* admin form: required when ADDING a student; optional when editing (blank keeps the old one) */
        var title = document.getElementById("studentModalTitle");
        var adding = !title || /add/i.test(title.textContent);
        if (!v) return adding ? "Create a password for this student." : "";
        return RULES.newpass(v);
      }
    }
    return "";
  }

  /* ---------------------------------------------------------------
     EXPOSE FOR TESTING, THEN STOP IF THERE IS NO PAGE
     --------------------------------------------------------------- */
  root.SISValidate = { rules: RULES, filters: FILTERS };
  if (typeof document === "undefined") return;

  /* ---------------------------------------------------------------
     SHOWING MESSAGES
     --------------------------------------------------------------- */
  function errEl(el) {
    var id = "sis-err-" + el.id, e = document.getElementById(id);
    if (!e) {
      e = document.createElement("div");
      e.id = id;
      e.className = "sis-error";
      e.setAttribute("role", "alert");
      var anchor = el.closest(".password-wrapper") || el;
      anchor.insertAdjacentElement("afterend", e);
    }
    return e;
  }
  function show(el, msg) {
    var e = errEl(el);
    if (msg) {
      e.textContent = msg;
      e.classList.add("show");
      el.classList.add("sis-invalid");
      el.setAttribute("aria-invalid", "true");
      el.setAttribute("aria-describedby", e.id);
    } else {
      e.textContent = "";
      e.classList.remove("show");
      el.classList.remove("sis-invalid");
      el.removeAttribute("aria-invalid");
    }
  }
  function isField(el) { return el && el.id && MAP[el.id] && /^(INPUT|TEXTAREA)$/.test(el.tagName); }
  function isActive(el) { return !el.disabled && !el.closest("[hidden]") && el.getClientRects().length > 0; }

  var flashTimers = {};
  function flash(el, msg) {          /* a short hint when a typed character is refused */
    show(el, msg);
    clearTimeout(flashTimers[el.id]);
    flashTimers[el.id] = setTimeout(function () { show(el, el.value ? check(el) : ""); }, 1800);
  }

  function applyFilter(el, f) {
    var before = el.value, after = before.replace(f.re, "");
    if (after === before) return false;
    var pos = null;
    try { pos = el.selectionStart; } catch (e) {}
    el.value = after;
    try { if (pos !== null) el.setSelectionRange(pos - (before.length - after.length), pos - (before.length - after.length)); } catch (e) {}
    return true;
  }

  /* ---------------------------------------------------------------
     VALIDATING A WHOLE FORM
     --------------------------------------------------------------- */
  function validateForm(cfg) {
    var bad = [];
    cfg.fields.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el || !isActive(el)) return;
      el.dataset.sisTouched = "1";
      var msg = check(el);
      show(el, msg);
      if (msg) bad.push(el);
    });
    if (bad.length) {
      bad[0].focus();
      bad.forEach(function (el) {
        el.classList.remove("sis-shake");
        void el.offsetWidth;                 /* restart the shake animation */
        el.classList.add("sis-shake");
      });
      return false;
    }
    return true;
  }

  var BY_TRIGGER = {}, BY_FIELD = {}, BY_FORM = {};
  FORMS.forEach(function (cfg) {
    if (cfg.trigger) {
      BY_TRIGGER[cfg.trigger] = cfg;
      cfg.fields.forEach(function (id) { BY_FIELD[id] = cfg; });
    }
    if (cfg.form) BY_FORM[cfg.form] = cfg;
  });

  /* click on a login / save / send button */
  document.addEventListener("click", function (e) {
    var btn = e.target.closest && e.target.closest("button, input[type=submit]");
    if (!btn || !BY_TRIGGER[btn.id]) return;
    if (!validateForm(BY_TRIGGER[btn.id])) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  /* pressing Enter inside one of those forms */
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" || e.isComposing) return;
    var cfg = BY_FIELD[e.target.id];
    if (!cfg) return;
    if (!validateForm(cfg)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  /* a real <form> (registration) */
  document.addEventListener("submit", function (e) {
    var cfg = BY_FORM[e.target.id];
    if (!cfg) return;
    if (!validateForm(cfg)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  /* leaving a field: check it (only if something was typed) */
  document.addEventListener("focusout", function (e) {
    var el = e.target;
    if (!isField(el)) return;
    el.dataset.sisTouched = "1";
    show(el, el.value ? check(el) : "");
  }, true);

  /* typing: refuse bad characters; re-check fields that were already checked */
  document.addEventListener("input", function (e) {
    var el = e.target;
    if (!isField(el)) return;
    var cfg = MAP[el.id], refused = false;
    if (cfg.filter && FILTERS[cfg.filter]) refused = applyFilter(el, FILTERS[cfg.filter]);
    if (refused) { flash(el, FILTERS[cfg.filter].msg); }
    else if (el.dataset.sisTouched || el.classList.contains("sis-invalid")) show(el, check(el));
    (cfg.dependents || []).forEach(function (id) {
      var d = document.getElementById(id);
      if (d && d.dataset.sisTouched) show(d, d.value ? check(d) : "");
    });
  }, true);

  /* ---------------------------------------------------------------
     SET-UP
     --------------------------------------------------------------- */
  function init() {
    /* use our messages instead of the browser's pop-up bubbles */
    document.querySelectorAll("form").forEach(function (f) { f.setAttribute("novalidate", ""); });

    Object.keys(MAP).forEach(function (id) {
      var el = document.getElementById(id);
      if (el && MAP[id].max) el.maxLength = MAP[id].max;
    });

    /* clear old messages whenever a pop-up form (admin add/edit, profile edit) is opened again */
    document.querySelectorAll(".modal").forEach(function (m) {
      new MutationObserver(function () {
        if (!m.classList.contains("show")) return;
        m.querySelectorAll(".sis-error").forEach(function (x) { x.textContent = ""; x.classList.remove("show"); });
        m.querySelectorAll(".sis-invalid").forEach(function (x) { x.classList.remove("sis-invalid"); x.removeAttribute("aria-invalid"); });
        m.querySelectorAll("input").forEach(function (x) { delete x.dataset.sisTouched; });
      }).observe(m, { attributes: true, attributeFilter: ["class"] });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();