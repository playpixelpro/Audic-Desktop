import { proxyFetch } from '$lib/network';
import type { MetadataTrackItem } from '$lib/plugins/providers';

const YTM_BROWSE_URL =
    'https://music.youtube.com/youtubei/v1/browse?key=AIzaSyC9XL3ZjWddXya6X74dJoCTL-KLET5YdCE&prettyPrint=false';

const YTM_CLIENT_VERSION = '1.20241127.01.00';

const YTM_CONTEXT = {
    client: {
        clientName: 'WEB_REMIX',
        clientVersion: YTM_CLIENT_VERSION,
        hl: 'en',
        gl: 'US',
        userAgent:
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        platform: 'DESKTOP',
        musicAppInfo: {
            pwaInstallabilityStatus: 'PWA_INSTALLABILITY_STATUS_UNKNOWN',
        },
    },
};

const YTM_HEADERS: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-YouTube-Client-Name': '67',
    'X-YouTube-Client-Version': YTM_CLIENT_VERSION,
    Origin: 'https://music.youtube.com',
    Referer: 'https://music.youtube.com/',
};

// Official YouTube Music "Top 100 Songs Global" playlist browse ID
export const YTM_TOP_100_SONGS_BROWSE_ID = 'VLPL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i';
// Fallback: Official YouTube Music "Top 100 Music Videos Global" playlist browse ID
const YTM_TOP_100_VIDEOS_BROWSE_ID = 'VLPL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM';

export const DEFAULT_CHART_COUNTRY = 'PH';

export interface YouTubeChartCountry {
    code: string;
    name: string;
}

export const YOUTUBE_CHART_COUNTRIES: YouTubeChartCountry[] = [
    { code: 'PH', name: 'Philippines' },
    { code: 'ZZ', name: 'Global' },
    { code: 'AR', name: 'Argentina' },
    { code: 'AU', name: 'Australia' },
    { code: 'AT', name: 'Austria' },
    { code: 'BE', name: 'Belgium' },
    { code: 'BR', name: 'Brazil' },
    { code: 'CA', name: 'Canada' },
    { code: 'CL', name: 'Chile' },
    { code: 'CO', name: 'Colombia' },
    { code: 'CZ', name: 'Czechia' },
    { code: 'DK', name: 'Denmark' },
    { code: 'EG', name: 'Egypt' },
    { code: 'FI', name: 'Finland' },
    { code: 'FR', name: 'France' },
    { code: 'DE', name: 'Germany' },
    { code: 'IN', name: 'India' },
    { code: 'ID', name: 'Indonesia' },
    { code: 'IE', name: 'Ireland' },
    { code: 'IL', name: 'Israel' },
    { code: 'IT', name: 'Italy' },
    { code: 'JP', name: 'Japan' },
    { code: 'KE', name: 'Kenya' },
    { code: 'MX', name: 'Mexico' },
    { code: 'NL', name: 'Netherlands' },
    { code: 'NZ', name: 'New Zealand' },
    { code: 'NG', name: 'Nigeria' },
    { code: 'NO', name: 'Norway' },
    { code: 'PE', name: 'Peru' },
    { code: 'PL', name: 'Poland' },
    { code: 'PT', name: 'Portugal' },
    { code: 'RO', name: 'Romania' },
    { code: 'SA', name: 'Saudi Arabia' },
    { code: 'ZA', name: 'South Africa' },
    { code: 'KR', name: 'South Korea' },
    { code: 'ES', name: 'Spain' },
    { code: 'SE', name: 'Sweden' },
    { code: 'CH', name: 'Switzerland' },
    { code: 'TW', name: 'Taiwan' },
    { code: 'TH', name: 'Thailand' },
    { code: 'TR', name: 'Turkey' },
    { code: 'UA', name: 'Ukraine' },
    { code: 'AE', name: 'United Arab Emirates' },
    { code: 'GB', name: 'United Kingdom' },
    { code: 'US', name: 'United States' },
    { code: 'VN', name: 'Vietnam' },
];

export type YouTubeChartKind = 'top100' | 'trending';

export interface YouTubeChartResult {
    kind: YouTubeChartKind;
    countryCode: string;
    title: string;
    tracks: MetadataTrackItem[];
    fetchedAt: number;
}

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const chartCache = new Map<string, YouTubeChartResult>();

