import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    extractFirstArtistBrowseId,
    extractFirstAlbumBrowseId,
    parseYouTubeArtistPage,
    parseYouTubeAlbumPage,
    fetchArtistAboutWithFallback,
    clearYouTubeMetadataCache,
} from './youtube-metadata';
import * as network from '$lib/network';
import * as tauriApi from '$lib/api/tauri';

vi.mock('$lib/network', () => ({
    proxyFetch: vi.fn(),
}));

vi.mock('$lib/api/tauri', () => ({
    getArtistMusicBrainzInfo: vi.fn(),
}));

const sampleArtistSearch = {
    contents: {
        tabbedSearchResultsRenderer: {
            tabs: [
                {
                    tabRenderer: {
                        content: {
                            sectionListRenderer: {
                                contents: [
                                    {
                                        musicShelfRenderer: {
                                            contents: [
                                                {
                                                    musicResponsiveListItemRenderer: {
                                                        flexColumns: [
                                                            {
                                                                musicResponsiveListItemFlexColumnRenderer: {
                                                                    text: { runs: [{ text: 'Coldplay' }] },
                                                                },
                                                            },
                                                        ],
                                                        navigationEndpoint: {
                                                            browseEndpoint: { browseId: 'UCIaFw5VBEK8qaW6nRpx_qnw' },
                                                        },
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
            ],
        },
    },
};

const sampleArtistBrowse = {
    header: {
        musicImmersiveHeaderRenderer: {
            title: { runs: [{ text: 'Coldplay' }] },
            description: { runs: [{ text: 'British rock band formed in London in 1997.' }] },
            monthlyListenerCount: { runs: [{ text: '120M monthly audience' }] },
            thumbnail: {
                musicThumbnailRenderer: {
                    thumbnail: {
                        thumbnails: [
                            { url: 'https://yt3.googleusercontent.com/abc=w400-h400-p-l90-rj', width: 400, height: 400 },
                        ],
                    },
                },
            },
        },
    },
    contents: {
        singleColumnBrowseResultsRenderer: {
            tabs: [
                {
                    tabRenderer: {
                        content: {
                            sectionListRenderer: {
                                contents: [
                                    {
                                        musicCarouselShelfRenderer: {
                                            header: {
                                                musicCarouselShelfBasicHeaderRenderer: {
                                                    title: { runs: [{ text: 'Albums' }] },
                                                },
                                            },
                                            contents: [
                                                {
                                                    musicTwoRowItemRenderer: {
                                                        title: { runs: [{ text: 'Moon Music' }] },
                                                        subtitle: { runs: [{ text: '2024' }] },
                                                        navigationEndpoint: {
                                                            browseEndpoint: { browseId: 'MPREb_pnVvyDhXXd0' },
                                                        },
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
            ],
        },
    },
};

const sampleAlbumBrowse = {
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
                                            title: { runs: [{ text: 'Moon Music' }] },
                                            subtitle: { runs: [{ text: 'Album • 2024' }] },
                                            straplineTextOne: {
                                                runs: [
                                                    {
                                                        text: 'Coldplay',
                                                        navigationEndpoint: {
                                                            browseEndpoint: { browseId: 'UCIaFw5VBEK8qaW6nRpx_qnw' },
                                                        },
                                                    },
                                                ],
                                            },
                                            description: {
                                                musicDescriptionShelfRenderer: {
                                                    description: {
                                                        runs: [{ text: 'Moon Music is the tenth studio album by Coldplay.' }],
                                                    },
                                                },
                                            },
                                        },
                                    },
                                ],
                            },
                        },
                    },
                },
            ],
        },
    },
};

describe('youtube-metadata service', () => {
    beforeEach(() => {
        clearYouTubeMetadataCache();
        vi.clearAllMocks();
    });

    it('extracts artist and album browse IDs from search results', () => {
        expect(extractFirstArtistBrowseId(sampleArtistSearch, 'Coldplay')).toBe('UCIaFw5VBEK8qaW6nRpx_qnw');

        const albumSearch = {
            items: [
                {
                    musicResponsiveListItemRenderer: {
                        flexColumns: [
                            { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Moon Music' }] } } },
                        ],
                        navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_pnVvyDhXXd0' } },
                    },
                },
            ],
        };
        expect(extractFirstAlbumBrowseId(albumSearch, 'Moon Music')).toBe('MPREb_pnVvyDhXXd0');
    });

    it('parses YouTube Music artist page with bio, monthly audience, and albums', () => {
        const artist = parseYouTubeArtistPage(sampleArtistBrowse, 'UCIaFw5VBEK8qaW6nRpx_qnw');
        expect(artist.name).toBe('Coldplay');
        expect(artist.bio).toBe('British rock band formed in London in 1997.');
        expect(artist.disambiguation).toBe('120M monthly audience');
        expect(artist.albums).toHaveLength(1);
        expect(artist.albums?.[0]).toMatchObject({
            id: 'MPREb_pnVvyDhXXd0',
            title: 'Moon Music',
            year: 2024,
            release_type: 'Album',
        });
    });

    it('parses YouTube Music album page with description and metadata', () => {
        const album = parseYouTubeAlbumPage(sampleAlbumBrowse, 'MPREb_pnVvyDhXXd0');
        expect(album.title).toBe('Moon Music');
        expect(album.artist).toBe('Coldplay');
        expect(album.year).toBe(2024);
        expect(album.description).toBe('Moon Music is the tenth studio album by Coldplay.');
    });

    it('returns YouTube Music bio first without calling MusicBrainz', async () => {
        const mockProxyFetch = vi.mocked(network.proxyFetch);
        const mockMb = vi.mocked(tauriApi.getArtistMusicBrainzInfo);
        mockProxyFetch
            .mockResolvedValueOnce(sampleArtistSearch)
            .mockResolvedValueOnce(sampleArtistBrowse);

        const res = await fetchArtistAboutWithFallback('Coldplay');
        expect(res?.source).toBe('youtube');
        expect(res?.bio).toBe('British rock band formed in London in 1997.');
        expect(mockMb).not.toHaveBeenCalled();
    });

    it('falls back to MusicBrainz when YouTube Music has no bio', async () => {
        const mockProxyFetch = vi.mocked(network.proxyFetch);
        const mockMb = vi.mocked(tauriApi.getArtistMusicBrainzInfo);
        mockProxyFetch.mockResolvedValueOnce({}); // no artist match on YTM
        mockMb.mockResolvedValueOnce({
            mbid: 'mb-123',
            name: 'Indie Artist',
            genres: ['indie'],
            bio: 'Bio from MusicBrainz.',
            wikipedia_url: 'https://en.wikipedia.org/wiki/Indie_Artist',
            disambiguation: null,
        });

        const res = await fetchArtistAboutWithFallback('Indie Artist');
        expect(res?.source).toBe('musicbrainz');
        expect(res?.bio).toBe('Bio from MusicBrainz.');
        expect(mockMb).toHaveBeenCalledWith('Indie Artist');
    });
});
