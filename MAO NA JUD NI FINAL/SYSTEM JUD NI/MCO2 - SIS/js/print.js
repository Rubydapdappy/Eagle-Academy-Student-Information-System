/* ===== PRINT PAGE (print.html) =====
   print.html?type=slip                       -> the logged-in student's grade slip (current term)
   print.html?type=slip&term=<id>             -> a past term
   print.html?type=slip&student=<id>&term=<id> -> an admin printing for a student
   print.html?type=receipt&ref=TXN-00125      -> payment receipt
   The database only returns rows the logged-in person is allowed to see, so a student
   who edits the address bar still cannot see anyone else's slip or receipt. */
(function () {
  "use strict";
  if (!window.SIS || !SIS.configured) return;
  var sb = SIS_DB, fail = SIS.fail;
  function $(id) { return document.getElementById(id); }
  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text !== undefined && text !== null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  var params = new URLSearchParams(window.location.search);
  var type = params.get("type") === "receipt" ? "receipt" : "slip";
  var PASSING = 75;

  var backTo = "dashboard.html";
  $("backBtn").addEventListener("click", function () {
    if (history.length > 1) history.back(); else window.location.href = backTo;
  });
  $("printBtn").addEventListener("click", function () { window.print(); });

  function showError(text) {
    $("out").innerHTML = "";
    $("out").appendChild(el("p", text, "err"));
    $("printBtn").style.display = "none";
  }

  function header(title) {
    var sheet = el("div", null, "sheet");
    var head = el("div", null, "head");
    var img = document.createElement("img");
    img.src = "assets/logo.png"; img.alt = "School logo";
    var fb = el("div", "EA", "fallback");
    img.onerror = function () { img.style.display = "none"; fb.style.display = "flex"; };
    head.appendChild(img); head.appendChild(fb);
    var t = el("div");
    t.appendChild(el("h1", "Eagle Academy"));
    t.appendChild(el("p", "Student Information System \u00B7 Office of the Registrar"));
    head.appendChild(t);
    sheet.appendChild(head);
    sheet.appendChild(el("h2", title));
    return sheet;
  }
  function field(label, value) {
    var d = el("div");
    d.appendChild(el("span", label));
    d.appendChild(el("div", value));
    return d;
  }
  function printedLine() {
    return el("p", "Printed on " + new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) +
      ". This is a computer-generated document from the Student Information System.", "note");
  }

  function finalOf(e) {
    var g = e.grades;
    if (g[0] === null || g[1] === null || g[2] === null) return null;
    return Math.round((g[0] + g[1] + g[2]) / 3 * 100) / 100;
  }
  function f2(n) { return n === null ? "-" : n.toFixed(2); }

  async function run() {
    var s = fail(await sb.auth.getSession()).data.session;
    if (!s) { window.location.replace("index.html"); return; }
    var prof = fail(await sb.from("profiles").select("role").eq("id", s.user.id).maybeSingle()).data;
    var isAdmin = !!(prof && prof.role === "admin");
    backTo = isAdmin ? "admin.html" : "dashboard.html";
    /* admin-only printing */
    if (!isAdmin && type === "slip") { showError("Grade slips are printed by the registrar's office. Please visit the office to request a copy."); return; }

    /* which student? */
    var stu;
    if (isAdmin && params.get("student")) {
      stu = fail(await sb.from("students").select("*").eq("id", params.get("student")).maybeSingle()).data;
    } else if (type === "receipt" && isAdmin) {
      stu = null;   /* found through the payment below */
    } else {
      stu = fail(await sb.from("students").select("*").eq("user_id", s.user.id).maybeSingle()).data;
    }

    if (type === "receipt") return receipt(stu);
    if (!stu) { showError("Student record not found."); return; }
    return slip(stu);
  }

  /* ---------- grade slip ---------- */
  async function slip(stu) {
    var terms = await SIS.getTerms();
    var termId = params.get("term");
    var term = terms.filter(function (t) { return t.id === termId; })[0] || terms.filter(function (t) { return t.is_current; })[0] || terms[0];
    if (!term) { showError("No term found."); return; }

    var pick = $("termPick");
    pick.style.display = "";
    pick.innerHTML = "";
    terms.forEach(function (t) {
      var o = el("option", t.semester + ", " + t.school_year); o.value = t.id; if (t.id === term.id) o.selected = true; pick.appendChild(o);
    });
    pick.onchange = function () {
      var q = new URLSearchParams(window.location.search);
      q.set("term", pick.value); q.set("type", "slip");
      if (params.get("student")) q.set("student", params.get("student"));
      window.location.search = q.toString();
    };

    var rows = fail(await sb.from("enrollments").select("*").eq("student_id", stu.id).eq("term_id", term.id).order("code")).data || [];
    var subs = rows.map(SIS.map.enrollment);

    var sheet = header("Grade Slip");
    var info = el("div", null, "info");
    info.appendChild(field("Student Name", stu.name));
    info.appendChild(field("Student Number", stu.student_no));
    info.appendChild(field("Program", stu.program));
    info.appendChild(field("Year Level", stu.year_level));
    info.appendChild(field("Semester", term.semester));
    info.appendChild(field("School Year", term.school_year));
    sheet.appendChild(info);

    var table = el("table");
    var thead = el("thead"), hr = el("tr");
    [["Code", ""], ["Subject", ""], ["Units", "c"], ["Prelim", "c"], ["Midterm", "c"], ["Finals", "c"], ["Final Grade", "c"], ["Remarks", "c"]].forEach(function (h) {
      hr.appendChild(el("th", h[0], h[1]));
    });
    thead.appendChild(hr); table.appendChild(thead);
    var tb = el("tbody");
    var gradedUnits = 0, weighted = 0;
    subs.forEach(function (e) {
      var fin = finalOf(e);
      if (fin !== null) { gradedUnits += e.units; weighted += fin * e.units; }
      var tr = el("tr");
      tr.appendChild(el("td", e.code));
      tr.appendChild(el("td", e.name));
      tr.appendChild(el("td", e.units, "c"));
      tr.appendChild(el("td", f2(e.grades[0]), "c"));
      tr.appendChild(el("td", f2(e.grades[1]), "c"));
      tr.appendChild(el("td", f2(e.grades[2]), "c"));
      tr.appendChild(el("td", f2(fin), "c"));
      tr.appendChild(el("td", fin === null ? "Pending" : (fin >= PASSING ? "Passed" : "Failed"), "c"));
      tb.appendChild(tr);
    });
    if (!subs.length) {
      var er = el("tr"), ec = el("td", "No subjects for this term."); ec.colSpan = 8; ec.className = "c";
      er.appendChild(ec); tb.appendChild(er);
    }
    table.appendChild(tb);
    sheet.appendChild(table);

    var gwa = gradedUnits ? weighted / gradedUnits : null;
    var totals = el("div", null, "totals");
    var u = el("div"); u.appendChild(document.createTextNode("Total Units: ")); u.appendChild(el("b", subs.reduce(function (t, e) { return t + e.units; }, 0)));
    var g = el("div"); g.appendChild(document.createTextNode("General Weighted Average: ")); g.appendChild(el("b", gwa === null ? "-" : gwa.toFixed(2)));
    totals.appendChild(u); totals.appendChild(g);
    sheet.appendChild(totals);

    var note = el("p", "Grading scale: 75 to 100. The passing grade is 75. Final grade is the average of Prelim, Midterm and Finals. Subjects without all three grades are shown as Pending.", "note");
    sheet.appendChild(note);
    sheet.appendChild(el("div", null, "sign")).appendChild(el("div", "Registrar"));
    sheet.appendChild(printedLine());

    $("out").innerHTML = ""; $("out").appendChild(sheet);
    document.title = "Grade Slip - " + stu.name;
  }

  /* ---------- receipt ---------- */
  async function receipt(stu) {
    var ref = params.get("ref");
    if (!ref) { showError("No receipt was selected."); return; }
    var pay = fail(await sb.from("payments").select("*").eq("reference", ref).maybeSingle()).data;
    if (!pay) { showError("Receipt not found."); return; }
    if (!stu || stu.id !== pay.student_id) {
      stu = fail(await sb.from("students").select("*").eq("id", pay.student_id).maybeSingle()).data;
    }
    if (!stu) { showError("Student record not found."); return; }

    var r = await Promise.all([
      sb.from("terms").select("*").eq("id", pay.term_id).maybeSingle(),
      sb.from("tuition_accounts").select("total").eq("student_id", pay.student_id).eq("term_id", pay.term_id).maybeSingle(),
      sb.from("payments").select("amount,paid_on,created_at").eq("student_id", pay.student_id).eq("term_id", pay.term_id)
    ]);
    r.forEach(fail);
    var term = r[0].data, total = r[1].data ? Number(r[1].data.total) : 0;
    var paidToDate = (r[2].data || []).reduce(function (t, p) { return t + Number(p.amount); }, 0);

    var sheet = header("Official Payment Receipt");
    var info = el("div", null, "info");
    info.appendChild(field("Receipt / Reference No.", pay.reference));
    info.appendChild(field("Date Paid", SIS.fmtDate(pay.paid_on)));
    info.appendChild(field("Student Name", stu.name));
    info.appendChild(field("Student Number", stu.student_no));
    info.appendChild(field("Description", pay.description));
    info.appendChild(field("Term", term ? term.semester + ", " + term.school_year : ""));
    sheet.appendChild(info);

    var box = el("div", null, "amount-box");
    box.appendChild(el("span", "Amount Received"));
    box.appendChild(el("strong", SIS.peso(pay.amount)));
    sheet.appendChild(box);

    var table = el("table");
    var tb = el("tbody");
    [["Total tuition for the term", SIS.peso(total)], ["Total paid to date", SIS.peso(paidToDate)], ["Remaining balance", SIS.peso(Math.max(total - paidToDate, 0))]].forEach(function (row) {
      var tr = el("tr"); tr.appendChild(el("td", row[0])); tr.appendChild(el("td", row[1], "r")); tb.appendChild(tr);
    });
    table.appendChild(tb); sheet.appendChild(table);

    sheet.appendChild(el("div", null, "sign")).appendChild(el("div", "Cashier / Authorized Signature"));
    sheet.appendChild(printedLine());

    $("out").innerHTML = ""; $("out").appendChild(sheet);
    document.title = "Receipt " + pay.reference;
  }

  run().catch(function (e) { showError(SIS.errText(e, "Could not load this page.")); });
})();