function getText(runs: any): string {
    if (!runs) return '';
    if (typeof runs === 'string') return runs;
    if (Array.isArray(runs)) return runs.map((r) => r?.text || '').join('');
    if (runs.runs) return getText(runs.runs);
    if (runs.simpleText) return runs.simpleText;
    return '';
}

export function parseDurationText(txt: string): number {
    if (!txt) return 0;
    const parts = txt.trim().split(':').map(Number);
    if (parts.some((n) => Number.isNaN(n))) return 0;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return 0;
}

function isStatOrType(txt: string): boolean {
    const t = (txt || '').trim();
    if (!t) return true;
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(t)) return true;
    if (/^(Song|Video|Episode|Artist|Album|Playlist|Single|EP|Channel)$/i.test(t)) return true;
    if (/^\d{4}$/.test(t)) return true;
    if (/(views|plays|subscribers|listeners|monthly audience)/i.test(t)) return true;
    return false;
}

function upgradeThumbUrl(url?: string | null): string | undefined {
    if (!url || typeof url !== 'string') return undefined;
    if (/googleusercontent\.com|ggpht\.com/i.test(url)) {
        if (/=([sw])\d+/i.test(url)) {
            return url.replace(/=([sw])\d+([^/]*)$/i, (_, prefix: string, rest: string) => {
                if (prefix.toLowerCase() === 'w') {
                    const hasP = rest.includes('-p');
                    return `=w544-h544${hasP ? '-p' : ''}-l90-rj`;
                }
                const hasC = rest.includes('-c');
                return `=s544${hasC ? '-c-k-c0x00ffffff-no-rj' : ''}`;
            });
        }
        return url;
    }
    if (/ytimg\.com/i.test(url)) {
        const clean = url.split('?')[0];
        return clean.replace(/\/(?:mqdefault|default|sddefault)\.jpg$/i, '/hqdefault.jpg');
    }
    return url;
}

function bestThumb(thumbnails: any[], videoId?: string): string | undefined {
    if (Array.isArray(thumbnails) && thumbnails.length > 0) {
        const sorted = [...thumbnails].sort(
            (a, b) => (b?.width || 0) * (b?.height || 0) - (a?.width || 0) * (a?.height || 0),
        );
        const largest = sorted[0]?.url || thumbnails[thumbnails.length - 1]?.url;
        const upgraded = upgradeThumbUrl(largest);
        if (upgraded) return upgraded;
    }
    return videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : undefined;
}

/**
 * Parses a YouTube Music `browse` playlist response into `MetadataTrackItem[]`.
 */
