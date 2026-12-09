"""Regression: ready page data must finish gallery loading before a stale photo request."""
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        for width in (320, 1280):
            context = await browser.new_context(viewport={"width": width, "height": 1800})
            page = await context.new_page()
            async def delay_photos(route):
                await asyncio.sleep(30)
                await route.fulfill(json={"fotos": [], "ficha": []})
            await page.route("**/api/public/fotos?*", delay_photos)
            await page.goto("http://localhost:8080", wait_until="domcontentloaded")
            card = page.get_by_role("button", name="Ver fotos e detalhes:", exact=False).first
            await card.wait_for(timeout=30000)
            await card.click()
            await page.wait_for_url("**/produto/*", timeout=20000)
            await page.wait_for_function("""() => document.querySelector('main')?.innerText.includes('Características do produto') && !document.querySelector('main')?.innerText.includes('Carregando mais detalhes…')""", timeout=25000)
            assert await page.get_by_text("Carregando mais fotos…", exact=True).count() == 0
            await page.get_by_role("button", name="Próxima foto", exact=False).first.click()
            output = Path("/tmp/browser/monitoring")
            output.mkdir(parents=True, exist_ok=True)
            await page.screenshot(path=str(output / f"gallery-{width}.png"))
            print(f"PASS {width}px: ready details finish gallery loading; next photo works at {page.url}")
            await context.close()
        await browser.close()

asyncio.run(main())
