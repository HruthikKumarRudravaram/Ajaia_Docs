"""
Browser smoke test for the main user flows (optional; needs `pip install playwright`
and a Chrome/Chromium). Usage: python e2e/smoke.py http://localhost:3001
Screenshots are written to docs/screenshots/.
"""
import sys, re, pathlib
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3001"
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / "docs" / "screenshots"
SHOTS.mkdir(parents=True, exist_ok=True)
errors = []

def new_page(browser):
    ctx = browser.new_context(viewport={"width": 1280, "height": 860})
    page = ctx.new_page()
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.on("pageerror", lambda e: errors.append(str(e)))
    return page

def login(page, name):
    page.goto(BASE + "/login")
    page.get_by_role("button", name=f"Sign in as {name}").click()
    expect(page.get_by_role("tab", name=re.compile("My documents"))).to_be_visible()

def wait_saved(page):
    expect(page.locator(".save-status")).to_have_text("All changes saved", timeout=8000)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome") if pathlib.Path("/usr/bin/google-chrome").exists() else p.chromium.launch()

    # 1. Alice: login, list
    alice = new_page(browser)
    alice.goto(BASE + "/login"); alice.screenshot(path=SHOTS / "01-login.png")
    login(alice, "Alice")
    alice.screenshot(path=SHOTS / "02-doc-list.png")

    # 2. Create + rename + rich text
    alice.get_by_role("button", name=re.compile("New document")).click()
    title = alice.get_by_label("Document title")
    expect(title).to_have_value("Untitled document")
    title.fill("Q1 Launch Plan"); title.press("Enter")
    wait_saved(alice)
    ed = alice.locator(".tiptap")
    ed.click()
    alice.get_by_label("Text style").select_option("h1")
    alice.keyboard.type("Launch plan"); alice.keyboard.press("Enter")
    alice.keyboard.type("This is ")
    alice.keyboard.press("Control+b"); alice.keyboard.type("bold"); alice.keyboard.press("Control+b")
    alice.keyboard.type(", ")
    alice.keyboard.press("Control+i"); alice.keyboard.type("italic"); alice.keyboard.press("Control+i")
    alice.keyboard.type(" and ")
    alice.keyboard.press("Control+u"); alice.keyboard.type("underlined"); alice.keyboard.press("Control+u")
    alice.keyboard.press("Enter")
    alice.get_by_role("button", name="Bulleted list").click()
    alice.keyboard.type("First bullet"); alice.keyboard.press("Enter"); alice.keyboard.type("Second bullet")
    alice.keyboard.press("Enter"); alice.keyboard.press("Enter")
    alice.get_by_role("button", name="Numbered list").click()
    alice.keyboard.type("Step one")
    wait_saved(alice)
    alice.screenshot(path=SHOTS / "03-editor.png")

    # 3. Persistence across reload
    alice.reload()
    expect(alice.get_by_label("Document title")).to_have_value("Q1 Launch Plan")
    html = alice.locator(".tiptap").inner_html()
    for tag in ["<h1>Launch plan</h1>", "<strong>bold</strong>", "<em>italic</em>", "<u>underlined</u>", "<ul>", "<ol>"]:
        assert tag in html, f"missing {tag} after reload: {html}"
    print("persistence after reload: OK")
    doc_url = alice.url

    # 4. Share with Carol as viewer
    alice.get_by_role("button", name="Share").click()
    alice.get_by_label("Email").fill("carol@ajaia.test")
    alice.get_by_label("Access level").select_option("viewer")
    alice.get_by_role("dialog").get_by_role("button", name="Share").click()
    expect(alice.get_by_role("dialog").get_by_text("Carol Reviewer")).to_be_visible()
    alice.get_by_label("Email").fill("nobody@ajaia.test")
    alice.get_by_role("dialog").get_by_role("button", name="Share").click()
    expect(alice.get_by_role("alert")).to_contain_text("No user found")
    alice.get_by_label("Email").fill("")
    alice.screenshot(path=SHOTS / "04-share-dialog.png")
    alice.get_by_role("button", name="Done").click()

    # 5. Import a markdown file
    alice.goto(BASE + "/")
    alice.get_by_test_id("file-input").set_input_files(str(ROOT / "samples" / "meeting-notes.md"))
    expect(alice.get_by_label("Document title")).to_have_value("meeting-notes")
    assert "<h1>" in alice.locator(".tiptap").inner_html()
    alice.goto(BASE + "/")
    alice.get_by_test_id("file-input").set_input_files(str(ROOT / "samples" / "quarterly-ops-review.docx"))
    expect(alice.get_by_label("Document title")).to_have_value("quarterly-ops-review")
    alice.screenshot(path=SHOTS / "05-imported-docx.png")
    print("import md + docx: OK")
    alice.goto(BASE + "/")
    bad = ROOT / "e2e" / "bad.png"; bad.write_bytes(b"\x89PNG fake")
    alice.get_by_test_id("file-input").set_input_files(str(bad))
    expect(alice.get_by_role("alert")).to_contain_text("Unsupported file type")
    bad.unlink()

    # 6. Carol sees it under Shared with me, view-only
    carol = new_page(browser)
    login(carol, "Carol")
    carol.get_by_role("tab", name=re.compile("Shared with me")).click()
    expect(carol.get_by_text("Q1 Launch Plan")).to_be_visible()
    carol.screenshot(path=SHOTS / "06-shared-with-me.png")
    carol.get_by_text("Q1 Launch Plan").click()
    expect(carol.get_by_text("You have view-only access")).to_be_visible()
    assert carol.locator(".tiptap").get_attribute("contenteditable") == "false"
    assert carol.get_by_role("toolbar").count() == 0
    carol.screenshot(path=SHOTS / "07-viewer.png")
    print("viewer access: OK")

    # 7. Live update: Bob edits the shared welcome doc while Alice has it open
    bob = new_page(browser)
    login(bob, "Bob")
    bob.get_by_role("tab", name=re.compile("Shared with me")).click()
    bob.get_by_text("Welcome to Ajaia Docs").click()
    alice.goto(BASE + "/"); alice.get_by_text("Welcome to Ajaia Docs").click()
    expect(alice.locator(".tiptap")).to_contain_text("Welcome")
    bob.locator(".tiptap h1").click(); bob.keyboard.press("End"); bob.keyboard.type(" (edited by Bob)")
    wait_saved(bob)
    expect(alice.get_by_text("Bob Teammate just updated this document")).to_be_visible(timeout=12000)
    expect(alice.locator(".tiptap h1")).to_contain_text("edited by Bob")
    alice.screenshot(path=SHOTS / "08-live-update.png")
    print("live update between users: OK")

    browser.close()

real_errors = [e for e in errors if "401" not in e and "404" not in e and "400" not in e]
print("console errors:", real_errors or "none")
assert not real_errors
print("ALL E2E CHECKS PASSED")
