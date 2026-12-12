# 2.8.4 — 12 December 2026

Require a fresh FoxESS schedule read before retrying a write with an unknown result.
Resume waits for fresh Smart Dispatch data and a fresh official REST schedule read.
Schedule comparisons include minimum grid SOC and power.
The web edition restores the Apply control after reusing a matching schedule.
ESP32 starts a rate-limit pause for FoxESS error 40404 and HTTP 429.
ESP32 keeps schedule writes at least two seconds apart.
The ESP32 setup build runs platform-specific checks on Windows and macOS.
The full suite runs before the firmware build.
Mock tests cover schedule confirmation, write retries, and ESP32 request limits.
Measured inverter behaviour and a full FoxESS allowance day remain unverified.

# 2.8.3 — 12 December 2026

Fix the Automations page scroll in the desktop window layout.
The page grid now scrolls as one region, so a long rule list is no longer clipped inside a panel.
Grid rows follow panel height, so panels no longer stretch to fill an empty row.
A hidden rule panel no longer leaves an empty column.
One visible rule panel now uses one readable column, capped at 760 pixels.
A hidden panel shows a compact note instead of a tall dashed area.
Windows narrower than 1101 pixels stack the rule panels in one column.
The ESP32 dashboard uses the same grid behaviour.
Pi, Web, Windows Portable and macOS carry the change, because all four build from the same interface style sheet.
A new layout test reads the style sheets and checks cascade order, so a later rule cannot clip the panels again.
A 1280 by 720 window was checked with one and with two visible rule panels.
The live Pi dashboard was checked at 1280 by 720 after the update.
Narrower window widths were checked by test only, not in a browser.
Release `v2.8.3` carries the Pi archive, the Web file, the Windows and macOS installers and the update scripts.
The Pi 5 moved from 2.8.2 to 2.8.3 with `sudo octopus-foxess-update`, and `/api/health` then reported 2.8.3.
Firmware release `esp32-2.8.3` carries the CI built binary, the OTA record, the deploy archive, notices and checksums.
The local ESP32-S3 moved from 2.8.2 to 2.8.3 over Wi-Fi and kept its paused state.
The Pages build now accepts release checksum files that separate the file name with extra spaces.

# 2.8.2 — 12 December 2026

Keep browser and desktop FoxESS calls inside the documented cadence.
The Web edition now keeps FoxESS queries one second apart and writes two seconds apart.
Windows Portable and macOS run the same service as the Pi, so they inherit the 2.8.1 call budget.
One device-mode read now carries its telemetry read, and both share one budget.
A forced mode and telemetry pair stays at least two minutes apart.
A periodic refresh reuses that pair for the saved FoxESS interval, with a 600 second floor.
The Pi dashboard reuses published telemetry instead of asking for a second copy.
ESP32 rules now reject a FoxESS refresh below 600 seconds, and a stored shorter value is raised.
Mock tests cover the browser cadence floors, the shared read budget, and the ESP32 refresh floor.
A live Pi counted three outbound FoxESS calls in ten minutes before this change.
ESP32 firmware release `esp32-2.8.2` installed over Wi-Fi on the local ESP32-S3.
That device reported 2.7.1 before the update and 2.8.2 after it, and kept its settings and paused state.
The firmware was compiled by GitHub Actions with ESP-IDF v5.5.2, and the published digest matched the OTA record.
The ESP32 firmware build now fetches the native test sources, and uploads the binary before the deploy site build.
Measured inverter behaviour and one full FoxESS allowance day remain unverified.

# 2.8.1 — 11 December 2026

Stop the Pi edition from using the whole FoxESS daily call allowance.
REST telemetry now follows the saved FoxESS refresh interval, with a 600 second floor.
One inverter adds 1,440 calls per day to the allowance, shared across all FoxESS APIs.
One call per minute in standby used that whole allowance.
The Pi now keeps FoxESS commands at least two seconds apart, and queries one second apart.
Error 40404 now starts a pause that grows to a maximum of 15 minutes.
The pause and the daily call count survive a service restart.
The Pi saves the running count every 25 calls and at the allowance boundary.
The Pi blocks commands when its own count reaches the daily allowance.
Telemetry and Live WS keep monitoring while commands wait.
A rate limit stops schedule command retries at once, instead of three attempts in seconds.
Command retries now wait 30 s and 60 s, not 2 s and 4 s.
A plan that the stored FoxESS periods already apply needs no command and no extra read.
Overview shows FoxESS calls used today and shows an active pause on the FoxESS badge.
Mock tests cover call spacing, the 40404 pause, restart retention, schedule reuse, and retry waits.
A new package check lists every linux module and each import in a shipped module.
The check failed at first, because the Pi package build did not copy the new module.
The FoxESS access-count endpoint is not used. The Pi counts its own outbound calls.
Measured inverter behaviour and a full 24 hour allowance day remain unverified.

# 2.8.0 — 1 December 2026

Add rolling 24-hour scheduling on Pi, Windows Portable and Web.
The scheduler writes explicit Self-Use periods and preloads up to five periods.
Queued periods move into available positions as earlier periods end.
Add Backup and Standby cut-off choices with Backup as the default.
The scheduled cut-off mode needs matching official REST readback.
Physical inverter operation and native Windows execution remain unverified.

# 2.7.1 — 1 December 2026

Add Backup and Standby choices after Force Charge reaches its target SOC.
Default to Backup and keep the charge period until its scheduled end when the device supports Backup.
If FoxESS does not report Backup support, use Standby and show this status.
Native mocks cover settings migration, device support, backup readback, and switching to Standby.
Physical inverter behaviour and model support remain unverified.

# 2.7.0 — 1 December 2026

Add an opt-in rolling 24-hour schedule on ESP32.
The worker preloads up to five periods and fills positions as periods end.
The plan includes explicit Self-Use and shows queued periods separately from confirmed periods.
Native mocks cover dispatch insertion, queue refill, midnight preloading, Pause and fresh REST confirmation.
Physical inverter behaviour remains unverified. After-cut-off Backup still requires device verification.

# 2.6.1 — 20 November 2026

Show a separate One-off Force Charge card on Overview on Pi and ESP32.
The card appears on the scheduled UK date and stays visible through an overnight window until it ends.
The Schedules page shows future bookings immediately.

# 2.6.0 — 20 November 2026

Add One-off Force Charge to Schedules on Pi and ESP32.
Select a calendar date and a UK time window, then confirm to save.
The Pi saves periods on disk. The ESP32 saves periods in Flash.
Periods expire automatically. Smart Dispatch keeps priority.
The Web and Windows Portable dashboards hide the control.
Physical power-cycle behaviour and measured battery power remain unverified.

# Unreleased maintenance — 18 November 2026

Add source recovery instructions and explicit packaging archive cleanup.
Cleanup previews recognised obsolete archives and retains current releases, SDKs, source, documentation, and unknown working files.
Regression checks cover preview behaviour, retained files, tracked-file refusal, and symbolic links.
A fresh GitHub clone passed the complete checks and shared interface builds.
Desktop packaging and physical hardware operation were not repeated.
The application version remains 2.5.6.

# 2.5.6 — 13 November 2026

Fix ESP32 History charts after firmware updates and restarts.
Saved hourly observations now form a visible series alongside live 15-minute RAM observations.
Charts retain genuine missing intervals as gaps and display isolated observations.
The dashboard reloads History when restored Flash records arrive, without waiting for new telemetry.

Read-only inspection found 168 saved hourly records on the reported device.
The History endpoint returned those records with two new RAM records. Normal OTA had not erased them.
Regression tests cover hourly continuity, mixed intervals, gaps, isolated points, and delayed cache restoration.
Existing History storage format and partitions remain unchanged. Physical post-update browser verification remains unverified.

