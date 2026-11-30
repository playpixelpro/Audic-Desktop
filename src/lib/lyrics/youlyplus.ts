/**
 * YouLyPlus / LyricsPlus KPoe API provider (ported from Audic Android)
 * Races community-hosted LyricsPlus mirrors in parallel for fast,
 * word-by-word synced lyrics.
 */

import { proxyFetch } from '../network';

const BASE_SERVERS = [
    'https://lyricsplus.prjktla.my.id',
    'https://lyricsplus.atomix.one',
    'https://lyricsplus.binimum.org',
    'https://lyricsplus.prjktla.workers.dev',
    'https://lyricsplus-seven.vercel.app',
    'https://lyrics-plus-backend.vercel.app',
];

interface KPoeSyllable {
    text?: string | null;
    time?: number | null; // milliseconds
    duration?: number | null;
    isBackground?: boolean | null;
}

interface KPoeLine {
    text?: string | null;
    time?: number | null; // milliseconds
    duration?: number | null;
    syllabus?: KPoeSyllable[] | null;
}

interface KPoeResponse {
    syncedLyrics?: string | null;
    plainLyrics?: string | null;
    lyrics?: KPoeLine[] | null;
    type?: string | null;
}

function formatLrcTime(timeMs: number, isWord = false): string {
    const clamped = Math.max(0, Math.round(timeMs));
    const minutes = Math.floor(clamped / 60000);
    const seconds = Math.floor((clamped % 60000) / 1000);
    const millis = clamped % 1000;
    const mm = String(minutes).padStart(2, '0');
    const ss = String(seconds).padStart(2, '0');
    const xxx = String(millis).padStart(3, '0');
    return isWord ? `<${mm}:${ss}.${xxx}>` : `[${mm}:${ss}.${xxx}]`;
}

function convertKPoeLinesToLrc(items: KPoeLine[]): string | null {
    if (!items || items.length === 0) return null;

    const out: string[] = [];
    for (const item of items) {
        const lineTime = item.time ?? 0;
        const lineTs = formatLrcTime(lineTime, false);

        if (item.syllabus && item.syllabus.length > 0) {
            let line = lineTs;
            for (const syl of item.syllabus) {
                const sylTime = syl.time ?? lineTime;
                const txt = syl.text ?? '';
                if (!txt) continue;
                line += formatLrcTime(sylTime, true) + txt;
                if (!txt.endsWith(' ')) {
                    line += ' ';
                }
            }
            const trimmed = line.trim();
            if (trimmed !== lineTs) {
                out.push(trimmed);
            }
        } else if (item.text && item.text.trim()) {
            out.push(`${lineTs}${item.text.trim()}`);
        }
    }

    return out.length > 0 ? out.join('\n') : null;
}

function extractLrc(resp: KPoeResponse | null): string | null {
    if (!resp) return null;
    if (resp.syncedLyrics && resp.syncedLyrics.trim()) {
        return resp.syncedLyrics.trim();
    }
    if (resp.lyrics && resp.lyrics.length > 0) {
        const converted = convertKPoeLinesToLrc(resp.lyrics);
        if (converted) return converted;
    }
    return null;
}

export class YouLyPlus {
    private lastWorkingServer: string | null = null;
    private cache = new Map<string, { lrc: string | null; timestamp: number }>();
    private cacheExpiry = 24 * 60 * 60 * 1000;

    private getServers(): string[] {
        if (!this.lastWorkingServer) return BASE_SERVERS;
        return [
            this.lastWorkingServer,
            ...BASE_SERVERS.filter((s) => s !== this.lastWorkingServer),
        ];
    }

    private getCacheKey(artist: string, title: string): string {
        return `${artist.toLowerCase()}|${title.toLowerCase()}`;
    }

    private async fetchFromServer(
        baseUrl: string,
        title: string,
        artist: string,
        album?: string | null,
        duration?: number | null,
        isrc?: string | null,
    ): Promise<{ server: string; lrc: string }> {
        const params = new URLSearchParams();
        params.append('title', title);
        params.append('artist', artist);
        if (duration && duration > 0) {
            params.append('duration', String(Math.round(duration)));
        }
        if (album && album.trim()) {
            params.append('album', album.trim());
        }
        if (isrc && isrc.trim()) {
            params.append('isrc', isrc.trim());
        }

        const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
        const url = `${base}v2/lyrics/get?${params.toString()}`;

        const resp = await proxyFetch<KPoeResponse>(url, {
            headers: { Accept: 'application/json' },
        });
        const lrc = extractLrc(resp);
        if (!lrc) {
            throw new Error(`No lyrics from ${baseUrl}`);
        }
        return { server: baseUrl, lrc };
    }

    async getLyrics(
        title: string,
        artist: string,
        album?: string | null,
        duration?: number | null,
        isrc?: string | null,
    ): Promise<string | null> {
        const cacheKey = this.getCacheKey(artist, title);
        const cached = this.cache.get(cacheKey);
        if (cached && Date.now() - cached.timestamp < this.cacheExpiry) {
            return cached.lrc;
        }

        const servers = this.getServers();
        try {
            const winner = await Promise.any(
                servers.map((srv) =>
                    this.fetchFromServer(srv, title, artist, album, duration, isrc),
                ),
            );
            this.lastWorkingServer = winner.server;
            this.cache.set(cacheKey, { lrc: winner.lrc, timestamp: Date.now() });
            return winner.lrc;
        } catch {
            this.cache.set(cacheKey, { lrc: null, timestamp: Date.now() });
            return null;
        }
    }
}
