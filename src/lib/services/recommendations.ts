import { proxyFetch } from '$lib/network';
import {
    getLastfmStatus,
    fetchListenbrainzRecommendations,
    type Track,
} from '$lib/api/tauri';
import {
    fetchYouTubeMusicChart,
    parseYouTubePlaylistTracks,
    DEFAULT_CHART_COUNTRY,
} from './youtube-charts';

const LASTFM_API_BASE = 'https://ws.audioscrobbler.com/2.0/';
const DEFAULT_LASTFM_API_KEY = 'a12a4fd56a0aad267afc582c37612df0';

const YTM_BROWSE_URL =
    'https://music.youtube.com/youtubei/v1/browse?key=AIzaSyC9XL3ZjWddXya6X74dJoCTL-KLET5YdCE&prettyPrint=false';
const YTM_CLIENT_VERSION = '1.20241127.01.00';

export type RecommendationSource = 'lastfm' | 'youtube' | 'listenbrainz';

export interface UnifiedRecommendation {
    id: string;
    track_name: string;
    artist_name: string;
    release_name: string | null;
    cover_url: string | null;
    duration: number | null;
    score: number | null;
    local_track_id: number | null;
    source: RecommendationSource;
    /** YouTube videoId when source === 'youtube' */
    external_id: string | null;
    recording_mbid: string | null;
}

export interface RecommendationsFetchResult {
    source: RecommendationSource;
    tracks: UnifiedRecommendation[];
    username?: string | null;
}

export interface FetchRecommendationsOptions {
    limit?: number;
    listenBrainzEnabled: boolean;
    listenBrainzTokenSet: boolean;
    libraryTracks?: Track[];
    forceRefresh?: boolean;
}

function normalizeMatchKey(artist: string, title: string): string {
    return `${artist.trim().toLowerCase()}::${title.trim().toLowerCase()}`;
}

function buildLocalTrackMap(libraryTracks: Track[] = []): Map<string, number> {
    const map = new Map<string, number>();
    for (const t of libraryTracks) {
        if (t.artist && t.title && t.id > 0) {
            const key = normalizeMatchKey(t.artist, t.title);
            if (!map.has(key)) map.set(key, t.id);
        }
    }
    return map;
}

function extractLastFmImage(images: any): string | null {
    if (!Array.isArray(images)) return null;
    for (const size of ['extralarge', 'large', 'medium']) {
        const found = images.find((img) => img?.size === size && img?.['#text']);
        if (found?.['#text'] && !found['#text'].includes('2a96cbd8b46e442fc41c2b86b821562f')) {
            return found['#text'];
        }
    }
    return null;
}

