/**
 * Unison Lyrics API provider (ported from Audic Android)
 * Fetches synced LRC or TTML lyrics from https://unison.boidu.dev/
 */

import { proxyFetch } from '../network';

const API_BASE_URL = 'https://unison.boidu.dev';

interface UnisonEntry {
    lyrics?: string | null;
    format?: string | null;
    syncType?: string | null;
}

interface UnisonResponse {
    success?: boolean;
    data?: UnisonEntry | null;
}

interface UnisonSearchResponse {
    success?: boolean;
    data?: UnisonEntry[] | null;
}

export class Unison {
    private cache = new Map<string, { raw: string | null; timestamp: number }>();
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
        const cleanTitle = title.trim();
        const cleanArtist = artist.trim();
        if (!cleanTitle || !cleanArtist) return null;

        const cacheKey = this.getCacheKey(cleanArtist, cleanTitle);
        const cached = this.cache.get(cacheKey);
        if (cached && Date.now() - cached.timestamp < this.cacheExpiry) {
            return cached.raw;
        }

        const params = new URLSearchParams();
        params.append('song', cleanTitle);
        params.append('artist', cleanArtist);
        if (album && album.trim()) {
            params.append('album', album.trim());
        }
        if (duration && duration > 0) {
            params.append('duration', String(Math.round(duration)));
        }

        // 1. Try direct metadata lookup
        try {
            const resp = await proxyFetch<UnisonResponse>(
                `${API_BASE_URL}/lyrics?${params.toString()}`,
                { headers: { Accept: 'application/json' } },
            );
            const raw = resp?.success ? resp.data?.lyrics?.trim() || null : null;
            if (raw) {
                this.cache.set(cacheKey, { raw, timestamp: Date.now() });
                return raw;
            }
        } catch (error) {
            console.warn(`[Unison] direct lookup failed for "${cleanTitle}":`, error);
        }

        // 2. Fall back to search endpoint
        try {
            const resp = await proxyFetch<UnisonSearchResponse>(
                `${API_BASE_URL}/lyrics/search?${params.toString()}`,
                { headers: { Accept: 'application/json' } },
            );
            const match = resp?.success
                ? resp.data?.find((e) => e.lyrics && e.lyrics.trim())
                : null;
            const raw = match?.lyrics?.trim() || null;
            this.cache.set(cacheKey, { raw, timestamp: Date.now() });
            return raw;
        } catch (error) {
            console.warn(`[Unison] search failed for "${cleanTitle}":`, error);
            return null;
        }
    }
}
