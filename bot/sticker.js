import sharp from 'sharp';
import axios from 'axios';
import crypto from 'crypto';
import { execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

/**
 * Format nomor bot lokal (62857... -> 0857...) untuk pack stiker
 */
export function formatLocalNumber(jidOrNum = '') {
  const digits = String(jidOrNum).split('@')[0].split(':')[0].replace(/\D/g, '');
  if (!digits) return '085743794723';
  if (digits.startsWith('62')) return '0' + digits.slice(2);
  return digits;
}

/**
 * Menghasilkan default pack name persis sesuai format:
 * "SPIVER BOT ON WHATSAPP 085743794723"
 * Publisher dikosongkan agar tidak menambah teks lain di tampilan WM WhatsApp.
 */
export function getBotStickerMeta(sock) {
  const rawName = (process.env.BOT_NAME || 'SPIVER BOT').trim().toUpperCase();
  const botNumber = formatLocalNumber(
    sock?.user?.id || global.pairingPhone || process.env.PHONE_NUMBER || '085743794723'
  );
  return {
    packName: `${rawName} ON WHATSAPP ${botNumber}`,
    publisher: '',
  };
}

/**
 * Menyisipkan chunk EXIF WhatsApp Sticker ke buffer WebP (mendukung statis & animasi VP8X).
 * sticker-pack-id dibuat unik per packName|publisher agar saat .wm diubah tidak memakai cache pack lama WhatsApp.
 */
export function addExifToWebp(webpBuffer, packName, publisher = '', { soundSha256 = '' } = {}) {
  const packId =
    'com.spiverbot.' +
    crypto.createHash('md5').update(`${packName}|${publisher}`).digest('hex').slice(0, 12);
  const metaObj = {
    'sticker-pack-id': packId,
    'sticker-pack-name': packName,
    'sticker-pack-publisher': publisher,
    emojis: ['✨'],
  };
  if (soundSha256) {
    metaObj['sound-sha256'] = soundSha256;
  }
  const jsonPayload = JSON.stringify(metaObj);

  const jsonBuf = Buffer.from(jsonPayload, 'utf8');
  const exifHeader = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  exifHeader.writeUInt32LE(jsonBuf.length, 14);
  const exifData = Buffer.concat([exifHeader, jsonBuf]);

  if (
    webpBuffer.length < 12 ||
    webpBuffer.toString('ascii', 0, 4) !== 'RIFF' ||
    webpBuffer.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    return webpBuffer;
  }

  const chunks = [];
  let offset = 12;
  let hasVP8X = false;
  let width = 512;
  let height = 512;

  while (offset + 8 <= webpBuffer.length) {
    const fourCC = webpBuffer.toString('ascii', offset, offset + 4);
    const chunkSize = webpBuffer.readUInt32LE(offset + 4);
    const paddedSize = chunkSize + (chunkSize % 2);
    const dataEnd = Math.min(offset + 8 + paddedSize, webpBuffer.length);
    const chunkData = webpBuffer.subarray(offset + 8, offset + 8 + chunkSize);

    if (fourCC === 'VP8X' && chunkData.length >= 10) {
      hasVP8X = true;
      const copy = Buffer.from(chunkData);
      copy[0] = copy[0] | 0x08; // Bit EXIF
      chunks.push({ fourCC, data: copy });
    } else if (fourCC !== 'EXIF') {
      if (fourCC === 'VP8 ' && chunkData.length >= 10) {
        width = chunkData.readUInt16LE(6) & 0x3fff;
        height = chunkData.readUInt16LE(8) & 0x3fff;
      } else if (fourCC === 'VP8L' && chunkData.length >= 5) {
        const bits = chunkData.readUInt32LE(1);
        width = (bits & 0x3fff) + 1;
        height = ((bits >> 14) & 0x3fff) + 1;
      }
      chunks.push({ fourCC, data: chunkData });
    }

    offset = dataEnd;
  }

  if (!hasVP8X) {
    const vp8x = Buffer.alloc(10, 0);
    vp8x[0] = 0x18; // Alpha + EXIF
    const wMinus1 = Math.max(0, width - 1);
    const hMinus1 = Math.max(0, height - 1);
    vp8x[4] = wMinus1 & 0xff;
    vp8x[5] = (wMinus1 >> 8) & 0xff;
    vp8x[6] = (wMinus1 >> 16) & 0xff;
    vp8x[7] = hMinus1 & 0xff;
    vp8x[8] = (hMinus1 >> 8) & 0xff;
    vp8x[9] = (hMinus1 >> 16) & 0xff;
    chunks.unshift({ fourCC: 'VP8X', data: vp8x });
  }

  chunks.push({ fourCC: 'EXIF', data: exifData });

  const builtChunks = chunks.map(({ fourCC, data }) => {
    const header = Buffer.alloc(8);
    header.write(fourCC, 0, 4, 'ascii');
    header.writeUInt32LE(data.length, 4);
    const pad = data.length % 2 === 1 ? Buffer.from([0x00]) : Buffer.alloc(0);
    return Buffer.concat([header, data, pad]);
  });

  const body = Buffer.concat(builtChunks);
  const riffHeader = Buffer.alloc(12);
  riffHeader.write('RIFF', 0, 4, 'ascii');
  riffHeader.writeUInt32LE(4 + body.length, 4);
  riffHeader.write('WEBP', 8, 4, 'ascii');

  return Buffer.concat([riffHeader, body]);
}

/**
 * Konversi foto/media menjadi stiker WebP 512x512 dengan WM Bot
 */
export async function imageToWebpSticker(imageBuffer, packName, publisher = '', { crop = false } = {}) {
  const resizeOptions = crop
    ? { fit: 'cover', position: 'centre' }
    : { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } };

  const webp = await sharp(imageBuffer)
    .resize(512, 512, resizeOptions)
    .webp({ quality: 85 })
    .toBuffer();

  return addExifToWebp(webp, packName, publisher);
}