# 2.5.5 — 13 November 2026

Fix the ESP32 header update badge overlapping the Octopus control.
The desktop badge uses its content width instead of the shared square-button width.
Mobile shows the update icon and preserves space between service controls and the automation switch.
Narrow phone layouts use compact service controls.
Browser measurements cover widths from 320 to 1746 pixels.
Physical Safari and iPhone verification remain unverified.

# 2.5.4 — 13 November 2026

Fix ESP32 Wi-Fi recovery after a router restart or extended network outage.
Previously, five failed attempts exhausted the retry limit until the ESP32 restarted.
Recovery now continues with delays of 2, 4, 8, 16, and at most 30 seconds.
A dedicated task handles retries independently of cloud requests and USB connection tests.
A 45-second watchdog retries stalled association or IP acquisition.
Lost IP events, missed disconnect notifications, and stopped-driver errors also trigger recovery.
Deliberate USB network changes suspend recovery until the new or restored configuration is active.

Recovery uses RAM and the configured station network. It does not erase credentials, write Flash, or reset the ESP32.
Native mocks cover extended outages, repeated failures, recovery, IP timeouts, duplicate events, and USB setup suspension.
Physical router-restart recovery and native Windows execution remain unverified.

# 2.5.3 — 6 November 2026

Keep HTML Welcome focused on its own setup and dashboard access.
Remove the other-edition shortcuts from that screen.
Add collapsible account help for Octopus, FoxESS, and the Google relay.

Publish the English ESP32 setup tutorial without the review watermark.
Add its video entry beside ESP32 Web Deploy in the README.
The chapter player includes captions, downloads, and a setup-guide link.

Fix the diagnostics listener for IPv4 clients represented as mapped IPv6 peers by ESP-IDF.
Private IPv4 restrictions, Host checks, proxy rejection, and independent Bearer authentication remain required.
Global IPv6 and public IPv4 peers remain blocked.

Read the existing FoxESS schedule after startup, independently of the first Octopus request.
Monitoring does not wait for tariff discovery or enable schedule writes without fresh dispatch data.
Native regressions cover both socket representations and startup monitoring before any Octopus call.

Physical Wi-Fi OTA from 2.5.2 to 2.5.3 preserved every saved rule and restored official REST confirmation.
The schedule appeared before the first Octopus request. The startup GitHub check completed once.
Authenticated diagnostics returned safe RAM data. Anonymous access was denied. The temporary key was revoked.
Native Windows execution remains unverified. The user approved publication of the setup tutorial.

# 2.5.2 — 6 November 2026

ESP32 direct entry keeps Welcome hidden while the first authenticated state request is pending.
Optional account metadata now follows pending tariff discovery. Octopus requests remain at least 60 seconds apart.
Dashboard status includes tariff stages, cache counts, attempt times, completion times, and failure counts.
Empty FoxESS schedules explain when no dispatch or ordinary rule requires a period.
Schedule commits retry fresh REST readback without repeating the write or waiting for telemetry polling.
Successful saves use a short confirmation without revision details.
ESP32 checks GitHub after startup, then every 24 hours. A header badge links to available updates.
Settings can disable automatic checks. This choice survives restart. Dashboard opening sends no update request.
Automatic checks never install firmware or change automation enablement.

Settings adds optional read-only LAN diagnostics on a separate port, with 8788 as the default.
A random 256-bit Bearer key expires after one hour. Disable, rotation, and restart revoke access.
The connection details keep the key outside the URL. LAN HTTP is unencrypted.
Structured numeric events use RAM for up to 24 hours, with a 512-event limit.
Diagnostic responses exclude account details, credentials, browser sessions, and raw cloud responses.
No diagnostic route sends upstream requests or changes settings or inverter schedules.

Native mocks verify authentication, expiry, revocation, rate limits, bounded retention, redaction, and blocked mutations.
The user confirmed a physical OTA update from 2.5.0 to 2.5.1 succeeded.
The new diagnostic listener and native Windows runtime still require physical verification.
The tutorial remains a private preview pending approval.

## 2.5.1 — 6 November 2026

New ESP32 deployments start automation after verified Wi-Fi and IP settings are saved.
Existing disabled rules and operator Pause remain unchanged through edits, restarts, and OTA.
OTA uses a temporary control hold without rewriting saved enablement or Pause.
Failed updates restore control with fresh dispatch and REST reads. Successful updates resume the saved state after boot verification.
Clean update still requires setup again. Firmware 2.5.0 requires manual Pause for its first OTA update.
Settings cards use independent columns to remove empty row gaps. Mobile uses one column.
Native regression tests cover activation persistence, storage failure, existing Pause, update suspension, failed downloads, and boot verification.
Physical OTA and native Windows execution remain unverified.

# 2.5.0 — 6 November 2026

- Add GitHub OTA with verified HTTPS, SHA-256, inactive-slot programming, and healthy-boot rollback.
- Keep settings by default. Require exact ERASE confirmation for an optional Clean OTA update.
- Keep Wi-Fi and IP verification mandatory before deployment saving.
- Save API and optional telemetry credentials without upstream validation.
- Replace separate ESP32 account tests with one sequential Test all APIs action.
- Add independent Save accounts and retain entered masked credentials.
- Publish semantic API failures and recent test faults to dashboard badges.
- Direct failed-service badges to Settings → Account setup.
- Explain API preparation, Mode Scheduler, Force Charge, and Remaining Time Mode → Self-Use.

# 2.4.4 — 6 November 2026

- Combine first installation and reinstall under New setup / Reinstall.
- Install firmware before exposing the setup serial connection on this path.
- Use Clean install for both installations, with explicit deletion consent and exact ERASE confirmation.
- Keep Edit settings separate and non-erasing.
- Continue from verified installation directly to connection and network configuration.
- Update deployment instructions across the website and native tools.

# 2.4.3 — 6 November 2026

- Replace ESP32 credential visibility dots with SVG eye controls.
- Keep a separate 44-pixel button beside each field to prevent text overlap.
- Update Show/Hide labels and mask credential fields when the page closes.
- Restore ESP32 details, donation links, and API preparation instructions in the concise README.
- Add one shared account preparation guide and link each edition to it.

# 2.4.2 — 6 November 2026

- Make the repository README an ESP32-first entry page with separate setup guides for each edition.
- Use dark appearance for every published interface screenshot.
- Explain each unmet installation condition beside the button.
- Add optional Clean install with explicit deletion consent and typed ERASE confirmation.
- Verify all firmware files and target hardware before erasing Flash.
- Keep saved settings by default and provide a clear post-install continuation.

# 2.4.1 — 6 November 2026

- Separate New setup, Edit settings, and Reinstall firmware. Show failed Wi-Fi tests beside the Network controls.
- Add a concise website with two main entries, edition tabs, chapter navigation, and interface previews.
- Remove the redundant mobile page-name row and align badges left with the operator switch right.
- Replace mobile help text symbols with aligned SVG guide and information icons in all editions.
- Permit read-only USB Wi-Fi scanning while ESP32 automation runs.
- Show scan progress, empty results, and errors beside the scan button.
- Make Wi-Fi testing clickable during automation, with an explicit USB confirmation before disabling control and reconnecting.
- Preserve entered network values when a test fails.

# 2.4.0 — Unreleased

- Default ESP32 HTTP to port 8787 and add persistent USB port configuration to all deployment tools.
- Remove the 24-hour UK clock-transition programming guard.
- Retain completed ordinary charging until its original weekly or price source ends.
- Match Pi civil weekdays and half-hour tariff sampling.
- Correct shared weekly charge SOC limits and repeated-hour projection.
- Add native persistence, access validation, and ESP32/Pi differential scheduler tests.

