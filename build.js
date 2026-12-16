#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { createDeflateRaw } = require("zlib");

const DIST = path.resolve(__dirname, "dist");

// --- helpers ---

function rmrf(dir) {
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

// Minimal zip creator using built-in zlib (no external dependencies).
function deflate(buf) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const stream = createDeflateRaw();
    stream.on("data", (c) => chunks.push(c));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
    stream.end(buf);
  });
}

async function createZip(dir, zipPath) {
  const entries = [];

  function collect(base) {
    for (const entry of fs.readdirSync(path.join(dir, base), {
      withFileTypes: true,
    })) {
      const rel = path.join(base, entry.name).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        collect(rel);
      } else {
        entries.push(rel);
      }
    }
  }
  collect("");

  const centralHeaders = [];
  const parts = [];
  let offset = 0;

  for (const name of entries) {
    const data = fs.readFileSync(path.join(dir, name));
    const compressed = await deflate(data);
    const nameBuffer = Buffer.from(name, "utf8");

    // CRC-32
    const crc = crc32(data);

    // local file header
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // signature
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(8, 8); // compression: deflate
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0, 12); // mod date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28); // extra field length

    // central directory header
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    centralHeaders.push(Buffer.concat([central, nameBuffer]));

    const entry = Buffer.concat([local, nameBuffer, compressed]);
    parts.push(entry);
    offset += entry.length;
  }

  const centralDir = Buffer.concat(centralHeaders);

  // end of central directory
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(zipPath, Buffer.concat([...parts, centralDir, eocd]));
}

// CRC-32 (IEEE)
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// --- main ---

async function main() {
  const manifest = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "manifest.json"), "utf8"),
  );
  const version = manifest.version;

  console.log(`Building extension v${version}...`);

  // Create Firefox-compatible manifest
  const firefoxManifest = {
    ...manifest,
    manifest_version: 2,
    browser_action: {
      default_title: manifest.action.default_title,
    },
    permissions: [...new Set([...manifest.permissions])],
    web_accessible_resources: [],
  };
  delete firefoxManifest.action;

  // Clean previous builds
  rmrf(DIST);
  fs.mkdirSync(DIST, { recursive: true });

  // Build Chrome/Edge version
  console.log("Building Chrome/Edge version...");
  const chromeDir = path.join(DIST, "chrome-edge");
  fs.mkdirSync(chromeDir, { recursive: true });
  fs.copyFileSync(
    path.resolve(__dirname, "manifest.json"),
    path.join(chromeDir, "manifest.json"),
  );
  copyDir(path.resolve(__dirname, "src"), path.join(chromeDir, "src"));
  await createZip(
    chromeDir,
    path.join(DIST, `chrome-edge-extension-v${version}.zip`),
  );

  // Build Firefox version
  console.log("Building Firefox version...");
  const firefoxDir = path.join(DIST, "firefox");
  fs.mkdirSync(firefoxDir, { recursive: true });
  fs.writeFileSync(
    path.join(firefoxDir, "manifest.json"),
    JSON.stringify(firefoxManifest, null, 2),
  );
  copyDir(path.resolve(__dirname, "src"), path.join(firefoxDir, "src"));
  await createZip(firefoxDir, path.join(DIST, `firefox-addon-v${version}.zip`));

  console.log("Build complete!");
  console.log("Generated files:");
  console.log(`- dist/chrome-edge-extension-v${version}.zip`);
  console.log(`- dist/firefox-addon-v${version}.zip`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
