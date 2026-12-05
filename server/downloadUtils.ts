import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const UA = 'SmileyHost-SmileMD/1.0 (https://github.com/javiel628/sm-host)';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_BYTES = 45 * 1024 * 1024;
const MAX_APK_BYTES = 35 * 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

let cachedSoundCloudClientId: { value: string; fetchedAt: number } | null = null;

function sanitizeFileName(name: string, fallback = 'download'): string {
  const clean = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
  return clean || fallback;
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

async function fetchBufferWithLimit(
  url: string,
  maxBytes: number,
  headers: Record<string, string> = {},
  timeoutMs = 30000
): Promise<Buffer> {
  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, ...headers },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`Download failed (HTTP ${res.status}).`);
  }
  const lenHeader = Number(res.headers.get('content-length') || 0);
  if (lenHeader > maxBytes) {
    throw new Error(`File exceeds limit (${(lenHeader / (1024 * 1024)).toFixed(1)} MB).`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) {
    throw new Error(`File exceeds limit (${(buf.length / (1024 * 1024)).toFixed(1)} MB).`);
  }
  if (buf.length === 0) {
    throw new Error('Downloaded file was empty.');
  }
  return buf;
}

async function getSoundCloudClientId(forceRefresh = false): Promise<string> {
  if (
    !forceRefresh &&
    cachedSoundCloudClientId &&
    Date.now() - cachedSoundCloudClientId.fetchedAt < 30 * 60 * 1000
  ) {
    return cachedSoundCloudClientId.value;
  }

  const homeRes = await fetch('https://soundcloud.com/', {
    headers: { 'User-Agent': BROWSER_UA },
    signal: AbortSignal.timeout(10000),
  });
  if (!homeRes.ok) {
    throw new Error(`SoundCloud homepage returned HTTP ${homeRes.status}.`);
  }
  const html = await homeRes.text();
  const scripts = [...html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)].map(
    (m) => m[1]
  );

  for (const scriptUrl of scripts.slice(-6).reverse()) {
    const jsRes = await fetch(scriptUrl, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(10000),
    });
    if (!jsRes.ok) continue;
    const js = await jsRes.text();
    const match = js.match(/client_id:"([a-zA-Z0-9]{32})"/);
    if (match?.[1]) {
      cachedSoundCloudClientId = { value: match[1], fetchedAt: Date.now() };
      return match[1];
    }
  }

  throw new Error('Could not obtain SoundCloud public client_id.');
}

interface SoundCloudTrack {
  id?: number;
  title?: string;
  duration?: number;
  permalink_url?: string;
  artwork_url?: string;
  policy?: string;
  user?: { username?: string };
  media?: {
    transcodings?: Array<{
      url?: string;
      preset?: string;
      format?: { protocol?: string; mime_type?: string };
    }>;
  };
}

function getPlayableTranscodings(track: SoundCloudTrack) {
  const list = (track.media?.transcodings ?? []).filter(
    (t) =>
      t.url &&
      (t.format?.protocol === 'progressive' || t.format?.protocol === 'hls') &&
      t.format?.mime_type !== 'audio/mpegurl'
  );
  const rank = (t: (typeof list)[number]) => {
    if (t.format?.protocol === 'progressive' && t.format?.mime_type?.includes('mpeg')) return 0;
    if (t.format?.protocol === 'progressive') return 1;
    if (t.format?.protocol === 'hls' && t.format?.mime_type?.includes('mp4')) return 2;
    if (t.format?.protocol === 'hls' && t.format?.mime_type?.includes('mpeg')) return 3;
    return 4;
  };
  return list.sort((a, b) => rank(a) - rank(b));
}

function pickBestTranscoding(track: SoundCloudTrack) {
  return getPlayableTranscodings(track)[0] ?? null;
}

