import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    parseDurationText,
    parseYouTubePlaylistTracks,
    extractChartPlaylistBrowseIds,
    pickChartPlaylist,
    fetchYouTubeMusicChart,
    clearYouTubeChartsCache,
    DEFAULT_CHART_COUNTRY,
} from './youtube-charts';
import * as network from '$lib/network';

vi.mock('$lib/network', () => ({
    proxyFetch: vi.fn(),
}));

const samplePlaylistResponse = {
    contents: {
        twoColumnBrowseResultsRenderer: {
            tabs: [
                {
                    tabRenderer: {
                        content: {
                            sectionListRenderer: {
                                contents: [
                                    {
                                        musicResponsiveHeaderRenderer: {
                                            title: { runs: [{ text: 'Top 100 Songs Global' }] },
                                        },
                                    },
                                ],
                            },
                        },
                    },
                },
            ],
            secondaryContents: {
                sectionListRenderer: {
                    contents: [
                        {
                            musicPlaylistShelfRenderer: {
                                contents: [
                                    {
                                        musicResponsiveListItemRenderer: {
                                            playlistItemData: { videoId: 'abc12345678' },
                                            flexColumns: [
                                                {
                                                    musicResponsiveListItemFlexColumnRenderer: {
                                                        text: {
                                                            runs: [
                                                                {
                                                                    text: 'Hit Song One',
                                                                    navigationEndpoint: {
                                                                        watchEndpoint: { videoId: 'abc12345678' },
                                                                    },
                                                                },
                                                            ],
                                                        },
                                                    },
                                                },
                                                {
                                                    musicResponsiveListItemFlexColumnRenderer: {
                                                        text: {
                                                            runs: [
                                                                {
                                                                    text: 'Artist A',
                                                                    navigationEndpoint: {
                                                                        browseEndpoint: {
                                                                            browseId: 'UC_ARTIST_A',
                                                                            browseEndpointContextSupportedConfigs: {
                                                                                browseEndpointContextMusicConfig: {
                                                                                    pageType: 'MUSIC_PAGE_TYPE_ARTIST',
                                                                                },
                                                                            },
                                                                        },
                                                                    },
                                                                },
                                                                { text: ' & ' },
                                                                {
                                                                    text: 'Artist B',
                                                                    navigationEndpoint: {
                                                                        browseEndpoint: {
                                                                            browseId: 'UC_ARTIST_B',
                                                                            browseEndpointContextSupportedConfigs: {
                                                                                browseEndpointContextMusicConfig: {
                                                                                    pageType: 'MUSIC_PAGE_TYPE_ARTIST',
                                                                                },
                                                                            },
                                                                        },
                                                                    },
                                                                },
                                                            ],
                                                        },
                                                    },
                                                },
                                                {
                                                    musicResponsiveListItemFlexColumnRenderer: {
                                                        text: {
                                                            runs: [
                                                                {
                                                                    text: 'Great Album',
                                                                    navigationEndpoint: {
                                                                        browseEndpoint: { browseId: 'MPREb_123' },
                                                                    },
                                                                },
                                                            ],
                                                        },
                                                    },
                                                },
                                            ],
                                            fixedColumns: [
                                                {
                                                    musicResponsiveListItemFixedColumnRenderer: {
                                                        text: { runs: [{ text: '3:45' }] },
                                                    },
                                                },
                                            ],
                                            thumbnail: {
                                                musicThumbnailRenderer: {
                                                    thumbnail: {
                                                        thumbnails: [
                                                            {
                                                                url: 'https://i.ytimg.com/vi/abc12345678/mqdefault.jpg?sqp=xyz',
                                                                width: 320,
                                                                height: 180,
                                                            },
                                                        ],
                                                    },
                                                },
                                            },
                                        },
                                    },
                                    // Duplicate videoId should be deduplicated
                                    {
                                        musicResponsiveListItemRenderer: {
                                            playlistItemData: { videoId: 'abc12345678' },
                                            flexColumns: [
                                                {
                                                    musicResponsiveListItemFlexColumnRenderer: {
                                                        text: { runs: [{ text: 'Hit Song One' }] },
                                                    },
                                                },
                                            ],
                                        },
                                    },
                                ],
                            },
                        },
                    ],
                },
            },
        },
    },
};

