import axios from 'axios';
import { execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { ttdl, igdl, igdl2, fbdl, fbdl2, ytsearch } from 'ruhend-scraper';
import { Ytdl, chooseFormat } from '@distube/ytdl-core';

const execFileAsync = promisify(execFile);
const ytdl = new Ytdl();

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
};

const WHATSAPP_HEADERS = {
  'User-Agent': 'WhatsApp/2.23.20.0',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
};

function getDownloaderKey() {
  return process.env.DOWNLOADER_API_KEY || '';
}

function getDownloaderBase() {
  return process.env.DOWNLOADER_API_BASE || 'https://api.ryzendesu.vip/api/downloader';
}

export function extractFirstUrl(input = '') {
  const m = String(input || '').match(/https?:\/\/[^\s<>()]+/i);
  if (!m) return '';
  return m[0].replace(/[),.;!?\]"']+$/, '');
}

function decodeHtmlUrl(raw = '') {
  return String(raw || '')
    .replace(/\\u002F/gi, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u003D/gi, '=')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .trim();
}

function detectMediaType(url, fallback = 'video') {
  if (!url || typeof url !== 'string') return fallback;
  const lower = url.toLowerCase();
  if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(lower)) return 'image';
  if (/\.(mp3|m4a|ogg|opus|wav)(\?|$)/i.test(lower)) return 'audio';
  if (/\.(mp4|mov|webm)(\?|$)/i.test(lower)) return 'video';
  if (/mime_type=video|capcutvod\.com|\.mp4/i.test(lower)) return 'video';
  if (/mime_type=image/i.test(lower)) return 'image';
  return fallback;
}

function extractMetaTag(html, propertyName) {
  const esc = propertyName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const r1 = new RegExp(
    `<meta[^>]+(?:property|name)=["']${esc}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const r2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${esc}["']`,
    'i'
  );
  const m = html.match(r1) || html.match(r2);
  return m?.[1] ? decodeHtmlUrl(m[1]) : '';
}

function dedupeMediaItems(items = []) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const cleanUrl = decodeHtmlUrl(item?.url || '');
    if (!cleanUrl || !cleanUrl.startsWith('http')) continue;
    // Deduplicate exact URLs and identical CDN path ignoring volatile tokens when applicable
    const canonical = cleanUrl.split('#')[0];
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    out.push({
      url: cleanUrl,
      type: item.type || detectMediaType(cleanUrl, 'video'),
      ...(item.fallbackUrl ? { fallbackUrl: decodeHtmlUrl(item.fallbackUrl) } : {}),
    });
  }
  return out;
}

// ==========================================
// PINTEREST DOWNLOADER (Foto, Video & Carousel)
// ==========================================
function isIgnoredPinterestAsset(url = '') {
  return (
    !url ||
    /d53b014d86a6b6761bf649a0ed813c2b/i.test(url) ||
    /\/static\/|favicon|webapp|75x75|30x30|140x140/i.test(url)
  );
}

