import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import webp from 'node-webpmux';

const execFileAsync = promisify(execFile);

export const STICKER_AUTHOR = '𝐒𝚳𝚰𝐋𝚵 𝚳𝚯𝐃𝐙';

export function buildStickerExif(author = STICKER_AUTHOR, pack = ''): Buffer {
  const payload = {
    'sticker-pack-id': `com.smileyhost.smilemd.${crypto.randomBytes(4).toString('hex')}`,
    'sticker-pack-name': pack,
    'sticker-pack-publisher': author,
    emojis: ['✨'],
  };
  const exifAttr = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const exif = Buffer.concat([exifAttr, jsonBuf]);
  exif.writeUIntLE(jsonBuf.length, 14, 4);
  return exif;
}

export async function attachStickerExif(
  webpBuffer: Buffer,
  author = STICKER_AUTHOR,
  pack = ''
): Promise<Buffer> {
  const img = new webp.Image();
  await img.load(webpBuffer);
  img.exif = buildStickerExif(author, pack);
  return img.save(null);
}

export async function convertMediaToSticker(
  mediaBuffer: Buffer,
  kind: 'image' | 'video',
  mimeType = ''
): Promise<Buffer> {
  const id = crypto.randomUUID();
  const ext =
    kind === 'video'
      ? mimeType.includes('gif')
        ? 'gif'
        : 'mp4'
      : mimeType.includes('png')
        ? 'png'
        : mimeType.includes('webp')
          ? 'webp'
          : 'jpg';

  const inputPath = path.join(os.tmpdir(), `smile_in_${id}.${ext}`);
  const outputPath = path.join(os.tmpdir(), `smile_out_${id}.webp`);

  try {
    await fs.writeFile(inputPath, mediaBuffer);

    if (kind === 'image' && ext !== 'gif') {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-i',
          inputPath,
          '-vf',
          'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000',
          '-vcodec',
          'libwebp',
          '-lossless',
          '0',
          '-q:v',
          '80',
          '-preset',
          'default',
          '-an',
          '-vsync',
          '0',
          outputPath,
        ],
        { timeout: 25000 }
      );
    } else {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-i',
          inputPath,
          '-t',
          '8',
          '-vf',
          'fps=12,scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000',
          '-vcodec',
          'libwebp_anim',
          '-lossless',
          '0',
          '-q:v',
          '65',
          '-loop',
          '0',
          '-an',
          '-vsync',
          '0',
          outputPath,
        ],
        { timeout: 35000 }
      );
    }

    const rawWebp = await fs.readFile(outputPath);
    return await attachStickerExif(rawWebp, STICKER_AUTHOR, '');
  } finally {
    await fs.rm(inputPath, { force: true }).catch(() => {});
    await fs.rm(outputPath, { force: true }).catch(() => {});
  }
}

export async function convertStickerToPng(webpBuffer: Buffer): Promise<Buffer> {
  const id = crypto.randomUUID();
  const inputPath = path.join(os.tmpdir(), `smile_stk_${id}.webp`);
  const outputPath = path.join(os.tmpdir(), `smile_png_${id}.png`);

  try {
    await fs.writeFile(inputPath, webpBuffer);
    try {
      await execFileAsync('convert', [`${inputPath}[0]`, outputPath], { timeout: 20000 });
    } catch {
      await execFileAsync('ffmpeg', ['-y', '-i', inputPath, '-vframes', '1', outputPath], {
        timeout: 20000,
      });
    }
    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(inputPath, { force: true }).catch(() => {});
    await fs.rm(outputPath, { force: true }).catch(() => {});
  }
}

export async function createCircleSticker(imageBuffer: Buffer): Promise<Buffer> {
  const id = crypto.randomUUID();
  const inputPath = path.join(os.tmpdir(), `smile_circ_in_${id}.png`);
  const pngCirclePath = path.join(os.tmpdir(), `smile_circ_mid_${id}.png`);
  const webpPath = path.join(os.tmpdir(), `smile_circ_out_${id}.webp`);

  try {
    await fs.writeFile(inputPath, imageBuffer);
    await execFileAsync(
      'convert',
      [
        `${inputPath}[0]`,
        '-auto-orient',
        '-resize',
        '512x512^',
        '-gravity',
        'center',
        '-extent',
        '512x512',
        '-alpha',
        'set',
        '(',
        '+clone',
        '-threshold',
        '-1',
        '-negate',
        '-fill',
        'white',
        '-draw',
        'circle 256,256 256,1',
        ')',
        '-compose',
        'CopyOpacity',
        '-composite',
        pngCirclePath,
      ],
      { timeout: 20000 }
    );
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', pngCirclePath, '-vcodec', 'libwebp', '-lossless', '0', '-q:v', '85', webpPath],
      { timeout: 20000 }
    );
    const rawWebp = await fs.readFile(webpPath);
    return await attachStickerExif(rawWebp, STICKER_AUTHOR, '');
  } finally {
    await fs.rm(inputPath, { force: true }).catch(() => {});
    await fs.rm(pngCirclePath, { force: true }).catch(() => {});
    await fs.rm(webpPath, { force: true }).catch(() => {});
  }
}