/**
 * Konversi video/GIF pendek menjadi stiker animasi WebP 512x512
 */
export async function videoToWebpSticker(videoBuffer, packName, publisher = '', { crop = false } = {}) {
  const tmpDir = os.tmpdir();
  const id = `spiver_vidstk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const inPath = path.join(tmpDir, `${id}.mp4`);
  const outPath = path.join(tmpDir, `${id}.webp`);

  const vfFilter = crop
    ? 'fps=12,scale=512:512:force_original_aspect_ratio=increase,crop=512:512'
    : 'fps=12,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';

  try {
    await fs.writeFile(inPath, videoBuffer);
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inPath,
        '-t',
        '7',
        '-vf',
        vfFilter,
        '-vcodec',
        'libwebp',
        '-lossless',
        '0',
        '-compression_level',
        '4',
        '-q:v',
        '65',
        '-loop',
        '0',
        '-an',
        '-vsync',
        '0',
        outPath,
      ],
      { timeout: 25000 }
    );
    const webpBuf = await fs.readFile(outPath);
    return addExifToWebp(webpBuf, packName, publisher);
  } finally {
    await fs.unlink(inPath).catch(() => {});
    await fs.unlink(outPath).catch(() => {});
  }
}

export async function webpToPng(webpBuffer) {
  return sharp(webpBuffer).png().toBuffer();
}

function escapeXml(str = '') {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text, maxChars = 16, maxLines = 7) {
  const words = text.trim().split(/\s+/);
  const lines = [];
  let current = '';
  for (const w of words) {
    if ((current + ' ' + w).trim().length <= maxChars) {
      current = (current + ' ' + w).trim();
    } else {
      if (current) lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

async function fetchAvatarDataUri(avatarUrl) {
  if (!avatarUrl) return null;
  try {
    const resp = await axios.get(avatarUrl, { responseType: 'arraybuffer', timeout: 7000 });
    const circleBuf = await sharp(Buffer.from(resp.data))
      .resize(72, 72)
      .composite([
        {
          input: Buffer.from(
            '<svg width="72" height="72"><circle cx="36" cy="36" r="36" fill="white"/></svg>'
          ),
          blend: 'dest-in',
        },
      ])
      .png()
      .toBuffer();
    return `data:image/png;base64,${circleBuf.toString('base64')}`;
  } catch {
    return null;
  }
}

function measureCondensedWidth(str, fontSize) {
  let units = 0;
  for (const ch of str) {
    if (ch === ' ') units += 0.25;
    else if ('ijlI!|.,:;\'"`'.includes(ch)) units += 0.23;
    else if ('mwMW@'.includes(ch)) units += 0.72;
    else if ('ftr '.includes(ch)) units += 0.34;
    else units += 0.47;
  }
  return units * fontSize;
}