export function parseYouTubePlaylistTracks(data: any): {
    title: string;
    tracks: MetadataTrackItem[];
} {
    let title = '';
    const tracks: MetadataTrackItem[] = [];
    const seenVideoIds = new Set<string>();

    function walk(node: any, depth = 0): void {
        if (!node || typeof node !== 'object' || depth > 14) return;
        if (Array.isArray(node)) {
            for (const item of node) walk(item, depth + 1);
            return;
        }

        if (!title && node.musicResponsiveHeaderRenderer?.title) {
            title = getText(node.musicResponsiveHeaderRenderer.title).trim();
        }
        if (!title && node.musicDetailHeaderRenderer?.title) {
            title = getText(node.musicDetailHeaderRenderer.title).trim();
        }

        if (node.musicResponsiveListItemRenderer) {
            const r = node.musicResponsiveListItemRenderer;
            const col0Runs = r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs;
            const col1Runs = r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs;
            const col2Runs = r.flexColumns?.[2]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs;
            const fixedRuns = r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs;

            const overlayWatch =
                r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
                    ?.playNavigationEndpoint?.watchEndpoint;

            const videoId: string | undefined =
                r.playlistItemData?.videoId ||
                col0Runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
                overlayWatch?.videoId ||
                r.navigationEndpoint?.watchEndpoint?.videoId;

            const trackTitle = getText(col0Runs).trim();
            if (videoId && trackTitle && !seenVideoIds.has(videoId)) {
                seenVideoIds.add(videoId);

                // Extract artist(s) from column 1
                const artistNames: string[] = [];
                let artistId: string | undefined;
                if (Array.isArray(col1Runs)) {
                    for (const run of col1Runs) {
                        const txt = (run?.text || '').trim();
                        if (!txt || txt === '•' || txt === ',' || txt === '&' || isStatOrType(txt)) {
                            continue;
                        }
                        const browseEndpoint = run?.navigationEndpoint?.browseEndpoint;
                        const pageType =
                            browseEndpoint?.browseEndpointContextSupportedConfigs
                                ?.browseEndpointContextMusicConfig?.pageType;
                        if (pageType === 'MUSIC_PAGE_TYPE_ARTIST' || !pageType) {
                            artistNames.push(txt);
                            if (!artistId && browseEndpoint?.browseId) {
                                artistId = browseEndpoint.browseId;
                            }
                        }
                    }
                }
                const artist =
                    artistNames.length > 0
                        ? artistNames.join(', ')
                        : getText(col1Runs)
                              .split('•')
                              .map((s) => s.trim())
                              .find((s) => s && !isStatOrType(s)) || 'Unknown Artist';

                // Extract album from column 2 (if present and not a view/play stat)
                let album: string | undefined;
                let albumId: string | undefined;
                if (Array.isArray(col2Runs) && col2Runs.length > 0) {
                    const albumText = getText(col2Runs).trim();
                    if (albumText && !isStatOrType(albumText)) {
                        album = albumText;
                        albumId = col2Runs[0]?.navigationEndpoint?.browseEndpoint?.browseId;
                    }
                }

                // Extract duration from fixed column or subtitle
                let duration = parseDurationText(getText(fixedRuns));
                if (!duration && Array.isArray(col1Runs)) {
                    for (const run of col1Runs) {
                        const d = parseDurationText(run?.text || '');
                        if (d > 0) {
                            duration = d;
                            break;
                        }
                    }
                }

                const thumbnails = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails;
                const coverUrl = bestThumb(thumbnails, videoId);

                tracks.push({
                    id: videoId,
                    external_id: videoId,
                    source_type: 'youtube',
                    title: trackTitle,
                    artist,
                    artist_id: artistId,
                    album,
                    album_id: albumId,
                    duration: duration || undefined,
                    cover_url: coverUrl,
                    track_number: tracks.length + 1,
                });
            }
            return;
        }

        for (const key of Object.keys(node)) {
            walk(node[key], depth + 1);
        }
    }

    walk(data);
    return { title, tracks };
}

/**
 * Extracts chart playlist browse IDs from a `FEmusic_charts` browse response.
 */
export function extractChartPlaylistBrowseIds(
    data: any,
): Array<{ title: string; browseId: string }> {
    const playlists: Array<{ title: string; browseId: string }> = [];
    const seen = new Set<string>();

    function walk(node: any, depth = 0): void {
        if (!node || typeof node !== 'object' || depth > 14) return;
        if (Array.isArray(node)) {
            for (const item of node) walk(item, depth + 1);
            return;
        }
        if (node.musicTwoRowItemRenderer) {
            const r = node.musicTwoRowItemRenderer;
            const browseId: string | undefined = r.navigationEndpoint?.browseEndpoint?.browseId;
            const title = getText(r.title).trim();
            if (browseId && (browseId.startsWith('VL') || browseId.startsWith('PL')) && !seen.has(browseId)) {
                seen.add(browseId);
                playlists.push({ title, browseId });
            }
            return;
        }
        for (const key of Object.keys(node)) {
            walk(node[key], depth + 1);
        }
    }

    walk(data);
    return playlists;
}

async function ytmBrowse(body: Record<string, any>): Promise<any> {
    return await proxyFetch<any>(YTM_BROWSE_URL, {
        method: 'POST',
        headers: YTM_HEADERS,
        body: JSON.stringify({
            context: YTM_CONTEXT,
            ...body,
        }),
    });
}

export function clearYouTubeChartsCache(): void {
    chartCache.clear();
}

