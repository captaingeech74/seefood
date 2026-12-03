"""Isolated browser QA. No public menu/photo writes; only browser preview state.

Run with crawler/.venv/bin/python3 scripts/qa-owner-preview.py [base_url]
"""
import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3010"
out = Path("logs/owner-preview-qa")
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    for width, height, label in [(390, 844, "phone"), (1440, 1000, "desktop")]:
        context = browser.new_context(viewport={"width": width, "height": height}, is_mobile=label == "phone", has_touch=label == "phone")
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base + "/r/lrays-kitchen-temecula")
        page.get_by_role("button", name="Show restaurant details", exact=True).click()
        page.get_by_role("button", name="Own this restaurant?", exact=True).click()
        page.get_by_role("button", name="Edit menu", exact=True).click()
        editor = page.get_by_role("dialog", name="Your visual menu")
        expect(editor.locator("article").first).to_be_visible()
        first_title = editor.locator("article").first.locator("p").first.inner_text()
        editor.get_by_role("button", name="Edit description", exact=True).first.click()
        editor.get_by_label("Dish description", exact=True).fill("QA owner description — device-only preview.")
        editor.get_by_role("button", name="Use description", exact=True).click()
        editor.get_by_role("button", name="Rearrange", exact=True).click()
        second_title = editor.locator("article").nth(1).locator("p").first.inner_text()
        editor.get_by_role("button", name=f"Move {second_title} earlier", exact=True).click()
        expect(editor.locator("article").first.locator("p").first).to_have_text(second_title)
        # Exercise the real drag sensor, including touch on phone.
        source = editor.get_by_role("button", name=f"Drag {second_title} to reorder", exact=True).bounding_box()
        target = editor.get_by_role("button", name=f"Drag {first_title} to reorder", exact=True).bounding_box()
        x, y = source["x"] + source["width"] / 2, source["y"] + source["height"] / 2
        tx, ty = target["x"] + target["width"] / 2, target["y"] + target["height"] / 2
        if label == "phone":
            cdp = context.new_cdp_session(page)
            cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
            for step in range(1, 11):
                cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x + (tx-x)*step/10, "y": y + (ty-y)*step/10}]})
                page.wait_for_timeout(30)
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            cdp.detach()
        else:
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(tx, ty, steps=15)
            page.mouse.up()
        expect(editor.locator("article").nth(1).locator("p").first).to_have_text(second_title)
        page.wait_for_timeout(150)  # Let dnd-kit's post-drop ghost-click guard release.
        editor.get_by_role("button", name=f"Move {second_title} earlier", exact=True).click()
        # Keyboard drag handle remains reachable and can cancel without closing editor.
        expect(editor.locator("article").first.locator("p").first).to_have_text(second_title)
        handle = editor.get_by_role("button", name=f"Drag {second_title} to reorder", exact=True)
        handle.focus()
        page.keyboard.press("Space")
        page.keyboard.press("Escape")
        expect(editor).to_be_visible()
        expect(editor.locator("article").first.locator("p").first).to_have_text(second_title)
        page.wait_for_function("Array.from(document.querySelectorAll('[role=dialog] article img')).slice(0,2).every(i=>i.complete&&i.naturalWidth>0)")
        page.screenshot(path=str(out / f"{label}-reorder.png"))
        editor.get_by_role("button", name="Done arranging", exact=True).click()
        # Hide whole dish sets, then restore through the hidden collection.
        editor.get_by_role("button", name="Hide", exact=True).first.click()
        editor.get_by_role("button", name="Hidden (1)", exact=True).click()
        expect(editor.locator("article")).to_have_count(1)
        editor.get_by_role("button", name="Show", exact=True).click()
        editor.get_by_role("button", name="Visible dishes", exact=True).click()
        expect(editor.locator("article").first.locator("p").first).to_have_text(second_title)
        # Destructive action cannot proceed until typed confirmation; cancel it.
        editor.get_by_role("button", name="Delete…", exact=True).last.click()
        expect(editor.get_by_role("button", name="Delete permanently", exact=True)).to_be_disabled()
        editor.get_by_label("Type DELETE to confirm", exact=True).fill("DELETE")
        expect(editor.get_by_role("button", name="Delete permanently", exact=True)).to_be_enabled()
        editor.get_by_role("button", name="Delete permanently", exact=True).click()
        editor.get_by_role("checkbox", name="Large first photo").uncheck()
        editor.get_by_role("button", name="Save preview", exact=True).click()
        expect(editor).not_to_be_visible()
        page.reload()
        expect(page.get_by_role("button", name="Edit menu", exact=True)).to_be_visible()
        page.get_by_role("button", name="Edit menu", exact=True).click()
        editor = page.get_by_role("dialog", name="Your visual menu")
        expect(editor.get_by_role("checkbox", name="Large first photo")).not_to_be_checked()
        expect(editor.locator("article").first.locator("p").first).to_have_text(second_title)
        state = page.evaluate("JSON.parse(localStorage.getItem('seefood-owner-preview-v1'))")
        assert len(state["deleted"]) == 1 and not state["hidden"]
        assert "QA owner description — device-only preview." in state["descriptions"].values()
        editor.get_by_role("button", name="Close owner editor", exact=True).click()
        # Saved description reaches the diner detail view, not just the editor.
        page.get_by_role("button", name=f"View {first_title}", exact=True).first.click()
        page.get_by_role("button", name="Toggle dish detail", exact=True).click()
        expect(page.get_by_role("button", name="Lower dish details", exact=True)).to_contain_text("QA owner description — device-only preview.")
        page.get_by_role("button", name="Add a Photo", exact=True).click()
        expect(page.get_by_role("button", name="Take Photo", exact=True)).to_be_enabled()
        expect(page.get_by_role("button", name="Choose from Library", exact=True)).to_be_enabled()
        expect(page.locator("#photo-attestation")).to_contain_text("* By sharing a photo")
        assert page.locator('input[type="checkbox"]').count() == 0
        page.get_by_role("button", name="Cancel", exact=True).click()
        page.get_by_role("button", name="Close", exact=True).click()
        page.get_by_role("button", name="Show restaurant details", exact=True).click()
        page.get_by_role("button", name="Owner preview: on · Turn off", exact=True).click()
        expect(page.get_by_role("button", name="Edit menu", exact=True)).not_to_be_visible()
        # A different restaurant keeps the normal claim flow even with preview enabled locally.
        page.evaluate("localStorage.setItem('seefood-owner-preview-v1', JSON.stringify({version:1, enabled:true}))")
        page.goto(base + "/r/rainbow-oaks-restaurant-fallbrook")
        page.get_by_role("button", name="Show restaurant details", exact=True).click()
        page.get_by_role("button", name="Own this restaurant?", exact=True).click()
        expect(page.get_by_text("Paid owner preview", exact=True)).not_to_be_visible()
        expect(page.get_by_role("button", name="Edit menu", exact=True)).not_to_be_visible()
        assert not errors, errors
        print(json.dumps({"viewport": label, "result": "passed", "page_errors": errors, "base": base}))
        context.close()
    browser.close()
