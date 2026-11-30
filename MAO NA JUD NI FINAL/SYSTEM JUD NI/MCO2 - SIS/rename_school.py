"""
Applies the school name "Eagle Academy" across the whole project.

HOW TO RUN (Windows):
  1. Put this file in your project folder, next to index.html.
  2. Open that folder, click the address bar, type  cmd  and press Enter.
  3. Type   py rename_school.py   (or   python rename_school.py ) and press Enter.
  4. Refresh your browser with Ctrl + Shift + R.

It first copies every file it is going to change into a folder called
"backup-before-school-name", so you can undo it by copying those files back.
It is safe to run twice: the second run changes nothing.
"""
import os
import re
import shutil
import sys

SCHOOL = "Eagle Academy"
SYSTEM = "Student Information System"
BACKUP = "backup-before-school-name"

LOGIN_PAGES = ["index.html", "register.html", "admin-login.html",
               "forgot-password.html", "reset-password.html"]

CSS_MARKER = "/* ===== school name (rename_school.py) ===== */"
CSS_BLOCK = CSS_MARKER + """
.login-content h1 .school-name {
  display: block;
  margin-bottom: 6px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 2.5px;
  text-transform: uppercase;
  color: #801728;
}
.login-content h1 { text-wrap: balance; }
.input-group input::placeholder { color: #6b86a0; }
"""

changed_files = {}


def read(path):
    with open(path, "r", encoding="utf-8", newline="") as f:
        return f.read()


def write(path, text):
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)


def record(path, what):
    changed_files.setdefault(path, []).append(what)


def backup(path):
    dest = os.path.join(BACKUP, path)
    if not os.path.exists(dest):
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copy2(path, dest)


def apply(path, text, new_text, what):
    if new_text != text:
        record(path, what)
    return new_text


def process_html(path):
    text = read(path)
    original = text

    # 1. browser tab titles
    text = apply(path, text, re.sub(
        r"(<title>)\s*" + re.escape(SYSTEM) + r"\s*\|\s*([^<]+?)\s*(</title>)",
        r"\1" + SCHOOL + r" | \2\3", text), "tab title")
    text = apply(path, text, re.sub(
        r"(<title>[^<|]+?)\s*\|\s*" + re.escape(SYSTEM) + r"\s*(</title>)",
        r"\1 | " + SCHOOL + r"\2", text), "tab title")

    # 2. header: school name on top, system + portal underneath
    text = apply(path, text, re.sub(
        r'(<div class="brand-title">)\s*' + re.escape(SYSTEM) + r'\s*(</div>\s*<div class="brand-subtitle">)\s*'
        r'(Student Portal|Admin Portal)\s*(</div>)',
        r"\1" + SCHOOL + r"\2" + SYSTEM + r" &middot; \3\4", text), "header")

    # 3. sidebar footer
    text = apply(path, text, re.sub(
        r'(<div class="sidebar-footer">)\s*' + re.escape(SYSTEM) + r"\s*(<br>)",
        r"\1" + SCHOOL + r"\2", text), "sidebar footer")

    # 4. big title on the login-style pages
    if os.path.basename(path) in LOGIN_PAGES:
        def fix_h1(m):
            inner = m.group(1).strip()
            if 'class="school-name"' in inner:
                return m.group(0)
            inner = re.sub(r"^" + re.escape(SCHOOL) + r"\s+", "", inner)
            return '<h1><span class="school-name">' + SCHOOL + "</span>" + inner + "</h1>"
        text = apply(path, text, re.sub(r"<h1>\s*(.*?)\s*</h1>", fix_h1, text, count=1, flags=re.S), "login title")

    if text != original:
        backup(path)
        write(path, text)


def process_print_js(path):
    text = read(path)
    new = text.replace('el("h1", "' + SYSTEM + '")', 'el("h1", "' + SCHOOL + '")')
    new = new.replace('el("p", "Office of the Registrar")',
                      'el("p", "' + SYSTEM + ' \\u00B7 Office of the Registrar")')
    if new != text:
        record(path, "printed slip / receipt header")
        backup(path)
        write(path, new)


def process_css(path):
    text = read(path)
    if CSS_MARKER in text:
        return
    nl = "\r\n" if "\r\n" in text else "\n"
    block = CSS_BLOCK.replace("\r\n", "\n").replace("\n", nl)
    record(path, "added school-name styles")
    backup(path)
    write(path, text.rstrip() + nl + nl + block)


def main():
    if not os.path.exists("index.html"):
        print("I can't find index.html here. Put this file in your project folder, next to index.html, and run it again.")
        sys.exit(1)

    for name in sorted(os.listdir(".")):
        if name.lower().endswith(".html"):
            process_html(name)
    if os.path.exists(os.path.join("js", "print.js")):
        process_print_js(os.path.join("js", "print.js"))
    if os.path.exists(os.path.join("css", "style.css")):
        process_css(os.path.join("css", "style.css"))

    if not changed_files:
        print("Nothing to change. The school name is already applied everywhere.")
        return
    print("School name applied. Files changed:\n")
    for path in sorted(changed_files):
        print("  %-28s %s" % (path, ", ".join(sorted(set(changed_files[path])))))
    print("\nBackups of the original files are in the folder '%s'." % BACKUP)
    print("Now refresh your browser with Ctrl + Shift + R.")


if __name__ == "__main__":
    main()
