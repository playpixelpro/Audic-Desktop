<script lang="ts">
  import { _ } from "svelte-i18n";
  import { supportsOta, otaState, otaEnabled, setOtaEnabled, checkForOtaUpdate, startOtaDownload, installOtaNow, deferOtaInstallToClose, skipOtaVersion, type PendingUpdateNotes } from "$lib/stores/otaUpdate";
  import { updates } from "$lib/stores/updates";
  import { get } from "svelte/store";
  import UpdatePopup from "../UpdatePopup.svelte";
  import { slide } from "svelte/transition";
  import { createEventDispatcher } from "svelte";
  import Icon from "$lib/components/Icon.svelte";
  import { exportLogFile } from "$lib/api/tauri";

  export let open: boolean = true;
  const dispatch = createEventDispatcher();

  let showUpdatePopup = false;
  let updatePopupMode: "github" | "ota" = "github";
  let updatePopupRelease: any = null;

  let checkingUpdates = false;
  let updateCheckMessage = "";
  let updateCheckIsError = false;

  async function handleCheckForUpdates() {
    if (checkingUpdates) return;
    checkingUpdates = true;
    updateCheckMessage = "";
    updateCheckIsError = false;

    try {
      if (supportsOta()) {
        const otaResult = await checkForOtaUpdate(true);
        if (otaResult === "available") {
          const currentOta = get(otaState);
          updatePopupRelease = otaNotesToRelease(currentOta.notes);
          updatePopupMode = "ota";
          showUpdatePopup = true;
          return;
        }
      }

      await updates.checkUpdate();
      const gh = get(updates);
      if (gh.error) {
        updateCheckIsError = true;
        updateCheckMessage = $_('settings.updateCheckFailed', { default: 'Could not check for updates. Please try again later.' });
      } else if (gh.hasUpdate && gh.latestRelease) {
        updatePopupRelease = gh.latestRelease;
        updatePopupMode = "github";
        showUpdatePopup = true;
      } else {
        updateCheckMessage = $_('settings.upToDate', { values: { version: __APP_VERSION__ }, default: `You're up to date (v${__APP_VERSION__})` });
      }
    } catch (error) {
      updateCheckIsError = true;
      updateCheckMessage = $_('settings.updateCheckFailed', { default: 'Could not check for updates. Please try again later.' });
      console.error("Manual update check failed:", error);
    } finally {
      checkingUpdates = false;
    }
  }

  let exportingLogs = false;
  let logExportMessage = "";
  let logExportSuccess = false;

  async function handleExportLogs() {
    if (exportingLogs) return;
    exportingLogs = true;
    logExportMessage = "";

    try {
      const saved = await exportLogFile();
      if (saved) {
        logExportSuccess = true;
        logExportMessage = $_('settings.exportLogsSuccess', { default: 'Logs exported successfully' });
      }
    } catch (error) {
      logExportSuccess = false;
      logExportMessage = $_('settings.exportLogsFailed', { values: { error: String(error) }, default: `Failed to export logs: ${error}` });
      console.error("Failed to export log file:", error);
    } finally {
      exportingLogs = false;
      setTimeout(() => { logExportMessage = ""; }, 5000);
    }
  }

  function otaNotesToRelease(notes: PendingUpdateNotes | null) {
    if (!notes) return null;
    return {
      tag_name: notes.version,
      name: `Version ${notes.version}`,
      body: notes.body ?? null,
      published_at: notes.date ?? "",
      assets: [],
    };
  }
</script>

