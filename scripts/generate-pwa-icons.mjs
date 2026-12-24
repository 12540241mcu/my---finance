/**
 * WealthNote PWA 圖示批次產生腳本（從 public/favicon.svg 規格產生標準與 Maskable PNG）
 *
 * 使用方式（若日後調整品牌標誌色彩或形狀時重新執行）：
 *   npx --yes sharp-cli --version  (或於專案安裝 sharp 後執行 node scripts/generate-pwa-icons.mjs)
 *
 * 輸出檔案（位於 public/）：
 * - pwa-192x192.png          (192x192，一般圓角方形圖示，purpose: "any")
 * - pwa-512x512.png          (512x512，高解析度啟動畫面與安裝圖示，purpose: "any")
 * - pwa-maskable-512x512.png (512x512，滿版深色背景 + 縮放至安全區內，purpose: "maskable")
 * - apple-touch-icon.png     (180x180，滿版深色背景供 iOS 主畫面自動套用圓角遮罩)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');

function buildLogoSvg({ size, rounded, safeScale }) {
  const rx = rounded ? Math.round(size * 0.25) : 0;
  const cx = size / 2;
  const cy = size / 2;
  const scale = (size / 64) * safeScale;
  const map = (x, y) => [
    (cx + (x - 32) * scale).toFixed(2),
    (cy + (y - 32) * scale).toFixed(2),
  ];

  const coords = [
    map(16, 20),
    map(24, 44),
    map(32, 25),
    map(40, 44),
    map(48, 20),
  ];
  const d = `M${coords[0][0]} ${coords[0][1]} L${coords[1][0]} ${coords[1][1]} L${coords[2][0]} ${coords[2][1]} L${coords[3][0]} ${coords[3][1]} L${coords[4][0]} ${coords[4][1]}`;
  const strokeWidth = (5.5 * scale).toFixed(2);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none">`,
    `  <rect width="${size}" height="${size}" rx="${rx}" fill="#0a0a0a"/>`,
    `  <path d="${d}" stroke="#ffffff" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`,
    `</svg>`,
  ].join('\n');
}

const TARGETS = [
  { file: 'pwa-192x192.png', size: 192, rounded: true, safeScale: 1.0 },
  { file: 'pwa-512x512.png', size: 512, rounded: true, safeScale: 1.0 },
  { file: 'pwa-maskable-512x512.png', size: 512, rounded: false, safeScale: 0.78 },
  { file: 'apple-touch-icon.png', size: 180, rounded: false, safeScale: 0.92 },
];

async function main() {
  let sharp;
  try {
    ({ default: sharp } = await import('sharp'));
  } catch {
    console.error(
      '尚未安裝 sharp。請先執行 `npm install -D sharp` 或改用系統繪圖工具轉換 SVG 後再試。',
    );
    process.exit(1);
  }

  await fs.mkdir(PUBLIC_DIR, { recursive: true });

  for (const target of TARGETS) {
    const svg = buildLogoSvg(target);
    const outPath = path.join(PUBLIC_DIR, target.file);
    await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(outPath);
    console.log(`Generated ${outPath} (${target.size}x${target.size})`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