async function downloadPinterestDirect(url) {
  const headerSets = [
    WHATSAPP_HEADERS,
    {
      ...BROWSER_HEADERS,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  ];

  for (const headers of headerSets) {
    try {
      const pageResp = await axios.get(url, {
        maxRedirects: 8,
        timeout: 18000,
        headers,
      });

      const html = typeof pageResp.data === 'string' ? pageResp.data : '';
      if (!html) continue;

      const items = [];
      const ogTitle = extractMetaTag(html, 'og:title');
      const title = ogTitle ? `Pinterest: ${ogTitle.slice(0, 80)}` : 'Pinterest Media';

      // 1. Video pin check (og:video atau v*.pinimg.com/*.mp4)
      const ogVideo = extractMetaTag(html, 'og:video:secure_url') || extractMetaTag(html, 'og:video');
      if (ogVideo && ogVideo.includes('.mp4')) {
        items.push({ url: ogVideo, type: 'video' });
      }
      const videoMatches = html.match(/https:\/\/v[0-9]*\.pinimg\.com\/videos\/[^"'\s\\<>()]+\.mp4/gi) || [];
      if (!items.length && videoMatches.length > 0) {
        // Ambil 720p/terbaik dulu
        const bestVid = videoMatches.find((u) => /720p|mc\/hls|v720/i.test(u)) || videoMatches[0];
        items.push({ url: bestVid, type: 'video' });
      }
      if (items.length) {
        return { ok: true, platform: 'pinterest', title, items: dedupeMediaItems(items) };
      }

      // 2. Story / Carousel pin (beberapa slide di story_pin_data / pages)
      const storyMatch = html.match(/"story_pin_data"\s*:\s*\{[\s\S]{0,25000}?"pages"\s*:\s*\[([\s\S]{0,20000}?)\]/i);
      if (storyMatch?.[1]) {
        const slideUrls =
          storyMatch[1].match(/https:\/\/i\.pinimg\.com\/originals\/[^"'\s\\<>()]+\.(jpg|jpeg|png|webp)/gi) ||
          storyMatch[1].match(/https:\/\/i\.pinimg\.com\/736x\/[^"'\s\\<>()]+\.(jpg|jpeg|png|webp)/gi) ||
          [];
        for (const sUrl of slideUrls) {
          if (!isIgnoredPinterestAsset(sUrl)) {
            items.push({
              url: sUrl,
              type: 'image',
              fallbackUrl: sUrl.replace(/\/originals\//, '/736x/'),
            });
          }
        }
        const dedupedStory = dedupeMediaItems(items);
        if (dedupedStory.length) {
          return { ok: true, platform: 'pinterest', title, items: dedupedStory };
        }
      }

      // 3. Single high-res image pin (<link rel="preload" as="image"> + og:image)
      const preloadMatch = html.match(
        /<link[^>]+rel=["']preload["'][^>]+as=["']image["'][^>]+href=["'](https:\/\/i\.pinimg\.com\/[^"']+)["']/i
      );
      if (preloadMatch?.[1] && !isIgnoredPinterestAsset(preloadMatch[1])) {
        const primaryUrl = decodeHtmlUrl(preloadMatch[1]);
        const origUrl = primaryUrl.replace(/\/\d+x(?:_RS)?\//i, '/originals/');
        const fallbackUrl = primaryUrl.includes('/originals/')
          ? primaryUrl.replace('/originals/', '/736x/')
          : primaryUrl;
        return {
          ok: true,
          platform: 'pinterest',
          title,
          items: [{ url: origUrl, type: 'image', fallbackUrl }],
        };
      }

      const ogImg = extractMetaTag(html, 'og:image');
      if (ogImg && !isIgnoredPinterestAsset(ogImg)) {
        const origUrl = ogImg.replace(/\/\d+x(?:_RS)?\//i, '/originals/');
        return {
          ok: true,
          platform: 'pinterest',
          title,
          items: [{ url: origUrl, type: 'image', fallbackUrl: ogImg }],
        };
      }

      const origMatch = html.match(
        /https:\/\/i\.pinimg\.com\/originals\/[^"'\s\\<>()]+\.(jpg|jpeg|png|webp|gif)/i
      );
      if (origMatch?.[0] && !isIgnoredPinterestAsset(origMatch[0])) {
        const u = decodeHtmlUrl(origMatch[0]);
        return {
          ok: true,
          platform: 'pinterest',
          title,
          items: [{ url: u, type: 'image', fallbackUrl: u.replace('/originals/', '/736x/') }],
        };
      }

      const anyImg = html.match(
        /https:\/\/i\.pinimg\.com\/(?:736x|564x|474x)\/[^"'\s\\<>()]+\.(jpg|jpeg|png|webp)/i
      );
      if (anyImg?.[0] && !isIgnoredPinterestAsset(anyImg[0])) {
        return {
          ok: true,
          platform: 'pinterest',
          title,
          items: [{ url: decodeHtmlUrl(anyImg[0]), type: 'image' }],
        };
      }
    } catch (err) {
      console.warn('[Downloader:pinterest:direct]', err?.message || err);
    }
  }
  return null;
}

// ==========================================
// CAPCUT DOWNLOADER (Template link + share link)
// ==========================================
async function downloadCapcutDirect(url) {
  const headerSets = [
    {
      ...BROWSER_HEADERS,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    WHATSAPP_HEADERS,
  ];

  for (const headers of headerSets) {
    try {
      const resp = await axios.get(url, {
        maxRedirects: 10,
        timeout: 18000,
        headers,
      });
      const html = typeof resp.data === 'string' ? resp.data : '';
      if (!html) continue;

      const ogTitle = extractMetaTag(html, 'og:title');
      const title = ogTitle ? `CapCut: ${ogTitle.slice(0, 80)}` : 'CapCut Video';

      // 1. og:video meta tag (sering memakai URL capcutvod.com tanpa .mp4 di ujung!)
      const ogVid = extractMetaTag(html, 'og:video:secure_url') || extractMetaTag(html, 'og:video');
      if (ogVid && ogVid.startsWith('http')) {
        return {
          ok: true,
          platform: 'capcut',
          title,
          items: [{ url: ogVid, type: 'video' }],
        };
      }

      // 2. JSON fields inside CapCut SSR payload ("video_url", "playUrl", "play_url", "download_url")
      const jsonVidMatch =
        html.match(/"video_url"\s*:\s*"(https?:[^"]+)"/i) ||
        html.match(/"playUrl"\s*:\s*"(https?:[^"]+)"/i) ||
        html.match(/"play_url"\s*:\s*"(https?:[^"]+)"/i) ||
        html.match(/"download_url"\s*:\s*"(https?:[^"]+)"/i) ||
        html.match(/"videoUrl"\s*:\s*"(https?:[^"]+)"/i);
      if (jsonVidMatch?.[1]) {
        return {
          ok: true,
          platform: 'capcut',
          title,
          items: [{ url: decodeHtmlUrl(jsonVidMatch[1]), type: 'video' }],
        };
      }

      // 3. Direct capcutvod / mp4 URL match
      const vodMatch =
        html.match(/https?:\/\/[^"'\s\\<>()]*capcutvod\.com[^"'\s\\<>()]*/i) ||
        html.match(/https?:\/\/[^"'\s\\<>()]+\.mp4[^"'\s\\<>()]*/i);
      if (vodMatch?.[0]) {
        return {
          ok: true,
          platform: 'capcut',
          title,
          items: [{ url: decodeHtmlUrl(vodMatch[0]), type: 'video' }],
        };
      }
    } catch (err) {
      console.warn('[Downloader:capcut:direct]', err?.message || err);
    }
  }
  return null;
}

// ==========================================
// X / TWITTER DOWNLOADER
// ==========================================
async function downloadTwitterFx(url) {
  try {
    const m = url.match(/(?:twitter\.com|x\.com)\/([^/]+)\/status\/(\d+)/i);
    if (!m) return null;
    const [, user, id] = m;
    const resp = await axios.get(`https://api.fxtwitter.com/${user}/status/${id}`, {
      timeout: 15000,
      headers: BROWSER_HEADERS,
    });
    const tweet = resp.data?.tweet;
    if (!tweet) return null;

    const items = [];
    if (Array.isArray(tweet.media?.videos)) {
      for (const v of tweet.media.videos) {
        if (v.url) items.push({ url: v.url, type: 'video' });
      }
    }
    if (Array.isArray(tweet.media?.photos)) {
      for (const p of tweet.media.photos) {
        if (p.url) items.push({ url: p.url, type: 'image' });
      }
    }
    if (!items.length && Array.isArray(tweet.media?.all)) {
      for (const a of tweet.media.all) {
        if (a.url) items.push({ url: a.url, type: a.type === 'photo' ? 'image' : 'video' });
      }
    }
    if (items.length) {
      return {
        ok: true,
        platform: 'x',
        title: tweet.text || `X / Twitter @${user}`,
        items: dedupeMediaItems(items),
      };
    }
  } catch (err) {
    console.warn('[Downloader:x:fxtwitter]', err?.message || err);
  }
  return null;
}

// ==========================================
// INSTAGRAM DOWNLOADER (Reels, Video, Single Photo & Full Carousel)
// ==========================================
function extractInstagramEmbedItems(html = '') {
  const items = [];

  // 1. Jika carousel (edge_sidecar_to_children) -> ambil SEMUA slide foto/video secara berurutan
  const sidecarMatch = html.match(/"edge_sidecar_to_children"\s*:\s*\{\s*"edges"\s*:\s*\[([\s\S]*?)\]\s*\}/);
  if (sidecarMatch?.[1]) {
    const rawBlock = sidecarMatch[1];
    // Pisahkan per node agar video & thumbnail video tidak dobel
    const nodeChunks = rawBlock.split(/"node"\s*:\s*\{/).slice(1);
    for (const chunk of nodeChunks) {
      const isVid = /"is_video"\s*:\s*true/i.test(chunk);
      const vidM = chunk.match(/"video_url"\s*:\s*"([^"]+)"/);
      if (isVid && vidM?.[1]) {
        items.push({ url: decodeHtmlUrl(vidM[1]), type: 'video' });
        continue;
      }
      const dispM = chunk.match(/"display_url"\s*:\s*"([^"]+)"/);
      if (dispM?.[1]) {
        items.push({ url: decodeHtmlUrl(dispM[1]), type: 'image' });
      }
    }
  }

  // 2. Fallback: kumpulkan seluruh video_url & display_url atau EmbeddedMediaImage jika tidak pakai edge_sidecar_to_children
  if (!items.length) {
    const vids = [...html.matchAll(/"video_url"\s*:\s*"([^"]+)"/g)].map((m) => decodeHtmlUrl(m[1]));
    for (const v of vids) {
      items.push({ url: v, type: 'video' });
    }
    if (!items.length) {
      const imgs = [
        ...[...html.matchAll(/"display_url"\s*:\s*"([^"]+)"/g)].map((m) => decodeHtmlUrl(m[1])),
        ...[...html.matchAll(/class="EmbeddedMediaImage"[^>]+src="([^"]+)"/g)].map((m) => decodeHtmlUrl(m[1])),
      ];
      for (const img of imgs) {
        if (!/s150x150|profile_pic/i.test(img)) {
          items.push({ url: img, type: 'image' });
        }
      }
    }
  }

  return dedupeMediaItems(items);
}

async function resolveInstagramShareUrl(url) {
  if (!/instagram\.com\/share\//i.test(url)) return url;
  try {
    const resp = await axios.get(url, {
      maxRedirects: 8,
      timeout: 12000,
      headers: WHATSAPP_HEADERS,
    });
    return resp?.request?.res?.responseUrl || url;
  } catch {
    return url;
  }
}

async function downloadInstagramMulti(rawUrl) {
  const url = await resolveInstagramShareUrl(rawUrl);

  // 1. ruhend-scraper igdl & igdl2
  for (const fn of [igdl, igdl2]) {
    try {
      const res = await fn(url);
      const list = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
      const items = [];
      for (const item of list) {
        const mediaUrl = item?.url || item?.video || item?.image;
        if (mediaUrl) {
          items.push({
            url: mediaUrl,
            type: detectMediaType(mediaUrl, mediaUrl.includes('.mp4') ? 'video' : 'image'),
          });
        }
      }
      const deduped = dedupeMediaItems(items);
      if (deduped.length) {
        return { ok: true, platform: 'instagram', title: 'Instagram Downloader', items: deduped };
      }
    } catch (err) {
      console.warn('[Downloader:instagram:ruhend]', err?.message || err);
    }
  }

  const m = url.match(/instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);

  // 2. Fallback Instagram embed HTML (mendukung multi-foto carousel lengkap!)
  if (m?.[1]) {
    for (const suffix of ['embed/captioned/', 'embed/']) {
      try {
        const embedUrl = `https://www.instagram.com/p/${m[1]}/${suffix}`;
        const resp = await axios.get(embedUrl, { timeout: 15000, headers: BROWSER_HEADERS });
        const html = String(resp.data || '');
        const items = extractInstagramEmbedItems(html);
        if (items.length) {
          return {
            ok: true,
            platform: 'instagram',
            title: items[0].type === 'video' ? 'Instagram Video' : 'Instagram Photo',
            items,
          };
        }
      } catch (err) {
        console.warn('[Downloader:instagram:embed]', err?.message || err);
      }
    }
  }

  // 3. Fallback WhatsApp crawler UA pada URL IG langsung (untuk Reels / Post publik)
  try {
    const resp = await axios.get(url, { maxRedirects: 6, timeout: 15000, headers: WHATSAPP_HEADERS });
    const html = String(resp.data || '');
    const ogVid = extractMetaTag(html, 'og:video:secure_url') || extractMetaTag(html, 'og:video');
    if (ogVid) {
      return {
        ok: true,
        platform: 'instagram',
        title: 'Instagram Video',
        items: [{ url: ogVid, type: 'video' }],
      };
    }
    const ogImg = extractMetaTag(html, 'og:image');
    if (ogImg && !/rsrc\.php|static\.cdninstagram/i.test(ogImg)) {
      return {
        ok: true,
        platform: 'instagram',
        title: 'Instagram Photo',
        items: [{ url: ogImg, type: 'image' }],
      };
    }
  } catch (err) {
    console.warn('[Downloader:instagram:wa-og]', err?.message || err);
  }

  // 4. Fallback ddinstagram proxy
  if (m?.[1]) {
    try {
      const ddUrl = `https://d.ddinstagram.com/p/${m[1]}`;
      const resp = await axios.get(ddUrl, { maxRedirects: 6, timeout: 15000, headers: WHATSAPP_HEADERS });
      const html = String(resp.data || '');
      const ogVid = extractMetaTag(html, 'og:video:secure_url') || extractMetaTag(html, 'og:video');
      if (ogVid) {
        return {
          ok: true,
          platform: 'instagram',
          title: 'Instagram Video',
          items: [{ url: ogVid, type: 'video' }],
        };
      }
      const ogImg = extractMetaTag(html, 'og:image');
      if (ogImg) {
        return {
          ok: true,
          platform: 'instagram',
          title: 'Instagram Photo',
          items: [{ url: ogImg, type: 'image' }],
        };
      }
    } catch (err) {
      console.warn('[Downloader:instagram:dd]', err?.message || err);
    }
  }

  return null;
}

// ==========================================
// FACEBOOK, YOUTUBE, SPOTIFY, GENERIC OG
// ==========================================
async function downloadFacebookMulti(url) {
  for (const fn of [fbdl, fbdl2]) {
    try {
      const res = await fn(url);
      const list = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
      const best =
        list.find((x) => /hd|720|1080/i.test(String(x?.resolution || ''))) ||
        list[0];
      const mediaUrl = best?.url || res?.hd || res?.sd || res?.url;
      if (mediaUrl) {
        return {
          ok: true,
          platform: 'facebook',
          title: res?.title || 'Facebook Video',
          items: [{ url: mediaUrl, type: 'video' }],
        };
      }
    } catch (err) {
      console.warn('[Downloader:facebook:ruhend]', err?.message || err);
    }
  }
  return null;
}

async function downloadYouTubeDirect(url, audioOnly = false) {
  try {
    const info = await ytdl.getInfo(url);
    const title = info.videoDetails?.title || 'YouTube Media';

    if (audioOnly) {
      const audioFmt = chooseFormat(info.formats, {
        filter: (f) => f.hasAudio && !f.hasVideo,
      });
      const fallbackFmt =
        audioFmt ||
        chooseFormat(info.formats, {
          filter: (f) => f.hasAudio,
        });
      if (fallbackFmt?.url) {
        return {
          ok: true,
          platform: 'youtube',
          title,
          items: [{ url: fallbackFmt.url, type: 'audio' }],
        };
      }
    } else {
      const vidFmt = chooseFormat(info.formats, {
        filter: (f) => f.hasVideo && f.hasAudio && f.container === 'mp4',
      });
      const anyVid =
        vidFmt ||
        chooseFormat(info.formats, {
          filter: (f) => f.hasVideo && f.hasAudio,
        });
      if (anyVid?.url) {
        return {
          ok: true,
          platform: 'youtube',
          title,
          items: [{ url: anyVid.url, type: 'video' }],
        };
      }
    }
  } catch (err) {
    console.warn('[Downloader:youtube:ytdl]', err?.message || err);
  }
  return null;
}

async function downloadSpotifyViaYt(url) {
  try {
    const oembed = await axios.get('https://open.spotify.com/oembed', {
      params: { url },
      timeout: 12000,
      headers: BROWSER_HEADERS,
    });
    const title = oembed.data?.title;
    if (!title) return null;

    const searchRes = await ytsearch(`${title} audio`);
    const firstVideo = searchRes?.video?.[0];
    if (!firstVideo?.url) return null;

    const ytAudio = await downloadYouTubeDirect(firstVideo.url, true);
    if (ytAudio?.ok) {
      return {
        ...ytAudio,
        platform: 'spotify',
        title: `Spotify: ${title}`,
      };
    }
  } catch (err) {
    console.warn('[Downloader:spotify]', err?.message || err);
  }
  return null;
}

async function downloadGenericOgMedia(platform, url) {
  for (const headers of [
    WHATSAPP_HEADERS,
    {
      ...BROWSER_HEADERS,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  ]) {
    try {
      const resp = await axios.get(url, {
        maxRedirects: 8,
        timeout: 18000,
        headers,
      });
      const html = String(resp.data || '');
      if (!html) continue;

      const ogVid = extractMetaTag(html, 'og:video:secure_url') || extractMetaTag(html, 'og:video');
      if (ogVid) {
        return {
          ok: true,
          platform,
          title: `${platform.toUpperCase()} Video`,
          items: [{ url: ogVid, type: 'video' }],
        };
      }

      const mp4Match =
        html.match(/["'](?:playAddr|video_url|videoUrl|contentUrl)["']\s*:\s*["'](https:[^"']+)["']/i) ||
        html.match(/https:\/\/[^"'\s\\<>()]+\.mp4[^"'\s\\<>()]*/i);

      if (mp4Match?.[1] || mp4Match?.[0]) {
        const mediaUrl = decodeHtmlUrl(mp4Match[1] || mp4Match[0]);
        return {
          ok: true,
          platform,
          title: `${platform.toUpperCase()} Video`,
          items: [{ url: mediaUrl, type: 'video' }],
        };
      }

      const ogImg = extractMetaTag(html, 'og:image');
      if (ogImg) {
        return {
          ok: true,
          platform,
          title: `${platform.toUpperCase()} Media`,
          items: [{ url: ogImg, type: 'image' }],
        };
      }
    } catch (err) {
      console.warn(`[Downloader:${platform}:og]`, err?.message || err);
    }
  }
  return null;
}

// ==========================================
// TIKTOK DOWNLOADER (Video No-WM + All Photo Slides)
// ==========================================
async function downloadTikTokMulti(url) {
  const normalizeTkUrl = (u = '') =>
    u.startsWith('/') ? `https://www.tikwm.com${u}` : u;

  try {
    const tkResp = await axios.post(
      'https://www.tikwm.com/api/',
      new URLSearchParams({ url, hd: '1' }),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...BROWSER_HEADERS,
        },
        timeout: 20000,
      }
    );
    const data = tkResp.data?.data;
    if (data) {
      if (Array.isArray(data.images) && data.images.length > 0) {
        return {
          ok: true,
          platform: 'tiktok',
          title: data.title || 'TikTok Photo Slide',
          items: data.images.map((img) => ({ url: normalizeTkUrl(img), type: 'image' })),
        };
      }
      const videoUrl = data.hdplay || data.play || data.wmplay;
      if (videoUrl) {
        return {
          ok: true,
          platform: 'tiktok',
          title: data.title || 'TikTok Video',
          items: [{ url: normalizeTkUrl(videoUrl), type: 'video' }],
        };
      }
    }
  } catch (err) {
    console.warn('[Downloader:tiktok:tikwm]', err?.message || err);
  }

  try {
    const r = await ttdl(url);
    if (Array.isArray(r?.images) && r.images.length > 0) {
      return {
        ok: true,
        platform: 'tiktok',
        title: r.title || 'TikTok Photo Slide',
        items: r.images.map((img) => ({ url: img, type: 'image' })),
      };
    }
    if (r?.video) {
      return {
        ok: true,
        platform: 'tiktok',
        title: r.title || 'TikTok Video',
        items: [{ url: r.video, type: 'video' }],
      };
    }
  } catch (err) {
    console.warn('[Downloader:tiktok:ruhend]', err?.message || err);
  }

  return downloadGenericOgMedia('tiktok', url);
}

/**
 * Download media tanpa watermark dari berbagai platform
 * Menggunakan DOWNLOADER_API_KEY (jika diisi) + scraper multi-provider bawaan
 */
export async function downloadMedia(platform, rawInput) {
  const apiKey = getDownloaderKey();
  const baseUrl = getDownloaderBase();
  const url = extractFirstUrl(rawInput);

  if (!url || !/^https?:\/\//i.test(url)) {
    return { ok: false, error: 'Gagal download: link tidak valid.' };
  }

  // 1. Jika user mengkonfigurasi DOWNLOADER_API_KEY, prioritaskan endpoint utama
  if (apiKey) {
    try {
      const endpointMap = {
        tiktok: 'ttdl',
        instagram: 'igdl',
        youtube: 'ytmp4',
        spotify: 'spotify',
        facebook: 'fbdl',
        threads: 'threads',
        x: 'twitter',
        capcut: 'capcut',
        am: 'alightmotion',
        pinterest: 'pinterest',
      };
      const ep = endpointMap[platform] || platform;
      const resp = await axios.get(`${baseUrl}/${ep}`, {
        params: { url, apikey: apiKey },
        headers: {
          'x-api-key': apiKey,
          Authorization: `Bearer ${apiKey}`,
          ...BROWSER_HEADERS,
        },
        timeout: 22000,
      });

      const payload = resp.data;
      const result = payload?.data || payload?.result || payload;

      const items = [];
      if (Array.isArray(result)) {
        for (const item of result) {
          const mediaUrl = item?.url || item?.video || item?.hd || item?.nowm || item?.image;
          if (mediaUrl) {
            items.push({
              url: mediaUrl,
              type: detectMediaType(mediaUrl, platform === 'pinterest' ? 'image' : 'video'),
            });
          }
        }
      } else if (result && typeof result === 'object') {
        const mediaUrl =
          result.hd ||
          result.nowm ||
          result.play ||
          result.video ||
          result.url ||
          result.download ||
          result.audio ||
          result.image;
        if (Array.isArray(result.images) && result.images.length > 0) {
          for (const img of result.images) {
            items.push({ url: img, type: 'image' });
          }
        } else if (mediaUrl) {
          items.push({
            url: mediaUrl,
            type:
              platform === 'spotify'
                ? 'audio'
                : detectMediaType(mediaUrl, platform === 'pinterest' ? 'image' : 'video'),
          });
        }
      }

      const deduped = dedupeMediaItems(items);
      if (deduped.length > 0) {
        return {
          ok: true,
          platform,
          title: result?.title || `Download ${platform.toUpperCase()}`,
          items: deduped,
        };
      }
    } catch (err) {
      console.warn(`[Downloader:${platform}:primary]`, err?.message || err);
    }
  }

  // 2. Platform-specific built-in downloaders (tanpa butuh API key)
  if (platform === 'tiktok') {
    const tkRes = await downloadTikTokMulti(url);
    if (tkRes?.ok) return tkRes;
  }

  if (platform === 'instagram') {
    const igRes = await downloadInstagramMulti(url);
    if (igRes?.ok) return igRes;
  }

  if (platform === 'facebook') {
    const fbRes = await downloadFacebookMulti(url);
    if (fbRes?.ok) return fbRes;
    const ogFb = await downloadGenericOgMedia('facebook', url);
    if (ogFb?.ok) return ogFb;
  }

  if (platform === 'youtube') {
    const ytRes = await downloadYouTubeDirect(url, false);
    if (ytRes?.ok) return ytRes;
  }

  if (platform === 'spotify') {
    const spRes = await downloadSpotifyViaYt(url);
    if (spRes?.ok) return spRes;
  }

  if (platform === 'x') {
    const xRes = await downloadTwitterFx(url);
    if (xRes?.ok) return xRes;
  }

  if (platform === 'pinterest') {
    const pinRes = await downloadPinterestDirect(url);
    if (pinRes?.ok) return pinRes;
  }

  if (platform === 'capcut') {
    const ccRes = await downloadCapcutDirect(url);
    if (ccRes?.ok) return ccRes;
  }

  if (platform === 'threads' || platform === 'am') {
    const ogRes = await downloadGenericOgMedia(platform, url);
    if (ogRes?.ok) return ogRes;
  }

  return { ok: false, error: 'Gagal download' };
}

function getPlatformReferer(mediaUrl = '') {
  if (/pinimg\.com/i.test(mediaUrl)) return 'https://www.pinterest.com/';
  if (/capcutvod\.com|capcut\.com/i.test(mediaUrl)) return 'https://www.capcut.com/';
  if (/instagram\.com|cdninstagram\.com|fbcdn\.net/i.test(mediaUrl)) return 'https://www.instagram.com/';
  if (/tiktok\.com|tiktokcdn|tikwm\.com/i.test(mediaUrl)) return 'https://www.tiktok.com/';
  return undefined;
}

export async function fetchMediaWithMeta(mediaUrl, fallbackUrl = null) {
  const tryFetch = async (targetUrl) => {
    const referer = getPlatformReferer(targetUrl);
    const resp = await axios.get(targetUrl, {
      responseType: 'arraybuffer',
      timeout: 45000,
      maxRedirects: 6,
      headers: {
        ...BROWSER_HEADERS,
        ...(referer ? { Referer: referer } : {}),
      },
    });
    const contentType = String(resp.headers?.['content-type'] || '').toLowerCase();
    const buffer = Buffer.from(resp.data);
    let detectedType = null;
    if (contentType.startsWith('image/')) detectedType = 'image';
    else if (contentType.startsWith('video/')) detectedType = 'video';
    else if (contentType.startsWith('audio/')) detectedType = 'audio';
    return { buffer, contentType, detectedType };
  };

  try {
    return await tryFetch(mediaUrl);
  } catch (err) {
    if (fallbackUrl && fallbackUrl !== mediaUrl) {
      return await tryFetch(fallbackUrl);
    }
    throw err;
  }
}

export async function fetchMediaBuffer(mediaUrl, fallbackUrl = null) {
  const res = await fetchMediaWithMeta(mediaUrl, fallbackUrl);
  return res.buffer;
}

/**
 * Konversi buffer video menjadi buffer MP3 untuk perintah .toaudio
 */
export async function videoBufferToAudio(videoBuffer) {
  const tmpDir = os.tmpdir();
  const id = `spiver_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const inPath = path.join(tmpDir, `${id}.mp4`);
  const outPath = path.join(tmpDir, `${id}.mp3`);

  try {
    await fs.writeFile(inPath, videoBuffer);
    await execFileAsync('ffmpeg', ['-y', '-i', inPath, '-vn', '-acodec', 'libmp3lame', '-q:a', '4', outPath], {
      timeout: 30000,
    });
    const audioBuf = await fs.readFile(outPath);
    return { ok: true, buffer: audioBuf };
  } catch (err) {
    console.error('[toaudio] ffmpeg error:', err?.message || err);
    return {
      ok: false,
      error: 'Gagal konversi video ke audio (pastikan ffmpeg tersedia di server).',
    };
  } finally {
    await fs.unlink(inPath).catch(() => {});
    await fs.unlink(outPath).catch(() => {});
  }
}
