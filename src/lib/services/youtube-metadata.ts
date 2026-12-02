import { proxyFetch } from '$lib/network';
import { getArtistMusicBrainzInfo, type MbArtistInfo } from '$lib/api/tauri';
import type {
    MetadataAlbumItem,
    MetadataArtistItem,
    MetadataTrackItem,
} from '$lib/plugins/providers';
import { parseDurationText, parseYouTubePlaylistTracks } from './youtube-charts';

const YTM_BASE_URL = 'https://music.youtube.com/youtubei/v1';
const YTM_KEY = 'AIzaSyC9XL3ZjWddXya6X74dJoCTL-KLET5YdCE';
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

// YouTube Music search filter params
const SEARCH_PARAM_ARTISTS = 'EgWKAQIgAWoKEAoQBRAJEAMQBA%3D%3D';
const SEARCH_PARAM_ALBUMS = 'EgWKAQIYAWoKEAoQBRAJEAMQBA%3D%3D';

const CACHE_TTL_MS = 15 * 60 * 1000;

interface CacheEntry<T> {
    value: T;
    fetchedAt: number;
}

const artistCache = new Map<string, CacheEntry<MetadataArtistItem | null>>();
const albumCache = new Map<string, CacheEntry<MetadataAlbumItem | null>>();
const aboutCache = new Map<string, CacheEntry<ArtistAboutResult | null>>();

export interface ArtistAboutResult extends MbArtistInfo {
    source: 'youtube' | 'musicbrainz';
    avatar_url?: string | null;
    monthly_listeners?: string | null;
}

function getText(runs: any): string {
    if (!runs) return '';
    if (typeof runs === 'string') return runs;
    if (Array.isArray(runs)) return runs.map((r) => r?.text || '').join('');
    if (runs.runs) return getText(runs.runs);
    if (runs.simpleText) return runs.simpleText;
    return '';
}

function upgradeThumb(url?: string | null, size = 800): string | undefined {
    if (!url || typeof url !== 'string') return undefined;
    if (/googleusercontent\.com|ggpht\.com/i.test(url)) {
        if (/=([sw])\d+/i.test(url)) {
            return url.replace(/=([sw])\d+([^/]*)$/i, (_, prefix: string, rest: string) => {
                if (prefix.toLowerCase() === 'w') {
                    const hasP = rest.includes('-p');
                    return `=w${size}-h${size}${hasP ? '-p' : ''}-l90-rj`;
                }
                const hasC = rest.includes('-c');
                return `=s${size}${hasC ? '-c-k-c0x00ffffff-no-rj' : ''}`;
            });
        }
        return url;
    }
    if (/ytimg\.com/i.test(url)) {
        return url.split('?')[0].replace(/\/(?:mqdefault|default|sddefault)\.jpg$/i, '/hqdefault.jpg');
    }
    return url;
}

function bestThumb(thumbnails: any[], size = 800): string | undefined {
    if (!Array.isArray(thumbnails) || thumbnails.length === 0) return undefined;
    const sorted = [...thumbnails].sort(
        (a, b) => (b?.width || 0) * (b?.height || 0) - (a?.width || 0) * (a?.height || 0),
    );
    const largest = sorted[0]?.url || thumbnails[thumbnails.length - 1]?.url;
    return upgradeThumb(largest, size);
}

async function ytmPost(endpoint: 'browse' | 'search', body: Record<string, any>): Promise<any> {
    const url = `${YTM_BASE_URL}/${endpoint}?key=${YTM_KEY}&prettyPrint=false`;
    return await proxyFetch<any>(url, {
        method: 'POST',
        headers: YTM_HEADERS,
        body: JSON.stringify({
            context: YTM_CONTEXT,
            ...body,
        }),
    });
}

function isYouTubeArtistId(id?: string | null): boolean {
    return !!id && /^UC[a-zA-Z0-9_-]{10,}$/.test(id.trim());
}

function isYouTubeAlbumId(id?: string | null): boolean {
    return !!id && /^(MPREb_|OLAK5uy_|VLOLAK5uy_)[a-zA-Z0-9_-]+$/.test(id.trim());
}

