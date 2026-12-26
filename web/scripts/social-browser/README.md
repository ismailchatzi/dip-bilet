# Sosyal ajan — tarayıcıyla fiyat okuma (yalnız VPS)

Playwright site projesine eklenmez (Netlify kurulumu şişmesin). VPS'te ayrı klasör:

```
mkdir -p /root/browser-test && cd /root/browser-test
npm init -y && npm i playwright
npx playwright install --with-deps chromium
cp /root/dip-bilet/web/scripts/social-browser/peek-price.mjs /root/browser-test/
```

VPS `.env.local`: `SOCIAL_BROWSER_DIR=/root/browser-test`. Klasör yoksa ajan yalnız Aviasales servisine bakar.
Elle deneme: `node /root/browser-test/peek-price.mjs SAW PRG 2027-01-15 2027-01-20 ist prg`