function layoutBratWords(words, boxSize = 512, pad = 34) {
  const maxW = boxSize - pad * 2;
  const maxH = boxSize - pad * 2;

  for (let fontSize = 128; fontSize >= 36; fontSize -= 4) {
    const lineHeight = fontSize * 1.12;
    const spaceW = measureCondensedWidth(' ', fontSize);
    const lines = [];
    let currentLine = [];
    let currentW = 0;
    let fitsAllWords = true;

    for (let idx = 0; idx < words.length; idx++) {
      const word = words[idx];
      const wWidth = measureCondensedWidth(word, fontSize);
      if (wWidth > maxW) {
        fitsAllWords = false;
        break;
      }

      if (currentLine.length === 0) {
        currentLine.push({ word, idx, x: pad });
        currentW = wWidth;
      } else if (currentW + spaceW + wWidth <= maxW) {
        const nextX = pad + currentW + spaceW;
        currentLine.push({ word, idx, x: nextX });
        currentW = currentW + spaceW + wWidth;
      } else {
        lines.push(currentLine);
        currentLine = [{ word, idx, x: pad }];
        currentW = wWidth;
      }
    }

    if (currentLine.length) lines.push(currentLine);

    if (fitsAllWords && lines.length * lineHeight <= maxH) {
      return { fontSize, lineHeight, pad, lines };
    }
  }

  // Fallback untuk teks sangat panjang
  const fontSize = 34;
  const lineHeight = fontSize * 1.12;
  const maxLines = Math.floor(maxH / lineHeight);
  const spaceW = measureCondensedWidth(' ', fontSize);
  const lines = [];
  let currentLine = [];
  let currentW = 0;
  for (let idx = 0; idx < words.length; idx++) {
    const word = words[idx];
    const wWidth = measureCondensedWidth(word, fontSize);
    if (currentLine.length === 0 || currentW + spaceW + wWidth <= maxW) {
      const nextX = currentLine.length === 0 ? pad : pad + currentW + spaceW;
      currentLine.push({ word, idx, x: nextX });
      currentW = currentLine.length === 1 ? wWidth : currentW + spaceW + wWidth;
    } else {
      lines.push(currentLine);
      if (lines.length >= maxLines) break;
      currentLine = [{ word, idx, x: pad }];
      currentW = wWidth;
    }
  }
  if (currentLine.length && lines.length < maxLines) lines.push(currentLine);
  return { fontSize, lineHeight, pad, lines };
}