- Place compact User guide (?) and About (!) controls at the right of the mobile header.
- Retain desktop sidebar controls and the existing help drawers in every edition and USB deployment tool.
- Bound ESP32 dashboard reads and JSON decoding to 12 seconds.
- Recover suspended mobile reads without replaying configuration or schedule changes.
- Coalesce state refreshes and reject late replies from abandoned reads.
- Release HTTP response connections and retain a separate boot recovery screen.
- Expose ESP32 uptime and tariff-cache timestamps for connection diagnostics.
- Verify that multiple dashboard reads preserve both RAM tariff caches without cloud requests.

# 2.3.1 Preview — 6 November 2026

- Render clickable HTTPS deployment and download links in the chapter-based User guide.
- Reject non-HTTPS Markdown link syntax from active link rendering.
- Rebuild all editions from the same guide source and verify deployed links.

# 2.3.0 Preview — 6 November 2026

- Synchronize the ESP32 USB handshake, CMake project, setup About text, and package version through version:set.

- Add General settings and Account setup tabs for ESP32 and the native portable host.
- Serve embedded iPhone Home Screen icons and an ESP32 web manifest.
- Introduce ESP32 first in version comparisons, with deployment screenshots and a dedicated guide chapter.
- Refresh public screenshots with demonstration data and publish the USB deployment website.

- Align automation headings, switches, and separator spacing across dashboard editions.
- Remove the ESP32 rule that suppressed top padding on every charging toggle.


### ESP32 Verify & save correction

- Explicitly disable Bluetooth in ESP32 defaults. Reject firmware builds that enable it.

- Apply the startup Octopus request guard to USB and LAN setup tests.
- Verify shared setup reservations, Retry-After handling, and 60-second spacing with native mocks.

- Show Waiting and Testing for queued API checks. Disable Mac renderer background throttling during USB setup.
- Show tariff-discovery stages and the next request slot while cold-start data loads.
- Fix hidden tariff empty-state messages. Keep the existing request budget and dispatch priority.

- Fix an ESP32 panic when WebSocket masks a read-only subscription message. Use a writable payload buffer.
- Simulate in-place WebSocket masking in transport tests.
- Present User guide with chapter navigation and one selected article.

- Retain masked USB form values after tests and saves until explicit clear, disconnect, or page close.
- Make each weekday tile a full click target across all dashboard editions.
- Remove duplicate Connections shortcuts. Keep Settings and Schedules in the left menu.

- Enable final verification while automation runs when saved network and API fields remain unchanged.
- Test both saved APIs before saving optional telemetry. Keep network, API settings, rules, and Pause intact.
- Explain the disable-control requirement beside the button when main setup values changed.
- Animate User guide from the right with a fading backdrop. Respect reduced-motion preferences.
- Reuse an identical successful WebSocket test for up to five minutes when explicitly saving.
- Cover unchanged-running setup, changed-value blocking, API failure, optional-save failure, and cached telemetry saves with mocks.
- A live saved-login WebSocket test received a fresh frame without restart after the payload repair.

### ESP32 setup and shared guide

- Load saved USB settings automatically when Config Password is not configured.
- Mask sensitive fields with individual eye controls. Clear the form on disconnect.
- Add optional USB-only Config Password with salted PBKDF2, attempt limits, and authenticated changes.
- Keep existing protection when reading is skipped. Preserve normal LAN access behaviour.
- Add separate service tests and saves in USB setup and ESP32 LAN Settings.
- Add optional read-only FoxESS WebSocket transport with REST fallback and native request signing.
- Add a shared offline User guide, including edition differences, to the left menu.
- Move setup About to the lower-left menu. Request tariff data from local midnight.
- Verification: shared checks, native policy tests and firmware build passed locally.
- Limits: Windows execution, continuous WebSocket operation, and long-term Flash endurance remain unverified.

- Restore the shared Welcome composition on ESP32. Add a per-browser option to open Dashboard directly.
- Populate Account and device from cached, allowlisted Octopus metadata. Keep credentials out of dashboard snapshots.
- Make ESP32 header API controls request worker refreshes. Preserve Pause and upstream cooldowns.
- Accept Octopus timestamps with a space separator. Publish canonical ISO timestamps for browser compatibility.
- Recover expired GraphQL sessions and bound token caching to ten minutes.
- Add ordinary SOC enablement and both discharge safeguards. Match the Pi default charge/discharge conflict resolver.
- Retain existing operator settings when migrating added preferences.
- Group downloads by ESP32 setup, Windows Portable, Web HTML, and Pi. Archive build intermediates before replacing distribution folders.

- Align ESP32 charge-limit grouping, weekday order, schedule text size, breadcrumbs, and History structure with shared dashboard presentation.
- Keep ESP32 access local in this edition. Omit Cloudflare remote access from ESP32.

- Replace the text Pause switch with a circular power control shared by dashboard editions.
- Show green while automation is running and red while paused. Require confirmation before pausing or resuming.
- Keep pending or unavailable control states neutral. Pausing keeps monitoring and the device running.
- Align History selection and export controls, including native Safari select rendering.
- Expand About with edition details, component purposes, pinned versions, licence identifiers, searchable entries, and bundled texts.
- Retain full GPL, third-party notices, source links, attribution, and independent-software disclaimers.
- Add optional hourly Flash History, off by default and enabled manually in Settings.
- Keep display and RAM updates independent of Flash writes. Save one hourly average per batch and retain 60 days.
- Use a dedicated 128 KiB rotating journal with checksums, commit markers, readback, and bounded erase operations.
- Preserve existing automation and Pause settings when adding the opt-in preference.
- Test interrupted writes, interrupted sector recycling, restart recovery, hourly throttling, missing values, and 60-day retention.
- Physical Flash saving remains off during installation. Enabled saving and long-running retention require operator hardware testing.


- Share page headings, Connections composition, About navigation, Pause switch, and paused banner across dashboard editions.
- Put About and licence in the lower-left menu. Keep its right-side drawer.
- The earlier text Pause switch is replaced by the circular control described above.
- Remove ESP32 grid overrides that stretched cards and created blank rows.
- Put host enablement, network guidance, and device memory details in ESP32 Settings.
- The operator confirmed direct iPhone Safari access, live readings, and the previous layout.
- Windows native execution and the revised iPhone layout still require verification.


- Add shared-source USB setup tools for GitHub Pages, macOS Universal, and portable Windows x64.
- Display the supported ESP32-S3 N16R8 specification before device connection and firmware installation.
- Exclude Bluetooth virtual serial ports from desktop USB selection.
- Remove pairing codes. Physical USB can reset optional LAN protection without changing service settings.

- Share the actual Overview component and desktop viewport with web, Pi, and desktop builds.
- Replace simplified charts with the existing bundled Chart.js version and matching import/export styles.
- Correct field spacing and directional power labels. Add browser appearance and currency preferences.
- Default to open LAN access. Settings can enable a persistent, salted-hash access code.
- Keep USB recovery for access recovery. Preserve Host, Origin, CSRF, proxy rejection, and login limits.
- Reuse unchanged chart instances and schedule rows without adding cloud API requests.

- Centre the About close icon in an isolated 44-pixel button and retain keyboard focus indication.
- Open the About drawer at its heading and return focus to its trigger after closing.
- Add physical USB recovery instructions for optional LAN access protection.

