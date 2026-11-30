/**
 * BetterLyrics API provider (ported from Audic Android)
 * Fetches word-by-word synced TTML lyrics from https://lyrics-api.boidu.dev
 */

import { proxyFetch } from '../network';

const BASE_URL = 'https://lyrics-api.boidu.dev';

interface BetterLyricsResponse {
    ttml?: string | null;
}

export class BetterLyrics {
    private cache = new Map<string, { ttml: string | null; timestamp: number }>();
    private cacheExpiry = 24 * 60 * 60 * 1000;

    private getCacheKey(artist: string, title: string): string {
        return `${artist.toLowerCase()}|${title.toLowerCase()}`;
    }

    async getLyrics(
        title: string,
        artist: string,
        album?: string | null,
        duration?: number | null,
    ): Promise<string | null> {
        const cacheKey = this.getCacheKey(artist, title);
        const cached = this.cache.get(cacheKey);
        if (cached && Date.now() - cached.timestamp < this.cacheExpiry) {
            return cached.ttml;
        }

        const params = new URLSearchParams();
        params.append('s', title);
        params.append('a', artist);
        if (duration && duration > 0) {
            params.append('d', String(Math.round(duration)));
        }
        if (album && album.trim()) {
            params.append('al', album.trim());
        }

        const url = `${BASE_URL}/getLyrics?${params.toString()}`;

        try {
            const data = await proxyFetch<BetterLyricsResponse>(url, {
                headers: { Accept: 'application/json' },
            });
            const ttml = data?.ttml?.trim() || null;
            this.cache.set(cacheKey, { ttml, timestamp: Date.now() });
            return ttml;
        } catch (error) {
            console.warn(`[BetterLyrics] fetch failed for "${title}" by "${artist}":`, error);
            return null;
        }
    }
}