/**
 * Extracts the best matching artist browseId (UC...) from a YouTube Music artist search response.
 */
export function extractFirstArtistBrowseId(searchData: any, targetName?: string): string | null {
    const candidates: Array<{ name: string; browseId: string }> = [];

    function walk(node: any, depth = 0): void {
        if (!node || typeof node !== 'object' || depth > 14) return;
        if (Array.isArray(node)) {
            for (const item of node) walk(item, depth + 1);
            return;
        }
        if (node.musicResponsiveListItemRenderer) {
            const r = node.musicResponsiveListItemRenderer;
            const browseId: string | undefined = r.navigationEndpoint?.browseEndpoint?.browseId;
            if (isYouTubeArtistId(browseId)) {
                const name = getText(
                    r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text,
                ).trim();
                candidates.push({ name, browseId: browseId! });
            }
            return;
        }
        for (const key of Object.keys(node)) walk(node[key], depth + 1);
    }

    walk(searchData);
    if (candidates.length === 0) return null;

    if (targetName) {
        const lower = targetName.trim().toLowerCase();
        const exact = candidates.find((c) => c.name.toLowerCase() === lower);
        if (exact) return exact.browseId;
    }
    return candidates[0].browseId;
}

/**
 * Extracts the best matching album browseId (MPREb_...) from a YouTube Music album search response.
 */
export function extractFirstAlbumBrowseId(searchData: any, targetTitle?: string): string | null {
    const candidates: Array<{ title: string; browseId: string }> = [];

    function walk(node: any, depth = 0): void {
        if (!node || typeof node !== 'object' || depth > 14) return;
        if (Array.isArray(node)) {
            for (const item of node) walk(item, depth + 1);
            return;
        }
        if (node.musicResponsiveListItemRenderer) {
            const r = node.musicResponsiveListItemRenderer;
            const browseId: string | undefined = r.navigationEndpoint?.browseEndpoint?.browseId;
            if (isYouTubeAlbumId(browseId)) {
                const title = getText(
                    r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text,
                ).trim();
                candidates.push({ title, browseId: browseId! });
            }
            return;
        }
        for (const key of Object.keys(node)) walk(node[key], depth + 1);
    }

    walk(searchData);
    if (candidates.length === 0) return null;

    if (targetTitle) {
        const lower = targetTitle.trim().toLowerCase();
        const exact = candidates.find((c) => c.title.toLowerCase() === lower);
        if (exact) return exact.browseId;
    }
    return candidates[0].browseId;
}

/**
 * Parses a YouTube Music artist `browse` response into a `MetadataArtistItem`.
 */
