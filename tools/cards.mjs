// Makes the pictures of the opening, loading and ending cards from the night
// view of the hotel, assets-src/images/hotel.png. Run `node cards.mjs`, then
// `pnpm optimize loading.png hotel.png hotel-frosted.png`. The cards themselves
// are HTML (index.html, src/styles.css). Only a headset, which can't show HTML,
// gets the loading card as a picture, so keep the two alike.
import path from "node:path";
import sharp from "sharp";

const IMAGES = path.resolve(import.meta.dirname, "../assets-src/images");
const hotel = path.join(IMAGES, "hotel.png");

// The same view in white-out: dark becomes slate, light becomes ice
const { data, info } = await sharp(hotel)
  .greyscale()
  .blur(0.8)
  .raw()
  .toBuffer({ resolveWithObject: true });
const DARK = [134, 156, 174];
const ICE = [234, 246, 255];
const frosted = Buffer.alloc(info.width * info.height * 3);
for (let i = 0; i < info.width * info.height; i++) {
  const light = Math.min(1, (data[i * info.channels] / 255) ** 0.55 * 1.5);
  for (let k = 0; k < 3; k++) {
    frosted[i * 3 + k] = DARK[k] + (ICE[k] - DARK[k]) * light;
  }
}
await sharp(frosted, { raw: { width: info.width, height: info.height, channels: 3 } })
  .png()
  .toFile(path.join(IMAGES, "hotel-frosted.png"));

// The loading card for headsets. Only the middle is in view, the rest is there
// for looking around.
const SIZE = 2000;
const view = { width: 1000, height: 345, left: 500, top: 560 };
const fade = Buffer.from(`<svg width="${view.width}" height="${view.height}">
  <defs>
    <linearGradient id="x"><stop offset="0" stop-opacity="0"/><stop offset=".22"/>
      <stop offset=".78"/><stop offset="1" stop-opacity="0"/></linearGradient>
    <linearGradient id="y" x2="0" y2="1"><stop offset="0" stop-color="#000"/>
      <stop offset=".25" stop-color="#fff"/><stop offset=".6" stop-color="#fff"/>
      <stop offset="1" stop-color="#000"/></linearGradient>
    <mask id="m"><rect width="100%" height="100%" fill="url(#y)"/></mask>
  </defs>
  <rect width="100%" height="100%" fill="url(#x)" mask="url(#m)"/>
</svg>`);
const picture = await sharp(hotel)
  .resize(view.width, view.height)
  .ensureAlpha()
  .composite([{ input: fade, blend: "dest-in" }])
  .png()
  .toBuffer();
// Each letter is placed by hand, because the second R is mirrored
const CENTRES = [778, 869, 959, 1050, 1142, 1240];
const title = [..."REDRUM"]
  .map((letter, i) => {
    const turn = i === 3 ? " scale(-1 1)" : "";
    return `<text transform="translate(${CENTRES[i] - 14} 1010)${turn}">${letter}</text>`;
  })
  .join("");
const windows = Array.from({ length: 6 }, (_, i) => {
  const x = 913 + i * 30;
  return `<rect x="${x}" y="1128" width="18" height="26" fill="#f0c987" opacity="${i < 3 ? 0.95 : 0.12}"/>
    <path d="M${x + 9} 1128v26M${x} 1139h18" stroke="#03060a" stroke-width="2"/>`;
}).join("");
const card =
  Buffer.from(`<svg width="${SIZE}" height="${SIZE}" font-family="Georgia, serif"
  text-anchor="middle">
  <path d="M690 890h620v350h-620z" fill="#03060a" fill-opacity=".82" stroke="#4d6373"/>
  <path d="M698 898h604v334h-604z" fill="none" stroke="#4d6373" stroke-opacity=".45"/>
  <g fill="#b5141c" font-size="96" font-weight="700">${title}</g>
  <text x="1000" y="1062" fill="#93a9ba" font-size="21" letter-spacing="5">ESCAPE FROM OVERLOOK HOTEL</text>
  <path d="M800 1096h180M1020 1096h180" stroke="#4d6373"/>
  <path d="M1000 1090l6 6-6 6-6-6z" fill="#93a9ba"/>
  ${windows}
  <text x="1000" y="1200" fill="#93a9ba" font-size="20" font-style="italic">Preparing your room</text>
</svg>`);
await sharp({
  create: { width: SIZE, height: SIZE, channels: 3, background: "#03060a" },
})
  .composite([{ input: picture, left: view.left, top: view.top }, { input: card }])
  .png()
  .toFile(path.join(IMAGES, "loading.png"));