- Replace the LAN status page with the existing app-style dashboard and responsive phone navigation.
- Add real background Smart Dispatch, weekly, price-based charging/discharging, SOC limits, and temporary controls.
- Persist enablement, rules, preferences, and Pause on the ESP32.
- Require fresh dispatch and official REST reads before resume or reconciliation.
- Confirm commands through fresh REST readback, with durable intent, revision queuing, capacity handling, and retry backoff.
- Add persistent hashed browser sessions, CSRF checks, login limits, and strict LAN request handling.
- Add RAM History, four charts, CSV export, and retention settings above 14 days.
- Add fixed IOG day/night tariff fallback and shared cloud request budgets.
- Mock tests cover policy, allocation failures, controller transactions, retained data, authentication, and browser-session restart recovery.
- Browser fixture checks cover login, navigation, rule review, Pause, History, About, and phone layouts.
- Live Octopus GraphQL and FoxESS REST checks passed with HTTP 200.
- The operator authorised enabled control after stopping all other workers.
- Smart Dispatch and the existing daily 23:30–05:30 charge baseline are enabled.
- Controller revision 2 passed fresh official REST schedule confirmation.
- Software restart retained configuration, static IP, rules, and browser sessions.
- Physical battery behaviour and a power cycle of this image remain unverified.
- Separate Pi and standalone web login browser checks passed.
- Live results and installed hashes are recorded separately in `esp32/VERIFICATION.json`.
- LAN account editing, Bluetooth, OTA, full DST parity, and long-running hardware verification remain incomplete. ESP32 Cloudflare is omitted.

# Previous ESP32 connection-test verification

This section records the earlier connection-test image.

The ESP32 Deploy page uses a four-step wizard with Back/Next controls, English guidance, and responsive layouts.
About and licence content opens in a right-side drawer from the top bar.
The setup screen excludes long footer notices and the lower-left development message.
The static deployment artifact includes a pinned browser installer, firmware hashes, and full licence files.
Browser installation excludes NVS configuration sectors and requires downloaded-image and written-flash verification.
Configuration is tested in RAM and saved only after Wi-Fi, IP, time, Octopus, and FoxESS checks pass.
A temporary DHCP trial supports an optional ARP/ping fixed-IP suggestion with required router-pool review.
Native tests cover save gating, failed validation, storage failure, runtime restoration, and subnet-safe candidates.
Live validation passed both APIs before saving unchanged settings. Restart preserved configuration and the original IP.
The full dashboard, authenticated LAN account editor, and Cloudflare transport remain future work.
Dashboard parity and separate USB, LAN, and remote configuration permissions are recorded as requirements.

- Add ESP32-S3 firmware for USB setup, Wi-Fi scanning, persistent configuration, and explicit read-only API tests.
- Add an English local setup page with a verified firmware handshake and redacted previews.
- Octopus tests read account REST data. FoxESS tests read SoC telemetry without changing schedules.
- Development AES-GCM storage does not protect against physical flash extraction. Security eFuses are not programmed.
- Firmware planning retains all settings across restarts. History remains in RAM with a configurable memory budget.
- USB hardware identification confirmed an ESP32-S3 with 16 MB flash and reported 8 MB PSRAM.
- Live firmware checks passed the 8 MB PSRAM boot test, USB handshake, Wi-Fi scan, and invalid-command rejection.
- Chrome completed the firmware handshake and displayed actual scan results.
- The ESP-IDF build, mock provisioning tests, and full project checks passed.
- Operator setup succeeded. Wi-Fi, time synchronization, Octopus account REST, and FoxESS telemetry REST tests passed.
- Both services returned HTTP 200. FoxESS returned API code 0.
- Software restart retained configuration and reconnected Wi-Fi without entering settings again.
- After an operator-reported physical power cycle, configuration, Wi-Fi, time synchronization, and both REST connections passed.
- Add an explicitly authorised USB diagnostic with a future-only period, durable backup, conflict checks, fresh readback, and restoration.
- Native tests cover backup failure, ambiguous writes, readback failures, concurrent revisions, restoration failures, and memory allocation failures.
- One live future Force Charge period was REST-confirmed, immediately removed, and independently checked against the original schedule.
- The live diagnostic used two schedule writes: the test and restoration. No charging-power test was performed.
- Smart Dispatch GraphQL access, full scheduler parity, and a physical power cycle of the final diagnostic image remain unverified.

# v2.2.0 — 2026-10-28

This release adds a macOS Universal desktop host and browser Activity backups.
It also repairs Pi desktop launching and preserves last-known price displays after host restarts.

- macOS includes one app for Apple Silicon and Intel, with the local host, dashboard, worker, and Cloudflare client.
- macOS uses Keychain through Electron safeStorage. The app is ad-hoc signed and is not Apple notarised.
- The standalone web edition replaces History with Activity.
- Activity records pause, resume, and pause-expiry events in browser storage.
- Activity export/import uses validated JSON, merges duplicates, and keeps up to 2,000 records for 12 months.
- Activity import does not restore accounts, change pause state, or send inverter commands.
- Pi and Windows keep their existing power History.
- The Pi desktop launcher selects Wayland or X11 and avoids inaccessible installer working directories.
- Hosts save the last complete price display with private permissions and account isolation.
- Restart recovery clearly labels last-known prices and waits for worker confirmation.
- Display recovery expires after 24 hours and never supplies scheduler price inputs.
- The first successful update must complete before its display recovery file exists.
- Dashboard reads do not add upstream tariff requests. Pi request spacing remains unchanged.
- No GAS update is required.

Live Pi diagnostics confirmed complete import/export data after the startup queue finished, with recent HTTP 200 responses and no observed 429.
The native Pi desktop launcher was repaired and successfully opened Welcome without restarting the worker or tunnel.
This finding does not establish the cause of every earlier missing-price report.

Automated checks cover restart recovery, stale-display isolation, Activity backups, desktop access restrictions, API budgets, authentication, and scheduler safety.
Package checks verify both macOS architectures and the bundled tunnel client.
Native macOS Keychain, Intel execution, and current Windows execution require operator verification.
No live inverter command is used as a test.

# v2.1.0 — 2026-10-28

This release adds manual currency display and protected LAN remote-access management.
It also separates tariff transport problems from price-rendering problems.

- Settings accepts a currency code, symbol, and manual exchange rate against GBP.
- Overview prices and tariff charts use the display currency on the current browser.
- Rule inputs retain UK p/kWh and show converted reference values.
- Protected LAN clients can view or renew the public URL and reveal or rotate the remote key.
- LAN management requires enabled access-code protection and explicit code verification.
- Cloudflare clients cannot use LAN management, even with a valid remote key or session.
- Key rotation revokes remote sessions. Ordinary LAN status replies exclude the key.
- Price diagnostics include host publication, client receipt, rendering, and bounded request timing.
- Host-price reload and foreground recovery read snapshots without additional Octopus requests.
- Chart errors no longer stop hosted price polling.
- Email notifications and additional Shell key-display commands are not included.
- No GAS update is required.

LAN HTTP remains unencrypted. Use a trusted private network or a secure private connection.
The manual currency setting does not add support for Octopus accounts outside the UK.
The earlier intermittent missing-price incident has not been reproduced on live hardware.
These diagnostics support investigation without claiming a confirmed upstream cause.
Native Windows and live Pi deployment require operator verification.
The full automated checks and both interface builds passed.
Browser checks used mock Pi, web, and 390-pixel mobile interfaces.

# v2.0.6 — 2026-10-27

This patch separates background tariff processing from interface rendering.

- The host worker updates numeric tariff data without creating charts or changing the interface.
- Snapshot publication and automatic retry no longer depend on chart rendering.
- Phones and desktop dashboards continue to read the shared host snapshot.
- Pi API spacing and authentication protections remain unchanged.
- No Google relay update is required.

Tests cover DOM-independent worker calculation and the full scheduling, transport, authentication, and packaging suite.
Native Windows execution remains a user check.

# v2.0.5 — 2026-10-27

This patch makes hosted tariff loading independent of dashboard connections.

## Changes