export function parseYouTubeArtistPage(data: any, browseId: string): MetadataArtistItem {
    const header =
        data?.header?.musicImmersiveHeaderRenderer ||
        data?.header?.musicVisualHeaderRenderer ||
        data?.header?.musicHeaderRenderer;

    const name = getText(header?.title).trim() || 'Unknown Artist';
    let bio = getText(header?.description).trim() || undefined;
    const monthlyListeners = getText(header?.monthlyListenerCount).trim() || undefined;
    const avatarUrl = bestThumb(
        header?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
            header?.foregroundThumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails,
        600,
    );

    const tracks: MetadataTrackItem[] = [];
    const albums: MetadataAlbumItem[] = [];
    const seenTrackIds = new Set<string>();
    const seenAlbumIds = new Set<string>();

    function walk(node: any, depth = 0): void {
        if (!node || typeof node !== 'object' || depth > 14) return;
        if (Array.isArray(node)) {
            for (const item of node) walk(item, depth + 1);
            return;
        }

        if (!bio && node.musicDescriptionShelfRenderer?.description) {
            const desc = getText(node.musicDescriptionShelfRenderer.description).trim();
            if (desc) bio = desc;
        }

        // Top songs shelf
        if (node.musicShelfRenderer) {
            const shelfTitle = getText(node.musicShelfRenderer.title).toLowerCase();
            if (!shelfTitle || shelfTitle.includes('song')) {
                const parsed = parseYouTubePlaylistTracks(node.musicShelfRenderer);
                for (const t of parsed.tracks) {
                    if (!seenTrackIds.has(t.id)) {
                        seenTrackIds.add(t.id);
                        tracks.push({
                            ...t,
                            artist: t.artist && t.artist !== 'Unknown Artist' ? t.artist : name,
                            artist_id: t.artist_id || browseId,
                        });
                    }
                }
            }
            return;
        }

        // Discography carousels (Albums, Singles & EPs)
        if (node.musicCarouselShelfRenderer) {
            const r = node.musicCarouselShelfRenderer;
            const sectionTitle = getText(
                r.header?.musicCarouselShelfBasicHeaderRenderer?.title ||
                    r.header?.musicCarouselShelfImmersiveHeaderRenderer?.title,
            ).toLowerCase();

            const isAlbumSection =
                sectionTitle.includes('album') ||
                sectionTitle.includes('single') ||
                sectionTitle.includes('ep');

            if (isAlbumSection && Array.isArray(r.contents)) {
                for (const item of r.contents) {
                    const card = item?.musicTwoRowItemRenderer;
                    if (!card) continue;
                    const albBrowseId: string | undefined =
                        card.navigationEndpoint?.browseEndpoint?.browseId;
                    const albTitle = getText(card.title).trim();
                    if (!albBrowseId || !albTitle || seenAlbumIds.has(albBrowseId)) continue;
                    if (!isYouTubeAlbumId(albBrowseId)) continue;

                    seenAlbumIds.add(albBrowseId);
                    const subText = getText(card.subtitle).trim();
                    const yearMatch = subText.match(/\b(19\d{2}|20\d{2})\b/);
                    const year = yearMatch ? parseInt(yearMatch[1], 10) : undefined;

                    let releaseType = sectionTitle.includes('single') ? 'Single' : 'Album';
                    if (/\bEP\b/i.test(subText)) releaseType = 'EP';
                    else if (/\bSingle\b/i.test(subText)) releaseType = 'Single';
                    else if (/\bAlbum\b/i.test(subText)) releaseType = 'Album';

                    const coverUrl = bestThumb(
                        card.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails,
                        544,
                    );

                    albums.push({
                        id: albBrowseId,
                        title: albTitle,
                        artist: name,
                        artist_id: browseId,
                        year,
                        release_type: releaseType,
                        cover_url: coverUrl,
                        source_type: 'youtube',
                    });
                }
            }
            return;
        }

        for (const key of Object.keys(node)) walk(node[key], depth + 1);
    }

    walk(data);

    return {
        id: browseId,
        name,
        bio,
        disambiguation: monthlyListeners,
        avatar_url: avatarUrl,
        source_type: 'youtube',
        tracks,
        albums,
    };
}

/**
 * Parses a YouTube Music album `browse` response into a `MetadataAlbumItem`.
 */