async function convertStreamUrlToMp3(streamUrl: string): Promise<Buffer> {
  const outPath = path.join(os.tmpdir(), `smile_sc_${crypto.randomUUID()}.mp3`);
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        streamUrl,
        '-t',
        '600',
        '-vn',
        '-acodec',
        'libmp3lame',
        '-b:a',
        '128k',
        outPath,
      ],
      { timeout: 45000 }
    );
    const buf = await fs.readFile(outPath);
    if (buf.length > MAX_AUDIO_BYTES) {
      throw new Error('Converted MP3 exceeds 25 MB WhatsApp limit.');
    }
    return buf;
  } finally {
    await fs.rm(outPath, { force: true }).catch(() => {});
  }
}

async function tryDownloadFromSoundCloud(queryOrUrl: string): Promise<{
  title: string;
  artist: string;
  durationSec: number;
  source: 'SoundCloud';
  sourceUrl: string;
  artworkUrl?: string;
  audioBuffer: Buffer;
  fileName: string;
} | null> {
  let cid = await getSoundCloudClientId();
  const isScUrl = /^https?:\/\/(www\.|m\.|on\.)?soundcloud\.com\//i.test(queryOrUrl.trim());

  const fetchTracks = async (clientId: string): Promise<SoundCloudTrack[]> => {
    if (isScUrl) {
      const res = await fetch(
        `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(queryOrUrl.trim())}&client_id=${clientId}`,
        { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(10000) }
      );
      if (res.status === 401 || res.status === 403) {
        throw new Error('SC_AUTH_EXPIRED');
      }
      if (!res.ok) return [];
      const item = (await res.json()) as SoundCloudTrack & { tracks?: SoundCloudTrack[] };
      if (Array.isArray(item.tracks)) return item.tracks;
      return item.id ? [item] : [];
    }

    const res = await fetch(
      `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(queryOrUrl.trim())}&client_id=${clientId}&limit=10`,
      { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(10000) }
    );
    if (res.status === 401 || res.status === 403) {
      throw new Error('SC_AUTH_EXPIRED');
    }
    if (!res.ok) return [];
    const data = (await res.json()) as { collection?: SoundCloudTrack[] };
    return data.collection ?? [];
  };

  let tracks: SoundCloudTrack[] = [];
  try {
    tracks = await fetchTracks(cid);
  } catch (err) {
    if (err instanceof Error && err.message === 'SC_AUTH_EXPIRED') {
      cid = await getSoundCloudClientId(true);
      tracks = await fetchTracks(cid);
    } else {
      throw err;
    }
  }

  const usable = tracks
    .filter((t) => {
      const dur = t.duration ?? 0;
      return dur > 5000 && dur <= 12 * 60 * 1000 && Boolean(pickBestTranscoding(t));
    })
    .sort((a, b) => {
      const aFull = (a.duration ?? 0) > 45000 ? 1 : 0;
      const bFull = (b.duration ?? 0) > 45000 ? 1 : 0;
      return bFull - aFull;
    });

  for (const track of usable.slice(0, 4)) {
    const candidates = getPlayableTranscodings(track);
    for (const tc of candidates) {
      if (!tc.url) continue;
      try {
        const streamInfoRes = await fetch(`${tc.url}?client_id=${cid}`, {
          headers: { 'User-Agent': BROWSER_UA },
          signal: AbortSignal.timeout(10000),
        });
        if (!streamInfoRes.ok) continue;
        const streamInfo = (await streamInfoRes.json()) as { url?: string };
        if (!streamInfo.url) continue;

        let audioBuffer: Buffer;
        if (tc.format?.protocol === 'progressive' && tc.format?.mime_type?.includes('mpeg')) {
          audioBuffer = await fetchBufferWithLimit(streamInfo.url, MAX_AUDIO_BYTES, {}, 35000);
        } else {
          audioBuffer = await convertStreamUrlToMp3(streamInfo.url);
        }

        const title = track.title || queryOrUrl;
        const artist = track.user?.username || 'Unknown Artist';
        const artworkUrl = track.artwork_url
          ? track.artwork_url.replace('-large.', '-t500x500.')
          : undefined;

        return {
          title,
          artist,
          durationSec: Math.round((track.duration ?? 0) / 1000),
          source: 'SoundCloud',
          sourceUrl: track.permalink_url || 'https://soundcloud.com',
          artworkUrl,
          audioBuffer,
          fileName: `${sanitizeFileName(`${artist} - ${title}`)}.mp3`,
        };
      } catch {
        continue;
      }
    }
  }

  return null;
}

