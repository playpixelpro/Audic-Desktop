<script lang="ts">
    import { _ } from "svelte-i18n";
    import { onMount } from "svelte";
    import { fade, fly } from "svelte/transition";
    import type { Track } from "$lib/api/tauri";
    import { appSettings } from "$lib/stores/settings";
    import { playTrack, playTracks, currentTrack, isPlaying } from "$lib/stores/player";
    import { getFullTrack, tracks as libraryTracks } from "$lib/stores/library";
    import {
        goToSettings,
        goToArtistDetail,
        goToDiscover,
    } from "$lib/stores/view";
    import {
        fetchRecommendationsWaterfall,
        type RecommendationSource,
        type UnifiedRecommendation,
    } from "$lib/services/recommendations";
    import MediaCard from "$lib/components/MediaCard.svelte";
    import Icon from "$lib/components/Icon.svelte";

    type LoadState = "idle" | "loading" | "done" | "error";

    const RECS_VIEW_MODE_KEY = "audion_recs_view_mode";
    let viewMode: "grid" | "list" =
        typeof window !== "undefined" &&
        window.localStorage?.getItem(RECS_VIEW_MODE_KEY) === "list"
            ? "list"
            : "grid";

    function setViewMode(mode: "grid" | "list") {
        viewMode = mode;
        try {
            window.localStorage?.setItem(RECS_VIEW_MODE_KEY, mode);
        } catch {}
    }

    function isRecPlaying(rec: UnifiedRecommendation): boolean {
        if (!$currentTrack || !$isPlaying) return false;
        if (rec.local_track_id && $currentTrack.id === rec.local_track_id) return true;
        if (rec.external_id && $currentTrack.external_id === rec.external_id) return true;
        return (
            $currentTrack.title === rec.track_name &&
            $currentTrack.artist === rec.artist_name
        );
    }

    let recs: UnifiedRecommendation[] = [];
    let activeSource: RecommendationSource | null = null;
    let lastFmUsername: string | null = null;
    let state: LoadState = "idle";
    let errorMessage = "";

    function sourceLabel(src: RecommendationSource | null): string {
        if (src === "lastfm") {
            return lastFmUsername ? `Last.fm (${lastFmUsername})` : "Last.fm";
        }
        if (src === "youtube") return "YouTube Music";
        if (src === "listenbrainz") return "ListenBrainz";
        return "";
    }

    async function load(forceRefresh = false) {
        state = "loading";
        errorMessage = "";
        try {
            const res = await fetchRecommendationsWaterfall({
                limit: 50,
                listenBrainzEnabled: $appSettings.listenBrainzEnabled,
                listenBrainzTokenSet: $appSettings.listenBrainzTokenSet,
                libraryTracks: $libraryTracks,
                forceRefresh,
            });
            recs = res.tracks;
            activeSource = res.source;
            lastFmUsername = res.username ?? null;
            state = "done";
        } catch (e) {
            errorMessage = String(e);
            state = "error";
        }
    }

    function hashId(str: string): number {
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            hash = (hash << 5) - hash + str.charCodeAt(i);
            hash |= 0;
        }
        return -(Math.abs(hash) % 9000000) - 1000000;
    }

    function toStreamTrack(rec: UnifiedRecommendation): Track {
        return {
            id: hashId(rec.external_id || rec.id),
            path: rec.external_id ? `youtube://${rec.external_id}` : "plugin://youtube",
            title: rec.track_name,
            artist: rec.artist_name,
            artists: [rec.artist_name],
            album: rec.release_name || "YouTube Music",
            track_number: null,
            duration: rec.duration,
            album_id: null,
            format: "STREAM",
            bitrate: 0,
            source_type: "youtube",
            external_id: rec.external_id,
            cover_url: rec.cover_url,
            disc_number: null,
            date_added: new Date().toISOString(),
        };
    }

    async function handlePlay(rec: UnifiedRecommendation) {
        if (rec.local_track_id) {
            try {
                const track = await getFullTrack(rec.local_track_id);
                if (track) {
                    await playTrack(track);
                    return;
                }
            } catch (e) {
                console.error("[Recommendations] Local play failed:", e);
            }
        }

        if (rec.external_id && rec.source === "youtube") {
            const playable = recs.filter((r) => r.external_id && r.source === "youtube");
            const queue = playable.map(toStreamTrack);
            const startIdx = Math.max(
                0,
                playable.findIndex((r) => r.id === rec.id),
            );
            playTracks(queue, startIdx);
            return;
        }

        handleDiscoverSearch(rec);
    }

    function handleArtistClick(name: string) {
        goToArtistDetail(name);
    }

    function handleDiscoverSearch(rec: UnifiedRecommendation) {
        const query = `${rec.artist_name} ${rec.track_name}`;
        goToDiscover(query);
    }

    // Format score as a percentage-like indicator (0–1 → "92%")
    function scoreLabel(score: number | null): string {
        if (score == null) return "";
        const pct = Math.round(score * 100);
        return `${pct}%`;
    }

    onMount(() => {
        load(false);
    });
