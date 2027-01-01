// Makes the picture of the ending card from the night view of the hotel on the
// opening and loading cards, assets-src/images/hotel.png. Run `node cards.mjs`,
// then `pnpm optimize hotel.png hotel-frosted.png`. The cards themselves are HTML
// (index.html, src/styles.css).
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