async function tryDownloadFromAudius(query: string): Promise<{
  title: string;
  artist: string;
  durationSec: number;
  source: 'Audius';
  sourceUrl: string;
  artworkUrl?: string;
  audioBuffer: Buffer;
  fileName: string;
} | null> {
  const res = await fetch(
    `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(query.trim())}&app_name=smilemd`,
    { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) }
  );
  if (!res.ok) return null;
  const json = (await res.json()) as {
    data?: Array<{
      id?: string;
      title?: string;
      duration?: number;
      permalink?: string;
      artwork?: { '480x480'?: string; '150x150'?: string };
      user?: { name?: string };
    }>;
  };
  const track = json.data?.find((t) => t.id && (t.duration ?? 0) > 5 && (t.duration ?? 0) <= 720);
  if (!track?.id) return null;

  const streamUrl = `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(track.id)}/stream?app_name=smilemd`;
  const audioBuffer = await fetchBufferWithLimit(streamUrl, MAX_AUDIO_BYTES, {}, 35000);
  const title = track.title || query;
  const artist = track.user?.name || 'Audius Artist';
  return {
    title,
    artist,
    durationSec: track.duration ?? 0,
    source: 'Audius',
    sourceUrl: track.permalink ? `https://audius.co${track.permalink}` : 'https://audius.co',
    artworkUrl: track.artwork?.['480x480'] || track.artwork?.['150x150'],
    audioBuffer,
    fileName: `${sanitizeFileName(`${artist} - ${title}`)}.mp3`,
  };
}

export async function downloadSongAudio(queryOrUrl: string): Promise<{
  title: string;
  artist: string;
  durationSec: number;
  source: 'SoundCloud' | 'Audius';
  sourceUrl: string;
  artworkUrl?: string;
  audioBuffer: Buffer;
  fileName: string;
}> {
  const scResult = await tryDownloadFromSoundCloud(queryOrUrl).catch(() => null);
  if (scResult) return scResult;

  const audiusResult = await tryDownloadFromAudius(queryOrUrl).catch(() => null);
  if (audiusResult) return audiusResult;

  throw new Error(`No downloadable track found for "${queryOrUrl}".`);
}

let tikwmQueue: Promise<unknown> = Promise.resolve();
let lastTikwmAt = 0;

async function fetchTikWmMeta(cleanUrl: string) {
  const run = async () => {
    const waitMs = Math.max(0, 1250 - (Date.now() - lastTikwmAt));
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
    lastTikwmAt = Date.now();

    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(
        `https://www.tikwm.com/api/?url=${encodeURIComponent(cleanUrl)}&hd=1`,
        { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(15000) }
      );
      if (!res.ok) throw new Error(`TikTok API failed (HTTP ${res.status}).`);
      const json = (await res.json()) as {
        code?: number;
        msg?: string;
        data?: {
          id?: string;
          title?: string;
          duration?: number;
          play?: string;
          hdplay?: string;
          wmplay?: string;
          music?: string;
          author?: { nickname?: string; unique_id?: string };
        };
      };
      if (json.code === -1 && /limit/i.test(json.msg || '') && attempt === 0) {
        await new Promise((r) => setTimeout(r, 1300));
        lastTikwmAt = Date.now();
        continue;
      }
      return json;
    }
    throw new Error('TikTok API rate limit reached. Try again in a moment.');
  };

  const task = tikwmQueue.then(run, run);
  tikwmQueue = task.catch(() => {});
  return task;
}