export function parseYouTubeAlbumPage(data: any, browseId: string): MetadataAlbumItem {
    let header: any = null;
    let description: string | undefined;

    function findHeader(node: any, depth = 0): void {
        if (!node || typeof node !== 'object' || depth > 14) return;
        if (Array.isArray(node)) {
            for (const item of node) findHeader(item, depth + 1);
            return;
        }
        if (!header && node.musicResponsiveHeaderRenderer) {
            header = node.musicResponsiveHeaderRenderer;
        }
        if (!header && node.musicDetailHeaderRenderer) {
            header = node.musicDetailHeaderRenderer;
        }
        if (!description && node.musicDescriptionShelfRenderer?.description) {
            const desc = getText(node.musicDescriptionShelfRenderer.description).trim();
            if (desc) description = desc;
        }
        for (const key of Object.keys(node)) findHeader(node[key], depth + 1);
    }

    findHeader(data);

    const title = getText(header?.title).trim() || 'Unknown Album';
    const subtitle = getText(header?.subtitle).trim();
    const straplineRuns = header?.straplineTextOne?.runs;
    const artist =
        getText(straplineRuns).trim() ||
        subtitle
            .split('•')
            .map((s) => s.trim())
            .find((s) => s && !/^(Album|Single|EP|\d{4})$/i.test(s)) ||
        'Unknown Artist';

    const artistId: string | undefined =
        straplineRuns?.[0]?.navigationEndpoint?.browseEndpoint?.browseId;

    const yearMatch = subtitle.match(/\b(19\d{2}|20\d{2})\b/);
    const year = yearMatch ? parseInt(yearMatch[1], 10) : undefined;

    let releaseType = 'Album';
    if (/\bEP\b/i.test(subtitle)) releaseType = 'EP';
    else if (/\bSingle\b/i.test(subtitle)) releaseType = 'Single';

    if (!description && header?.description) {
        const desc =
            getText(header.description?.musicDescriptionShelfRenderer?.description) ||
            getText(header.description);
        if (desc.trim()) description = desc.trim();
    }

    const coverUrl = bestThumb(
        header?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails,
        600,
    );

    const parsedTracks = parseYouTubePlaylistTracks(data);
    const tracks: MetadataTrackItem[] = parsedTracks.tracks.map((t, idx) => ({
        ...t,
        artist: t.artist && t.artist !== 'Unknown Artist' ? t.artist : artist,
        artist_id: t.artist_id || artistId,
        album: t.album || title,
        album_id: browseId,
        cover_url: t.cover_url || coverUrl,
        track_number: idx + 1,
        duration: t.duration || parseDurationText('') || undefined,
    }));

    return {
        id: browseId,
        title,
        artist,
        artist_id: artistId,
        year,
        release_type: releaseType,
        cover_url: coverUrl,
        description,
        track_count: tracks.length,
        source_type: 'youtube',
        tracks,
    };
}

/**
 * Fetches an artist's full profile (About/bio, avatar, top songs, discography) from YouTube Music.
 */
export async function fetchYouTubeArtist(
    idOrName: string,
    artistName?: string,
): Promise<MetadataArtistItem | null> {
    const cleanInput = (idOrName || artistName || '').trim();
    if (!cleanInput) return null;

    const cacheKey = cleanInput.toLowerCase();
    const cached = artistCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
        return cached.value;
    }

    try {
        let browseId: string | null = isYouTubeArtistId(idOrName) ? idOrName.trim() : null;

        if (!browseId) {
            const query = (
                artistName ||
                (cleanInput.startsWith('name-')
                    ? decodeURIComponent(cleanInput.replace(/^name-/, ''))
                    : cleanInput)
            ).trim();
            if (!query) return null;

            const searchData = await ytmPost('search', {
                query,
                params: SEARCH_PARAM_ARTISTS,
            });
            browseId = extractFirstArtistBrowseId(searchData, query);
        }

        if (!browseId) {
            artistCache.set(cacheKey, { value: null, fetchedAt: Date.now() });
            return null;
        }

        const browseData = await ytmPost('browse', { browseId });
        const artist = parseYouTubeArtistPage(browseData, browseId);
        artistCache.set(cacheKey, { value: artist, fetchedAt: Date.now() });
        artistCache.set(browseId.toLowerCase(), { value: artist, fetchedAt: Date.now() });
        return artist;
    } catch (err) {
        console.warn('[YouTubeMetadata] fetchYouTubeArtist failed:', err);
        return null;
    }
}

/**
 * Fetches an album's details (About/description, year, cover, tracklist) from YouTube Music.
 */