async function lastfmGet(params: Record<string, string>): Promise<any> {
    const qs = new URLSearchParams({
        ...params,
        api_key: DEFAULT_LASTFM_API_KEY,
        format: 'json',
    });
    const data = await proxyFetch<any>(`${LASTFM_API_BASE}?${qs.toString()}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
    });
    if (data?.error) {
        throw new Error(`Last.fm error ${data.error}: ${data.message || 'API error'}`);
    }
    return data;
}

/**
 * Tier 1: Fetch personalized recommendations from Last.fm using the connected user's credentials.
 */
export async function fetchLastFmRecommendations(
    username: string,
    limit = 30,
    localMap: Map<string, number> = new Map(),
): Promise<UnifiedRecommendation[]> {
    // 1. Get user's top tracks (recent month, fallback to overall)
    let seedTracks: Array<{ name: string; artist: string }> = [];
    try {
        const topRes = await lastfmGet({
            method: 'user.getTopTracks',
            user: username,
            period: '1month',
            limit: '8',
        });
        const raw = topRes?.toptracks?.track;
        if (Array.isArray(raw)) {
            seedTracks = raw
                .map((t: any) => ({
                    name: String(t?.name || '').trim(),
                    artist: String(t?.artist?.name || '').trim(),
                }))
                .filter((t) => t.name && t.artist);
        }
    } catch (err) {
        console.warn('[Recommendations] Last.fm user.getTopTracks failed:', err);
        throw err;
    }

    if (seedTracks.length === 0) {
        const recentRes = await lastfmGet({
            method: 'user.getRecentTracks',
            user: username,
            limit: '8',
        });
        const raw = recentRes?.recenttracks?.track;
        if (Array.isArray(raw)) {
            seedTracks = raw
                .map((t: any) => ({
                    name: String(t?.name || '').trim(),
                    artist: String(t?.artist?.['#text'] || t?.artist?.name || '').trim(),
                }))
                .filter((t) => t.name && t.artist);
        }
    }

    if (seedTracks.length === 0) return [];

    const seedKeys = new Set(seedTracks.map((s) => normalizeMatchKey(s.artist, s.name)));
    const seen = new Set<string>();
    const results: UnifiedRecommendation[] = [];

    // 2. Fetch similar tracks for up to 5 seed tracks in parallel
    const settled = await Promise.allSettled(
        seedTracks.slice(0, 5).map((seed) =>
            lastfmGet({
                method: 'track.getSimilar',
                artist: seed.artist,
                track: seed.name,
                limit: '10',
            }),
        ),
    );

    for (const item of settled) {
        if (item.status !== 'fulfilled') continue;
        const tracks = item.value?.similartracks?.track;
        if (!Array.isArray(tracks)) continue;

        for (const t of tracks) {
            const name = String(t?.name || '').trim();
            const artist = String(t?.artist?.name || '').trim();
            if (!name || !artist) continue;

            const key = normalizeMatchKey(artist, name);
            if (seedKeys.has(key) || seen.has(key)) continue;
            seen.add(key);

            const matchVal = typeof t?.match === 'number' ? t.match : parseFloat(t?.match);
            const score = Number.isFinite(matchVal) ? Math.min(1, Math.max(0, matchVal)) : null;

            results.push({
                id: `lfm-${key}`,
                track_name: name,
                artist_name: artist,
                release_name: null,
                cover_url: extractLastFmImage(t?.image),
                duration: t?.duration ? Number(t.duration) || null : null,
                score,
                local_track_id: localMap.get(key) ?? null,
                source: 'lastfm',
                external_id: null,
                recording_mbid: t?.mbid || null,
            });
        }
    }

    results.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    return results.slice(0, limit);
}

/**
 * Tier 2: Fetch recommendations from YouTube Music (Home Quick Picks, falling back to Charts).
 */
export async function fetchYouTubeMusicRecommendations(
    limit = 40,
    localMap: Map<string, number> = new Map(),
    forceRefresh = false,
): Promise<UnifiedRecommendation[]> {
    const items: UnifiedRecommendation[] = [];
    const seen = new Set<string>();

    // 1. Try YouTube Music Home ("Quick picks" recommendations)
    try {
        const homeData = await proxyFetch<any>(YTM_BROWSE_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-YouTube-Client-Name': '67',
                'X-YouTube-Client-Version': YTM_CLIENT_VERSION,
                Origin: 'https://music.youtube.com',
                Referer: 'https://music.youtube.com/',
            },
            body: JSON.stringify({
                context: {
                    client: {
                        clientName: 'WEB_REMIX',
                        clientVersion: YTM_CLIENT_VERSION,
                        hl: 'en',
                        gl: DEFAULT_CHART_COUNTRY,
                        platform: 'DESKTOP',
                    },
                },
                browseId: 'FEmusic_home',
            }),
        });

        const parsed = parseYouTubePlaylistTracks(homeData);
        for (const t of parsed.tracks) {
            if (!t.id || seen.has(t.id)) continue;
            seen.add(t.id);
            const key = normalizeMatchKey(t.artist, t.title);
            items.push({
                id: `ytm-${t.id}`,
                track_name: t.title,
                artist_name: t.artist,
                release_name: t.album || null,
                cover_url: t.cover_url || null,
                duration: t.duration || null,
                score: null,
                local_track_id: localMap.get(key) ?? null,
                source: 'youtube',
                external_id: t.id,
                recording_mbid: null,
            });
        }
    } catch (err) {
        console.warn('[Recommendations] YouTube Music home fetch failed:', err);
    }

    // 2. Supplement or fallback with YouTube Music Top 100 charts if home had fewer than 10 tracks
    if (items.length < 10) {
        try {
            const chart = await fetchYouTubeMusicChart(
                'top100',
                DEFAULT_CHART_COUNTRY,
                forceRefresh,
            );
            for (const t of chart.tracks) {
                if (!t.id || seen.has(t.id)) continue;
                seen.add(t.id);
                const key = normalizeMatchKey(t.artist, t.title);
                items.push({
                    id: `ytm-${t.id}`,
                    track_name: t.title,
                    artist_name: t.artist,
                    release_name: t.album || null,
                    cover_url: t.cover_url || null,
                    duration: t.duration || null,
                    score: null,
                    local_track_id: localMap.get(key) ?? null,
                    source: 'youtube',
                    external_id: t.id,
                    recording_mbid: null,
                });
                if (items.length >= limit) break;
            }
        } catch (err) {
            console.warn('[Recommendations] YouTube Music chart fallback failed:', err);
        }
    }

    return items.slice(0, limit);
}

/**
 * Fetches recommendations in strict priority order:
 *   1. Last.fm (if connected with valid credentials & API responds)
 *   2. YouTube Music (Quick Picks / Charts)
 *   3. ListenBrainz (if enabled & token configured)
 */
export async function fetchRecommendationsWaterfall(
    options: FetchRecommendationsOptions,
): Promise<RecommendationsFetchResult> {
    const limit = options.limit ?? 50;
    const localMap = buildLocalTrackMap(options.libraryTracks);

    // 1. Try Last.fm first if connected
    try {
        const lfmStatus = await getLastfmStatus();
        if (lfmStatus.connected && lfmStatus.username) {
            const lfmTracks = await fetchLastFmRecommendations(
                lfmStatus.username,
                limit,
                localMap,
            );
            if (lfmTracks.length > 0) {
                return {
                    source: 'lastfm',
                    tracks: lfmTracks,
                    username: lfmStatus.username,
                };
            }
        }
    } catch (err) {
        console.warn('[Recommendations] Last.fm tier failed, falling back to YouTube Music:', err);
    }

    // 2. Try YouTube Music second
    try {
        const ytmTracks = await fetchYouTubeMusicRecommendations(
            limit,
            localMap,
            options.forceRefresh,
        );
        if (ytmTracks.length > 0) {
            return {
                source: 'youtube',
                tracks: ytmTracks,
            };
        }
    } catch (err) {
        console.warn('[Recommendations] YouTube Music tier failed, falling back to ListenBrainz:', err);
    }

    // 3. Fallback to ListenBrainz last
    if (options.listenBrainzEnabled && options.listenBrainzTokenSet) {
        const lbRecs = await fetchListenbrainzRecommendations(limit);
        return {
            source: 'listenbrainz',
            tracks: lbRecs.map((rec, i) => ({
                id: rec.recording_mbid || `lb-${rec.artist_name}-${rec.track_name}-${i}`,
                track_name: rec.track_name,
                artist_name: rec.artist_name,
                release_name: rec.release_name,
                cover_url: null,
                duration: null,
                score: rec.score,
                local_track_id: rec.local_track_id,
                source: 'listenbrainz' as const,
                external_id: null,
                recording_mbid: rec.recording_mbid,
            })),
        };
    }

    return {
        source: 'youtube',
        tracks: [],
    };
}
