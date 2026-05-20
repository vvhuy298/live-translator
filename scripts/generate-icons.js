import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";
import zlib from "zlib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const SOURCE = path.join(ROOT, "build", "icon-source.svg");
const PNG = path.join(ROOT, "build", "icon.png");
const ICONSET = path.join(ROOT, "build", "icon.iconset");
const ICONS = path.join(ROOT, "build", "icons");
const ICNS = path.join(ROOT, "build", "icon.icns");
const ICO = path.join(ROOT, "build", "icon.ico");

if (process.platform !== "darwin") {
  for (const artifact of [PNG, ICNS, ICO]) {
    if (!fs.existsSync(artifact)) {
      console.error(`Missing ${path.relative(ROOT, artifact)}. Regenerate icons on macOS before building on this platform.`);
      process.exit(1);
    }
  }
  console.log("Using existing app icons. Regeneration requires macOS sips/iconutil.");
  process.exit(0);
}

for (const command of ["sips", "iconutil"]) {
  try {
    execFileSync("command", ["-v", command], { stdio: "ignore" });
  } catch {
    console.error(`Missing ${command}. Icon generation requires macOS command line tools.`);
    process.exit(1);
  }
}

if (!fs.existsSync(SOURCE)) {
  console.error(`Missing ${path.relative(ROOT, SOURCE)}`);
  process.exit(1);
}

fs.rmSync(ICONSET, { recursive: true, force: true });
fs.rmSync(ICONS, { recursive: true, force: true });
fs.rmSync(ICNS, { force: true });
fs.rmSync(ICO, { force: true });
fs.mkdirSync(ICONSET, { recursive: true });
fs.mkdirSync(ICONS, { recursive: true });

run("sips", ["-s", "format", "png", SOURCE, "--out", PNG]);
assertTransparentCorners(PNG);

const iconsetFiles = [
  [16, "icon_16x16.png"],
  [32, "icon_16x16@2x.png"],
  [32, "icon_32x32.png"],
  [64, "icon_32x32@2x.png"],
  [128, "icon_128x128.png"],
  [256, "icon_128x128@2x.png"],
  [256, "icon_256x256.png"],
  [512, "icon_256x256@2x.png"],
  [512, "icon_512x512.png"],
  [1024, "icon_512x512@2x.png"],
];

for (const [size, filename] of iconsetFiles) {
  run("sips", ["-z", String(size), String(size), PNG, "--out", path.join(ICONSET, filename)]);
}

for (const size of [16, 32, 48, 64, 128, 256, 512, 1024]) {
  run("sips", ["-z", String(size), String(size), PNG, "--out", path.join(ICONS, `icon_${size}.png`)]);
}

assertTransparentCorners(path.join(ICONSET, "icon_512x512@2x.png"));
assertTransparentCorners(path.join(ICONS, "icon_1024.png"));

run("iconutil", ["-c", "icns", ICONSET, "-o", ICNS]);
writeIco();
fs.rmSync(ICONSET, { recursive: true, force: true });
fs.rmSync(ICONS, { recursive: true, force: true });

console.log("Generated transparent app icons from build/icon-source.svg");

function run(command, args) {
  execFileSync(command, args, { stdio: ["ignore", "ignore", "inherit"] });
}

function assertTransparentCorners(file) {
  const { width, height, pixelAt } = readRgbaPng(file);
  const corners = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];

  for (const [x, y] of corners) {
    const pixel = pixelAt(x, y);
    if (pixel[3] !== 0) {
      throw new Error(`${path.relative(ROOT, file)} corner (${x},${y}) is not transparent: ${pixel.join(",")}`);
    }
  }
}

function readRgbaPng(file) {
  const buffer = fs.readFileSync(file);
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  const chunks = [];

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const bitDepth = data[8];
      colorType = data[9];
      if (bitDepth !== 8 || colorType !== 6) {
        throw new Error(`${path.relative(ROOT, file)} must be 8-bit RGBA PNG.`);
      }
    } else if (type === "IDAT") {
      chunks.push(data);
    } else if (type === "IEND") {
      break;
    }
  }

  const bytesPerPixel = 4;
  const stride = width * bytesPerPixel;
  const raw = zlib.inflateSync(Buffer.concat(chunks));
  const rows = [];
  let rawOffset = 0;
  let previous = Buffer.alloc(stride);

  for (let y = 0; y < height; y += 1) {
    const filter = raw[rawOffset];
    rawOffset += 1;
    const row = Buffer.from(raw.subarray(rawOffset, rawOffset + stride));
    rawOffset += stride;

    for (let i = 0; i < stride; i += 1) {
      const left = i >= bytesPerPixel ? row[i - bytesPerPixel] : 0;
      const up = previous[i];
      const upperLeft = i >= bytesPerPixel ? previous[i - bytesPerPixel] : 0;
      row[i] = (row[i] + pngFilterByte(filter, left, up, upperLeft)) & 255;
    }

    rows.push(row);
    previous = row;
  }

  return {
    width,
    height,
    pixelAt(x, y) {
      const index = x * bytesPerPixel;
      return [...rows[y].subarray(index, index + bytesPerPixel)];
    },
  };
}

function pngFilterByte(filter, left, up, upperLeft) {
  if (filter === 0) return 0;
  if (filter === 1) return left;
  if (filter === 2) return up;
  if (filter === 3) return Math.floor((left + up) / 2);
  if (filter !== 4) throw new Error(`Unsupported PNG filter ${filter}`);

  const predictor = left + up - upperLeft;
  const leftDistance = Math.abs(predictor - left);
  const upDistance = Math.abs(predictor - up);
  const upperLeftDistance = Math.abs(predictor - upperLeft);
  if (leftDistance <= upDistance && leftDistance <= upperLeftDistance) return left;
  if (upDistance <= upperLeftDistance) return up;
  return upperLeft;
}

function writeIco() {
  const images = [16, 32, 48, 64, 128, 256].map((size) => ({
    size,
    data: fs.readFileSync(path.join(ICONS, `icon_${size}.png`)),
  }));
  let offset = 6 + images.length * 16;
  const entries = [];

  for (const image of images) {
    const sizeByte = image.size === 256 ? 0 : image.size;
    const entry = Buffer.alloc(16);
    entry[0] = sizeByte;
    entry[1] = sizeByte;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(image.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += image.data.length;
  }

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  fs.writeFileSync(ICO, Buffer.concat([header, ...entries, ...images.map((image) => image.data)]));
}