export async function fetchYouTubeAlbum(
    idOrTitle: string,
    albumTitle?: string,
    artistName?: string,
): Promise<MetadataAlbumItem | null> {
    const cleanInput = (idOrTitle || albumTitle || '').trim();
    if (!cleanInput) return null;

    const cacheKey = `${cleanInput.toLowerCase()}::${(artistName || '').toLowerCase()}`;
    const cached = albumCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
        return cached.value;
    }

    try {
        let browseId: string | null = isYouTubeAlbumId(idOrTitle) ? idOrTitle.trim() : null;
        if (browseId && browseId.startsWith('OLAK')) {
            browseId = `VL${browseId}`;
        }

        if (!browseId) {
            const titleQuery = (
                albumTitle ||
                (cleanInput.startsWith('title-')
                    ? decodeURIComponent(cleanInput.replace(/^title-/, ''))
                    : cleanInput)
            ).trim();
            if (!titleQuery) return null;

            const query = artistName ? `${titleQuery} ${artistName}` : titleQuery;
            const searchData = await ytmPost('search', {
                query,
                params: SEARCH_PARAM_ALBUMS,
            });
            browseId = extractFirstAlbumBrowseId(searchData, titleQuery);
        }

        if (!browseId) {
            albumCache.set(cacheKey, { value: null, fetchedAt: Date.now() });
            return null;
        }

        const browseData = await ytmPost('browse', { browseId });
        const album = parseYouTubeAlbumPage(browseData, browseId);
        albumCache.set(cacheKey, { value: album, fetchedAt: Date.now() });
        albumCache.set(browseId.toLowerCase(), { value: album, fetchedAt: Date.now() });
        return album;
    } catch (err) {
        console.warn('[YouTubeMetadata] fetchYouTubeAlbum failed:', err);
        return null;
    }
}

/**
 * Fetches artist About/Bio from YouTube Music first, falling back to MusicBrainz
 * if YouTube Music has no matching artist or no biography description.
 */
export async function fetchArtistAboutWithFallback(
    artistName: string,
    artistId?: string,
): Promise<ArtistAboutResult | null> {
    const cleanName = artistName.trim();
    if (!cleanName) return null;

    const cacheKey = `${(artistId || '').toLowerCase()}::${cleanName.toLowerCase()}`;
    const cached = aboutCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
        return cached.value;
    }

    // 1. Try YouTube Music first
    const ytmArtist = await fetchYouTubeArtist(artistId || cleanName, cleanName);
    if (ytmArtist && ytmArtist.bio) {
        const result: ArtistAboutResult = {
            mbid: ytmArtist.id,
            name: ytmArtist.name || cleanName,
            genres: ytmArtist.genres || [],
            bio: ytmArtist.bio,
            wikipedia_url: null,
            disambiguation: ytmArtist.disambiguation || null,
            avatar_url: ytmArtist.avatar_url || null,
            monthly_listeners: ytmArtist.disambiguation || null,
            source: 'youtube',
        };
        aboutCache.set(cacheKey, { value: result, fetchedAt: Date.now() });
        return result;
    }

    // 2. Fallback to MusicBrainz
    try {
        const mb = await getArtistMusicBrainzInfo(cleanName);
        const result: ArtistAboutResult = {
            ...mb,
            bio: mb.bio || ytmArtist?.bio || null,
            disambiguation: mb.disambiguation || ytmArtist?.disambiguation || null,
            avatar_url: ytmArtist?.avatar_url || null,
            monthly_listeners: ytmArtist?.disambiguation || null,
            source: 'musicbrainz',
        };
        aboutCache.set(cacheKey, { value: result, fetchedAt: Date.now() });
        return result;
    } catch (err) {
        if (ytmArtist) {
            const fallbackYtm: ArtistAboutResult = {
                mbid: ytmArtist.id,
                name: ytmArtist.name || cleanName,
                genres: ytmArtist.genres || [],
                bio: ytmArtist.bio || null,
                wikipedia_url: null,
                disambiguation: ytmArtist.disambiguation || null,
                avatar_url: ytmArtist.avatar_url || null,
                monthly_listeners: ytmArtist.disambiguation || null,
                source: 'youtube',
            };
            aboutCache.set(cacheKey, { value: fallbackYtm, fetchedAt: Date.now() });
            return fallbackYtm;
        }
        throw err;
    }
}

export function clearYouTubeMetadataCache(): void {
    artistCache.clear();
    albumCache.clear();
    aboutCache.clear();
}
