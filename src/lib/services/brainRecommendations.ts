// On-device library recommendation engine ported from Audic Brain
// (BrainInterestProfileBuilder + BrainRecommendationEngine).
// Works 100% offline using local library metadata, play counts, likes, and recent plays.

import type { Track, TrackWithCount } from '$lib/api/tauri';

export const BRAIN_CONSTANTS = {
    // Interest matching weights (matching Audic BrainConstants.kt)
    INTEREST_MAX_SCORE: 100,
    ARTIST_AFFINITY_MULTIPLIER: 3.0,
    ALBUM_AFFINITY_MULTIPLIER: 1.5,
    GENRE_AFFINITY_MULTIPLIER: 2.0,

    // Freshness & discovery
    FRESHNESS_MAX_SCORE: 30,
    UNPLAYED_GEM_BONUS: 12,
    LIKED_BONUS: 8,

    // Diversity
    ARTIST_REPEAT_PENALTY: -25,

    // Recency
    RECENCY_BOOST: 15,
    JUST_PLAYED_COOLDOWN: -20,
} as const;

export interface BrainInterestProfile {
    artistAffinities: Map<string, number>; // normalized artist name -> 0..1
    albumAffinities: Map<string, number>;  // album key -> 0..1
    genreAffinities: Map<string, number>;  // normalized genre -> 0..1
    totalInteractions: number;
}

export interface RecommendationInput {
    libraryTracks: Track[];
    topTracks: TrackWithCount[];
    likedTracks: Track[];
    recentlyPlayed: Track[];
    limit?: number;
    shuffleSeed?: number;
}

function normalizeKey(value: string | null | undefined): string {
    return (value ?? '').trim().toLowerCase();
}

function getTrackArtists(track: Track): string[] {
    if (track.artists && track.artists.length > 0) {
        return track.artists.map(normalizeKey).filter(Boolean);
    }
    const single = normalizeKey(track.artist);
    return single ? [single] : [];
}

function getAlbumKey(track: Track): string {
    if (track.album_id != null) return `id:${track.album_id}`;
    const name = normalizeKey(track.album);
    return name ? `name:${name}` : '';
}

function getTrackGenres(track: Track): string[] {
    const raw = normalizeKey(track.genre);
    if (!raw) return [];
    return raw
        .split(/[;,/]/)
        .map((g) => g.trim())
        .filter(Boolean);
}

/**
 * Build an on-device interest profile from top tracks, liked tracks, and recently played tracks.
 */
export function buildBrainInterestProfile(
    topTracks: TrackWithCount[],
    likedTracks: Track[],
    recentlyPlayed: Track[] = []
): BrainInterestProfile {
    const artistScores = new Map<string, number>();
    const albumScores = new Map<string, number>();
    const genreScores = new Map<string, number>();

    let totalInteractions = 0;

    const addWeight = (track: Track, weight: number) => {
        for (const artist of getTrackArtists(track)) {
            artistScores.set(artist, (artistScores.get(artist) ?? 0) + weight);
        }
        const albumKey = getAlbumKey(track);
        if (albumKey) {
            albumScores.set(albumKey, (albumScores.get(albumKey) ?? 0) + weight);
        }
        for (const genre of getTrackGenres(track)) {
            genreScores.set(genre, (genreScores.get(genre) ?? 0) + weight);
        }
    };

    // 1. Top songs (weighted by log-scaled play count so one loop doesn't drown everything else)
    for (const entry of topTracks) {
        const playWeight = Math.max(1, Math.log2(entry.play_count + 1));
        addWeight(entry.track, playWeight);
        totalInteractions += Math.max(1, entry.play_count);
    }

    // 2. Liked songs (double weight, matching Audic Brain)
    for (const track of likedTracks) {
        addWeight(track, 2);
        totalInteractions += 2;
    }

    // 3. Recently played (captures current mood)
    for (const track of recentlyPlayed) {
        addWeight(track, 1);
        totalInteractions += 1;
    }

    const normalizeMap = (raw: Map<string, number>): Map<string, number> => {
        let max = 0;
        for (const v of raw.values()) {
            if (v > max) max = v;
        }
        const out = new Map<string, number>();
        if (max <= 0) return out;
        for (const [k, v] of raw.entries()) {
            out.set(k, Math.min(1, Math.max(0, v / max)));
        }
        return out;
    };

    return {
        artistAffinities: normalizeMap(artistScores),
        albumAffinities: normalizeMap(albumScores),
        genreAffinities: normalizeMap(genreScores),
        totalInteractions,
    };
}

/**
 * Calculate 0..100 interest match score for a track against the user's profile.
 */