describe('youtube-charts service', () => {
    beforeEach(() => {
        clearYouTubeChartsCache();
        vi.clearAllMocks();
    });

    it('parses duration strings correctly', () => {
        expect(parseDurationText('3:45')).toBe(225);
        expect(parseDurationText('1:02:03')).toBe(3723);
        expect(parseDurationText('')).toBe(0);
        expect(parseDurationText('invalid')).toBe(0);
    });

    it('parses YouTube Music playlist tracks and deduplicates video IDs', () => {
        const parsed = parseYouTubePlaylistTracks(samplePlaylistResponse);
        expect(parsed.title).toBe('Top 100 Songs Global');
        expect(parsed.tracks).toHaveLength(1);
        expect(parsed.tracks[0]).toMatchObject({
            id: 'abc12345678',
            external_id: 'abc12345678',
            source_type: 'youtube',
            title: 'Hit Song One',
            artist: 'Artist A, Artist B',
            artist_id: 'UC_ARTIST_A',
            album: 'Great Album',
            album_id: 'MPREb_123',
            duration: 225,
            cover_url: 'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
            track_number: 1,
        });
    });

    it('extracts chart playlist browse IDs from FEmusic_charts', () => {
        const mockCharts = {
            items: [
                {
                    musicTwoRowItemRenderer: {
                        title: { runs: [{ text: 'Trending 20 Global' }] },
                        navigationEndpoint: { browseEndpoint: { browseId: 'VLOLAK5uy_trending' } },
                    },
                },
                {
                    musicTwoRowItemRenderer: {
                        title: { runs: [{ text: 'Top 100 Music Videos' }] },
                        navigationEndpoint: { browseEndpoint: { browseId: 'VLPL4fGSI1pDJn5kI81' } },
                    },
                },
            ],
        };
        const playlists = extractChartPlaylistBrowseIds(mockCharts);
        expect(playlists).toEqual([
            { title: 'Trending 20 Global', browseId: 'VLOLAK5uy_trending' },
            { title: 'Top 100 Music Videos', browseId: 'VLPL4fGSI1pDJn5kI81' },
        ]);
    });

    it('defaults to Philippines and picks country-specific Top 100 excluding Live Performances', () => {
        expect(DEFAULT_CHART_COUNTRY).toBe('PH');
        const playlists = [
            { title: 'Top 100 Live Performances - United States', browseId: 'VL_LIVE' },
            { title: 'Trending 20 United States', browseId: 'VL_TRENDING' },
            { title: 'Top 100 Music Videos United States', browseId: 'VL_TOP100' },
        ];
        expect(pickChartPlaylist(playlists, 'top100')?.browseId).toBe('VL_TOP100');
        expect(pickChartPlaylist(playlists, 'trending')?.browseId).toBe('VL_TRENDING');
    });

    it('fetches and caches Global Top 100 Songs and country-specific charts separately', async () => {
        const mockProxyFetch = vi.mocked(network.proxyFetch);
        mockProxyFetch.mockResolvedValueOnce(samplePlaylistResponse);

        const first = await fetchYouTubeMusicChart('top100', 'ZZ');
        expect(first.kind).toBe('top100');
        expect(first.countryCode).toBe('ZZ');
        expect(first.title).toBe('Top 100 Songs Global');
        expect(first.tracks).toHaveLength(1);
        expect(mockProxyFetch).toHaveBeenCalledTimes(1);

        // Second call hits cache
        const second = await fetchYouTubeMusicChart('top100', 'ZZ');
        expect(second.tracks).toHaveLength(1);
        expect(mockProxyFetch).toHaveBeenCalledTimes(1);

        // Force refresh bypasses cache
        mockProxyFetch.mockResolvedValueOnce(samplePlaylistResponse);
        await fetchYouTubeMusicChart('top100', 'ZZ', true);
        expect(mockProxyFetch).toHaveBeenCalledTimes(2);
    });
});
