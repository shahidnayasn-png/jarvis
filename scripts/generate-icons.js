/**
 * Generates crisp futuristic JARVIS arc-reactor PNG icons without external native deps.
 * Produces 1024x1024 icon, foreground, background, monochrome, and 512x512 splash icons.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT_DIR = path.join(__dirname, '..', 'assets', 'images');
fs.mkdirSync(OUT_DIR, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

function encodePNG(width, height, rgbaBuffer) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter none
    rgbaBuffer.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const compressed = zlib.deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min = 0, max = 255) {
  return Math.max(min, Math.min(max, Math.round(v)));
}

function renderJarvisIcon(size, mode) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const scale = size / 512;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = (x - cx) / scale;
      const dy = (y - cy) / scale;
      const r = Math.sqrt(dx * dx + dy * dy);
      const angle = Math.atan2(dy, dx); // -PI..PI

      let bgR = 5;
      let bgG = 9;
      let bgB = 20;
      let bgA = mode === 'foreground' || mode === 'splash' || mode === 'monochrome' ? 0 : 255;

      if (mode === 'background') {
        const radial = Math.max(0, 1 - r / 320);
        buf[idx] = clamp(5 + radial * 8);
        buf[idx + 1] = clamp(9 + radial * 24);
        buf[idx + 2] = clamp(20 + radial * 52);
        buf[idx + 3] = 255;
        continue;
      }

      // Soft ambient cyan halo
      const glow = Math.exp(-Math.pow(r / 150, 2)) * 0.35;

      // Concentric HUD rings
      const outerRing = Math.exp(-Math.pow((r - 165) / 4.2, 2));
      const dashedArc =
        Math.exp(-Math.pow((r - 140) / 5.5, 2)) *
        (Math.sin(angle * 6) > -0.2 ? 1 : 0.15);
      const midRing =
        Math.exp(-Math.pow((r - 108) / 7.0, 2)) *
        (Math.cos(angle * 3 + 0.4) > -0.45 ? 1 : 0.2);
      const innerRing = Math.exp(-Math.pow((r - 68) / 5.0, 2));
      const core = Math.exp(-Math.pow(r / 34, 2));
      const coreBright = Math.exp(-Math.pow(r / 16, 2));

      // Subtle crosshair ticks
      const onAxis =
        (Math.abs(dx) < 2.2 || Math.abs(dy) < 2.2) && r > 118 && r < 180 ? 0.65 : 0;

      const intensity = Math.min(
        1,
        outerRing * 0.75 +
          dashedArc * 0.85 +
          midRing * 0.95 +
          innerRing * 0.95 +
          core * 0.9 +
          onAxis +
          glow * (mode === 'icon' ? 1 : 0.6)
      );

      if (mode === 'monochrome') {
        const a = clamp(intensity * 255);
        buf[idx] = 255;
        buf[idx + 1] = 255;
        buf[idx + 2] = 255;
        buf[idx + 3] = a;
      } else {
        // Electric blue (#1E90FF) -> Cyan (#38BDF8) -> Bright Core (#E0F7FF)
        const fgR = 24 + core * 140 + coreBright * 85;
        const fgG = 165 + core * 70 + coreBright * 20;
        const fgB = 255;

        if (bgA === 255) {
          buf[idx] = clamp(bgR + fgR * intensity);
          buf[idx + 1] = clamp(bgG + fgG * intensity);
          buf[idx + 2] = clamp(bgB + (fgB - bgB) * intensity);
          buf[idx + 3] = 255;
        } else {
          buf[idx] = clamp(fgR);
          buf[idx + 1] = clamp(fgG);
          buf[idx + 2] = clamp(fgB);
          buf[idx + 3] = clamp(intensity * 255);
        }
      }
    }
  }
  return encodePNG(size, size, buf);
}

const specs = [
  { name: 'icon.png', size: 512, mode: 'icon' },
  { name: 'splash-icon.png', size: 512, mode: 'splash' },
  { name: 'android-icon-foreground.png', size: 512, mode: 'foreground' },
  { name: 'android-icon-background.png', size: 512, mode: 'background' },
  { name: 'android-icon-monochrome.png', size: 512, mode: 'monochrome' },
];

for (const spec of specs) {
  const png = renderJarvisIcon(spec.size, spec.mode);
  fs.writeFileSync(path.join(OUT_DIR, spec.name), png);
  console.log(`Generated ${spec.name} (${png.length} bytes)`);
}
