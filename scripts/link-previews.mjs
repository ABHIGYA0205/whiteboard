// Draws the pictures that chat apps show for a link. Run after a design change: node scripts/link-previews.mjs
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";

const app = (path) => fileURLToPath(new URL(`../client/app/${path}`, import.meta.url));

// Keep it in step with client/public/icon.svg.
const logo = (size, tile, mark) => `<svg viewBox="0 0 64 64" width="${size}" height="${size}">
  <rect width="64" height="64" rx="17" fill="${tile}"/>
  <path d="M40.2 19.8A16.5 16.5 0 1 0 31.4 47.7" fill="none" stroke="${mark}" stroke-width="8.4" stroke-linecap="round"/>
  <path d="M34 30.5L54 38.3L45.4 42.6L41.2 51.2Z" fill="#ffd93b" stroke="#ffd93b" stroke-width="4" stroke-linejoin="round"/>
</svg>`;

const cursor = (name, color, x, y, scale = 1) => `<div class="cursor" style="left:${x}px;top:${y}px;scale:${scale};--c:${color}">
  <svg width="44" height="48" viewBox="0 0 18 20"><path d="M1 1L6 19L9.5 12L17 10.5Z" fill="${color}" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>
  <span>${name}</span></div>`;

const note = (color, x, y, turn, lines) => `<div class="note" style="left:${x}px;top:${y}px;rotate:${turn}deg;background:${color}">
  ${lines.map((width) => `<i style="width:${width}%"></i>`).join("")}</div>`;

const ink = (color, d, width = 9) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

const page = ({ background, dots, color, body }) => `<!doctype html><style>
  * { box-sizing: border-box; margin: 0; }
  body { position: relative; width: 1200px; height: 630px; overflow: hidden; color: ${color}; font-family: Inter, sans-serif;
    background: radial-gradient(${dots} 2px, transparent 2.4px) 0 0 / 40px 40px ${background}; }
  .ink { position: absolute; inset: 0; }
  .note { position: absolute; display: grid; align-content: start; gap: 17px; width: 214px; height: 160px; padding: 32px 26px; border-radius: 10px; box-shadow: 0 18px 34px -12px rgb(20 6 70 / .4); }
  .note i { height: 11px; border-radius: 9px; background: rgb(28 16 66 / .42); }
  .cursor { position: absolute; transform-origin: 0 0; }
  .cursor svg { display: block; }
  .cursor span { position: absolute; left: 32px; top: 42px; padding: 7px 17px 9px; border: 3px solid #fff; border-radius: 14px; background: var(--c); color: #fff; font-size: 27px; font-weight: 700; }
  /* Some apps only show the square in the middle, so everything that has to be read is there. */
  main { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; text-align: center; }
  h1 { font-size: 118px; font-weight: 750; line-height: .98; letter-spacing: -.065em; }
  h1 em { color: #ffe14d; font-family: Georgia, Gelasio, serif; font-weight: 400; letter-spacing: -.05em; }
  .brand { display: flex; align-items: center; gap: 18px; font-size: 40px; font-weight: 700; letter-spacing: -.035em; }
</style>${body}`;

const site = page({
  background: "#6431f5", dots: "rgb(255 255 255 / .2)", color: "#fff",
  body: `<svg class="ink" viewBox="0 0 1200 630">
      ${ink("#7ff0b8", "M64 470C104 410 134 520 176 462S250 420 286 474")}
      ${ink("#8fdcff", "M948 122C990 62 1030 74 1052 118S1118 160 1150 92")}
      ${ink("#ff5a36", "M404 474C540 460 676 459 786 468M446 494C570 482 660 482 742 488", 7)}
    </svg>
    ${note("#ffe14d", 62, 92, -7, [78, 54])}${note("#ff9fc6", 930, 380, 6, [82, 60])}
    ${cursor("Maya", "#e5401b", 112, 218)}${cursor("Arjun", "#1c1042", 1018, 506)}
    <main><div class="brand" style="margin-bottom:34px">${logo(66, "#fff", "#6431f5")}Canvas Flow</div>
      <h1 style="font-size:106px">Where ideas<br><em>take shape</em></h1><div style="height:26px"></div></main>`
});

const invite = page({
  background: "#f7f4ff", dots: "#d9cffa", color: "#1c1042",
  body: `<svg class="ink" viewBox="0 0 1200 630">
      ${ink("#6431f5", "M64 104C130 98 210 100 270 102C274 146 272 200 270 240C200 244 126 242 66 240C62 196 62 150 64 104ZM100 208L144 154L180 190L204 168L236 208", 8)}
    </svg>
    ${note("#8fdcff", 48, 414, -5, [80, 52])}${note("#ff9fc6", 934, 72, 6, [76, 58])}${note("#ffe14d", 938, 402, -4, [82, 46])}
    ${cursor("Maya", "#e5401b", 1022, 214)}${cursor("Arjun", "#1c1042", 212, 262)}
    <main><h1>You’re<br>invited</h1>
      <div class="brand" style="margin-top:44px">${logo(66, "#6431f5", "#fff")}Canvas Flow</div></main>
    ${cursor("You", "#6431f5", 800, 318, 1.5)}`
});

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [html, path] of [[site, "opengraph-image.png"], [invite, "board/opengraph-image.png"]]) {
  await tab.setContent(html);
  await tab.evaluate(() => document.fonts.ready);
  // WhatsApp skips pictures that are too heavy.
  const file = await sharp(await tab.screenshot()).png({ palette: true, quality: 95, effort: 10 }).toFile(app(path));
  console.log(path, `${file.width}x${file.height}`, `${Math.round(file.size / 1024)} KB`);
}
await browser.close();