- The Pi or Windows worker reads electricity tariffs and publishes a shared snapshot.
- Desktop and phone dashboards read that snapshot without Octopus account or tariff requests.
- Each tariff direction displays as soon as its data becomes available.
- A private restart cache retains successful public tariff replies for up to 30 minutes.
- Expired replies still require a normal queued API request.
- Account responses, API keys, and authentication tokens never enter this cache.
- Pi outbound requests retain the 60-second minimum interval.
- Loading messages show progress while the worker waits for queued requests.
- Existing recovered warnings remain separate from current service health.

## Update

- On Pi, select **Update Raspberry Pi Edition** in native Configuration.
- On Windows, replace the portable EXE.
- For standalone web use, reload the hosted app or replace the HTML file.

No Google relay update is required.
A first installation can still need several minutes for queued tariff requests.

## Verification

Tests cover fixed Intelligent Octopus Go day/night responses, partial loading, snapshot-only clients, cache expiry, and credential exclusion.
The full mock suite checks scheduling, authentication, request spacing, and packaging.
Live inverter commands are not used as tests.
Native Windows execution remains a user check.

# v2.0.4 — 2026-10-27

This patch improves electricity-price startup, automatic recovery, and diagnostics.

## Changes

- Tariff replies update prices and charts immediately, including during dashboard startup.
- Chart updates do not repeat authentication, dispatch requests, or scheduler commands.
- Missing tariff data displays a loading or unavailable message. It never creates a synthetic 0p chart.
- Failed price updates retain available rates for the same tariff agreement.
- Failed updates retry automatically after one minute through the existing request queue.
- Successful tariff checks retain the existing 30-minute cache.
- Overview shows tariff loading, failure, and last-check information.
- Settings includes **Save diagnostic log** under **API problem alerts**.
- Diagnostic records contain API failures only, with repeated failures grouped and a 100-entry limit.
- Diagnostic exports exclude credentials, account numbers, device serial numbers, private URLs, and raw upstream messages.
- Clearing a recovered badge does not erase diagnostic records.

## Update

- On Pi, use **Update Raspberry Pi Edition** in native Configuration.
- On Windows, replace the EXE with this release's portable app.
- For the downloaded web edition, replace the HTML file.
- For the hosted web edition, reload the page.

After a Pi restart, the shared Octopus request queue can delay initial tariffs for several minutes.
Prices load automatically after the required account and tariff requests complete.
Pi request spacing remains at least 60 seconds.
Actual API cooldowns remain enforced.
No Google relay update is required.

## Verification

Mock tests cover delayed startup, automatic chart rendering, missing rates, real zero and negative prices, retained rates, and failed-update recovery.
Diagnostic tests cover error-only recording, grouping, size limits, restart persistence, and private-data exclusion.
The full regression suite and build checks pass.
Browser checks confirm automatic price display and diagnostic-export feedback with mock services.
No verification sends a command to a live inverter.
The public updater installed v2.0.4 on the project owner's Pi. All three services and both API connections were healthy.
Account settings and both access credentials remained unchanged.
Native Windows execution remains a user check.

# v2.0.3 — 2026-10-27

This patch makes power-flow direction clear in history charts.

## Changes

- Grid import appears above zero. Grid export appears below zero.
- Solar generation appears above zero. Home demand appears below zero.
- Battery charging appears above zero. Battery discharging appears below zero.
- Legends and tooltips identify each direction with a sign.
- Power charts show both sides of a clear zero line.
- Expanded charts use the same directions and labels.
- Battery level remains between 0% and 100%.
- Saved history and CSV exports retain their original recorded magnitudes.

## Update

- On Pi, use **Update Raspberry Pi Edition** in native Configuration.
- On Windows, replace the EXE with this release's portable app.
- For the downloaded web edition, replace the HTML file.
- For the hosted web edition, reload the page.

History charts are available on Pi and Windows hosts, including their mobile dashboard clients.
This update does not require a Google relay change.

## Verification

Mock tests check source labels, signed values, measured zero, missing readings, percentage limits, expanded charts, and unchanged CSV exports.
The full regression suite and Windows packaging checks pass.
Browser checks cover the Pi dashboard, mobile chart expansion, and standalone web sign-in with mock services.
No verification sends a command to a live inverter.
Native Windows execution and installation on the user's Pi remain unverified for this patch.

# v2.0.2 — 2026-10-27

This patch adds optional Safari compatibility to the standalone web edition.

## Changes

- Setup and Settings include an Octopus connection selector.
- The in-app guide includes **Copy relay code** and steps to update an existing deployment.
- Compatibility mode sends Octopus sign-in, charging-window, account, and tariff requests through your own Google relay.
- Direct connection remains the default for existing setups.
- The selected method stays in saved browser setup and encrypted backups.
- A capability check detects an old relay before forwarding Octopus credentials.
- The updated relay restricts targets and methods and does not follow upstream redirects.
- Octopus HTTP status and Retry-After values reach the existing browser rate-limit policy.
- Pi and Windows retain their existing host transport.

## Update your Google relay