export async function downloadTikTokMedia(
  rawUrl: string,
  mode: 'video' | 'audio'
): Promise<{
  title: string;
  author: string;
  durationSec: number;
  mediaBuffer: Buffer;
  fileName: string;
}> {
  const cleanUrl = rawUrl.trim();
  if (!/^https?:\/\/([a-z0-9-]+\.)?tiktok\.com\//i.test(cleanUrl)) {
    throw new Error('Provide a valid TikTok URL (e.g. https://www.tiktok.com/... or https://vm.tiktok.com/...).');
  }

  const json = await fetchTikWmMeta(cleanUrl);

  if (json.code !== 0 || !json.data) {
    throw new Error(json.msg || 'Could not resolve TikTok video.');
  }

  const data = json.data;
  const author = data.author?.nickname || data.author?.unique_id || 'TikTok Creator';
  const title = (data.title || 'TikTok Video').trim().slice(0, 140);

  if (mode === 'audio') {
    if (!data.music) throw new Error('Audio track is unavailable for this TikTok.');
    const mediaBuffer = await fetchBufferWithLimit(data.music, MAX_AUDIO_BYTES, {}, 35000);
    return {
      title,
      author,
      durationSec: data.duration ?? 0,
      mediaBuffer,
      fileName: `${sanitizeFileName(title, 'tiktok-audio')}.mp3`,
    };
  }

  const videoUrl = data.hdplay || data.play || data.wmplay;
  if (!videoUrl) throw new Error('Video stream is unavailable for this TikTok.');

  let mediaBuffer: Buffer;
  try {
    mediaBuffer = await fetchBufferWithLimit(videoUrl, MAX_VIDEO_BYTES, {}, 40000);
  } catch (err) {
    if (data.play && videoUrl !== data.play) {
      mediaBuffer = await fetchBufferWithLimit(data.play, MAX_VIDEO_BYTES, {}, 40000);
    } else {
      throw err;
    }
  }

  return {
    title,
    author,
    durationSec: data.duration ?? 0,
    mediaBuffer,
    fileName: `${sanitizeFileName(title, 'tiktok-video')}.mp4`,
  };
}

export async function searchYouTubeVideos(
  query: string
): Promise<{ text: string; thumbUrl?: string }> {
  const res = await fetch(
    `https://www.youtube.com/results?search_query=${encodeURIComponent(query.trim())}`,
    {
      headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(10000),
    }
  );
  if (!res.ok) throw new Error(`YouTube search failed (HTTP ${res.status}).`);
  const html = await res.text();
  const match = html.match(/var ytInitialData = (\{.+?\});<\/script>/);
  if (!match?.[1]) {
    throw new Error('Could not parse YouTube search results.');
  }

  const data = JSON.parse(match[1]) as {
    contents?: {
      twoColumnSearchResultsRenderer?: {
        primaryContents?: {
          sectionListRenderer?: {
            contents?: Array<{
              itemSectionRenderer?: {
                contents?: Array<{
                  videoRenderer?: {
                    videoId?: string;
                    title?: { runs?: Array<{ text?: string }> };
                    lengthText?: { simpleText?: string };
                    ownerText?: { runs?: Array<{ text?: string }> };
                    viewCountText?: { simpleText?: string };
                    thumbnail?: { thumbnails?: Array<{ url?: string }> };
                  };
                }>;
              };
            }>;
          };
        };
      };
    };
  };

  const sections =
    data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ?? [];
  const videos = sections
    .flatMap((s) => s.itemSectionRenderer?.contents ?? [])
    .map((c) => c.videoRenderer)
    .filter((v): v is NonNullable<typeof v> => Boolean(v?.videoId))
    .slice(0, 5);

  if (!videos.length) {
    throw new Error(`No YouTube results found for "${query}".`);
  }

  const lines = videos.map((v, idx) => {
    const title = v.title?.runs?.map((r) => r.text).join('') || 'YouTube Video';
    const channel = v.ownerText?.runs?.[0]?.text || 'Unknown Channel';
    const dur = v.lengthText?.simpleText || 'LIVE';
    const views = v.viewCountText?.simpleText ? ` · ${v.viewCountText.simpleText}` : '';
    return `${idx + 1}. *${title}*\n   ${channel} · ${dur}${views}\n   https://youtu.be/${v.videoId}`;
  });

  const thumbUrl = videos[0]?.thumbnail?.thumbnails?.slice(-1)[0]?.url;
  return {
    text: `*YouTube Search: ${query.trim()}*\n\n${lines.join('\n\n')}`,
    thumbUrl,
  };
}