export function pickChartPlaylist(
    playlists: Array<{ title: string; browseId: string }>,
    kind: YouTubeChartKind,
): { title: string; browseId: string } | undefined {
    if (kind === 'top100') {
        return (
            playlists.find((p) => /top 100 songs/i.test(p.title)) ||
            playlists.find((p) => /top 100 music videos/i.test(p.title)) ||
            playlists.find((p) => /top 100/i.test(p.title) && !/live/i.test(p.title)) ||
            playlists.find((p) => /daily top/i.test(p.title)) ||
            playlists[0]
        );
    }
    return (
        playlists.find((p) => /trending/i.test(p.title)) ||
        playlists.find((p) => /daily top/i.test(p.title)) ||
        playlists[0]
    );
}

/**
 * Fetches YouTube Music Top 100 or Trending songs for a specific country (default: Philippines 'PH').
 * Results are cached in memory for 15 minutes per (countryCode, kind) unless `forceRefresh` is true.
 */
export async function fetchYouTubeMusicChart(
    kind: YouTubeChartKind = 'top100',
    countryCode: string = DEFAULT_CHART_COUNTRY,
    forceRefresh = false,
): Promise<YouTubeChartResult> {
    const normalizedCountry = (countryCode || DEFAULT_CHART_COUNTRY).toUpperCase();
    const cacheKey = `${normalizedCountry}:${kind}`;

    if (!forceRefresh) {
        const cached = chartCache.get(cacheKey);
        if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS && cached.tracks.length > 0) {
            return cached;
        }
    }

    let result: YouTubeChartResult | null = null;

    // Global Top 100 uses the official "Top 100 Songs Global" playlist directly
    if (normalizedCountry === 'ZZ' && kind === 'top100') {
        try {
            const data = await ytmBrowse({ browseId: YTM_TOP_100_SONGS_BROWSE_ID });
            const parsed = parseYouTubePlaylistTracks(data);
            if (parsed.tracks.length > 0) {
                result = {
                    kind: 'top100',
                    countryCode: normalizedCountry,
                    title: parsed.title || 'Top 100 Songs Global',
                    tracks: parsed.tracks,
                    fetchedAt: Date.now(),
                };
            }
        } catch (err) {
            console.warn('[YouTubeCharts] Global Top 100 Songs fetch failed, trying fallback:', err);
        }

        if (!result) {
            const fallbackData = await ytmBrowse({ browseId: YTM_TOP_100_VIDEOS_BROWSE_ID });
            const parsed = parseYouTubePlaylistTracks(fallbackData);
            result = {
                kind: 'top100',
                countryCode: normalizedCountry,
                title: parsed.title || 'Top 100 Music Videos Global',
                tracks: parsed.tracks,
                fetchedAt: Date.now(),
            };
        }
    } else {
        // Country-specific charts (or Global Trending) via FEmusic_charts with selectedValues
        const chartsData = await ytmBrowse({
            browseId: 'FEmusic_charts',
            formData: { selectedValues: [normalizedCountry] },
        });
        const playlists = extractChartPlaylistBrowseIds(chartsData);
        const chosen = pickChartPlaylist(playlists, kind);

        const countryLabel =
            YOUTUBE_CHART_COUNTRIES.find((c) => c.code === normalizedCountry)?.name ||
            normalizedCountry;

        if (chosen) {
            const playlistData = await ytmBrowse({ browseId: chosen.browseId });
            const parsed = parseYouTubePlaylistTracks(playlistData);
            result = {
                kind,
                countryCode: normalizedCountry,
                title:
                    parsed.title ||
                    chosen.title ||
                    (kind === 'top100'
                        ? `Top 100 ${countryLabel}`
                        : `Trending ${countryLabel}`),
                tracks: parsed.tracks,
                fetchedAt: Date.now(),
            };
        } else {
            // Fallback to Global Top 100 if charts page did not return a playlist link
            const fallbackData = await ytmBrowse({ browseId: YTM_TOP_100_SONGS_BROWSE_ID });
            const parsed = parseYouTubePlaylistTracks(fallbackData);
            result = {
                kind,
                countryCode: normalizedCountry,
                title: parsed.title || 'Top 100 Songs Global',
                tracks: parsed.tracks,
                fetchedAt: Date.now(),
            };
        }
    }

    if (result.tracks.length > 0) {
        chartCache.set(cacheKey, result);
    }

    return result;
}
