/* ===== SIS SESSION (student pages) =====
   Put in the <head> of every student page EXCEPT index.html, right after sis-core.js.
   1. Sends visitors who are not logged in (or not approved) back to the login page.
   2. Loads the student's data from the database into window.SIS_USER.
   3. Fills in the student's name wherever the page shows it.
   4. Runs the page's own script (the one marked class="sis-page") once the data is ready. */
(function () {
  "use strict";
  var LOGIN_PAGE = "index.html";
  var html = document.documentElement;

  if (!window.SIS || !SIS.configured) { return; }   /* sis-core.js shows the "not connected" banner */

  window.SIS_USER = {};
  html.style.visibility = "hidden";

  function go() { window.location.replace(LOGIN_PAGE); }
  function domReady(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn); else fn();
  }

  /* Log out: end the server session first, then go to the login page */
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("#logoutConfirm")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      SIS.signOut().then(go, go);
    }
  }, true);

  /* Logged out in another tab, or the session expired */
  SIS_DB.auth.onAuthStateChange(function (evt) { if (evt === "SIGNED_OUT") go(); });

  /* Back button after logging out must not show a cached page */
  window.addEventListener("pageshow", function (e) { if (e.persisted) window.location.reload(); });

  function applyUser() {
    var u = window.SIS_USER;
    document.querySelectorAll(".header-user strong, .user-name").forEach(function (el) { el.textContent = u.name; });
    /* Any element can opt in: <span data-user="program"></span> */
    document.querySelectorAll("[data-user]").forEach(function (el) {
      var v = u[el.getAttribute("data-user")];
      if (v !== undefined && v !== null) el.textContent = v;
    });
    var welcome = document.querySelector(".welcome h1");
    if (welcome) welcome.textContent = "Welcome Back, " + u.firstName + "!";
  }

  /* Announcements posted by the admin replace the two default ones on the dashboard */
  function applyAnnouncements() {
    var box = document.getElementById("announcementList");
    if (!box) return Promise.resolve();
    return SIS.getAnnouncements().then(function (list) {
      if (!list.length) return;
      box.innerHTML = "";
      list.forEach(function (a) {
        var item = document.createElement("article"); item.className = "announcement";
        var h = document.createElement("h3"); h.textContent = a.title;
        var p = document.createElement("p"); p.textContent = a.body;
        var m = document.createElement("div"); m.className = "meta";
        m.textContent = a.label + (a.event_date ? " \u00B7 Event Date: " + SIS.fmtDate(a.event_date) : "");
        item.appendChild(h); item.appendChild(p); item.appendChild(m);
        box.appendChild(item);
      });
    }).catch(function () { /* keep the default announcements */ });
  }

  /* The page's own script is stored as <script type="text/plain" class="sis-page">
     so it only runs after the data has arrived. */
  function runPageScripts() {
    var list = document.querySelectorAll('script[type="text/plain"].sis-page');
    for (var i = 0; i < list.length; i++) {
      var s = document.createElement("script");
      s.text = list[i].text;
      list[i].parentNode.replaceChild(s, list[i]);
    }
  }

  SIS.loadStudentUser().then(function (res) {
    if (!res.user) {
      /* password done but the 6-digit code is not: the login page continues from the right step */
      if (res.reason === "verify" || res.reason === "enroll") { go(); return; }
      var msg = SIS.accessMessage(res.reason);
      if (msg) SIS.flash(msg);
      return SIS.signOut().then(go, go);
    }
    window.SIS_USER = res.user;
    return new Promise(function (resolve) { domReady(resolve); }).then(function () {
      applyUser();
      return applyAnnouncements();
    }).then(function () {
      runPageScripts();
      html.style.visibility = "";
    });
  }).catch(function (err) {
    domReady(function () {
      html.style.visibility = "";
      document.body.innerHTML = '<p style="font:14px Arial;padding:40px;text-align:center;color:#b3261e">' +
        'Could not load your information. ' + String(SIS.errText(err)).replace(/</g, "&lt;") +
        ' Please refresh the page.</p>';
    });
  });
})();
