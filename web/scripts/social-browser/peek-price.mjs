/**
 * Dip Bilet sosyal ajanı — Trip.com ve Kiwi.com sayfasını görünmez tarayıcıyla açıp
 * verilen gidiş-dönüş tarihlerinin fiyatını okur. Çıktı: tek satır JSON.
 * node peek-price.mjs SAW PRG 2027-01-15 2027-01-20 [ist] [prg]
 */
import { chromium } from "playwright";

const [origin, dest, out, ret, tripFrom, tripTo] = process.argv.slice(2);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const d = (iso) => ({ day: Number(iso.slice(8, 10)), mon: MON[Number(iso.slice(5, 7)) - 1] });
const o = d(out), r = d(ret);

const sites = [
  {
    name: "trip",
    url: `https://www.trip.com/flights/showfarefirst?dcity=${(tripFrom || origin).toLowerCase()}&acity=${(tripTo || dest).toLowerCase()}&ddate=${out}&rdate=${ret}&triptype=rt&class=y&quantity=1&curr=USD`,
    // Seçili tarih sekmesi: "Jan 15–Jan 20\nUS$123"
    re: new RegExp(`${o.mon} ${o.day}\\s*[–-]\\s*${r.mon} ${r.day}\\s*\\n\\s*US\\$\\s?([\\d,]+)`),
    fallback: /Cheapest\s*\n\s*US\$\s?([\d,]+)/,
  },
  {
    name: "kiwi",
    url: `https://www.kiwi.com/deep?from=${origin}&to=${dest}&departure=${out}&return=${ret}&currency=usd`,
    // Seçili tarih sekmesi: "15 Jan - 20 Jan\n$128"
    re: new RegExp(`${o.day} ${o.mon}\\s*-\\s*${r.day} ${r.mon}\\s*\\n\\s*\\$\\s?([\\d,]+)`),
    fallback: null,
  },
];

const result = {};
const browser = await chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  for (const s of sites) {
    const ctx = await browser.newContext({
      locale: "en-US",
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
      viewport: { width: 1366, height: 900 },
    });
    const page = await ctx.newPage();
    try {
      await page.goto(s.url, { waitUntil: "domcontentloaded", timeout: 60000 });
      let price = null;
      for (let i = 0; i < 12 && price == null; i++) {
        await page.waitForTimeout(5000);
        const text = await page.evaluate(() => document.body?.innerText ?? "");
        const m = text.match(s.re) ?? (i >= 6 && s.fallback ? text.match(s.fallback) : null);
        if (m) price = Number(m[1].replace(/,/g, ""));
      }
      result[s.name] = price;
    } catch (e) {
      result[s.name] = null;
      result[`${s.name}Error`] = String(e.message).slice(0, 120);
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify(result));