export async function downloadApkPackage(query: string): Promise<{
  name: string;
  packageName: string;
  version: string;
  summary: string;
  source: 'F-Droid' | 'GitHub Releases';
  downloadUrl: string;
  apkBuffer?: Buffer;
  fileName: string;
  sizeNote: string;
}> {
  // 1. Try F-Droid open-source Android repository
  const fdRes = await fetch(
    `https://search.f-droid.org/api/search_apps?q=${encodeURIComponent(query.trim())}`,
    { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) }
  ).catch(() => null);

  if (fdRes?.ok) {
    const fdJson = (await fdRes.json()) as {
      apps?: Array<{ name?: string; summary?: string; url?: string }>;
    };
    const hit = fdJson.apps?.[0];
    const pkg = hit?.url?.split('/packages/')[1]?.replace(/\/+$/, '');
    if (pkg) {
      const pkgRes = await fetch(
        `https://f-droid.org/api/v1/packages/${encodeURIComponent(pkg)}`,
        { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) }
      ).catch(() => null);

      if (pkgRes?.ok) {
        const pkgInfo = (await pkgRes.json()) as {
          suggestedVersionCode?: number;
          packages?: Array<{ versionName?: string; versionCode?: number }>;
        };
        const verCode = pkgInfo.suggestedVersionCode || pkgInfo.packages?.[0]?.versionCode;
        const verName =
          pkgInfo.packages?.find((p) => p.versionCode === verCode)?.versionName ||
          String(verCode || 'latest');

        if (verCode) {
          const downloadUrl = `https://f-droid.org/repo/${pkg}_${verCode}.apk`;
          const headRes = await fetch(downloadUrl, {
            method: 'HEAD',
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(8000),
          }).catch(() => null);
          const contentLen = Number(headRes?.headers.get('content-length') || 0);
          const fileName = `${sanitizeFileName(hit?.name || pkg, pkg)}_v${verName}.apk`;

          if (contentLen > 0 && contentLen <= MAX_APK_BYTES) {
            const apkBuffer = await fetchBufferWithLimit(downloadUrl, MAX_APK_BYTES, { 'User-Agent': UA }, 45000);
            return {
              name: hit?.name || pkg,
              packageName: pkg,
              version: verName,
              summary: hit?.summary || 'Open-source Android application via F-Droid.',
              source: 'F-Droid',
              downloadUrl,
              apkBuffer,
              fileName,
              sizeNote: `${(apkBuffer.length / (1024 * 1024)).toFixed(2)} MB`,
            };
          }

          return {
            name: hit?.name || pkg,
            packageName: pkg,
            version: verName,
            summary: hit?.summary || 'Open-source Android application via F-Droid.',
            source: 'F-Droid',
            downloadUrl,
            fileName,
            sizeNote: contentLen
              ? `${(contentLen / (1024 * 1024)).toFixed(1)} MB (too large for direct chat upload — use link)`
              : 'Use direct download link',
          };
        }
      }
    }
  }

  // 2. Fallback: search GitHub releases for Android APKs
  const ghSearch = await fetch(
    `https://api.github.com/search/repositories?q=${encodeURIComponent(query.trim() + ' android apk')}&sort=stars&per_page=5`,
    { headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) }
  );
  if (ghSearch.ok) {
    const ghData = (await ghSearch.json()) as {
      items?: Array<{ full_name?: string; name?: string; description?: string }>;
    };
    for (const repo of ghData.items ?? []) {
      if (!repo.full_name) continue;
      const relRes = await fetch(
        `https://api.github.com/repos/${repo.full_name}/releases/latest`,
        { headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) }
      ).catch(() => null);
      if (!relRes?.ok) continue;
      const rel = (await relRes.json()) as {
        tag_name?: string;
        assets?: Array<{ name?: string; size?: number; browser_download_url?: string }>;
      };
      const apkAsset = rel.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk') && a.browser_download_url);
      if (!apkAsset?.browser_download_url) continue;

      const size = apkAsset.size ?? 0;
      const fileName = sanitizeFileName(apkAsset.name || `${repo.name}.apk`, 'app.apk');
      if (size > 0 && size <= MAX_APK_BYTES) {
        const apkBuffer = await fetchBufferWithLimit(
          apkAsset.browser_download_url,
          MAX_APK_BYTES,
          { 'User-Agent': UA },
          45000
        );
        return {
          name: repo.name || repo.full_name,
          packageName: repo.full_name,
          version: rel.tag_name || 'latest',
          summary: repo.description || 'Android APK from GitHub Releases.',
          source: 'GitHub Releases',
          downloadUrl: apkAsset.browser_download_url,
          apkBuffer,
          fileName,
          sizeNote: `${(apkBuffer.length / (1024 * 1024)).toFixed(2)} MB`,
        };
      }

      return {
        name: repo.name || repo.full_name,
        packageName: repo.full_name,
        version: rel.tag_name || 'latest',
        summary: repo.description || 'Android APK from GitHub Releases.',
        source: 'GitHub Releases',
        downloadUrl: apkAsset.browser_download_url,
        fileName,
        sizeNote: size
          ? `${(size / (1024 * 1024)).toFixed(1)} MB (exceeds 35 MB chat limit — use link)`
          : 'Use direct download link',
      };
    }
  }

  throw new Error(`No downloadable APK found for "${query}".`);
}