export async function transformImageEffect(
  imageBuffer: Buffer,
  effect: 'blur' | 'bw' | 'invert' | 'pixelate' | 'flipimg' | 'rotate',
  angle = 90
): Promise<Buffer> {
  const id = crypto.randomUUID();
  const inputPath = path.join(os.tmpdir(), `smile_fx_in_${id}.png`);
  const outputPath = path.join(os.tmpdir(), `smile_fx_out_${id}.png`);

  try {
    await fs.writeFile(inputPath, imageBuffer);
    const args: string[] = [`${inputPath}[0]`, '-auto-orient'];
    if (effect === 'blur') {
      args.push('-blur', '0x8');
    } else if (effect === 'bw') {
      args.push('-colorspace', 'Gray');
    } else if (effect === 'invert') {
      args.push('-negate');
    } else if (effect === 'pixelate') {
      args.push('-scale', '10%', '-scale', '1000%');
    } else if (effect === 'flipimg') {
      args.push('-flop');
    } else if (effect === 'rotate') {
      const safeAngle = [90, 180, 270].includes(angle) ? angle : 90;
      args.push('-rotate', String(safeAngle));
    }
    args.push(outputPath);

    await execFileAsync('convert', args, { timeout: 20000 });
    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(inputPath, { force: true }).catch(() => {});
    await fs.rm(outputPath, { force: true }).catch(() => {});
  }
}

export async function createMemeImage(
  imageBuffer: Buffer,
  topText: string,
  bottomText: string
): Promise<Buffer> {
  const id = crypto.randomUUID();
  const inputPath = path.join(os.tmpdir(), `smile_meme_in_${id}.png`);
  const outputPath = path.join(os.tmpdir(), `smile_meme_out_${id}.png`);

  try {
    await fs.writeFile(inputPath, imageBuffer);
    const args: string[] = [`${inputPath}[0]`, '-auto-orient', '-resize', '800x800>'];
    const cleanTop = topText.trim().slice(0, 80);
    const cleanBottom = bottomText.trim().slice(0, 80);

    if (cleanTop) {
      args.push(
        '-font',
        'DejaVu-Sans-Bold',
        '-pointsize',
        '44',
        '-fill',
        'white',
        '-stroke',
        'black',
        '-strokewidth',
        '2.5',
        '-gravity',
        'North',
        '-annotate',
        '+0+18',
        cleanTop.toUpperCase()
      );
    }
    if (cleanBottom) {
      args.push(
        '-font',
        'DejaVu-Sans-Bold',
        '-pointsize',
        '44',
        '-fill',
        'white',
        '-stroke',
        'black',
        '-strokewidth',
        '2.5',
        '-gravity',
        'South',
        '-annotate',
        '+0+18',
        cleanBottom.toUpperCase()
      );
    }
    args.push(outputPath);

    await execFileAsync('convert', args, { timeout: 20000 });
    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(inputPath, { force: true }).catch(() => {});
    await fs.rm(outputPath, { force: true }).catch(() => {});
  }
}

export async function convertVideoToAudioMp3(mediaBuffer: Buffer, mime = ''): Promise<Buffer> {
  const id = crypto.randomUUID();
  const ext = mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'mp4' : 'bin';
  const inputPath = path.join(os.tmpdir(), `smile_av_in_${id}.${ext}`);
  const outputPath = path.join(os.tmpdir(), `smile_av_out_${id}.mp3`);

  try {
    await fs.writeFile(inputPath, mediaBuffer);
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', inputPath, '-vn', '-acodec', 'libmp3lame', '-q:a', '4', outputPath],
      { timeout: 30000 }
    );
    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(inputPath, { force: true }).catch(() => {});
    await fs.rm(outputPath, { force: true }).catch(() => {});
  }
}

