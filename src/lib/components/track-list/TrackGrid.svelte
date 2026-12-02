<script lang="ts">
    import type { Track } from "$lib/api/tauri";
    import { formatDuration } from "$lib/api/tauri";
    import {
        playTracks,
        togglePlay,
        currentTrack,
        isPlaying,
    } from "$lib/stores/player";
    import {
        albums,
        resolveTrackCover,
        loadMoreTracks,
        trackCount,
    } from "$lib/stores/library";
    import { customArtworks } from "$lib/stores/customArtwork";
    import { goToArtistDetail } from "$lib/stores/view";
    import MediaCard from "$lib/components/MediaCard.svelte";
    import EmptyState from "$lib/components/EmptyState.svelte";
    import Icon from "$lib/components/Icon.svelte";
    import { _ } from "svelte-i18n";

    export let tracks: Track[] = [];

    let containerEl: HTMLDivElement;
    let visibleCount = 120;
    const PAGE_INCREMENT = 120;

    let albumMap = new Map<number, any>();
    let lastAlbumsRef = $albums;
    const coverCache = new Map<number, string | null>();

    $: {
        if ($albums !== lastAlbumsRef) {
            albumMap = new Map($albums.map((a) => [a.id, a]));
            lastAlbumsRef = $albums;
            coverCache.clear();
        }
    }

    $: {
        void $customArtworks;
        coverCache.clear();
    }

    $: visibleTracks = tracks.slice(0, visibleCount);
    $: playingTrackId = $currentTrack?.id ?? null;

    function getCover(track: Track): string | null {
        if (coverCache.has(track.id)) {
            return coverCache.get(track.id) ?? null;
        }
        const album = track.album_id ? albumMap.get(track.album_id) : null;
        const resolved = resolveTrackCover(track, album);
        coverCache.set(track.id, resolved);
        return resolved;
    }

    function handlePlay(index: number) {
        const track = tracks[index];
        if (!track) return;
        if (playingTrackId === track.id) {
            togglePlay();
            return;
        }
        playTracks(tracks, index);
    }

    function handleScroll() {
        if (!containerEl) return;
        const { scrollTop, scrollHeight, clientHeight } = containerEl;
        if (scrollTop + clientHeight >= scrollHeight - 500) {
            if (visibleCount < tracks.length) {
                visibleCount = Math.min(tracks.length, visibleCount + PAGE_INCREMENT);
            } else if (tracks.length < $trackCount) {
                loadMoreTracks();
            }
        }
    }
</script>

<div class="track-grid-container" bind:this={containerEl} on:scroll={handleScroll}>
    {#if tracks.length === 0}
        <EmptyState
            icon="music"
            title={$_("emptyState.title")}
        />
    {:else}
        <div class="track-card-grid">
            {#each visibleTracks as track, idx (track.id)}
                {@const cover = getCover(track)}
                {@const isCurrent = playingTrackId === track.id}
                <div class="card-wrapper">
                    <MediaCard
                        primaryText={track.title || "Unknown Title"}
                        secondaryText={track.artist || "Unknown Artist"}
                        secondaryAction={track.artist
                            ? () => goToArtistDetail(track.artist!)
                            : null}
                        isNowPlaying={isCurrent && $isPlaying}
                        isPaused={isCurrent && !$isPlaying}
                        on:click={() => handlePlay(idx)}
                        on:play={() => handlePlay(idx)}
                        on:pause={() => togglePlay()}
                    >
                        <div slot="cover" class="track-card-cover">
                            {#if cover}
                                <img src={cover} alt="" loading="lazy" />
                            {:else}
                                <div class="cover-placeholder">
                                    <Icon name="music" size={36} />
                                </div>
                            {/if}
                        </div>
                        <div slot="extra-info" class="card-meta">
                            {#if track.duration}
                                <span class="meta-chip"
                                    >{formatDuration(track.duration)}</span
                                >
                            {/if}
                            {#if track.album}
                                <span class="meta-chip album-chip"
                                    >{track.album}</span
                                >
                            {/if}
                        </div>
                    </MediaCard>
                </div>
            {/each}
        </div>
    {/if}
</div>

<style>
    .track-grid-container {
        height: 100%;
        overflow-y: auto;
        padding: var(--spacing-md) var(--spacing-lg) var(--spacing-xl);
    }

    .track-card-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
        gap: var(--spacing-md);
    }

    .card-wrapper {
        min-width: 0;
    }

    .track-card-cover {
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--bg-surface);
        color: var(--text-subdued);
    }

    .track-card-cover img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
    }

    .cover-placeholder {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 100%;
        color: var(--text-subdued);
    }

    .card-meta {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-top: 4px;
        min-width: 0;
    }

    .meta-chip {
        font-size: 11px;
        color: var(--text-subdued);
        background: var(--bg-highlight);
        padding: 1px 6px;
        border-radius: var(--radius-sm);
        flex-shrink: 0;
    }

    .album-chip {
        flex-shrink: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    @media (max-width: 640px) {
        .track-grid-container {
            padding: var(--spacing-sm) var(--spacing-md) var(--spacing-xl);
        }

        .track-card-grid {
            grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
            gap: var(--spacing-sm);
        }
    }
</style>