</script>

<div class="rec-view">
    <header class="view-header">
        <div class="header-title-row">
            <h1>{$_("sidebar.recommendations")}</h1>
            {#if state === "done" && activeSource}
                <span class="source-pill" data-source={activeSource}>
                    {sourceLabel(activeSource)}
                </span>
            {/if}
        </div>
        <p class="subtitle">
            {$_("recs.subtitle")}
        </p>
        {#if state === "done"}
            <div class="header-actions">
                <div class="view-mode-toggle" role="group" aria-label="View layout">
                    <button
                        type="button"
                        class="view-mode-btn"
                        class:active={viewMode === "grid"}
                        on:click={() => setViewMode("grid")}
                        title="Grid view"
                        aria-label="Grid view"
                        aria-pressed={viewMode === "grid"}
                    >
                        <Icon name="grid" size={16} />
                    </button>
                    <button
                        type="button"
                        class="view-mode-btn"
                        class:active={viewMode === "list"}
                        on:click={() => setViewMode("list")}
                        title="List view"
                        aria-label="List view"
                        aria-pressed={viewMode === "list"}
                    >
                        <Icon name="list" size={16} />
                    </button>
                </div>
                <button
                    class="refresh-btn"
                    on:click={() => load(true)}
                    aria-label="Refresh recommendations"
                >
                    <Icon name="refresh" size={18} />
                    {$_("recs.refresh")}
                </button>
            </div>
        {/if}
    </header>

    <div class="rec-content">
        {#if state === "idle" || state === "loading"}
            <div class="state-card" in:fade>
                <div class="spinner"></div>
                <p>
                    {$_("recs.fetching")}
                </p>
            </div>
        {:else if state === "error"}
            <div class="state-card error" in:fade>
                <Icon name="alert-circle" size={48} />
                <h3>
                    {$_("recs.errorTitle")}
                </h3>
                <p>{errorMessage}</p>
                <button class="action-btn" on:click={() => load(true)}
                    >{$_("common.tryAgain")}</button
                >
            </div>
        {:else if state === "done" && recs.length === 0}
            <div class="state-card" in:fade>
                <Icon name="music" size={56} />
                <h3>
                    {$_("recs.emptyTitle")}
                </h3>
                <p>
                    {$_("recs.emptyDesc")}
                </p>
                <div class="empty-actions">
                    <button class="action-btn" on:click={() => load(true)}
                        >{$_("recs.checkAgain")}</button
                    >
                    <button class="action-btn secondary" on:click={goToSettings}
                        >{$_("common.openSettings")}</button
                    >
                </div>
            </div>
        {:else if state === "done"}
            {#if viewMode === "grid"}
                <div class="rec-card-grid">
                    {#each recs as rec (rec.id)}
                        <div class="card-wrapper">
                            <MediaCard
                                primaryText={rec.track_name}
                                secondaryText={rec.artist_name}
                                secondaryAction={() =>
                                    handleArtistClick(rec.artist_name)}
                                isNowPlaying={isRecPlaying(rec)}
                                on:click={() => handlePlay(rec)}
                                on:play={() => handlePlay(rec)}
                            >
                                <div slot="cover" class="rec-tile-cover">
                                    {#if rec.cover_url}
                                        <img
                                            src={rec.cover_url}
                                            alt=""
                                            loading="lazy"
                                        />
                                    {:else}
                                        <Icon name="music" size={36} />
                                    {/if}
                                    {#if rec.score != null}
                                        <span class="rec-tile-score"
                                            >{scoreLabel(rec.score)}</span
                                        >
                                    {/if}
                                </div>
                                <div slot="extra-info" class="rec-tile-meta">
                                    {#if rec.release_name}
                                        <span class="rec-tile-chip"
                                            >{rec.release_name}</span
                                        >
                                    {/if}
                                </div>
                            </MediaCard>
                        </div>
                    {/each}
                </div>
            {:else}
                <div class="rec-grid">
                    {#each recs as rec, i (rec.id)}
                        <div
                            class="rec-card"
                            class:matched={rec.local_track_id !== null || rec.external_id !== null}
                            in:fly={{ y: 20, delay: Math.min(i * 40, 600) }}
                            role="button"
                            tabindex="0"
                            on:click={() => handlePlay(rec)}
                            on:keydown={(e) => e.key === "Enter" && handlePlay(rec)}
                        >
                            <div class="rec-cover">
                                {#if rec.cover_url}
                                    <img src={rec.cover_url} alt="" loading="lazy" />
                                {:else}
                                    <Icon name="music" size={28} />
                                {/if}
                            </div>

                            <div class="rec-meta">
                                <div class="rec-title" title={rec.track_name}>
                                    {rec.track_name}
                                </div>
                                <div
                                    class="rec-artist"
                                    role="link"
                                    tabindex="0"
                                    on:click|stopPropagation={() =>
                                        handleArtistClick(rec.artist_name)}
                                    on:keydown={(e) =>
                                        e.key === "Enter" &&
                                        handleArtistClick(rec.artist_name)}
                                >
                                    {rec.artist_name}
                                </div>
                                {#if rec.release_name}
                                    <div class="rec-album">{rec.release_name}</div>
                                {/if}
                            </div>

                            <div class="rec-right">
                                {#if rec.score != null}
                                    <span class="rec-score"
                                        >{scoreLabel(rec.score)}</span
                                    >
                                {/if}
                                {#if rec.local_track_id !== null || rec.external_id !== null}
                                    <button
                                        class="play-btn"
                                        on:click|stopPropagation={() =>
                                            handlePlay(rec)}
                                        aria-label="Play {rec.track_name}"
                                    >
                                        <Icon name="play" size={16} />
                                    </button>
                                {:else}
                                    <span
                                        class="not-in-library"
                                        title={$_("recs.searchInDiscover")}
                                    >
                                        <Icon name="search" size={14} />
                                    </span>
                                {/if}
                            </div>
                        </div>
                    {/each}
                </div>
            {/if}
        {/if}
    </div>
</div>

<style>
    .rec-view {
        display: flex;
        flex-direction: column;
        height: 100%;
        overflow: hidden;
    }

    .view-header {
        padding: var(--spacing-xl)
            var(--spacing-xl) var(--spacing-md);
        border-bottom: 1px solid var(--border-color);
        display: flex;
        align-items: baseline;
        gap: var(--spacing-lg);
        flex-wrap: wrap;
    }

    .view-header h1 {
        font-size: var(--font-size-3xl);
        font-weight: var(--font-weight-bold);
        color: var(--text-primary);
        margin: 0;
    }

    .header-title-row {
        display: flex;
        align-items: center;
        gap: 10px;
    }

    .source-pill {
        font-size: var(--font-size-xs);
        font-weight: var(--font-weight-semibold);
        padding: 3px 10px;
        border-radius: var(--radius-full);
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        color: var(--text-secondary);
    }

    .source-pill[data-source="lastfm"] {
        border-color: rgba(213, 16, 7, 0.45);
        color: #ff6b6b;
    }

    .source-pill[data-source="youtube"] {
        border-color: rgba(255, 0, 51, 0.4);
        color: #ff5c77;
    }

    .action-btn.secondary {
        background: var(--bg-elevated);
        color: var(--text-primary);
        border: 1px solid var(--border-color);
    }

    .rec-cover img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        border-radius: inherit;
    }

    .header-actions {
        display: flex;
        align-items: center;
        gap: 10px;
    }

    .view-mode-toggle {
        display: inline-flex;
        align-items: center;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        border-radius: var(--radius-full);
        padding: 3px;
        gap: 2px;
    }

    .view-mode-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 28px;
        border: none;
        border-radius: var(--radius-full);
        background: transparent;
        color: var(--text-secondary);
        cursor: pointer;
        transition:
            background var(--transition-fast),
            color var(--transition-fast);
    }

    .view-mode-btn:hover {
        color: var(--text-primary);
    }

    .view-mode-btn.active {
        background: var(--accent-primary);
        color: var(--text-on-accent, #000);
    }

    .rec-card-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
        gap: var(--spacing-md);
    }

    .card-wrapper {
        min-width: 0;
    }

    .rec-tile-cover {
        position: relative;
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--bg-surface);
        color: var(--text-subdued);
    }

    .rec-tile-cover img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
    }

    .rec-tile-score {
        position: absolute;
        top: 8px;
        left: 8px;
        padding: 2px 7px;
        border-radius: var(--radius-sm);
        background: rgba(0, 0, 0, 0.72);
        backdrop-filter: blur(6px);
        color: #fff;
        font-size: 11px;
        font-weight: var(--font-weight-bold);
        pointer-events: none;
    }

    .rec-tile-meta {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-top: 4px;
        min-width: 0;
    }

    .rec-tile-chip {
        font-size: 11px;
        color: var(--text-subdued);
        background: var(--bg-highlight);
        padding: 1px 6px;
        border-radius: var(--radius-sm);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 100%;
    }

    .subtitle {
        font-size: var(--font-size-base);
        color: var(--text-secondary);
        flex: 1;
    }

    .refresh-btn {
        display: flex;
        align-items: center;
        gap: 6px;
        background: var(--bg-elevated);
        border: 1px solid var(--border-color);
        color: var(--text-secondary);
        padding: 6px 14px;
        border-radius: var(--radius-md);
        font-size: var(--font-size-base);
        cursor: pointer;
        transition: all var(--transition-fast);
    }

    .refresh-btn:hover {
        color: var(--text-primary);
        border-color: var(--accent-primary);
    }

    .rec-content {
        flex: 1;
        overflow-y: auto;
        padding: var(--spacing-lg) var(--spacing-xl);
    }

    /* State cards */
    .state-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--spacing-md);
        padding: 48px var(--spacing-xl);
        text-align: center;
        color: var(--text-secondary);
        min-height: 300px;
    }

    .empty-actions {
        display: flex;
        align-items: center;
        gap: var(--spacing-md);
        flex-wrap: wrap;
        justify-content: center;
        margin-top: var(--spacing-sm);
    }

    .action-link {
        font-size: var(--font-size-base);
        color: var(--text-secondary);
        text-decoration: none;
    }

    .action-link:hover {
        color: var(--accent-primary);
        text-decoration: underline;
    }

    .state-card h3 {
        font-size: var(--font-size-lg);
        font-weight: var(--font-weight-bold);
        color: var(--text-primary);
        margin: 0;
    }

    .state-card p {
        max-width: 380px;
        line-height: 1.6;
        margin: 0;
    }

    .state-card.error svg {
        color: var(--error-color);
    }

    .action-btn {
        background: var(--accent-primary);
        color: var(--text-on-accent, #000);
        border: none;
        padding: 10px 24px;
        border-radius: var(--radius-lg);
        font-weight: var(--font-weight-bold);
        cursor: pointer;
        font-size: var(--font-size-base);
        margin-top: var(--spacing-sm);
        transition: opacity var(--transition-fast);
    }

    .action-btn:hover {
        opacity: 0.85;
    }

    /* Spinner */
    .spinner {
        width: 40px;
        height: 40px;
        border: 3px solid var(--border-color);
        border-top-color: var(--accent-primary);
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
    }

    @keyframes spin {
        to {
            transform: rotate(360deg);
        }
    }

    /* Grid */
    .rec-grid {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .rec-card {
        display: flex;
        align-items: center;
        gap: var(--spacing-md);
        padding: var(--spacing-sm) var(--spacing-md);
        border-radius: var(--radius-md);
        cursor: pointer;
        transition: background var(--transition-fast);
        outline: none;
    }

    .rec-card:hover,
    .rec-card:focus-visible {
        background: var(--bg-elevated);
    }

    .rec-card:not(.matched) {
        opacity: 0.55;
    }

    .rec-card:not(.matched):hover {
        opacity: 0.75;
    }

    .rec-cover {
        width: 44px;
        height: 44px;
        background: var(--bg-elevated);
        border-radius: var(--radius-sm);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        color: var(--text-tertiary);
    }

    .matched .rec-cover {
        background: var(--accent-subtle);
        color: var(--accent-primary);
    }

    .rec-meta {
        flex: 1;
        min-width: 0;
    }

    .rec-title {
        font-weight: var(--font-weight-semibold);
        font-size: var(--font-size-base);
        color: var(--text-primary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .rec-artist {
        font-size: var(--font-size-sm);
        color: var(--text-secondary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        display: inline-block;
        max-width: 100%;
        cursor: pointer;
        transition: color var(--transition-fast);
    }

    .rec-artist:hover {
        color: var(--accent-primary);
        text-decoration: underline;
    }

    .rec-album {
        font-size: var(--font-size-xs);
        color: var(--text-tertiary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .rec-right {
        display: flex;
        align-items: center;
        gap: var(--spacing-sm);
        flex-shrink: 0;
    }

    .rec-score {
        font-size: var(--font-size-xs);
        color: var(--text-tertiary);
        min-width: 32px;
        text-align: right;
    }

    .play-btn {
        background: var(--accent-primary);
        color: var(--text-on-accent, #000);
        border: none;
        width: 32px;
        height: 32px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        opacity: 0;
        transition: opacity var(--transition-fast);
    }

    .rec-card:hover .play-btn,
    .rec-card:focus-visible .play-btn {
        opacity: 1;
    }

    .not-in-library {
        color: var(--text-tertiary);
        display: flex;
        align-items: center;
    }

    /* ── Mobile ── */
    :global(html.layout-mobile) .view-header {
        padding: var(--spacing-md);
        gap: var(--spacing-sm);
    }

    :global(html.layout-mobile) .view-header h1 {
        font-size: var(--font-size-2xl);
    }

    :global(html.layout-mobile) .subtitle {
        flex-basis: 100%;
    }

    :global(html.layout-mobile) .refresh-btn {
        min-height: 44px;
    }

    :global(html.layout-mobile) .rec-content {
        padding: var(--spacing-md);
    }

    :global(html.layout-mobile) .play-btn {
        opacity: 1;
        width: 44px;
        height: 44px;
        min-width: 44px;
        min-height: 44px;
    }
</style>