export async function searchAndDownloadImages(
  query: string,
  count = 3
): Promise<Array<{ buffer: Buffer; title: string; sourceUrl: string }>> {
  const results: Array<{ buffer: Buffer; title: string; sourceUrl: string }> = [];

  const wikiUrl =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
    `&gsrsearch=${encodeURIComponent(`filetype:bitmap ${query.trim()}`)}` +
    `&gsrnamespace=6&gsrlimit=10&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1280&format=json`;

  const wikiRes = await fetch(wikiUrl, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);

  if (wikiRes?.ok) {
    const json = (await wikiRes.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{
              url?: string;
              thumburl?: string;
              mime?: string;
              descriptionurl?: string;
            }>;
          }
        >;
      };
    };

    const pages = Object.values(json.query?.pages ?? {});
    for (const page of pages) {
      if (results.length >= count) break;
      const info = page.imageinfo?.[0];
      const imgUrl = info?.thumburl || info?.url;
      const mime = info?.mime || '';
      if (!imgUrl || (!mime.includes('jpeg') && !mime.includes('png') && !mime.includes('webp'))) {
        continue;
      }
      try {
        const buffer = await fetchBufferWithLimit(imgUrl, MAX_IMAGE_BYTES, { 'User-Agent': UA }, 15000);
        results.push({
          buffer,
          title: (page.title || query).replace(/^File:/, '').replace(/\.[^.]+$/, ''),
          sourceUrl: info?.descriptionurl || imgUrl,
        });
      } catch {
        continue;
      }
    }
  }

  if (results.length === 0) {
    const ovRes = await fetch(
      `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query.trim())}&page_size=6`,
      { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }
    ).catch(() => null);

    if (ovRes?.ok) {
      const ov = (await ovRes.json()) as {
        results?: Array<{ url?: string; thumbnail?: string; title?: string; foreign_landing_url?: string }>;
      };
      for (const item of ov.results ?? []) {
        if (results.length >= count) break;
        const imgUrl = item.thumbnail || item.url;
        if (!imgUrl) continue;
        try {
          const buffer = await fetchBufferWithLimit(imgUrl, MAX_IMAGE_BYTES, { 'User-Agent': UA }, 15000);
          results.push({
            buffer,
            title: item.title || query,
            sourceUrl: item.foreign_landing_url || imgUrl,
          });
        } catch {
          continue;
        }
      }
    }
  }

  if (results.length === 0) {
    throw new Error(`No images found for "${query}".`);
  }

  return results;
}