- Open your existing Apps Script project.
- Replace its code with the code in the [web guide](https://github.com/samuelkcc/octopus-foxess-smart-charging/blob/v2.0.2/docs/WEB-GUIDE.md#create-the-relay).
- Save the project.
- Select **Deploy → Manage deployments → Edit → New version → Deploy**.
- Keep the existing Web App URL.
- In Smart Charging, open **Modify setup → 3. Google relay**.
- Select **Safari compatibility — my Google relay**.
- Select **Connect**.

Google processes Octopus credentials and data when this option is selected.
Use only your own Google relay.
Saving Apps Script source alone does not update the deployed Web App.

## Documentation

- The repository overview focuses on functions and setup. Version-specific changes stay on the release download pages.
- The Safari setup image no longer includes viewport diagnostics or the local test strip.
- Pi removal instructions explain the command, deleted local data, and retained inverter schedule.

## Verification

Removal instructions were checked against the script.
The uninstaller was not executed.
The full regression suite passes with mock upstream APIs.
Tests cover relay redirects, Octopus GET/POST, old-code detection, real rate-limit propagation, and unchanged FoxESS command safeguards.
No test sends a command to a live inverter.
Safari received a readable HTTP 200 Octopus reply through the updated personal GAS deployment.
An invalid demonstration key was rejected as expected.
No real account credentials were used in that check.
Native Windows execution of this patch remains a user check.

# v2.0.1 — 2026-10-27

This maintenance release improves remote access recovery and API problem alerts.

## Changes

- Pi and Windows Remote Access include **Update URL**. This creates a replacement address without changing the Remote Access Key.
- Pi Remote Access includes **Copy URL** and grouped controls.
- A tunnel shows **running** only after Cloudflare reports a connection. Startup failures retry automatically.
- API badges use a red border for active failures and retained alerts.
- Selecting a red badge opens problem details. It does not request API data or reset refresh intervals.
- Recovered alerts clear after 24 hours by default. Settings provides other periods or manual clearing.
- Pi request spacing includes a one-second safety margin. Storage latency cannot shorten the next request interval.
- Browser sign-in failures identify the affected service. Octopus failures no longer point to the GAS setup step.
- Active failures remain visible. Alert preferences survive host restarts and browser reloads.

## Remote access recovery

1. On the host, open **Remote Access**.
2. Select **Update URL**.
3. Wait until the tunnel connects.
4. Select **Copy URL**.
5. Open that URL on your other device.
6. Enter the existing Remote Access Key.
7. Replace any bookmark or Home Screen shortcut that uses the previous URL.

A Quick Tunnel address can change after a reboot, app update, or tunnel restart.
The old address cannot redirect to its replacement.
Pi Connect provides another way to retrieve the current address.

## Verification

Mock tests cover tunnel reconnection, URL renewal, authentication boundaries, retained alerts, expiry, settings persistence, and badge interaction.
The complete scheduler, history, transport, and desktop regression suite also passes.
Tests do not send commands to a live inverter.
Windows packaging checks do not replace native Windows verification of this patch.
Safari returned HTTP 403 during an isolated direct Octopus preflight check.
This patch improves diagnosis but does not claim to resolve that upstream rejection.

[Setup and screenshots](https://github.com/samuelkcc/octopus-foxess-smart-charging#readme)

## v2.0.0 — 2026-10-27

A new shared interface for Raspberry Pi, Windows portable, and standalone web use.
The app connects Intelligent Octopus Go charging windows to FoxESS battery schedules.

## New functions

- Windows portable app with an embedded dashboard, local server, and automation worker.
- Protected Cloudflare remote access with a separate 256-bit key and expiring browser sessions.
- Compact mobile Welcome and dashboard layouts, responsive desktop pages, and light/dark artwork.
- Four history charts, chart expansion, CSV export, and storage reporting on Pi and Windows.
- Compressed monthly history, hourly memory-buffer saves, 12-month default retention, and low-space cleanup below 4 GB.
- Operator pause for 6, 12, or 24 hours, or until resumed, with a red banner and history entry.
- Equal API health buttons with interval progress, individual refresh requests, and retained incident alerts.
- Native Pi service enable/disable for testing another host without competing API connections.
- Saved web setup returns directly to Connect. Windows includes account instructions and LAN-code visibility.
- About and licence drawer with project background, developer details, GPL text, and component notices.

## Reliability

- Pi dashboard clients read a protected host snapshot without another Octopus login or a 60-second queue.
- Pi outbound Octopus requests retain a shared, durable 60-second minimum gap.
- Web and Windows login have no artificial request gap. Real API rate-limit responses remain enforced.
- Routine refresh settings cannot go below 60 seconds for Octopus or 600 seconds for FoxESS.
- Changed valid Smart Dispatch schedules reconcile immediately, with a fresh official FoxESS REST confirmation.
- Operator pause blocks all app schedule writes. Invalid dispatch responses retain the last valid schedule.

## Downloads and updates

- The hosted web app uses the redesigned interface. Downloaded HTML still supports a personal Google Apps Script relay.
- Existing Pi updater asset names remain compatible. Pi updates preserve configuration and history.
- The Windows EXE targets x64 and is unsigned. Keep the app and PC running for automation.
- Quick Tunnel URLs change after a tunnel or host restart. Use Pi Connect to recover the new URL and key.

## Verification

The automated suite covers scheduler safety, authentication, request budgets, history, service control, GAS transport, and desktop IPC.
The user tested the web and Windows editions, including Windows 11 ARM through UTM.
Final interface changes use mock account data for browser checks and public screenshots.
Tests do not prove measured behaviour on every FoxESS model or independent Windows DPAPI certification.

[Setup and screenshots](https://github.com/samuelkcc/octopus-foxess-smart-charging#readme)

## v2026.10.26.7 — Pi development update (not a public release)

- Add Overview pause control for 6, 12, 24 hours, or until manual resume. Show a red banner on every connected page.
- Persist Pi pause across restarts. Block all app schedule mutations while paused, including worker and manual requests. Leave the inverter schedule unchanged.
- Keep monitoring active. Reconcile fresh dispatches and REST schedules after resume. Record pause, resume, and expiry in History with durable retry.
- Add configurable history retention from 1 to 24 calendar months. Default to 12 months. Erase expired readings and activity automatically.
- Use compact hardware-limit dialogs with Cancel and Done. Keep limits staged until rule review. Use pink primary buttons with white text.
- Use green On and grey Off switches for panel visibility. Default new browsers to dark appearance and retain saved choices.
- Validate command blocking, in-flight ordering, expiry, restart recovery, history cleanup, and protected APIs with mocks. Live inverter commands are not test fixtures.

# Changelog

## Unreleased

## v2026.10.26.6 — Pi DEV (2026-10-26, not released)

- Label first-use acknowledgement as Accept and Continue. Keep Close for later About visits. Use white text on filled and hovered buttons.
- Keep a stable app frame across all pages. Move the old Menu controls into Settings. Add phone navigation and consistent cards, buttons, fields and switches.
- Use the charging-plug and vehicle charge-port shape for the app and health indicators. Remove visible DEV labels. Use `/app/index.html` with redirects from old links.
- Fit History charts to the recorded period so sparse new data stays readable.
- Add separate Pi and web DEV interfaces. Rebuild the visible views around the Octopus palette. Hide dashboard navigation during sign-in. Keep the shared engine.
- Add edition-specific setup guides and a side panel for About, the complete GPL text, and component notices.
- Add maintenance boundaries, a feature review, and current guides written toward ASD-STE100 Issue 9. Add structural documentation checks.
- Store compact 15-minute telemetry averages for 24 months, reusing existing readings without extra upstream calls. Add authenticated month queries, History charts, disk-usage reporting and CSV export. No historical backfill or billing-grade energy totals.
- Add a pinned DEV installer with encrypted-configuration backup, health check, original runtime rollback and taskbar access without desktop shortcuts. No Pages deployment or release tag.
- Open the new Pi design from the bare tunnel URL and taskbar menu. Offer only the new interface to Pi clients. Use a separate Chromium dashboard profile and show launch failures.
- Verify with the full mock-based suite, history retention/restart/outage tests, authenticated endpoint checks and local browser checks. Live Pi verification is recorded in dev/README.md after deployment.

## v2026.10.26.5 — 2026-10-26

- Clarify the Remote Access window by separating tunnel status, temporary URL lifetime, browser login duration, and key validity.
- Explain that a browser login lasts up to 12 hours and can be renewed with the same key; the tunnel and key do not expire at that limit.
- Identify the events that generate a new URL and clarify that closing a browser does not change it. Rename key rotation to New Key / Sign Out All.

## v2026.10.26.4 — 2026-10-26

- Replace the Pi taskbar wall-box artwork with a charging-plug-and-socket silhouette based on the supplied visual reference, rendered as scalable vectors in green, orange, and red.
- Keep connection-health rules and the application launcher icon unchanged.

## v2026.10.26.3 — 2026-10-26

- Refine the Raspberry Pi taskbar symbol to a home EV wall charger with a lightning bolt, cable, and plug, retaining green/orange/red health states.

## v2026.10.26.2 — 2026-10-26

- Replace the Raspberry Pi taskbar tick/warning/cross status badges with an EV car-and-charger icon. Green indicates healthy connections, orange indicates waiting or fallback, and red indicates a configuration or connection problem.
- Preserve the application launcher artwork and all existing connection-status rules.

## v2026.10.26.1 — 2026-10-26

- Add optional Cloudflare Quick Tunnel access with a random HTTPS URL and a separate generated 256-bit Remote Access Key. LAN access-code settings remain independent.
- Isolate remote requests on a dedicated listener; deny Pi administration and worker endpoints, allowlist dashboard updates, rate-limit logins, and use expiring Secure/HttpOnly/SameSite browser sessions with logout and key revocation.
- Apply newly detected Smart Dispatch schedules before tariff work in both editions, including initial connection with saved dispatch automation enabled.
- Require fresh official FoxESS REST readback instead of cached schedule confirmation. Retain Smart Dispatch priority when selecting the five hardware periods and report partial schedules as incomplete.
- Add matching About & License information to HTML, Pi dashboards, and the native Pi menu, with SCKC attribution, source links, complete GPL text, and third-party notices.
- Add behavior tests for both scheduler editions and remote access security; document Codex maintenance and provide a version-update command.

## v2026.09.02.1 — 2026-09-02

- Preserve the last confirmed Smart Dispatch schedule when Octopus GraphQL
  returns a rate-limit error, missing data, or a null dispatch field.
- Reduce Octopus API pressure by caching the Kraken authentication token,
  limiting worker queries to dispatch data, and using safer polling intervals.
- Keep the worker retrying after an unsuccessful startup without clearing the
  server's last authoritative dispatch snapshot.
- Show the linked charger or vehicle make when Octopus omits the optional
  device-provider label instead of incorrectly displaying `NONE DETECTED`.

## v2026.09.01.2 — 2026-09-01

- Authenticate loopback worker publications with an explicit request marker
  instead of a `Referer` that the Pi server's privacy policy suppresses.
- Restore immediate Smart Dispatch publication and FoxESS reconciliation after
  Raspberry Pi worker startup.
- Read fixed Intelligent Octopus Go import prices from the four-rate day and
  night endpoints when `standard-unit-rates` is intentionally empty.
- Build the fixed 23:30–05:30 off-peak timeline so live import price, charts,
  and price-based automation use the correct day and night rates.

## v2026.09.01.1 — 2026-09-01

- Make the Raspberry Pi worker the single source of truth for Octopus Smart
  Dispatch windows; Pi dashboards no longer make an independent dispatch query.
- Publish each new worker dispatch revision as syncing before immediately
  rebuilding and writing the FoxESS scheduler.
- Mark a dispatch revision confirmed only after the FoxESS REST readback exactly
  matches the requested conflict-resolved schedule.
- Reject stale FoxESS confirmations when Octopus replaces a dispatch while an
  earlier scheduler write is still in flight.
- Show waiting, syncing, confirmed, failed, and disabled protection states in
  every Pi dashboard, refreshed from the worker every five seconds.
- Add Linux integration coverage for worker-only updates, protected dashboard
  reads, rapid dispatch replacement, stale confirmation rejection, and invalid
  dispatch data.

## v2026.08.24.1 — 2026-08-24

- Round Smart Dispatch windows outward to 30-minute Octopus slots, including
  rounding an 18:11 start down to 18:00.
- Give Smart Dispatch SOC and mode priority inside overlapping weekly or
  target-price Forced Charge periods while those rules fill the remaining
  gaps.
- Show Smart Dispatch explicitly in the Mode Scheduler even when FoxESS merges
  it into a compatible weekly or target-price Forced Charge period.
- Apply a changed Smart Dispatch through the official FoxESS REST scheduler as
  soon as the worker receives it, before tariff refresh work completes and
  without waiting for another automation cycle.

## v2026.08.19.2 — 2026-08-19

- Fixed Raspberry Pi Smart Dispatch synchronization so FoxESS receives dynamic
  charging periods in the next 24 hours, including slots that begin after
  midnight on the following calendar date.
- Queued dispatch changes that arrive while a FoxESS scheduler write is being
  confirmed, so the newest schedule is applied immediately instead of being
  silently skipped until a later polling cycle.
- Refresh the visible Active Mode Scheduler shortly after Octopus dispatches
  change, instead of leaving it stale until the normal 10-minute FoxESS poll.
- Detect Smart Dispatch additions and removals in the Raspberry Pi worker within
  15 seconds, without increasing the standalone HTML edition's polling rate.
- Refresh Octopus and the REST-confirmed FoxESS scheduler immediately when an
  iPhone or other LAN dashboard returns from the background.

## v2026.08.01.3 — 2026-08-01

- Fix tariff charts escaping their dashboard column when the browser becomes
  narrow; the layout now stacks earlier and explicitly resizes both canvases.
- Split SEG export-price discharging into a hidden-by-default **Smart
  Discharging Automation** block and add a weekly Forced Discharge schedule.
- Add default-on safeguards that pause discharging during Smart Dispatch and
  remove overlapping ordinary Forced Charge periods while discharging is
  active.
- Add Menu visibility controls for Intelligent Octopus Go, FoxESS Mode
  Selector, Device & Settings, Smart Charging Automations, and Smart
  Discharging Automation.
- Clarify that Auto-Resume only ends target-price or weekly charging and cannot
  cancel an active Smart Dispatch.
- Remove the Mini HUD.

## v2026.08.01.2 — 2026-08-01

- Use a single-line **SCKC** developer and copyright credit in the web and
  Raspberry Pi editions, without linking the project to a personal website.
- Add **Update Raspberry Pi Edition** to native Server Configuration, using the
  standard graphical administrator prompt so future updates need no terminal
  command.
- Preserve encrypted configuration and the Dashboard Access Code while the
  updater installs the latest release and restarts the Pi services and taskbar
  indicator.
- Add the Raspberry Pi Server Configuration reference screenshot to the main
  README.

## v2026.08.01.1 — 2026-08-01

- Format every dashboard telemetry value to two decimal places.
- Replace the vertically scrolling native Pi configuration window with a
  compact two-column layout that fits in one 980 × 620 popup.
- Replace the native telemetry-policy selector with a single **Enable FoxESS
  Live WS telemetry** toggle that reveals the FoxESS web-login fields.
- Make the dashboard menu the convenient place to select **Live WS on demand**,
  **Always Live WS (REST fallback)**, or **Official REST only**.
- Prevent clients from selecting a Live WS policy until it has been enabled in
  native Server Configuration.

## v2026.08.01 — 2026-08-01

- Replaced the Mobile / LAN dashboard's binary Live WS switch with explicit
  **Live WS on demand**, **Always Live WS (REST fallback)**, and **Official REST
  only** choices.
- Removed the duplicated Menu button from the Intelligent Octopus Go card; the
  single Menu action remains in Home Energy Protection.
- Removed the repeated Live Telemetry panel from FoxESS Mode Selector and kept
  live power flow and telemetry-source status in the top protection overview.
- Expanded the Raspberry Pi server/client, mobile home-screen, and secure
  DDNS/HTTPS remote-access documentation.
- Added prominent GitHub README acknowledgement of Nick Farrell's
  `nicois/foxess-control` Live WS work.

## v2026.07.30.1 — 2026-07-30

- Correct on-demand Live WS standby health reporting in the Raspberry Pi tray
  and native Server Configuration window.
- Keep GTK responsive during native configuration and Live WS network checks.
- Prevent normal REST telemetry polling from cancelling an explicit Live WS
  self-test, then close a temporary on-demand test socket immediately.
- Match the current FoxESS stream protocol by subscribing once, using a
  transport heartbeat, and omitting browser-only WebSocket handshake headers.
- Reuse the FoxESS web-session token for up to 12 hours instead of logging in
  again on every reconnect.
- Restore an explicit Always Live WebSocket choice alongside on-demand and
  official-REST-only policies.

## v2026.07.29.1 — 2026-07-29

- Remember a valid Dashboard Access Code on each client and reconnect directly
  on later visits; add a menu action that removes it and returns to login.
- Add a schedule-first Home Energy Protection overview with Octopus dynamic
  charge windows, FoxESS mode periods, effective protection state, battery SOC,
  and available power-flow telemetry.
- Reorder the mobile client around dynamic charging and FoxESS scheduling and
  remove horizontal overflow on narrow iPhone viewports.
- Replace persistent FoxESS Live WS use with a dashboard-controlled on-demand
  policy that connects only during an active Octopus dynamic charge.
- Preserve worker-only unattended schedule writes and official-REST-only
  inverter control.

## v2026.07.26.14 — 2026-07-26

- Broadened Raspberry Pi tray process detection during install and uninstall so
  an older indicator cannot survive an upgrade with obsolete menu entries.
- Revalidated the native Server Configuration, Live WS, and service states
  against the real Pi after updating.

## v2026.07.26.13 — 2026-07-26

- Consolidated Pi credentials, telemetry selection, LAN access protection, and
  Live WS testing in the native taskbar Server Configuration window.
- Removed integration editing from the Linux browser client while preserving
  the standalone GitHub Pages SPA setup.
- Added optional password-free trusted-LAN access, defaulting to protected.
- Added a five-second Live WS request heartbeat to prevent a successful
  connection from incorrectly becoming stale and falling back.
- Added dedicated iOS/Android home-screen icons and manifest metadata.
- Kept the Mobile account-number row on one line.

## v2026.07.26.12 — 2026-07-26

- Hide both scheduler and telemetry **Fetch Now** controls while FoxESS Live WS
  is healthy, restoring them automatically during REST fallback.
- Refresh Current Device Mode immediately from active scheduler data and the
  latest Live WS SOC, even when the following REST WorkMode request times out.

## v2026.07.26.11 — 2026-07-26

- Restart the signed-in user's existing Octopus FoxESS taskbar process during
  an upgrade so the newly installed indicator and native configuration logic
  takes effect immediately without a logout or reboot.
- Carry forward the Live WS-aware **Fetch Now** visibility and effective
  Current Device Mode/SOC refresh corrections from v2026.07.26.10.

## v2026.07.26.10 — 2026-07-26

- Fixed the Raspberry Pi OS Wayland taskbar indicator so its green, amber, and
  red icons resolve through the standard system icon theme.
- Refresh the system icon cache during Linux installation for immediate taskbar
  visibility.
- Fixed the native configuration window so a healthy FoxESS Live WS `live`
  state is displayed as connected.
- Hide the redundant Live Telemetry **Fetch Now** control while Live WS is
  healthy; it returns automatically if the app falls back to REST.
- Refresh Current Device Mode and battery SOC from each Live WS frame, while
  using an active FoxESS scheduler group as the effective mode instead of the
  base `SelfUse` setting.

## v2026.07.26.9 — 2026-07-26

- Renamed the device-specific client experience to Mobile / LAN across the UI,
  documentation, and release guidance.
- Hid the Octopus account number by default behind explicit Show controls.
- Fixed effective FoxESS mode reporting so an active scheduler Force Charge or
  Force Discharge block overrides the REST API's base `SelfUse` value.
- Added a native Raspberry Pi taskbar server indicator with individual Octopus
  API, FoxESS REST, and FoxESS Live WS health states.
- Added a compact native server configuration screen for the listen address and
  LAN access code, plus a separate access-code-only desktop dashboard client.

## v2026.07.26.8 — 2026-07-26

- Fixed the Pi Settings app's narrow-window layout so the long Live WS/fallback
  status badge wraps below the FoxESS telemetry heading instead of squeezing it.
- Revalidated the phone-sized one-code client layout and all release checks.

## v2026.07.26.7 — 2026-07-26

- Added optional approximately five-second FoxESS telemetry through the undocumented web-portal WebSocket.
- Made Live WebSocket the Raspberry Pi default, with automatic cached REST fallback and an explicit REST-only selection.
- Added Pi-only FoxESS web-login fields, live self-test, connection-source badges, stale-frame rejection, and reconnect handling.
- Kept all FoxESS schedule and inverter-control writes on the official REST API.
- Bundled the reviewed MIT-licensed signature WebAssembly integration and recorded its attribution.

## v2026.07.26.6 — 2026-07-26

- Versioned the Pi web assets so Safari and Chrome load the corrected LAN client immediately after an update.
- Disabled long-lived static asset caching on the Pi service to make future installed updates visible on refresh.

## v2026.07.26.5 — 2026-07-26

- Fixed Pi-local access-key and background-service controls remaining visible on remote LAN clients because of a CSS specificity conflict.
- Confirmed the remote login renders only the single Dashboard Access Code field.

## v2026.07.26.4 — 2026-07-26

- Reduced the Mobile / LAN login to one dashboard access-code field and removed all service credential, import, wipe, and setup controls from remote clients.
- Kept Octopus API keys, FoxESS tokens, and inverter serial numbers inside the Pi service; remote configuration responses now contain only non-secret managed-state markers.
- Moved Octopus authentication and FoxESS request signing into the Pi server so service credentials do not enter a LAN browser.
- Restricted credential changes and full configuration wipes to the Pi-local Settings app.
- Clarified the service/client model in the Raspberry Pi guide.

## v2026.07.26.3 — 2026-07-26

- Use the bundled Octopus FoxESS artwork directly for the Raspberry Pi desktop launcher and browser window icon.
- Publish the same favicon with both the Raspberry Pi package and GitHub Pages.
- Document Raspberry Pi OS's standard first-click desktop launcher question and the direct application-menu alternative.

## v2026.07.26.2 — 2026-07-26

- Added a Raspberry Pi desktop and application-menu icon that opens the configuration UI in an app-style Chromium window.
- Added a Pi-local configuration screen for changing the LAN access code alongside the Octopus and FoxESS credentials.
- Moved the live access code into the service-owned encrypted-state area while retaining the legacy `/etc` compatibility path.
- Clarified that the Pi is the central source of truth, the background worker continues without an open window, and LAN browsers are separate live dashboard clients.
- Added launcher, access-key, package, update, and uninstall regression coverage.

## v2026.07.26.1 — 2026-07-26

- Fixed Raspberry Pi release permissions so the dedicated service account can read and start the local server.
- Scoped the access-key umask so it no longer affects application files copied later in the installer.
- Split sleep inhibition into a root-owned service while keeping the server and Chromium worker unprivileged.
- Restart all services after an update so the newly installed release becomes active immediately.

## v2026.07.26 — 2026-07-26

- Fixed SEG accounts selecting an export meter point as the primary tariff.
- Import and export agreements and rates are now detected separately across all account properties.
- The main price display, chart, and target-price forced-charge rule always use import rates.
- The price-based discharge rule uses export rates when an active export tariff is available.
- Replaced the combined tariff graph with separate import and SEG export charts, live-rate cards, and explicit missing-data states.
- Fixed fixed-rate tariffs with `valid_to: null` being treated as expired, which could hide the export rate and prevent its chart from rendering.
- Added a Raspberry Pi OS edition with a restricted local FoxESS relay, encrypted shared configuration, and no Google Apps Script dependency.
- Added supervised `systemd` server and headless automation-worker services with automatic restart, reboot startup, and sleep inhibition.
- Added a local-network dashboard protected by a generated access code and a mobile-optimised responsive interface.
- The Raspberry Pi login now displays its detected LAN URL for Mobile / LAN access.
- Added one-command `curl` installation, update, and complete uninstall procedures.
- Rewrote the login screen, setup guidance, security notes, and README to distinguish the GitHub Pages and Raspberry Pi editions.

## v2026.07.22 — 2026-07-22

- Added a configurable weekly Forced Charge schedule with selectable Monday–Sunday operation.
- Supports overnight windows such as 23:30–05:30 and persists the selected days and times locally.
- Weekly Force Charge works independently of Octopus tariff-rate availability, while still sharing the FoxESS five-period safety limit.
- Preserved Smart Dispatch priority so an overlapping dispatch keeps its safer configured SOC limit.
- Fixed FoxESS confirmation failures when it merges adjacent charge periods or omits disabled padding flags.
- Fixed Active Mode Scheduler source labels after FoxESS removes app-only metadata.
- Extended Auto-Resume Self-Use to weekly schedules while preserving active Smart Dispatch periods.

## v2026.07.11 — 2026-07-11

- Split the maintainable application source into HTML, CSS, and JavaScript files.
- Added a reproducible `npm run build` standalone SPA output.
- Fixed stale Active Mode Scheduler updates after FoxESS schedule writes.
- Hardened schedule retries so disabled padding cannot become active ghost schedules.
- Added explicit handling and warnings for the FoxESS five-period scheduler limit.
- Prevented duplicate background refresh timers and unnecessary API calls.
- Added encrypted persistent credential storage with a session-only fallback.
- Added request timeouts, HTTP error handling, safer dynamic rendering, pinned CDN assets, and regression tests.