async function renderBratLayoutPng(layout, maxWordIndex = Infinity) {
  const { fontSize, lineHeight, pad, lines } = layout;
  const baseTopY = pad + fontSize * 0.86;

  const textNodes = [];
  lines.forEach((lineItems, lineIdx) => {
    const visibleItems = lineItems.filter((item) => item.idx <= maxWordIndex);
    if (!visibleItems.length) return;
    const lineText = visibleItems.map((it) => it.word).join(' ');
    const y = baseTopY + lineIdx * lineHeight;
    textNodes.push(
      `<text x="${pad}" y="${y}" font-family="'Liberation Sans Narrow', 'Arial Narrow', 'Noto Sans', Arial, sans-serif" font-size="${fontSize}" font-weight="400" fill="#000000" letter-spacing="-1">${escapeXml(lineText)}</text>`
    );
  });

  const svg = `
    <svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <filter id="bratBlur" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="1.35" />
        </filter>
      </defs>
      <rect width="512" height="512" fill="#ffffff"/>
      <g filter="url(#bratBlur)">
        ${textNodes.join('\n        ')}
      </g>
    </svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * .brat — Gaya stiker brat rata kiri atas (condensed font + soft blur)
 */
export async function createBratSticker({ text, packName, publisher = '' }) {
  const clean = (text || 'spiver bot').trim().toLowerCase();
  const words = clean.split(/\s+/).filter(Boolean);
  const layout = layoutBratWords(words);
  const png = await renderBratLayoutPng(layout);
  return imageToWebpSticker(png, packName, publisher);
}

/**
 * .bratvid — Stiker animasi kata demi kata rata kiri atas (animated WebP via ffmpeg)
 */
export async function createBratVidSticker({ text, packName, publisher = '' }) {
  const clean = (text || 'spiver bot').trim().toLowerCase();
  const words = clean.split(/\s+/).filter(Boolean).slice(0, 14);
  if (words.length <= 1) {
    return createBratSticker({ text: clean, packName, publisher });
  }

  const layout = layoutBratWords(words);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spiver_bratvid_'));
  const outPath = path.join(tmpDir, 'out.webp');

  try {
    let frameIndex = 0;
    for (let i = 0; i < words.length; i++) {
      const pngBuf = await renderBratLayoutPng(layout, i);
      const repeats = i === words.length - 1 ? 3 : 1; // tahan frame terakhir sebelum loop
      for (let r = 0; r < repeats; r++) {
        frameIndex++;
        const frameFile = path.join(tmpDir, `frame_${String(frameIndex).padStart(3, '0')}.png`);
        await fs.writeFile(frameFile, pngBuf);
      }
    }

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-framerate',
        '2',
        '-i',
        path.join(tmpDir, 'frame_%03d.png'),
        '-vcodec',
        'libwebp',
        '-lossless',
        '0',
        '-compression_level',
        '4',
        '-q:v',
        '78',
        '-loop',
        '0',
        '-an',
        '-vsync',
        '0',
        outPath,
      ],
      { timeout: 20000 }
    );

    const webpBuf = await fs.readFile(outPath);
    return addExifToWebp(webpBuf, packName, publisher);
  } catch {
    return createBratSticker({ text: clean, packName, publisher });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * .attp — Stiker teks animasi RGB berkedip ala bot WhatsApp
 */
export async function createAttpSticker({ text, packName, publisher = '' }) {
  const clean = (text || 'SPIVER BOT').trim();
  const lines = wrapLines(clean, 13, 5);
  const fontSize = lines.length <= 2 ? 68 : 50;
  const lineHeight = fontSize * 1.15;
  const startY = 256 - ((lines.length - 1) * lineHeight) / 2 + fontSize * 0.32;
  const colors = ['#ff2a6d', '#05d9e8', '#f9f871', '#34d399', '#c084fc', '#fb923c'];

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spiver_attp_'));
  const outPath = path.join(tmpDir, 'out.webp');

  try {
    for (let idx = 0; idx < colors.length; idx++) {
      const fill = colors[idx];
      const svg = `
        <svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
          <rect width="512" height="512" fill="transparent"/>
          ${lines
            .map(
              (line, i) =>
                `<text x="256" y="${startY + i * lineHeight}" font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="900" fill="${fill}" stroke="#000000" stroke-width="10" paint-order="stroke" text-anchor="middle">${escapeXml(line)}</text>`
            )
            .join('')}
        </svg>`;
      const png = await sharp(Buffer.from(svg)).png().toBuffer();
      await fs.writeFile(path.join(tmpDir, `frame_${String(idx + 1).padStart(3, '0')}.png`), png);
    }

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-framerate',
        '8',
        '-i',
        path.join(tmpDir, 'frame_%03d.png'),
        '-vcodec',
        'libwebp',
        '-lossless',
        '0',
        '-compression_level',
        '4',
        '-q:v',
        '75',
        '-loop',
        '0',
        '-an',
        '-vsync',
        '0',
        outPath,
      ],
      { timeout: 15000 }
    );

    const webpBuf = await fs.readFile(outPath);
    return addExifToWebp(webpBuf, packName, publisher);
  } catch {
    return createTextSticker({ text: clean, mode: 'ttp', packName, publisher });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * .qc — Quotly Telegram bubble sticker standar bot WhatsApp (avatar kiri bawah + bubble gelap menyesuaikan teks)
 */
export async function createQcSticker({
  text,
  senderName = 'User',
  avatarUrl = null,
  packName,
  publisher = '',
}) {
  const clean = (text || 'Halo guys!').trim();
  const lines = wrapLines(clean, 24, 7);
  const avatarDataUri = await fetchAvatarDataUri(avatarUrl);

  const nameColors = ['#fb617d', '#58b8ff', '#5ee080', '#f6b352', '#c084fc', '#2dd4bf'];
  const colorHash = [...senderName].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const nameColor = nameColors[colorHash % nameColors.length];
  const avatarColors = ['#e11d48', '#2563eb', '#059669', '#d97706', '#7c3aed', '#0d9488'];
  const avatarBg = avatarColors[colorHash % avatarColors.length];

  const bubbleBg = '#1b1e23';
  const textColor = '#ffffff';
  const displayName = senderName.slice(0, 24);

  const maxLineLen = Math.max(
    displayName.length * 0.9,
    ...lines.map((l) => l.length)
  );
  const bubbleWidth = Math.min(388, Math.max(195, Math.round(maxLineLen * 15.5 + 48)));
  const bubbleHeight = Math.min(436, 62 + lines.length * 34 + 14);
  const bubbleTop = Math.max(36, Math.round(256 - bubbleHeight / 2));
  const bubbleBottom = bubbleTop + bubbleHeight;
  const bubbleLeft = 104;

  const avatarSize = 72;
  const avatarY = bubbleBottom - avatarSize;

  const avatarMarkup = avatarDataUri
    ? `<image href="${avatarDataUri}" x="18" y="${avatarY}" width="${avatarSize}" height="${avatarSize}"/>`
    : `<circle cx="54" cy="${avatarY + avatarSize / 2}" r="${avatarSize / 2}" fill="${avatarBg}"/>
       <text x="54" y="${avatarY + 46}" font-family="Arial, sans-serif" font-size="30" font-weight="700" fill="#ffffff" text-anchor="middle">${escapeXml(senderName.charAt(0).toUpperCase() || 'U')}</text>`;

  const tailMarkup = `<path d="M ${bubbleLeft - 11} ${bubbleBottom - 6} Q ${bubbleLeft} ${bubbleBottom - 10} ${bubbleLeft + 4} ${bubbleBottom - 26} L ${bubbleLeft + 14} ${bubbleBottom - 2} Q ${bubbleLeft} ${bubbleBottom} ${bubbleLeft - 11} ${bubbleBottom - 6} Z" fill="${bubbleBg}"/>`;

  const svg = `
    <svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
      <rect width="512" height="512" fill="transparent"/>
      ${avatarMarkup}
      ${tailMarkup}
      <rect x="${bubbleLeft}" y="${bubbleTop}" width="${bubbleWidth}" height="${bubbleHeight}" rx="22" fill="${bubbleBg}"/>
      <text x="${bubbleLeft + 22}" y="${bubbleTop + 34}" font-family="Arial, sans-serif" font-size="22" font-weight="700" fill="${nameColor}">${escapeXml(displayName)}</text>
      ${lines
        .map(
          (line, i) =>
            `<text x="${bubbleLeft + 22}" y="${bubbleTop + 70 + i * 34}" font-family="Arial, sans-serif" font-size="26" font-weight="400" fill="${textColor}">${escapeXml(line)}</text>`
        )
        .join('')}
    </svg>`;

  const webp = await sharp(Buffer.from(svg)).webp({ quality: 90 }).toBuffer();
  return addExifToWebp(webp, packName, publisher);
}

/**
 * .stikerip — Ubah emoji yang dikirim menjadi stiker gaya emoji iPhone (Apple Emoji PNG)
 */
export async function createIphoneEmojiSticker({ emojiText, packName, publisher = '' }) {
  const raw = (emojiText || '').trim();
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
  const graphemes = [...segmenter.segment(raw)]
    .map((s) => s.segment.trim())
    .filter((g) => g && /\p{Extended_Pictographic}/u.test(g))
    .slice(0, 4);

  if (!graphemes.length) {
    return null;
  }

  const fetchAppleEmojiPng = async (emoji) => {
    const cp = [...emoji]
      .map((c) => c.codePointAt(0).toString(16))
      .filter((hex) => hex !== 'fe0f')
      .join('-');

    const candidates = [
      `https://emojicdn.elk.sh/${encodeURIComponent(emoji)}?style=apple`,
      `https://raw.githubusercontent.com/iamcal/emoji-data/master/img-apple-160/${cp}.png`,
      `https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/${cp}.png`,
    ];

    for (const url of candidates) {
      try {
        const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 8000 });
        if (res.status === 200 && res.data?.byteLength > 200) {
          return Buffer.from(res.data);
        }
      } catch {
        // lanjut kandidat berikutnya
      }
    }
    return null;
  };

  const pngs = (await Promise.all(graphemes.map(fetchAppleEmojiPng))).filter(Boolean);
  if (!pngs.length) {
    return null;
  }

  if (pngs.length === 1) {
    const singleBuf = await sharp(pngs[0])
      .resize(440, 440, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .extend({ top: 36, bottom: 36, left: 36, right: 36, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 92 })
      .toBuffer();
    return addExifToWebp(singleBuf, packName, publisher);
  }

  // Komposisi 2-4 emoji iPhone berdampingan rapi di kanvas 512x512
  const count = pngs.length;
  const size = count === 2 ? 228 : count === 3 ? 162 : 210;
  const resized = await Promise.all(
    pngs.map((buf) =>
      sharp(buf)
        .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer()
    )
  );

  let composites = [];
  if (count === 2) {
    composites = [
      { input: resized[0], left: 22, top: 142 },
      { input: resized[1], left: 262, top: 142 },
    ];
  } else if (count === 3) {
    composites = [
      { input: resized[0], left: 12, top: 175 },
      { input: resized[1], left: 175, top: 175 },
      { input: resized[2], left: 338, top: 175 },
    ];
  } else {
    composites = [
      { input: resized[0], left: 36, top: 36 },
      { input: resized[1], left: 266, top: 36 },
      { input: resized[2], left: 36, top: 266 },
      { input: resized[3], left: 266, top: 266 },
    ];
  }

  const webp = await sharp({
    create: { width: 512, height: 512, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(composites)
    .webp({ quality: 90 })
    .toBuffer();

  return addExifToWebp(webp, packName, publisher);
}

/**
 * Render teks menjadi stiker untuk .ttp
 */
export async function createTextSticker({
  text,
  packName,
  publisher = '',
}) {
  const clean = (text || 'SPIVER BOT').trim();
  const lines = wrapLines(clean, 13, 5);
  const fontSize = lines.length <= 2 ? 68 : 48;
  const lineHeight = fontSize * 1.15;
  const startY = 256 - ((lines.length - 1) * lineHeight) / 2 + fontSize * 0.32;

  const svg = `
    <svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
      <rect width="512" height="512" fill="transparent"/>
      ${lines
        .map(
          (line, i) =>
            `<text x="256" y="${startY + i * lineHeight}" font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="900" fill="#ffffff" stroke="#000000" stroke-width="10" paint-order="stroke" text-anchor="middle">${escapeXml(line)}</text>`
        )
        .join('')}
    </svg>`;
  const buf = await sharp(Buffer.from(svg)).webp({ quality: 90 }).toBuffer();
  return addExifToWebp(buf, packName, publisher);
}

/**
 * Fetch emoji mix image dari Google Emoji Kitchen CDN
 */
export async function fetchEmojiMix(emoji1, emoji2) {
  const toCodepoint = (str) =>
    [...str.trim()]
      .map((c) => c.codePointAt(0).toString(16))
      .filter((cp) => cp !== 'fe0f')
      .join('-');

  const u1 = toCodepoint(emoji1);
  const u2 = toCodepoint(emoji2);
  const candidates = [
    `https://emojik.vercel.app/s/${encodeURIComponent(emoji1)}_${encodeURIComponent(emoji2)}?size=256`,
    `https://www.gstatic.com/android/keyboard/emojikitchen/20201001/u${u1}/u${u1}_u${u2}.png`,
    `https://www.gstatic.com/android/keyboard/emojikitchen/20201001/u${u2}/u${u2}_u${u1}.png`,
  ];

  for (const url of candidates) {
    try {
      const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 10000 });
      if (res.status === 200 && res.data?.byteLength > 200) {
        return Buffer.from(res.data);
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

/**
 * Konversi media video/audio menjadi audio OGG/Opus (maks 10 detik) untuk Stiker Audio WhatsApp
 */
export async function mediaBufferToOggOpus(mediaBuffer) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spiver_saudio_'));
  const inPath = path.join(tmpDir, 'input.media');
  const outPath = path.join(tmpDir, 'output.ogg');

  try {
    await fs.writeFile(inPath, mediaBuffer);

    let seconds = 5;
    try {
      const { stdout } = await execFileAsync(
        'ffprobe',
        [
          '-v',
          'error',
          '-select_streams',
          'a:0',
          '-show_entries',
          'stream=codec_type:format=duration',
          '-of',
          'json',
          inPath,
        ],
        { timeout: 10000 }
      );
      const info = JSON.parse(stdout || '{}');
      if (!info.streams || info.streams.length === 0) {
        return null;
      }
      const dur = parseFloat(info.format?.duration || '5');
      if (Number.isFinite(dur) && dur > 0) {
        seconds = Math.min(10, Math.max(1, Math.round(dur)));
      }
    } catch {
      // tetap coba ekstrak lewat ffmpeg jika ffprobe gagal
    }

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inPath,
        '-t',
        '10',
        '-vn',
        '-af',
        'aresample=48000:async=1:first_pts=0',
        '-c:a',
        'libopus',
        '-b:a',
        '32k',
        '-vbr',
        'on',
        '-compression_level',
        '10',
        '-application',
        'audio',
        '-frame_duration',
        '20',
        '-ar',
        '48000',
        '-ac',
        '1',
        '-map_metadata',
        '-1',
        '-f',
        'ogg',
        outPath,
      ],
      { timeout: 25000 }
    );

    const oggBuf = await fs.readFile(outPath);
    if (
      !oggBuf.length ||
      oggBuf.toString('latin1', 0, 4) !== 'OggS' ||
      !oggBuf.subarray(0, 512).includes(Buffer.from('OpusHead'))
    ) {
      return null;
    }

    try {
      const { stdout: outProbe } = await execFileAsync(
        'ffprobe',
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', outPath],
        { timeout: 8000 }
      );
      const outDur = parseFloat(JSON.parse(outProbe || '{}').format?.duration || '0');
      if (Number.isFinite(outDur) && outDur > 0) {
        seconds = Math.min(10, Math.max(1, Math.ceil(outDur)));
      }
    } catch {
      // gunakan estimasi awal
    }

    return { buffer: oggBuf, seconds, mimetype: 'audio/ogg; codecs=opus' };
  } catch {
    return null;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Konversi media video/audio menjadi audio MP4/M4A AAC mono 48kHz tanpa edit list (alternatif kompatibilitas)
 */
export async function mediaBufferToM4aAac(mediaBuffer) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spiver_saudio_m4a_'));
  const inPath = path.join(tmpDir, 'input.media');
  const outPath = path.join(tmpDir, 'output.m4a');

  try {
    await fs.writeFile(inPath, mediaBuffer);

    let seconds = 5;
    try {
      const { stdout } = await execFileAsync(
        'ffprobe',
        [
          '-v',
          'error',
          '-select_streams',
          'a:0',
          '-show_entries',
          'stream=codec_type:format=duration',
          '-of',
          'json',
          inPath,
        ],
        { timeout: 10000 }
      );
      const info = JSON.parse(stdout || '{}');
      if (!info.streams || info.streams.length === 0) return null;
      const dur = parseFloat(info.format?.duration || '5');
      if (Number.isFinite(dur) && dur > 0) {
        seconds = Math.min(10, Math.max(1, Math.ceil(dur)));
      }
    } catch {
      // lanjut coba encode
    }

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inPath,
        '-t',
        '10',
        '-vn',
        '-af',
        'aresample=48000:async=1:first_pts=0',
        '-c:a',
        'aac',
        '-b:a',
        '64k',
        '-ar',
        '48000',
        '-ac',
        '1',
        '-movflags',
        '+faststart',
        '-use_editlist',
        '0',
        '-map_metadata',
        '-1',
        outPath,
      ],
      { timeout: 25000 }
    );

    const m4aBuf = await fs.readFile(outPath);
    if (!m4aBuf.length || m4aBuf.toString('latin1', 4, 8) !== 'ftyp') return null;

    try {
      const { stdout: outProbe } = await execFileAsync(
        'ffprobe',
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', outPath],
        { timeout: 8000 }
      );
      const outDur = parseFloat(JSON.parse(outProbe || '{}').format?.duration || '0');
      if (Number.isFinite(outDur) && outDur > 0) {
        seconds = Math.min(10, Math.max(1, Math.ceil(outDur)));
      }
    } catch {
      // gunakan estimasi awal
    }

    return { buffer: m4aBuf, seconds, mimetype: 'audio/mp4' };
  } catch {
    return null;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Buat stiker animasi equalizer audio default jika pengguna me-reply audio/VN langsung dengan .saudio
 */
export async function createAudioVisualSticker({ label = 'SOUND STICKER', packName, publisher = '' }) {
  const cleanLabel = (label || 'SOUND STICKER').trim().slice(0, 22);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spiver_audiovis_'));
  const outPath = path.join(tmpDir, 'vis.webp');

  const barFrames = [
    [40, 88, 60, 110, 50, 92, 42],
    [76, 48, 108, 64, 96, 52, 82],
    [54, 104, 48, 120, 68, 44, 70],
    [92, 62, 82, 52, 110, 84, 56],
  ];

  try {
    for (let f = 0; f < barFrames.length; f++) {
      const heights = barFrames[f];
      const barsMarkup = heights
        .map((h, idx) => {
          const x = 116 + idx * 42;
          const y = 248 - Math.round(h / 2);
          return `<rect x="${x}" y="${y}" width="24" height="${h}" rx="12" fill="#34d399"/>`;
        })
        .join('');

      const svg = `
        <svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
          <rect x="32" y="96" width="448" height="320" rx="52" fill="#0f172a" stroke="#334155" stroke-width="6"/>
          <text x="256" y="158" font-family="Arial, sans-serif" font-size="24" font-weight="700" fill="#e2e8f0" text-anchor="middle">${escapeXml(cleanLabel)}</text>
          ${barsMarkup}
          <text x="256" y="378" font-family="Arial, sans-serif" font-size="20" font-weight="600" fill="#94a3b8" text-anchor="middle">SPIVER BOT AUDIO</text>
        </svg>`;

      const png = await sharp(Buffer.from(svg)).png().toBuffer();
      await fs.writeFile(path.join(tmpDir, `frame_${String(f + 1).padStart(3, '0')}.png`), png);
    }

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-framerate',
        '6',
        '-i',
        path.join(tmpDir, 'frame_%03d.png'),
        '-vcodec',
        'libwebp',
        '-lossless',
        '0',
        '-compression_level',
        '4',
        '-q:v',
        '80',
        '-loop',
        '0',
        '-an',
        '-vsync',
        '0',
        outPath,
      ],
      { timeout: 15000 }
    );

    const webpBuf = await fs.readFile(outPath);
    return addExifToWebp(webpBuf, packName, publisher);
  } catch {
    return createTextSticker({ text: cleanLabel, mode: 'stikerip', packName, publisher });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