<section class="settings-section" aria-labelledby="about-heading">
  <div class="section-body">
    <!-- About App Card -->
    <div class="settings-card" id="setting-about-app">
        <div class="about-row">
          <img class="app-logo-sm" src="/logo.png" alt="" width="48" height="48" />
          <div class="about-details">
            <span class="setting-title" style="font-size: 1.1rem; font-weight: 700;">Audic Desktop Music Player {__APP_VERSION__}</span>
            <span class="setting-description">{$_('settings.modernPlayerDesc', { default: 'Modern, high-performance music player with native audio engine, synced karaoke lyrics, and cloud synchronization.' })}</span>
          </div>
        </div>

        {#if supportsOta()}
          <div class="divider"></div>
          <div class="toggle-container">
            <div class="toggle-info">
              <span class="setting-title">{$_('settings.otaEnabled', { default: 'Automatic background updates' })}</span>
              <span class="setting-description">{$_('settings.otaEnabledDesc', { default: 'Download and install updates seamlessly over the air' })}</span>
            </div>
            <button
              class="toggle-btn"
              class:active={$otaEnabled}
              on:click={() => setOtaEnabled(!$otaEnabled)}
              role="switch"
              aria-checked={$otaEnabled}
              aria-label={$_('settings.otaEnabled', { default: 'Automatic updates' })}
            >
              <div class="toggle-handle"></div>
            </button>
          </div>
        {/if}

        {#if $otaState.phase === "ready"}
          <div class="restart-notice" style="margin-top: 12px;">
            <div class="restart-notice-text">
              <span class="setting-title" style="color: var(--accent-primary)">{$_('settings.restartRequired', { default: 'Update Ready' })}</span>
              <span class="setting-description">{$_('settings.restartRequiredDesc', { values: { version: $otaState.notes?.version ?? '' }, default: `Audion ${$otaState.notes?.version ?? ''} has been downloaded and is ready to install.` })}</span>
            </div>
            <button
              class="btn-restart-compact"
              on:click={() => {
                updatePopupRelease = otaNotesToRelease($otaState.notes);
                updatePopupMode = "ota";
                showUpdatePopup = true;
              }}
            >{$_('settings.restartToUpdate', { default: 'Restart to Update' })}</button>
          </div>
        {:else if $otaState.phase === "downloading"}
          <div class="restart-notice" style="margin-top: 12px;">
            <div class="restart-notice-text">
              <span class="setting-title">{$_('updatePopup.downloading', { default: 'Downloading update...' })}</span>
              <span class="setting-description">{$otaState.progress}%</span>
            </div>
          </div>
        {:else if $otaState.phase === "available"}
          <button
            class="btn-green-compact"
            on:click={() => {
              updatePopupRelease = otaNotesToRelease($otaState.notes);
              updatePopupMode = "ota";
              showUpdatePopup = true;
            }}
            style="margin-top: var(--spacing-sm)"
          >{$_('settings.updateAvailable', { default: 'Update available' })}</button>
        {:else if $updates.hasUpdate}
          <button
            class="btn-green-compact"
            on:click={() => {
              updatePopupRelease = $updates.latestRelease;
              updatePopupMode = "github";
              showUpdatePopup = true;
            }}
            style="margin-top: var(--spacing-sm)"
          >{$_('settings.updateAvailable', { default: 'Update available' })}</button>
        {/if}

        <div class="divider"></div>

        <div class="toggle-container" id="setting-check-updates">
          <div class="toggle-info">
            <span class="setting-title">{$_('settings.checkForUpdates', { default: 'Check for updates' })}</span>
            <span class="setting-description">{$_('settings.checkForUpdatesDesc', { default: 'Check GitHub for the latest version of Audic' })}</span>
          </div>
          <button class="btn-outline-compact" on:click={handleCheckForUpdates} disabled={checkingUpdates}>
            <Icon name="refresh" size={13} />
            <span>{checkingUpdates ? $_('settings.checkingUpdates', { default: 'Checking...' }) : $_('settings.checkForUpdatesAction', { default: 'Check Now' })}</span>
          </button>
        </div>
        {#if updateCheckMessage}
          <span class="setting-description" style="color: {updateCheckIsError ? 'var(--error-color)' : 'var(--accent-primary)'}; margin-top: 6px; display: block;">
            {updateCheckMessage}
          </span>
        {/if}

        <div class="divider"></div>

        <div class="toggle-container" id="setting-export-logs">
          <div class="toggle-info">
            <span class="setting-title">{$_('settings.exportLogs', { default: 'Diagnostic logs' })}</span>
            <span class="setting-description">{$_('settings.exportLogsDesc', { default: 'Save application log files for debugging and issue reporting' })}</span>
          </div>
          <button class="btn-outline-compact" on:click={handleExportLogs} disabled={exportingLogs}>
            <Icon name="download" size={13} />
            <span>{exportingLogs ? $_('settings.exportLogsInProgress', { default: 'Exporting...' }) : $_('settings.exportLogsAction', { default: 'Export Logs' })}</span>
          </button>
        </div>
        {#if logExportMessage}
          <span class="setting-description" style="color: {logExportSuccess ? 'var(--accent-primary)' : 'var(--error-color)'}; margin-top: 6px; display: block;">
            {logExportMessage}
          </span>
        {/if}
      </div>

      <!-- Support & Project Attribution Section -->
      <div class="settings-card support-card-premium" id="setting-support-audion" style="margin-top: var(--spacing-md);">
        <div class="premium-card-badge">{$_('settings.support', { default: 'Support' })}</div>
        <div class="support-content">
          <div class="support-text">
            <h3 class="support-title">Support Audic Development</h3>
            <p class="support-description">
              Audic is maintained by PlayPixelPro as open-source software. Your support helps fund ongoing development and improvements.
            </p>
          </div>
          <div class="support-icon-large">
            <Icon name="heart" size={32} />
          </div>
        </div>

        <div class="support-grid">
          <a
            href="https://ko-fi.com/playpixelpro"
            target="_blank"
            rel="noreferrer"
            class="support-platform-card kofi"
          >
            <span class="platform-name">Ko-fi</span>
            <span class="platform-tag">{$_('settings.kofiTag', { default: 'One-time & Membership' })}</span>
          </a>
          <a
            href="https://buymeacoffee.com/playpixelpro"
            target="_blank"
            rel="noreferrer"
            class="support-platform-card buymeacoffee"
          >
            <span class="platform-name">Buy Me a Coffee</span>
            <span class="platform-tag">{$_('settings.buyMeACoffeeTag', { default: 'One-time & Support' })}</span>
          </a>
        </div>

        <div class="divider"></div>

        <div class="button-group-row" style="margin-top: 8px; gap: 8px; flex-wrap: wrap;">
          <a href="https://github.com/playpixelpro/Audic-Desktop" target="_blank" rel="noreferrer" class="btn-outline-compact" style="flex: 1 1 100%; text-align: center; justify-content: center;">
            <Icon name="github" size={13} />
            <span>Audic Desktop on GitHub (PlayPixelPro)</span>
          </a>
        </div>

        <p class="setting-description" style="margin-top: 12px; opacity: 0.8;">
          Based on the original Audion open-source music player by AvKov (dupitydumb).
        </p>
      </div>
    </div>
</section>

{#if showUpdatePopup && updatePopupRelease}
  <UpdatePopup
    release={updatePopupRelease}
    mode={updatePopupMode}
    otaPhase={$otaState.phase === "downloading" || $otaState.phase === "ready" ? $otaState.phase : "available"}
    otaProgress={$otaState.progress}
    on:close={() => (showUpdatePopup = false)}
    on:download={() => startOtaDownload()}
    on:skip={() => { skipOtaVersion(); showUpdatePopup = false; }}
    on:restart={() => installOtaNow()}
    on:later={() => deferOtaInstallToClose()}
  />
{/if}
