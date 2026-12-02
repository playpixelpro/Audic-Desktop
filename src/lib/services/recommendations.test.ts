import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchRecommendationsWaterfall } from './recommendations';
import * as network from '$lib/network';
import * as tauriApi from '$lib/api/tauri';
import * as ytCharts from './youtube-charts';

vi.mock('$lib/network', () => ({
    proxyFetch: vi.fn(),
}));

vi.mock('$lib/api/tauri', () => ({
    getLastfmStatus: vi.fn(),
    fetchListenbrainzRecommendations: vi.fn(),
}));

vi.mock('./youtube-charts', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./youtube-charts')>();
    return {
        ...actual,
        fetchYouTubeMusicChart: vi.fn(),
    };
});

describe('recommendations waterfall (Last.fm -> YouTube Music -> ListenBrainz)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('uses Last.fm first when connected and API succeeds', async () => {
        vi.mocked(tauriApi.getLastfmStatus).mockResolvedValueOnce({
            connected: true,
            username: 'musicfan',
        });

        vi.mocked(network.proxyFetch)
            // user.getTopTracks
            .mockResolvedValueOnce({
                toptracks: {
                    track: [{ name: 'Yellow', artist: { name: 'Coldplay' } }],
                },
            })
            // track.getSimilar
            .mockResolvedValueOnce({
                similartracks: {
                    track: [
                        {
                            name: 'The Scientist',
                            artist: { name: 'Coldplay' },
                            match: 0.92,
                        },
                    ],
                },
            });

        const res = await fetchRecommendationsWaterfall({
            listenBrainzEnabled: true,
            listenBrainzTokenSet: true,
        });

        expect(res.source).toBe('lastfm');
        expect(res.username).toBe('musicfan');
        expect(res.tracks).toHaveLength(1);
        expect(res.tracks[0].track_name).toBe('The Scientist');
        expect(res.tracks[0].score).toBe(0.92);
        expect(tauriApi.fetchListenbrainzRecommendations).not.toHaveBeenCalled();
    });

    it('falls back to YouTube Music when Last.fm is not connected or errors', async () => {
        vi.mocked(tauriApi.getLastfmStatus).mockResolvedValueOnce({
            connected: true,
            username: 'musicfan',
        });

        // Last.fm returns error 33 -> triggers fallback to YouTube Music
        vi.mocked(network.proxyFetch)
            .mockResolvedValueOnce({ error: 33, message: 'Pro Required' })
            // YouTube Music FEmusic_home returns empty, so chart fallback runs
            .mockResolvedValueOnce({});

        vi.mocked(ytCharts.fetchYouTubeMusicChart).mockResolvedValueOnce({
            kind: 'top100',
            countryCode: 'PH',
            title: 'Top 100 Philippines',
            fetchedAt: Date.now(),
            tracks: [
                {
                    id: 'vid12345678',
                    external_id: 'vid12345678',
                    source_type: 'youtube',
                    title: 'OPM Hit',
                    artist: 'OPM Artist',
                    cover_url: 'https://i.ytimg.com/vi/vid12345678/hqdefault.jpg',
                },
            ],
        });

        const res = await fetchRecommendationsWaterfall({
            listenBrainzEnabled: true,
            listenBrainzTokenSet: true,
        });

        expect(res.source).toBe('youtube');
        expect(res.tracks).toHaveLength(1);
        expect(res.tracks[0]).toMatchObject({
            track_name: 'OPM Hit',
            artist_name: 'OPM Artist',
            external_id: 'vid12345678',
            source: 'youtube',
        });
        expect(tauriApi.fetchListenbrainzRecommendations).not.toHaveBeenCalled();
    });

    it('falls back to ListenBrainz last when both Last.fm and YouTube Music fail', async () => {
        vi.mocked(tauriApi.getLastfmStatus).mockResolvedValueOnce({
            connected: false,
            username: null,
        });

        vi.mocked(network.proxyFetch).mockRejectedValueOnce(new Error('YTM offline'));
        vi.mocked(ytCharts.fetchYouTubeMusicChart).mockRejectedValueOnce(
            new Error('YTM charts offline'),
        );
        vi.mocked(tauriApi.fetchListenbrainzRecommendations).mockResolvedValueOnce([
            {
                recording_mbid: 'mb-rec-1',
                track_name: 'LB Track',
                artist_name: 'LB Artist',
                release_name: 'LB Album',
                score: 0.85,
                local_track_id: null,
            },
        ]);

        const res = await fetchRecommendationsWaterfall({
            listenBrainzEnabled: true,
            listenBrainzTokenSet: true,
        });

        expect(res.source).toBe('listenbrainz');
        expect(res.tracks).toHaveLength(1);
        expect(res.tracks[0].track_name).toBe('LB Track');
        expect(tauriApi.fetchListenbrainzRecommendations).toHaveBeenCalledTimes(1);
    });
});
