import { describe, it, expect } from 'vitest';
import type { Track, TrackWithCount } from '$lib/api/tauri';
import {
    buildBrainInterestProfile,
    calculateMatchingScore,
    getRecommendedLibraryTracks,
} from './brainRecommendations';

function makeTrack(overrides: Partial<Track> & { id: number }): Track {
    return {
        path: `/music/${overrides.id}.flac`,
        title: `Track ${overrides.id}`,
        artist: 'Unknown Artist',
        artists: overrides.artist ? [overrides.artist] : ['Unknown Artist'],
        album: 'Unknown Album',
        track_number: 1,
        duration: 200,
        album_id: 1,
        format: 'FLAC',
        bitrate: 1000,
        genre: null,
        date_added: null,
        ...overrides,
    };
}

describe('brainRecommendations', () => {
    it('builds artist, album, and genre affinities with liked tracks weighted higher', () => {
        const top: TrackWithCount[] = [
            {
                track: makeTrack({ id: 1, artist: 'Artist A', album_id: 10, genre: 'Synthwave' }),
                play_count: 5,
            },
        ];
        const liked: Track[] = [
            makeTrack({ id: 2, artist: 'Artist B', album_id: 20, genre: 'Jazz' }),
            makeTrack({ id: 3, artist: 'Artist B', album_id: 20, genre: 'Jazz' }),
        ];

        const profile = buildBrainInterestProfile(top, liked);
        expect(profile.totalInteractions).toBeGreaterThan(0);
        expect(profile.artistAffinities.get('artist b')).toBe(1);
        expect((profile.artistAffinities.get('artist a') ?? 0)).toBeLessThan(1);
        expect(profile.genreAffinities.get('jazz')).toBe(1);
    });

    it('scores tracks matching user interest profile higher than unrelated tracks', () => {
        const likedTrack = makeTrack({ id: 1, artist: 'Daft Punk', album_id: 10, genre: 'Electronic' });
        const profile = buildBrainInterestProfile([], [likedTrack]);

        const matchingCandidate = makeTrack({ id: 2, artist: 'Daft Punk', album_id: 10, genre: 'Electronic' });
        const unrelatedCandidate = makeTrack({ id: 3, artist: 'Beethoven', album_id: 99, genre: 'Classical' });

        expect(calculateMatchingScore(matchingCandidate, profile)).toBeGreaterThan(
            calculateMatchingScore(unrelatedCandidate, profile)
        );
    });

    it('surfaces unplayed library tracks from matching artists and diversifies repeated artists', () => {
        const libraryTracks: Track[] = [
            makeTrack({ id: 1, artist: 'Artist A', album_id: 10, genre: 'Rock' }),
            makeTrack({ id: 2, artist: 'Artist A', album_id: 10, genre: 'Rock' }),
            makeTrack({ id: 3, artist: 'Artist A', album_id: 10, genre: 'Rock' }),
            makeTrack({ id: 4, artist: 'Artist B', album_id: 20, genre: 'Rock' }),
            makeTrack({ id: 5, artist: 'Artist C', album_id: 30, genre: 'Pop' }),
        ];

        const topTracks: TrackWithCount[] = [{ track: libraryTracks[0], play_count: 10 }];
        const likedTracks: Track[] = [libraryTracks[3]];

        const recs = getRecommendedLibraryTracks({
            libraryTracks,
            topTracks,
            likedTracks,
            recentlyPlayed: [],
            limit: 4,
        });

        expect(recs).toHaveLength(4);
        // Both Artist A and Artist B should appear in the top 2 due to diversity penalty
        const topTwoArtists = new Set(recs.slice(0, 2).map((t) => t.artist));
        expect(topTwoArtists.has('Artist A')).toBe(true);
        expect(topTwoArtists.has('Artist B')).toBe(true);
    });

    it('falls back gracefully to library tracks when there is no play history or likes', () => {
        const libraryTracks = [
            makeTrack({ id: 1, artist: 'A1' }),
            makeTrack({ id: 2, artist: 'A2' }),
            makeTrack({ id: 3, artist: 'A3' }),
        ];

        const recs = getRecommendedLibraryTracks({
            libraryTracks,
            topTracks: [],
            likedTracks: [],
            recentlyPlayed: [],
            limit: 3,
        });

        expect(recs).toHaveLength(3);
    });
});
