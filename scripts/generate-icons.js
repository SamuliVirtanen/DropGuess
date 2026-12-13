import sharp from "sharp";
import { resolve } from "node:path";

const SOURCE_SVG = resolve("public/icon-maskable.svg");
const PUBLIC_DIR = resolve("public");

const TARGETS = [
    { name: "icon-192.png", size: 192 },
    { name: "icon-512.png", size: 512 },
    { name: "icon-maskable-512.png", size: 512 },
    { name: "apple-touch-icon.png", size: 180 },
];

async function generateIcons() {
    for (const { name, size } of TARGETS) {
        await sharp(SOURCE_SVG, { density: 300 })
            .resize(size, size)
            .png()
            .toFile(resolve(PUBLIC_DIR, name));

        console.log(`Generated public/${name} (${size}x${size})`);
    }
}

generateIcons().catch((err) => {
    console.error("Failed to generate icons:", err);
    process.exit(1);
});