export async function convertAudioToPttOpus(mediaBuffer: Buffer, mime = ''): Promise<Buffer> {
  const id = crypto.randomUUID();
  const ext = mime.includes('mp3') || mime.includes('mpeg') ? 'mp3' : mime.includes('wav') ? 'wav' : 'ogg';
  const inputPath = path.join(os.tmpdir(), `smile_ptt_in_${id}.${ext}`);
  const outputPath = path.join(os.tmpdir(), `smile_ptt_out_${id}.ogg`);

  try {
    await fs.writeFile(inputPath, mediaBuffer);
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', inputPath, '-vn', '-c:a', 'libopus', '-b:a', '64k', '-ar', '48000', '-ac', '1', outputPath],
      { timeout: 25000 }
    );
    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(inputPath, { force: true }).catch(() => {});
    await fs.rm(outputPath, { force: true }).catch(() => {});
  }
}

export async function convertMediaToGifMp4(mediaBuffer: Buffer, isSticker: boolean): Promise<Buffer> {
  const id = crypto.randomUUID();
  const inputPath = path.join(os.tmpdir(), `smile_gif_in_${id}.${isSticker ? 'webp' : 'mp4'}`);
  const midGifPath = path.join(os.tmpdir(), `smile_gif_mid_${id}.gif`);
  const outputPath = path.join(os.tmpdir(), `smile_gif_out_${id}.mp4`);

  try {
    await fs.writeFile(inputPath, mediaBuffer);
    if (isSticker) {
      await execFileAsync('convert', [inputPath, midGifPath], { timeout: 25000 });
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-i',
          midGifPath,
          '-movflags',
          'faststart',
          '-pix_fmt',
          'yuv420p',
          '-vf',
          'scale=trunc(iw/2)*2:trunc(ih/2)*2',
          '-an',
          outputPath,
        ],
        { timeout: 25000 }
      );
    } else {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-i',
          inputPath,
          '-t',
          '10',
          '-movflags',
          'faststart',
          '-pix_fmt',
          'yuv420p',
          '-vf',
          'scale=trunc(iw/2)*2:trunc(ih/2)*2',
          '-an',
          outputPath,
        ],
        { timeout: 25000 }
      );
    }
    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(inputPath, { force: true }).catch(() => {});
    await fs.rm(midGifPath, { force: true }).catch(() => {});
    await fs.rm(outputPath, { force: true }).catch(() => {});
  }
}

export async function applyAudioFilter(
  mediaBuffer: Buffer,
  filter: 'bass' | 'slow' | 'fast' | 'nightcore',
  mime = ''
): Promise<Buffer> {
  const id = crypto.randomUUID();
  const ext = mime.includes('mp3') || mime.includes('mpeg') ? 'mp3' : 'ogg';
  const inputPath = path.join(os.tmpdir(), `smile_af_in_${id}.${ext}`);
  const outputPath = path.join(os.tmpdir(), `smile_af_out_${id}.mp3`);

  const filterExpr =
    filter === 'bass'
      ? 'bass=g=12:f=110:w=0.6'
      : filter === 'slow'
        ? 'asetrate=44100*0.82,aresample=44100,atempo=0.95'
        : filter === 'fast'
          ? 'atempo=1.4'
          : 'asetrate=44100*1.25,aresample=44100';

  try {
    await fs.writeFile(inputPath, mediaBuffer);
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', inputPath, '-vn', '-af', filterExpr, '-acodec', 'libmp3lame', '-q:a', '4', outputPath],
      { timeout: 30000 }
    );
    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(inputPath, { force: true }).catch(() => {});
    await fs.rm(outputPath, { force: true }).catch(() => {});
  }
}

export async function synthesizeTtsVoiceNote(lang: string, text: string): Promise<Buffer> {
  const cleanLang = (lang || 'en').toLowerCase().replace(/[^a-z-]/g, '').slice(0, 8) || 'en';
  const cleanText = text.trim().slice(0, 200);
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(cleanLang)}&q=${encodeURIComponent(cleanText)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`TTS failed (HTTP ${res.status}). Check language code (e.g. en, es, fr, sw, ar).`);
  }
  const mp3Buf = Buffer.from(await res.arrayBuffer());
  return await convertAudioToPttOpus(mp3Buf, 'audio/mpeg');
}
