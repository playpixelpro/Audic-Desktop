/**
 * KuGou Lyrics API provider (ported from Audic Android)
 * Searches KuGou by title/artist + duration and downloads Base64-decoded synced LRC.
 */

import { proxyFetch } from '../network';

const PAGE_SIZE = 8;
const HEAD_CUT_LIMIT = 30;
const DURATION_TOLERANCE = 8;

interface KuGouSongInfo {
    hash: string;
    duration: number; // seconds
}

interface KuGouSearchSongResponse {
    data?: {
        info?: KuGouSongInfo[];
    };
}

interface KuGouCandidate {
    id: string | number;
    accesskey: string;
}

interface KuGouSearchLyricsResponse {
    candidates?: KuGouCandidate[];
}

interface KuGouDownloadResponse {
    content?: string;
}

const ACCEPTED_REGEX = /^\[\d\d:\d\d\.\d{2,3}\].*/;
const BANNED_REGEX = /^.+\].+[:：].+/;

function normalizeTitle(title: string): string {
    return title
        .replace(/\(.*\)/g, '')
        .replace(/（.*）/g, '')
        .replace(/「.*」/g, '')
        .replace(/『.*』/g, '')
        .replace(/<.*>/g, '')
        .replace(/《.*》/g, '')
        .replace(/〈.*〉/g, '')
        .replace(/＜.*＞/g, '')
        .trim();
}

function normalizeArtist(artist: string): string {
    return artist
        .replace(/, /g, '、')
        .replace(/ & /g, '、')
        .replace(/\./g, '')
        .replace(/和/g, '、')
        .replace(/\(.*\)/g, '')
        .replace(/（.*）/g, '')
        .trim();
}

function decodeBase64Utf8(b64: string): string {
    const binary = atob(b64.replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
}

function normalizeKuGouLrc(raw: string): string {
    const lines = raw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => ACCEPTED_REGEX.test(l));

    if (lines.length === 0) return '';

    let headCutLine = 0;
    for (let i = Math.min(HEAD_CUT_LIMIT, lines.length - 1); i >= 0; i--) {
        if (BANNED_REGEX.test(lines[i])) {
            headCutLine = i + 1;
            break;
        }
    }
    const afterHead = lines.slice(headCutLine);

    let tailCutLine = 0;
    for (let i = Math.min(Math.max(0, lines.length - HEAD_CUT_LIMIT), lines.length - 1); i >= 0; i--) {
        if (BANNED_REGEX.test(lines[lines.length - 1 - i])) {
            tailCutLine = i + 1;
            break;
        }
    }
    const finalLines = tailCutLine > 0 ? afterHead.slice(0, -tailCutLine) : afterHead;
    return finalLines.join('\n');
}

export class KuGou {
    private cache = new Map<string, { lrc: string | null; timestamp: number }>();
    private cacheExpiry = 24 * 60 * 60 * 1000;

    private getCacheKey(artist: string, title: string): string {
        return `${artist.toLowerCase()}|${title.toLowerCase()}`;
    }

    private buildQuery(title: string, artist: string, album?: string | null): string {
        let q = `${normalizeTitle(title)} - ${normalizeArtist(artist)}`;
        if (album && album.trim()) {
            q += ` ${album.trim()}`;
        }
        return q;
    }

    private async searchSongs(query: string): Promise<KuGouSongInfo[]> {
        const url =
            `https://mobileservice.kugou.com/api/v3/search/song` +
            `?version=9108&plat=0&pagesize=${PAGE_SIZE}&showtype=0` +
            `&keyword=${encodeURIComponent(query)}`;
        const resp = await proxyFetch<KuGouSearchSongResponse>(url, {
            headers: { Accept: 'application/json' },
        });
        return resp?.data?.info ?? [];
    }

    private async searchLyricsByHash(hash: string): Promise<KuGouCandidate | null> {
        const url =
            `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc` +
            `&hash=${encodeURIComponent(hash)}`;
        const resp = await proxyFetch<KuGouSearchLyricsResponse>(url, {
            headers: { Accept: 'application/json' },
        });
        return resp?.candidates?.[0] ?? null;
    }

    private async searchLyricsByKeyword(
        query: string,
        duration?: number | null,
    ): Promise<KuGouCandidate | null> {
        let url =
            `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc` +
            `&keyword=${encodeURIComponent(query)}`;
        if (duration && duration > 0) {
            url += `&duration=${Math.round(duration) * 1000}`;
        }
        const resp = await proxyFetch<KuGouSearchLyricsResponse>(url, {
            headers: { Accept: 'application/json' },
        });
        return resp?.candidates?.[0] ?? null;
    }

    private async downloadLyrics(candidate: KuGouCandidate): Promise<string | null> {
        const url =
            `https://lyrics.kugou.com/download?fmt=lrc&charset=utf8&client=pc&ver=1` +
            `&id=${encodeURIComponent(String(candidate.id))}` +
            `&accesskey=${encodeURIComponent(candidate.accesskey)}`;
        const resp = await proxyFetch<KuGouDownloadResponse>(url, {
            headers: { Accept: 'application/json' },
        });
        if (!resp?.content) return null;
        const decoded = decodeBase64Utf8(resp.content);
        const normalized = normalizeKuGouLrc(decoded);
        return normalized.trim() || null;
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
            return cached.lrc;
        }

        const query = this.buildQuery(title, artist, album);
        const dur = duration && duration > 0 ? Math.round(duration) : -1;

        try {
            let candidate: KuGouCandidate | null = null;

            const songs = await this.searchSongs(query);
            for (const song of songs) {
                if (dur === -1 || Math.abs(song.duration - dur) <= DURATION_TOLERANCE) {
                    candidate = await this.searchLyricsByHash(song.hash);
                    if (candidate) break;
                }
            }

            if (!candidate) {
                candidate = await this.searchLyricsByKeyword(query, dur > 0 ? dur : null);
            }

            if (!candidate) {
                this.cache.set(cacheKey, { lrc: null, timestamp: Date.now() });
                return null;
            }

            const lrc = await this.downloadLyrics(candidate);
            this.cache.set(cacheKey, { lrc, timestamp: Date.now() });
            return lrc;
        } catch (error) {
            console.warn(`[KuGou] fetch failed for "${title}" by "${artist}":`, error);
            return null;
        }
    }
}