export function calculateMatchingScore(
    track: Track,
    profile: BrainInterestProfile
): number {
    if (profile.totalInteractions <= 0) return 0;

    let score = 0;

    // Artist matching (take strongest artist match plus partial credit for collaborators)
    const artists = getTrackArtists(track);
    if (artists.length > 0) {
        let artistSum = 0;
        for (const artist of artists) {
            const affinity = profile.artistAffinities.get(artist);
            if (affinity) {
                artistSum += affinity * BRAIN_CONSTANTS.ARTIST_AFFINITY_MULTIPLIER;
            }
        }
        score += Math.min(BRAIN_CONSTANTS.ARTIST_AFFINITY_MULTIPLIER * 1.25, artistSum);
    }

    // Album matching
    const albumKey = getAlbumKey(track);
    if (albumKey) {
        const affinity = profile.albumAffinities.get(albumKey);
        if (affinity) {
            score += affinity * BRAIN_CONSTANTS.ALBUM_AFFINITY_MULTIPLIER;
        }
    }

    // Genre matching
    const genres = getTrackGenres(track);
    if (genres.length > 0) {
        let bestGenre = 0;
        for (const genre of genres) {
            const affinity = profile.genreAffinities.get(genre) ?? 0;
            if (affinity > bestGenre) bestGenre = affinity;
        }
        score += bestGenre * BRAIN_CONSTANTS.GENRE_AFFINITY_MULTIPLIER;
    }

    const normalized = Math.round((score / 6.0) * 100);
    return Math.min(BRAIN_CONSTANTS.INTEREST_MAX_SCORE, Math.max(0, normalized));
}

function seededRandom(seed: number): () => number {
    let s = seed | 0;
    return () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function lightBucketShuffle<T>(items: T[], bucketSize: number, seed: number): T[] {
    const rand = seededRandom(seed);
    const result: T[] = [];
    for (let i = 0; i < items.length; i += bucketSize) {
        const bucket = items.slice(i, i + bucketSize);
        for (let j = bucket.length - 1; j > 0; j--) {
            const k = Math.floor(rand() * (j + 1));
            [bucket[j], bucket[k]] = [bucket[k], bucket[j]];
        }
        result.push(...bucket);
    }
    return result;
}

/**
 * Score, diversify, and rank recommended songs from the local library.
 */
export function getRecommendedLibraryTracks({
    libraryTracks,
    topTracks,
    likedTracks,
    recentlyPlayed,
    limit = 20,
    shuffleSeed = 0,
}: RecommendationInput): Track[] {
    // Deduplicate candidate pool from library + activity + likes
    const candidateMap = new Map<number, Track>();
    for (const track of libraryTracks) {
        candidateMap.set(track.id, track);
    }
    for (const entry of topTracks) {
        if (!candidateMap.has(entry.track.id)) {
            candidateMap.set(entry.track.id, entry.track);
        }
    }
    for (const track of likedTracks) {
        if (!candidateMap.has(track.id)) {
            candidateMap.set(track.id, track);
        }
    }

    const candidates = Array.from(candidateMap.values());
    if (candidates.length === 0) return [];

    const profile = buildBrainInterestProfile(topTracks, likedTracks, recentlyPlayed);
    const topTrackIds = new Set(topTracks.map((t) => t.track.id));
    const likedIds = new Set(likedTracks.map((t) => t.id));
    const recentIds = new Set(recentlyPlayed.map((t) => t.id));
    const veryRecentIds = new Set(recentlyPlayed.slice(0, 3).map((t) => t.id));

    const now = Date.now();
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    const rand = seededRandom(shuffleSeed || 1337);

    // 1. Score all candidates
    const scored = candidates.map((track) => {
        let score = 0;

        if (profile.totalInteractions > 0) {
            const matchScore = calculateMatchingScore(track, profile);
            score += matchScore;

            // Surface library gems from artists/albums/genres the user likes that aren't already in Top Songs
            if (matchScore >= 25 && !topTrackIds.has(track.id)) {
                score += BRAIN_CONSTANTS.UNPLAYED_GEM_BONUS;
            }

            if (likedIds.has(track.id)) {
                score += BRAIN_CONSTANTS.LIKED_BONUS;
            }

            if (veryRecentIds.has(track.id)) {
                score += BRAIN_CONSTANTS.JUST_PLAYED_COOLDOWN;
            } else if (recentIds.has(track.id)) {
                score += BRAIN_CONSTANTS.RECENCY_BOOST;
            }
        }

        // Freshness bonus for tracks added in the last 30 days
        if (track.date_added) {
            const addedMs = Date.parse(track.date_added);
            if (!Number.isNaN(addedMs)) {
                const ageMs = Math.max(0, now - addedMs);
                if (ageMs < thirtyDaysMs) {
                    const freshnessRatio = 1 - ageMs / thirtyDaysMs;
                    score += Math.round(freshnessRatio * BRAIN_CONSTANTS.FRESHNESS_MAX_SCORE);
                }
            }
        }

        // Small deterministic jitter so equal-scored tracks vary nicely on refresh
        score += rand() * 8;

        return { track, score };
    });

    // 2. Sort by raw score, then apply artist diversity penalty (matching BrainRecommendationEngine)
    scored.sort((a, b) => b.score - a.score);

    const artistCounts = new Map<string, number>();
    const diversified = scored.map(({ track, score }) => {
        let finalScore = score;
        const primaryArtist = getTrackArtists(track)[0];
        if (primaryArtist) {
            const count = (artistCounts.get(primaryArtist) ?? 0) + 1;
            artistCounts.set(primaryArtist, count);
            if (count > 1) {
                finalScore += BRAIN_CONSTANTS.ARTIST_REPEAT_PENALTY * (count - 1);
            }
        }
        return { track, score: finalScore };
    });

    diversified.sort((a, b) => b.score - a.score);

    const topPicks = diversified.slice(0, limit).map((item) => item.track);
    if (shuffleSeed > 0) {
        return lightBucketShuffle(topPicks, 3, shuffleSeed);
    }
    return topPicks;
}
