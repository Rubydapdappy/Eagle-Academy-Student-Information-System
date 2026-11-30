"""
Makes printing of official documents ADMIN-ONLY.

  py admin_only_print.py            -> grade slips can be printed only by the admin
  py admin_only_print.py receipts   -> grade slips AND payment receipts are admin-only

HOW TO RUN (Windows):
  1. Put this file in your project folder, next to index.html.
  2. Open that folder, click the address bar, type  cmd  and press Enter.
  3. Type the command above and press Enter.
  4. Refresh your browser with Ctrl + Shift + R.

What it does
  - Removes the "Print Grade Slip" button from the student Grades page
    (and, with "receipts", the "Print Receipt" link from the student Tuition page).
  - Changes js/print.js so a student who types the print address by hand is refused.
    (Hiding a button alone would not stop that.)
  - The admin's print buttons (Admin > Grades and Admin > Tuition) keep working.

It copies every file it changes into "backup-before-admin-only-print" first,
and it is safe to run twice.
"""
import os
import re
import shutil
import sys

BACKUP = "backup-before-admin-only-print"
WITH_RECEIPTS = len(sys.argv) > 1 and sys.argv[1].lower().startswith("receipt")
changed = {}


def read(p):
    with open(p, "r", encoding="utf-8", newline="") as f:
        return f.read()


def write(p, t):
    with open(p, "w", encoding="utf-8", newline="") as f:
        f.write(t)


def backup(p):
    dest = os.path.join(BACKUP, p)
    if not os.path.exists(dest):
        os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
        shutil.copy2(p, dest)


def save(p, old, new, what):
    if new != old:
        backup(p)
        write(p, new)
        changed.setdefault(p, []).append(what)


def patch_grades():
    p = "grades.html"
    if not os.path.exists(p):
        return
    s = read(p)
    # the whole <a ...>Print Grade Slip</a> link, and the line break before it
    new = re.sub(r"[ \t]*<a [^>]*href=\"print\.html\?type=slip\"[^>]*>\s*Print Grade Slip\s*</a>[ \t]*\r?\n?", "", s)
    save(p, s, new, "removed the Print Grade Slip button")


def patch_tuition():
    p = "tuition.html"
    if not WITH_RECEIPTS or not os.path.exists(p):
        return
    s = read(p)
    new = re.sub(r"[ \t]*<p>\s*<a id=\"rPrint\"[^>]*>\s*Print Receipt\s*</a>\s*</p>[ \t]*\r?\n?", "", s)
    new = re.sub(r"[ \t]*document\.getElementById\(\"rPrint\"\)\.href\s*=[^\n]*\r?\n", "", new)
    save(p, s, new, "removed the Print Receipt link")


def patch_print_js():
    p = os.path.join("js", "print.js")
    if not os.path.exists(p):
        return
    s = read(p)
    nl = "\r\n" if "\r\n" in s else "\n"
    marker = "/* admin-only printing */"
    s0 = s
    if marker not in s:
        anchor = re.search(r'^([ \t]*)backTo = isAdmin \? [^\n]*\n', s, re.M)
        if not anchor:
            print("I could not find the right place in js/print.js. Nothing was changed there.")
            return
        ind = anchor.group(1)
        block = (ind + marker + nl +
                 ind + 'if (!isAdmin && type === "slip") { showError("Grade slips are printed by the registrar\'s office. Please visit the office to request a copy."); return; }' + nl)
        if WITH_RECEIPTS:
            block += ind + 'if (!isAdmin && type === "receipt") { showError("Receipts are printed by the cashier\'s office. Please visit the office to request a copy."); return; }' + nl
        s = s[:anchor.end()] + block + s[anchor.end():]
    elif WITH_RECEIPTS and 'type === "receipt") { showError(' not in s:
        m = re.search(r'^([ \t]*)if \(!isAdmin && type === "slip"\)[^\n]*\n', s, re.M)
        if m:
            line = m.group(1) + 'if (!isAdmin && type === "receipt") { showError("Receipts are printed by the cashier\'s office. Please visit the office to request a copy."); return; }' + nl
            s = s[:m.end()] + line + s[m.end():]
    save(p, s0, s, "students are refused on the print page")


def main():
    if not os.path.exists("index.html"):
        print("I can't find index.html here. Put this file in your project folder, next to index.html, and run it again.")
        sys.exit(1)
    patch_grades()
    patch_tuition()
    patch_print_js()
    if not changed:
        print("Nothing to change. Printing is already admin-only.")
        return
    print("Printing is now admin-only (%s). Files changed:\n" % ("grade slips and receipts" if WITH_RECEIPTS else "grade slips"))
    for p in sorted(changed):
        print("  %-18s %s" % (p, ", ".join(changed[p])))
    print("\nBackups of the originals are in '%s'." % BACKUP)
    print("Now refresh your browser with Ctrl + Shift + R.")


if __name__ == "__main__":
    main()