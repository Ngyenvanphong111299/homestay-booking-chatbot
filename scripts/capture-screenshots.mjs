import { chromium } from "playwright";
import { mkdirSync } from "fs";

mkdirSync("docs/screenshots", { recursive: true });
mkdirSync("/opt/cursor/artifacts", { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

await page.goto("http://localhost:3000/", { waitUntil: "networkidle" });
await page.screenshot({ path: "docs/screenshots/landing.png", fullPage: true });
await page.screenshot({ path: "/opt/cursor/artifacts/landing.png", fullPage: true });

await page.goto("http://localhost:3000/t/homestay-gio-muoi", {
  waitUntil: "networkidle",
});
await page.fill("input", "Còn phòng đôi từ 9/3 đến 11/3 cho 2 người lớn không?");
await page.click('button[type="submit"]');
await page.waitForTimeout(1500);
await page.screenshot({ path: "docs/screenshots/chat.png", fullPage: true });
await page.screenshot({ path: "/opt/cursor/artifacts/chat.png", fullPage: true });

await page.fill("input", "Đặt phòng đôi 15/3 đến 17/3 cho 2 người");
await page.click('button[type="submit"]');
await page.waitForTimeout(1200);
await page.fill("input", "Tên tôi là Nguyễn Demo, 0912000111");
await page.click('button[type="submit"]');
await page.waitForTimeout(1500);

await page.goto("http://localhost:3000/admin/homestay-gio-muoi", {
  waitUntil: "networkidle",
});
await page.waitForTimeout(800);
await page.getByRole("button", { name: /Zalo mock/i }).click();
await page.waitForTimeout(500);
await page.screenshot({
  path: "docs/screenshots/admin-zalo.png",
  fullPage: true,
});
await page.screenshot({
  path: "/opt/cursor/artifacts/admin-zalo.png",
  fullPage: true,
});

await browser.close();
console.log("screenshots saved");
