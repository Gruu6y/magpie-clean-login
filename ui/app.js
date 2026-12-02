// The real UI. magpie's launcher frame navigates here with the per-process
// token written into index.html; every request carries that token back.
// There is no fake state: everything shown comes from /api/bootstrap.

import {
  PROXY_BULK_LIMIT,
  createConfirmController,
  createRequestGuard,
  formatAddress,
  normalizeProxyForm,
  parseBulkProxies,
  proxyConnectionKey,
  proxyFingerprint,
  statusView,
} from "./proxy-state.js";
import { distinctKeywords, distinctRegions, filterProxies, sortProxies } from "./proxy-filter.js";
import {
  EMPTY_TARGETS,
  findTarget,
  genericProxyView,
  normalizeProxyTargets,
  proxyForTarget,
  resolveTargetId,
  targetOptionLabel,
  withProbeResult,
} from "./proxy-target.js";
import { isScoreActive, isScoreSettled, scoreView } from "./proxy-score.js";
import {
  PLUGIN_SCAN_POLL_INTERVAL_MS,
  PLUGIN_SCAN_POLL_MAX_ATTEMPTS,
  countAccountsByProvider,
  filterProviders,
  filterProvidersByCategory,
  localizedText,
  methodCategory,
  methodCategoryText,
  partitionProviders,
  providerCanSignIn,
  shouldPollPluginScan,
  signInMethodFields,
  signInDoor,
} from "./provider-state.js";
import {
  formatSignInProxyOption,
  orderSignInProxies,
  probeSignInProxies,
  signInActive,
  signInAwaitingCode,
  signInCodePayload,
  signInPayload,
} from "./signin-state.js";
import {
  accountCheckPath,
  accountExitPath,
  accountIdentityPath,
  accountIdentityView,
  accountLabel,
  defaultAccountKey,
  retiredAccounts,
} from "./account-state.js";
import {
  EXPIRING_SOON_MS,
  accountBrowserPath,
  accountView,
  browserStateSummary,
  countAccountsByProxy,
  filterAccounts,
  formatCheckSummary,
  formatExit,
  formatExpiryBadge,
  hostingStateLabel,
  hostingTone,
  isHostingPaused,
  normalizeAccountBrowser,
  normalizeHosting,
  sortAccounts,
} from "./account-view.js";
import {
  ASSET_TYPES,
  filterAssets,
  formatAssetTime,
  normalizeAssetAccount,
  validateAssetForm,
} from "./asset-view.js";
import {
  ALL_PROVIDERS,
  UNKNOWN_PROVIDER,
  accountProviderOptions,
  activeAccountFilterLabels,
  filterAccountProviderOptions,
  normalizeSelectedAccountProvider,
  partitionAccountProviders,
} from "./account-provider-filter.js";
import {
  environmentPercent,
  environmentPhase,
  formatBytes,
} from "./environment-state.js";
import { createReloadGuard } from "./reload-guard.js";
import { embedAllowed } from "./embed-gate.js";
import { followHostTheme } from "./host-theme.js";
import { guideSections } from "./guide-content.js";

const TOKEN_HEADER = "x-clean-login-token";

// One automatic reload per document lifecycle. The guard counts across
// documents through a URL marker; without it a still-mismatched token would
// reload the page forever against the loopback service.
const reloadGuard = createReloadGuard({ location: globalThis.location, history: globalThis.history });

const messages = {
  en: {
    title: "Clean Login",
    subtitle: "Proxy IPs and provider sign-ins.",
    guide: "Guide",
    guideTitle: "Guide",
    guideCopy: "New here? These eleven sections take you from an empty page to a cleanly signed-in account.",
    providers: "Providers",
    proxies: "Proxy IPs",
    providersTitle: "Providers",
    providersCopy: "Supported providers and their current sign-in readiness.",
    providersEmptyTitle: "No providers yet",
    providersEmptyCopy: "Supported providers appear here when the local service is ready.",
    providersSearchLabel: "Search",
    providersSearchPlaceholder: "Name, id or plugin",
    providersSearchCount: "Showing {shown} / {total}",
    providersNoMatchTitle: "No provider matches",
    providersNoMatchCopy: "Try a shorter word, a provider id, or the plugin that provides the sign-in.",
    providersMoreTitle: "Other subscription providers",
    providersMoreHint: "Every other subscription service the local data knows about: magpie's own providers, and the plugins written for magpie and checked against its built-in sign-in.",
    providersSourceMagpie: "List derived from magpie",
    providersSourceLocal: "magpie list unavailable · using the local list",
    providersDiff: "{both} in both · {localOnly} only local · {magpieOnly} only in magpie",
    providersDiffNone: "The local list matches magpie.",
    providersDiffUnavailable: "magpie's provider list could not be read, so differences cannot be shown.",
    providerMethodsHeading: "Sign-in methods found in installed plugins",
    providerMethodBrowserTag: "browser",
    providerMethodDeviceTag: "device code",
    providerMethodFormTag: "needs details",
    providerMethodLocalTag: "local session",
    providerMethodKeyTag: "key",
    providerMethodSecretTag: "paste a token",
    providerMethodPendingTag: "way to confirm",
    providerMethodUnknownTag: "way to confirm",
    providerMethodNote: "The sign-in way is confirmed when the sign-in starts; the page it opens is the source of truth.",
    providerSourceLineHeading: "List source",
    providerSourceLocal: "local registry",
    providerSourceMagpie: "magpie list",
    providerSourcePlugins: "installed plugin",
    providerSourceMarket: "magpie market",
    providerPluginsFound: "{count} installed provider entries · {browser} need a browser",
    providerPluginsScanning: "Scanning installed plugins…",
    providerPluginsUnavailable: "Installed plugin scan unavailable",
    providerPluginsFailed: "Installed plugin scan failed: {error}",
    providerPluginsScanTimedOut: "The installed-plugin scan is still running. Reload the page to see its result.",
    addAccount: "Add account",
    installPlugin: "Install plugin",
    installingPlugin: "Installing…",
    installPluginFailed: "Install failed",
    installPluginTimeout: "The install did not finish in time. Try again, or report the problem.",
    providerOriginPlugin: "Plugin",
    providerOriginMagpie: "magpie built-in",
    providerOriginCatalog: "Not installed",
    reportIssue: "Report a problem",
    reportTitle: "Report a problem",
    reportCopy: "The text is already written for you. One click opens GitHub's new-issue page in your browser with the title and body filled in; you only press Create.",
    reportNoteLabel: "Anything to add? (optional)",
    reportNoteHint: "What you saw, what you clicked, what happened. You can leave this empty.",
    reportDraftLabel: "What will be posted",
    reportDraftHint: "No account, cookie, token or proxy credential is included.",
    reportOpen: "Open on GitHub",
    reportCopyBody: "Copy text",
    reportCancel: "Cancel",
    reportPreparing: "Writing the report…",
    reportOpened: "Opened in your browser with the title and body filled in. Press Create to post it.",
    reportCopied: "The text is on your clipboard.",
    reportCopyFailed: "Copying was blocked. Select the text above and copy it by hand.",
    reportBuildFailed: "The report could not be prepared.",
    signInTitle: "Add account",
    signInCopy: "This opens an isolated browser window. Complete the sign-in there; Clean Login writes the resulting credential into magpie.",
    signInProxyLabel: "Proxy IP",
    signInProxyDirect: "No proxy (direct)",
    signInMethodLabel: "Sign-in method",
    signInMethodHint: "This provider offers several sign-in methods. Pick the one you want; the wrong one signs you in to the wrong site.",
    signInInputChoose: "Choose…",
    signInInputHint: "This sign-in needs these details before it can start.",
    signInStart: "Start sign-in",
    signInStarting: "Starting…",
    signInOpened: "The sign-in page is open in an isolated browser window. Please complete the sign-in in that window.",
    signInNavigationWarning: "The browser is open, but the page did not finish loading in time. You can still complete sign-in manually in the open window.",
    signInCancel: "Cancel sign-in",
    signInClose: "Close",
    signInStateAuthorizing: "Authorizing…",
    signInStateWaiting: "Waiting for you to finish in the browser…",
    signInStateWaitingCode: "Waiting for verification code…",
    signInStateFinishing: "Writing the credential into magpie…",
    signInStateDone: "Done",
    signInStateError: "Failed",
    signInStateCancelled: "Cancelled",
    signInCodePrompt: "A verification code has been sent. Enter it below to complete sign-in.",
    signInCodeLabel: "Verification code",
    signInCodeSubmit: "Submit code",
    signInNativePaste: "The page could not come back to magpie on its own. Paste the address it ended on below to finish.",
    signInNativePasteLabel: "Page address",
    signInNativeCode: "Confirm this code on the page",
    signInCodeSubmitting: "Submitting…",
    signInAccountKey: "Account key",
    signInAccountLabel: "Continue with an existing identity",
    signInAccountHint: "This identity keeps its own browser fingerprint. Continuing reuses it instead of drawing a new one.",
    signInRotateHint: "A new browser fingerprint is drawn for this identity and its old profile is deleted. The account and its credential stay the same.",
    signInAccountNew: "New account (new fingerprint)",
    signInDone: "Signed in. The credential was written to magpie.",
    signInDoneRotated: "Signed in on a new fingerprint. The credential was written to magpie.",
    signInDoneKeptPin: "Signed in. This account already had a kept fingerprint, so that one was reused and the fingerprint drawn for this sign-in was discarded. To replace it, use “Renew fingerprint” on the account row.",
    signInCancelled: "The sign-in was cancelled.",
    signInBusy: "A sign-in is already in progress.",
    identitiesLastSignedIn: "Last signed in {time}",
    identitiesClearTitle: "Clear this identity?",
    identitiesClearCopy: "The kept browser fingerprint and profile of “{name}” are deleted. The next sign-in for that account draws a new fingerprint.",
    identitiesClearConfirm: "Clear identity",
    environmentTitle: "Login browser setup",
    environmentCopy: "Clean Login needs a one-time isolated browser so sign-in pages never open in your everyday browser. Nothing is downloaded until you choose Prepare.",
    environmentSizeLabel: "Download",
    environmentSizeValue: "{size} download · about {extracted} on disk",
    environmentDiskLabel: "Free disk space",
    environmentDiskValue: "{free} free · {required} needed",
    environmentLocationLabel: "Install location",
    environmentNote: "The browser files stay inside this plugin's own cache, never your shared Camoufox cache.",
    environmentChecksumVerified: "The download is verified against the published sha256.",
    environmentChecksumUnverified: "The download is not checksum-verified because a custom browser URL was set without a sha256.",
    environmentBadgeMissing: "Not installed",
    environmentBadgeReady: "Ready",
    environmentBadgePreparing: "Preparing…",
    environmentBadgeError: "Setup failed",
    environmentBadgeCancelled: "Cancelled",
    environmentProgress: "{percent}% · {received} of {total}",
    environmentPrepare: "Prepare browser",
    environmentCancel: "Cancel",
    environmentRetry: "Retry",
    errorInsufficientDisk: "Not enough free disk space to install the login browser.",
    errorInstallerUnavailable: "The browser runtime is not available in this installation.",
    errorDownloadFailed: "The browser download failed.",
    errorRateLimited: "GitHub rate-limited the download. Set GITHUB_TOKEN or the browser URL override, then retry.",
    errorExtractFailed: "The browser archive could not be unpacked.",
    errorEnvironmentUnknown: "The browser setup failed.",
    errorImpitNetwork:
      "The native network binding (impit) could not be downloaded or repaired automatically. Check your network or proxy, or set CLEAN_LOGIN_IMPIT_REGISTRY, then retry.",
    errorImpitChecksum:
      "The downloaded native network binding (impit) failed its integrity check and was not installed. Retry, or check if a proxy, mirror, or CLEAN_LOGIN_IMPIT_REGISTRY is rewriting downloads.",
    errorImpitInstallFailed:
      "The native network binding (impit) could not be repaired or written to disk. Check directory permissions, retry, or set CLEAN_LOGIN_IMPIT_REGISTRY and reinstall the plugin.",
    errorImpitMissing:
      "The native network binding (impit) is missing from this installation. Reinstall or update the plugin, or retry after setting CLEAN_LOGIN_IMPIT_REGISTRY.",
    errorImpitPlatformUnsupported:
      "The native network binding (impit) has no prebuilt package for this platform/architecture.",
    proxiesTitle: "Proxy IPs",
    proxiesCopy: "Each account signs in and makes requests through the proxy you choose.",
    proxiesEmptyTitle: "No proxy IPs yet",
    proxiesEmptyCopy: "Add a proxy to give providers a clean exit.",
    addProxy: "Add Proxy",
    testTargetLabel: "Test target",
    testTargetGeneric: "Generic (exit check)",
    testTargetNote: "Latency is measured to {target} · {host}",
    testTargetHandshake:
      "only the TLS handshake was measured — this provider did not answer the probe in HTTP",
    connecting: "Connecting…",
    ready: "Local service connected",
    failed: "Local service unavailable",
    retry: "Retry",
    name: "Name",
    type: "Type",
    host: "Host",
    port: "Port",
    username: "Username",
    password: "Password",
    optional: "(optional)",
    addProxyTitle: "Add Proxy IP",
    editProxyTitle: "Edit Proxy IP",
    proxyDialogCopy: "HTTP, HTTPS and SOCKS5 are supported. Passwords are stored locally and never shown again.",
    namePlaceholder: "Singapore · 01",
    hostPlaceholder: "127.0.0.1",
    portPlaceholder: "1080",
    passwordKeepHint: "The password is saved. Leave this blank to keep it.",
    testConnection: "Test connection",
    testing: "Testing…",
    save: "Save",
    saving: "Saving…",
    cancel: "Cancel",
    close: "Close",
    statusUntested: "Never tested",
    statusTesting: "Testing…",
    statusOk: "Available",
    statusError: "Failed",
    never: "Never",
    unknown: "Unknown",
    lastChecked: "Last checked",
    exitIp: "Exit IP",
    colName: "Name",
    colAddress: "Address",
    colRegion: "Region",
    colStatus: "Status",
    colChecked: "Last checked",
    colScore: "Score",
    scoreAction: "Score",
    scoring: "Scoring…",
    scoreFailed: "Score failed",
    scoreBusy: "A score is already in progress.",
    scoreStateLaunching: "Opening the browser…",
    scoreStateMeasuring: "Reading the Trust Score…",
    scoreStateDone: "Score saved.",
    scoreStateError: "Score failed",
    scoreNavigationFailed: "The scoring browser opened, but the page did not finish loading. Complete the check in the open window or try again.",
    scoreStateCancelled: "Scoring cancelled.",
    scoreCancel: "Close window",
    filterRegionLabel: "Region",
    filterAllRegions: "All",
    filterKeywordLabel: "Tags",
    filterAllKeywords: "All",
    filterLatencyLabel: "Latency (ms)",
    filterLatencyMin: "Min",
    filterLatencyMax: "Max",
    filterReset: "Reset",
    filterCount: "Showing {shown} / {total}",
    filterNoMatch: "No proxies match these filters.",
    regionUntested: "Untested",
    test: "Test",
    edit: "Edit",
    delete: "Delete",
    deleteTitle: "Delete proxy IP?",
    deleteCopy: "Remove “{name}” from the proxy list? This cannot be undone.",
    deleteConfirm: "Delete",
    testSuccess: "Connection works · exit {ip} · {region} · {latency} ms",
    testFailure: "Connection failed · {error}",
    nameRequired: "Enter a name.",
    nameInvalid: "The name contains unsupported characters.",
    nameTooLong: "The name is too long.",
    typeInvalid: "Choose HTTP, HTTPS or SOCKS5.",
    hostRequired: "Enter a host.",
    hostInvalid: "Enter a host without spaces or control characters.",
    hostTooLong: "The host is too long.",
    portInvalid: "The port must be between 1 and 65535.",
    usernameInvalid: "The username contains unsupported characters.",
    usernameTooLong: "The username is too long.",
    passwordInvalid: "The password contains unsupported characters.",
    passwordTooLong: "The password is too long.",
    errorInvalidName: "Enter a name.",
    errorInvalidType: "Choose HTTP, HTTPS or SOCKS5.",
    errorInvalidHost: "Enter a valid host.",
    errorInvalidPort: "The port must be between 1 and 65535.",
    errorInvalidUsername: "The username is not valid.",
    errorInvalidPassword: "The password is not valid.",
    errorNameTaken: "A proxy with that name already exists.",
    errorNotFound: "This proxy no longer exists.",
    errorInvalidJson: "The request was not valid JSON.",
    errorTooLarge: "The request was too large.",
    errorUnauthorized: "The local service token is no longer valid. Reload the page.",
    errorForbidden: "The local service refused the request.",
    errorInternal: "The local service could not complete this request.",
    errorAccountNotFound: "This identity no longer exists.",
    errorAccountSignedIn: "This account is still signed in. Sign it out in magpie first.",
    errorAccountAuthUnreadable: "The signed-in accounts could not be read, so nothing was changed.",
    errorAccountInvalid: "This identity reference is not valid.",
    errorAccountRetiredMissing: "This identity no longer exists for the provider.",
    errorAccountMismatch: "The sign-in returned a different account than the chosen identity, so nothing was written.",
    errorNetwork: "The local service could not be reached.",
    errorGeneric: "The request failed.",
    embedDenied: "This page only works inside magpie.",
    testTimeout: "Connection timed out.",
    testRefused: "The proxy refused the connection.",
    testDns: "The proxy host could not be resolved.",
    testReset: "The proxy closed the connection.",
    testProxyAuth: "Proxy authentication failed.",
    testTunnel: "The proxy refused the tunnel.",
    testEndpointHttp: "The test endpoint returned an HTTP error.",
    testEndpointJson: "The test endpoint did not return usable JSON.",
    testTls: "Secure connection to the test endpoint failed.",
    testSocksAuth: "SOCKS5 authentication failed.",
    testSocksRefused: "The SOCKS5 proxy refused the connection.",
    testSocksHost: "The SOCKS5 proxy could not reach the test endpoint.",
    testSocksGeneral: "The SOCKS5 proxy could not connect.",
    testUnknown: "Could not reach the test endpoint through this proxy.",
    accounts: "Accounts",
    accountsTitle: "Accounts",
    accountsCopy: "Every account used with Clean Login, its pinned browser fingerprint, and who.1ms.dog's verdict on that identity.",
    accountsRefresh: "Refresh",
    accountsRefreshing: "Refreshing…",
    accountsRefreshed: "Read {count} accounts.",
    accountsCleared: "The identity was cleared.",
    accountsImport: "Import",
    accountsImportTitle: "Import accounts from Clean Login",
    accountsImportCopy: "Reads the accounts Clean Login already keeps on this machine. Nothing is saved until you confirm; accounts that already exist or cannot be signed in to again are left untouched.",
    accountsImportNew: "New",
    accountsImportExisting: "Already exists",
    accountsImportSkipped: "Skipped",
    accountsImportReloginPlugin: "Plugin sign-in",
    accountsImportReloginNative: "Browser sign-in",
    accountsImportReloginNone: "No sign-in",
    accountsImportConfirm: "Import selected",
    accountsImportCancel: "Cancel",
    accountsImportBusy: "Working…",
    accountsImported: "Imported {count} accounts.",
    accountsImportFailed: "Import failed.",
    accountsImportEmpty: "No accounts were found to import.",
    accountsImportNothing: "Select at least one account.",
    accountSearchLabel: "Search accounts",
    accountSearchPlaceholder: "Search accounts",
    accountSortLabel: "Sort",
    accountSortLastLogin: "Recent login",
    accountProviderFilterLabel: "View by provider",
    accountProviderFilterHint: "Pick a provider to see only its accounts.",
    accountProviderAll: "All providers",
    accountProviderMore: "More providers",
    accountProviderSearchLabel: "Search providers",
    accountProviderSearchPlaceholder: "Search provider name or id...",
    accountProviderNoMatches: "No providers match \"{query}\"",
    accountProviderUnknown: "Unknown provider",
    accountFilterSummaryLabel: "Filters:",
    accountFilterSearchTag: "Search \"{query}\"",
    accountFilterReset: "Clear filters",
    accountSortName: "Account name",
    accountSortProvider: "Provider",
    accountSortGrade: "Check grade",
    accountFilterLabel: "Status",
    accountFilterAll: "All",
    accountFilterSignedIn: "Signed in",
    accountFilterSignedOut: "Signed out",
    accountFilterCount: "Showing {shown} / {total}",
    accountEmpty: "No accounts yet",
    accountEmptyCopy: "Accounts appear here after a sign-in through Clean Login.",
    accountNoMatch: "No accounts match these filters.",
    accountColName: "Account",
    accountColFingerprint: "Fingerprint",
    accountColLastLogin: "Last login",
    accountColCheck: "Identity check",
    accountColStatus: "Status",
    accountColActions: "Actions",
    accountSignedIn: "Signed in",
    accountSignedOut: "Signed out · identity kept",
    accountCheckNone: "Not checked",
    accountChecking: "Checking…",
    accountFingerprintPinned: "Pinned {time}",
    accountFingerprintNone: "No pinned fingerprint",
    accountExitDirect: "Direct",
    accountExitCustom: "Custom exit",
    accountLastLoginAt: "{time} · {exit}",
    accountCheckExposure: "{count} places may expose you",
    accountRelogin: "Sign in again",
    accountReloginTitle: "Reuse this account's kept fingerprint instead of drawing a new one.",
    accountRotate: "Renew fingerprint",
    accountRotateTitle: "Sign this account in again on a new browser fingerprint. Its old profile is deleted; the account and its credential stay.",
    accountCheck: "Check",
    accountDetail: "Details",
    accountClear: "Clear identity",
    accountCheckBusy: "A check is already in progress.",
    gradeLegendLabel: "Verdict",
    gradeA: "Clean · ready to use",
    gradeB: "Usable · some traces",
    gradeC: "Change the exit",
    gradeD: "Do not use this exit",
    gradeDisclaimer: "This is a verdict from the third-party site who.1ms.dog. It is not a provider risk-control conclusion, and it is not a fingerprint score of our own.",
    gradeMeaningA: "Clean: the exit and identity agree, safe to use.",
    gradeMeaningB: "Usable: the site can see a proxy, but nothing contradicts itself.",
    gradeMeaningC: "Change the exit: identity and exit disagree. Try another exit.",
    gradeMeaningD: "Do not use this exit: several contradictions. Change the exit first.",
    accountDetailTitle: "Account",
    accountDetailProvider: "Provider",
    accountDetailKey: "Account key",
    accountDetailFingerprint: "Fingerprint id",
    accountDetailPinnedAt: "Pinned at",
    accountDetailLastLoginExit: "Last login exit",
    accountDetailStatus: "Status",
    accountDetailNote: "Note",
    accountDetailNoteSave: "Save note",
    accountDetailNoteSaving: "Saving…",
    accountDetailNoteHint: "Only the note is stored on this account, up to 200 characters.",
    accountDetailNoteEmpty: "No note yet.",
    accountDetailSaved: "The note was saved.",
    accountDetailNoteTooLong: "The note is too long.",
    accountDetailExitLabel: "Exit address",
    accountDetailExitHint: "Saved as this account's own exit in magpie. It has nothing to do with the exit a check runs through.",
    accountDetailExitSave: "Save exit",
    accountDetailExitSaving: "Saving…",
    accountDetailExitSaved: "Exit saved.",
    accountDetailExitInherit: "Follow provider ({exit})",
    accountDetailExitDirect: "Force direct",
    accountDetailExitCustom: "Custom exit in magpie",
    accountDetailExitUnknownName: "magpie has no user name for this account, so it keeps the provider-level exit.",
    accountDetailExitReadFailed: "Could not read the exit: {message}",
    accountDetailSigninHint: "This account is still signed in. Sign it out in magpie before clearing its identity.",
    accountDetailRetiredHint: "The fingerprint and the account's profile live together: unless you clear the identity, signing in again reuses the same fingerprint.",
    accountDetailHistoryTitle: "Check history",
    accountDetailHistoryEmpty: "Not checked yet. A check opens who.1ms.dog with this identity.",
    accountDetailHistoryLine: "{grade} · {time} · {exit} · {exposure} exposures",
    accountDetailDismiss: "Close",
    accountHosting: "Renew hosting",
    accountHostingTitle: "Renew this account in the background with the same fingerprint and the same exit it signed in with. Off by default.",
    accountHostingOff: "Renew hosting: off",
    accountHostingWatching: "Renew hosting: on",
    accountHostingRunning: "Renew hosting: renewing…",
    accountHostingPaused: "Renew hosting: paused",
    accountHostingDialogTitle: "Renew hosting",
    accountHostingDialogCopy: "Once enabled, Clean Login takes over this account's renewal: shortly before the credential expires it signs in again in the background, using the browser fingerprint pinned at this account's own sign-in and the same exit, then writes the new credential back to magpie. No window opens. Off by default, and only for this one account.",
    accountHostingStateLabel: "Hosting",
    accountHostingNextLabel: "Next attempt",
    accountHostingNextNone: "The credential is still valid; it will be renewed shortly before it expires",
    accountHostingNextOff: "Hosting is off, so nothing is scheduled",
    hostingAlertText: "Hosted renewal switched itself off for {count} account(s) and needs a look",
    hostingAlertOpen: "Review",
    hostingAlertDismiss: "Dismiss",
    accountHostingNextAt: "{time}",
    accountHostingLastLabel: "Last renewal",
    accountHostingLastNone: "No renewal yet",
    accountHostingLastOk: "{time} · succeeded",
    accountHostingLastFailed: "{time} · failed",
    accountHostingLastCancelled: "{time} · cancelled",
    accountHostingExitLabel: "Exit used",
    accountHostingFingerprintLabel: "Fingerprint used",
    accountHostingExpiresLabel: "Credential expires",
    accountHostingExpiresUnknown: "Expiry not readable",
    accountHostingEnable: "Enable hosting",
    accountHostingDisable: "Disable hosting",
    accountHostingRun: "Renew now",
    accountHostingCancel: "Stop renewal",
    accountHostingDismiss: "Close",
    accountHostingBusy: "A sign-in or renewal is already in progress.",
    accountHostingIneligible: "This account cannot enable hosting right now.",
    accountHostingEnabledNotice: "Renew hosting is now on for this account.",
    accountHostingDisabledNotice: "Renew hosting is now off for this account.",
    accountHostingRunNotice: "A background renewal has started.",
    accountHostingPausedNotice: "The renewal needs you, so hosting switched itself off: {reason}",
    accountHostingGuardNote: "Only one renewal runs at a time, and never alongside a sign-in or an identity check you started. Attempts are at least 30 minutes apart, with no daily cap, because a short-lived credential legitimately needs many renewals a day. While the credential is still valid a failure only retries with backoff; hosting switches itself off when it needs you personally, or when it keeps failing after the expiry has passed -- enabling it again is your click.",
    accountHostingHistoryTitle: "Renewal history",
    accountHostingHistoryEmpty: "No renewals yet.",
    accountHostingHistoryLine: "{time} · {outcome}",
    accountHostingOutcomeOk: "succeeded",
    accountHostingOutcomeError: "failed",
    accountHostingOutcomeCancelled: "cancelled",
    accountHostingReasonNotSignedIn: "This account is signed out. Sign in through magpie first.",
    accountHostingReasonNotRenewable: "This is an API-key credential; there is no token to renew.",
    accountHostingReasonNoExpiry: "This credential has no expiry, so there is nothing to host.",
    accountHostingReasonIdentityMissing: "This account has no pinned fingerprint. Sign in through Clean Login once first.",
    accountHostingReasonExitUnknown: "The exit this account signed in with was never recorded. Sign in again once.",
    accountHostingReasonExitMissing: "The exit this account signed in with is no longer in the proxy list.",
    accountHostingReasonNotHostable: "This provider's sign-in needs an answer from you (a captcha, a device code or a one-time code), so it cannot finish in the background.",
    accountHostingReasonCallbackTimeout: "The background renewal never saw the sign-in finish. Sign in yourself once.",
    accountHostingReasonIdentityMismatch: "The renewal came back as a different account than the one this fingerprint is pinned to, so nothing was written back.",
    accountHostingReasonAccountNotFound: "No record of this account was found.",
    accountHostingReasonNoBrowserMethod: "This provider has no sign-in method that can finish in a browser.",
    accountHostingReasonMethodNotFound: "This provider's sign-in methods changed. Sign in again once.",
    accountHostingReasonUnavailable: "The sign-in controller is unavailable right now.",
    accountHostingReasonFailed: "The renewal failed: {message}",
    accountCheckFailedExit: "Exit: {exit}",
    accountCheckTitle: "Identity check",
    accountCheckCopy: "Opens who.1ms.dog with this account's own browser fingerprint and reads back the site's verdict.",
    accountCheckProxyLabel: "Proxy IP",
    accountCheckProxyDirect: "No proxy (direct)",
    accountCheckProxyHint: "The exit used at sign-in is not recorded; this check uses the exit you select here.",
    accountCheckTargetLabel: "Target site",
    accountCheckEtaLabel: "Expected time",
    accountCheckEtaValue: "As reported by the site",
    accountCheckExitLabel: "Exit",
    accountCheckTimeLabel: "Time",
    accountCheckGradeLabel: "Grade",
    accountCheckIdentityLabel: "Identity used",
    accountCheckNote: "The site cannot be embedded. Clean Login opens an isolated window, reads the verdict, then closes it.",
    accountCheckStart: "Start check",
    accountCheckRunningOpening: "Opening the isolated browser…",
    accountCheckRunningReading: "Reading the site's verdict…",
    accountCheckElapsed: "{seconds}s",
    accountCheckCancel: "Cancel check",
    accountCheckCancelled: "The check was cancelled. No verdict was produced.",
    accountCheckSummary: "who.1ms.dog verdict · exit {exit} · {time}",
    accountCheckNoExposure: "The site flagged no contradictions",
    accountCheckResultNote: "The verdict is stored on this account only; it is not sent anywhere else.",
    accountCheckAgain: "Check again",
    accountCheckReexit: "Check with another exit",
    accountCheckDetails: "Details",
    accountCheckFailedTitle: "The check did not finish",
    accountCheckFailedDetail: "{reason} (exit: {exit})",
    accountCheckFailedNoVerdict: "This check did not finish, so no new verdict was produced.",
    accountCheckFailedKeepPrevious: "The previous verdict is still {grade} · {time} ({exit}); nothing changed.",
    accountCheckFailedNoPrevious: "This account has no verdict record yet.",
    accountCheckRetry: "Retry",
    accountCheckChangeExit: "Choose another exit",
    accountCheckDismiss: "Close",
    checkErrorBrowserMissing: "The isolated browser is missing. Prepare the login browser first.",
    checkErrorExecutableMissing: "The browser executable is missing. Re-prepare the login browser.",
    checkErrorIdentityMissing: "This account has no pinned fingerprint yet, so the check could not start.",
    checkErrorLaunchFailed: "The isolated browser did not start. The install directory may be in use or a file may be missing.",
    checkErrorLaunchTimeout: "The isolated browser took too long to start.",
    checkErrorPageTimeout: "who.1ms.dog did not return a verdict in time. The site may be slow or the exit may have swallowed the request.",
    checkErrorVerdictMissing: "who.1ms.dog did not return a verdict this time.",
    checkErrorCancelled: "The check was cancelled, so it produced no verdict.",
    checkErrorProxyNotFound: "The selected proxy no longer exists. Choose another exit.",
    checkErrorAccountNotFound: "This account no longer exists. Refresh the list.",
    checkErrorCheckBusy: "A check is already in progress. Wait for it to finish.",
    checkErrorInternal: "The local service could not complete this check.",
    checkErrorUnknown: "The check stopped before it produced a verdict.",
    errorInvalidNote: "The note is not valid.",
    toastNoteSaved: "The note was saved.",
    toastExitSaved: "Exit saved",
    toastCheckDone: "Check finished · grade {grade}.",
    toastCheckCancelled: "The check was cancelled.",
    toastRefreshed: "Accounts refreshed.",
    assets: "Assets",
    assetsTitle: "Assets",
    assetsCopy: "Mailboxes, phone numbers and IDs registered on this machine.",
    assetTotal: "{count} registered",
    assetAdd: "Register asset",
    assetSearchLabel: "Search assets",
    assetSearchPlaceholder: "Account or note",
    assetFilterLabel: "Type",
    assetFilterAll: "All types",
    assetTypeGoogleMail: "Google Mail",
    assetTypeMicrosoftMail: "Microsoft Mail",
    assetTypeCnPhone: "CN phone number",
    assetTypeAppleId: "Apple ID",
    assetColType: "Type",
    assetColAccount: "Account",
    assetColNote: "Note",
    assetColCreated: "Registered",
    assetColActions: "Actions",
    assetEmpty: "No assets yet",
    assetEmptyCopy: "Register a mailbox, phone number or ID to keep it here.",
    assetNoMatch: "No asset matches this search.",
    assetEdit: "Edit",
    assetDelete: "Delete",
    assetDialogTitle: "Register asset",
    assetDialogEditTitle: "Edit asset",
    assetDialogCopy: "Pick a type, then give the account. Notes are optional.",
    assetTypeLabel: "Type",
    assetAccountLabel: "Account",
    assetAccountPlaceholder: "name@mail.com or 13800138000",
    assetNoteLabel: "Note",
    assetNoteHint: "Up to 200 characters.",
    assetSave: "Save",
    assetSaving: "Saving…",
    assetCancel: "Cancel",
    assetDeleteTitle: "Delete asset?",
    assetDeleteCopy: "Delete {account}? This cannot be undone.",
    assetDeleteConfirm: "Delete",
    errorInvalidAssetType: "Choose a valid asset type.",
    errorAssetAccountRequired: "Enter the account.",
    errorInvalidAssetAccount: "This account does not match the chosen type.",
    errorInvalidAssetNote: "The note must be 200 characters or fewer.",
    errorInvalidAssetBody: "The request was incomplete.",
    errorAssetNotFound: "This asset no longer exists. Refresh the list.",
    toastAssetSaved: "Asset saved.",
    toastAssetDeleted: "Asset deleted.",
    assetLoadFailed: "Could not load assets.",
    providersCategoryLabel: "Category",
    providersCatAll: "All",
    providersCatSignable: "Signable",
    providersCatHasAccounts: "Has accounts",
    providersCatCatalog: "Catalog",
    providersRefresh: "Refresh",
    providersRefreshed: "Providers refreshed.",
    providerAccountsCount: "{count} accounts",
    providerViewAccounts: "View accounts ({count})",
    proxiesTestAll: "Test all",
    proxiesTestingAll: "Testing {done}/{total}…",
    proxiesTestCancel: "Cancel tests",
    proxiesTestAllDone: "Tested {total} proxies.",
    proxiesBulkOpen: "Bulk import",
    filterSearchLabel: "Search",
    filterSearchPlaceholder: "Name, host or exit IP",
    filterStatusLabel: "Status",
    filterStatusAll: "All",
    filterStatusOk: "Available",
    filterStatusError: "Failed",
    filterStatusUntested: "Untested",
    filterUsageLabel: "Usage",
    filterUsageAll: "All",
    filterUsageUsed: "In use",
    filterUsageUnused: "Unused",
    proxySortLabel: "Sort",
    proxySortDefault: "Default",
    proxySortLatency: "Latency",
    proxySortScore: "Trust score",
    proxySortUsage: "In use",
    proxySortName: "Name",
    proxyUsageCount: "{count} used",
    proxyUsageUnused: "Unused",
    proxyClearPassword: "Clear saved password",
    proxyBulkTitle: "Bulk import proxies",
    proxyBulkCopy: "Paste one proxy per line (URL, host:port, host:port:user:pass, or Name|URL).",
    proxyBulkTypeLabel: "Default type",
    proxyBulkPrefixLabel: "Name prefix",
    proxyBulkPrefixPlaceholder: "Optional prefix (e.g. SG)",
    proxyBulkInputLabel: "Proxy list",
    proxyBulkPlaceholder: "127.0.0.1:7890\\nSG|10.0.0.2:1080:user:pass",
    proxyBulkSubmit: "Import",
    proxyBulkSubmitting: "Importing…",
    proxyBulkSummary: "Parsed: {ready} ready · {duplicates} duplicate · {invalid} invalid (limit {limit})",
    proxyBulkSummaryTruncated: "Parsed: {ready} ready · {duplicates} duplicate · {invalid} invalid ({truncated} over limit {limit})",
    proxyBulkEmpty: "Enter at least one valid proxy line.",
    proxyBulkDone: "Imported {created} proxies ({skipped} duplicate, {errors} failed).",
    proxyBulkErrorTooLarge: "Bulk input exceeds 100 KB.",
    accountFilterHostingPaused: "Renewal paused",
    accountFilterExpiringSoon: "Expiring soon",
    accountExpiryExpired: "Expired",
    accountExpirySoon: "{hours}h left",
    accountExpiryDays: "{days}d left",
    accountDetailEmail: "Email",
    accountDetailMethod: "Sign-in method",
    accountDetailExpiresAt: "Token expires",
    signInEgressWarning: "Warning: {detail}",
    accountBrowserOpen: "Open browser",
    accountBrowserClose: "Close browser",
    accountBrowserOpening: "Opening…",
    accountBrowserClosing: "Closing…",
    accountBrowserOpenTitle: "Open this account's fingerprint browser with its current exit.",
    accountBrowserCloseTitle: "Close this account's open fingerprint browser.",
    accountBrowserNoFingerprintTitle: "This account has no pinned fingerprint yet. Sign in through Clean Login once first.",
    accountBrowserStatusOpen: "Browser open · {exit}",
    accountBrowserClosed: "Fingerprint browser: closed",
    accountBrowserExitChanged: "Exit changed; close and reopen the browser to apply.",
    toastBrowserOpened: "Fingerprint browser opened.",
    toastBrowserClosed: "Fingerprint browser closed.",
    browserErrorIdentityMissing: "This account has no pinned fingerprint yet. Sign in through Clean Login once first.",
    browserErrorExecutableMissing: "The isolated browser is not prepared yet. Prepare the login browser first.",
    browserErrorAlreadyOpen: "This account's fingerprint browser is already open.",
    errorAccountBrowserOpen: "Close this account's fingerprint browser before continuing.",
    browserErrorSignInRunning: "A sign-in flow is currently running for this account. Finish or cancel it first.",
    browserErrorRenewalRunning: "Hosted renewal is currently running for this account. Wait for it to finish.",
    browserErrorProvidersInvalid: "magpie's providers.json is invalid, so this account's exit could not be resolved.",
    browserErrorProvidersUnreadable: "Could not read magpie's providers.json to resolve this account's exit.",
    browserErrorInvalidExitUrl: "This account's configured exit URL is invalid. Fix the exit in account details first.",
    browserErrorExitMissing: "This account's configured exit is no longer in the proxy list. Choose another exit in account details.",
    browserErrorExitUnknown: "Could not determine which exit this account should use. Check its exit setting in account details.",
    browserErrorLaunchFailed: "The fingerprint browser failed to start. The browser directory may be busy or damaged.",
    browserErrorLaunchTimeout: "The fingerprint browser took too long to start.",
    browserErrorInvalidUrl: "The requested page address is not allowed.",
  },
  "zh-Hans": {
    title: "干净登录",
    subtitle: "管理代理 IP 与供应商登录。",
    guide: "使用说明",
    guideTitle: "使用说明",
    guideCopy: "第一次用？下面十一节带你从空页面走到一个账号干净地登进 magpie。",
    providers: "供应商",
    proxies: "代理 IP",
    providersTitle: "供应商",
    providersCopy: "受支持的供应商及其当前的登录就绪状态。",
    providersEmptyTitle: "还没有供应商",
    providersEmptyCopy: "本地服务就绪后，支持的供应商会显示在这里。",
    providersSearchLabel: "搜索",
    providersSearchPlaceholder: "名称、ID 或插件",
    providersSearchCount: "已筛选 {shown} / 共 {total}",
    providersNoMatchTitle: "没有匹配的供应商",
    providersNoMatchCopy: "试试更短的关键词、供应商 ID，或提供该登录方式的插件名。",
    providersMoreTitle: "其他订阅类供应商",
    providersMoreHint: "其余订阅类供应商都在这里：magpie 自带的，以及为 magpie 编写、对照过内置登录的插件。",
    providersSourceMagpie: "名单来自 magpie",
    providersSourceLocal: "未取得 magpie 名单 · 使用本地名单",
    providersDiff: "两边都有 {both} · 仅本地 {localOnly} · 仅 magpie {magpieOnly}",
    providersDiffNone: "本地名单与 magpie 一致。",
    providersDiffUnavailable: "无法读取 magpie 的供应商名单，因此无法显示差异。",
    providerMethodsHeading: "已安装插件中找到的登录方式",
    providerMethodBrowserTag: "浏览器",
    providerMethodDeviceTag: "设备码",
    providerMethodFormTag: "需要填表",
    providerMethodLocalTag: "本地登录态",
    providerMethodKeyTag: "密钥",
    providerMethodSecretTag: "粘贴密钥",
    providerMethodPendingTag: "方式待确认",
    providerMethodUnknownTag: "方式待确认",
    providerMethodNote: "登录方式在开始登录时才会确认，以实际打开的页面为准。",
    providerSourceLineHeading: "名单来源",
    providerSourceLocal: "本地注册表",
    providerSourceMagpie: "magpie 名单",
    providerSourcePlugins: "已安装插件",
    providerSourceMarket: "magpie 市场",
    providerPluginsFound: "已安装供应商条目 {count} 个 · {browser} 个需要浏览器",
    providerPluginsScanning: "正在扫描已安装插件…",
    providerPluginsUnavailable: "无法扫描已安装插件",
    providerPluginsFailed: "已安装插件扫描失败：{error}",
    providerPluginsScanTimedOut: "已安装插件扫描仍在进行。刷新页面以查看结果。",
    addAccount: "添加账号",
    installPlugin: "安装插件",
    installingPlugin: "安装中…",
    installPluginFailed: "安装失败",
    installPluginTimeout: "安装未在预期时间内完成。可以再试一次，或把问题报告给我们。",
    providerOriginPlugin: "第三方插件",
    providerOriginMagpie: "magpie 自带",
    providerOriginCatalog: "未安装",
    reportIssue: "报告问题",
    reportTitle: "报告问题",
    reportCopy: "正文已经帮你写好了。点一下就会用系统默认浏览器打开 GitHub 的新建 issue 页面，标题和正文都填好，你只要再点 Create 就发出去了。",
    reportNoteLabel: "补充说明（可选）",
    reportNoteHint: "写下你看到的现象、点过的按钮、实际结果。留空也能直接发。",
    reportDraftLabel: "将要提交的内容",
    reportDraftHint: "内容不含账号、cookie、令牌或代理凭据。",
    reportOpen: "在浏览器中打开",
    reportCopyBody: "复制正文",
    reportCancel: "取消",
    reportPreparing: "正在准备正文…",
    reportOpened: "已在浏览器中打开，标题和正文都填好了，点一下 Create 就发出去了。",
    reportCopied: "正文已复制。",
    reportCopyFailed: "复制被拦住了，请手动选中上面的正文再复制。",
    reportBuildFailed: "没能生成报告正文。",
    signInTitle: "添加账号",
    signInCopy: "这会打开一个隔离浏览器窗口。请在窗口里完成登录，干净登录会把生成的凭据写入 magpie。",
    signInProxyLabel: "代理 IP",
    signInProxyDirect: "不使用代理（直连）",
    signInMethodLabel: "登录方式",
    signInMethodHint: "该供应商提供了多个登录方式，请选择你要用的那一个；选错会登录到错误的站点。",
    signInInputChoose: "请选择…",
    signInInputHint: "这个登录方式在开始前需要填写下面这些信息。",
    signInStart: "开始登录",
    signInStarting: "正在开始…",
    signInOpened: "已在隔离浏览器窗口打开登录页，请在那个窗口里完成登录。",
    signInNavigationWarning: "浏览器已打开，但页面未在限定时间内加载完成。你仍可以在已打开的窗口里手动完成登录。",
    signInCancel: "取消登录",
    signInClose: "关闭",
    signInStateAuthorizing: "正在获取登录地址…",
    signInStateWaiting: "等待你在浏览器窗口中完成登录…",
    signInStateWaitingCode: "等待输入验证码…",
    signInStateFinishing: "正在把凭据写入 magpie…",
    signInStateDone: "已完成",
    signInStateError: "失败",
    signInStateCancelled: "已取消",
    signInCodePrompt: "验证码已发出，请在下方填写收到的验证码以完成登录。",
    signInCodeLabel: "验证码",
    signInCodeSubmit: "提交验证码",
    signInNativePaste: "页面无法自己回到 magpie。请把它最后停留的地址粘贴到下方以完成登录。",
    signInNativePasteLabel: "页面地址",
    signInNativeCode: "请在页面上确认这个代码",
    signInCodeSubmitting: "正在提交…",
    signInAccountKey: "账号键",
    signInAccountLabel: "沿用已有身份继续登录",
    signInAccountHint: "该身份保留自己的浏览器指纹。沿用时会重用该指纹，而不是重新生成。",
    signInRotateHint: "将为这个身份生成新的浏览器指纹，并删除它旧的配置目录。账号与凭据本身不变。",
    signInAccountNew: "新账号（新的指纹）",
    signInDone: "登录完成，凭据已写入 magpie。",
    signInDoneRotated: "登录完成，已换用新的指纹，凭据已写入 magpie。",
    signInDoneKeptPin: "登录完成。该账号已有保留的指纹，因此沿用了旧指纹，本次新生成的指纹被丢弃。要真正更换，请在账号行点「更换指纹」。",
    signInCancelled: "登录已取消。",
    signInBusy: "已有登录正在进行。",
    identitiesLastSignedIn: "上次登录于 {time}",
    identitiesClearTitle: "清除这个身份？",
    identitiesClearCopy: "“{name}”保留的浏览器指纹与配置目录会被删除。该账号下次登录时会生成新的指纹。",
    identitiesClearConfirm: "清除身份",
    environmentTitle: "登录浏览器设置",
    environmentCopy: "干净登录需要一次性准备一个隔离浏览器，登录页面不会出现在日常浏览器中。只有点击“准备”后才会开始下载。",
    environmentSizeLabel: "下载大小",
    environmentSizeValue: "下载 {size} · 磁盘占用约 {extracted}",
    environmentDiskLabel: "可用磁盘空间",
    environmentDiskValue: "可用 {free} · 需要 {required}",
    environmentLocationLabel: "安装位置",
    environmentNote: "浏览器文件保存在本插件自己的缓存中，不会写入你共享的 Camoufox 缓存。",
    environmentChecksumVerified: "下载已按公布的 sha256 校验。",
    environmentChecksumUnverified: "已覆盖浏览器 URL 且未提供 sha256，因此下载未做校验。",
    environmentBadgeMissing: "未安装",
    environmentBadgeReady: "已就绪",
    environmentBadgePreparing: "正在准备…",
    environmentBadgeError: "设置失败",
    environmentBadgeCancelled: "已取消",
    environmentProgress: "{percent}% · {received} / {total}",
    environmentPrepare: "准备浏览器",
    environmentCancel: "取消",
    environmentRetry: "重试",
    errorInsufficientDisk: "磁盘可用空间不足，无法安装登录浏览器。",
    errorInstallerUnavailable: "此安装中缺少浏览器运行时。",
    errorDownloadFailed: "浏览器下载失败。",
    errorRateLimited: "GitHub 对下载进行了限流。请设置 GITHUB_TOKEN 或浏览器 URL 覆盖后重试。",
    errorExtractFailed: "无法解压浏览器压缩包。",
    errorEnvironmentUnknown: "浏览器设置失败。",
    errorImpitNetwork:
      "原生网络绑定（impit）自动下载或修复失败。请检查网络连接或代理，或设置 CLEAN_LOGIN_IMPIT_REGISTRY 后重试。",
    errorImpitChecksum:
      "下载的原生网络绑定（impit）未通过完整性校验，未予安装。请重试，或检查代理、镜像源或 CLEAN_LOGIN_IMPIT_REGISTRY 是否改写了下载内容。",
    errorImpitInstallFailed:
      "原生网络绑定（impit）无法自动修复或写入磁盘。请检查目录权限后重试，或设置 CLEAN_LOGIN_IMPIT_REGISTRY 并重新安装插件。",
    errorImpitMissing:
      "此安装中缺少原生网络绑定（impit）。请重新安装或更新插件，或设置 CLEAN_LOGIN_IMPIT_REGISTRY 后重试。",
    errorImpitPlatformUnsupported:
      "原生网络绑定（impit）暂不提供当前系统平台或架构的预编译包。",
    proxiesTitle: "代理 IP",
    proxiesCopy: "账号通过你选择的代理完成登录和后续请求。",
    proxiesEmptyTitle: "还没有代理 IP",
    proxiesEmptyCopy: "添加代理，为供应商提供干净的出口。",
    addProxy: "添加代理",
    testTargetLabel: "测速目标",
    testTargetGeneric: "通用（出口检测）",
    testTargetNote: "延迟测到 {target} · {host}",
    testTargetHandshake: "只测到 TLS 握手——该供应商没有用 HTTP 回应探测",
    connecting: "正在连接…",
    ready: "本地服务已连接",
    failed: "本地服务不可用",
    retry: "重试",
    name: "名称",
    type: "类型",
    host: "地址",
    port: "端口",
    username: "用户名",
    password: "密码",
    optional: "（可选）",
    addProxyTitle: "添加代理 IP",
    editProxyTitle: "编辑代理 IP",
    proxyDialogCopy: "支持 HTTP、HTTPS 和 SOCKS5。密码只保存在本机，之后不会再显示。",
    namePlaceholder: "新加坡 · 01",
    hostPlaceholder: "127.0.0.1",
    portPlaceholder: "1080",
    passwordKeepHint: "已保存密码。留空表示保持不变。",
    testConnection: "测试连接",
    testing: "正在测试…",
    save: "保存",
    saving: "正在保存…",
    cancel: "取消",
    close: "关闭",
    statusUntested: "未检测",
    statusTesting: "正在测试…",
    statusOk: "可用",
    statusError: "失败",
    never: "从未",
    unknown: "未知",
    lastChecked: "上次检测",
    exitIp: "出口 IP",
    colName: "名称",
    colAddress: "地址",
    colRegion: "地区",
    colStatus: "状态",
    colChecked: "上次检测",
    colScore: "评分",
    scoreAction: "评分",
    scoring: "评分中…",
    scoreFailed: "评分失败",
    scoreBusy: "已在评分中。",
    scoreStateLaunching: "正在打开浏览器…",
    scoreStateMeasuring: "正在读取 Trust Score…",
    scoreStateDone: "评分已保存。",
    scoreStateError: "评分失败",
    scoreNavigationFailed: "评分浏览器已打开，但页面未在限定时间内加载完成。可在已打开的窗口中完成检测，或稍后重试。",
    scoreStateCancelled: "评分已取消。",
    scoreCancel: "关闭窗口",
    filterRegionLabel: "地区",
    filterAllRegions: "全部",
    filterKeywordLabel: "关键字",
    filterAllKeywords: "全部",
    filterLatencyLabel: "延迟（毫秒）",
    filterLatencyMin: "最小",
    filterLatencyMax: "最大",
    filterReset: "重置",
    filterCount: "已筛选 {shown} / 共 {total}",
    filterNoMatch: "没有符合筛选条件的代理。",
    regionUntested: "未测试",
    test: "测试",
    edit: "编辑",
    delete: "删除",
    deleteTitle: "删除代理 IP？",
    deleteCopy: "“{name}”将从代理列表中移除，此操作无法撤销。",
    deleteConfirm: "删除",
    testSuccess: "连接正常 · 出口 {ip} · {region} · {latency} ms",
    testFailure: "连接失败 · {error}",
    nameRequired: "请输入名称。",
    nameInvalid: "名称包含不支持的字符。",
    nameTooLong: "名称过长。",
    typeInvalid: "请选择 HTTP、HTTPS 或 SOCKS5。",
    hostRequired: "请输入地址。",
    hostInvalid: "地址不能包含空格或控制字符。",
    hostTooLong: "地址过长。",
    portInvalid: "端口应在 1 到 65535 之间。",
    usernameInvalid: "用户名包含不支持的字符。",
    usernameTooLong: "用户名过长。",
    passwordInvalid: "密码包含不支持的字符。",
    passwordTooLong: "密码过长。",
    errorInvalidName: "请输入名称。",
    errorInvalidType: "请选择 HTTP、HTTPS 或 SOCKS5。",
    errorInvalidHost: "请输入有效的地址。",
    errorInvalidPort: "端口应在 1 到 65535 之间。",
    errorInvalidUsername: "用户名无效。",
    errorInvalidPassword: "密码无效。",
    errorNameTaken: "已存在同名的代理。",
    errorNotFound: "这个代理已不存在。",
    errorInvalidJson: "请求不是有效的 JSON。",
    errorTooLarge: "请求内容过大。",
    errorUnauthorized: "本地服务令牌已失效，请重新加载页面。",
    errorForbidden: "本地服务拒绝了请求。",
    errorInternal: "本地服务无法完成这个请求。",
    errorAccountNotFound: "这个身份已不存在。",
    errorAccountSignedIn: "该账号仍处于登录状态，请先在 magpie 中登出。",
    errorAccountAuthUnreadable: "无法读取已登录的账号，因此没有做任何更改。",
    errorAccountInvalid: "身份引用无效。",
    errorAccountRetiredMissing: "该供应商下已没有这个身份。",
    errorAccountMismatch: "登录返回的账号与所选身份不一致，因此没有写入任何凭据。",
    errorNetwork: "无法连接本地服务。",
    errorGeneric: "请求失败。",
    embedDenied: "此页面只能在 magpie 内运行。",
    testTimeout: "连接超时。",
    testRefused: "代理拒绝了连接。",
    testDns: "无法解析代理地址。",
    testReset: "代理关闭了连接。",
    testProxyAuth: "代理认证失败。",
    testTunnel: "代理拒绝了隧道连接。",
    testEndpointHttp: "检测地址返回了 HTTP 错误。",
    testEndpointJson: "检测地址没有返回可用的 JSON。",
    testTls: "无法与检测地址建立安全连接。",
    testSocksAuth: "SOCKS5 认证失败。",
    testSocksRefused: "SOCKS5 代理拒绝了连接。",
    testSocksHost: "SOCKS5 代理无法访问检测地址。",
    testSocksGeneral: "SOCKS5 代理无法连接。",
    testUnknown: "无法通过这个代理访问检测地址。",
    accounts: "账号",
    accountsTitle: "账号",
    accountsCopy: "通过干净登录登录过的每个账号、它锁定的浏览器指纹，以及 who.1ms.dog 对这个身份的判定。",
    accountsRefresh: "刷新",
    accountsRefreshing: "刷新中…",
    accountsRefreshed: "已读取 {count} 个账号。",
    accountsCleared: "身份已清除。",
    accountsImport: "导入",
    accountsImportTitle: "从干净登录导入账号",
    accountsImportCopy: "读取干净登录已保存在本机的账号。确认前不会写入任何内容；已存在或无法再次登录的账号会保持原样。",
    accountsImportNew: "新账号",
    accountsImportExisting: "已存在",
    accountsImportSkipped: "已跳过",
    accountsImportReloginPlugin: "插件登录",
    accountsImportReloginNative: "浏览器登录",
    accountsImportReloginNone: "无需登录",
    accountsImportConfirm: "导入所选",
    accountsImportCancel: "取消",
    accountsImportBusy: "处理中…",
    accountsImported: "已导入 {count} 个账号。",
    accountsImportFailed: "导入失败。",
    accountsImportEmpty: "没有找到可导入的账号。",
    accountsImportNothing: "请至少选择一个账号。",
    accountSearchLabel: "搜索账号",
    accountSearchPlaceholder: "搜索账号",
    accountSortLabel: "排序",
    accountSortLastLogin: "最近登录",
    accountProviderFilterLabel: "按供应商查看",
    accountProviderFilterHint: "选一个供应商，只看它的账号。",
    accountProviderAll: "全部供应商",
    accountProviderMore: "更多供应商",
    accountProviderSearchLabel: "搜索供应商",
    accountProviderSearchPlaceholder: "搜索供应商名称或标识...",
    accountProviderNoMatches: "未找到与 \"{query}\" 匹配的供应商",
    accountProviderUnknown: "未知供应商",
    accountFilterSummaryLabel: "当前筛选：",
    accountFilterSearchTag: "搜索「{query}」",
    accountFilterReset: "清除筛选",
    accountSortName: "账号名",
    accountSortProvider: "供应商",
    accountSortGrade: "检测评级",
    accountFilterLabel: "状态",
    accountFilterAll: "全部",
    accountFilterSignedIn: "已登录",
    accountFilterSignedOut: "已登出",
    accountFilterCount: "显示 {shown} / 共 {total}",
    accountEmpty: "还没有账号",
    accountEmptyCopy: "通过干净登录登录之后，账号会显示在这里。",
    accountNoMatch: "没有符合筛选条件的账号。",
    accountColName: "账号",
    accountColFingerprint: "指纹",
    accountColLastLogin: "上次登录",
    accountColCheck: "身份检测",
    accountColStatus: "状态",
    accountColActions: "操作",
    accountSignedIn: "已登录",
    accountSignedOut: "已登出 · 保留身份",
    accountCheckNone: "未检测",
    accountChecking: "检测中…",
    accountFingerprintPinned: "固定于 {time}",
    accountFingerprintNone: "没有固定指纹",
    accountExitDirect: "直连",
    accountExitCustom: "自定义出口",
    accountLastLoginAt: "{time} · {exit}",
    accountCheckExposure: "{count} 处可能暴露你",
    accountRelogin: "重新登录",
    accountReloginTitle: "沿用这个账号保留的指纹重新登录，不会生成新的身份。",
    accountRotate: "更换指纹",
    accountRotateTitle: "让这个账号以新的浏览器指纹重新登录。旧配置目录会被删除，账号与凭据保持不变。",
    accountCheck: "检测",
    accountDetail: "详情",
    accountClear: "清除身份",
    accountCheckBusy: "已有检测在进行。",
    gradeLegendLabel: "判定",
    gradeA: "干净 · 可以用",
    gradeB: "可用 · 有痕迹",
    gradeC: "建议换出口",
    gradeD: "不要用这个出口",
    gradeDisclaimer: "这是第三方站点 who.1ms.dog 的判定，不等于供应商风控结论，也不是我们自建的指纹评分。",
    gradeMeaningA: "干净：出口和身份对得上，可以拿去用。",
    gradeMeaningB: "可用：站点看得出你走了一条代理，但没有自相矛盾。",
    gradeMeaningC: "建议换出口：身份和出口对不上，换一个出口再测。",
    gradeMeaningD: "不要用这个出口：多处矛盾，先换成别的出口。",
    accountDetailTitle: "账号",
    accountDetailProvider: "供应商",
    accountDetailKey: "账号键",
    accountDetailFingerprint: "指纹 id",
    accountDetailPinnedAt: "固定时间",
    accountDetailLastLoginExit: "上次登录出口",
    accountDetailStatus: "状态",
    accountDetailNote: "备注",
    accountDetailNoteSave: "保存备注",
    accountDetailNoteSaving: "保存中…",
    accountDetailNoteHint: "备注只保存在这个账号上，最多 200 个字符。",
    accountDetailNoteEmpty: "还没有备注。",
    accountDetailSaved: "备注已保存。",
    accountDetailNoteTooLong: "备注过长。",
    accountDetailExitLabel: "出口地址",
    accountDetailExitHint: "保存到 magpie 的按账号出口，只影响这个账号；与检测时选的出口无关。",
    accountDetailExitSave: "保存出口",
    accountDetailExitSaving: "保存中…",
    accountDetailExitSaved: "出口已保存。",
    accountDetailExitInherit: "跟随供应商（{exit}）",
    accountDetailExitDirect: "强制直连",
    accountDetailExitCustom: "magpie 里的自定义出口",
    accountDetailExitUnknownName: "这个账号没有 magpie 能识别的用户名，无法单独指定出口，将继续沿用供应商级出口。",
    accountDetailExitReadFailed: "读取出口失败：{message}",
    accountDetailSigninHint: "该账号仍在登录状态。先在 magpie 中登出，这里才能清除它的身份。",
    accountDetailRetiredHint: "指纹与该账号的配置目录同生共死：只要不「清除身份」，再次登录会重用同一个指纹。",
    accountDetailHistoryTitle: "检测历史",
    accountDetailHistoryEmpty: "还没有检测过。检测会用这个身份打开 who.1ms.dog。",
    accountDetailHistoryLine: "{grade} · {time} · {exit} · {exposure} 处暴露",
    accountDetailDismiss: "关闭",
    accountHosting: "托管续期",
    accountHostingTitle: "用这个账号登录时的同一套指纹和同一条出口，在后台静默续期。默认关闭。",
    accountHostingOff: "续期托管：关闭",
    accountHostingWatching: "续期托管：已开通",
    accountHostingRunning: "续期托管：续期中…",
    accountHostingPaused: "续期托管：已暂停",
    accountHostingDialogTitle: "续期托管",
    accountHostingDialogCopy: "开通后，这个账号的续期交给干净登录接管：在凭据到期前，用它登录时固化的同一套浏览器指纹和同一条出口，在后台静默重新登录一次，把新凭据写回 magpie。不会弹出窗口。默认关闭，只对这一个账号生效。",
    accountHostingStateLabel: "托管状态",
    accountHostingNextLabel: "下次动作",
    accountHostingNextNone: "凭据仍有效，到期前会自动续期",
    accountHostingNextOff: "托管未开启，不会安排续期",
    hostingAlertText: "{count} 个账号的续期托管已自动关闭，需要你处理",
    hostingAlertOpen: "查看",
    hostingAlertDismiss: "知道了",
    accountHostingNextAt: "{time}",
    accountHostingLastLabel: "上次续期",
    accountHostingLastNone: "还没有续期过",
    accountHostingLastOk: "{time} · 成功",
    accountHostingLastFailed: "{time} · 失败",
    accountHostingLastCancelled: "{time} · 已取消",
    accountHostingExitLabel: "使用的出口",
    accountHostingFingerprintLabel: "使用的指纹",
    accountHostingExpiresLabel: "凭据到期",
    accountHostingExpiresUnknown: "读取不到到期时间",
    accountHostingEnable: "开通托管",
    accountHostingDisable: "关闭托管",
    accountHostingRun: "立即续期",
    accountHostingCancel: "停止续期",
    accountHostingDismiss: "关闭",
    accountHostingBusy: "已经有一个登录或续期在进行中。",
    accountHostingIneligible: "这个账号现在不能开通托管。",
    accountHostingEnabledNotice: "已为这个账号开通续期托管。",
    accountHostingDisabledNotice: "已关闭这个账号的续期托管。",
    accountHostingRunNotice: "已在后台开始一次续期。",
    accountHostingPausedNotice: "续期需要你本人处理，托管已自动关闭：{reason}",
    accountHostingGuardNote: "同一时刻只跑一个续期，也不会和你手动发起的登录或身份检测同时进行。两次尝试至少间隔 30 分钟，不设每日上限——有效期短的凭据一天本来就要续很多次。凭据还有效时，失败只会退避重试；需要你本人操作，或过期后仍连续失败，才会自动关闭——要再开通得重新点一次。",
    accountHostingHistoryTitle: "续期记录",
    accountHostingHistoryEmpty: "还没有续期记录。",
    accountHostingHistoryLine: "{time} · {outcome}",
    accountHostingOutcomeOk: "成功",
    accountHostingOutcomeError: "失败",
    accountHostingOutcomeCancelled: "已取消",
    accountHostingReasonNotSignedIn: "这个账号已经签出，先在 magpie 里重新登录。",
    accountHostingReasonNotRenewable: "这是 API key 凭据，没有需要续期的令牌。",
    accountHostingReasonNoExpiry: "这个凭据没有到期时间，不需要托管续期。",
    accountHostingReasonIdentityMissing: "这个账号没有固化指纹，先通过干净登录登录一次。",
    accountHostingReasonExitUnknown: "没有记录这个账号登录时用的出口，先重新登录一次。",
    accountHostingReasonExitMissing: "登录时用的那条出口已经不在代理列表里了。",
    accountHostingReasonNotHostable: "这个供应商的登录需要你本人回答（验证码、设备码或一次性代码），无法在后台完成。",
    accountHostingReasonCallbackTimeout: "后台续期一直等不到登录完成，需要你本人登录一次。",
    accountHostingReasonIdentityMismatch: "续期拿到的账号与这套指纹固化的账号不一致，已拒绝写回。",
    accountHostingReasonAccountNotFound: "找不到这个账号的记录。",
    accountHostingReasonNoBrowserMethod: "这个供应商没有可以在浏览器里完成的登录方式。",
    accountHostingReasonMethodNotFound: "这个供应商的登录方式变了，先重新登录一次。",
    accountHostingReasonUnavailable: "登录控制器暂时不可用。",
    accountHostingReasonFailed: "续期失败：{message}",
    accountCheckFailedExit: "出口：{exit}",
    accountCheckTitle: "身份检测",
    accountCheckCopy: "会用这个账号自己的浏览器指纹打开 who.1ms.dog，并读回站点的判定。",
    accountCheckProxyLabel: "代理 IP",
    accountCheckProxyDirect: "不使用代理（直连）",
    accountCheckProxyHint: "登录时用的出口不会被记录；这次检测看的是你在这里选的出口。",
    accountCheckTargetLabel: "目标站点",
    accountCheckEtaLabel: "预计用时",
    accountCheckEtaValue: "以站点实际返回为准",
    accountCheckExitLabel: "出口",
    accountCheckTimeLabel: "时间",
    accountCheckGradeLabel: "评级",
    accountCheckIdentityLabel: "使用身份",
    accountCheckNote: "该站点不允许被其他页面嵌入。干净登录会打开一个隔离窗口，读完判定就关掉。",
    accountCheckStart: "开始检测",
    accountCheckRunningOpening: "正在打开隔离浏览器…",
    accountCheckRunningReading: "正在读取站点的判定…",
    accountCheckElapsed: "{seconds} 秒",
    accountCheckCancel: "取消检测",
    accountCheckCancelled: "检测已取消，本次没有产生判定。",
    accountCheckSummary: "who.1ms.dog 判定 · 出口 {exit} · {time}",
    accountCheckNoExposure: "站点没有标出任何矛盾",
    accountCheckResultNote: "判定只记在这个账号上，不会上报到别处。",
    accountCheckAgain: "重新检测",
    accountCheckReexit: "换出口重测",
    accountCheckDetails: "详情",
    accountCheckFailedTitle: "这次检测没有完成",
    accountCheckFailedDetail: "{reason}（出口：{exit}）",
    accountCheckFailedNoVerdict: "这次检测没有完成，所以没有产生新判定。",
    accountCheckFailedKeepPrevious: "上一次的判定仍然是 {grade} · {time}（{exit}），没有变化。",
    accountCheckFailedNoPrevious: "这个账号还没有任何判定记录。",
    accountCheckRetry: "重试",
    accountCheckChangeExit: "换个出口",
    accountCheckDismiss: "关闭",
    checkErrorBrowserMissing: "隔离浏览器未安装，请先准备登录浏览器。",
    checkErrorExecutableMissing: "浏览器可执行文件缺失，请重新准备登录浏览器。",
    checkErrorIdentityMissing: "这个账号还没有固定指纹，检测无法开始。",
    checkErrorLaunchFailed: "隔离浏览器没起来，通常是安装目录被占用或文件缺失。",
    checkErrorLaunchTimeout: "隔离浏览器启动超时。",
    checkErrorPageTimeout: "who.1ms.dog 没有在限定时间内给出判定。可能是站点慢，也可能是出口把请求吞了。",
    checkErrorVerdictMissing: "who.1ms.dog 这次没有给出判定。",
    checkErrorCancelled: "检测已取消，因此没有产生判定。",
    checkErrorProxyNotFound: "所选代理已不存在，请换一个出口。",
    checkErrorAccountNotFound: "这个账号已不存在，请刷新列表。",
    checkErrorCheckBusy: "已有检测在进行，请等它结束。",
    checkErrorInternal: "本地服务无法完成这次检测。",
    checkErrorUnknown: "检测在产生判定之前中止了。",
    errorInvalidNote: "备注无效。",
    toastNoteSaved: "备注已保存。",
    toastExitSaved: "出口已保存",
    toastCheckDone: "检测完成 · 评级 {grade}。",
    toastCheckCancelled: "检测已取消。",
    toastRefreshed: "账号列表已刷新。",
    assets: "资产",
    assetsTitle: "资产",
    assetsCopy: "登记在这台机器上的邮箱、手机号与账号。",
    assetTotal: "已登记 {count} 项",
    assetAdd: "登记资产",
    assetSearchLabel: "搜索资产",
    assetSearchPlaceholder: "账号或备注",
    assetFilterLabel: "类型",
    assetFilterAll: "全部类型",
    assetTypeGoogleMail: "谷歌邮件服务",
    assetTypeMicrosoftMail: "微软邮件服务",
    assetTypeCnPhone: "境内手机号",
    assetTypeAppleId: "苹果账号",
    assetColType: "类型",
    assetColAccount: "账号",
    assetColNote: "备注",
    assetColCreated: "登记时间",
    assetColActions: "操作",
    assetEmpty: "还没有资产",
    assetEmptyCopy: "登记邮箱、手机号或账号，就会显示在这里。",
    assetNoMatch: "没有符合条件的资产。",
    assetEdit: "编辑",
    assetDelete: "删除",
    assetDialogTitle: "登记资产",
    assetDialogEditTitle: "编辑资产",
    assetDialogCopy: "先选类型，再填写账号。备注可选。",
    assetTypeLabel: "类型",
    assetAccountLabel: "账号",
    assetAccountPlaceholder: "name@mail.com 或 13800138000",
    assetNoteLabel: "备注",
    assetNoteHint: "最多 200 个字符。",
    assetSave: "保存",
    assetSaving: "保存中…",
    assetCancel: "取消",
    assetDeleteTitle: "删除资产？",
    assetDeleteCopy: "确定删除 {account}？此操作无法撤销。",
    assetDeleteConfirm: "删除",
    errorInvalidAssetType: "请选择有效的资产类型。",
    errorAssetAccountRequired: "请输入账号。",
    errorInvalidAssetAccount: "该账号与所选类型不匹配。",
    errorInvalidAssetNote: "备注不能超过 200 个字符。",
    errorInvalidAssetBody: "请求内容不完整。",
    errorAssetNotFound: "该资产已不存在，请刷新列表。",
    toastAssetSaved: "已保存资产。",
    toastAssetDeleted: "已删除资产。",
    assetLoadFailed: "无法加载资产列表。",
    providersCategoryLabel: "分类",
    providersCatAll: "全部",
    providersCatSignable: "可登录",
    providersCatHasAccounts: "已有账号",
    providersCatCatalog: "市场目录",
    providersRefresh: "刷新",
    providersRefreshed: "供应商列表已刷新。",
    providerAccountsCount: "{count} 个账号",
    providerViewAccounts: "查看账号（{count}）",
    proxiesTestAll: "全部测试",
    proxiesTestingAll: "测试中 {done}/{total}…",
    proxiesTestCancel: "取消测试",
    proxiesTestAllDone: "已完成 {total} 个代理测试。",
    proxiesBulkOpen: "批量导入",
    filterSearchLabel: "搜索",
    filterSearchPlaceholder: "名称、主机或出口 IP",
    filterStatusLabel: "状态",
    filterStatusAll: "全部",
    filterStatusOk: "可用",
    filterStatusError: "失败",
    filterStatusUntested: "未测试",
    filterUsageLabel: "使用中",
    filterUsageAll: "全部",
    filterUsageUsed: "已绑定",
    filterUsageUnused: "空闲",
    proxySortLabel: "排序",
    proxySortDefault: "默认",
    proxySortLatency: "延迟",
    proxySortScore: "信任分",
    proxySortUsage: "使用中",
    proxySortName: "名称",
    proxyUsageCount: "{count} 个账号在用",
    proxyUsageUnused: "空闲",
    proxyClearPassword: "清除已保存的密码",
    proxyBulkTitle: "批量导入代理 IP",
    proxyBulkCopy: "每行一个代理（支持 URL、host:port、host:port:user:pass 或 名称|URL）。",
    proxyBulkTypeLabel: "默认类型",
    proxyBulkPrefixLabel: "名称前缀",
    proxyBulkPrefixPlaceholder: "可选前缀（如 SG）",
    proxyBulkInputLabel: "代理列表",
    proxyBulkPlaceholder: "127.0.0.1:7890\\nSG|10.0.0.2:1080:user:pass",
    proxyBulkSubmit: "导入",
    proxyBulkSubmitting: "导入中…",
    proxyBulkSummary: "解析结果：{ready} 条可导入 · {duplicates} 条重复 · {invalid} 条无效（上限 {limit}）",
    proxyBulkSummaryTruncated: "解析结果：{ready} 条可导入 · {duplicates} 条重复 · {invalid} 条无效（超出上限 {limit} 的 {truncated} 条将略过）",
    proxyBulkEmpty: "请至少输入一条有效代理记录。",
    proxyBulkDone: "已导入 {created} 个代理（{skipped} 条重复，{errors} 条失败）。",
    proxyBulkErrorTooLarge: "批量导入文本不能超过 100 KB。",
    accountFilterHostingPaused: "续期已暂停",
    accountFilterExpiringSoon: "即将过期",
    accountExpiryExpired: "已过期",
    accountExpirySoon: "{hours} 小时后到期",
    accountExpiryDays: "{days} 天后到期",
    accountDetailEmail: "邮箱",
    accountDetailMethod: "登录方式",
    accountDetailExpiresAt: "凭证过期时间",
    signInEgressWarning: "提示：{detail}",
    accountBrowserOpen: "打开浏览器",
    accountBrowserClose: "关闭浏览器",
    accountBrowserOpening: "打开中…",
    accountBrowserClosing: "关闭中…",
    accountBrowserOpenTitle: "用这个账号的固定指纹和当前出口打开隔离浏览器。",
    accountBrowserCloseTitle: "关闭这个账号已打开的指纹浏览器。",
    accountBrowserNoFingerprintTitle: "这个账号还没有固定指纹，请先通过干净登录登录一次。",
    accountBrowserStatusOpen: "浏览器已打开 · {exit}",
    accountBrowserClosed: "指纹浏览器：未打开",
    accountBrowserExitChanged: "出口已变更，关闭并重新打开浏览器后生效。",
    toastBrowserOpened: "已打开指纹浏览器。",
    toastBrowserClosed: "已关闭指纹浏览器。",
    browserErrorIdentityMissing: "这个账号还没有固定指纹，请先通过干净登录登录一次。",
    browserErrorExecutableMissing: "隔离浏览器尚未准备好，请先准备登录浏览器。",
    browserErrorAlreadyOpen: "这个账号的指纹浏览器已经打开了。",
    errorAccountBrowserOpen: "请先关闭这个账号的指纹浏览器后再操作。",
    browserErrorSignInRunning: "这个账号正在进行登录流程，请先完成或取消登录。",
    browserErrorRenewalRunning: "这个账号正在执行托管续期，请等待续期完成。",
    browserErrorProvidersInvalid: "magpie 的 providers.json 格式无效，无法解析这个账号的出口。",
    browserErrorProvidersUnreadable: "无法读取 magpie 的 providers.json，暂时不能解析这个账号的出口。",
    browserErrorInvalidExitUrl: "这个账号配置的出口地址无效，请先在账号详情里修正出口。",
    browserErrorExitMissing: "这个账号绑定的出口已不在代理列表里，请先在账号详情里重新选择出口。",
    browserErrorExitUnknown: "无法确定这个账号应使用的出口，请在账号详情里检查出口设置。",
    browserErrorLaunchFailed: "指纹浏览器启动失败，可能是安装目录被占用或文件缺失。",
    browserErrorLaunchTimeout: "指纹浏览器启动超时。",
    browserErrorInvalidUrl: "不允许打开这个页面地址。",
  },
  "zh-Hant": {
    title: "乾淨登入",
    subtitle: "管理代理 IP 與供應商登入。",
    guide: "使用說明",
    guideTitle: "使用說明",
    guideCopy: "第一次用？下面十一節帶你從空頁面走到一個帳號乾淨地登入 magpie。",
    providers: "供應商",
    proxies: "代理 IP",
    providersTitle: "供應商",
    providersCopy: "支援的供應商及其目前的登入就緒狀態。",
    providersEmptyTitle: "還沒有供應商",
    providersEmptyCopy: "本機服務就緒後，支援的供應商會顯示在這裡。",
    providersSearchLabel: "搜尋",
    providersSearchPlaceholder: "名稱、ID 或外掛",
    providersSearchCount: "已篩選 {shown} / 共 {total}",
    providersNoMatchTitle: "沒有符合的供應商",
    providersNoMatchCopy: "試試更短的關鍵字、供應商 ID，或提供該登入方式的外掛名稱。",
    providersMoreTitle: "其他訂閱類供應商",
    providersMoreHint: "其餘訂閱類供應商都在這裡：magpie 內建的，以及為 magpie 撰寫、對照過內建登入的外掛。",
    providersSourceMagpie: "名單來自 magpie",
    providersSourceLocal: "未取得 magpie 名單 · 使用本機名單",
    providersDiff: "兩邊都有 {both} · 僅本機 {localOnly} · 僅 magpie {magpieOnly}",
    providersDiffNone: "本機名單與 magpie 一致。",
    providersDiffUnavailable: "無法讀取 magpie 的供應商名單，因此無法顯示差異。",
    providerMethodsHeading: "已安裝外掛中找到的登入方式",
    providerMethodBrowserTag: "瀏覽器",
    providerMethodDeviceTag: "設備碼",
    providerMethodFormTag: "需要填表",
    providerMethodLocalTag: "本機登入狀態",
    providerMethodKeyTag: "金鑰",
    providerMethodSecretTag: "貼上密鑰",
    providerMethodPendingTag: "方式待確認",
    providerMethodUnknownTag: "方式待確認",
    providerMethodNote: "登入方式在開始登入時才會確認，以實際開啟的頁面為準。",
    providerSourceLineHeading: "名單來源",
    providerSourceLocal: "本機登錄檔",
    providerSourceMagpie: "magpie 名單",
    providerSourcePlugins: "已安裝外掛",
    providerSourceMarket: "magpie 市場",
    providerPluginsFound: "已安裝供應商項目 {count} 個 · {browser} 個需要瀏覽器",
    providerPluginsScanning: "正在掃描已安裝外掛…",
    providerPluginsUnavailable: "無法掃描已安裝外掛",
    providerPluginsFailed: "已安裝外掛掃描失敗：{error}",
    providerPluginsScanTimedOut: "已安裝外掛掃描仍在進行。重新整理頁面以查看結果。",
    addAccount: "新增帳號",
    installPlugin: "安裝外掛",
    installingPlugin: "安裝中…",
    installPluginFailed: "安裝失敗",
    installPluginTimeout: "安裝未在預期時間內完成。可以再試一次，或將問題回報給我們。",
    providerOriginPlugin: "第三方外掛",
    providerOriginMagpie: "magpie 自帶",
    providerOriginCatalog: "未安裝",
    reportIssue: "回報問題",
    reportTitle: "回報問題",
    reportCopy: "正文已經幫你寫好了。點一下就會用系統預設瀏覽器開啟 GitHub 的新建 issue 頁面，標題和正文都填好，你只要再點 Create 就送出去了。",
    reportNoteLabel: "補充說明（選填）",
    reportNoteHint: "寫下你看到的現象、點過的按鈕、實際結果。留空也能直接送。",
    reportDraftLabel: "將要提交的內容",
    reportDraftHint: "內容不含帳號、cookie、權杖或代理憑證。",
    reportOpen: "在瀏覽器中開啟",
    reportCopyBody: "複製正文",
    reportCancel: "取消",
    reportPreparing: "正在準備正文…",
    reportOpened: "已在瀏覽器中開啟，標題和正文都填好了，點一下 Create 就送出去了。",
    reportCopied: "正文已複製。",
    reportCopyFailed: "複製被攔住了，請手動選取上面的正文再複製。",
    reportBuildFailed: "沒能產生回報正文。",
    signInTitle: "新增帳號",
    signInCopy: "這會開啟一個隔離瀏覽器視窗。請在視窗裡完成登入，乾淨登入會把產生的憑證寫入 magpie。",
    signInProxyLabel: "代理 IP",
    signInProxyDirect: "不使用代理（直連）",
    signInMethodLabel: "登入方式",
    signInMethodHint: "該供應商提供了多個登入方式，請選擇你要用的那一個；選錯會登入到錯誤的站點。",
    signInInputChoose: "請選擇…",
    signInInputHint: "這個登入方式在開始前需要填寫下面這些資訊。",
    signInStart: "開始登入",
    signInStarting: "正在開始…",
    signInOpened: "已在隔離瀏覽器視窗開啟登入頁，請在那個視窗裡完成登入。",
    signInNavigationWarning: "瀏覽器已開啟，但頁面未在限定時間內載入完成。你仍可在已開啟的視窗裡手動完成登入。",
    signInCancel: "取消登入",
    signInClose: "關閉",
    signInStateAuthorizing: "正在取得登入網址…",
    signInStateWaiting: "等待你在瀏覽器視窗中完成登入…",
    signInStateWaitingCode: "等待輸入驗證碼…",
    signInStateFinishing: "正在把憑證寫入 magpie…",
    signInStateDone: "已完成",
    signInStateError: "失敗",
    signInStateCancelled: "已取消",
    signInCodePrompt: "驗證碼已發出，請在下方填寫收到的驗證碼以完成登入。",
    signInCodeLabel: "驗證碼",
    signInCodeSubmit: "提交驗證碼",
    signInNativePaste: "頁面無法自己回到 magpie。請把它最後停留的位址貼到下方以完成登入。",
    signInNativePasteLabel: "頁面位址",
    signInNativeCode: "請在頁面上確認這個代碼",
    signInCodeSubmitting: "正在提交…",
    signInAccountKey: "帳號金鑰",
    signInAccountLabel: "沿用現有身分繼續登入",
    signInAccountHint: "這個身分保留自己的瀏覽器指紋。沿用時會重用該指紋，而不是重新產生。",
    signInRotateHint: "將為這個身分產生新的瀏覽器指紋，並刪除它舊的設定檔。帳號與憑證本身不變。",
    signInAccountNew: "新帳號（新的指紋）",
    signInDone: "登入完成，憑證已寫入 magpie。",
    signInDoneRotated: "登入完成，已換用新的指紋，憑證已寫入 magpie。",
    signInDoneKeptPin: "登入完成。該帳號已有保留的指紋，因此沿用了舊指紋，本次新產生的指紋被捨棄。要真正更換，請在帳號列點「更換指紋」。",
    signInCancelled: "登入已取消。",
    signInBusy: "已有登入正在進行。",
    identitiesLastSignedIn: "上次登入於 {time}",
    identitiesClearTitle: "清除這個身分？",
    identitiesClearCopy: "「{name}」保留的瀏覽器指紋與設定檔會被刪除。該帳號下次登入時會產生新的指紋。",
    identitiesClearConfirm: "清除身分",
    environmentTitle: "登入瀏覽器設定",
    environmentCopy: "乾淨登入需要一次性準備一個隔離瀏覽器，登入頁面不會出現在日常瀏覽器中。只有點擊「準備」後才會開始下載。",
    environmentSizeLabel: "下載大小",
    environmentSizeValue: "下載 {size} · 磁碟佔用約 {extracted}",
    environmentDiskLabel: "可用磁碟空間",
    environmentDiskValue: "可用 {free} · 需要 {required}",
    environmentLocationLabel: "安裝位置",
    environmentNote: "瀏覽器檔案保存在本外掛自己的快取中，不會寫入你共用的 Camoufox 快取。",
    environmentChecksumVerified: "下載已按發佈的 sha256 校驗。",
    environmentChecksumUnverified: "已覆寫瀏覽器 URL 且未提供 sha256，因此下載未做校驗。",
    environmentBadgeMissing: "未安裝",
    environmentBadgeReady: "已就緒",
    environmentBadgePreparing: "正在準備…",
    environmentBadgeError: "設定失敗",
    environmentBadgeCancelled: "已取消",
    environmentProgress: "{percent}% · {received} / {total}",
    environmentPrepare: "準備瀏覽器",
    environmentCancel: "取消",
    environmentRetry: "重試",
    errorInsufficientDisk: "磁碟可用空間不足，無法安裝登入瀏覽器。",
    errorInstallerUnavailable: "此安裝中缺少瀏覽器執行環境。",
    errorDownloadFailed: "瀏覽器下載失敗。",
    errorRateLimited: "GitHub 對下載進行了限流。請設定 GITHUB_TOKEN 或瀏覽器 URL 覆寫後重試。",
    errorExtractFailed: "無法解壓縮瀏覽器壓縮檔。",
    errorEnvironmentUnknown: "瀏覽器設定失敗。",
    errorImpitNetwork:
      "原生網路繫結（impit）自動下載或修復失敗。請檢查網路連線或代理，或設定 CLEAN_LOGIN_IMPIT_REGISTRY 後重試。",
    errorImpitChecksum:
      "下載的原生網路繫結（impit）未通過完整性校驗，未予安裝。請重試，或檢查代理、鏡像來源或 CLEAN_LOGIN_IMPIT_REGISTRY 是否改寫了下載內容。",
    errorImpitInstallFailed:
      "原生網路繫結（impit）無法自動修復或寫入磁碟。請檢查目錄權限後重試，或設定 CLEAN_LOGIN_IMPIT_REGISTRY 並重新安裝外掛。",
    errorImpitMissing:
      "此安裝中缺少原生網路繫結（impit）。請重新安裝或更新外掛，或設定 CLEAN_LOGIN_IMPIT_REGISTRY 後重試。",
    errorImpitPlatformUnsupported:
      "原生網路繫結（impit）暫不提供目前系統平台或架構的預編譯套件。",
    proxiesTitle: "代理 IP",
    proxiesCopy: "帳號透過你選擇的代理完成登入和後續請求。",
    proxiesEmptyTitle: "還沒有代理 IP",
    proxiesEmptyCopy: "新增代理，為供應商提供乾淨的出口。",
    addProxy: "新增代理",
    testTargetLabel: "測速目標",
    testTargetGeneric: "通用（出口檢測）",
    testTargetNote: "延遲測到 {target} · {host}",
    testTargetHandshake: "只測到 TLS 握手——該供應商沒有用 HTTP 回應探測",
    connecting: "正在連線…",
    ready: "本機服務已連線",
    failed: "本機服務無法使用",
    retry: "重試",
    name: "名稱",
    type: "類型",
    host: "位址",
    port: "連接埠",
    username: "使用者名稱",
    password: "密碼",
    optional: "（選填）",
    addProxyTitle: "新增代理 IP",
    editProxyTitle: "編輯代理 IP",
    proxyDialogCopy: "支援 HTTP、HTTPS 和 SOCKS5。密碼只保存在本機，之後不會再顯示。",
    namePlaceholder: "新加坡 · 01",
    hostPlaceholder: "127.0.0.1",
    portPlaceholder: "1080",
    passwordKeepHint: "已儲存密碼。留空表示維持不變。",
    testConnection: "測試連線",
    testing: "正在測試…",
    save: "儲存",
    saving: "正在儲存…",
    cancel: "取消",
    close: "關閉",
    statusUntested: "未檢測",
    statusTesting: "正在測試…",
    statusOk: "可用",
    statusError: "失敗",
    never: "從未",
    unknown: "未知",
    lastChecked: "上次檢測",
    exitIp: "出口 IP",
    colName: "名稱",
    colAddress: "位址",
    colRegion: "地區",
    colStatus: "狀態",
    colChecked: "上次檢測",
    colScore: "評分",
    scoreAction: "評分",
    scoring: "評分中…",
    scoreFailed: "評分失敗",
    scoreBusy: "已在評分中。",
    scoreStateLaunching: "正在開啟瀏覽器…",
    scoreStateMeasuring: "正在讀取 Trust Score…",
    scoreStateDone: "評分已儲存。",
    scoreStateError: "評分失敗",
    scoreNavigationFailed: "評分瀏覽器已開啟，但頁面未在限定時間內載入完成。可在已開啟的視窗中完成檢測，或稍後重試。",
    scoreStateCancelled: "評分已取消。",
    scoreCancel: "關閉視窗",
    filterRegionLabel: "地區",
    filterAllRegions: "全部",
    filterKeywordLabel: "關鍵字",
    filterAllKeywords: "全部",
    filterLatencyLabel: "延遲（毫秒）",
    filterLatencyMin: "最小",
    filterLatencyMax: "最大",
    filterReset: "重設",
    filterCount: "已篩選 {shown} / 共 {total}",
    filterNoMatch: "沒有符合篩選條件的代理。",
    regionUntested: "未檢測",
    test: "測試",
    edit: "編輯",
    delete: "刪除",
    deleteTitle: "刪除代理 IP？",
    deleteCopy: "「{name}」將從代理清單中移除，此操作無法復原。",
    deleteConfirm: "刪除",
    testSuccess: "連線正常 · 出口 {ip} · {region} · {latency} ms",
    testFailure: "連線失敗 · {error}",
    nameRequired: "請輸入名稱。",
    nameInvalid: "名稱包含不支援的字元。",
    nameTooLong: "名稱過長。",
    typeInvalid: "請選擇 HTTP、HTTPS 或 SOCKS5。",
    hostRequired: "請輸入位址。",
    hostInvalid: "位址不能包含空格或控制字元。",
    hostTooLong: "位址過長。",
    portInvalid: "連接埠應在 1 到 65535 之間。",
    usernameInvalid: "使用者名稱包含不支援的字元。",
    usernameTooLong: "使用者名稱過長。",
    passwordInvalid: "密碼包含不支援的字元。",
    passwordTooLong: "密碼過長。",
    errorInvalidName: "請輸入名稱。",
    errorInvalidType: "請選擇 HTTP、HTTPS 或 SOCKS5。",
    errorInvalidHost: "請輸入有效的位址。",
    errorInvalidPort: "連接埠應在 1 到 65535 之間。",
    errorInvalidUsername: "使用者名稱無效。",
    errorInvalidPassword: "密碼無效。",
    errorNameTaken: "已存在同名的代理。",
    errorNotFound: "這個代理已不存在。",
    errorInvalidJson: "請求不是有效的 JSON。",
    errorTooLarge: "請求內容過大。",
    errorUnauthorized: "本機服務權杖已失效，請重新載入頁面。",
    errorForbidden: "本機服務拒絕了請求。",
    errorInternal: "本機服務無法完成這個請求。",
    errorAccountNotFound: "這個身分已不存在。",
    errorAccountSignedIn: "該帳號仍處於登入狀態，請先在 magpie 中登出。",
    errorAccountAuthUnreadable: "無法讀取已登入的帳號，因此沒有做任何變更。",
    errorAccountInvalid: "身分參照無效。",
    errorAccountRetiredMissing: "該供應商下已沒有這個身分。",
    errorAccountMismatch: "登入傳回的帳號與所選身分不一致，因此沒有寫入任何憑證。",
    errorNetwork: "無法連線本機服務。",
    errorGeneric: "請求失敗。",
    embedDenied: "此頁面只能在 magpie 內執行。",
    testTimeout: "連線逾時。",
    testRefused: "代理拒絕了連線。",
    testDns: "無法解析代理位址。",
    testReset: "代理關閉了連線。",
    testProxyAuth: "代理認證失敗。",
    testTunnel: "代理拒絕了通道連線。",
    testEndpointHttp: "檢測位址傳回了 HTTP 錯誤。",
    testEndpointJson: "檢測位址沒有傳回可用的 JSON。",
    testTls: "無法與檢測位址建立安全連線。",
    testSocksAuth: "SOCKS5 認證失敗。",
    testSocksRefused: "SOCKS5 代理拒絕了連線。",
    testSocksHost: "SOCKS5 代理無法存取檢測位址。",
    testSocksGeneral: "SOCKS5 代理無法連線。",
    testUnknown: "無法透過這個代理存取檢測位址。",
    accounts: "帳號",
    accountsTitle: "帳號",
    accountsCopy: "透過乾淨登入登入過的每個帳號、它鎖定的瀏覽器指紋，以及 who.1ms.dog 對這個身分的判定。",
    accountsRefresh: "重新整理",
    accountsRefreshing: "重新整理中…",
    accountsRefreshed: "已讀取 {count} 個帳號。",
    accountsCleared: "身分已清除。",
    accountsImport: "匯入",
    accountsImportTitle: "從乾淨登入匯入帳號",
    accountsImportCopy: "讀取乾淨登入已保存在本機的帳號。確認前不會寫入任何內容；已存在或無法再次登入的帳號會保持原樣。",
    accountsImportNew: "新帳號",
    accountsImportExisting: "已存在",
    accountsImportSkipped: "已略過",
    accountsImportReloginPlugin: "外掛登入",
    accountsImportReloginNative: "瀏覽器登入",
    accountsImportReloginNone: "無需登入",
    accountsImportConfirm: "匯入所選",
    accountsImportCancel: "取消",
    accountsImportBusy: "處理中…",
    accountsImported: "已匯入 {count} 個帳號。",
    accountsImportFailed: "匯入失敗。",
    accountsImportEmpty: "沒有找到可匯入的帳號。",
    accountsImportNothing: "請至少選擇一個帳號。",
    accountSearchLabel: "搜尋帳號",
    accountSearchPlaceholder: "搜尋帳號",
    accountSortLabel: "排序",
    accountSortLastLogin: "最近登入",
    accountProviderFilterLabel: "按供應商檢視",
    accountProviderFilterHint: "選一個供應商，只看它的帳號。",
    accountProviderAll: "全部供應商",
    accountProviderMore: "更多供應商",
    accountProviderSearchLabel: "搜尋供應商",
    accountProviderSearchPlaceholder: "搜尋供應商名稱或識別碼...",
    accountProviderNoMatches: "未找到與 \"{query}\" 匹配的供應商",
    accountProviderUnknown: "未知供應商",
    accountFilterSummaryLabel: "目前篩選：",
    accountFilterSearchTag: "搜尋「{query}」",
    accountFilterReset: "清除篩選",
    accountSortName: "帳號名稱",
    accountSortProvider: "供應商",
    accountSortGrade: "檢測評級",
    accountFilterLabel: "狀態",
    accountFilterAll: "全部",
    accountFilterSignedIn: "已登入",
    accountFilterSignedOut: "已登出",
    accountFilterCount: "顯示 {shown} / 共 {total}",
    accountEmpty: "還沒有帳號",
    accountEmptyCopy: "透過乾淨登入登入之後，帳號會顯示在這裡。",
    accountNoMatch: "沒有符合篩選條件的帳號。",
    accountColName: "帳號",
    accountColFingerprint: "指紋",
    accountColLastLogin: "上次登入",
    accountColCheck: "身分檢測",
    accountColStatus: "狀態",
    accountColActions: "操作",
    accountSignedIn: "已登入",
    accountSignedOut: "已登出 · 保留身分",
    accountCheckNone: "未檢測",
    accountChecking: "檢測中…",
    accountFingerprintPinned: "固定於 {time}",
    accountFingerprintNone: "沒有固定指紋",
    accountExitDirect: "直連",
    accountExitCustom: "自訂出口",
    accountLastLoginAt: "{time} · {exit}",
    accountCheckExposure: "{count} 處可能暴露你",
    accountRelogin: "重新登入",
    accountReloginTitle: "沿用這個帳號保留的指紋重新登入，不會產生新的身分。",
    accountRotate: "更換指紋",
    accountRotateTitle: "讓這個帳號以新的瀏覽器指紋重新登入。舊設定檔會被刪除，帳號與憑證保持不變。",
    accountCheck: "檢測",
    accountDetail: "詳情",
    accountClear: "清除身分",
    accountCheckBusy: "已有檢測在進行。",
    gradeLegendLabel: "判定",
    gradeA: "乾淨 · 可以用",
    gradeB: "可用 · 有痕跡",
    gradeC: "建議換出口",
    gradeD: "不要用這個出口",
    gradeDisclaimer: "這是第三方站點 who.1ms.dog 的判定，不等於供應商風控結論，也不是我們自建的指紋評分。",
    gradeMeaningA: "乾淨：出口和身分對得上，可以拿去用。",
    gradeMeaningB: "可用：站點看得出你走了一條代理，但沒有自相矛盾。",
    gradeMeaningC: "建議換出口：身分和出口對不上，換一個出口再測。",
    gradeMeaningD: "不要用這個出口：多處矛盾，先換成別的出口。",
    accountDetailTitle: "帳號",
    accountDetailProvider: "供應商",
    accountDetailKey: "帳號金鑰",
    accountDetailFingerprint: "指紋 id",
    accountDetailPinnedAt: "固定時間",
    accountDetailLastLoginExit: "上次登入出口",
    accountDetailStatus: "狀態",
    accountDetailNote: "備註",
    accountDetailNoteSave: "儲存備註",
    accountDetailNoteSaving: "儲存中…",
    accountDetailNoteHint: "備註只保存在這個帳號上，最多 200 個字元。",
    accountDetailNoteEmpty: "還沒有備註。",
    accountDetailSaved: "備註已儲存。",
    accountDetailNoteTooLong: "備註過長。",
    accountDetailExitLabel: "出口位址",
    accountDetailExitHint: "儲存到 magpie 的按帳號出口，只影響這個帳號；與檢測時選的出口無關。",
    accountDetailExitSave: "儲存出口",
    accountDetailExitSaving: "儲存中…",
    accountDetailExitSaved: "出口已儲存。",
    accountDetailExitInherit: "跟隨供應商（{exit}）",
    accountDetailExitDirect: "強制直連",
    accountDetailExitCustom: "magpie 裡的自訂出口",
    accountDetailExitUnknownName: "這個帳號沒有 magpie 能識別的使用者名稱，無法單獨指定出口，將繼續沿用供應商級出口。",
    accountDetailExitReadFailed: "讀取出口失敗：{message}",
    accountDetailSigninHint: "該帳號仍在登入狀態。先在 magpie 中登出，這裡才能清除它的身分。",
    accountDetailRetiredHint: "指紋與該帳號的設定檔同生共死：只要不「清除身分」，再次登入會重用同一個指紋。",
    accountDetailHistoryTitle: "檢測歷史",
    accountDetailHistoryEmpty: "還沒有檢測過。檢測會用這個身分打開 who.1ms.dog。",
    accountDetailHistoryLine: "{grade} · {time} · {exit} · {exposure} 處暴露",
    accountDetailDismiss: "關閉",
    accountHosting: "託管續期",
    accountHostingTitle: "用這個帳號登入時的同一套指紋和同一條出口，在背景靜默續期。預設關閉。",
    accountHostingOff: "續期託管：關閉",
    accountHostingWatching: "續期託管：已開通",
    accountHostingRunning: "續期託管：續期中…",
    accountHostingPaused: "續期託管：已暫停",
    accountHostingDialogTitle: "續期託管",
    accountHostingDialogCopy: "開通後，這個帳號的續期交給乾淨登入接管：在憑證到期前，用它登入時固化的同一套瀏覽器指紋和同一條出口，在背景靜默重新登入一次，把新憑證寫回 magpie。不會彈出視窗。預設關閉，只對這一個帳號生效。",
    accountHostingStateLabel: "託管狀態",
    accountHostingNextLabel: "下次動作",
    accountHostingNextNone: "憑證仍有效，到期前會自動續期",
    accountHostingNextOff: "託管未開啟，不會安排續期",
    hostingAlertText: "{count} 個帳號的續期託管已自動關閉，需要你處理",
    hostingAlertOpen: "查看",
    hostingAlertDismiss: "知道了",
    accountHostingNextAt: "{time}",
    accountHostingLastLabel: "上次續期",
    accountHostingLastNone: "還沒有續期過",
    accountHostingLastOk: "{time} · 成功",
    accountHostingLastFailed: "{time} · 失敗",
    accountHostingLastCancelled: "{time} · 已取消",
    accountHostingExitLabel: "使用的出口",
    accountHostingFingerprintLabel: "使用的指紋",
    accountHostingExpiresLabel: "憑證到期",
    accountHostingExpiresUnknown: "讀不到到期時間",
    accountHostingEnable: "開通託管",
    accountHostingDisable: "關閉託管",
    accountHostingRun: "立即續期",
    accountHostingCancel: "停止續期",
    accountHostingDismiss: "關閉",
    accountHostingBusy: "已經有一個登入或續期在進行中。",
    accountHostingIneligible: "這個帳號現在不能開通託管。",
    accountHostingEnabledNotice: "已為這個帳號開通續期託管。",
    accountHostingDisabledNotice: "已關閉這個帳號的續期託管。",
    accountHostingRunNotice: "已在背景開始一次續期。",
    accountHostingPausedNotice: "續期需要你本人處理，託管已自動關閉：{reason}",
    accountHostingGuardNote: "同一時刻只跑一個續期，也不會和你手動發起的登入或身分檢測同時進行。兩次嘗試至少間隔 30 分鐘，不設每日上限——有效期短的憑證一天本來就要續很多次。憑證還有効時，失敗只會退避重試；需要你本人操作，或過期後仍連續失敗，才會自動關閉——要再開通得重新點一次。",
    accountHostingHistoryTitle: "續期記錄",
    accountHostingHistoryEmpty: "還沒有續期記錄。",
    accountHostingHistoryLine: "{time} · {outcome}",
    accountHostingOutcomeOk: "成功",
    accountHostingOutcomeError: "失敗",
    accountHostingOutcomeCancelled: "已取消",
    accountHostingReasonNotSignedIn: "這個帳號已經簽出，先在 magpie 裡重新登入。",
    accountHostingReasonNotRenewable: "這是 API key 憑證，沒有需要續期的權杖。",
    accountHostingReasonNoExpiry: "這個憑證沒有到期時間，不需要託管續期。",
    accountHostingReasonIdentityMissing: "這個帳號沒有固化指紋，先透過乾淨登入登入一次。",
    accountHostingReasonExitUnknown: "沒有記錄這個帳號登入時用的出口，先重新登入一次。",
    accountHostingReasonExitMissing: "登入時用的那條出口已經不在代理清單裡了。",
    accountHostingReasonNotHostable: "這個供應商的登入需要你本人回答（驗證碼、裝置碼或一次性代碼），無法在背景完成。",
    accountHostingReasonCallbackTimeout: "背景續期一直等不到登入完成，需要你本人登入一次。",
    accountHostingReasonIdentityMismatch: "續期拿到的帳號與這套指紋固化的帳號不一致，已拒絕寫回。",
    accountHostingReasonAccountNotFound: "找不到這個帳號的記錄。",
    accountHostingReasonNoBrowserMethod: "這個供應商沒有可以在瀏覽器裡完成的登入方式。",
    accountHostingReasonMethodNotFound: "這個供應商的登入方式變了，先重新登入一次。",
    accountHostingReasonUnavailable: "登入控制器暫時不可用。",
    accountHostingReasonFailed: "續期失敗：{message}",
    accountCheckFailedExit: "出口：{exit}",
    accountCheckTitle: "身分檢測",
    accountCheckCopy: "會用這個帳號自己的瀏覽器指紋打開 who.1ms.dog，並讀回站點的判定。",
    accountCheckProxyLabel: "代理 IP",
    accountCheckProxyDirect: "不使用代理（直連）",
    accountCheckProxyHint: "登入時用的出口不會被記錄；這次檢測看的是你在這裡選的出口。",
    accountCheckTargetLabel: "目標站點",
    accountCheckEtaLabel: "預計用時",
    accountCheckEtaValue: "以站點實際回傳為準",
    accountCheckExitLabel: "出口",
    accountCheckTimeLabel: "時間",
    accountCheckGradeLabel: "評級",
    accountCheckIdentityLabel: "使用身分",
    accountCheckNote: "該站點不允許被其他頁面嵌入。乾淨登入會開啟一個隔離視窗，讀完判定就關掉。",
    accountCheckStart: "開始檢測",
    accountCheckRunningOpening: "正在開啟隔離瀏覽器…",
    accountCheckRunningReading: "正在讀取站點的判定…",
    accountCheckElapsed: "{seconds} 秒",
    accountCheckCancel: "取消檢測",
    accountCheckCancelled: "檢測已取消，本次沒有產生判定。",
    accountCheckSummary: "who.1ms.dog 判定 · 出口 {exit} · {time}",
    accountCheckNoExposure: "站點沒有標出任何矛盾",
    accountCheckResultNote: "判定只記在這個帳號上，不會上報到別處。",
    accountCheckAgain: "重新檢測",
    accountCheckReexit: "換出口重測",
    accountCheckDetails: "詳情",
    accountCheckFailedTitle: "這次檢測沒有完成",
    accountCheckFailedDetail: "{reason}（出口：{exit}）",
    accountCheckFailedNoVerdict: "這次檢測沒有完成，所以沒有產生新判定。",
    accountCheckFailedKeepPrevious: "上一次的判定仍然是 {grade} · {time}（{exit}），沒有變化。",
    accountCheckFailedNoPrevious: "這個帳號還沒有任何判定記錄。",
    accountCheckRetry: "重試",
    accountCheckChangeExit: "換個出口",
    accountCheckDismiss: "關閉",
    checkErrorBrowserMissing: "隔離瀏覽器未安裝，請先準備登入瀏覽器。",
    checkErrorExecutableMissing: "瀏覽器執行檔缺失，請重新準備登入瀏覽器。",
    checkErrorIdentityMissing: "這個帳號還沒有固定指紋，檢測無法開始。",
    checkErrorLaunchFailed: "隔離瀏覽器沒起來，通常是安裝目錄被佔用或檔案缺失。",
    checkErrorLaunchTimeout: "隔離瀏覽器啟動逾時。",
    checkErrorPageTimeout: "who.1ms.dog 沒有在限定時間內給出判定。可能是站點慢，也可能是出口把請求吞了。",
    checkErrorVerdictMissing: "who.1ms.dog 這次沒有給出判定。",
    checkErrorCancelled: "檢測已取消，因此沒有產生判定。",
    checkErrorProxyNotFound: "所選代理已不存在，請換一個出口。",
    checkErrorAccountNotFound: "這個帳號已不存在，請重新整理清單。",
    checkErrorCheckBusy: "已有檢測在進行，請等它結束。",
    checkErrorInternal: "本機服務無法完成這次檢測。",
    checkErrorUnknown: "檢測在產生判定之前中止了。",
    errorInvalidNote: "備註無效。",
    toastNoteSaved: "備註已儲存。",
    toastExitSaved: "出口已儲存",
    toastCheckDone: "檢測完成 · 評級 {grade}。",
    toastCheckCancelled: "檢測已取消。",
    toastRefreshed: "帳號清單已重新整理。",
    assets: "資產",
    assetsTitle: "資產",
    assetsCopy: "登記在這台機器上的郵箱、手機號與帳號。",
    assetTotal: "已登記 {count} 項",
    assetAdd: "登記資產",
    assetSearchLabel: "搜尋資產",
    assetSearchPlaceholder: "帳號或備註",
    assetFilterLabel: "類型",
    assetFilterAll: "全部類型",
    assetTypeGoogleMail: "谷歌郵件服務",
    assetTypeMicrosoftMail: "微軟郵件服務",
    assetTypeCnPhone: "境內手機號",
    assetTypeAppleId: "蘋果帳號",
    assetColType: "類型",
    assetColAccount: "帳號",
    assetColNote: "備註",
    assetColCreated: "登記時間",
    assetColActions: "操作",
    assetEmpty: "還沒有資產",
    assetEmptyCopy: "登記郵箱、手機號或帳號，就會顯示在這裡。",
    assetNoMatch: "沒有符合條件的資產。",
    assetEdit: "編輯",
    assetDelete: "刪除",
    assetDialogTitle: "登記資產",
    assetDialogEditTitle: "編輯資產",
    assetDialogCopy: "先選類型，再填寫帳號。備註可選。",
    assetTypeLabel: "類型",
    assetAccountLabel: "帳號",
    assetAccountPlaceholder: "name@mail.com 或 13800138000",
    assetNoteLabel: "備註",
    assetNoteHint: "最多 200 個字元。",
    assetSave: "儲存",
    assetSaving: "儲存中…",
    assetCancel: "取消",
    assetDeleteTitle: "刪除資產？",
    assetDeleteCopy: "確定刪除 {account}？此操作無法復原。",
    assetDeleteConfirm: "刪除",
    errorInvalidAssetType: "請選擇有效的資產類型。",
    errorAssetAccountRequired: "請輸入帳號。",
    errorInvalidAssetAccount: "該帳號與所選類型不符。",
    errorInvalidAssetNote: "備註不能超過 200 個字元。",
    errorInvalidAssetBody: "請求內容不完整。",
    errorAssetNotFound: "該資產已不存在，請重新整理列表。",
    toastAssetSaved: "已儲存資產。",
    toastAssetDeleted: "已刪除資產。",
    assetLoadFailed: "無法載入資產列表。",
    providersCategoryLabel: "分類",
    providersCatAll: "全部",
    providersCatSignable: "可登入",
    providersCatHasAccounts: "已有帳號",
    providersCatCatalog: "市場目錄",
    providersRefresh: "重新整理",
    providersRefreshed: "供應商列表已更新。",
    providerAccountsCount: "{count} 個帳號",
    providerViewAccounts: "查看帳號（{count}）",
    proxiesTestAll: "全部測試",
    proxiesTestingAll: "測試中 {done}/{total}…",
    proxiesTestCancel: "取消測試",
    proxiesTestAllDone: "已完成 {total} 個代理測試。",
    proxiesBulkOpen: "批次匯入",
    filterSearchLabel: "搜尋",
    filterSearchPlaceholder: "名稱、主機或出口 IP",
    filterStatusLabel: "狀態",
    filterStatusAll: "全部",
    filterStatusOk: "可用",
    filterStatusError: "失敗",
    filterStatusUntested: "未測試",
    filterUsageLabel: "使用狀態",
    filterUsageAll: "全部",
    filterUsageUsed: "使用中",
    filterUsageUnused: "閒置",
    proxySortLabel: "排序",
    proxySortDefault: "預設",
    proxySortLatency: "延遲",
    proxySortScore: "信任分",
    proxySortUsage: "使用中",
    proxySortName: "名稱",
    proxyUsageCount: "{count} 個帳號在用",
    proxyUsageUnused: "閒置",
    proxyClearPassword: "清除已儲存的密碼",
    proxyBulkTitle: "批次匯入代理 IP",
    proxyBulkCopy: "每行一個代理（支援 URL、host:port、host:port:user:pass 或 名稱|URL）。",
    proxyBulkTypeLabel: "預設類型",
    proxyBulkPrefixLabel: "名稱前綴",
    proxyBulkPrefixPlaceholder: "可選前綴（如 SG）",
    proxyBulkInputLabel: "代理清單",
    proxyBulkPlaceholder: "127.0.0.1:7890\\nSG|10.0.0.2:1080:user:pass",
    proxyBulkSubmit: "匯入",
    proxyBulkSubmitting: "匯入中…",
    proxyBulkSummary: "解析結果：{ready} 筆可匯入 · {duplicates} 筆重複 · {invalid} 筆無效（上限 {limit}）",
    proxyBulkSummaryTruncated: "解析結果：{ready} 筆可匯入 · {duplicates} 筆重複 · {invalid} 筆無效（超出上限 {limit} 的 {truncated} 筆將略過）",
    proxyBulkEmpty: "請至少輸入一筆有效代理記錄。",
    proxyBulkDone: "已匯入 {created} 個代理（{skipped} 筆重複，{errors} 筆失敗）。",
    proxyBulkErrorTooLarge: "批次匯入內容不可超過 100 KB。",
    accountFilterHostingPaused: "續期已暫停",
    accountFilterExpiringSoon: "即將過期",
    accountExpiryExpired: "已過期",
    accountExpirySoon: "{hours} 小時後到期",
    accountExpiryDays: "{days} 天後到期",
    accountDetailEmail: "信箱",
    accountDetailMethod: "登入方式",
    accountDetailExpiresAt: "憑證過期時間",
    signInEgressWarning: "提示：{detail}",
    accountBrowserOpen: "開啟瀏覽器",
    accountBrowserClose: "關閉瀏覽器",
    accountBrowserOpening: "開啟中…",
    accountBrowserClosing: "關閉中…",
    accountBrowserOpenTitle: "用這個帳號的固定指紋和目前出口開啟隔離瀏覽器。",
    accountBrowserCloseTitle: "關閉這個帳號已開啟的指紋瀏覽器。",
    accountBrowserNoFingerprintTitle: "這個帳號還沒有固定指紋，請先透過乾淨登入登入一次。",
    accountBrowserStatusOpen: "瀏覽器已開啟 · {exit}",
    accountBrowserClosed: "指紋瀏覽器：未開啟",
    accountBrowserExitChanged: "出口已變更，關閉並重新開啟瀏覽器後生效。",
    toastBrowserOpened: "已開啟指紋瀏覽器。",
    toastBrowserClosed: "已關閉指紋瀏覽器。",
    browserErrorIdentityMissing: "這個帳號還沒有固定指紋，請先透過乾淨登入登入一次。",
    browserErrorExecutableMissing: "隔離瀏覽器尚未準備好，請先準備登入瀏覽器。",
    browserErrorAlreadyOpen: "這個帳號的指紋瀏覽器已經開啟了。",
    errorAccountBrowserOpen: "請先關閉這個帳號的指紋瀏覽器後再操作。",
    browserErrorSignInRunning: "這個帳號正在進行登入流程，請先完成或取消登入。",
    browserErrorRenewalRunning: "這個帳號正在執行託管續期，請等待續期完成。",
    browserErrorProvidersInvalid: "magpie 的 providers.json 格式無效，無法解析這個帳號的出口。",
    browserErrorProvidersUnreadable: "無法讀取 magpie 的 providers.json，暫時不能解析這個帳號的出口。",
    browserErrorInvalidExitUrl: "這個帳號設定的出口網址無效，請先在帳號詳情裡修正出口。",
    browserErrorExitMissing: "這個帳號綁定的出口已不在代理清單裡，請先在帳號詳情裡重新選擇出口。",
    browserErrorExitUnknown: "無法確定這個帳號應使用的出口，請在帳號詳情裡檢查出口設定。",
    browserErrorLaunchFailed: "指紋瀏覽器啟動失敗，可能是安裝目錄被佔用或檔案缺失。",
    browserErrorLaunchTimeout: "指紋瀏覽器啟動逾時。",
    browserErrorInvalidUrl: "不允許開啟這個頁面位址。",
  },
  ja: {
    title: "クリーンログイン",
    subtitle: "プロキシ IP とプロバイダーのログインを管理します。",
    guide: "使い方",
    guideTitle: "使い方",
    guideCopy: "初めてなら、この 11 項目で、空のページからアカウントのクリーンなログインまでをたどれます。",
    providers: "プロバイダー",
    proxies: "プロキシ IP",
    providersTitle: "プロバイダー",
    providersCopy: "対応プロバイダーと現在のログイン準備状況です。",
    providersEmptyTitle: "プロバイダーがありません",
    providersEmptyCopy: "ローカルサービスが準備できると、対応プロバイダーがここに表示されます。",
    providersSearchLabel: "検索",
    providersSearchPlaceholder: "名前・ID・プラグイン",
    providersSearchCount: "表示 {shown} / {total}",
    providersNoMatchTitle: "一致するプロバイダーがありません",
    providersNoMatchCopy: "短いキーワード、プロバイダーの ID、またはそのサインインを提供するプラグイン名で試してください。",
    providersMoreTitle: "その他のサブスクリプション",
    providersMoreHint: "残りのサブスクリプション提供元はここにすべて入ります。magpie 内蔵のものと、magpie 向けに作られ内蔵サインインと突き合わせ済みのプラグインです。",
    providersSourceMagpie: "magpie から取得した一覧",
    providersSourceLocal: "magpie の一覧を取得できず · ローカル一覧を使用",
    providersDiff: "両方 {both} · ローカルのみ {localOnly} · magpie のみ {magpieOnly}",
    providersDiffNone: "ローカル一覧は magpie と一致しています。",
    providersDiffUnavailable: "magpie のプロバイダー一覧を読み取れなかったため、差分を表示できません。",
    providerMethodsHeading: "インストール済みプラグインで見つかったログイン方法",
    providerMethodBrowserTag: "ブラウザー",
    providerMethodDeviceTag: "デバイスコード",
    providerMethodFormTag: "入力が必要",
    providerMethodLocalTag: "ローカルセッション",
    providerMethodKeyTag: "キー",
    providerMethodSecretTag: "トークンを貼り付け",
    providerMethodPendingTag: "確認待ち",
    providerMethodUnknownTag: "確認待ち",
    providerMethodNote: "ログイン方法は実際に開始してから確定します。開いたページが正です。",
    providerSourceLineHeading: "一覧の出所",
    providerSourceLocal: "ローカル登録",
    providerSourceMagpie: "magpie の一覧",
    providerSourcePlugins: "インストール済みプラグイン",
    providerSourceMarket: "magpie のマーケット",
    providerPluginsFound: "インストール済みプロバイダー {count} 件 · ブラウザーが必要 {browser} 件",
    providerPluginsScanning: "インストール済みプラグインをスキャン中…",
    providerPluginsUnavailable: "インストール済みプラグインをスキャンできません",
    providerPluginsFailed: "インストール済みプラグインのスキャンに失敗しました：{error}",
    providerPluginsScanTimedOut: "インストール済みプラグインのスキャンはまだ実行中です。ページを再読み込みすると結果が表示されます。",
    addAccount: "アカウントを追加",
    installPlugin: "プラグインをインストール",
    installingPlugin: "インストール中…",
    installPluginFailed: "インストール失敗",
    installPluginTimeout: "指定した時間内にインストールが終わりませんでした。もう一度試すか、問題を報告してください。",
    providerOriginPlugin: "プラグイン",
    providerOriginMagpie: "magpie 内蔵",
    providerOriginCatalog: "未インストール",
    reportIssue: "問題を報告",
    reportTitle: "問題を報告",
    reportCopy: "本文はすでに用意されています。クリックすると既定のブラウザで GitHub の新しい issue が開き、タイトルと本文が入力済みです。Create を押すだけで投稿できます。",
    reportNoteLabel: "補足（任意）",
    reportNoteHint: "見たこと、押したボタン、実際の結果。空のままでも送れます。",
    reportDraftLabel: "送信される内容",
    reportDraftHint: "アカウント、cookie、トークン、プロキシの資格情報は含まれません。",
    reportOpen: "ブラウザで開く",
    reportCopyBody: "本文をコピー",
    reportCancel: "キャンセル",
    reportPreparing: "本文を準備しています…",
    reportOpened: "ブラウザで開きました。タイトルと本文は入力済みなので、Create を押すだけで投稿できます。",
    reportCopied: "本文をコピーしました。",
    reportCopyFailed: "コピーできませんでした。上の本文を選択して手動でコピーしてください。",
    reportBuildFailed: "報告本文を作成できませんでした。",
    signInTitle: "アカウントを追加",
    signInCopy: "隔離されたブラウザーウィンドウを開きます。そこでログインすると、クリーンログインが得られた認証情報を magpie に書き込みます。",
    signInProxyLabel: "プロキシ IP",
    signInProxyDirect: "プロキシを使用しない（直接接続）",
    signInMethodLabel: "ログイン方法",
    signInMethodHint: "このプロバイダーには複数のログイン方法があります。使うものを選んでください。選び違うと別のサイトへログインしてしまいます。",
    signInInputChoose: "選択してください…",
    signInInputHint: "このログイン方法は開始前に次の入力が必要です。",
    signInStart: "ログインを開始",
    signInStarting: "開始しています…",
    signInOpened: "隔離されたブラウザーウィンドウでログインページを開きました。そのウィンドウでログインを完了してください。",
    signInNavigationWarning: "ブラウザーは開いていますが、ページが制限時間内に読み込めませんでした。開いているウィンドウで手動でログインを完了できます。",
    signInCancel: "ログインをキャンセル",
    signInClose: "閉じる",
    signInStateAuthorizing: "認可を取得しています…",
    signInStateWaiting: "ブラウザーでのログイン完了を待っています…",
    signInStateWaitingCode: "認証コードの入力を待っています…",
    signInStateFinishing: "認証情報を magpie に書き込んでいます…",
    signInStateDone: "完了",
    signInStateError: "失敗",
    signInStateCancelled: "キャンセル済み",
    signInCodePrompt: "認証コードを送信しました。ログインを完了するには下に入力してください。",
    signInCodeLabel: "認証コード",
    signInCodeSubmit: "コードを送信",
    signInNativePaste: "ページが magpie に戻れませんでした。最後に表示されたアドレスを下に貼り付けて完了してください。",
    signInNativePasteLabel: "ページのアドレス",
    signInNativeCode: "ページ上でこのコードを確認してください",
    signInCodeSubmitting: "送信中…",
    signInAccountKey: "アカウントキー",
    signInAccountLabel: "既存のIDでログインを継続",
    signInAccountHint: "このIDは独自のブラウザ指紋を保持します。継続すると新しい指紋ではなく同じ指紋が使われます。",
    signInRotateHint: "このIDに新しいブラウザ指紋を生成し、古いプロファイルを削除します。アカウントと認証情報は変わりません。",
    signInAccountNew: "新しいアカウント（新しい指紋）",
    signInDone: "ログインが完了し、認証情報を magpie に書き込みました。",
    signInDoneRotated: "新しい指紋でログインし、認証情報を magpie に書き込みました。",
    signInDoneKeptPin: "ログインは完了しました。このアカウントには保持された指紋があったため、そちらを再利用し、今回生成した指紋は破棄されました。置き換えるにはアカウント行の「指紋を更新」を使ってください。",
    signInCancelled: "ログインをキャンセルしました。",
    signInBusy: "すでにログインが進行中です。",
    identitiesLastSignedIn: "最終ログイン {time}",
    identitiesClearTitle: "このIDを消去しますか？",
    identitiesClearCopy: "「{name}」の保持されているブラウザ指紋とプロファイルを削除します。次回のログインでは新しい指紋が生成されます。",
    identitiesClearConfirm: "IDを消去",
    environmentTitle: "ログイン用ブラウザーの準備",
    environmentCopy: "クリーンログインは、ログインページが普段のブラウザーに残らないよう、一度だけ隔離されたブラウザーを準備します。「準備」を選ぶまでダウンロードは始まりません。",
    environmentSizeLabel: "ダウンロード",
    environmentSizeValue: "ダウンロード {size} · ディスク約 {extracted}",
    environmentDiskLabel: "空きディスク容量",
    environmentDiskValue: "空き {free} · 必要 {required}",
    environmentLocationLabel: "インストール先",
    environmentNote: "ブラウザーのファイルはこのプラグイン専用のキャッシュに保存され、共有の Camoufox キャッシュには書き込みません。",
    environmentChecksumVerified: "ダウンロードは公開された sha256 で検証済みです。",
    environmentChecksumUnverified: "ブラウザー URL を上書きし sha256 を指定していないため、ダウンロードは検証されません。",
    environmentBadgeMissing: "未インストール",
    environmentBadgeReady: "準備完了",
    environmentBadgePreparing: "準備中…",
    environmentBadgeError: "セットアップ失敗",
    environmentBadgeCancelled: "キャンセル済み",
    environmentProgress: "{percent}% · {received} / {total}",
    environmentPrepare: "ブラウザーを準備",
    environmentCancel: "キャンセル",
    environmentRetry: "再試行",
    errorInsufficientDisk: "ログイン用ブラウザーをインストールする空きディスク容量が不足しています。",
    errorInstallerUnavailable: "このインストールにはブラウザーランタイムがありません。",
    errorDownloadFailed: "ブラウザーのダウンロードに失敗しました。",
    errorRateLimited: "GitHub がダウンロードをレート制限しました。GITHUB_TOKEN またはブラウザー URL の上書きを設定して再試行してください。",
    errorExtractFailed: "ブラウザーのアーカイブを展開できませんでした。",
    errorEnvironmentUnknown: "ブラウザーのセットアップに失敗しました。",
    errorImpitNetwork:
      "ネイティブネットワークバインディング（impit）の自動ダウンロードまたは修復に失敗しました。ネットワークやプロキシを確認するか、CLEAN_LOGIN_IMPIT_REGISTRY を設定して再試行してください。",
    errorImpitChecksum:
      "ダウンロードしたネイティブネットワークバインディング（impit）が整合性チェックに失敗したためインストールされませんでした。再試行するか、プロキシ・ミラーや CLEAN_LOGIN_IMPIT_REGISTRY がダウンロードを書き換えていないか確認してください。",
    errorImpitInstallFailed:
      "ネイティブネットワークバインディング（impit）を自動修復またはディスクに書き込めませんでした。ディレクトリの権限を確認して再試行するか、CLEAN_LOGIN_IMPIT_REGISTRY を設定してプラグインを再インストールしてください。",
    errorImpitMissing:
      "このインストールにはネイティブネットワークバインディング（impit）がありません。プラグインを再インストール・更新するか、CLEAN_LOGIN_IMPIT_REGISTRY を設定して再試行してください。",
    errorImpitPlatformUnsupported:
      "ネイティブネットワークバインディング（impit）は現在のプラットフォーム／アーキテクチャ向けのビルド済みパッケージを提供していません。",
    proxiesTitle: "プロキシ IP",
    proxiesCopy: "アカウントは選択したプロキシ経由でログインし、リクエストを送ります。",
    proxiesEmptyTitle: "プロキシ IP がありません",
    proxiesEmptyCopy: "プロキシを追加して、プロバイダーにクリーンな出口を用意します。",
    addProxy: "プロキシを追加",
    testTargetLabel: "測定先",
    testTargetGeneric: "汎用（出口確認）",
    testTargetNote: "{target} · {host} への遅延を測定",
    testTargetHandshake: "TLS ハンドシェイクのみ測定 — このプロバイダは HTTP で応答しませんでした",
    connecting: "接続中…",
    ready: "ローカルサービスに接続しました",
    failed: "ローカルサービスを利用できません",
    retry: "再読み込み",
    name: "名前",
    type: "種類",
    host: "ホスト",
    port: "ポート",
    username: "ユーザー名",
    password: "パスワード",
    optional: "（任意）",
    addProxyTitle: "プロキシ IP を追加",
    editProxyTitle: "プロキシ IP を編集",
    proxyDialogCopy: "HTTP、HTTPS、SOCKS5 に対応しています。パスワードはローカルに保存され、再表示されません。",
    namePlaceholder: "シンガポール · 01",
    hostPlaceholder: "127.0.0.1",
    portPlaceholder: "1080",
    passwordKeepHint: "パスワードは保存済みです。空欄のままにすると変更しません。",
    testConnection: "接続テスト",
    testing: "テスト中…",
    save: "保存",
    saving: "保存中…",
    cancel: "キャンセル",
    close: "閉じる",
    statusUntested: "未テスト",
    statusTesting: "テスト中…",
    statusOk: "利用可能",
    statusError: "失敗",
    never: "なし",
    unknown: "不明",
    lastChecked: "最終テスト",
    exitIp: "出口 IP",
    colName: "名前",
    colAddress: "アドレス",
    colRegion: "地域",
    colStatus: "状態",
    colChecked: "最終テスト",
    colScore: "スコア",
    scoreAction: "スコア測定",
    scoring: "測定中…",
    scoreFailed: "スコア測定失敗",
    scoreBusy: "すでにスコア測定中です。",
    scoreStateLaunching: "ブラウザーを開いています…",
    scoreStateMeasuring: "Trust Score を読み取っています…",
    scoreStateDone: "スコアを保存しました。",
    scoreStateError: "スコア測定失敗",
    scoreNavigationFailed: "スコア測定用ブラウザーは開きましたが、ページが時間内に読み込まれませんでした。開いているウィンドウで続けるか、後でもう一度お試しください。",
    scoreStateCancelled: "スコア測定をキャンセルしました。",
    scoreCancel: "ウィンドウを閉じる",
    filterRegionLabel: "地域",
    filterAllRegions: "すべて",
    filterKeywordLabel: "タグ",
    filterAllKeywords: "すべて",
    filterLatencyLabel: "レイテンシ（ミリ秒）",
    filterLatencyMin: "最小",
    filterLatencyMax: "最大",
    filterReset: "リセット",
    filterCount: "表示 {shown} / {total}",
    filterNoMatch: "条件に一致するプロキシがありません。",
    regionUntested: "未テスト",
    test: "テスト",
    edit: "編集",
    delete: "削除",
    deleteTitle: "プロキシ IP を削除しますか？",
    deleteCopy: "「{name}」をプロキシ一覧から削除します。元に戻せません。",
    deleteConfirm: "削除",
    testSuccess: "接続成功 · 出口 {ip} · {region} · {latency} ms",
    testFailure: "接続失敗 · {error}",
    nameRequired: "名前を入力してください。",
    nameInvalid: "名前に使用できない文字が含まれています。",
    nameTooLong: "名前が長すぎます。",
    typeInvalid: "HTTP、HTTPS、SOCKS5 のいずれかを選択してください。",
    hostRequired: "ホストを入力してください。",
    hostInvalid: "ホストに空白や制御文字は使用できません。",
    hostTooLong: "ホストが長すぎます。",
    portInvalid: "ポートは 1 から 65535 の範囲で入力してください。",
    usernameInvalid: "ユーザー名に使用できない文字が含まれています。",
    usernameTooLong: "ユーザー名が長すぎます。",
    passwordInvalid: "パスワードに使用できない文字が含まれています。",
    passwordTooLong: "パスワードが長すぎます。",
    errorInvalidName: "名前を入力してください。",
    errorInvalidType: "HTTP、HTTPS、SOCKS5 のいずれかを選択してください。",
    errorInvalidHost: "有効なホストを入力してください。",
    errorInvalidPort: "ポートは 1 から 65535 の範囲で入力してください。",
    errorInvalidUsername: "ユーザー名が無効です。",
    errorInvalidPassword: "パスワードが無効です。",
    errorNameTaken: "同名のプロキシがすでに存在します。",
    errorNotFound: "このプロキシは存在しません。",
    errorInvalidJson: "リクエストが有効な JSON ではありません。",
    errorTooLarge: "リクエストが大きすぎます。",
    errorUnauthorized: "ローカルサービスのトークンが無効です。ページを再読み込みしてください。",
    errorForbidden: "ローカルサービスがリクエストを拒否しました。",
    errorInternal: "ローカルサービスがリクエストを完了できませんでした。",
    errorAccountNotFound: "このIDは存在しません。",
    errorAccountSignedIn: "このアカウントはまだサインイン中です。先に magpie でサインアウトしてください。",
    errorAccountAuthUnreadable: "サインイン中のアカウントを読み取れなかったため、何も変更しませんでした。",
    errorAccountInvalid: "このIDの指定が無効です。",
    errorAccountRetiredMissing: "このIDはこのプロバイダーに存在しません。",
    errorAccountMismatch: "サインインで返されたアカウントが選択したIDと異なるため、何も書き込みませんでした。",
    errorNetwork: "ローカルサービスに接続できません。",
    errorGeneric: "リクエストに失敗しました。",
    embedDenied: "このページは magpie 内でのみ動作します。",
    testTimeout: "接続がタイムアウトしました。",
    testRefused: "プロキシが接続を拒否しました。",
    testDns: "プロキシホストを解決できません。",
    testReset: "プロキシが接続を閉じました。",
    testProxyAuth: "プロキシ認証に失敗しました。",
    testTunnel: "プロキシがトンネルを拒否しました。",
    testEndpointHttp: "テスト先が HTTP エラーを返しました。",
    testEndpointJson: "テスト先が有効な JSON を返しませんでした。",
    testTls: "テスト先との安全な接続に失敗しました。",
    testSocksAuth: "SOCKS5 認証に失敗しました。",
    testSocksRefused: "SOCKS5 プロキシが接続を拒否しました。",
    testSocksHost: "SOCKS5 プロキシがテスト先に到達できません。",
    testSocksGeneral: "SOCKS5 プロキシが接続できません。",
    testUnknown: "このプロキシ経由でテスト先に到達できません。",
    accounts: "アカウント",
    accountsTitle: "アカウント",
    accountsCopy: "クリーンログインでログインした各アカウント、固定されたブラウザー指紋、who.1ms.dog による判定を表示します。",
    accountsRefresh: "再読み込み",
    accountsRefreshing: "再読み込み中…",
    accountsRefreshed: "{count} 件のアカウントを読み込みました。",
    accountsCleared: "IDを消去しました。",
    accountsImport: "インポート",
    accountsImportTitle: "クリーンログインからアカウントをインポート",
    accountsImportCopy: "このマシンにクリーンログインが保存しているアカウントを読み取ります。確認するまで何も書き込みません。既に存在するアカウントや再ログインできないアカウントはそのまま残ります。",
    accountsImportNew: "新規",
    accountsImportExisting: "既存",
    accountsImportSkipped: "スキップ",
    accountsImportReloginPlugin: "プラグインでログイン",
    accountsImportReloginNative: "ブラウザーでログイン",
    accountsImportReloginNone: "ログイン不要",
    accountsImportConfirm: "選択した項目をインポート",
    accountsImportCancel: "キャンセル",
    accountsImportBusy: "処理中…",
    accountsImported: "{count} 件のアカウントをインポートしました。",
    accountsImportFailed: "インポートに失敗しました。",
    accountsImportEmpty: "インポートできるアカウントが見つかりません。",
    accountsImportNothing: "少なくとも1つのアカウントを選択してください。",
    accountSearchLabel: "アカウントを検索",
    accountSearchPlaceholder: "アカウントを検索",
    accountSortLabel: "並び替え",
    accountSortLastLogin: "最近のログイン",
    accountProviderFilterLabel: "プロバイダーで絞り込む",
    accountProviderFilterHint: "プロバイダーを選ぶと、そのアカウントだけを表示します。",
    accountProviderAll: "すべてのプロバイダー",
    accountProviderMore: "その他のプロバイダー",
    accountProviderSearchLabel: "プロバイダーを検索",
    accountProviderSearchPlaceholder: "プロバイダー名または ID を検索...",
    accountProviderNoMatches: "「{query}」に一致するプロバイダーは見つかりませんでした",
    accountProviderUnknown: "不明なプロバイダー",
    accountFilterSummaryLabel: "適用中の絞り込み：",
    accountFilterSearchTag: "検索「{query}」",
    accountFilterReset: "絞り込みを解除",
    accountSortName: "アカウント名",
    accountSortProvider: "プロバイダー",
    accountSortGrade: "判定ランク",
    accountFilterLabel: "状態",
    accountFilterAll: "すべて",
    accountFilterSignedIn: "ログイン中",
    accountFilterSignedOut: "ログアウト済み",
    accountFilterCount: "{shown} / {total} 件を表示",
    accountEmpty: "アカウントがありません",
    accountEmptyCopy: "クリーンログインでログインすると、ここにアカウントが表示されます。",
    accountNoMatch: "条件に一致するアカウントがありません。",
    accountColName: "アカウント",
    accountColFingerprint: "指紋",
    accountColLastLogin: "最終ログイン",
    accountColCheck: "身元判定",
    accountColStatus: "状態",
    accountColActions: "操作",
    accountSignedIn: "ログイン中",
    accountSignedOut: "ログアウト済み · 身分を保持",
    accountCheckNone: "未判定",
    accountChecking: "判定中…",
    accountFingerprintPinned: "{time} に固定",
    accountFingerprintNone: "固定された指紋がありません",
    accountExitDirect: "直接接続",
    accountExitCustom: "カスタム出口",
    accountLastLoginAt: "{time} · {exit}",
    accountCheckExposure: "{count} 箇所で情報が漏れる可能性",
    accountRelogin: "再ログイン",
    accountReloginTitle: "このアカウントの保持された指紋を再利用し、新しい身分は生成しません。",
    accountRotate: "指紋を更新",
    accountRotateTitle: "このアカウントを新しいブラウザ指紋で再ログインします。古いプロファイルは削除され、アカウントと認証情報は残ります。",
    accountCheck: "判定",
    accountDetail: "詳細",
    accountClear: "身分を消去",
    accountCheckBusy: "すでに判定が進行中です。",
    gradeLegendLabel: "判定",
    gradeA: "クリーン · 使用可",
    gradeB: "使用可 · 痕跡あり",
    gradeC: "出口の変更を推奨",
    gradeD: "この出口は使わないでください",
    gradeDisclaimer: "これはサードパーティサイト who.1ms.dog の判定であり、プロバイダーのリスク管理結論でも、独自の指紋スコアでもありません。",
    gradeMeaningA: "クリーン：出口と身分が一致しており、使用できます。",
    gradeMeaningB: "使用可：プロキシは見えていますが、矛盾はありません。",
    gradeMeaningC: "出口の変更を推奨：身分と出口が一致しません。別の出口で再判定してください。",
    gradeMeaningD: "この出口は使わないでください：複数の矛盾があります。まず出口を変更してください。",
    accountDetailTitle: "アカウント",
    accountDetailProvider: "プロバイダー",
    accountDetailKey: "アカウントキー",
    accountDetailFingerprint: "指紋 ID",
    accountDetailPinnedAt: "固定日時",
    accountDetailLastLoginExit: "最終ログインの出口",
    accountDetailStatus: "状態",
    accountDetailNote: "メモ",
    accountDetailNoteSave: "メモを保存",
    accountDetailNoteSaving: "保存中…",
    accountDetailNoteHint: "メモはこのアカウントにのみ保存されます（最大 200 文字）。",
    accountDetailNoteEmpty: "メモはまだありません。",
    accountDetailSaved: "メモを保存しました。",
    accountDetailNoteTooLong: "メモが長すぎます。",
    accountDetailExitLabel: "出口アドレス",
    accountDetailExitHint: "magpie にこのアカウント専用の出口として保存されます。影響はこのアカウントだけで、判定時に選ぶ出口とは無関係です。",
    accountDetailExitSave: "出口を保存",
    accountDetailExitSaving: "保存中…",
    accountDetailExitSaved: "出口を保存しました。",
    accountDetailExitInherit: "プロバイダに従う（{exit}）",
    accountDetailExitDirect: "直接接続を強制",
    accountDetailExitCustom: "magpie のカスタム出口",
    accountDetailExitUnknownName: "このアカウントには magpie が認識できるユーザー名がないため、出口を個別に指定できず、プロバイダレベルの出口を使い続けます。",
    accountDetailExitReadFailed: "出口を読み取れませんでした：{message}",
    accountDetailSigninHint: "このアカウントはまだログイン中です。身分を消去する前に magpie でログアウトしてください。",
    accountDetailRetiredHint: "指紋とアカウントのプロファイルは一体です。身分を消去しない限り、再ログインでは同じ指紋が使われます。",
    accountDetailHistoryTitle: "判定履歴",
    accountDetailHistoryEmpty: "まだ判定していません。判定ではこの身分で who.1ms.dog を開きます。",
    accountDetailHistoryLine: "{grade} · {time} · {exit} · {exposure} 箇所の露出",
    accountDetailDismiss: "閉じる",
    accountHosting: "更新ホスティング",
    accountHostingTitle: "このアカウントがログインした時と同じフィンガープリントと同じ出口で、バックグラウンドで静かに更新します。デフォルトはオフ。",
    accountHostingOff: "更新ホスティング：オフ",
    accountHostingWatching: "更新ホスティング：オン",
    accountHostingRunning: "更新ホスティング：更新中…",
    accountHostingPaused: "更新ホスティング：一時停止",
    accountHostingDialogTitle: "更新ホスティング",
    accountHostingDialogCopy: "オンにすると、このアカウントの更新は Clean Login が引き受けます。認証情報の期限切れ前に、このアカウントの固定されたブラウザフィンガープリントとログイン時の出口を使ってバックグラウンドで再ログインし、新しい認証情報を magpie に書き戻します。ウィンドウは開きません。デフォルトはオフで、このアカウントだけに適用されます。",
    accountHostingStateLabel: "ホスティング",
    accountHostingNextLabel: "次の動作",
    accountHostingNextNone: "認証情報は有効です。期限切れ前に自動で更新されます",
    accountHostingNextOff: "託管がOFFのため、予定されません",
    hostingAlertText: "{count} 件のアカウントで託管が自動的にOFFになりました。確認してください",
    hostingAlertOpen: "確認する",
    hostingAlertDismiss: "閉じる",
    accountHostingNextAt: "{time}",
    accountHostingLastLabel: "前回の更新",
    accountHostingLastNone: "まだ更新していません",
    accountHostingLastOk: "{time} · 成功",
    accountHostingLastFailed: "{time} · 失敗",
    accountHostingLastCancelled: "{time} · キャンセル",
    accountHostingExitLabel: "使用する出口",
    accountHostingFingerprintLabel: "使用するフィンガープリント",
    accountHostingExpiresLabel: "認証情報の期限",
    accountHostingExpiresUnknown: "期限を読み取れません",
    accountHostingEnable: "ホスティングをオン",
    accountHostingDisable: "ホスティングをオフ",
    accountHostingRun: "今すぐ更新",
    accountHostingCancel: "更新を停止",
    accountHostingDismiss: "閉じる",
    accountHostingBusy: "ログインまたは更新がすでに進行中です。",
    accountHostingIneligible: "このアカウントは現在ホスティングをオンにできません。",
    accountHostingEnabledNotice: "このアカウントの更新ホスティングをオンにしました。",
    accountHostingDisabledNotice: "このアカウントの更新ホスティングをオフにしました。",
    accountHostingRunNotice: "バックグラウンドで更新を開始しました。",
    accountHostingPausedNotice: "更新にはあなたの操作が必要なため、ホスティングは自動的にオフになりました：{reason}",
    accountHostingGuardNote: "一度に実行される更新は1つだけで、手動のログインや身分チェックとも同時に動きません。試行は最低30分開けます。1日の上限はありません。有効期限の短い認証情報は1日に何度も更新が必要なためです。資格情報がまだ有効な間は、失敗してもバックオフして再試行するだけです。あなたの操作が必要な場合、または期限切れ後に失敗が続いた場合に自動的にオフになり、再度オンにするにはもう一度クリックが必要です。",
    accountHostingHistoryTitle: "更新履歴",
    accountHostingHistoryEmpty: "まだ更新履歴がありません。",
    accountHostingHistoryLine: "{time} · {outcome}",
    accountHostingOutcomeOk: "成功",
    accountHostingOutcomeError: "失敗",
    accountHostingOutcomeCancelled: "キャンセル",
    accountHostingReasonNotSignedIn: "このアカウントはサインアウトしています。まず magpie でログインしてください。",
    accountHostingReasonNotRenewable: "これは API キー認証情報で、更新するトークンがありません。",
    accountHostingReasonNoExpiry: "この認証情報に期限がないため、ホスティングは不要です。",
    accountHostingReasonIdentityMissing: "このアカウントには固定フィンガープリントがありません。まず Clean Login でログインしてください。",
    accountHostingReasonExitUnknown: "このアカウントがログインした出口が記録されていません。もう一度ログインしてください。",
    accountHostingReasonExitMissing: "ログイン時の出口がプロキシ一覧にもうありません。",
    accountHostingReasonNotHostable: "このプロバイダーのログインはあなた自身の回答（キャプチャ、デバイスコード、ワンタイムコード）が必要なため、バックグラウンドでは完了できません。",
    accountHostingReasonCallbackTimeout: "バックグラウンド更新はログイン完了を確認できませんでした。一度ご自身でログインしてください。",
    accountHostingReasonIdentityMismatch: "更新で得られたアカウントがこのフィンガープリントに固定されたアカウントと異なるため、書き戻しを拒否しました。",
    accountHostingReasonAccountNotFound: "このアカウントの記録が見つかりません。",
    accountHostingReasonNoBrowserMethod: "このプロバイダーにはブラウザで完了できるログイン方法がありません。",
    accountHostingReasonMethodNotFound: "このプロバイダーのログイン方法が変わりました。もう一度ログインしてください。",
    accountHostingReasonUnavailable: "ログインコントローラーが一時的に利用できません。",
    accountHostingReasonFailed: "更新に失敗しました：{message}",
    accountCheckFailedExit: "出口：{exit}",
    accountCheckTitle: "身元判定",
    accountCheckCopy: "このアカウント固有のブラウザー指紋で who.1ms.dog を開き、サイトの判定を読み取ります。",
    accountCheckProxyLabel: "プロキシ IP",
    accountCheckProxyDirect: "プロキシを使用しない（直接接続）",
    accountCheckProxyHint: "ログイン時の出口は記録されません。この判定ではここで選んだ出口を使います。",
    accountCheckTargetLabel: "対象サイト",
    accountCheckEtaLabel: "所要時間の目安",
    accountCheckEtaValue: "サイトの実際の応答に準じます",
    accountCheckExitLabel: "出口",
    accountCheckTimeLabel: "時刻",
    accountCheckGradeLabel: "ランク",
    accountCheckIdentityLabel: "使用する身分",
    accountCheckNote: "このサイトは埋め込みできません。クリーンログインが隔離ウィンドウを開き、判定を読み取って閉じます。",
    accountCheckStart: "判定を開始",
    accountCheckRunningOpening: "隔離ブラウザーを開いています…",
    accountCheckRunningReading: "サイトの判定を読み取っています…",
    accountCheckElapsed: "{seconds} 秒",
    accountCheckCancel: "判定をキャンセル",
    accountCheckCancelled: "判定はキャンセルされました。判定結果はありません。",
    accountCheckSummary: "who.1ms.dog の判定 · 出口 {exit} · {time}",
    accountCheckNoExposure: "サイトは矛盾を検出しませんでした",
    accountCheckResultNote: "判定はこのアカウントにのみ保存され、他へ送信されません。",
    accountCheckAgain: "再判定",
    accountCheckReexit: "別の出口で再判定",
    accountCheckDetails: "詳細",
    accountCheckFailedTitle: "今回の判定は完了しませんでした",
    accountCheckFailedDetail: "{reason}（出口：{exit}）",
    accountCheckFailedNoVerdict: "今回の判定は完了しなかったため、新しい判定は生成されませんでした。",
    accountCheckFailedKeepPrevious: "前回の判定は {grade} · {time}（{exit}）のままです。変更はありません。",
    accountCheckFailedNoPrevious: "このアカウントには判定記録がまだありません。",
    accountCheckRetry: "再試行",
    accountCheckChangeExit: "別の出口を選ぶ",
    accountCheckDismiss: "閉じる",
    checkErrorBrowserMissing: "隔離ブラウザーがありません。先にログイン用ブラウザーを準備してください。",
    checkErrorExecutableMissing: "ブラウザーの実行ファイルがありません。ログイン用ブラウザーを再準備してください。",
    checkErrorIdentityMissing: "このアカウントには固定された指紋がないため、判定を開始できません。",
    checkErrorLaunchFailed: "隔離ブラウザーが起動しませんでした。インストール先が使用中かファイルが不足している可能性があります。",
    checkErrorLaunchTimeout: "隔離ブラウザーの起動がタイムアウトしました。",
    checkErrorPageTimeout: "who.1ms.dog が時間内に判定を返しませんでした。サイトが遅いか、出口がリクエストを失った可能性があります。",
    checkErrorVerdictMissing: "who.1ms.dog から今回は判定を取得できませんでした。",
    checkErrorCancelled: "判定はキャンセルされたため、判定結果はありません。",
    checkErrorProxyNotFound: "選択したプロキシは存在しません。別の出口を選んでください。",
    checkErrorAccountNotFound: "このアカウントは存在しません。一覧を再読み込みしてください。",
    checkErrorCheckBusy: "すでに判定が進行中です。完了までお待ちください。",
    checkErrorInternal: "ローカルサービスがこの判定を完了できませんでした。",
    checkErrorUnknown: "判定結果が出る前に処理が停止しました。",
    errorInvalidNote: "メモが無効です。",
    toastNoteSaved: "メモを保存しました。",
    toastExitSaved: "出口を保存しました",
    toastCheckDone: "判定完了 · ランク {grade}。",
    toastCheckCancelled: "判定をキャンセルしました。",
    toastRefreshed: "アカウント一覧を更新しました。",
    assets: "資産",
    assetsTitle: "資産",
    assetsCopy: "このマシンに登録したメールアドレス・電話番号・ID です。",
    assetTotal: "{count} 件登録済み",
    assetAdd: "資産を登録",
    assetSearchLabel: "資産を検索",
    assetSearchPlaceholder: "アカウントまたはメモ",
    assetFilterLabel: "種類",
    assetFilterAll: "すべての種類",
    assetTypeGoogleMail: "Google メール",
    assetTypeMicrosoftMail: "Microsoft メール",
    assetTypeCnPhone: "中国本土の携帯番号",
    assetTypeAppleId: "Apple ID",
    assetColType: "種類",
    assetColAccount: "アカウント",
    assetColNote: "メモ",
    assetColCreated: "登録日時",
    assetColActions: "操作",
    assetEmpty: "資産はまだありません",
    assetEmptyCopy: "メールアドレス・電話番号・ID を登録するとここに表示されます。",
    assetNoMatch: "条件に一致する資産はありません。",
    assetEdit: "編集",
    assetDelete: "削除",
    assetDialogTitle: "資産を登録",
    assetDialogEditTitle: "資産を編集",
    assetDialogCopy: "種類を選び、アカウントを入力します。メモは任意です。",
    assetTypeLabel: "種類",
    assetAccountLabel: "アカウント",
    assetAccountPlaceholder: "name@mail.com または 13800138000",
    assetNoteLabel: "メモ",
    assetNoteHint: "最大 200 文字。",
    assetSave: "保存",
    assetSaving: "保存中…",
    assetCancel: "キャンセル",
    assetDeleteTitle: "資産を削除しますか？",
    assetDeleteCopy: "{account} を削除しますか？この操作は取り消せません。",
    assetDeleteConfirm: "削除",
    errorInvalidAssetType: "有効な資産の種類を選んでください。",
    errorAssetAccountRequired: "アカウントを入力してください。",
    errorInvalidAssetAccount: "このアカウントは選択した種類と一致しません。",
    errorInvalidAssetNote: "メモは 200 文字以内にしてください。",
    errorInvalidAssetBody: "リクエストが不完全です。",
    errorAssetNotFound: "この資産はもう存在しません。一覧を再読み込みしてください。",
    toastAssetSaved: "資産を保存しました。",
    toastAssetDeleted: "資産を削除しました。",
    assetLoadFailed: "資産を読み込めませんでした。",
    providersCategoryLabel: "分類",
    providersCatAll: "すべて",
    providersCatSignable: "ログイン可能",
    providersCatHasAccounts: "アカウントあり",
    providersCatCatalog: "カタログ",
    providersRefresh: "更新",
    providersRefreshed: "プロバイダー一覧を更新しました。",
    providerAccountsCount: "{count} 件",
    providerViewAccounts: "アカウントを見る ({count})",
    proxiesTestAll: "すべてテスト",
    proxiesTestingAll: "テスト中 {done}/{total}…",
    proxiesTestCancel: "テストを中止",
    proxiesTestAllDone: "{total} 件のプロキシをテストしました。",
    proxiesBulkOpen: "一括インポート",
    filterSearchLabel: "検索",
    filterSearchPlaceholder: "名前・ホスト・出口 IP",
    filterStatusLabel: "状態",
    filterStatusAll: "すべて",
    filterStatusOk: "利用可能",
    filterStatusError: "失敗",
    filterStatusUntested: "未テスト",
    filterUsageLabel: "使用状況",
    filterUsageAll: "すべて",
    filterUsageUsed: "使用中",
    filterUsageUnused: "未使用",
    proxySortLabel: "並び替え",
    proxySortDefault: "既定",
    proxySortLatency: "遅延",
    proxySortScore: "スコア",
    proxySortUsage: "使用数",
    proxySortName: "名前",
    proxyUsageCount: "{count} 件で使用",
    proxyUsageUnused: "未使用",
    proxyClearPassword: "保存済みのパスワードを削除",
    proxyBulkTitle: "プロキシの一括インポート",
    proxyBulkCopy: "1 行に 1 件ずつ入力してください（URL、host:port、host:port:user:pass、名前|URL）。",
    proxyBulkTypeLabel: "既定の種類",
    proxyBulkPrefixLabel: "名前の接頭辞",
    proxyBulkPrefixPlaceholder: "任意（例: SG）",
    proxyBulkInputLabel: "プロキシ一覧",
    proxyBulkPlaceholder: "127.0.0.1:7890\\nSG|10.0.0.2:1080:user:pass",
    proxyBulkSubmit: "インポート",
    proxyBulkSubmitting: "インポート中…",
    proxyBulkSummary: "解析結果: 追加 {ready} 件 · 重複 {duplicates} 件 · 無効 {invalid} 件（上限 {limit}）",
    proxyBulkSummaryTruncated: "解析結果: 追加 {ready} 件 · 重複 {duplicates} 件 · 無効 {invalid} 件（上限 {limit} 超過 {truncated} 件は省略）",
    proxyBulkEmpty: "有効なプロキシ行を 1 件以上入力してください。",
    proxyBulkDone: "{created} 件をインポートしました（重複 {skipped} 件・失敗 {errors} 件）。",
    proxyBulkErrorTooLarge: "一括入力は 100 KB 以内にしてください。",
    accountFilterHostingPaused: "更新停止中",
    accountFilterExpiringSoon: "間もなく期限切れ",
    accountExpiryExpired: "期限切れ",
    accountExpirySoon: "残り {hours} 時間",
    accountExpiryDays: "残り {days} 日",
    accountDetailEmail: "メール",
    accountDetailMethod: "ログイン方式",
    accountDetailExpiresAt: "有効期限",
    signInEgressWarning: "注意：{detail}",
    accountBrowserOpen: "ブラウザーを開く",
    accountBrowserClose: "ブラウザーを閉じる",
    accountBrowserOpening: "起動中…",
    accountBrowserClosing: "終了中…",
    accountBrowserOpenTitle: "このアカウントの固定フィンガープリントと現在の出口で分離ブラウザーを開きます。",
    accountBrowserCloseTitle: "このアカウントで開いているフィンガープリントブラウザーを閉じます。",
    accountBrowserNoFingerprintTitle: "このアカウントには固定フィンガープリントがまだありません。先にクリーンログインで一度ログインしてください。",
    accountBrowserStatusOpen: "ブラウザー起動中 · {exit}",
    accountBrowserClosed: "フィンガープリントブラウザー：閉じています",
    accountBrowserExitChanged: "出口が変更されました。反映するにはブラウザーを閉じて開き直してください。",
    toastBrowserOpened: "フィンガープリントブラウザーを開きました。",
    toastBrowserClosed: "フィンガープリントブラウザーを閉じました。",
    browserErrorIdentityMissing: "このアカウントには固定フィンガープリントがまだありません。先にクリーンログインで一度ログインしてください。",
    browserErrorExecutableMissing: "分離ブラウザーがまだ準備されていません。先にログイン用ブラウザーを準備してください。",
    browserErrorAlreadyOpen: "このアカウントのフィンガープリントブラウザーはすでに開いています。",
    errorAccountBrowserOpen: "続行する前に、このアカウントのフィンガープリントブラウザーを閉じてください。",
    browserErrorSignInRunning: "このアカウントのログイン処理が進行中です。先に完了するか中止してください。",
    browserErrorRenewalRunning: "このアカウントの自動更新が実行中です。完了するまでお待ちください。",
    browserErrorProvidersInvalid: "magpie の providers.json が不正なため、このアカウントの出口を解決できませんでした。",
    browserErrorProvidersUnreadable: "magpie の providers.json を読み取れず、このアカウントの出口を解決できませんでした。",
    browserErrorInvalidExitUrl: "このアカウントに設定されている出口 URL が無効です。先にアカウント詳細で出口を修正してください。",
    browserErrorExitMissing: "このアカウントに設定された出口はプロキシ一覧に見つかりません。アカウント詳細で別の出口を選んでください。",
    browserErrorExitUnknown: "このアカウントが使用する出口を特定できませんでした。アカウント詳細で出口設定を確認してください。",
    browserErrorLaunchFailed: "フィンガープリントブラウザーを起動できませんでした。インストール先が使用中か、ファイルが不足している可能性があります。",
    browserErrorLaunchTimeout: "フィンガープリントブラウザーの起動がタイムアウトしました。",
    browserErrorInvalidUrl: "指定されたページアドレスは許可されていません。",
  },
};

function languageOf(lang) {
  const parts = String(lang || "en").toLowerCase().replaceAll("_", "-").split("-");
  if (parts[0] === "zh") {
    return parts.includes("hant") ||
      (!parts.includes("hans") && parts.some((part) => ["tw", "hk", "mo"].includes(part)))
      ? "zh-Hant"
      : "zh-Hans";
  }
  return parts[0];
}

const query = new URLSearchParams(location.search);
const langKey = languageOf(query.get("lang") || navigator.language);
const text = messages[langKey] || messages.en;
document.documentElement.lang = messages[langKey] ? langKey : "en";

// The management UI only exists inside magpie: its launcher frame navigates
// here from an opaque-origin sandbox, so a live page is always framed and
// always opaque-origin itself. The document embeds the per-process API token,
// so a page loaded any other way -- a plain browser tab, or a readable
// (non-sandboxed) foreign iframe -- is given a stub instead of a working UI.
if (
  !embedAllowed({
    top: window.top,
    self: window,
    origin: window.origin,
    ancestorOrigins: location.ancestorOrigins,
    // location.origin is the URL's origin even inside the sandbox
    // ("magpie web" serves this UI on the window's own origin); window.origin
    // above reports "null" there and is checked separately.
    pageOrigin: location.origin,
  })
) {
  const shell = document.querySelector(".shell");
  if (shell) shell.hidden = true;
  const denied = document.getElementById("embed-denied");
  if (denied) {
    denied.textContent = text.embedDenied;
    denied.hidden = false;
  }
  throw new Error(text.embedDenied);
}

// The launcher passes the window theme it read from magpie. Fall back to the
// OS preference when there is none, so a plain browser visit still looks right.
const theme = query.get("theme");
if (theme === "dark" || theme === "light") {
  document.documentElement.dataset.theme = theme;
} else if (
  document.documentElement.dataset.theme !== "dark" &&
  document.documentElement.dataset.theme !== "light"
) {
  // The magpie host may already have injected data-theme on <html>; keep that
  // choice and only fall back to the OS preference when nothing is set.
  document.documentElement.dataset.theme =
    window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
}

// That covers the theme at open time. magpie keeps posting { event: "theme" }
// to this frame whenever its own switch moves, so follow it for as long as the
// page is open instead of keeping the colour it was opened with.
followHostTheme();

const token = document.querySelector('meta[name="clean-login-token"]')?.content || "";
const byId = (id) => document.getElementById(id);

let proxies = [];
const rowTests = new Map();
// Probe targets come from GET /api/proxy-targets. The empty id is the generic
// exit check, which is also the default: with no target chosen every test
// behaves exactly as it did before this picker existed.
let proxyTargets = EMPTY_TARGETS;
let selectedTestTarget = "";
let proxyTargetGeneration = 0;
const PROXY_TARGET_RETRY_MAX = 8;
const PROXY_TARGET_RETRY_MS = 1500;
// Filter state is per document and never persisted: magpie mounts the page in
// an opaque-origin sandbox frame where web storage is not available.
const proxyFilter = {
  regions: new Set(),
  keywords: new Set(),
  minLatency: "",
  maxLatency: "",
  search: "",
  status: "all",
  usage: "all",
};
let proxySort = "default";
let bulkTestController = null;
let bulkTestActive = false;
let bulkTestDone = 0;
let bulkTestTotal = 0;
let proxyBulkBusy = false;
let providerCategory = "all";
let providersRefreshing = false;
let renderedProviderCounts = {};
let scoreJob = null;
let scoreStarting = false;
let scoreStartingId = "";
let scoreCancelling = false;
let scoreBrowserOpen = false;
let scoreNotice = "";
let scoreNoticeKind = "";
let scoreTimer = null;
const confirmController = createConfirmController();
// What the confirm dialog is about to delete: a proxy row or an account
// identity. The dialog is shared, so the kind is remembered with the target.
let confirmKind = "proxy";
let pendingIdentity = null;
let dialogContext = null;
let deleting = false;
let environment = null;
let environmentJob = null;
let environmentRequestError = "";
let environmentBusy = false;
let environmentTimer = null;
// The account identities the service knows about (GET /api/accounts). An
// identity is one account directory with its pinned fingerprint; the list
// never carries a path or a credential.
let accountIdentities = [];
let accountIdentitiesError = "";
let clearingAccount = false;
// The asset registry (GET /api/assets): mailboxes, phone numbers and IDs kept
// on this machine. Its view state lives only in this document, like the proxy
// filters and the account table.
let assets = [];
let assetsError = "";
let assetQuery = "";
let assetFilterType = "all";
// The dialog context: null while adding, or the row being edited. `saving`
// guards re-entry so a double click cannot post twice.
let assetDialogContext = null;
let assetSaving = false;
let assetDeleteContext = null;
let assetDeleting = false;
// The accounts table is the unified GET /api/accounts list; it is never
// seeded with local rows. Its view state lives only in this document, like
// the proxy filters.
let providerCatalog = [];
// What the Providers tab is currently being narrowed to. Kept here so a data
// refresh re-renders the same search instead of silently widening the list.
let providerQuery = "";
let accountQuery = "";
let accountFilter = "all";
let accountSort = "lastLogin";
// The provider the accounts table is narrowed to. Kept here for the same reason
// as providerQuery: a data refresh must re-render the same selection instead of
// silently widening the list back to every account.
let accountProvider = ALL_PROVIDERS;
// What the collapsed provider catalog is being narrowed to. It is transient:
// choosing a provider closes the panel and clears this, so reopening it always
// starts from the full list.
let accountProviderQuery = "";
let accountProviderPanelOpen = false;
let accountsNotice = "";
let importPlan = null;
let importBusy = false;
let checkProxies = [];
let accountCheckContext = null;
let accountCheckTimer = null;
let accountCheckTicker = null;
let accountDetailContext = null;
let noteSaving = false;
// The per-account exit shown in the detail dialog: the last server answer,
// the node list this dialog offers, and whether a save is in flight.
let accountDetailExit = null;
let detailExitProxies = [];
let exitSaving = false;
// The detail dialog probes its candidate exits in the background so the picker
// shows live latency, just like the sign-in dialog. Closing the dialog cancels
// whatever is still queued or in flight.
const detailExitTesting = new Set();
const detailExitProxyGuard = createRequestGuard();
let detailExitController = null;
// Which account's picker the current <select> contents belong to. The element
// is static markup, so without this a value left by the previous dialog would
// look like a fresh user choice when the next account opens.
let detailExitRenderedFor = null;
// Per-account pending browser action ("opening" | "closing") keyed by
// `${provider}\u0000${key}` so concurrent opens/closes on different accounts
// stay independent while preventing double clicks on the same account.
const accountBrowserBusy = new Map();
const detailBrowserGuard = createRequestGuard();
// The hosting dialog polls only while it is open, and only for the one account
// it was opened for. Nothing polls on the user's behalf in the background.
let accountHostingContext = null;
let accountHostingTimer = null;
let accountHostingBusy = false;
const ACCOUNT_HOSTING_POLL_MS = 1500;
const ACCOUNT_CHECK_POLL_MS = 800;
const ACCOUNT_CHECK_VISUAL_MS = 90_000;
const NOTE_MAX_LENGTH = 200;

const errorKeys = {
  signed_in: "errorAccountSignedIn",
  browser_open: "errorAccountBrowserOpen",
  auth_unreadable: "errorAccountAuthUnreadable",
  retired_missing: "errorAccountRetiredMissing",
  identity_mismatch: "errorAccountMismatch",
  invalid_account: "errorAccountInvalid",
  invalid_name: "errorInvalidName",
  name_taken: "errorNameTaken",
  invalid_type: "errorInvalidType",
  invalid_host: "errorInvalidHost",
  invalid_port: "errorInvalidPort",
  invalid_username: "errorInvalidUsername",
  invalid_password: "errorInvalidPassword",
  not_found: "errorNotFound",
  invalid_json: "errorInvalidJson",
  payload_too_large: "errorTooLarge",
  bulk_too_large: "proxyBulkErrorTooLarge",
  unauthorized: "errorUnauthorized",
  forbidden: "errorForbidden",
  internal: "errorInternal",
  network: "errorNetwork",
};

const testErrorKeys = {
  timeout: "testTimeout",
  refused: "testRefused",
  dns: "testDns",
  reset: "testReset",
  proxy_auth: "testProxyAuth",
  proxy_tunnel: "testTunnel",
  endpoint_http: "testEndpointHttp",
  endpoint_json: "testEndpointJson",
  tls: "testTls",
  socks_auth: "testSocksAuth",
  socks_refused: "testSocksRefused",
  socks_host: "testSocksHost",
  socks_general: "testSocksGeneral",
  invalid_endpoint: "testEndpointJson",
  unknown: "testUnknown",
};

function apiErrorText(error) {
  const code = error?.code;
  // The proxy store returns one code for every name failure ("Name is
  // required.", "...too long.", "Name must not contain < or >."). A single
  // localized string cannot say which one happened, so the server's own
  // message is the honest answer whenever it exists.
  if (code === "invalid_name" && error?.serverMessage) return String(error.serverMessage);
  return text[errorKeys[code]] || text.errorGeneric;
}

// The account routes reuse some codes (`not_found`) with an account-specific
// meaning, so they get their own map instead of the proxy wording.
const accountErrorKeys = {
  not_found: "errorAccountNotFound",
  signed_in: "errorAccountSignedIn",
  browser_open: "errorAccountBrowserOpen",
  auth_unreadable: "errorAccountAuthUnreadable",
  invalid_account: "errorAccountInvalid",
  retired_missing: "errorAccountRetiredMissing",
  identity_mismatch: "errorAccountMismatch",
};

function accountErrorText(error) {
  return text[accountErrorKeys[error?.code]] || serverErrorText(error);
}

const impitErrorKeys = {
  impit_missing: "errorImpitMissing",
  impit_package_missing: "errorImpitMissing",
  impit_platform_unsupported: "errorImpitPlatformUnsupported",
  impit_registry_unreachable: "errorImpitNetwork",
  impit_download_failed: "errorImpitNetwork",
  impit_integrity_mismatch: "errorImpitChecksum",
  impit_checksum_mismatch: "errorImpitChecksum",
  impit_install_failed: "errorImpitInstallFailed",
  impit_heal_failed: "errorImpitInstallFailed",
};

function impitErrorText(code) {
  if (typeof code !== "string" || !code.startsWith("impit_")) return "";
  return text[impitErrorKeys[code]] || text.errorImpitInstallFailed;
}

const accountBrowserErrorKeys = {
  not_found: "errorAccountNotFound",
  identity_missing: "browserErrorIdentityMissing",
  executable_missing: "browserErrorExecutableMissing",
  browser_missing: "browserErrorExecutableMissing",
  runtime_missing: "browserErrorExecutableMissing",
  impit_missing: "errorImpitMissing",
  impit_package_missing: "errorImpitMissing",
  impit_platform_unsupported: "errorImpitPlatformUnsupported",
  impit_registry_unreachable: "errorImpitNetwork",
  impit_download_failed: "errorImpitNetwork",
  impit_integrity_mismatch: "errorImpitChecksum",
  impit_checksum_mismatch: "errorImpitChecksum",
  impit_install_failed: "errorImpitInstallFailed",
  impit_heal_failed: "errorImpitInstallFailed",
  browser_already_open: "browserErrorAlreadyOpen",
  browser_open: "errorAccountBrowserOpen",
  signin_running: "browserErrorSignInRunning",
  renewal_running: "browserErrorRenewalRunning",
  providers_invalid: "browserErrorProvidersInvalid",
  providers_unreadable: "browserErrorProvidersUnreadable",
  invalid_exit_url: "browserErrorInvalidExitUrl",
  exit_missing: "browserErrorExitMissing",
  exit_unknown: "browserErrorExitUnknown",
  launch_failed: "browserErrorLaunchFailed",
  launch_timeout: "browserErrorLaunchTimeout",
  invalid_url: "browserErrorInvalidUrl",
};

function accountBrowserErrorText(error) {
  return (
    text[accountBrowserErrorKeys[error?.code]] ||
    impitErrorText(error?.code) ||
    serverErrorText(error)
  );
}

// The asset routes report their own codes. `not_found` means an asset row, not
// an account, so it gets its own wording instead of the shared proxy text.
const assetErrorKeys = {
  invalid_type: "errorInvalidAssetType",
  account_required: "errorAssetAccountRequired",
  invalid_account: "errorInvalidAssetAccount",
  invalid_note: "errorInvalidAssetNote",
  invalid_body: "errorInvalidAssetBody",
  not_found: "errorAssetNotFound",
};

function assetErrorText(error) {
  return text[assetErrorKeys[error?.code]] || serverErrorText(error);
}

function testErrorText(result) {
  return text[testErrorKeys[result?.errorCode]] || result?.error || text.testUnknown;
}

// The score lifecycle has its own codes. `navigation_failed` needs a localised
// explanation; anything else keeps showing the raw host text.
const scoreErrorKeys = {
  navigation_failed: "scoreNavigationFailed",
};

function scoreReason(view) {
  const label = text[scoreErrorKeys[view?.errorCode]] || "";
  return [label, view?.error].filter(Boolean).join(" · ");
}

// A live warning is not an error: waiting-login and measuring stay active, and
// the user is told the open browser can still be used. Only the known code is
// localised; the raw host message is never shown here.
const NAVIGATION_WARNING_CODE = "navigation_failed";

function navigationWarningText(warning, key) {
  return warning?.code === NAVIGATION_WARNING_CODE ? text[key] : "";
}

const environmentErrorKeys = {
  insufficient_disk: "errorInsufficientDisk",
  installer_unavailable: "errorInstallerUnavailable",
  impit_missing: "errorImpitMissing",
  impit_package_missing: "errorImpitMissing",
  impit_platform_unsupported: "errorImpitPlatformUnsupported",
  impit_registry_unreachable: "errorImpitNetwork",
  impit_download_failed: "errorImpitNetwork",
  impit_integrity_mismatch: "errorImpitChecksum",
  impit_checksum_mismatch: "errorImpitChecksum",
  impit_install_failed: "errorImpitInstallFailed",
  impit_heal_failed: "errorImpitInstallFailed",
  download_failed: "errorDownloadFailed",
  rate_limited: "errorRateLimited",
  extract_failed: "errorExtractFailed",
  checksum_mismatch: "errorDownloadFailed",
  install_failed: "errorDownloadFailed",
  unknown: "errorEnvironmentUnknown",
};

function environmentErrorText(code) {
  return text[environmentErrorKeys[code]] || impitErrorText(code) || text.errorEnvironmentUnknown;
}

function applyText() {
  document.title = text.title;
  byId("page-title").textContent = text.title;
  byId("page-subtitle").textContent = text.subtitle;
  byId("tab-providers-label").textContent = text.providers;
  byId("tab-proxies-label").textContent = text.proxies;
  byId("rail-providers-label").textContent = text.providers;
  byId("rail-proxies-label").textContent = text.proxies;
  byId("rail-accounts-label").textContent = text.accounts;
  byId("tab-guide-label").textContent = text.guide;
  byId("rail-guide-label").textContent = text.guide;
  byId("guide-title").textContent = text.guideTitle;
  byId("guide-copy").textContent = text.guideCopy;
  byId("providers-title").textContent = text.providersTitle;
  byId("providers-copy").textContent = text.providersCopy;
  byId("providers-empty-title").textContent = text.providersEmptyTitle;
  byId("providers-empty-copy").textContent = text.providersEmptyCopy;
  byId("providers-more-title").textContent = text.providersMoreTitle;
  byId("providers-more-hint").textContent = text.providersMoreHint;
  byId("providers-search-label").textContent = text.providersSearchLabel;
  byId("providers-search").placeholder = text.providersSearchPlaceholder;
  byId("environment-title").textContent = text.environmentTitle;
  byId("environment-copy").textContent = text.environmentCopy;
  byId("environment-size-label").textContent = text.environmentSizeLabel;
  byId("environment-disk-label").textContent = text.environmentDiskLabel;
  byId("environment-location-label").textContent = text.environmentLocationLabel;
  byId("environment-badge").textContent = text.environmentBadgeMissing;
  byId("environment-prepare").textContent = text.environmentPrepare;
  byId("environment-cancel").textContent = text.environmentCancel;
  byId("environment-retry").textContent = text.environmentRetry;
  byId("proxies-title").textContent = text.proxiesTitle;
  byId("proxies-copy").textContent = text.proxiesCopy;
  byId("proxies-empty-title").textContent = text.proxiesEmptyTitle;
  byId("proxies-empty-copy").textContent = text.proxiesEmptyCopy;
  byId("add-proxy-label").textContent = text.addProxy;
  byId("test-target-label").textContent = text.testTargetLabel;
  byId("add-proxy-empty").textContent = text.addProxy;
  byId("retry").textContent = text.retry;
  byId("col-name").textContent = text.colName;
  byId("col-address").textContent = text.colAddress;
  byId("col-region").textContent = text.colRegion;
  byId("col-status").textContent = text.colStatus;
  byId("col-checked").textContent = text.colChecked;
  byId("col-score").textContent = text.colScore;
  byId("filter-region-label").textContent = text.filterRegionLabel;
  byId("filter-keyword-label").textContent = text.filterKeywordLabel;
  byId("filter-latency-label").textContent = text.filterLatencyLabel;
  byId("filter-latency-min").placeholder = text.filterLatencyMin;
  byId("filter-latency-max").placeholder = text.filterLatencyMax;
  byId("filter-latency-min").setAttribute("aria-label", text.filterLatencyMin);
  byId("filter-latency-max").setAttribute("aria-label", text.filterLatencyMax);
  byId("filter-reset").textContent = text.filterReset;
  byId("score-cancel").textContent = text.scoreCancel;
  byId("label-name").textContent = text.name;
  byId("label-type").textContent = text.type;
  byId("label-port").textContent = text.port;
  byId("label-host").textContent = text.host;
  byId("username-label").textContent = text.username;
  byId("password-label").textContent = text.password;
  byId("username-optional").textContent = text.optional;
  byId("password-optional").textContent = text.optional;
  byId("proxy-name").placeholder = text.namePlaceholder;
  byId("proxy-host").placeholder = text.hostPlaceholder;
  byId("proxy-port").placeholder = text.portPlaceholder;
  byId("proxy-dialog-title").textContent = text.addProxyTitle;
  byId("proxy-dialog-copy").textContent = text.proxyDialogCopy;
  byId("test-proxy").textContent = text.testConnection;
  byId("proxy-cancel").textContent = text.cancel;
  byId("save-proxy").textContent = text.save;
  byId("proxy-close").setAttribute("aria-label", text.close);
  byId("confirm-title").textContent = text.deleteTitle;
  byId("confirm-copy").textContent = "";
  byId("confirm-cancel").textContent = text.cancel;
  byId("confirm-action").textContent = text.deleteConfirm;
  byId("confirm-close").setAttribute("aria-label", text.close);
  byId("signin-title").textContent = text.signInTitle;
  byId("signin-copy").textContent = text.signInCopy;
  byId("signin-proxy-label").textContent = text.signInProxyLabel;
  byId("signin-method-label").textContent = text.signInMethodLabel;
  byId("signin-code-label").textContent = text.signInCodeLabel;
  byId("signin-submit-code").textContent = text.signInCodeSubmit;
  byId("signin-start").textContent = text.signInStart;
  byId("signin-cancel").textContent = text.signInCancel;
  byId("signin-close").setAttribute("aria-label", text.signInClose);
  byId("signin-close-footer").textContent = text.signInClose;
  byId("report-title").textContent = text.reportTitle;
  byId("report-copy").textContent = text.reportCopy;
  byId("report-note-label").textContent = text.reportNoteLabel;
  byId("report-note-hint").textContent = text.reportNoteHint;
  byId("report-draft-label").textContent = text.reportDraftLabel;
  byId("report-draft-hint").textContent = text.reportDraftHint;
  byId("report-open").textContent = text.reportOpen;
  byId("report-copy-body").textContent = text.reportCopyBody;
  byId("report-cancel").textContent = text.reportCancel;
  byId("report-close").setAttribute("aria-label", text.close);
  byId("signin-account-label").textContent = text.signInAccountLabel;
  byId("signin-account-hint").textContent = text.signInAccountHint;
  // --- accounts tab / panel ---
  byId("tab-accounts-label").textContent = text.accounts;
  byId("accounts-title").textContent = text.accountsTitle;
  byId("accounts-copy").textContent = text.accountsCopy;
  byId("accounts-refresh").textContent = text.accountsRefresh;
  byId("accounts-import").textContent = text.accountsImport;
  byId("accounts-import-title").textContent = text.accountsImportTitle;
  byId("accounts-import-copy").textContent = text.accountsImportCopy;
  byId("accounts-import-confirm").textContent = text.accountsImportConfirm;
  byId("accounts-import-cancel").textContent = text.accountsImportCancel;
  byId("account-search-label").textContent = text.accountSearchLabel;
  byId("account-search").placeholder = text.accountSearchPlaceholder;
  byId("account-search").setAttribute("aria-label", text.accountSearchLabel);
  byId("account-sort-label").textContent = text.accountSortLabel;
  byId("account-sort-last-login").textContent = text.accountSortLastLogin;
  byId("account-sort-name").textContent = text.accountSortName;
  byId("account-sort-provider").textContent = text.accountSortProvider;
  byId("account-sort-grade").textContent = text.accountSortGrade;
  byId("account-filter-label").textContent = text.accountFilterLabel;
  byId("account-filter-reset").textContent = text.accountFilterReset;
  byId("account-provider-filter-label").textContent = text.accountProviderFilterLabel;
  byId("account-provider-filter-hint").textContent = text.accountProviderFilterHint;
  byId("account-provider-more-label").textContent = text.accountProviderMore;
  byId("account-provider-search-label").textContent = text.accountProviderSearchLabel;
  byId("account-provider-search").placeholder = text.accountProviderSearchPlaceholder;
  byId("account-provider-search").setAttribute("aria-label", text.accountProviderSearchLabel);
  byId("account-provider-more-toggle").setAttribute("aria-label", text.accountProviderMore);
  byId("account-filter-all-label").textContent = text.accountFilterAll;
  byId("account-filter-signed-in-label").textContent = text.accountFilterSignedIn;
  byId("account-filter-signed-out-label").textContent = text.accountFilterSignedOut;
  byId("accounts-empty-title").textContent = text.accountEmpty;
  byId("accounts-empty-copy").textContent = text.accountEmptyCopy;
  for (const [id, label] of [
    ["account-col-name", text.accountColName],
    ["account-col-fingerprint", text.accountColFingerprint],
    ["account-col-last-login", text.accountColLastLogin],
    ["account-col-check", text.accountColCheck],
    ["account-col-status", text.accountColStatus],
    ["account-col-actions", text.accountColActions],
  ]) {
    byId(id).textContent = label;
    byId(id).setAttribute("data-label", label);
  }
  byId("grade-legend-label").textContent = text.gradeLegendLabel;
  byId("grade-a").textContent = text.gradeA;
  byId("grade-b").textContent = text.gradeB;
  byId("grade-c").textContent = text.gradeC;
  byId("grade-d").textContent = text.gradeD;
  byId("grade-disclaimer").textContent = text.gradeDisclaimer;
  // --- account detail dialog ---
  byId("account-detail-note-label").textContent = text.accountDetailNote;
  byId("account-detail-note-hint").textContent = text.accountDetailNoteHint;
  byId("account-detail-history-title").textContent = text.accountDetailHistoryTitle;
  byId("account-detail-dismiss").textContent = text.accountDetailDismiss;
  byId("account-detail-browser").textContent = text.accountBrowserOpen;
  byId("account-detail-check").textContent = text.accountCheckStart;
  byId("account-detail-note-save").textContent = text.accountDetailNoteSave;
  byId("account-detail-exit-label").textContent = text.accountDetailExitLabel;
  byId("account-detail-exit-hint").textContent = text.accountDetailExitHint;
  byId("account-detail-exit-save").textContent = text.accountDetailExitSave;
  byId("account-detail-close").setAttribute("aria-label", text.accountDetailDismiss);
  // --- account hosting dialog ---
  byId("account-hosting-title").textContent = text.accountHostingDialogTitle;
  byId("account-hosting-copy").textContent = text.accountHostingDialogCopy;
  byId("account-hosting-guard").textContent = text.accountHostingGuardNote;
  byId("account-hosting-history-title").textContent = text.accountHostingHistoryTitle;
  byId("account-hosting-dismiss").textContent = text.accountHostingDismiss;
  byId("hosting-alert-open").textContent = text.hostingAlertOpen;
  byId("hosting-alert-dismiss").textContent = text.hostingAlertDismiss;
  byId("account-hosting-close").setAttribute("aria-label", text.accountHostingDismiss);
  byId("account-hosting-toggle").textContent = text.accountHostingEnable;
  byId("account-hosting-run").textContent = text.accountHostingRun;
  byId("account-hosting-cancel").textContent = text.accountHostingCancel;
  // --- account check dialog ---
  byId("account-check-title").textContent = text.accountCheckTitle;
  byId("account-check-close").setAttribute("aria-label", text.accountCheckDismiss);
  byId("account-check-proxy-label").textContent = text.accountCheckProxyLabel;
  byId("account-check-proxy-hint").textContent = text.accountCheckProxyHint;
  byId("account-check-target-label").textContent = text.accountCheckTargetLabel;
  byId("account-check-eta-label").textContent = text.accountCheckEtaLabel;
  byId("account-check-eta-value").textContent = text.accountCheckEtaValue;
  byId("account-check-identity-label").textContent = text.accountCheckIdentityLabel;
  byId("account-check-note").textContent = text.accountCheckNote;
  byId("account-check-grade-label").textContent = text.accountCheckGradeLabel;
  byId("account-check-exit-label").textContent = text.accountCheckExitLabel;
  byId("account-check-time-label").textContent = text.accountCheckTimeLabel;
  byId("account-check-result-note").textContent = text.accountCheckResultNote;
  byId("account-check-start").textContent = text.accountCheckStart;
  byId("account-check-again").textContent = text.accountCheckAgain;
  byId("account-check-reexit").textContent = text.accountCheckReexit;
  byId("account-check-details").textContent = text.accountCheckDetails;
  byId("account-check-retry").textContent = text.accountCheckRetry;
  byId("account-check-change-exit").textContent = text.accountCheckChangeExit;
  byId("account-check-cancel").textContent = text.accountCheckCancel;
  byId("account-check-dismiss").textContent = text.accountCheckDismiss;
  // --- assets tab / panel ---
  byId("tab-assets-label").textContent = text.assets;
  byId("rail-assets-label").textContent = text.assets;
  byId("assets-title").textContent = text.assetsTitle;
  byId("assets-copy").textContent = text.assetsCopy;
  byId("asset-add-label").textContent = text.assetAdd;
  byId("asset-add-empty").textContent = text.assetAdd;
  byId("asset-search-label").textContent = text.assetSearchLabel;
  byId("asset-search").placeholder = text.assetSearchPlaceholder;
  byId("asset-search").setAttribute("aria-label", text.assetSearchLabel);
  byId("asset-filter-label").textContent = text.assetFilterLabel;
  byId("asset-filter-all").textContent = text.assetFilterAll;
  for (const [id, value] of [
    ["asset-type-google-mail", text.assetTypeGoogleMail],
    ["asset-type-microsoft-mail", text.assetTypeMicrosoftMail],
    ["asset-type-cn-phone", text.assetTypeCnPhone],
    ["asset-type-apple-id", text.assetTypeAppleId],
    ["asset-type-option-google-mail", text.assetTypeGoogleMail],
    ["asset-type-option-microsoft-mail", text.assetTypeMicrosoftMail],
    ["asset-type-option-cn-phone", text.assetTypeCnPhone],
    ["asset-type-option-apple-id", text.assetTypeAppleId],
  ]) {
    byId(id).textContent = value;
  }
  for (const [id, label] of [
    ["asset-col-type", text.assetColType],
    ["asset-col-account", text.assetColAccount],
    ["asset-col-note", text.assetColNote],
    ["asset-col-created", text.assetColCreated],
    ["asset-col-actions", text.assetColActions],
  ]) {
    byId(id).textContent = label;
    byId(id).setAttribute("data-label", label);
  }
  byId("assets-empty-title").textContent = text.assetEmpty;
  byId("assets-empty-copy").textContent = text.assetEmptyCopy;
  // --- asset dialog / delete dialog ---
  byId("asset-dialog-title").textContent = text.assetDialogTitle;
  byId("asset-dialog-copy").textContent = text.assetDialogCopy;
  byId("asset-type-label").textContent = text.assetTypeLabel;
  byId("asset-account-label").textContent = text.assetAccountLabel;
  byId("asset-account").placeholder = text.assetAccountPlaceholder;
  byId("asset-note-label").textContent = text.assetNoteLabel;
  byId("asset-note-hint").textContent = text.assetNoteHint;
  byId("asset-save").textContent = text.assetSave;
  byId("asset-cancel").textContent = text.assetCancel;
  byId("asset-close").setAttribute("aria-label", text.close);
  byId("asset-delete-title").textContent = text.assetDeleteTitle;
  byId("asset-delete-confirm").textContent = text.assetDeleteConfirm;
  byId("asset-delete-cancel").textContent = text.assetCancel;
  byId("asset-delete-close").setAttribute("aria-label", text.close);
  // --- wave 1 & wave 2 controls ---
  byId("providers-category-label").textContent = text.providersCategoryLabel;
  byId("providers-cat-all").textContent = text.providersCatAll;
  byId("providers-cat-signable").textContent = text.providersCatSignable;
  byId("providers-cat-has-accounts").textContent = text.providersCatHasAccounts;
  byId("providers-cat-catalog").textContent = text.providersCatCatalog;
  byId("providers-refresh").textContent = text.providersRefresh;
  byId("proxies-test-all").textContent = text.proxiesTestAll;
  byId("proxies-test-cancel").textContent = text.proxiesTestCancel;
  byId("proxies-bulk-open").textContent = text.proxiesBulkOpen;
  byId("filter-search-label").textContent = text.filterSearchLabel;
  byId("filter-search").placeholder = text.filterSearchPlaceholder;
  byId("filter-search").setAttribute("aria-label", text.filterSearchPlaceholder);
  byId("filter-status-label").textContent = text.filterStatusLabel;
  byId("filter-status-all").textContent = text.filterStatusAll;
  byId("filter-status-ok").textContent = text.filterStatusOk;
  byId("filter-status-error").textContent = text.filterStatusError;
  byId("filter-status-untested").textContent = text.filterStatusUntested;
  byId("filter-usage-label").textContent = text.filterUsageLabel;
  byId("filter-usage-all").textContent = text.filterUsageAll;
  byId("filter-usage-used").textContent = text.filterUsageUsed;
  byId("filter-usage-unused").textContent = text.filterUsageUnused;
  byId("proxy-sort-label").textContent = text.proxySortLabel;
  byId("proxy-sort-default").textContent = text.proxySortDefault;
  byId("proxy-sort-latency").textContent = text.proxySortLatency;
  byId("proxy-sort-score").textContent = text.proxySortScore;
  byId("proxy-sort-usage").textContent = text.proxySortUsage;
  byId("proxy-sort-name").textContent = text.proxySortName;
  byId("proxy-clear-password-label").textContent = text.proxyClearPassword;
  byId("proxy-bulk-title").textContent = text.proxyBulkTitle;
  byId("proxy-bulk-copy").textContent = text.proxyBulkCopy;
  byId("proxy-bulk-type-label").textContent = text.proxyBulkTypeLabel;
  byId("proxy-bulk-prefix-label").textContent = text.proxyBulkPrefixLabel;
  byId("proxy-bulk-prefix").placeholder = text.proxyBulkPrefixPlaceholder;
  byId("proxy-bulk-input-label").textContent = text.proxyBulkInputLabel;
  byId("proxy-bulk-input").placeholder = text.proxyBulkPlaceholder;
  byId("proxy-bulk-cancel").textContent = text.cancel;
  byId("proxy-bulk-submit").textContent = text.proxyBulkSubmit;
  byId("proxy-bulk-close").setAttribute("aria-label", text.close);
  byId("account-filter-hosting-paused-label").textContent = text.accountFilterHostingPaused;
  byId("account-filter-expiring-soon-label").textContent = text.accountFilterExpiringSoon;
}

function selectTab(name) {
  for (const [key, tabId, panelId] of [
    ["providers", "tab-providers", "panel-providers"],
    ["proxies", "tab-proxies", "panel-proxies"],
    ["accounts", "tab-accounts", "panel-accounts"],
    ["assets", "tab-assets", "panel-assets"],
    ["guide", "tab-guide", "panel-guide"],
  ]) {
    const active = key === name;
    byId(tabId).classList.toggle("is-active", active);
    byId(tabId).setAttribute("aria-selected", String(active));
    byId(panelId).hidden = !active;
    // The right-hand rail mirrors the tab (a decorative duplicate of the
    // tablist, so it carries no controls); keep its highlight in step.
    const rail = byId(`rail-${key}`);
    if (rail) rail.classList.toggle("is-active", active);
  }
}

// The manual is prose, so it is built from text nodes only: nothing in
// guide-content.js can become markup, and no injection sink is used.
// It is rendered once at startup because the language is fixed for the document.
function renderGuide() {
  const body = byId("guide-body");
  body.textContent = "";
  for (const section of guideSections(langKey)) {
    const article = document.createElement("section");
    article.className = "guide-section";
    const number = document.createElement("span");
    number.className = "guide-num";
    number.textContent = section.n;
    const main = document.createElement("div");
    main.className = "guide-main";
    const heading = document.createElement("h3");
    heading.textContent = section.title;
    main.append(heading);
    if (section.lead) {
      const lead = document.createElement("p");
      lead.className = "guide-lead";
      lead.textContent = section.lead;
      main.append(lead);
    }
    for (const block of section.blocks || []) {
      if (block.t === "terms") {
        const terms = document.createElement("dl");
        terms.className = "guide-terms";
        for (const item of block.items) {
          const row = document.createElement("div");
          const term = document.createElement("dt");
          term.textContent = item.k;
          const detail = document.createElement("dd");
          detail.textContent = item.v;
          row.append(term, detail);
          terms.append(row);
        }
        main.append(terms);
        continue;
      }
      if (block.t === "ol" || block.t === "ul") {
        const list = document.createElement(block.t);
        list.className = block.t === "ol" ? "guide-steps" : "guide-list";
        for (const item of block.items) {
          const entry = document.createElement("li");
          entry.textContent = item;
          list.append(entry);
        }
        main.append(list);
        continue;
      }
      const paragraph = document.createElement("p");
      paragraph.className = block.t === "note" ? "guide-note" : "guide-text";
      paragraph.textContent = block.text;
      main.append(paragraph);
    }
    article.append(number, main);
    body.append(article);
  }
}

function setServiceState(state, label) {
  byId("service-state").dataset.state = state;
  byId("service-label").textContent = label;
}

function setFormError(message) {
  const node = byId("proxy-form-error");
  node.textContent = message || "";
  node.hidden = !message;
}

function setConfirmError(message) {
  const node = byId("confirm-error");
  node.textContent = message || "";
  node.hidden = !message;
}

function setTestResult(state, message) {
  const node = byId("proxy-test-result");
  node.className = `proxy-test-result${state ? ` ${state}` : ""}`;
  node.textContent = message;
  node.hidden = false;
}

function clearTestResult() {
  const node = byId("proxy-test-result");
  node.className = "proxy-test-result";
  node.textContent = "";
  node.hidden = true;
}

function formatTime(value) {
  if (!value) return text.never;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return text.never;
  try {
    return new Intl.DateTimeFormat(langKey, { dateStyle: "medium", timeStyle: "short" }).format(date);
  } catch {
    return date.toISOString();
  }
}

// magpie's own mark for a provider, when we could name one. A picture is the
// art magpie downloaded, shown as it is; a mark is one of our recolourable
// shapes, drawn in the text colour so it reads in either theme. Returns null
// when there is nothing to show, which is what keeps the letter tile in place.
function providerLogoElement(logo, { onError } = {}) {
  const src = typeof logo?.src === "string" ? logo.src : "";
  if (!src || (logo.kind !== "picture" && logo.kind !== "mark")) return null;
  if (logo.kind === "picture") {
    const image = document.createElement("img");
    image.className = "provider-logo";
    image.src = src;
    image.alt = "";
    image.draggable = false;
    if (onError) image.addEventListener("error", onError);
    return image;
  }
  const glyph = document.createElement("span");
  glyph.className = "provider-logo glyph";
  glyph.style.setProperty("--logo", `url("${src}")`);
  // A mask cannot report a failed load, so a mark is only ever named by the
  // manifest, and the manifest is written by the same build that puts the file
  // down beside it. The packaging test holds those two together.
  return glyph;
}

// Every request through api() is the service's liveness signal: a request
// that cannot reach the service (network error) or finds it dead (5xx) flips
// the footer to the error state and shows Retry, and the first request that
// answers 2xx restores "ready". A 4xx is a refused request, not a dead
// service, so it changes nothing. A cancelled request proves nothing either.
function markServiceDown() {
  setServiceState("error", text.failed);
  byId("retry").hidden = false;
}

function markServiceUp() {
  setServiceState("ready", text.ready);
  byId("retry").hidden = true;
}

async function api(path, { method = "GET", body, signal } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        [TOKEN_HEADER]: token,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    markServiceDown();
    const wrapped = new Error("network");
    wrapped.code = "network";
    throw wrapped;
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    // A non-JSON error body is handled by the status check below.
  }
  if (!response.ok) {
    // A 403 token mismatch is expected when the service restarted while this
    // page stayed open. Reload once to pick up the new token; a second
    // mismatch (the reloaded document still carries the marker) falls through
    // to the normal error path instead of reloading again.
    if (data?.reload && reloadGuard.reloadOnce()) {
      return new Promise(() => {});
    }
    if (response.status >= 500) markServiceDown();
    const error = new Error(data?.error || `http_${response.status}`);
    error.code = data?.error || `http_${response.status}`;
    // The server reports `{ error: code, message: humanText }`. Keep the two
    // apart so the sign-in dialog can show the exact code and message instead
    // of collapsing them into one string.
    error.serverMessage = typeof data?.message === "string" ? data.message : "";
    error.status = response.status;
    throw error;
  }
  markServiceUp();
  return data;
}

function replaceProxy(proxy) {
  const index = proxies.findIndex((item) => item.id === proxy.id);
  if (index >= 0) proxies[index] = proxy;
  else proxies.push(proxy);
}

function miniButton(label, onClick, danger = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `mini-button${danger ? " danger" : ""}`;
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

// True while this row's score is running locally. `scoreStartingId` covers the
// gap between the click and the POST response, when no job object exists yet.
function scoreActiveFor(proxyId) {
  if (scoreStarting && String(scoreStartingId) === String(proxyId)) return true;
  return isScoreActive(scoreJob?.state) && String(scoreJob?.proxyId || "") === String(proxyId);
}

// The Score cell. A running job wins over a stored value so the row shows
// progress; a failure shows the server's own reason instead of a stale score.
function proxyScoreCell(proxy) {
  const cell = document.createElement("div");
  cell.className = "proxy-score-cell";
  if (scoreActiveFor(proxy.id)) {
    const active = document.createElement("span");
    active.className = "proxy-score is-active";
    active.textContent = text.scoring;
    cell.append(active);
    return cell;
  }
  const view = scoreView(proxy);
  if (view.state === "failed") {
    const reason = scoreReason(view);
    const failed = document.createElement("span");
    failed.className = "proxy-score is-failed";
    failed.textContent = text.scoreFailed;
    cell.title = reason;
    cell.append(failed);
    if (reason) {
      const detail = document.createElement("small");
      detail.className = "proxy-score-error";
      detail.textContent = reason;
      cell.append(detail);
    }
    return cell;
  }
  if (view.state === "scored") {
    const value = document.createElement("span");
    value.className = `proxy-score ${view.tone}`;
    value.textContent = String(view.score);
    cell.append(value);
    if (view.label) {
      const label = document.createElement("small");
      label.className = "proxy-score-label";
      label.textContent = view.label;
      cell.append(label);
    }
    if (view.ip) {
      const ip = document.createElement("small");
      ip.className = "proxy-score-ip";
      ip.textContent = view.ip;
      cell.append(ip);
    }
    if (view.checkedAt) cell.title = formatTime(view.checkedAt);
    return cell;
  }
  const none = document.createElement("span");
  none.className = "proxy-score none";
  none.textContent = "—";
  cell.append(none);
  return cell;
}

function proxyRow(proxy, usageCount = 0) {
  const row = document.createElement("div");
  row.className = "proxy-row tbl-row";
  row.dataset.proxyId = proxy.id;

  const name = document.createElement("div");
  name.className = "proxy-name";
  const title = document.createElement("strong");
  title.textContent = proxy.name || proxy.id;
  const type = document.createElement("small");
  type.textContent = String(proxy.type || "").toUpperCase();
  const usageBadge = document.createElement("span");
  usageBadge.className = `proxy-usage-badge${usageCount > 0 ? " is-used" : ""}`;
  usageBadge.textContent = usageCount > 0
    ? text.proxyUsageCount.replace("{count}", String(usageCount))
    : text.proxyUsageUnused;
  type.append(document.createTextNode(" "), usageBadge);
  name.append(title, type);

  const address = document.createElement("div");
  address.className = "proxy-address";
  address.setAttribute("data-label", text.colAddress);
  address.textContent = formatAddress(proxy);

  const region = document.createElement("div");
  region.className = "proxy-region";
  region.setAttribute("data-label", text.colRegion);
  region.textContent = proxy.region || text.unknown;
  if (proxy.exitIp) {
    // The exit IP must stay readable: an ellipsized `111.24…` is useless for
    // telling exits apart. The label and the IP are separate spans so a narrow
    // column wraps between them instead of clipping the address, and the full
    // value is also on the tooltip.
    const exit = document.createElement("small");
    exit.className = "proxy-region-exit";
    exit.title = `${text.exitIp} ${proxy.exitIp}`;
    const label = document.createElement("span");
    label.className = "proxy-region-exit-label";
    label.textContent = text.exitIp;
    const ip = document.createElement("span");
    ip.className = "proxy-region-exit-ip";
    ip.textContent = proxy.exitIp;
    exit.append(label, document.createTextNode(" "), ip);
    region.append(exit);
  }

  const statusCell = document.createElement("div");
  statusCell.className = "proxy-status-cell";
  statusCell.setAttribute("data-label", text.colStatus);
  const view = statusView(proxy, text, rowTests.has(proxy.id));
  const status = document.createElement("span");
  status.className = `proxy-status ${view.state}`;
  status.textContent = view.state === "ok" && view.detail
    ? `${view.label} · ${view.detail}`
    : view.label;
  statusCell.append(status);
  if (view.state === "error") {
    const reason = document.createElement("small");
    reason.className = "proxy-error";
    reason.textContent = testErrorText(proxy);
    statusCell.append(reason);
  }
  // The measured target is a separate, ellipsized line. Keeping it out of
  // the status line preserves the original row layout and stops the longer
  // label from colliding with the neighbouring "last checked" column.
  if (proxy.latencyTarget?.id) {
    const target = document.createElement("small");
    target.className = "proxy-status-target";
    const handshake = proxy.latencyTarget.handshake === true;
    // "TLS" is a protocol name, not a word, so it reads the same in every
    // language and still fits the narrow column the id alone fitted in.
    target.textContent = handshake ? `${proxy.latencyTarget.id} · TLS` : proxy.latencyTarget.id;
    let detail = proxy.latencyTarget.host
      ? `${proxy.latencyTarget.id} · ${proxy.latencyTarget.host}`
      : proxy.latencyTarget.id;
    if (handshake) detail = `${detail} · ${text.testTargetHandshake}`;
    status.title = detail;
    target.title = detail;
    statusCell.append(target);
  }

  const checked = document.createElement("div");
  checked.className = "proxy-checked";
  checked.setAttribute("data-label", text.colChecked);
  checked.textContent = formatTime(proxy.lastCheckedAt);

  const scoreCell = proxyScoreCell(proxy);
  scoreCell.setAttribute("data-label", text.colScore);

  const actions = document.createElement("div");
  actions.className = "proxy-actions";
  const testing = rowTests.has(proxy.id);
  const test = miniButton(testing ? text.testing : text.test, () => testRowProxy(proxy.id));
  test.disabled = testing;
  const running = scoreActiveFor(proxy.id);
  const score = miniButton(running ? text.scoring : text.scoreAction, () => scoreProxy(proxy.id));
  // No concurrency: while any score is running, every score button is disabled
  // (the server would answer 409). A local 409 still surfaces the busy message.
  score.disabled = running || scoreStarting || isScoreActive(scoreJob?.state);
  if (!running && score.disabled) score.title = text.scoreBusy;
  const edit = miniButton(text.edit, () => openProxyDialog(proxy));
  const remove = miniButton(text.delete, () => askDelete(proxy), true);
  actions.append(score, test, edit, remove);

  row.append(name, address, region, scoreCell, statusCell, checked, actions);
  return row;
}

// --- probe targets -------------------------------------------------------
// The service publishes the generic exit endpoint plus one entry per provider
// whose API base magpie declared. A failed read keeps the generic default: the
// picker stays hidden and every test keeps its historical behaviour. The first
// read can arrive while the plugin scan is still in flight, so retry a bounded
// number of times before accepting an empty catalogue.

function currentTestTarget() {
  return resolveTargetId(selectedTestTarget, proxyTargets);
}

// The sign-in card measures the provider it belongs to when that provider has a
// declared host. A card without one keeps the generic exit check.
function signInTarget() {
  const provider = signInContext?.provider;
  return provider ? resolveTargetId(provider, proxyTargets) : "";
}

function loadProxyTargets() {
  const generation = ++proxyTargetGeneration;
  const attempt = async (count) => {
    if (generation !== proxyTargetGeneration) return;
    let payload = null;
    try {
      payload = await api("api/proxy-targets");
    } catch {
      return;
    }
    if (generation !== proxyTargetGeneration) return;
    proxyTargets = normalizeProxyTargets(payload);
    selectedTestTarget = resolveTargetId(selectedTestTarget, proxyTargets);
    renderTestTargetOptions();
    renderProxies();
    renderSignInProxies();
    if (payload?.scanning && count < PROXY_TARGET_RETRY_MAX && proxyTargets.targets.length === 0) {
      setTimeout(() => attempt(count + 1), PROXY_TARGET_RETRY_MS);
    }
  };
  return attempt(0);
}

function renderTestTargetOptions() {
  const field = byId("proxy-test-target-field");
  const select = byId("proxy-test-target");
  const targets = proxyTargets.targets;
  field.hidden = targets.length === 0;
  select.setAttribute("aria-label", text.testTargetLabel);
  const previous = select.value;
  select.textContent = "";
  const generic = document.createElement("option");
  generic.value = "";
  generic.textContent = text.testTargetGeneric;
  select.append(generic);
  for (const target of targets) {
    const option = document.createElement("option");
    option.value = target.id;
    option.textContent = targetOptionLabel(target);
    option.title = target.url || target.host;
    select.append(option);
  }
  select.value = targets.some((target) => target.id === previous) ? previous : selectedTestTarget;
  selectedTestTarget = select.value || "";
  renderTargetNote();
}

// The dialog states which host its Test button is measuring. With the generic
// target selected there is nothing to explain, so the note stays hidden.
function renderTargetNote() {
  const note = byId("proxy-test-target-note");
  const target = findTarget(proxyTargets, currentTestTarget());
  if (!target) {
    note.textContent = "";
    note.hidden = true;
    return;
  }
  note.textContent = text.testTargetNote
    .replace("{target}", target.name || target.id)
    .replace("{host}", target.host);
  note.hidden = false;
}

function renderBulkTestButton() {
  const testAll = byId("proxies-test-all");
  const cancelBtn = byId("proxies-test-cancel");
  if (!testAll || !cancelBtn) return;
  testAll.disabled = proxies.length === 0 || bulkTestActive;
  testAll.textContent = bulkTestActive
    ? text.proxiesTestingAll
      .replace("{done}", String(bulkTestDone))
      .replace("{total}", String(bulkTestTotal))
    : text.proxiesTestAll;
  cancelBtn.hidden = !bulkTestActive;
}

function renderProxies() {
  const list = byId("proxies-list");
  const empty = byId("proxies-empty");
  const table = byId("proxy-table");
  const filters = byId("proxy-filters");
  byId("proxy-count").textContent = String(proxies.length);
  const hasProxies = proxies.length > 0;
  empty.hidden = hasProxies;
  table.hidden = !hasProxies;
  filters.hidden = !hasProxies;
  list.textContent = "";
  renderBulkTestButton();
  if (!hasProxies) {
    renderScoreBar();
    return;
  }
  renderFilterChips();
  const target = currentTestTarget();
  const usageCounts = countAccountsByProxy(accountIdentities);
  const usedIds = new Set(Object.keys(usageCounts));
  // With a provider selected, the latency filter and the status number use
  // that provider's own measurement. The generic default leaves both the
  // records and the original filter call untouched.
  proxyFilter.latencyOf = target
    ? (proxy) => proxyForTarget(proxy, target, proxyTargets).latency
    : null;
  proxyFilter.usedIds = usedIds;
  proxyFilter.statusOf = (proxy) =>
    (target ? proxyForTarget(proxy, target, proxyTargets) : genericProxyView(proxy)).status;
  const visible = filterProxies(proxies, proxyFilter);
  const sorted = sortProxies(visible, proxySort, {
    latencyOf: proxyFilter.latencyOf || ((proxy) => genericProxyView(proxy).latency),
    usageCounts,
  });
  byId("filter-count").textContent = text.filterCount
    .replace("{shown}", String(sorted.length))
    .replace("{total}", String(proxies.length));
  if (sorted.length === 0) {
    const note = document.createElement("p");
    note.className = "proxy-filter-empty";
    note.textContent = text.filterNoMatch;
    list.append(note);
  } else {
    for (const proxy of sorted) {
      const displayProxy = target ? proxyForTarget(proxy, target, proxyTargets) : genericProxyView(proxy);
      list.append(proxyRow(displayProxy, usageCounts[proxy.id] || 0));
    }
  }
  renderScoreBar();
}

// Region chips rebuilt from the current data: one toggle per distinct region
// with its count, plus an "All" chip that clears the region selection. The
// untested/empty region is its own chip. Every control is type="button".
function renderFilterChips() {
  const wrap = byId("filter-regions");
  wrap.textContent = "";
  const regions = distinctRegions(proxies);
  const available = new Set(regions.map((item) => item.region));
  for (const region of [...proxyFilter.regions]) {
    if (!available.has(region)) proxyFilter.regions.delete(region);
  }
  const all = document.createElement("button");
  all.type = "button";
  all.className = `filter-chip filter-chip-all${proxyFilter.regions.size === 0 ? " is-active" : ""}`;
  all.setAttribute("aria-pressed", String(proxyFilter.regions.size === 0));
  all.textContent = text.filterAllRegions;
  all.addEventListener("click", () => {
    proxyFilter.regions.clear();
    renderProxies();
  });
  wrap.append(all);
  for (const { region, count } of regions) {
    const chip = document.createElement("button");
    chip.type = "button";
    const selected = proxyFilter.regions.has(region);
    chip.className = `filter-chip${selected ? " is-active" : ""}`;
    chip.dataset.region = region;
    chip.setAttribute("aria-pressed", String(selected));
    const label = document.createElement("span");
    label.textContent = region || text.regionUntested;
    const badge = document.createElement("span");
    badge.className = "filter-chip-count";
    badge.textContent = String(count);
    chip.append(label, badge);
    chip.addEventListener("click", () => {
      if (proxyFilter.regions.has(region)) proxyFilter.regions.delete(region);
      else proxyFilter.regions.add(region);
      renderProxies();
    });
    wrap.append(chip);
  }
  renderKeywordChips();
}

// Keyword chips: the proxy name is free text and it is where the operator's
// exit tags actually live (`R2-1|香港-NF|HKT家宽`). The curated list comes from
// proxy-filter.js and only keywords matching at least one proxy are shown, so
// the bar never offers a filter that can only ever return nothing; the group
// hides itself entirely when nothing matches.
function renderKeywordChips() {
  const wrap = byId("filter-keywords");
  const group = byId("filter-keyword-group");
  wrap.textContent = "";
  const keywords = distinctKeywords(proxies).filter((item) => item.count > 0);
  const available = new Set(keywords.map((item) => item.keyword));
  for (const keyword of [...proxyFilter.keywords]) {
    if (!available.has(keyword)) proxyFilter.keywords.delete(keyword);
  }
  group.hidden = keywords.length === 0;
  if (keywords.length === 0) return;
  const all = document.createElement("button");
  all.type = "button";
  all.className = `filter-chip filter-chip-all${proxyFilter.keywords.size === 0 ? " is-active" : ""}`;
  all.setAttribute("aria-pressed", String(proxyFilter.keywords.size === 0));
  all.textContent = text.filterAllKeywords;
  all.addEventListener("click", () => {
    proxyFilter.keywords.clear();
    renderProxies();
  });
  wrap.append(all);
  for (const { keyword, count } of keywords) {
    const chip = document.createElement("button");
    chip.type = "button";
    const selected = proxyFilter.keywords.has(keyword);
    chip.className = `filter-chip${selected ? " is-active" : ""}`;
    chip.dataset.keyword = keyword;
    chip.setAttribute("aria-pressed", String(selected));
    const label = document.createElement("span");
    label.textContent = keyword;
    const badge = document.createElement("span");
    badge.className = "filter-chip-count";
    badge.textContent = String(count);
    chip.append(label, badge);
    chip.addEventListener("click", () => {
      if (proxyFilter.keywords.has(keyword)) proxyFilter.keywords.delete(keyword);
      else proxyFilter.keywords.add(keyword);
      renderProxies();
    });
    wrap.append(chip);
  }
}

function resetProxyFilters() {
  proxyFilter.regions.clear();
  proxyFilter.keywords.clear();
  proxyFilter.minLatency = "";
  proxyFilter.maxLatency = "";
  proxyFilter.search = "";
  proxyFilter.status = "all";
  proxyFilter.usage = "all";
  proxySort = "default";
  byId("filter-latency-min").value = "";
  byId("filter-latency-max").value = "";
  byId("filter-search").value = "";
  byId("filter-status").value = "all";
  byId("filter-usage").value = "all";
  byId("proxy-sort").value = "default";
  renderProxies();
}

function cancelBulkTests() {
  if (!bulkTestActive && !bulkTestController) return;
  bulkTestController?.abort();
  bulkTestController = null;
  bulkTestActive = false;
  for (const id of [...rowTests.keys()]) cancelRowTest(id);
  renderBulkTestButton();
  renderProxies();
}

async function testAllVisibleProxies() {
  if (bulkTestActive || proxies.length === 0) return;
  const target = currentTestTarget();
  const usageCounts = countAccountsByProxy(accountIdentities);
  proxyFilter.latencyOf = target
    ? (proxy) => proxyForTarget(proxy, target, proxyTargets).latency
    : null;
  proxyFilter.usedIds = new Set(Object.keys(usageCounts));
  proxyFilter.statusOf = (proxy) =>
    (target ? proxyForTarget(proxy, target, proxyTargets) : genericProxyView(proxy)).status;
  const visible = filterProxies(proxies, proxyFilter);
  const ids = visible.map((proxy) => proxy.id).filter((id) => id && !rowTests.has(id));
  if (ids.length === 0) return;
  bulkTestActive = true;
  bulkTestDone = 0;
  bulkTestTotal = ids.length;
  const controller = new AbortController();
  bulkTestController = controller;
  renderBulkTestButton();
  let cursor = 0;
  const worker = async () => {
    while (!controller.signal.aborted && cursor < ids.length) {
      const id = ids[cursor];
      cursor += 1;
      try {
        await testRowProxy(id);
      } finally {
        if (!controller.signal.aborted) {
          bulkTestDone += 1;
          renderBulkTestButton();
        }
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(4, ids.length) }, worker));
    if (!controller.signal.aborted) {
      toast(text.proxiesTestAllDone.replace("{total}", String(ids.length)));
    }
  } finally {
    if (bulkTestController === controller) {
      bulkTestActive = false;
      bulkTestController = null;
      renderBulkTestButton();
    }
  }
}

// --- Trust Score -----------------------------------------------------------
//
// Clicking a row's Score button starts POST /api/proxies/<id>/score and then
// polls GET /api/proxy-score until the job settles; the list is re-read once it
// does. The job is singular, so the page refuses a second run locally and, if
// the server still answers 409 score_busy, adopts the running job and says so
// instead of failing silently.

function renderScoreBar() {
  const bar = byId("proxy-score-bar");
  const state = scoreJob?.state;
  const active = scoreStarting || isScoreActive(state);
  let message = "";
  let kind = "";
  if (scoreStarting) {
    message = text.scoreStateLaunching;
    kind = "active";
  } else if (isScoreActive(state)) {
    message = state === "measuring" ? text.scoreStateMeasuring : text.scoreStateLaunching;
    if (scoreJob?.proxyName) message = `${message} ${scoreJob.proxyName}`;
    const warning = state === "measuring" ? navigationWarningText(scoreJob?.warning, "scoreNavigationFailed") : "";
    if (warning) message = `${message} · ${warning}`;
    kind = "active";
  } else if (scoreNotice) {
    message = scoreNotice;
    kind = scoreNoticeKind;
  }
  bar.hidden = !message && !scoreBrowserOpen;
  bar.dataset.kind = kind;
  byId("proxy-score-state").textContent = message;
  const cancel = byId("score-cancel");
  cancel.hidden = !(active || scoreBrowserOpen);
  cancel.disabled = scoreCancelling;
}

function setScoreNotice(message, kind = "") {
  scoreNotice = message || "";
  scoreNoticeKind = kind;
}

function stopScorePolling() {
  if (scoreTimer) {
    clearTimeout(scoreTimer);
    scoreTimer = null;
  }
}

function startScorePolling() {
  stopScorePolling();
  scoreTimer = setTimeout(pollScore, 900);
}

async function reloadProxies() {
  try {
    const data = await api("api/proxies");
    if (Array.isArray(data?.proxies)) {
      proxies = data.proxies;
      renderProxies();
    }
  } catch (error) {
    setScoreNotice(serverErrorText(error), "error");
  }
}

async function pollScore() {
  scoreTimer = null;
  try {
    const data = await api("api/proxy-score");
    if (data && "job" in data) scoreJob = data.job;
    if (data && "browserOpen" in data) scoreBrowserOpen = Boolean(data.browserOpen);
  } catch (error) {
    // One dropped poll must not stop the loop; the next tick retries.
    setScoreNotice(serverErrorText(error), "error");
    if (scoreStarting || isScoreActive(scoreJob?.state)) startScorePolling();
    renderProxies();
    return;
  }
  const state = scoreJob?.state;
  if (scoreStarting || isScoreActive(state)) {
    renderProxies();
    startScorePolling();
    return;
  }
  scoreStarting = false;
  scoreStartingId = "";
  if (isScoreSettled(state)) {
    if (state === "error") {
      const detail = scoreReason({ errorCode: scoreJob?.errorCode, error: scoreJob?.error });
      setScoreNotice([text.scoreStateError, detail].filter(Boolean).join(" · "), "error");
    } else if (state === "cancelled") {
      setScoreNotice(text.scoreStateCancelled);
    } else {
      setScoreNotice(text.scoreStateDone);
    }
    await reloadProxies();
  }
  renderProxies();
}

async function adoptScoreJob() {
  try {
    const data = await api("api/proxy-score");
    if (data && "job" in data) scoreJob = data.job;
    if (data && "browserOpen" in data) scoreBrowserOpen = Boolean(data.browserOpen);
    renderProxies();
    if (isScoreActive(scoreJob?.state)) startScorePolling();
  } catch (error) {
    setScoreNotice(serverErrorText(error), "error");
    renderProxies();
  }
}

async function scoreProxy(id) {
  if (scoreStarting || isScoreActive(scoreJob?.state)) {
    setScoreNotice(text.scoreBusy, "warn");
    renderProxies();
    return;
  }
  const proxy = proxies.find((item) => item.id === id);
  if (!proxy) return;
  scoreStarting = true;
  scoreStartingId = id;
  setScoreNotice("");
  scoreBrowserOpen = true;
  renderProxies();
  try {
    const data = await api(`api/proxies/${encodeURIComponent(id)}/score`, { method: "POST" });
    scoreStarting = false;
    scoreStartingId = "";
    scoreJob = data?.job ?? { state: "launching", proxyId: id, proxyName: proxy.name };
    if (data && "browserOpen" in data) scoreBrowserOpen = Boolean(data.browserOpen);
    renderProxies();
    startScorePolling();
  } catch (error) {
    scoreStarting = false;
    scoreStartingId = "";
    scoreBrowserOpen = false;
    if (error?.code === "score_busy") {
      setScoreNotice(text.scoreBusy, "warn");
      await adoptScoreJob();
      return;
    }
    setScoreNotice(serverErrorText(error), "error");
    renderProxies();
  }
}

async function cancelScore() {
  if (scoreCancelling) return;
  scoreCancelling = true;
  renderScoreBar();
  try {
    const data = await api("api/proxy-score/cancel", { method: "POST" });
    if (data && "job" in data) scoreJob = data.job;
    else await adoptScoreJob();
    if (data && "browserOpen" in data) scoreBrowserOpen = Boolean(data.browserOpen);
    else scoreBrowserOpen = false;
  } catch (error) {
    setScoreNotice(serverErrorText(error), "error");
  } finally {
    scoreCancelling = false;
    renderProxies();
  }
  if (scoreStarting || isScoreActive(scoreJob?.state)) startScorePolling();
}

async function loadScoreStatus() {
  // A running job survives a reload in the service, so adopt it on load. A
  // missing route (an older service) is ignored rather than shown as an error.
  try {
    const data = await api("api/proxy-score");
    if (data && "job" in data) scoreJob = data.job;
    if (data && "browserOpen" in data) scoreBrowserOpen = Boolean(data.browserOpen);
  } catch {
    return;
  }
  renderProxies();
  if (isScoreActive(scoreJob?.state)) startScorePolling();
}

function providerCard(provider) {
  const counts = renderedProviderCounts;
  const countKey = counts[provider.id]
    ? provider.id
    : provider.signInProvider && counts[provider.signInProvider]
      ? provider.signInProvider
      : provider.id;
  const acctCount = Number(counts[countKey]) || 0;
  const card = document.createElement("article");
  card.className = "provider-card";
  card.dataset.providerId = provider.id;

  // The marker text for one method kind, in the page's language. The five
  // kinds are told apart: a known browser sign-in, a method that needs details
  // typed in, a local session, a pasted key, and a kind that is only confirmed
  // when the sign-in starts.
  function methodTagText(category) {
    return methodCategoryText(category, text);
  }

  const head = document.createElement("div");
  head.className = "provider-head";

  const mark = document.createElement("span");
  mark.className = `provider-mark tone-${provider.mark?.tone || "neutral"}`;
  mark.textContent = provider.mark?.text || String(provider.name || "?").slice(0, 1);
  mark.setAttribute("aria-hidden", "true");

  // A logo replaces the letter, never adds to the card. If the file the name
  // promised is not there after all, the letter it would have shown comes
  // back: an empty tile reads like a broken page, a letter reads like a name.
  const logo = providerLogoElement(provider.logo, {
    onError: () => {
      mark.className = `provider-mark tone-${provider.mark?.tone || "neutral"}`;
      mark.textContent = provider.mark?.text || String(provider.name || "?").slice(0, 1);
    },
  });
  if (logo) {
    mark.className = "provider-mark has-logo";
    mark.textContent = "";
    mark.append(logo);
  }

  const name = document.createElement("h3");
  name.className = "provider-name";
  name.textContent = provider.name || provider.id;

  // Where the card came from is a fact the user needs in order to judge it:
  // one of magpie's own subscriptions, or a provider a plugin someone
  // installed exposes. The three entries in this plugin's own registry are
  // this plugin, so they carry no tag.
  const origin =
    provider.presence === "plugin-only" ? "plugin"
      : provider.presence === "magpie-only" ? "magpie"
        : provider.presence === "catalog" ? "catalog"
          : "";

  head.append(mark, name);

  if (origin) {
    const originTag = document.createElement("span");
    originTag.className = "provider-origin";
    originTag.dataset.origin = origin;
    originTag.textContent =
      origin === "plugin" ? text.providerOriginPlugin
        : origin === "catalog" ? text.providerOriginCatalog
          : text.providerOriginMagpie;
    head.append(originTag);
  }
  if (acctCount > 0) {
    const acctBadge = document.createElement("span");
    acctBadge.className = "provider-accounts-badge";
    acctBadge.textContent = text.providerAccountsCount.replace("{count}", String(acctCount));
    head.append(acctBadge);
  }

  const description = document.createElement("p");
  description.className = "provider-description";
  description.textContent = localizedText(provider.description, langKey);

  const reason = document.createElement("p");
  reason.className = "provider-reason";
  reason.textContent = localizedText(provider.capability?.reason, langKey);

  const notice = document.createElement("p");
  notice.className = "provider-notice";
  notice.textContent = localizedText(provider.notice, langKey);
  const noticeTone =
    provider.noticeTone === "danger" || provider.noticeTone === "warn"
      ? provider.noticeTone
      : "";
  if (noticeTone && notice.textContent) {
    notice.dataset.tone = noticeTone;
    notice.setAttribute("role", noticeTone === "danger" ? "alert" : "note");
    card.dataset.noticeTone = noticeTone;
  }

  // A card appends only the lines it actually carries. Some presences
  // deliberately have no description or no reason — a `magpie-only` card, for
  // instance — and an empty paragraph would still take up room in the grid.
  card.append(head);
  if (description.textContent) card.append(description);
  if (reason.textContent) card.append(reason);
  // One card must never print the same sentence twice. Some presences derive
  // their notice and presence note from one copy object; if a future edit lets
  // that happen again, drop the duplicate line instead of showing it twice.
  const shownLines = new Set([description.textContent, reason.textContent].filter(Boolean));
  const presenceNode = document.createElement("p");
  presenceNode.className = "provider-presence";
  presenceNode.textContent = localizedText(provider.presenceNote, langKey);
  if (presenceNode.textContent && !shownLines.has(presenceNode.textContent)) {
    shownLines.add(presenceNode.textContent);
    card.append(presenceNode);
  }
  if (notice.textContent && !shownLines.has(notice.textContent)) card.append(notice);

  // Second layer: the sign-in methods the installed provider plugins expose.
  // The labels are shown honestly, with a per-kind marker. Five kinds are told
  // apart: a known browser sign-in, a method that needs details typed in, a
  // local session, a pasted key, and a method whose kind is only known once
  // the sign-in starts (ZCode's per-site flows). The last one is never dressed
  // up as "unknown" in the sense of "nothing found": a real method exists and
  // the page shown at sign-in is the source of truth.
  const methods = Array.isArray(provider.authMethods) ? provider.authMethods : [];
  if (methods.length) {
    const methodsNode = document.createElement("p");
    methodsNode.className = "provider-methods";
    const methodsHeading = document.createElement("span");
    methodsHeading.className = "provider-methods-heading";
    methodsHeading.textContent = text.providerMethodsHeading;
    methodsNode.append(methodsHeading);
    for (const method of methods) {
      const chip = document.createElement("span");
      const category = methodCategory(method);
      chip.className = `provider-method is-${category}`;
      const methodLabel = document.createElement("span");
      methodLabel.className = "provider-method-label";
      methodLabel.textContent = method.label || method.type || text.unknown;
      const tag = document.createElement("span");
      tag.className = "provider-method-tag";
      tag.textContent = methodTagText(category);
      chip.append(methodLabel, tag);
      methodsNode.append(chip);
    }
    card.append(methodsNode);
    // The honest note for the methods whose kind the scan cannot know.
    if (methods.some((method) => methodCategory(method) === "pending")) {
      const note = document.createElement("p");
      note.className = "provider-method-note";
      note.textContent = text.providerMethodNote;
      card.append(note);
    }
  }

  const sourceNames = [];
  if (provider.sources?.local) sourceNames.push(text.providerSourceLocal);
  if (provider.sources?.magpie) sourceNames.push(text.providerSourceMagpie);
  if (provider.pluginPackage && provider.sources?.market !== true) {
    sourceNames.push(text.providerSourcePlugins);
  }
  if (provider.sources?.market) sourceNames.push(text.providerSourceMarket);
  if (sourceNames.length) {
    const sourceNode = document.createElement("p");
    sourceNode.className = "provider-source-line";
    sourceNode.textContent = `${text.providerSourceLineHeading}: ${sourceNames.join(" · ")}`;
    card.append(sourceNode);
  }

  // The add-account entry. It is offered whenever the installed plugin scan
  // exposed a browser sign-in method and the merge carried the plugin entry id
  // the service loads the provider by (providerCanSignIn). Capability readiness
  // is deliberately NOT a gate: an unverified flow is exactly the one users
  // should be able to try so they can report what happens. Every control is
  // type="button" with an explicit click handler because magpie mounts the page
  // in a sandbox without allow-forms; a submit control would be silently dead.
  const actions = document.createElement("div");
  actions.className = "provider-actions";
  if (providerCanSignIn(provider)) {
    const add = document.createElement("button");
    add.type = "button";
    add.className = "button primary provider-add";
    add.dataset.providerId = provider.signInProvider;
    add.textContent = text.addAccount;
    add.addEventListener("click", () => openSignInDialog(provider));
    actions.append(add);
  }
  // A market card is the one place this page can turn "not installed" into a
  // real control: the service runs magpie's own `plugin add` for the package
  // the market lists. The click is the user's decision, the package name comes
  // from magpie's market file, and the service re-checks both.
  const installPackage = marketInstallPackage(provider);
  if (installPackage) {
    const install = document.createElement("button");
    install.type = "button";
    install.className = "button primary provider-install";
    install.dataset.pluginPackage = installPackage;
    install.textContent = text.installPlugin;
    install.addEventListener("click", () => {
      runMarketInstall(installPackage);
    });
    actions.append(install);
  }
  if (acctCount > 0) {
    const viewAccounts = document.createElement("button");
    viewAccounts.type = "button";
    viewAccounts.className = "button provider-view-accounts";
    viewAccounts.dataset.providerId = countKey;
    viewAccounts.textContent = text.providerViewAccounts.replace("{count}", String(acctCount));
    viewAccounts.addEventListener("click", () => {
      selectTab("accounts");
      setAccountProvider(countKey);
      loadAccountIdentities();
    });
    actions.append(viewAccounts);
  }
  // Reporting is offered on every card, including the ones that offer no way in
  // at all: a card with nothing to click is exactly the one worth reporting.
  const report = document.createElement("button");
  report.type = "button";
  report.className = "button provider-report";
  report.dataset.providerId = provider.id;
  report.textContent = text.reportIssue;
  report.addEventListener("click", () => openReportDialog(provider));
  actions.append(report);
  card.append(actions);
  if (installPackage) {
    const installNote = document.createElement("p");
    installNote.className = "provider-install-note";
    installNote.hidden = true;
    card.append(installNote);
  }

  return card;
}

// --- installing a plugin magpie's market lists ----------------------------
//
// The page cannot install anything: magpie's own API answers only magpie's
// window, and a plugin page runs in a sandbox with `connect-src 'none'`. The
// local service can, and magpie ships a supported command for it, so the
// button means exactly `magpie plugin add <package>` — the same thing the user
// could type, with the market's own package name and nothing else.
//
// The install is watched, not awaited. A successful add restarts the plugin
// host, which is what serves this very page, so the child is detached and the
// page asks the service for its state on a timer. When the package shows up in
// magpie's registry the cards are merged again with a forced plugin scan: the
// card stops being a market entry and becomes a normal one with its methods and
// its add-account button.

const MARKET_INSTALL_POLL_MS = 1_500;
// magpie gives one install five minutes; the page stops waiting a little after
// that and says so rather than spinning forever on a child it cannot see.
const MARKET_INSTALL_WAIT_MS = 6 * 60 * 1_000;
let marketInstallTimer = 0;

function marketInstallPackage(provider) {
  return provider && provider.presence === "catalog" ? provider.pluginPackage || "" : "";
}

// Cards are rebuilt on every merge, so controls are always looked up live by
// their package name instead of held in a variable a re-render detached.
function marketInstallControls(pkg) {
  for (const button of document.querySelectorAll(".provider-install")) {
    if (button.dataset.pluginPackage !== pkg) continue;
    const card = button.closest(".provider-card");
    return { button, note: card ? card.querySelector(".provider-install-note") : null };
  }
  return null;
}

function setMarketInstalling(pkg) {
  const controls = marketInstallControls(pkg);
  if (!controls) return;
  controls.button.disabled = true;
  controls.button.textContent = text.installingPlugin;
  if (controls.note) {
    controls.note.hidden = true;
    controls.note.textContent = "";
  }
}

function setMarketInstallFailure(pkg, message) {
  const controls = marketInstallControls(pkg);
  if (!controls) return;
  controls.button.disabled = false;
  controls.button.textContent = text.installPlugin;
  if (controls.note) {
    controls.note.textContent = message || text.installPluginFailed;
    controls.note.hidden = false;
  }
}

function marketInstallFailureText(state) {
  const detail = String(state?.logTail || state?.reason || "").trim();
  return detail ? `${text.installPluginFailed}: ${detail}` : text.installPluginFailed;
}

function stopMarketInstallPoll() {
  if (marketInstallTimer) window.clearTimeout(marketInstallTimer);
  marketInstallTimer = 0;
}

async function runMarketInstall(pkg) {
  setMarketInstalling(pkg);
  let install = null;
  try {
    const data = await api("api/market/install", { method: "POST", body: { package: pkg } });
    install = data?.install || null;
  } catch (error) {
    setMarketInstallFailure(pkg, serverErrorText(error));
    return;
  }
  if (install && install.state === "failed") {
    setMarketInstallFailure(pkg, marketInstallFailureText(install));
    return;
  }
  if (install && install.state === "done") {
    await refreshAfterMarketInstall();
    return;
  }
  pollMarketInstall(pkg, Date.now());
}

function pollMarketInstall(pkg, startedAt) {
  stopMarketInstallPoll();
  marketInstallTimer = window.setTimeout(async () => {
    marketInstallTimer = 0;
    let install = null;
    try {
      const data = await api("api/market/install");
      install = data?.install || null;
    } catch {
      install = null;
    }
    // The service no longer reports this package (it installed something else,
    // or it restarted): re-reading the cards is the honest answer either way.
    if (!install || install.package !== pkg) {
      await refreshAfterMarketInstall();
      return;
    }
    if (install.state === "done") {
      await refreshAfterMarketInstall();
      return;
    }
    if (install.state === "failed") {
      setMarketInstallFailure(pkg, marketInstallFailureText(install));
      return;
    }
    if (Date.now() - startedAt > MARKET_INSTALL_WAIT_MS) {
      setMarketInstallFailure(pkg, text.installPluginTimeout);
      return;
    }
    pollMarketInstall(pkg, startedAt);
  }, MARKET_INSTALL_POLL_MS);
}

async function refreshAfterMarketInstall() {
  stopMarketInstallPoll();
  try {
    const merged = await api("api/provider-sources", {
      method: "POST",
      // The plugin scan cache may be a minute old and the click just changed
      // what is on disk; ask for a fresh scan instead of waiting it out.
      body: { magpie: magpiePayloadFromHash(), refresh: true },
    });
    if (merged && merged.providerSources) {
      const view = {
        ...merged.providerSources,
        plugins: { ...(merged.providerSources.plugins || {}), ...(merged.pluginScan || {}) },
      };
      applyProviderSources(view);
      // The scan usually answers while still running; this is the same bounded
      // follow-up the page uses after its own first read.
      startPluginScanPolling();
      loadProxyTargets();
      return;
    }
  } catch {
    // fall through to a full reload below
  }
  await load();
}

// --- reporting a card ------------------------------------------------------
//
// Every card offers one way to tell us something is wrong, and the report is
// written for the user: the service assembles it from an allowlist, so nothing
// the page sends can leak a credential or widen what gets posted. The page
// cannot open a link itself (magpie's sandbox carries allow-scripts only, with
// no allow-popups), so the local service opens the finished GitHub URL in the
// system browser on the user's behalf. Nothing is posted automatically: the
// user presses Create on GitHub, having seen the whole body first.

let reportProviderId = "";
let reportRequest = null;
let reportTimer = 0;
let reportSeq = 0;

function setReportError(message) {
  const node = byId("report-error");
  node.textContent = message || "";
  node.hidden = !message;
}

function setReportStatus(message) {
  const node = byId("report-status");
  node.textContent = message || "";
  node.hidden = !message;
}

async function refreshReport() {
  const seq = (reportSeq += 1);
  setReportError("");
  const note = byId("report-note").value;
  byId("report-draft").textContent = text.reportPreparing;
  try {
    const data = await api("api/report", {
      method: "POST",
      body: { provider: reportProviderId, note, language: langKey },
    });
    if (seq !== reportSeq) return;
    reportRequest = data?.report ?? null;
    byId("report-draft").textContent = reportRequest?.body || "";
  } catch (error) {
    if (seq !== reportSeq) return;
    reportRequest = null;
    byId("report-draft").textContent = "";
    setReportError(serverErrorText(error));
  }
}

function scheduleReport() {
  window.clearTimeout(reportTimer);
  reportTimer = window.setTimeout(() => {
    reportTimer = 0;
    refreshReport();
  }, 350);
}

function openReportDialog(provider) {
  // Only the id crosses into the dialog. The service resolves every field it
  // puts in the report from that id, so the page cannot choose what a report
  // says about a card — only which card and what the reporter typed.
  reportProviderId = String(provider.id || "");
  reportRequest = null;
  setReportError("");
  setReportStatus("");
  byId("report-note").value = "";
  byId("report-card").textContent = provider.name || provider.id;
  const dialog = byId("report-dialog");
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
  refreshReport();
}

function closeReportDialog() {
  window.clearTimeout(reportTimer);
  reportTimer = 0;
  reportSeq += 1;
  const dialog = byId("report-dialog");
  if (typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
}

async function copyReportBody() {
  const body = reportRequest?.body || "";
  if (!body) return;
  setReportError("");
  try {
    await navigator.clipboard.writeText(body);
    toast(text.reportCopied);
    return;
  } catch {
    // This document has an opaque origin, so the clipboard permission can be
    // refused. Fall back to selecting the draft so the text is still
    // reachable, and say so plainly if even that is blocked.
  }
  const pre = byId("report-draft");
  try {
    const range = document.createRange();
    range.selectNodeContents(pre);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    if (document.execCommand("copy")) {
      toast(text.reportCopied);
      return;
    }
  } catch {
    /* fall through to the honest message */
  }
  setReportError(text.reportCopyFailed);
}

async function openReportOnGitHub() {
  setReportError("");
  setReportStatus("");
  if (!reportRequest?.url) await refreshReport();
  if (!reportRequest?.url) {
    setReportError(text.reportBuildFailed);
    return;
  }
  const button = byId("report-open");
  button.disabled = true;
  try {
    await api("api/report/open", { method: "POST", body: { url: reportRequest.url } });
    setReportStatus(text.reportOpened);
  } catch (error) {
    setReportError(serverErrorText(error));
  } finally {
    button.disabled = false;
  }
}

// --- keeping a signed-out identity ------------------------------------------
//
// A signed-out account keeps its directory, its profile and its pinned
// fingerprint, so the next sign-in for that credential presents the same
// machine. GET /api/accounts lists those identities (never a path, never a
// credential); the accounts page renders them, and DELETE
// /api/accounts/<provider>/<key> clears one that is not signed in.

// The second confirmation: the confirm dialog asks, and only its action
// button deletes. The pending target is remembered by the confirm controller,
// so a cancelled dialog never touches anything.
function askClearIdentity(account) {
  const dialog = byId("confirm-dialog");
  if (dialog.open) return;
  confirmController.ask(account.key, accountLabel(account));
  confirmKind = "identity";
  pendingIdentity = account;
  byId("confirm-title").textContent = text.identitiesClearTitle;
  byId("confirm-copy").textContent = text.identitiesClearCopy.replace(
    "{name}",
    accountLabel(account),
  );
  byId("confirm-action").textContent = text.identitiesClearConfirm;
  setConfirmError("");
  setConfirmBusy(false);
  dialog.showModal();
}

// Deletes the identity and refreshes the accounts table. A failure keeps the
// identity and says why; both outcomes are reported on the accounts page.
async function clearIdentity(account) {
  if (clearingAccount) return;
  clearingAccount = true;
  accountIdentitiesError = "";
  accountsNotice = "";
  renderAccounts();
  try {
    await api(accountIdentityPath(account.provider, account.key), { method: "DELETE" });
    accountsNotice = text.accountsCleared;
    await loadAccountIdentities();
  } catch (error) {
    accountIdentitiesError = accountErrorText(error);
  } finally {
    clearingAccount = false;
    renderAccounts();
  }
}

// Reads the accounts. A failed read is reported on the accounts page and the
// table keeps whatever it had; it never blocks the rest of the page.
async function loadAccountIdentities() {
  try {
    const data = await api("api/accounts");
    accountIdentities = Array.isArray(data?.accounts) ? data.accounts : [];
    accountIdentitiesError = "";
  } catch (error) {
    accountIdentitiesError = serverErrorText(error);
  } finally {
    if (accountDetailContext) {
      const updated = findAccountRecord(accountDetailContext.provider, accountDetailContext.key);
      if (updated) {
        accountDetailContext.account = updated;
        renderDetailBrowser();
      }
    }
    renderAccounts();
    // The counts order the main list, so the cards are laid out again once the
    // identities arrive. The split does not depend on them: no card moves
    // between the main list and the collapsed catalog.
    renderProviders(providerCatalog);
    renderProxies();
  }
}

// --- assets page ----------------------------------------------------------
//
// The asset registry (GET /api/assets) backs this page's own list. The table,
// the search and the type picker all work on the same small array in memory;
// like the account table, the view state is per document and never persisted.

const ASSET_TYPE_KEY = {
  "google-mail": "assetTypeGoogleMail",
  "microsoft-mail": "assetTypeMicrosoftMail",
  "cn-phone": "assetTypeCnPhone",
  "apple-id": "assetTypeAppleId",
};

function assetTypeLabel(type) {
  return text[ASSET_TYPE_KEY[type]] || String(type || "");
}

function setAssetNotice(message, kind = "") {
  const node = byId("asset-notice");
  node.textContent = message || "";
  node.hidden = !message;
  node.dataset.kind = kind;
}

function setAssetError(message) {
  const node = byId("asset-error");
  node.textContent = message || "";
  node.hidden = !message;
}

function setAssetDeleteError(message) {
  const node = byId("asset-delete-error");
  node.textContent = message || "";
  node.hidden = !message;
}

function replaceAsset(asset) {
  const index = assets.findIndex((item) => item?.id === asset?.id);
  if (index >= 0) assets[index] = asset;
  else assets.unshift(asset);
}

function assetRow(asset) {
  const row = document.createElement("div");
  row.className = "asset-row tbl-row";
  row.dataset.assetId = String(asset?.id ?? "");

  const typeField = accountCell("asset-type-cell asset-cell-type", text.assetColType);
  typeField.textContent = assetTypeLabel(asset?.type);

  const accountField = accountCell("asset-account-cell asset-cell-account", text.assetColAccount);
  accountField.textContent = typeof asset?.account === "string" ? asset.account : "";

  const noteField = accountCell("asset-note-cell asset-cell-note", text.assetColNote);
  const note = typeof asset?.note === "string" ? asset.note : "";
  if (note) {
    noteField.textContent = note;
  } else {
    noteField.classList.add("is-empty");
    noteField.textContent = "—";
  }

  const createdField = accountCell("asset-created-cell asset-cell-created", text.assetColCreated);
  createdField.textContent = formatAssetTime(asset?.createdAt, langKey) || text.never;

  const actions = accountCell("asset-actions asset-cell-actions", text.assetColActions);
  actions.append(
    miniButton(text.assetEdit, () => openAssetDialog(asset)),
    miniButton(text.assetDelete, () => openAssetDeleteDialog(asset), true),
  );

  row.append(typeField, accountField, noteField, createdField, actions);
  return row;
}

function renderAssets() {
  const list = byId("assets-list");
  const table = byId("asset-table");
  const empty = byId("assets-empty");
  const total = assets.length;
  byId("asset-count").textContent = String(total);
  byId("asset-total").textContent = text.assetTotal.replace("{count}", String(total));
  setAssetNotice(assetsError, assetsError ? "error" : "");
  const visible = filterAssets(assets, { query: assetQuery, type: assetFilterType });
  empty.hidden = total > 0;
  table.hidden = total === 0;
  list.textContent = "";
  if (total === 0) return;
  if (!visible.length) {
    const note = document.createElement("p");
    note.className = "proxy-filter-empty";
    note.textContent = text.assetNoMatch;
    list.append(note);
    return;
  }
  for (const asset of visible) list.append(assetRow(asset));
}

async function loadAssets() {
  try {
    const data = await api("api/assets");
    assets = Array.isArray(data?.assets) ? data.assets : [];
    assetsError = "";
  } catch (error) {
    assetsError = assetErrorText(error) || text.assetLoadFailed;
  } finally {
    renderAssets();
  }
}

function openAssetDialog(asset = null) {
  const dialog = byId("asset-dialog");
  const editing = Boolean(asset);
  assetDialogContext = editing ? { asset } : null;
  byId("asset-dialog-title").textContent = editing ? text.assetDialogEditTitle : text.assetDialogTitle;
  byId("asset-type").value = editing ? asset.type : ASSET_TYPES[0];
  byId("asset-account").value = editing && typeof asset.account === "string" ? asset.account : "";
  byId("asset-note").value = editing && typeof asset.note === "string" ? asset.note : "";
  setAssetError("");
  if (!dialog.open) dialog.showModal();
  byId("asset-account").focus();
}

function closeAssetDialog() {
  const dialog = byId("asset-dialog");
  if (dialog.open) dialog.close();
  assetDialogContext = null;
}

function assetFormValues() {
  return {
    type: byId("asset-type").value,
    account: byId("asset-account").value,
    note: byId("asset-note").value,
  };
}

async function saveAsset() {
  if (assetSaving) return;
  const values = assetFormValues();
  const code = validateAssetForm(values);
  if (code) {
    setAssetError(assetErrorText({ code }));
    return;
  }
  const context = assetDialogContext;
  // The service normalizes a phone number the same way; sending the normalized
  // form keeps the response and the row identical.
  const account = normalizeAssetAccount(values.type, values.account);
  const note = typeof values.note === "string" ? values.note : "";
  const button = byId("asset-save");
  assetSaving = true;
  button.disabled = true;
  button.textContent = text.assetSaving;
  try {
    const data = context
      ? await api(`api/assets/${encodeURIComponent(context.asset.id)}`, {
          method: "PATCH",
          body: { type: values.type, account, note },
        })
      : await api("api/assets", {
          method: "POST",
          body: { type: values.type, account, note },
        });
    if (data?.asset) replaceAsset(data.asset);
    closeAssetDialog();
    renderAssets();
    toast(text.toastAssetSaved);
  } catch (error) {
    setAssetError(assetErrorText(error));
  } finally {
    assetSaving = false;
    button.disabled = false;
    button.textContent = text.assetSave;
  }
}

function openAssetDeleteDialog(asset) {
  assetDeleteContext = { asset };
  byId("asset-delete-copy").textContent = text.assetDeleteCopy.replace(
    "{account}",
    typeof asset?.account === "string" ? asset.account : "",
  );
  setAssetDeleteError("");
  byId("asset-delete-dialog").showModal();
}

function closeAssetDeleteDialog() {
  const dialog = byId("asset-delete-dialog");
  if (dialog.open) dialog.close();
  assetDeleteContext = null;
  setAssetDeleteError("");
}

async function confirmAssetDelete() {
  if (assetDeleting || !assetDeleteContext) return;
  const id = assetDeleteContext.asset?.id;
  if (!id) return;
  const button = byId("asset-delete-confirm");
  assetDeleting = true;
  button.disabled = true;
  try {
    await api(`api/assets/${encodeURIComponent(id)}`, { method: "DELETE" });
    assets = assets.filter((item) => item?.id !== id);
    closeAssetDeleteDialog();
    renderAssets();
    toast(text.toastAssetDeleted);
  } catch (error) {
    setAssetDeleteError(assetErrorText(error));
  } finally {
    assetDeleting = false;
    button.disabled = false;
  }
}

// --- provider sign-in dialog ----------------------------------------------
//
// One dialog per provider card. It chooses a proxy from the stored list (the
// page never receives a password), starts POST /api/signin with the installed
// plugin entry id carried on the card, then polls GET /api/signin while the
// isolated browser window is open. A close while the flow is still running
// cancels it first so no invisible flow is left behind.

let signInContext = null;
let signInTimer = null;
const signInProxyGuard = createRequestGuard();
let signInProxyController = null;
const signInTestingProxies = new Set();

function cancelSignInProxyTests() {
  signInProxyGuard.cancel();
  if (signInProxyController) {
    signInProxyController.abort();
    signInProxyController = null;
  }
  signInTestingProxies.clear();
}

function stopSignInPolling() {
  if (signInTimer) {
    clearTimeout(signInTimer);
    signInTimer = null;
  }
}

function startSignInPolling() {
  stopSignInPolling();
  signInTimer = setTimeout(pollSignIn, 800);
}

function setSignInNotice(message) {
  const node = byId("signin-notice");
  node.textContent = message || "";
  node.hidden = !message;
}

function setSignInError(message) {
  const node = byId("signin-error");
  node.textContent = message || "";
  node.hidden = !message;
}

// The server's exact code/message, never wrapped as an "unknown error".
// A code the UI can already say properly (proxy validation, the check dialog's
// own failures) is rendered localized; anything else keeps the raw pair.
// `not_found` is deliberately unmapped: the shared string names a proxy, but
// this renderer also serves account and hosting routes where it means an
// account, so the server's own message is the honest one there.
function serverErrorText(error) {
  const code = error?.code ? String(error.code) : "";
  const message = error?.serverMessage ? String(error.serverMessage) : "";
  // "network" is raised by our own fetch wrapper, not by the service, and it
  // has no serverMessage. Showing that bare word in the sign-in dialog tells
  // the user nothing; it has a localized string like every other code.
  if (code === "network") return text.errorNetwork;
  const impitMessage = impitErrorText(code);
  if (impitMessage) return impitMessage;
  const key = (code !== "not_found" ? errorKeys[code] : undefined) || checkErrorKeys[code];
  if (key && text[key]) return text[key];
  return [code, message].filter(Boolean).join(" · ") || apiErrorText(error);
}

function signInStateLabel(state) {
  if (state === "authorizing") return text.signInStateAuthorizing;
  if (state === "waiting-login") return text.signInStateWaiting;
  if (state === "waiting-code") return text.signInStateWaitingCode;
  if (state === "finishing") return text.signInStateFinishing;
  if (state === "done") return text.signInStateDone;
  if (state === "error") return text.signInStateError;
  if (state === "cancelled") return text.signInStateCancelled;
  return state ? String(state) : "";
}

function renderSignIn() {
  const context = signInContext;
  if (!context) return;
  const flow = context.flow;
  const state = flow?.state || "";
  const active = signInActive(state);

  const status = byId("signin-status");
  const statusState = byId("signin-status-state");
  const statusDetail = byId("signin-status-detail");
  status.hidden = !state;
  statusState.className = `signin-status-state${state ? ` ${state}` : ""}`;
  statusState.textContent = signInStateLabel(state);

  if (state === "done") {
    // Three different outcomes, and the user asked for one of them. Saying
    // "signed in" for all three is how a discarded fingerprint used to look
    // exactly like a renewed one.
    statusDetail.textContent = flow?.rotated
      ? text.signInDoneRotated
      : flow?.pinDiscarded
        ? text.signInDoneKeptPin
        : text.signInDone;
    statusDetail.hidden = false;
  } else if (state === "error") {
    statusDetail.textContent = serverErrorText(flow?.error);
    statusDetail.hidden = false;
  } else if (state === "cancelled") {
    statusDetail.textContent = text.signInCancelled;
    statusDetail.hidden = false;
  } else if (state === "waiting-code") {
    // The plugin's own instruction ("code sent to 138****0000") when it has
    // one; the local line only when it did not.
    statusDetail.textContent = flow?.instructions ? String(flow.instructions) : text.signInCodePrompt;
    statusDetail.hidden = false;
  } else {
    const warning = state === "waiting-login" ? navigationWarningText(flow?.warning, "signInNavigationWarning") : "";
    statusDetail.textContent = warning;
    statusDetail.hidden = !warning;
  }

  const result = byId("signin-result");
  if (state === "done" && flow?.accountKey) {
    result.hidden = false;
    byId("signin-result-label").textContent = text.signInAccountKey;
    byId("signin-result-key").textContent = flow.accountKey;
  } else {
    result.hidden = true;
    byId("signin-result-key").textContent = "";
  }

  const awaitingCode = signInAwaitingCode(state);
  byId("signin-start").hidden = active || context.busy;
  byId("signin-start").disabled = context.busy;
  byId("signin-start").textContent = context.busy ? text.signInStarting : text.signInStart;
  byId("signin-cancel").hidden = !active;
  byId("signin-cancel").disabled = context.busy;
  // The code box appears only while the plugin is actually waiting for a code,
  // and the inputs the user already filled in stop being editable once the
  // flow owns them.
  const codeField = byId("signin-code-field");
  codeField.hidden = !awaitingCode;
  // A native flow can come back asking for the address the page ended on
  // instead of a code; the same box carries either, with its own label.
  const pasting = awaitingCode && context.flow?.native && Boolean(context.flow?.paste);
  byId("signin-code-label").textContent = pasting
    ? text.signInNativePasteLabel
    : text.signInCodeLabel;
  byId("signin-code").setAttribute("inputmode", pasting ? "url" : "numeric");
  byId("signin-code").disabled = context.busy;
  byId("signin-code-hint").hidden = true;
  byId("signin-submit-code").hidden = !awaitingCode;
  byId("signin-submit-code").disabled = context.busy;
  byId("signin-submit-code").textContent = context.busy
    ? text.signInCodeSubmitting
    : text.signInCodeSubmit;
  const inputs = byId("signin-inputs");
  for (const input of inputs.querySelectorAll("[data-input-key]")) {
    input.disabled = active || context.busy;
  }
  if (flow?.egressWarning) {
    setSignInNotice(text.signInEgressWarning.replace("{detail}", String(flow.egressWarning)));
  }
}

function renderSignInProxies() {
  const select = byId("signin-proxy");
  const previous = select.value;
  select.textContent = "";
  const direct = document.createElement("option");
  direct.value = "";
  direct.textContent = text.signInProxyDirect;
  select.append(direct);
  const ordered = orderSignInProxies(proxies, accountIdentities, signInContext?.provider);
  for (const proxy of ordered) {
    const option = document.createElement("option");
    option.value = proxy.id;
    // Name, address and probe latency/status only; never the password (the API
    // omits it and the page never sees it).
    option.textContent = formatSignInProxyOption(
      proxyForTarget(proxy, signInTarget(), proxyTargets),
      text,
      signInTestingProxies.has(proxy.id) || rowTests.has(proxy.id),
    );
    select.append(option);
  }
  // Re-sorting after the account histories arrive must not discard a choice.
  select.value = ordered.some((proxy) => proxy.id === previous) ? previous : "";
}

function selectedSignInProxy() {
  const id = byId("signin-proxy").value;
  return proxies.find((proxy) => proxy.id === id) || null;
}

// Both exits pickers sweep the same node list through the same route; keeping
// one probe call is what stops the two dialogs from drifting apart.
function probeProxy(proxy, target, signal) {
  return api(`api/proxies/${encodeURIComponent(proxy.id)}/test`, {
    method: "POST",
    ...(target ? { body: { provider: target } } : {}),
    signal,
  });
}

// One fold for both exits pickers. The sign-in dialog and the account detail
// dialog show the same nodes and probe them against the same target, so an
// answer has to land in the local list the same way in both places.
// Returns the entry it updated, or null when the list no longer holds that node.
function foldProbeAnswer(list, proxy, data, networkErrorText) {
  if (data?.proxy) {
    const next = withProbeResult(data.proxy, data.result);
    const index = list.findIndex((item) => item.id === next.id);
    if (index >= 0) list[index] = next;
    else list.push(next);
    return next;
  }
  const current = list.find((item) => item.id === proxy.id);
  if (!current) return null;
  if (data?.result) {
    Object.assign(current, withProbeResult(current, data.result));
    current.status = data.result.ok ? "ok" : "error";
    // Keep the row's generic number intact when this was a two-leg
    // probe; the provider number already went into latencyByProvider.
    // A two-leg probe whose exit leg failed has no exit number, so it
    // keeps what the row already showed instead of borrowing the
    // provider's round trip.
    const providerLeg = data.result.target?.kind === "provider";
    const stored = providerLeg
      ? (Number.isFinite(data.result.exitLatency) ? data.result.exitLatency : null)
      : data.result.latency;
    current.latency = Number.isFinite(stored)
      ? Math.round(stored)
      : providerLeg && Number.isFinite(current.latency)
        ? current.latency
        : null;
    current.errorCode = data.result.ok ? "" : data.result.errorCode || "unknown";
    current.error = data.result.ok ? "" : data.result.error || "";
    return current;
  }
  current.status = "error";
  current.errorCode = "network";
  current.error = networkErrorText;
  current.latency = null;
  return current;
}

// Re-read the stored proxies when the dialog opens so the dropdown reflects
// GET /api/proxies, not just the list bootstrap cached. A failed read keeps
// the bootstrap list; the dialog still works. Every candidate exit is then
// probed with bounded concurrency so the dropdown shows live latency to guide
// the user's choice.
async function refreshSignInProxies() {
  const context = signInContext;
  const target = signInTarget();
  cancelSignInProxyTests();
  const tokenForSweep = signInProxyGuard.begin();
  const controller = new AbortController();
  signInProxyController = controller;
  try {
    const data = await api("api/proxies", { signal: controller.signal });
    if (!signInProxyGuard.isCurrent(tokenForSweep) || signInContext !== context) return;
    if (Array.isArray(data?.proxies)) {
      const select = byId("signin-proxy");
      const previous = select.value;
      proxies = data.proxies;
      renderSignInProxies();
      // Preserve a choice the user already made while the read was in flight.
      select.value = proxies.some((proxy) => proxy.id === previous) ? previous : "";
    }
  } catch (error) {
    if (error?.name === "AbortError") return;
    if (!signInProxyGuard.isCurrent(tokenForSweep) || signInContext !== context) return;
    // Keep whatever bootstrap already provided.
  }
  const ordered = orderSignInProxies(proxies, accountIdentities, context?.provider);
  for (const proxy of ordered) {
    if (proxy?.id) signInTestingProxies.add(proxy.id);
  }
  renderSignInProxies();
  await probeSignInProxies(
    ordered,
    (proxy, { signal }) => probeProxy(proxy, target, signal),
    {
      signal: controller.signal,
      onResult(proxy, data) {
        if (!signInProxyGuard.isCurrent(tokenForSweep) || signInContext !== context) return;
        signInTestingProxies.delete(proxy.id);
        foldProbeAnswer(proxies, proxy, data, text.errorNetwork);
        renderSignInProxies();
        renderProxies();
      },
    },
  );
  if (signInProxyGuard.isCurrent(tokenForSweep)) {
    signInTestingProxies.clear();
    if (signInProxyController === controller) signInProxyController = null;
    if (signInContext === context) renderSignInProxies();
  }
}

// The sign-in methods a plugin offers, when it offers several. ZCode has one
// per site (Z.ai, BigModel, a team seat), and signing in to the wrong site
// yields the wrong token, so the user picks instead of the flow silently
// taking the first one. Only the label travels: it is the exact key the
// service looks the method up by.
function signInMethodOptions(provider) {
  const methods = Array.isArray(provider?.signInMethods) ? provider.signInMethods : [];
  return methods.filter((label) => typeof label === "string" && label.trim());
}

function renderSignInMethods(provider) {
  const field = byId("signin-method-field");
  const select = byId("signin-method");
  const hint = byId("signin-method-hint");
  const options = signInMethodOptions(provider);
  select.textContent = "";
  // The picker only appears when there is a real choice to make.
  if (options.length < 2) {
    field.hidden = true;
    hint.hidden = true;
    return;
  }
  for (const label of options) {
    const option = document.createElement("option");
    option.value = label;
    option.textContent = label;
    select.append(option);
  }
  field.hidden = false;
  hint.hidden = false;
  hint.textContent = text.signInMethodHint;
}

function selectedSignInMethod() {
  const field = byId("signin-method-field");
  if (!field || field.hidden) return null;
  const value = byId("signin-method").value;
  return typeof value === "string" && value ? value : null;
}

// The fields the chosen method needs filled before it can start: a team's site,
// an enterprise VPC instance or a dedicated domain, a Personal Access Token.
// They come from the plugin's own declared prompts, already projected by the
// service (type, key, the plugin's question, a select's options), so the page
// renders them and sends the answers back with the request. Nothing is
// remembered: closing the dialog discards them.
function renderSignInInputs(provider) {
  const field = byId("signin-inputs-field");
  const host = byId("signin-inputs");
  const hint = byId("signin-inputs-hint");
  if (!field || !host) return;
  const fields = signInMethodFields(provider, selectedSignInMethod());
  host.textContent = "";
  if (fields.length === 0) {
    field.hidden = true;
    if (hint) hint.hidden = true;
    return;
  }
  fields.forEach((item, index) => {
    const wrap = document.createElement("div");
    wrap.className = "field signin-input";
    const id = `signin-input-${index}`;
    const label = document.createElement("label");
    label.setAttribute("for", id);
    label.textContent = item.message || item.key;
    wrap.append(label);
    if (item.type === "select" && Array.isArray(item.options) && item.options.length > 0) {
      const select = document.createElement("select");
      select.id = id;
      select.dataset.inputKey = item.key;
      const blank = document.createElement("option");
      blank.value = "";
      blank.textContent = text.signInInputChoose;
      select.append(blank);
      for (const option of item.options) {
        const node = document.createElement("option");
        node.value = option.value;
        node.textContent = option.label || option.value;
        select.append(node);
      }
      wrap.append(select);
    } else {
      const input = document.createElement("input");
      input.id = id;
      input.type = item.type === "password" ? "password" : "text";
      input.dataset.inputKey = item.key;
      input.autocomplete = "off";
      input.spellcheck = false;
      wrap.append(input);
    }
    host.append(wrap);
  });
  field.hidden = false;
  if (hint) {
    hint.hidden = false;
    hint.textContent = text.signInInputHint;
  }
}

function selectedSignInInputs() {
  const host = byId("signin-inputs");
  if (!host || byId("signin-inputs-field")?.hidden) return null;
  const values = {};
  for (const node of host.querySelectorAll("[data-input-key]")) {
    values[node.dataset.inputKey] = node.value;
  }
  return values;
}

// The identities of this provider that are signed out. Continuing one of them
// reuses its fingerprint instead of drawing a new one.
function renderSignInAccounts(provider) {
  const field = byId("signin-account-field");
  const select = byId("signin-account");
  const hint = byId("signin-account-hint");
  const options = retiredAccounts(accountIdentities, provider);
  const previous = select.value;
  select.textContent = "";
  select.disabled = false;
  // The picker only appears when there is a real choice to make.
  if (!options.length) {
    field.hidden = true;
    hint.hidden = true;
    return;
  }
  const fresh = document.createElement("option");
  fresh.value = "";
  fresh.textContent = text.signInAccountNew;
  select.append(fresh);
  for (const account of options) {
    const option = document.createElement("option");
    option.value = account.key;
    const view = accountIdentityView(account);
    const parts = [view.label];
    if (view.retiredAt) {
      parts.push(text.identitiesLastSignedIn.replace("{time}", formatTime(view.retiredAt)));
    }
    option.textContent = parts.join(" · ");
    select.append(option);
  }
  // Keep a choice the user already made while the list was being re-read;
  // otherwise a provider with exactly one kept identity preselects it.
  const available = new Set(options.map((account) => account.key));
  select.value = available.has(previous)
    ? previous
    : defaultAccountKey(accountIdentities, provider);
  field.hidden = false;
  hint.hidden = false;
  hint.textContent = signInIdentityHint();
}

// Continuing an identity reuses its machine; renewing one replaces it. The
// hint has to say which of the two this dialog is about to do, because the
// difference is the whole point of the choice.
function signInIdentityHint() {
  return signInContext?.rotate === true ? text.signInRotateHint : text.signInAccountHint;
}

// The identity the user picked, or null for a fresh account.
function selectedSignInAccount() {
  const field = byId("signin-account-field");
  if (!field || field.hidden) return null;
  const value = byId("signin-account").value;
  return typeof value === "string" && value ? value : null;
}

function openSignInDialog(provider, options = {}) {
  const dialog = byId("signin-dialog");
  // A signed-out account row reuses the same dialog. The provider comes from
  // the real bootstrap list; if it is not listed any more the account still
  // carries a real provider id and the service decides whether it can sign in.
  if (typeof provider === "string") {
    const id = provider;
    provider = accountProviderEntry(id) || {
      signInProvider: id,
      name: id,
      signInMethods: [],
      browserMethod: true,
      signableMethod: true,
    };
  }
  if (dialog.open || !providerCanSignIn(provider)) return;
  signInContext = {
    provider: provider.signInProvider,
    // The card itself, kept for the method picker: switching method rebuilds
    // the input fields from that method's own declared prompts.
    card: provider,
    name: provider.name || provider.signInProvider,
    preselectAccountKey: typeof options.accountKey === "string" ? options.accountKey : "",
    // The account row's "renew fingerprint" action asks for a new machine for
    // an identity that is still signed in -- the one case where no door
    // existed, because clearing an identity is refused while magpie holds the
    // credential.
    rotate: options.rotate === true,
    flow: null,
    busy: false,
  };
  byId("signin-provider").textContent = signInContext.name;
  renderSignInProviderNotice(provider);
  renderSignInMethods(provider);
  renderSignInInputs(provider);
  renderSignInAccounts(provider);
  renderSignInProxies();
  renderSignInPreselection();
  byId("signin-proxy").value = "";
  setSignInNotice("");
  setSignInError("");
  renderSignIn();
  dialog.showModal();
  byId("signin-start").focus();
  refreshSignInProxies();
  // The identity list is re-read when the dialog opens: an identity may have
  // been retired (or cleared) since the page loaded.
  loadAccountIdentities().then(() => {
    if (!signInContext) return;
    renderSignInAccounts(signInContext.provider);
    renderSignInProxies();
    renderSignInPreselection();
  });
}

// Mirrors a card's specialized risk notice inside the sign-in dialog so users
// opening sign-in directly (including from the Accounts tab) still see it while
// keeping the sign-in entry open.
function renderSignInProviderNotice(provider) {
  const node = byId("signin-provider-notice");
  if (!node) return;
  const message = localizedText(provider?.notice, langKey);
  const tone =
    provider?.noticeTone === "danger" || provider?.noticeTone === "warn"
      ? provider.noticeTone
      : "";
  if (!message) {
    node.textContent = "";
    delete node.dataset.tone;
    node.removeAttribute("role");
    node.hidden = true;
    return;
  }
  node.textContent = message;
  if (tone) {
    node.dataset.tone = tone;
    node.setAttribute("role", tone === "danger" ? "alert" : "note");
  } else {
    delete node.dataset.tone;
    node.setAttribute("role", "note");
  }
  node.hidden = false;
}

// The account row's "sign in again" action preselects the kept identity, so
// the next sign-in reuses that fingerprint instead of drawing a new one.
function renderSignInPreselection() {
  const key = signInContext?.preselectAccountKey || "";
  if (!key) return;
  const field = byId("signin-account-field");
  const select = byId("signin-account");
  const hint = byId("signin-account-hint");
  if (![...select.options].some((option) => option.value === key)) {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = accountLabel(
      accountIdentities.find((item) => item?.key === key) || { key },
    );
    select.append(option);
  }
  select.value = key;
  // A renewal is about THIS account. Letting the picker fall back to "new
  // account" would send no key at all, and the service would rightly drop the
  // rotation -- leaving a dialog that promised a new machine for an identity
  // it is no longer signing in to.
  select.disabled = signInContext?.rotate === true;
  field.hidden = false;
  hint.hidden = false;
  hint.textContent = signInIdentityHint();
}

// A provider magpie signs in itself (a built-in such as Antigravity) has no
// plugin method to run, so the service drives magpie's own command line
// instead. Its states are folded onto the vocabulary the dialog already
// renders, so the entry behaves the same way whatever door it came through.
const NATIVE_STATE_ALIAS = {
  starting: "authorizing",
  waiting: "waiting-login",
  "paste-required": "waiting-code",
};

function nativeFlow(flow) {
  if (!flow || typeof flow !== "object") return null;
  const code = typeof flow.code === "string" ? flow.code : "";
  const paste = typeof flow.paste === "string" ? flow.paste : "";
  return {
    state: NATIVE_STATE_ALIAS[flow.state] || flow.state || "idle",
    native: true,
    paste,
    code,
    url: typeof flow.url === "string" ? flow.url : "",
    // The native controller reports its failure as a plain string; the
    // dialog's error line reads the `{ code, serverMessage }` shape.
    error: typeof flow.error === "string" && flow.error ? { serverMessage: flow.error } : "",
    instructions: code
      ? `${text.signInNativeCode}: ${code}`
      : paste
        ? text.signInNativePaste
        : "",
    accountKey: null,
  };
}

// magpie's own agent name for a card: the registry and magpie-only cards carry
// it as `agentId`; the card id is the same name otherwise.
function nativeSignInAgent(card) {
  return String(card?.agentId || card?.id || "");
}

function signInIsNative(context) {
  return Boolean(context?.flow?.native);
}

async function startSignIn() {
  const context = signInContext;
  if (!context || context.busy) return;
  cancelSignInProxyTests();
  renderSignInProxies();
  context.busy = true;
  setSignInError("");
  setSignInNotice("");
  renderSignIn();
  try {
    // Two doors: an installed plugin's own method, or — when there is none —
    // magpie signing the provider in itself. The second one is what makes a
    // built-in provider reachable at all.
    // The door is read from the card: a native-only card has no
    // `signInProvider`, so `context.provider` is null for exactly the cards
    // that need the native door.
    const native = signInDoor(context.card) === "native";
    const result = native
      ? await api("api/native-signin", { method: "POST", body: { agent: nativeSignInAgent(context.card) } })
      : await api("api/signin", {
          method: "POST",
          body: signInPayload(
            context.provider,
            selectedSignInProxy(),
            selectedSignInMethod(),
            selectedSignInAccount(),
            selectedSignInInputs(),
            context.rotate === true,
          ),
        });
    if (signInContext !== context) return;
    context.busy = false;
    if (native) {
      context.flow = nativeFlow(result?.flow) || { state: "authorizing", native: true };
      setSignInNotice(context.flow.instructions || text.signInOpened);
      renderSignIn();
      startSignInPolling();
      return;
    }
    // The service answers as soon as the flow is ready: right after the
    // browser window opens, or — for a code plugin like Loomy — after it sent
    // the code and is waiting for the user to type it back. Asking the service
    // for the real state keeps this honest instead of assuming a browser.
    const state = typeof result?.flow?.state === "string" ? result.flow.state : "waiting-login";
    context.flow = {
      state,
      accountKey: null,
      instructions: result?.instructions || "",
      egressWarning: typeof result?.flow?.egressWarning === "string" ? result.flow.egressWarning : "",
    };
    setSignInNotice(state === "waiting-code" ? text.signInCodePrompt : text.signInOpened);
    renderSignIn();
    startSignInPolling();
  } catch (error) {
    if (signInContext !== context) return;
    context.busy = false;
    setSignInError(serverErrorText(error));
    renderSignIn();
  }
}

// Hands the one-time code to the waiting flow. The service then runs the
// plugin's callback; polling picks up the result the same way it does for a
// browser sign-in.
async function submitSignInCode() {
  const context = signInContext;
  if (!context || context.busy) return;
  const code = typeof byId("signin-code").value === "string" ? byId("signin-code").value.trim() : "";
  if (!code) return;
  context.busy = true;
  setSignInError("");
  renderSignIn();
  try {
    // A native flow that needs the page's own address back gets it through the
    // same box the one-time code uses: both are "type what the page shows".
    const data =
      signInIsNative(context) && context.flow?.paste
        ? await api("api/native-signin/paste", { method: "POST", body: { text: code } })
        : await api("api/signin/code", { method: "POST", body: signInCodePayload(code) });
    if (signInContext !== context) return;
    context.busy = false;
    const flow = signInIsNative(context) ? nativeFlow(data?.flow) : data?.flow;
    if (flow) context.flow = flow;
    byId("signin-code").value = "";
    renderSignIn();
    startSignInPolling();
  } catch (error) {
    if (signInContext !== context) return;
    context.busy = false;
    setSignInError(serverErrorText(error));
    renderSignIn();
  }
}

async function pollSignIn() {
  signInTimer = null;
  const context = signInContext;
  if (!context || !byId("signin-dialog").open) return;
  const previousState = context.flow?.state || "";
  try {
    const data = await api(signInIsNative(context) ? "api/native-signin" : "api/signin");
    if (signInContext !== context) return;
    const flow = signInIsNative(context) ? nativeFlow(data?.flow) : data?.flow;
    if (flow) context.flow = flow;
  } catch (error) {
    if (signInContext !== context) return;
    setSignInError(serverErrorText(error));
    renderSignIn();
    return;
  }
  renderSignIn();
  const state = context.flow?.state || "";
  if (state === "done" && previousState !== "done") {
    // The account is signed in again, so it is no longer a retired identity.
    loadAccountIdentities().then(() => {
      if (signInContext) renderSignInAccounts(signInContext.provider);
    });
  }
  if (signInContext === context && signInActive(state)) {
    startSignInPolling();
  }
}

async function cancelSignIn() {
  const context = signInContext;
  if (!context) return;
  context.busy = true;
  renderSignIn();
  try {
    const data = await api(signInIsNative(context) ? "api/native-signin/cancel" : "api/signin/cancel", {
      method: "POST",
    });
    if (signInContext !== context) return;
    const flow = signInIsNative(context) ? nativeFlow(data?.flow) : data?.flow;
    context.flow = flow || { ...(context.flow || {}), state: "cancelled" };
    context.busy = false;
    stopSignInPolling();
    renderSignIn();
  } catch (error) {
    if (signInContext !== context) return;
    context.busy = false;
    setSignInError(serverErrorText(error));
    renderSignIn();
  }
}

function cleanupSignInDialog() {
  stopSignInPolling();
  cancelSignInProxyTests();
  signInContext = null;
  renderSignInProviderNotice(null);
  setSignInNotice("");
  setSignInError("");
  byId("signin-inputs").textContent = "";
  byId("signin-code-field").hidden = true;
  byId("signin-code").value = "";
  byId("signin-submit-code").hidden = true;
  byId("signin-result").hidden = true;
  byId("signin-result-key").textContent = "";
  byId("signin-status").hidden = true;
}

function closeSignInDialog() {
  const dialog = byId("signin-dialog");
  if (signInContext && signInActive(signInContext.flow?.state)) {
    // Cancel first, then close: closing must never leave a running flow that
    // the user can no longer see.
    cancelSignIn().finally(() => {
      if (byId("signin-dialog").open) byId("signin-dialog").close();
      else cleanupSignInDialog();
    });
    return;
  }
  if (dialog.open) dialog.close();
  else cleanupSignInDialog();
}

// The launcher forwards magpie's provider list in the navigation hash. It is
// untrusted input: a bad parse falls back to the local list. The raw payload
// is posted to the service for normalization; the real shape of
// `providers:list` has not been verified on this machine.
function magpiePayloadFromHash() {
  try {
    const raw = new URLSearchParams(String(location.hash || "").replace(/^#/, "")).get("providers");
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function pluginScanNote(plugins) {
  if (plugins?.available) {
    return text.providerPluginsFound
      .replace("{count}", String(plugins.count ?? 0))
      .replace("{browser}", String(plugins.browserMethods ?? 0));
  }
  if (plugins?.pollGaveUp) return text.providerPluginsScanTimedOut;
  if (plugins?.scanning || plugins?.stale) return text.providerPluginsScanning;
  // A scan that reported an error is a FAILED scan, not an absent feature:
  // name the failure and quote the service's own diagnostic. "unavailable" is
  // kept for a scan that never produced an error at all.
  if (plugins?.error) {
    return text.providerPluginsFailed.replace("{error}", String(plugins.error).slice(0, 200));
  }
  return text.providerPluginsUnavailable;
}

// The add entries on the cards come from the installed-plugin scan, and the
// service starts that scan on the first /api/provider-sources read. The first
// answer is produced while the scan child is still running (`scanning: true`),
// so its cards carry no sign-in methods; without a follow-up read the page
// would keep saying "Scanning installed plugins…" with no entry until the user
// reloaded by hand.
//
// So the page follows the scan on a bounded schedule. The loop is independent
// of the sign-in and score timers, never stacks a request on an in-flight one,
// pauses while the page is hidden, and gives up with an honest note instead of
// claiming a live scan forever.
let pluginScanPoll = null;
let providerSourcesView = null;

function stopPluginScanPolling() {
  const poll = pluginScanPoll;
  pluginScanPoll = null;
  if (!poll) return;
  poll.guard.cancel();
  if (poll.timer) clearTimeout(poll.timer);
}

function applyProviderSources(view) {
  providerSourcesView = view;
  const providers = view && Array.isArray(view.providers) ? view.providers : [];
  renderProviders(providers);
  renderProviderSources(view);
}

// The scan did not settle inside the poll budget. Stop and say so: leaving the
// "scanning" note up would claim a scan that may no longer be running.
function abandonPluginScanPolling() {
  stopPluginScanPolling();
  if (!providerSourcesView) return;
  applyProviderSources({
    ...providerSourcesView,
    plugins: { ...(providerSourcesView.plugins || {}), scanning: false, pollGaveUp: true },
  });
}

function schedulePluginScanPoll() {
  if (!pluginScanPoll || pluginScanPoll.inflight) return;
  pluginScanPoll.timer = setTimeout(runPluginScanPoll, PLUGIN_SCAN_POLL_INTERVAL_MS);
}

async function runPluginScanPoll() {
  const poll = pluginScanPoll;
  if (!poll || poll.inflight) return;
  poll.timer = null;
  // A hidden page must not keep the service busy. The visibilitychange handler
  // continues the same bounded budget once the page is visible again.
  if (document.hidden) return;
  if (poll.attempts >= PLUGIN_SCAN_POLL_MAX_ATTEMPTS) {
    abandonPluginScanPolling();
    return;
  }
  poll.attempts += 1;
  poll.inflight = true;
  const token = poll.guard.begin();
  let merged = null;
  try {
    merged = await api("api/provider-sources", {
      method: "POST",
      body: { magpie: magpiePayloadFromHash() },
    });
  } catch {
    merged = null;
  }
  // A newer load() (or a stopped loop) owns the state now; a late answer from
  // this request must not touch it.
  if (pluginScanPoll !== poll || !poll.guard.isCurrent(token)) return;
  poll.inflight = false;
  if (!merged || !merged.providerSources) {
    // One failed read must not freeze the cards on "scanning": retry until the
    // budget runs out.
    schedulePluginScanPoll();
    return;
  }
  const view = {
    ...merged.providerSources,
    plugins: { ...(merged.providerSources.plugins || {}), ...(merged.pluginScan || {}) },
  };
  applyProviderSources(view);
  const stillScanning = shouldPollPluginScan(view.plugins);
  // The target catalogue is populated by the same plugin scan. Re-read it on
  // the first poll and once the scan settles, so a slow scan does not leave the
  // picker permanently empty.
  if (poll.attempts === 1 || !stillScanning) loadProxyTargets();
  if (stillScanning) schedulePluginScanPoll();
  else stopPluginScanPolling();
}

function startPluginScanPolling() {
  stopPluginScanPolling();
  if (!shouldPollPluginScan(providerSourcesView?.plugins)) return;
  const guard = createRequestGuard();
  pluginScanPoll = { guard, attempts: 0, inflight: false, timer: null };
  schedulePluginScanPoll();
}

function renderProviderSources(view) {
  const node = byId("provider-sources");
  if (!node) return;
  if (!view) {
    node.hidden = true;
    return;
  }
  node.hidden = false;
  const fromMagpie = view.source === "magpie";
  const badge = byId("provider-sources-badge");
  badge.textContent = fromMagpie ? text.providersSourceMagpie : text.providersSourceLocal;
  badge.dataset.source = fromMagpie ? "magpie" : "local";
  const note = byId("provider-sources-note");
  const pluginNote = pluginScanNote(view.plugins);
  if (!fromMagpie) {
    note.textContent = `${text.providersDiffUnavailable} · ${pluginNote}`;
    return;
  }
  const counts = view.counts || {};
  const differences = (Number(counts.localOnly) || 0) + (Number(counts.magpieOnly) || 0);
  const diffNote = differences === 0
    ? text.providersDiffNone
    : text.providersDiff
        .replace("{both}", String(counts.both ?? 0))
        .replace("{localOnly}", String(counts.localOnly ?? 0))
        .replace("{magpieOnly}", String(counts.magpieOnly ?? 0));
  note.textContent = `${diffNote} · ${pluginNote}`;
}

// How many accounts each provider has, from the identities read. The count only
// orders the main list, so a pending or failed read leaves the order the
// service sent instead of blocking the cards.
function accountCounts() {
  const counts = {};
  for (const account of Array.isArray(accountIdentities) ? accountIdentities : []) {
    const id = typeof account?.provider === "string" ? account.provider : "";
    if (!id) continue;
    counts[id] = (counts[id] || 0) + 1;
  }
  return counts;
}

// The page has two regions and only two: the main list of providers a user can
// sign in to right now (the ones with the most accounts first), and one
// collapsed catalog holding every other subscription provider the local data
// knows about, so no subscription service quietly disappears from the page.
// The split itself is pure and lives in ui/provider-state.js.
function renderProviders(items) {
  providerCatalog = Array.isArray(items) ? items : [];
  const list = byId("providers-list");
  const more = byId("providers-more");
  const moreList = byId("providers-more-list");
  const empty = byId("providers-empty");
  byId("provider-count").textContent = String(providerCatalog.length);
  const counts = countAccountsByProvider(accountIdentities);
  renderedProviderCounts = counts;
  const { primary, other } = partitionProviders(providerCatalog, counts);
  // The query narrows both grids, the collapsed one included: a provider the
  // user cannot find is the same to them as a provider that is not there.
  const searching = providerQuery.trim().length > 0;
  const categoryActive = providerCategory !== "all";
  const shownPrimary = filterProvidersByCategory(
    filterProviders(primary, providerQuery, langKey),
    providerCategory,
    counts,
  );
  const shownOther = filterProvidersByCategory(
    filterProviders(other, providerQuery, langKey),
    providerCategory,
    counts,
  );
  const shown = shownPrimary.length + shownOther.length;
  byId("providers-search-status").textContent = (searching || categoryActive)
    ? text.providersSearchCount
      .replace("{shown}", String(shown))
      .replace("{total}", String(providerCatalog.length))
    : "";
  // An empty grid means two different things and they are not the same
  // message: nothing is installed yet, or nothing matched what was typed.
  const noMatch = searching && providerCatalog.length > 0;
  byId("providers-empty-title").textContent = noMatch ? text.providersNoMatchTitle : text.providersEmptyTitle;
  byId("providers-empty-copy").textContent = noMatch ? text.providersNoMatchCopy : text.providersEmptyCopy;
  if (!noMatch && categoryActive && providerCatalog.length > 0) {
    byId("providers-empty-title").textContent = text.providersNoMatchTitle;
    byId("providers-empty-copy").textContent = text.providersNoMatchCopy;
  }
  empty.hidden = shown > 0;
  list.hidden = shownPrimary.length === 0;
  list.textContent = "";
  for (const provider of shownPrimary) list.append(providerCard(provider));
  if (!more) return;
  more.hidden = shownOther.length === 0;
  byId("providers-more-count").textContent = String(shownOther.length);
  moreList.textContent = "";
  for (const provider of shownOther) moreList.append(providerCard(provider));
}

// A match behind the collapsed section would be a hidden answer, so a search
// opens it. Done on the keystroke rather than in renderProviders, so a data
// refresh never re-opens a section the user closed on purpose.
function revealProviderMatches() {
  const more = byId("providers-more");
  if (!more || more.hidden) return;
  if (byId("providers-more-list").children.length > 0) more.open = true;
}

async function refreshProviders() {
  if (providersRefreshing) return;
  providersRefreshing = true;
  byId("providers-refresh").disabled = true;
  try {
    const merged = await api("api/provider-sources", {
      method: "POST",
      body: { magpie: magpiePayloadFromHash(), refresh: true },
    });
    if (merged?.providerSources) {
      applyProviderSources(merged.providerSources);
      startPluginScanPolling();
    }
    await Promise.all([loadProxyTargets(), loadAccountIdentities()]);
    toast(text.providersRefreshed);
  } catch (error) {
    toast(apiErrorText(error));
  } finally {
    providersRefreshing = false;
    byId("providers-refresh").disabled = false;
  }
}

function render(data) {
  const view = data?.providerSources;
  providerSourcesView = view || null;
  const providers = view && Array.isArray(view.providers)
    ? view.providers
    : Array.isArray(data?.providers) ? data.providers : [];
  proxies = Array.isArray(data?.proxies) ? data.proxies : [];
  checkProxies = proxies;
  renderProviders(providers);
  renderProviderSources(view);
  renderProxies();
  byId("version").textContent = data?.version ? `v${data.version}` : "";
  const ready = data?.service?.status === "ready";
  setServiceState(ready ? "ready" : "error", ready ? text.ready : text.failed);
  byId("retry").hidden = ready;
}

// --- one-time login browser setup -----------------------------------------
//
// The setup card is driven entirely by /api/environment. It is shown for as
// long as the API has answered (missing/preparing/ready/error/cancelled), so
// the user can always see where the browser lives and how the download was
// verified; in the ready state it carries a Ready badge and no action button.
// While a prepare job is running the page polls /api/environment/job until the
// phase leaves preparing, then every control except the one that fits the
// settled state is hidden, so the card never keeps an inert button around.

function environmentBadgeFor(phase) {
  if (phase === "ready") return text.environmentBadgeReady;
  if (phase === "preparing") return text.environmentBadgePreparing;
  if (phase === "error") return text.environmentBadgeError;
  if (phase === "cancelled") return text.environmentBadgeCancelled;
  return text.environmentBadgeMissing;
}

// The default asset ships a published sha256 that defaultInstaller always
// enforces, so it is verified even before the first install. An override only
// counts as verified once its own digest matches; an override without a
// digest stays unverified. The manager may report this as a boolean or as a
// status string, so both shapes are accepted.
function environmentChecksumVerified(env) {
  if (env?.checksumVerified === true) return true;
  const status = String(env?.checksumStatus || "").toLowerCase();
  if (status === "verified" || status === "ok" || status === "published") return true;
  return env?.assetOverride === false;
}

function environmentRequestErrorText(error) {
  const code = error?.code;
  if (code && environmentErrorKeys[code]) return text[environmentErrorKeys[code]];
  const impitMessage = impitErrorText(code);
  if (impitMessage) return impitMessage;
  return apiErrorText(error);
}

function stopEnvironmentPolling() {
  if (environmentTimer) {
    clearTimeout(environmentTimer);
    environmentTimer = null;
  }
}

function startEnvironmentPolling() {
  stopEnvironmentPolling();
  environmentTimer = setTimeout(pollEnvironment, 1000);
}

async function pollEnvironment() {
  environmentTimer = null;
  if (!environment || environmentPhase(environment, environmentJob) !== "preparing") return;
  try {
    const data = await api("api/environment/job");
    if (data?.environment) environment = data.environment;
    if (data && "job" in data) environmentJob = data.job;
    environmentRequestError = "";
  } catch (error) {
    // One dropped poll must not stop the loop; the next tick retries.
    environmentRequestError = environmentRequestErrorText(error);
  }
  renderEnvironment();
}

function renderEnvironment() {
  const card = byId("environment-setup");
  if (!environment) {
    card.hidden = true;
    stopEnvironmentPolling();
    return;
  }
  const phase = environmentPhase(environment, environmentJob);
  card.hidden = false;

  const badge = byId("environment-badge");
  badge.textContent = environmentBadgeFor(phase);
  badge.dataset.state = phase;

  byId("environment-size-value").textContent = text.environmentSizeValue
    .replace("{size}", formatBytes(environment.downloadBytes) || text.unknown)
    .replace("{extracted}", formatBytes(environment.extractedBytes) || text.unknown);
  byId("environment-disk-value").textContent = text.environmentDiskValue
    .replace("{free}", formatBytes(environment.freeBytes) || text.unknown)
    .replace("{required}", formatBytes(environment.requiredDiskBytes) || text.unknown);
  byId("environment-location-value").textContent = environment.installDir || text.unknown;

  const checksumNote = environmentChecksumVerified(environment)
    ? text.environmentChecksumVerified
    : text.environmentChecksumUnverified;
  byId("environment-note").textContent = `${text.environmentNote} ${checksumNote}`;

  const progress = environmentJob?.progress || {};
  const percent = environmentPercent(environment, environmentJob);
  const received = Number(progress.receivedBytes) || 0;
  const total = Number(progress.totalBytes) || Number(environment.downloadBytes) || 0;
  const preparing = phase === "preparing";
  byId("environment-progress").hidden = !preparing;
  // A finished or failed job must not leave its last percentage in the bar:
  // the strip is hidden but the next prepare starts from whatever is painted.
  byId("environment-progress-bar").style.width = `${preparing ? percent : 0}%`;
  byId("environment-progress-text").textContent = preparing
    ? text.environmentProgress
        .replace("{percent}", String(percent))
        .replace("{received}", formatBytes(received) || text.unknown)
        .replace("{total}", formatBytes(total) || text.unknown)
    : "";

  const errorText = phase === "error"
    ? environmentErrorText(environmentJob?.error?.code)
    : environmentRequestError;
  const errorNode = byId("environment-error");
  errorNode.textContent = errorText || "";
  errorNode.hidden = !errorText;

  const prepare = byId("environment-prepare");
  const cancel = byId("environment-cancel");
  const retry = byId("environment-retry");
  prepare.hidden = phase !== "missing";
  cancel.hidden = !preparing;
  retry.hidden = phase !== "error" && phase !== "cancelled";
  prepare.disabled = environmentBusy;
  cancel.disabled = environmentBusy;
  retry.disabled = environmentBusy;

  if (preparing) {
    if (!environmentTimer) startEnvironmentPolling();
  } else {
    stopEnvironmentPolling();
  }
}

async function prepareEnvironment() {
  if (environmentBusy) return;
  environmentBusy = true;
  environmentRequestError = "";
  renderEnvironment();
  try {
    const data = await api("api/environment/prepare", { method: "POST" });
    if (data?.environment) environment = data.environment;
    if (data && "job" in data) environmentJob = data.job;
  } catch (error) {
    environmentRequestError = environmentRequestErrorText(error);
  } finally {
    environmentBusy = false;
    renderEnvironment();
  }
}

async function cancelEnvironment() {
  if (environmentBusy) return;
  environmentBusy = true;
  renderEnvironment();
  try {
    const data = await api("api/environment/cancel", { method: "POST" });
    if (data?.environment) environment = data.environment;
    if (data && "job" in data) environmentJob = data.job;
    environmentRequestError = "";
  } catch (error) {
    environmentRequestError = environmentRequestErrorText(error);
  } finally {
    environmentBusy = false;
    renderEnvironment();
  }
}

async function loadEnvironment() {
  try {
    const data = await api("api/environment");
    environment = data?.environment || null;
    environmentJob = data?.job ?? null;
    environmentRequestError = "";
  } catch {
    // The environment card is optional; a failed read keeps it hidden.
    environment = null;
    environmentJob = null;
    environmentRequestError = "";
  }
  renderEnvironment();
}

// The service binds in the background now, so the page can load before the
// port is listening. Keep retrying a failed bootstrap instead of leaving the
// account UI stuck on "error" until the user clicks Retry.
let loadRetryTimer = null;
let loadRetryCount = 0;
const LOAD_RETRY_LIMIT = 120;
const LOAD_RETRY_DELAY_MS = 1500;

async function load() {
  if (loadRetryTimer !== null) {
    clearTimeout(loadRetryTimer);
    loadRetryTimer = null;
  }
  setServiceState("connecting", text.connecting);
  byId("retry").hidden = true;
  // A retry restarts the plugin-scan follow-up from scratch instead of leaving
  // the previous loop running beside it.
  stopPluginScanPolling();
  try {
    // Relative so it also works when magpie web mounts the service under a
    // path of its own address (magpie.service) for remote viewers.
    const data = await api("api/bootstrap");
    let providerSources = null;
    try {
      const merged = await api("api/provider-sources", {
        method: "POST",
        body: { magpie: magpiePayloadFromHash() },
      });
      providerSources = merged?.providerSources ?? null;
      // The merge result carries the plugin counts; the live scan state
      // (first scan in flight, stale cache) arrives beside it. Fold the two so
      // the source banner can say "scanning" honestly instead of "unavailable".
      if (providerSources && merged?.pluginScan) {
        providerSources.plugins = { ...providerSources.plugins, ...merged.pluginScan };
      }
    } catch {
      // The merge is an enhancement over the local bootstrap cards; a failed
      // call keeps those cards and hides the source banner.
      providerSources = null;
    }
    render({ ...data, providerSources });
    loadProxyTargets();
    // The first provider-sources read starts the installed-plugin scan and
    // answers while it is still running; follow it so the cards gain their add
    // entries without a manual page reload.
    startPluginScanPolling();
    // The token is valid again, so clear the reload marker left by the one
    // automatic reload; the launcher's theme/lang and the hash stay intact.
    reloadGuard.clearMarker();
    loadEnvironment();
    loadScoreStatus();
    loadAccountIdentities();
    loadAssets();
    loadRetryCount = 0;
  } catch (error) {
    // A refused connection is transient while the service takes the port over,
    // so retry it quietly instead of declaring the service dead. A token that
    // is no longer valid is reloaded by the api layer and must not be retried.
    if (error?.code !== "unauthorized" && loadRetryCount < LOAD_RETRY_LIMIT) {
      loadRetryCount += 1;
      loadRetryTimer = setTimeout(() => {
        loadRetryTimer = null;
        load();
      }, LOAD_RETRY_DELAY_MS);
      return;
    }
    loadRetryCount = 0;
    setServiceState("error", text.failed);
    byId("retry").hidden = false;
  }
}

function cancelRowTest(id) {
  const entry = rowTests.get(id);
  if (!entry) return;
  entry.guard.cancel();
  entry.controller.abort();
  rowTests.delete(id);
}

async function testRowProxy(id) {
  const proxy = proxies.find((item) => item.id === id);
  if (!proxy || rowTests.has(id)) return;
  const guard = createRequestGuard();
  const controller = new AbortController();
  const tokenForTest = guard.begin();
  rowTests.set(id, { guard, controller });
  renderProxies();
  try {
    const target = currentTestTarget();
    const data = await api(`api/proxies/${encodeURIComponent(id)}/test`, {
      method: "POST",
      ...(target ? { body: { provider: target } } : {}),
      signal: controller.signal,
    });
    const active = rowTests.get(id);
    if (!active || active.guard !== guard || !guard.isCurrent(tokenForTest)) return;
    rowTests.delete(id);
    // A null proxy means the row was edited or removed while the probe ran;
    // the stale result must not be applied to the new state.
    if (data?.proxy) replaceProxy(data.proxy);
    renderProxies();
  } catch (error) {
    if (error?.name === "AbortError") return;
    const active = rowTests.get(id);
    if (!active || active.guard !== guard || !guard.isCurrent(tokenForTest)) return;
    rowTests.delete(id);
    const current = proxies.find((item) => item.id === id);
    if (current) {
      current.status = "error";
      current.errorCode = "network";
      current.error = text.errorNetwork;
      current.latency = null;
      current.lastCheckedAt = new Date().toISOString();
      current.updatedAt = current.lastCheckedAt;
    }
    renderProxies();
  }
}

function dialogValues() {
  return normalizeProxyForm({
    name: byId("proxy-name").value,
    type: byId("proxy-type").value,
    host: byId("proxy-host").value,
    port: byId("proxy-port").value,
    username: byId("proxy-username").value,
    password: byId("proxy-password").value,
  });
}

function validationError(values, requireName) {
  if (requireName && !values.name) return { key: "nameRequired", field: "proxy-name" };
  if (values.name && /[\u0000-\u001f\u007f]/.test(values.name)) {
    return { key: "nameInvalid", field: "proxy-name" };
  }
  if (values.name.length > 80) return { key: "nameTooLong", field: "proxy-name" };
  if (!["http", "https", "socks5"].includes(values.type)) {
    return { key: "typeInvalid", field: "proxy-type" };
  }
  if (!values.host) return { key: "hostRequired", field: "proxy-host" };
  if (values.host.length > 255 || /[\s\u0000-\u001f\u007f]/.test(values.host)) {
    return { key: "hostInvalid", field: "proxy-host" };
  }
  if (!/^\d{1,5}$/.test(values.port) || Number(values.port) < 1 || Number(values.port) > 65535) {
    return { key: "portInvalid", field: "proxy-port" };
  }
  if (values.username.length > 255 || /[\u0000-\u001f\u007f]/.test(values.username)) {
    return {
      key: values.username.length > 255 ? "usernameTooLong" : "usernameInvalid",
      field: "proxy-username",
    };
  }
  if (values.password.length > 255 || /\u0000/.test(values.password)) {
    return {
      key: values.password.length > 255 ? "passwordTooLong" : "passwordInvalid",
      field: "proxy-password",
    };
  }
  return null;
}

function showValidationError(error) {
  if (!error) return false;
  setFormError(text[error.key]);
  byId(error.field)?.focus();
  return true;
}

function payloadFor(values) {
  const payload = {
    name: values.name,
    type: values.type,
    host: values.host,
    port: Number(values.port),
    username: values.username,
  };
  if (values.password) payload.password = values.password;
  return payload;
}

function setDialogBusy(busy) {
  byId("test-proxy").disabled = busy;
  byId("save-proxy").disabled = busy;
  byId("test-proxy").textContent = busy && dialogContext?.testing
    ? text.testing
    : text.testConnection;
  byId("save-proxy").textContent = busy && dialogContext?.saving ? text.saving : text.save;
}

function cancelDialogTest() {
  const context = dialogContext;
  if (!context) return;
  context.testGuard.cancel();
  context.testAbort?.abort();
  context.testAbort = null;
  context.testing = false;
}

function cleanupProxyDialog() {
  const context = dialogContext;
  dialogContext = null;
  if (context) {
    context.testGuard.cancel();
    context.testAbort?.abort();
  }
  byId("proxy-clear-password").checked = false;
  byId("proxy-clear-password-field").hidden = true;
  byId("proxy-password").disabled = false;
  setFormError("");
  clearTestResult();
  setDialogBusy(false);
}

function openProxyDialog(proxy = null) {
  const dialog = byId("proxy-dialog");
  if (dialog.open) return;
  byId("proxy-form").reset();
  setFormError("");
  clearTestResult();
  dialogContext = {
    mode: proxy ? "edit" : "create",
    id: proxy?.id || "",
    testGuard: createRequestGuard(),
    testAbort: null,
    testing: false,
    saving: false,
    lastTest: null,
  };
  byId("proxy-dialog-title").textContent = proxy ? text.editProxyTitle : text.addProxyTitle;
  byId("proxy-name").value = proxy?.name || "";
  byId("proxy-type").value = proxy?.type || "http";
  byId("proxy-host").value = proxy?.host || "";
  byId("proxy-port").value = proxy?.port != null ? String(proxy.port) : "";
  byId("proxy-username").value = proxy?.username || "";
  byId("proxy-password").value = "";
  byId("proxy-password").disabled = false;
  byId("proxy-clear-password").checked = false;
  byId("proxy-clear-password-field").hidden = !proxy?.hasPassword;
  const hint = byId("proxy-password-hint");
  if (proxy?.hasPassword) {
    hint.textContent = text.passwordKeepHint;
    hint.hidden = false;
  } else {
    hint.textContent = "";
    hint.hidden = true;
  }
  setDialogBusy(false);
  renderTargetNote();
  dialog.showModal();
  byId("proxy-name").focus();
}

function closeProxyDialog() {
  const dialog = byId("proxy-dialog");
  if (dialog.open) dialog.close();
  else cleanupProxyDialog();
}

function showTestResult(result) {
  if (!result) {
    setTestResult("error", text.testFailure.replace("{error}", text.testUnknown));
    return;
  }
  if (result.ok) {
    const line = text.testSuccess
      .replace("{ip}", result.exitIp || text.unknown)
      .replace("{region}", result.region || text.unknown)
      .replace("{latency}", String(result.latency ?? "?"));
    // A provider probe that only reached the handshake is not a request time.
    // Saying so here is what keeps the number in the table honest.
    setTestResult("ok", result.tlsOnly === true ? `${line} · ${text.testTargetHandshake}` : line);
    return;
  }
  setTestResult("error", text.testFailure.replace("{error}", testErrorText(result)));
}

async function testDialogProxy() {
  const context = dialogContext;
  if (!context || context.testing || context.saving) return;
  const values = dialogValues();
  if (showValidationError(validationError(values, false))) return;
  context.testAbort?.abort();
  context.testGuard.cancel();
  context.lastTest = null;
  clearTestResult();
  setTestResult("", text.testing);
  context.testing = true;
  setDialogBusy(true);
  const guard = context.testGuard;
  const tokenForTest = guard.begin();
  const controller = new AbortController();
  context.testAbort = controller;
  const payload = payloadFor(values);
  const target = currentTestTarget();
  if (target) payload.provider = target;
  try {
    const data = context.mode === "edit"
      ? await api(`api/proxies/${encodeURIComponent(context.id)}/test`, {
          method: "POST",
          body: payload,
          signal: controller.signal,
        })
      : await api("api/proxies/test", {
          method: "POST",
          body: payload,
          signal: controller.signal,
        });
    if (dialogContext !== context || !guard.isCurrent(tokenForTest) || !byId("proxy-dialog").open) {
      return;
    }
    context.lastTest = {
      fingerprint: proxyFingerprint(values),
      ok: Boolean(data?.ok),
      result: data?.result || null,
    };
    if (data?.proxy) replaceProxy(data.proxy);
    renderProxies();
    showTestResult(data?.result);
  } catch (error) {
    if (error?.name === "AbortError") return;
    if (dialogContext !== context || !guard.isCurrent(tokenForTest) || !byId("proxy-dialog").open) {
      return;
    }
    context.lastTest = null;
    setTestResult("error", text.testFailure.replace("{error}", apiErrorText(error)));
  } finally {
    if (dialogContext === context) {
      context.testing = false;
      context.testAbort = null;
      if (byId("proxy-dialog").open) setDialogBusy(false);
    }
  }
}

async function saveProxy() {
  const context = dialogContext;
  if (!context || context.saving) return;
  const values = dialogValues();
  if (showValidationError(validationError(values, true))) return;
  context.saving = true;
  setFormError("");
  setDialogBusy(true);
  try {
    const payload = payloadFor(values);
    if (context.mode === "edit" && !values.password && byId("proxy-clear-password").checked) {
      payload.clearPassword = true;
    }
    const data = context.mode === "edit"
      ? await api(`api/proxies/${encodeURIComponent(context.id)}`, { method: "PATCH", body: payload })
      : await api("api/proxies", { method: "POST", body: payload });
    if (!data?.proxy) {
      const error = new Error("invalid response");
      error.code = "internal";
      throw error;
    }
    const saved = data.proxy;
    const lastTest = context.lastTest;
    const testedValues = lastTest && lastTest.ok && lastTest.fingerprint === proxyFingerprint(values);
    if (context.mode === "edit") cancelRowTest(context.id);
    replaceProxy(saved);
    if (byId("proxy-dialog").open) closeProxyDialog();
    renderProxies();
    // A dialog test checks the draft connection. After Save, run the real row
    // test so the list reflects the saved revision.
    if (testedValues && saved.status !== "ok") testRowProxy(saved.id);
  } catch (error) {
    if (dialogContext === context && byId("proxy-dialog").open) {
      setFormError(apiErrorText(error));
      context.saving = false;
      setDialogBusy(false);
    }
  }
}

function setProxyBulkError(message) {
  const node = byId("proxy-bulk-error");
  node.textContent = message || "";
  node.hidden = !message;
}

function parseProxyBulkInput() {
  const raw = byId("proxy-bulk-input").value;
  const defaultType = byId("proxy-bulk-type").value || "http";
  const prefix = byId("proxy-bulk-prefix").value || "";
  const parsed = parseBulkProxies(raw, {
    defaultType,
    prefix,
    existingNames: proxies.map((item) => item.name),
    existingKeys: proxies.map(proxyConnectionKey).filter(Boolean),
    limit: PROXY_BULK_LIMIT,
  });
  return { raw, defaultType, prefix, parsed };
}

function updateProxyBulkSummary() {
  const summary = byId("proxy-bulk-summary");
  const { raw, parsed } = parseProxyBulkInput();
  if (!raw.trim()) {
    summary.textContent = "";
    return;
  }
  const template = parsed.truncated > 0
    ? text.proxyBulkSummaryTruncated
    : text.proxyBulkSummary;
  summary.textContent = template
    .replace("{ready}", String(parsed.items.length))
    .replace("{duplicates}", String(parsed.duplicates.length))
    .replace("{invalid}", String(parsed.invalid.length))
    .replace("{limit}", String(PROXY_BULK_LIMIT))
    .replace("{truncated}", String(parsed.truncated));
}

function openProxyBulkDialog() {
  const dialog = byId("proxy-bulk-dialog");
  if (dialog.open || proxyBulkBusy) return;
  byId("proxy-bulk-type").value = "http";
  byId("proxy-bulk-prefix").value = "";
  byId("proxy-bulk-input").value = "";
  byId("proxy-bulk-summary").textContent = "";
  byId("proxy-bulk-submit").disabled = false;
  byId("proxy-bulk-cancel").disabled = false;
  byId("proxy-bulk-submit").textContent = text.proxyBulkSubmit;
  setProxyBulkError("");
  dialog.showModal();
  byId("proxy-bulk-input").focus();
}

function closeProxyBulkDialog() {
  if (proxyBulkBusy) return;
  const dialog = byId("proxy-bulk-dialog");
  if (dialog.open) dialog.close();
  setProxyBulkError("");
}

async function submitProxyBulk() {
  if (proxyBulkBusy) return;
  const { raw, defaultType, prefix, parsed } = parseProxyBulkInput();
  if (parsed.items.length === 0) {
    setProxyBulkError(text.proxyBulkEmpty);
    byId("proxy-bulk-input").focus();
    return;
  }
  proxyBulkBusy = true;
  byId("proxy-bulk-submit").disabled = true;
  byId("proxy-bulk-cancel").disabled = true;
  byId("proxy-bulk-submit").textContent = text.proxyBulkSubmitting;
  setProxyBulkError("");
  try {
    const data = await api("api/proxies/bulk", {
      method: "POST",
      body: { text: raw, defaultType, prefix },
    });
    const created = Array.isArray(data?.created) ? data.created : [];
    const skipped = Array.isArray(data?.skipped) ? data.skipped : [];
    const errors = Array.isArray(data?.errors) ? data.errors : [];
    for (const item of created) replaceProxy(item);
    proxyBulkBusy = false;
    closeProxyBulkDialog();
    renderProxies();
    toast(
      text.proxyBulkDone
        .replace("{created}", String(created.length))
        .replace("{skipped}", String(skipped.length))
        .replace("{errors}", String(errors.length)),
    );
  } catch (error) {
    setProxyBulkError(apiErrorText(error));
  } finally {
    proxyBulkBusy = false;
    byId("proxy-bulk-submit").disabled = false;
    byId("proxy-bulk-cancel").disabled = false;
    byId("proxy-bulk-submit").textContent = text.proxyBulkSubmit;
  }
}

function askDelete(proxy) {
  const dialog = byId("confirm-dialog");
  if (dialog.open) return;
  const target = confirmController.ask(proxy.id, proxy.name);
  confirmKind = "proxy";
  pendingIdentity = null;
  byId("confirm-title").textContent = text.deleteTitle;
  byId("confirm-copy").textContent = text.deleteCopy.replace("{name}", target.name);
  byId("confirm-action").textContent = text.deleteConfirm;
  setConfirmError("");
  setConfirmBusy(false);
  dialog.showModal();
}

function setConfirmBusy(busy) {
  byId("confirm-action").disabled = busy;
  byId("confirm-cancel").disabled = busy;
  byId("confirm-close").disabled = busy;
}

function cleanupConfirmDialog() {
  if (!deleting) confirmController.cancel();
  confirmKind = "proxy";
  pendingIdentity = null;
  setConfirmError("");
  setConfirmBusy(false);
}

function closeConfirmDialog() {
  const dialog = byId("confirm-dialog");
  if (dialog.open) dialog.close();
  else cleanupConfirmDialog();
}

async function confirmDelete() {
  if (deleting) return;
  const target = confirmController.peek();
  if (!target) return;
  if (confirmKind === "identity") {
    const account = pendingIdentity;
    confirmKind = "proxy";
    pendingIdentity = null;
    confirmController.take(target.id);
    if (byId("confirm-dialog").open) byId("confirm-dialog").close();
    if (account) await clearIdentity(account);
    return;
  }
  deleting = true;
  setConfirmBusy(true);
  setConfirmError("");
  try {
    await api(`api/proxies/${encodeURIComponent(target.id)}`, { method: "DELETE" });
    confirmController.take(target.id);
    cancelRowTest(target.id);
    proxies = proxies.filter((item) => item.id !== target.id);
    deleting = false;
    if (byId("confirm-dialog").open) byId("confirm-dialog").close();
    else cleanupConfirmDialog();
    renderProxies();
  } catch (error) {
    deleting = false;
    if (byId("confirm-dialog").open) {
      setConfirmError(apiErrorText(error));
      setConfirmBusy(false);
    } else {
      confirmController.cancel();
    }
  }
}

// --- accounts page -------------------------------------------------------
//
// Everything in the accounts table comes from GET /api/accounts — the same
// unified list the sign-in dialog uses. There is no local seed and no local
// verdict: a failed or cancelled check writes nothing, so the page re-reads
// the list after every settled job and renders exactly what the service says.

function accountProviderEntry(provider) {
  return providerCatalog.find(
    (item) => item?.signInProvider === provider || item?.id === provider,
  ) || null;
}

function accountDisplay(account) {
  const view = accountView(account);
  const entry = accountProviderEntry(view.provider);
  return accountView({ ...account, providerLabel: entry?.name || view.providerLabel || view.provider });
}

// Filtering and sorting need the provider's display name, which the raw
// identity does not carry. This spreads the original record and only adds the
// label, so searching for "Qoder CN" matches and "sort by provider" orders by
// that name, while every field the row and its action handlers read is left
// exactly as the service returned it.
function accountForList(account) {
  const view = accountView(account);
  const entry = accountProviderEntry(view.provider);
  return { ...account, providerLabel: entry?.name || view.providerLabel || view.provider };
}

// The account row shows the name, the provider and the key. It used to add an
// "unverified flow" tag for accounts that came from a provider whose sign-in
// was still marked pending. That tag is gone: nothing a user does can ever
// clear the flag, so it only ever told people their own working account looked
// suspicious.

function accountExitLabels() {
  return {
    custom: text.accountExitCustom,
    inherit: text.accountDetailExitInherit,
  };
}

function gradeTone(grade) {
  if (grade === "A" || grade === "B") return "good";
  if (grade === "C") return "warn";
  if (grade === "D") return "bad";
  return "none";
}

function accountCell(className, label) {
  const cell = document.createElement("div");
  cell.className = className;
  // The mobile card layout shows this as a field label; the desktop grid
  // hides the ::before rule.
  cell.setAttribute("data-label", label);
  return cell;
}

function accountRunningFor(provider, key) {
  return Boolean(
    accountCheckContext?.active &&
    accountCheckContext.provider === provider &&
    accountCheckContext.key === key,
  );
}

function accountRow(account) {
  const view = accountDisplay(account);
  const row = document.createElement("div");
  row.className = "proxy-row account-row tbl-row";
  row.dataset.accountKey = view.key;
  row.dataset.provider = view.provider;

  const name = accountCell("proxy-name account-cell-name", text.accountColName);
  const line = document.createElement("div");
  line.className = "account-name-line";
  const strong = document.createElement("strong");
  strong.textContent = view.name;
  line.append(strong);
  const small = document.createElement("small");
  small.textContent = `${view.providerLabel} · ${view.key}`;
  name.append(line, small);
  const metaParts = [
    view.methodLabel,
    view.email && view.email !== view.name ? view.email : "",
  ].filter(Boolean);
  if (metaParts.length) {
    const metaLine = document.createElement("small");
    metaLine.className = "account-meta-line";
    metaLine.textContent = metaParts.join(" · ");
    name.append(metaLine);
  }

  const fingerprint = accountCell(
    "proxy-address account-fingerprint account-cell-fingerprint",
    text.accountColFingerprint,
  );
  fingerprint.append(document.createTextNode(view.fingerprint.id || text.accountFingerprintNone));
  const pinned = document.createElement("small");
  pinned.textContent = text.accountFingerprintPinned
    .replace("{time}", formatTime(view.fingerprint.pinnedAt));
  fingerprint.append(pinned);

  const lastLogin = accountCell("proxy-checked account-cell-last-login", text.accountColLastLogin);
  // This cell shows the exit the account is set to use right now; only when
  // there is no current setting does it fall back to the last login's exit.
  lastLogin.textContent = text.accountLastLoginAt
    .replace("{time}", formatTime(view.lastLogin?.at || view.signedInAt))
    .replace(
      "{exit}",
      formatExit(view.exit ?? view.lastLogin, text.accountExitDirect, accountExitLabels()),
    );

  const checkCell = accountCell("proxy-score-cell account-cell-check", text.accountColCheck);
  if (accountRunningFor(view.provider, view.key)) {
    const running = document.createElement("span");
    running.className = "proxy-score is-active";
    running.textContent = text.accountChecking;
    checkCell.append(running);
  } else if (!view.lastCheck) {
    const none = document.createElement("span");
    none.className = "proxy-score none";
    none.textContent = text.accountCheckNone;
    checkCell.append(none);
  } else {
    const grade = document.createElement("span");
    grade.className = `proxy-score ${gradeTone(view.lastCheck.grade)}`;
    grade.textContent = String(view.lastCheck.grade || "—");
    const when = document.createElement("small");
    when.className = "proxy-score-label";
    when.textContent = formatTime(view.lastCheck.at);
    checkCell.append(grade, when);
  }

  const statusCell = accountCell("proxy-status-cell account-cell-status", text.accountColStatus);
  const status = document.createElement("span");
  status.className = `proxy-status${view.signedIn ? " ok" : ""}`;
  status.textContent = view.signedIn ? text.accountSignedIn : text.accountSignedOut;
  statusCell.append(status);
  // Hosted renewal is off until the user turns it on for this one account, so
  // the row says which it is instead of leaving people to guess whether
  // anything is watching the credential.
  const hostingLine = document.createElement("small");
  hostingLine.className = `account-hosting-line is-${hostingTone(view.hosting)}`;
  hostingLine.textContent = hostingStateLabel(view.hosting, {
    off: text.accountHostingOff,
    watching: text.accountHostingWatching,
    running: text.accountHostingRunning,
    paused: text.accountHostingPaused,
  });
  statusCell.append(hostingLine);
  const expiry = formatExpiryBadge(view.expiresAt, Date.now(), {
    expired: text.accountExpiryExpired,
    soon: text.accountExpirySoon,
    ok: text.accountExpiryDays,
  });
  if (expiry.state !== "none") {
    const expiryNode = document.createElement("small");
    expiryNode.className = `account-expiry-badge${expiry.state === "expired" ? " is-expired" : expiry.state === "soon" ? " is-soon" : ""}`;
    expiryNode.textContent = expiry.label;
    statusCell.append(expiryNode);
  }
  const browserSummary = browserStateSummary(view.browser, accountBrowserLabels());
  if (browserSummary.open) {
    const browserLine = document.createElement("small");
    browserLine.className = `account-browser-line is-${browserSummary.tone}`;
    browserLine.textContent = browserSummary.statusText;
    statusCell.append(browserLine);
    if (browserSummary.noticeText) {
      const browserNotice = document.createElement("small");
      browserNotice.className = "account-browser-notice";
      browserNotice.textContent = browserSummary.noticeText;
      statusCell.append(browserNotice);
    }
  }

  const actions = accountCell("proxy-actions account-cell-actions", text.accountColActions);
  const busy = Boolean(accountCheckContext?.active);
  if (!view.signedIn) {
    const provider = view.provider;
    const relogin = miniButton(text.accountRelogin, () => {
      openSignInDialog(provider, { accountKey: view.key });
    });
    relogin.className = "mini-button primary";
    relogin.title = text.accountReloginTitle;
    actions.append(relogin);
  }
  if (view.signedIn) {
    // A signed-in account cannot use "clear identity" -- the service refuses
    // while magpie holds the credential -- so before this it had no way to ask
    // for a new machine at all. Renewing signs the same account in again on a
    // freshly drawn pin, in place, so the write-back has nothing to reconcile.
    const rotate = miniButton(text.accountRotate, () => {
      openSignInDialog(view.provider, { accountKey: view.key, rotate: true });
    });
    rotate.title = text.accountRotateTitle;
    actions.append(rotate);
  }
  const browserPending = accountBrowserPendingState(view.provider, view.key);
  const browserOpen = view.browser.open;
  const hasFingerprint = Boolean(view.fingerprint.id);
  const browserLabel =
    browserPending === "opening" ? text.accountBrowserOpening
    : browserPending === "closing" ? text.accountBrowserClosing
    : browserOpen ? text.accountBrowserClose
    : text.accountBrowserOpen;
  const browserButton = miniButton(browserLabel, () => {
    void toggleAccountBrowser(account);
  });
  browserButton.dataset.accountBrowserAction = browserOpen ? "close" : "open";
  if (browserOpen) browserButton.classList.add("is-active");
  browserButton.disabled = Boolean(browserPending) || (!browserOpen && !hasFingerprint);
  browserButton.title =
    browserPending === "opening" ? text.accountBrowserOpening
    : browserPending === "closing" ? text.accountBrowserClosing
    : !browserOpen && !hasFingerprint ? text.accountBrowserNoFingerprintTitle
    : browserOpen ? text.accountBrowserCloseTitle
    : text.accountBrowserOpenTitle;
  actions.append(browserButton);
  const checkButton = miniButton(text.accountCheck, () => openAccountCheck(account));
  checkButton.disabled = busy;
  if (busy) checkButton.title = text.accountCheckBusy;
  actions.append(checkButton);
  const hostingButton = miniButton(text.accountHosting, () => openAccountHosting(account));
  hostingButton.title = text.accountHostingTitle;
  actions.append(hostingButton);
  actions.append(miniButton(text.accountDetail, () => openAccountDetail(account)));
  if (!view.signedIn) {
    const clear = miniButton(text.accountClear, () => askClearIdentity(account), true);
    clear.disabled = clearingAccount;
    actions.append(clear);
  }

  row.append(name, fingerprint, lastLogin, checkCell, statusCell, actions);
  return row;
}

// A hosted renewal that switched itself off is the one thing the page should
// say without being asked: the account will not be renewed again until someone
// looks. The banner counts them and jumps to the first one; dismissing it hides
// it until the set of paused accounts (or their last update) changes again.
let hostingAlertDismissed = "";

function hostingAlertSignature(paused) {
  return paused
    .map((item) => `${item.provider}\u0000${item.key}\u0000${item.hosting?.updatedAt ?? ""}`)
    .join("|");
}

function renderHostingAlert() {
  const banner = byId("hosting-alert");
  const paused = accountIdentities.filter((item) => item?.hosting?.state === "paused");
  if (!paused.length || hostingAlertSignature(paused) === hostingAlertDismissed) {
    banner.hidden = true;
    return;
  }
  byId("hosting-alert-text").textContent = text.hostingAlertText.replace(
    "{count}",
    String(paused.length),
  );
  banner.hidden = false;
}

// --- accounts page: provider picker ---------------------------------------
//
// The chips are built from the identities the service already returned, so this
// is navigation over data the page has, not a second endpoint. Counts describe
// the whole account set on purpose: a chip must not move or vanish under the
// pointer while the user types in the search box or switches status.

function accountProviderChip(option, active, extra) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "filter-chip provider-chip";
  button.dataset.provider = option.provider;
  button.classList.toggle("is-active", active);
  // A provider picked out of the collapsed catalog joins the main row so the
  // current filter is always visible without reopening the list.
  button.classList.toggle("is-selected-extra", Boolean(extra));
  button.setAttribute("aria-pressed", String(active));
  const label = document.createElement("span");
  label.className = "provider-chip-label";
  label.textContent = option.label;
  const count = document.createElement("span");
  count.className = "filter-chip-count";
  count.textContent = String(option.count);
  button.append(label, count);
  button.addEventListener("click", () => setAccountProvider(option.provider));
  return button;
}

function renderAccountProviderOptions(options) {
  const list = byId("account-provider-options");
  // The collapsed region is exhaustive: it lists every provider, including the
  // ones already promoted into the main row, so nothing is only reachable by
  // remembering which chip used to be where.
  const all = { provider: ALL_PROVIDERS, label: text.accountProviderAll, count: accountIdentities.length };
  const shown = filterAccountProviderOptions([all, ...options], accountProviderQuery);
  list.textContent = "";
  for (const option of shown) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "provider-more-option";
    button.dataset.provider = option.provider;
    const active = accountProvider === option.provider;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
    const main = document.createElement("span");
    main.className = "provider-more-option-main";
    const label = document.createElement("span");
    label.className = "provider-more-option-label";
    label.textContent = option.label;
    main.append(label);
    // The raw id is shown under the name so two providers with a similar
    // display name stay tellable apart, and searching by id has a visible
    // match. "All providers" has no id, and an unknown bucket's id is a
    // synthetic marker that would only confuse.
    if (option.provider !== ALL_PROVIDERS && option.provider !== UNKNOWN_PROVIDER) {
      const id = document.createElement("span");
      id.className = "provider-more-option-id";
      id.textContent = option.provider;
      main.append(id);
    }
    const count = document.createElement("span");
    count.className = "filter-chip-count";
    count.textContent = String(option.count);
    button.append(main, count);
    button.addEventListener("click", () => setAccountProvider(option.provider));
    list.append(button);
  }
  const empty = byId("account-provider-empty");
  empty.hidden = shown.length > 0;
  empty.textContent = text.accountProviderNoMatches.replace("{query}", accountProviderQuery.trim());
}

function renderAccountProviderFilter() {
  const options = accountProviderOptions(accountIdentities, providerCatalog, {
    unknownLabel: text.accountProviderUnknown,
  });
  // A provider can disappear when identities are re-read or one is deleted.
  // Falling back to "all" keeps the table honest instead of showing an empty
  // list under a chip that no longer exists.
  accountProvider = normalizeSelectedAccountProvider(accountProvider, options);
  const group = byId("account-provider-group");
  group.hidden = options.length === 0;
  if (options.length === 0) {
    setAccountProviderPanel(false);
    return;
  }
  const { primary, overflow, promoted } = partitionAccountProviders(options, accountProvider);
  const row = byId("account-provider-chips");
  row.textContent = "";
  row.append(accountProviderChip(
    { provider: ALL_PROVIDERS, label: text.accountProviderAll, count: accountIdentities.length },
    accountProvider === ALL_PROVIDERS,
  ));
  for (const option of primary) {
    row.append(accountProviderChip(option, accountProvider === option.provider, promoted?.provider === option.provider));
  }
  const toggle = byId("account-provider-more-toggle");
  toggle.hidden = overflow.length === 0;
  byId("account-provider-more-count").textContent = String(overflow.length);
  if (overflow.length === 0) setAccountProviderPanel(false);
  renderAccountProviderOptions(options);
}

function setAccountProviderPanel(open) {
  accountProviderPanelOpen = Boolean(open) && !byId("account-provider-more-toggle").hidden;
  byId("account-provider-panel").hidden = !accountProviderPanelOpen;
  byId("account-provider-more-toggle").setAttribute("aria-expanded", String(accountProviderPanelOpen));
  if (accountProviderPanelOpen) byId("account-provider-search").focus();
}

function setAccountProvider(value) {
  accountProvider = value;
  accountProviderQuery = "";
  byId("account-provider-search").value = "";
  setAccountProviderPanel(false);
  renderAccounts();
}

// One summary line for every narrowing that is in force, so a short table is
// never a mystery: the provider, the status and the search term are all named,
// and one control clears all three at once.
function renderAccountFilterSummary() {
  const options = accountProviderOptions(accountIdentities, providerCatalog, {
    unknownLabel: text.accountProviderUnknown,
  });
  const selected = options.find((item) => item.provider === accountProvider);
  const active = activeAccountFilterLabels({
    provider: accountProvider,
    status: accountFilter,
    query: accountQuery,
    unknownLabel: text.accountProviderUnknown,
    providerLabel: selected?.label,
    allLabel: text.accountSearchLabel,
    statusLabels: {
      signedIn: text.accountFilterSignedIn,
      signedOut: text.accountFilterSignedOut,
      hostingPaused: text.accountFilterHostingPaused,
      expiringSoon: text.accountFilterExpiringSoon,
    },
  });
  const summary = byId("account-active-filters");
  summary.textContent = "";
  if (active.length) {
    const label = document.createElement("span");
    label.textContent = text.accountFilterSummaryLabel;
    const value = document.createElement("strong");
    value.textContent = active.join(" · ");
    summary.append(label, value);
  }
  byId("account-filter-reset").hidden = active.length === 0;
}

function resetAccountFilters() {
  accountProvider = ALL_PROVIDERS;
  accountFilter = "all";
  accountQuery = "";
  accountSort = "lastLogin";
  accountProviderQuery = "";
  byId("account-search").value = "";
  byId("account-sort").value = "lastLogin";
  byId("account-provider-search").value = "";
  setAccountProviderPanel(false);
  renderAccounts();
}

function renderAccounts() {
  const list = byId("accounts-list");
  const table = byId("account-table");
  const empty = byId("accounts-empty");
  const notice = byId("accounts-notice");
  renderHostingAlert();
  const nowMs = Date.now();
  const total = accountIdentities.length;
  const signedIn = accountIdentities.filter((item) => item?.signedIn === true).length;
  const hostingPaused = accountIdentities.filter((item) => isHostingPaused(item)).length;
  const expiringSoon = accountIdentities.filter((item) => {
    const state = formatExpiryBadge(accountView(item).expiresAt, nowMs).state;
    return state === "soon" || state === "expired";
  }).length;
  byId("account-count").textContent = String(total);
  byId("account-filter-all-count").textContent = String(total);
  byId("account-filter-signed-in-count").textContent = String(signedIn);
  byId("account-filter-signed-out-count").textContent = String(total - signedIn);
  byId("account-filter-hosting-paused-count").textContent = String(hostingPaused);
  byId("account-filter-expiring-soon-count").textContent = String(expiringSoon);
  for (const [id, value] of [
    ["account-filter-all", "all"],
    ["account-filter-signed-in", "signedIn"],
    ["account-filter-signed-out", "signedOut"],
    ["account-filter-hosting-paused", "hostingPaused"],
    ["account-filter-expiring-soon", "expiringSoon"],
  ]) {
    const chip = byId(id);
    const active = accountFilter === value;
    chip.classList.toggle("is-active", active);
    chip.setAttribute("aria-pressed", String(active));
  }
  // The picker normalizes the selection first: a provider that disappeared on
  // re-read falls back to "all" before the table is filtered, so the rows and
  // the highlighted chip can never disagree.
  renderAccountProviderFilter();
  // Filter and sort run on the same display projection the rows show, so a
  // search for the provider's human name matches and "sort by provider" orders
  // by that name rather than by the raw id.
  const visible = sortAccounts(
    filterAccounts(accountIdentities.map(accountForList), {
      query: accountQuery,
      filter: accountFilter,
      provider: accountProvider,
      nowMs,
    }),
    accountSort,
  );
  renderAccountFilterSummary();
  byId("account-filter-count").textContent = text.accountFilterCount
    .replace("{shown}", String(visible.length))
    .replace("{total}", String(total));
  const message = accountsNotice || accountIdentitiesError;
  notice.textContent = message || "";
  notice.hidden = !message;
  notice.dataset.kind = accountIdentitiesError ? "error" : "";
  empty.hidden = total > 0;
  table.hidden = total === 0;
  list.textContent = "";
  if (total === 0) return;
  if (!visible.length) {
    const note = document.createElement("p");
    note.className = "proxy-filter-empty";
    note.textContent = text.accountNoMatch;
    list.append(note);
    return;
  }
  for (const account of visible) list.append(accountRow(account));
}

function setAccountFilter(value) {
  accountFilter = value;
  renderAccounts();
}

async function refreshAccounts() {
  await loadAccountIdentities();
  if (!accountIdentitiesError) {
    accountsNotice = text.accountsRefreshed
      .replace("{count}", String(accountIdentities.length));
    renderAccounts();
    toast(text.toastRefreshed);
  }
}

// Reads the import plan from the service (read-only), then writes only the
// entries the user selected.
const IMPORT_PLAN_PATH = "api/accounts/import/plan";

function setImportStatus(message, kind = "") {
  const node = byId("accounts-import-status");
  node.textContent = message || "";
  node.hidden = !message;
  node.dataset.kind = kind;
}

function importStateLabel(state) {
  if (state === "new") return text.accountsImportNew;
  if (state === "existing") return text.accountsImportExisting;
  if (state === "skipped") return text.accountsImportSkipped;
  return state ? String(state) : "";
}

function importReloginLabel(channel) {
  if (channel === "plugin") return text.accountsImportReloginPlugin;
  if (channel === "native") return text.accountsImportReloginNative;
  if (channel === "none") return text.accountsImportReloginNone;
  return channel ? String(channel) : "";
}

function renderImportPlan() {
  const list = byId("accounts-import-list");
  const items = Array.isArray(importPlan?.items) ? importPlan.items : [];
  list.textContent = "";
  if (!items.length && Array.isArray(importPlan?.items)) {
    const note = document.createElement("p");
    note.className = "setup-note";
    note.textContent = text.accountsImportEmpty;
    list.append(note);
  }
  for (const item of items) {
    const row = document.createElement("label");
    row.className = "accounts-import-row";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = String(item.key ?? "");
    box.checked = item.state === "new";
    box.disabled = importBusy || item.state !== "new";
    const detail = document.createElement("span");
    const identity = [item.provider, item.key, item.accountId || item.uid]
      .filter(Boolean).map(String).join(" · ");
    const reason = item.state === "skipped" || item.relogin === "none"
      ? String(item.reason || "") : "";
    detail.textContent = [
      identity, importStateLabel(item.state), importReloginLabel(item.relogin), reason,
    ].filter(Boolean).join(" · ");
    row.append(box, detail);
    list.append(row);
  }
  byId("accounts-import-confirm").disabled = importBusy
    || !items.some((item) => item.state === "new");
  byId("accounts-import-cancel").disabled = importBusy;
}

async function openImportPanel() {
  if (importBusy) return;
  importPlan = null;
  byId("accounts-import-panel").hidden = false;
  setImportStatus(text.accountsImportBusy);
  renderImportPlan();
  try {
    importPlan = await api(IMPORT_PLAN_PATH);
    setImportStatus("");
  } catch (error) {
    setImportStatus(serverErrorText(error) || text.accountsImportFailed, "error");
  }
  renderImportPlan();
}

function closeImportPanel() {
  importPlan = null;
  byId("accounts-import-panel").hidden = true;
  setImportStatus("");
  renderImportPlan();
}

async function runImport() {
  if (importBusy) return;
  const keys = [];
  const boxes = byId("accounts-import-list").querySelectorAll('input[type="checkbox"]');
  for (const box of boxes) {
    if (box.checked && !box.disabled && box.value) keys.push(box.value);
  }
  if (!keys.length) {
    setImportStatus(text.accountsImportNothing, "error");
    return;
  }
  importBusy = true;
  setImportStatus(text.accountsImportBusy);
  renderImportPlan();
  try {
    await api("api/accounts/import", { method: "POST", body: { keys } });
    accountsNotice = text.accountsImported.replace("{count}", String(keys.length));
    closeImportPanel();
    await loadAccountIdentities();
  } catch (error) {
    setImportStatus(serverErrorText(error) || text.accountsImportFailed, "error");
  } finally {
    importBusy = false;
    renderImportPlan();
  }
}

function toast(message) {
  const wrap = byId("toasts");
  const node = document.createElement("div");
  node.className = "toast";
  node.textContent = message;
  wrap.append(node);
  setTimeout(() => node.remove(), 2800);
}

// --- account detail dialog ------------------------------------------------

function setDetailError(message) {
  const node = byId("account-detail-error");
  node.textContent = message || "";
  node.hidden = !message;
}

function setDetailStatus(message) {
  const node = byId("account-detail-note-status");
  node.textContent = message || "";
  node.hidden = !message;
}

function renderDetailFacts(view) {
  const facts = byId("account-detail-facts");
  facts.textContent = "";
  const entries = [
    [text.accountDetailProvider, view.providerLabel],
    [text.accountDetailKey, view.key],
  ];
  if (view.email) entries.push([text.accountDetailEmail, view.email]);
  if (view.methodLabel) entries.push([text.accountDetailMethod, view.methodLabel]);
  entries.push(
    [text.accountDetailFingerprint, view.fingerprint.id || text.accountFingerprintNone],
    [text.accountDetailPinnedAt, formatTime(view.fingerprint.pinnedAt)],
    [text.accountDetailLastLoginExit, formatExit(view.lastLogin, text.accountExitDirect)],
    [text.accountDetailStatus, view.signedIn ? text.accountSignedIn : text.accountSignedOut],
  );
  if (view.expiresAt) entries.push([text.accountDetailExpiresAt, formatTime(view.expiresAt)]);
  for (const [label, value] of entries) {
    const wrap = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    wrap.append(dt, dd);
    facts.append(wrap);
  }
}

function renderDetailHistory(checks) {
  const list = byId("account-detail-history");
  list.textContent = "";
  if (!checks.length) {
    const none = document.createElement("p");
    none.className = "identity-empty";
    none.textContent = text.accountDetailHistoryEmpty;
    list.append(none);
    return;
  }
  for (const check of checks) {
    const row = document.createElement("div");
    row.className = "identity-row";
    const grade = document.createElement("span");
    grade.className = `proxy-score ${gradeTone(check?.grade)}`;
    grade.textContent = String(check?.grade || "—");
    const meta = document.createElement("span");
    meta.className = "identity-meta";
    meta.textContent = text.accountDetailHistoryLine
      .replace("{grade}", String(check?.grade || "—"))
      .replace("{time}", formatTime(check?.at))
      .replace("{exit}", formatExit(check, text.accountExitDirect))
      .replace("{exposure}", String(check?.exposure ?? 0));
    row.append(grade, meta);
    list.append(row);
  }
}

// The detail exit picker measures the provider this account belongs to, the
// same target the sign-in dialog for that provider would probe.
function detailExitTarget() {
  const provider = accountDetailContext?.provider;
  return provider ? resolveTargetId(provider, proxyTargets) : "";
}

// The per-account exit picker. It offers the same node list the check dialog
// offers, plus the two magpie modes: follow the provider or force direct. A
// custom URL magpie holds but the node list no longer knows is shown as-is
// (read-only): it must never be quietly rewritten to "inherit".
function renderDetailExit() {
  const select = byId("account-detail-exit");
  const status = byId("account-detail-exit-status");
  const save = byId("account-detail-exit-save");
  const key = accountDetailContext ? accountDetailContext.provider + "\u0000" + accountDetailContext.key : "";
  const previous = detailExitRenderedFor === key ? select.value : "";
  select.textContent = "";
  const inherit = document.createElement("option");
  inherit.value = "__inherit__";
  inherit.textContent = text.accountDetailExitInherit.replace(
    "{exit}",
    accountDetailExit?.providerProxy || text.accountExitDirect,
  );
  select.append(inherit);
  const direct = document.createElement("option");
  direct.value = "__direct__";
  direct.textContent = text.accountDetailExitDirect;
  select.append(direct);
  if (accountDetailExit?.mode === "custom" && !accountDetailExit.proxyId) {
    const custom = document.createElement("option");
    custom.value = "__custom__";
    custom.disabled = true;
    // The address magpie holds, without its credentials: the page never sees
    // the password, so an unparseable entry is shown without an address.
    custom.textContent = accountDetailExit.displayUrl
      ? `${text.accountDetailExitCustom} · ${accountDetailExit.displayUrl}`
      : text.accountDetailExitCustom;
    select.append(custom);
  }
  // The node list is exactly the sign-in dialog's list: same order, same live
  // latency/verdict text, so the two pickers can never disagree about an exit.
  const ordered = orderSignInProxies(
    detailExitProxies,
    accountIdentities,
    accountDetailContext?.provider,
  );
  for (const proxy of ordered) {
    const option = document.createElement("option");
    option.value = proxy.id;
    option.textContent = formatSignInProxyOption(
      proxyForTarget(proxy, detailExitTarget(), proxyTargets),
      text,
      detailExitTesting.has(proxy.id) || rowTests.has(proxy.id),
    );
    select.append(option);
  }
  // A probe redraw must not discard a node or a mode the user already picked.
  // The mode options are rebuilt on every draw, so keeping only nodes would
  // bounce a user's "follow provider"/"force direct" choice back to the stored
  // value as soon as any probe answered. When the previous value is gone (or
  // came from another account's dialog), land on the account's stored mode.
  const stored = accountDetailExit?.mode === "direct"
    ? "__direct__"
    : accountDetailExit?.mode === "custom"
      ? accountDetailExit.proxyId || "__custom__"
      : "__inherit__";
  select.value = previous &&
    (previous === "__inherit__" ||
      previous === "__direct__" ||
      previous === "__custom__" ||
      ordered.some((proxy) => proxy.id === previous))
    ? previous
    : stored;
  detailExitRenderedFor = key;
  if (accountDetailExit?.ok === false) {
    select.disabled = true;
    save.disabled = true;
    status.textContent =
      accountDetailExit.reason === "account_name_unknown"
        ? text.accountDetailExitUnknownName
        : text.accountDetailExitReadFailed.replace("{message}", String(accountDetailExit.reason || ""));
    status.hidden = false;
  } else {
    select.disabled = false;
    save.disabled = exitSaving;
    status.textContent = "";
    status.hidden = true;
  }
}

async function loadAccountExit(context) {
  // Probe results are written into the local objects, so the detail dialog
  // needs its own copy: the sign-in dialog keeps using the global list.
  detailExitProxies = proxies.map((proxy) => ({ ...proxy }));
  accountDetailExit = null;
  renderDetailExit();
  let data;
  try {
    data = await api(accountExitPath(context.provider, context.key));
  } catch (error) {
    if (accountDetailContext !== context) return;
    // A failed read is a visible state, not a silent "inherit".
    accountDetailExit = { ok: false, reason: serverErrorText(error) };
    renderDetailExit();
    return;
  }
  if (accountDetailContext !== context) return;
  accountDetailExit = data?.exit ?? null;
  try {
    const list = await api("api/proxies");
    if (accountDetailContext !== context) return;
    if (Array.isArray(list?.proxies)) detailExitProxies = list.proxies;
  } catch {
    // Keep the bootstrap list if the read failed; the dialog still works.
    if (accountDetailContext !== context) return;
  }
  if (accountDetailContext !== context) return;
  // Probe every candidate exit so the picker shows live latency, exactly like
  // the sign-in dialog, and redraw as each one answers. A re-open invalidates
  // the previous pass so a late answer cannot touch the new dialog.
  detailExitProxyGuard.cancel();
  if (detailExitController) {
    detailExitController.abort();
    detailExitController = null;
  }
  detailExitTesting.clear();
  const token = detailExitProxyGuard.begin();
  const controller = new AbortController();
  detailExitController = controller;
  const target = detailExitTarget();
  const ordered = orderSignInProxies(detailExitProxies, accountIdentities, context.provider);
  for (const proxy of ordered) {
    if (proxy?.id) detailExitTesting.add(proxy.id);
  }
  renderDetailExit();
  await probeSignInProxies(
    ordered,
    (proxy, { signal }) => probeProxy(proxy, target, signal),
    {
      signal: controller.signal,
      onResult(proxy, data) {
        if (!detailExitProxyGuard.isCurrent(token) || accountDetailContext !== context) return;
        detailExitTesting.delete(proxy.id);
        foldProbeAnswer(detailExitProxies, proxy, data, text.errorNetwork);
        renderDetailExit();
      },
    },
  );
  if (detailExitProxyGuard.isCurrent(token)) {
    detailExitTesting.clear();
    if (detailExitController === controller) detailExitController = null;
    if (accountDetailContext === context) renderDetailExit();
  }
}

// --- account browser controls ---------------------------------------------

function accountBrowserKey(provider, key) {
  return `${String(provider ?? "")}\u0000${String(key ?? "")}`;
}

function accountBrowserPendingState(provider, key) {
  return accountBrowserBusy.get(accountBrowserKey(provider, key)) || "";
}

function accountBrowserLabels() {
  return {
    direct: text.accountExitDirect,
    custom: text.accountExitCustom,
    inherit: text.accountDetailExitInherit,
    openWithExit: text.accountBrowserStatusOpen,
    closed: text.accountBrowserClosed,
    exitChanged: text.accountBrowserExitChanged,
  };
}

function findAccountRecord(provider, key) {
  return accountIdentities.find(
    (item) => item?.provider === provider && item?.key === key,
  ) || null;
}

function isAccountDetailFor(provider, key) {
  return Boolean(
    accountDetailContext &&
    accountDetailContext.provider === provider &&
    accountDetailContext.key === key,
  );
}

function updateAccountBrowserRecord(provider, key, browser) {
  const normalized = normalizeAccountBrowser(browser);
  const index = accountIdentities.findIndex(
    (item) => item?.provider === provider && item?.key === key,
  );
  if (index >= 0) {
    accountIdentities[index] = { ...accountIdentities[index], browser: normalized };
  }
  if (isAccountDetailFor(provider, key)) {
    accountDetailContext.account = {
      ...(accountDetailContext.account || {}),
      browser: normalized,
    };
  }
}

async function refreshAccountBrowserState(provider, key) {
  const busyKey = accountBrowserKey(provider, key);
  if (accountBrowserBusy.has(busyKey)) return;
  try {
    const data = await api(accountBrowserPath(provider, key));
    if (accountBrowserBusy.has(busyKey)) return;
    if (data?.browser) {
      updateAccountBrowserRecord(provider, key, data.browser);
      if (isAccountDetailFor(provider, key)) renderDetailBrowser();
      renderAccounts();
    }
  } catch {
    // Keep the current display if the background status check fails.
  }
}

async function toggleAccountBrowser(account, { fromDetail = false } = {}) {
  const latest = findAccountRecord(account?.provider, account?.key) || account;
  const view = accountDisplay(latest);
  const provider = view.provider;
  const key = view.key;
  if (!provider || !key) return;
  const busyKey = accountBrowserKey(provider, key);
  if (accountBrowserBusy.has(busyKey)) return;
  const closing = view.browser.open;
  if (!closing && !view.fingerprint.id) {
    const message = text.browserErrorIdentityMissing;
    if (fromDetail && isAccountDetailFor(provider, key)) setDetailError(message);
    else accountIdentitiesError = message;
    toast(message);
    renderAccounts();
    return;
  }
  accountBrowserBusy.set(busyKey, closing ? "closing" : "opening");
  if (isAccountDetailFor(provider, key)) {
    detailBrowserGuard.cancel();
    setDetailError("");
    renderDetailBrowser();
  }
  if (!fromDetail) {
    accountIdentitiesError = "";
    accountsNotice = "";
  }
  renderAccounts();
  let syncOpenAfter = false;
  try {
    if (closing) {
      const data = await api(accountBrowserPath(provider, key), { method: "DELETE" });
      updateAccountBrowserRecord(
        provider,
        key,
        data?.browser ?? { open: false, openedAt: null, exit: null, exitChanged: false },
      );
      toast(text.toastBrowserClosed);
    } else {
      const data = await api(accountBrowserPath(provider, key), { method: "POST", body: {} });
      updateAccountBrowserRecord(
        provider,
        key,
        data?.browser ?? { open: true, openedAt: null, exit: null, exitChanged: false },
      );
      toast(text.toastBrowserOpened);
    }
  } catch (error) {
    const message = accountBrowserErrorText(error);
    if (fromDetail && isAccountDetailFor(provider, key)) setDetailError(message);
    else accountIdentitiesError = message;
    toast(message);
    if (error?.code === "browser_already_open") syncOpenAfter = true;
  } finally {
    accountBrowserBusy.delete(busyKey);
    if (isAccountDetailFor(provider, key)) renderDetailBrowser();
    renderAccounts();
  }
  if (syncOpenAfter) {
    void refreshAccountBrowserState(provider, key);
  }
}

function renderDetailBrowser() {
  const button = byId("account-detail-browser");
  const status = byId("account-detail-browser-status");
  const notice = byId("account-detail-browser-notice");
  const context = accountDetailContext;
  if (!context) {
    button.textContent = text.accountBrowserOpen;
    button.disabled = false;
    button.title = "";
    status.textContent = "";
    status.hidden = true;
    status.className = "setup-note account-browser-status";
    notice.textContent = "";
    notice.hidden = true;
    return;
  }
  const latest = findAccountRecord(context.provider, context.key) || context.account;
  const view = accountDisplay(latest);
  const pending = accountBrowserPendingState(view.provider, view.key);
  const open = view.browser.open;
  const hasFingerprint = Boolean(view.fingerprint.id);
  const summary = browserStateSummary(view.browser, accountBrowserLabels());

  button.textContent =
    pending === "opening" ? text.accountBrowserOpening
    : pending === "closing" ? text.accountBrowserClosing
    : open ? text.accountBrowserClose
    : text.accountBrowserOpen;
  button.disabled = Boolean(pending) || (!open && !hasFingerprint);
  button.title =
    pending === "opening" ? text.accountBrowserOpening
    : pending === "closing" ? text.accountBrowserClosing
    : !open && !hasFingerprint ? text.accountBrowserNoFingerprintTitle
    : open ? text.accountBrowserCloseTitle
    : text.accountBrowserOpenTitle;

  if (summary.open) {
    status.textContent = summary.statusText;
    status.className = `setup-note account-browser-status is-${summary.tone}`;
    status.hidden = false;
  } else if (!hasFingerprint) {
    status.textContent = text.accountBrowserNoFingerprintTitle;
    status.className = "setup-note account-browser-status";
    status.hidden = false;
  } else {
    status.textContent = text.accountBrowserClosed;
    status.className = "setup-note account-browser-status";
    status.hidden = false;
  }

  if (summary.open && summary.noticeText) {
    notice.textContent = summary.noticeText;
    notice.hidden = false;
  } else {
    notice.textContent = "";
    notice.hidden = true;
  }
}

async function loadAccountBrowser(context) {
  const token = detailBrowserGuard.begin();
  let data;
  try {
    data = await api(accountBrowserPath(context.provider, context.key));
  } catch {
    return;
  }
  if (!detailBrowserGuard.isCurrent(token) || accountDetailContext !== context) return;
  if (accountBrowserBusy.has(accountBrowserKey(context.provider, context.key))) return;
  if (data?.browser) {
    updateAccountBrowserRecord(context.provider, context.key, data.browser);
    renderDetailBrowser();
    renderAccounts();
  }
}

function toggleBrowserFromDetail() {
  const context = accountDetailContext;
  if (!context) return;
  const account = findAccountRecord(context.provider, context.key) || context.account;
  void toggleAccountBrowser(account, { fromDetail: true });
}

function openAccountDetail(account) {
  const dialog = byId("account-detail-dialog");
  const view = accountDisplay(account);
  accountDetailContext = { provider: view.provider, key: view.key, account };
  byId("account-detail-title").textContent = view.name;
  byId("account-detail-copy").textContent = `${view.providerLabel} · ${view.key}`;
  renderDetailFacts(view);
  renderDetailBrowser();
  byId("account-detail-note").value = view.note;
  setDetailError("");
  setDetailStatus(view.signedIn ? text.accountDetailSigninHint : text.accountDetailRetiredHint);
  renderDetailHistory(view.checks);
  if (!dialog.open) dialog.showModal();
  void loadAccountExit(accountDetailContext);
  void loadAccountBrowser(accountDetailContext);
}

function closeAccountDetail() {
  const dialog = byId("account-detail-dialog");
  if (dialog.open) dialog.close();
}

function cleanupAccountDetail() {
  detailExitProxyGuard.cancel();
  detailBrowserGuard.cancel();
  if (detailExitController) {
    detailExitController.abort();
    detailExitController = null;
  }
  detailExitTesting.clear();
  detailExitRenderedFor = null;
  accountDetailContext = null;
  accountDetailExit = null;
  detailExitProxies = [];
  exitSaving = false;
  const status = byId("account-detail-exit-status");
  status.textContent = "";
  status.hidden = true;
  renderDetailBrowser();
  setDetailError("");
}

// --- account hosting dialog -----------------------------------------------
//
// One dialog per account. It reads the stored policy plus whether enabling is
// even possible, and every action is one explicit POST for this one account.
// There is no bulk switch and nothing enables itself: the only way hosting
// turns on is the user clicking the button below.

const HOSTING_REASON_KEYS = {
  not_signed_in: "accountHostingReasonNotSignedIn",
  not_renewable: "accountHostingReasonNotRenewable",
  no_expiry: "accountHostingReasonNoExpiry",
  identity_missing: "accountHostingReasonIdentityMissing",
  exit_unknown: "accountHostingReasonExitUnknown",
  exit_missing: "accountHostingReasonExitMissing",
  not_hostable: "accountHostingReasonNotHostable",
  callback_timeout: "accountHostingReasonCallbackTimeout",
  identity_mismatch: "accountHostingReasonIdentityMismatch",
  account_not_found: "accountHostingReasonAccountNotFound",
  no_browser_method: "accountHostingReasonNoBrowserMethod",
  method_not_found: "accountHostingReasonMethodNotFound",
  unavailable: "accountHostingReasonUnavailable",
  browser_open: "errorAccountBrowserOpen",
};

// A known reason gets the page's own wording; an unknown one still shows the
// service's message rather than a blank line, so nothing fails silently.
function hostingReasonText(code, message) {
  const key = HOSTING_REASON_KEYS[code];
  if (key && text[key]) return text[key];
  return text.accountHostingReasonFailed.replace("{message}", message || code || "");
}

function accountHostingPath(provider, key) {
  return `api/accounts/${encodeURIComponent(provider)}/${encodeURIComponent(key)}/hosting`;
}

function setHostingError(message) {
  const node = byId("account-hosting-error");
  node.textContent = message || "";
  node.hidden = !message;
}

function setHostingStatus(message) {
  const node = byId("account-hosting-status");
  node.textContent = message || "";
  node.hidden = !message;
}

function hostingOutcomeText(outcome) {
  if (outcome === "ok") return text.accountHostingOutcomeOk;
  if (outcome === "cancelled") return text.accountHostingOutcomeCancelled;
  return text.accountHostingOutcomeError;
}

function renderHostingFacts(view, inspect) {
  const hosting = normalizeHosting(inspect?.hosting);
  const facts = byId("account-hosting-facts");
  facts.textContent = "";
  const last = hosting.lastAt
    ? (hosting.lastOutcome === "ok"
        ? text.accountHostingLastOk
        : hosting.lastOutcome === "cancelled"
          ? text.accountHostingLastCancelled
          : text.accountHostingLastFailed
      ).replace("{time}", formatTime(hosting.lastAt))
    : text.accountHostingLastNone;
  for (const [label, value] of [
    [text.accountHostingStateLabel, hostingStateLabel(hosting, {
      off: text.accountHostingOff,
      watching: text.accountHostingWatching,
      running: text.accountHostingRunning,
      paused: text.accountHostingPaused,
    })],
    [text.accountHostingExpiresLabel, hosting.expiresAt ? formatTime(hosting.expiresAt) : text.accountHostingExpiresUnknown],
    [text.accountHostingNextLabel, hosting.nextDueAt
      ? text.accountHostingNextAt.replace("{time}", formatTime(hosting.nextDueAt))
      : hosting.enabled
        ? text.accountHostingNextNone
        : text.accountHostingNextOff],
    [text.accountHostingLastLabel, last],
    [
      text.accountHostingExitLabel,
      formatExit(view.exit ?? view.lastLogin, text.accountExitDirect, accountExitLabels()),
    ],
    [text.accountHostingFingerprintLabel, view.fingerprint.id || text.accountFingerprintNone],
  ]) {
    const wrap = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    wrap.append(dt, dd);
    facts.append(wrap);
  }
}

function renderHostingHistory(history) {
  const list = byId("account-hosting-history");
  list.textContent = "";
  if (!history.length) {
    const none = document.createElement("p");
    none.className = "identity-empty";
    none.textContent = text.accountHostingHistoryEmpty;
    list.append(none);
    return;
  }
  for (const item of history) {
    const row = document.createElement("div");
    row.className = "identity-row";
    const mark = document.createElement("span");
    mark.className = `proxy-score ${item.outcome === "ok" ? "good" : item.outcome === "cancelled" ? "none" : "bad"}`;
    mark.textContent = item.outcome === "ok" ? "✓" : item.outcome === "cancelled" ? "—" : "!";
    const meta = document.createElement("span");
    meta.className = "identity-meta";
    meta.textContent = text.accountHostingHistoryLine
      .replace("{time}", formatTime(item.at))
      .replace("{outcome}", hostingOutcomeText(item.outcome));
    row.append(mark, meta);
    if (item.outcome !== "ok" && (item.code || item.message)) {
      const why = document.createElement("small");
      why.className = "identity-meta";
      why.textContent = hostingReasonText(item.code, item.message);
      row.append(why);
    }
    list.append(row);
  }
}

function renderAccountHosting() {
  const context = accountHostingContext;
  if (!context) return;
  const account = accountIdentities.find(
    (item) => item?.provider === context.provider && item?.key === context.key,
  );
  const view = account ? accountDisplay(account) : null;
  const inspect = context.inspect;
  const hosting = normalizeHosting(inspect?.hosting);
  if (view) renderHostingFacts(view, inspect);
  renderHostingHistory(hosting.history);

  const ineligible = byId("account-hosting-ineligible");
  if (!inspect?.eligible && inspect?.reason) {
    ineligible.textContent = `${text.accountHostingIneligible} ${hostingReasonText(inspect.reason.code, inspect.reason.message)}`;
    ineligible.hidden = false;
  } else {
    ineligible.textContent = "";
    ineligible.hidden = true;
  }

  const runningHere = Boolean(
    inspect?.running &&
    inspect.running.provider === context.provider &&
    inspect.running.key === context.key,
  );
  const toggle = byId("account-hosting-toggle");
  toggle.textContent = hosting.enabled ? text.accountHostingDisable : text.accountHostingEnable;
  // Enabling needs the service to say it is possible; disabling is always
  // allowed, even for an account that has since signed out.
  toggle.disabled = accountHostingBusy || (!hosting.enabled && !inspect?.eligible);
  const run = byId("account-hosting-run");
  run.hidden = !hosting.enabled;
  run.textContent = text.accountHostingRun;
  run.disabled = accountHostingBusy || runningHere || Boolean(inspect?.running);
  const cancel = byId("account-hosting-cancel");
  cancel.hidden = !runningHere;
  cancel.textContent = text.accountHostingCancel;
  cancel.disabled = accountHostingBusy;
}

// Poll only while the dialog is open. When a renewal finishes, the table is
// re-read so the row's hosting line matches what the dialog just showed.
async function refreshAccountHosting() {
  const context = accountHostingContext;
  if (!context) return;
  const wasRunning = context.inspect?.hosting?.state === "running";
  try {
    const data = await api(accountHostingPath(context.provider, context.key));
    if (accountHostingContext !== context) return;
    context.inspect = data;
    setHostingError("");
    renderAccountHosting();
    if (wasRunning && data?.hosting?.state !== "running") {
      await loadAccountIdentities();
    }
  } catch (error) {
    if (accountHostingContext !== context) return;
    setHostingError(serverErrorText(error));
  }
}

function scheduleHostingPoll() {
  if (accountHostingTimer) clearTimeout(accountHostingTimer);
  accountHostingTimer = setTimeout(async () => {
    accountHostingTimer = null;
    if (!accountHostingContext) return;
    await refreshAccountHosting();
    if (accountHostingContext) scheduleHostingPoll();
  }, ACCOUNT_HOSTING_POLL_MS);
}

function openAccountHosting(account) {
  const dialog = byId("account-hosting-dialog");
  const view = accountDisplay(account);
  accountHostingContext = { provider: view.provider, key: view.key, inspect: null };
  accountHostingBusy = false;
  byId("account-hosting-title").textContent = text.accountHostingDialogTitle;
  byId("account-hosting-copy").textContent = text.accountHostingDialogCopy;
  byId("account-hosting-account").textContent = `${view.name} · ${view.providerLabel} · ${view.key}`;
  byId("account-hosting-guard").textContent = text.accountHostingGuardNote;
  setHostingError("");
  setHostingStatus("");
  renderAccountHosting();
  if (!dialog.open) dialog.showModal();
  void refreshAccountHosting().then(() => {
    if (accountHostingContext) scheduleHostingPoll();
  });
}

function closeAccountHosting() {
  const dialog = byId("account-hosting-dialog");
  if (dialog.open) dialog.close();
}

function cleanupAccountHosting() {
  accountHostingContext = null;
  accountHostingBusy = false;
  if (accountHostingTimer) {
    clearTimeout(accountHostingTimer);
    accountHostingTimer = null;
  }
  setHostingError("");
  setHostingStatus("");
  // The row may have changed while the dialog was open.
  void loadAccountIdentities();
}

// One explicit POST for one account. `enabled` is always a real boolean, so a
// stray or empty body can never flip a policy.
async function setAccountHostingEnabled(enabled) {
  const context = accountHostingContext;
  if (!context || accountHostingBusy) return;
  accountHostingBusy = true;
  setHostingError("");
  setHostingStatus("");
  renderAccountHosting();
  try {
    await api(accountHostingPath(context.provider, context.key), {
      method: "POST",
      body: { enabled },
    });
    if (accountHostingContext !== context) return;
    setHostingStatus(enabled ? text.accountHostingEnabledNotice : text.accountHostingDisabledNotice);
    await refreshAccountHosting();
    await loadAccountIdentities();
  } catch (error) {
    if (accountHostingContext !== context) return;
    setHostingError(serverErrorText(error));
  } finally {
    if (accountHostingContext === context) {
      accountHostingBusy = false;
      renderAccountHosting();
    }
  }
}

async function runAccountHosting() {
  const context = accountHostingContext;
  if (!context || accountHostingBusy) return;
  accountHostingBusy = true;
  setHostingError("");
  setHostingStatus("");
  renderAccountHosting();
  try {
    await api(`${accountHostingPath(context.provider, context.key)}/run`, { method: "POST" });
    if (accountHostingContext !== context) return;
    setHostingStatus(text.accountHostingRunNotice);
    await refreshAccountHosting();
    await loadAccountIdentities();
  } catch (error) {
    if (accountHostingContext !== context) return;
    setHostingError(serverErrorText(error));
  } finally {
    if (accountHostingContext === context) {
      accountHostingBusy = false;
      renderAccountHosting();
    }
  }
}

async function cancelAccountHosting() {
  const context = accountHostingContext;
  if (!context || accountHostingBusy) return;
  accountHostingBusy = true;
  setHostingError("");
  renderAccountHosting();
  try {
    await api(`${accountHostingPath(context.provider, context.key)}/cancel`, { method: "POST" });
    if (accountHostingContext !== context) return;
    await refreshAccountHosting();
    await loadAccountIdentities();
  } catch (error) {
    if (accountHostingContext !== context) return;
    setHostingError(serverErrorText(error));
  } finally {
    if (accountHostingContext === context) {
      accountHostingBusy = false;
      renderAccountHosting();
    }
  }
}

async function saveAccountNote() {
  const context = accountDetailContext;
  if (!context || noteSaving) return;
  const note = byId("account-detail-note").value;
  if (note.length > NOTE_MAX_LENGTH) {
    setDetailError(text.accountDetailNoteTooLong);
    return;
  }
  noteSaving = true;
  byId("account-detail-note-save").disabled = true;
  byId("account-detail-note-save").textContent = text.accountDetailNoteSaving;
  setDetailError("");
  try {
    const data = await api(accountIdentityPath(context.provider, context.key), {
      method: "PATCH",
      body: { note },
    });
    if (accountDetailContext !== context) return;
    // Only the row the service returned is applied; never a locally invented
    // account object. The PATCH response is the source of truth for the note.
    if (data?.account) {
      detailBrowserGuard.cancel();
      const index = accountIdentities.findIndex(
        (item) => item?.provider === context.provider && item?.key === context.key,
      );
      if (index >= 0) accountIdentities[index] = data.account;
      context.account = data.account;
      renderDetailFacts(accountDisplay(data.account));
      renderDetailBrowser();
      renderDetailHistory(accountView(data.account).checks);
    }
    setDetailStatus(text.accountDetailSaved);
    toast(text.toastNoteSaved);
    renderAccounts();
  } catch (error) {
    if (accountDetailContext === context) setDetailError(serverErrorText(error));
  } finally {
    noteSaving = false;
    byId("account-detail-note-save").disabled = false;
    byId("account-detail-note-save").textContent = text.accountDetailNoteSave;
  }
}

// Saving the exit writes this account's magpie entry and mirrors it into the
// account ledger the pickers share. The main list has no exit column, but the
// identity list is updated before the picker redraws so the assigned node
// sinks out of the front row at once.
async function saveAccountExit() {
  const context = accountDetailContext;
  if (!context || exitSaving) return;
  const value = byId("account-detail-exit").value;
  // The read-only custom URL is a display of what magpie holds, not a choice
  // the page can send back.
  if (value === "__custom__") return;
  const body =
    value === "__inherit__" ? { mode: "inherit" }
    : value === "__direct__" ? { mode: "direct" }
    : { mode: "custom", proxyId: value };
  exitSaving = true;
  byId("account-detail-exit-save").disabled = true;
  byId("account-detail-exit-save").textContent = text.accountDetailExitSaving;
  setDetailError("");
  try {
    const data = await api(accountExitPath(context.provider, context.key), {
      method: "PATCH",
      body,
    });
    if (accountDetailContext !== context) return;
    accountDetailExit = data?.exit ?? accountDetailExit;
    if (data?.account) {
      detailBrowserGuard.cancel();
      const index = accountIdentities.findIndex(
        (item) => item?.provider === context.provider && item?.key === context.key,
      );
      if (index >= 0) accountIdentities[index] = data.account;
      else accountIdentities.push(data.account);
      context.account = data.account;
      renderDetailFacts(accountDisplay(data.account));
    }
    // Redraw after the shared identity list carries the new exit: the sign-in
    // dialog and this picker must agree on which nodes are already assigned.
    renderDetailExit();
    renderDetailBrowser();
    if (data?.account) renderAccounts();
    const status = byId("account-detail-exit-status");
    status.textContent = text.accountDetailExitSaved;
    status.hidden = false;
    toast(text.toastExitSaved);
  } catch (error) {
    if (accountDetailContext === context) setDetailError(serverErrorText(error));
  } finally {
    exitSaving = false;
    byId("account-detail-exit-save").disabled = accountDetailExit?.ok === false;
    byId("account-detail-exit-save").textContent = text.accountDetailExitSave;
  }
}

function openCheckFromDetail() {
  const context = accountDetailContext;
  if (!context) return;
  const account = accountIdentities.find(
    (item) => item?.provider === context.provider && item?.key === context.key,
  ) || context.account;
  byId("account-detail-dialog").close();
  openAccountCheck(account);
}

// --- account check dialog -------------------------------------------------

const checkErrorKeys = {
  browser_missing: "checkErrorBrowserMissing",
  executable_missing: "checkErrorExecutableMissing",
  identity_missing: "checkErrorIdentityMissing",
  launch_failed: "checkErrorLaunchFailed",
  launch_timeout: "checkErrorLaunchTimeout",
  page_timeout: "checkErrorPageTimeout",
  verdict_missing: "checkErrorVerdictMissing",
  cancelled: "checkErrorCancelled",
  proxy_not_found: "checkErrorProxyNotFound",
  account_not_found: "checkErrorAccountNotFound",
  check_busy: "checkErrorCheckBusy",
  internal: "checkErrorInternal",
};

function checkReason(job) {
  const key = checkErrorKeys[String(job?.errorCode || "")];
  if (key && text[key]) return text[key];
  if (job?.error) return String(job.error);
  return text.checkErrorUnknown;
}

function setCheckError(message) {
  const node = byId("account-check-error");
  node.textContent = message || "";
  node.hidden = !message;
}

function setCheckView(view) {
  byId("account-check-setup").hidden = view !== "setup";
  byId("account-check-running").hidden = view !== "running";
  byId("account-check-result").hidden = view !== "result";
  byId("account-check-failed").hidden = view !== "failed";
  byId("account-check-dismiss").hidden = view === "running";
  byId("account-check-start").hidden = view !== "setup";
  byId("account-check-again").hidden = view !== "result";
  byId("account-check-details").hidden = view !== "result";
  byId("account-check-reexit").hidden = view !== "result";
  byId("account-check-cancel").hidden = view !== "running";
  byId("account-check-retry").hidden = view !== "failed";
  byId("account-check-change-exit").hidden = view !== "failed";
}

function stopCheckPolling() {
  if (accountCheckTimer) {
    clearTimeout(accountCheckTimer);
    accountCheckTimer = null;
  }
}

function startCheckPolling() {
  stopCheckPolling();
  accountCheckTimer = setTimeout(pollAccountCheck, ACCOUNT_CHECK_POLL_MS);
}

function stopCheckTicker() {
  if (accountCheckTicker) {
    clearInterval(accountCheckTicker);
    accountCheckTicker = null;
  }
}

function renderCheckElapsed() {
  const context = accountCheckContext;
  if (!context) return;
  const elapsed = Math.max(0, Date.now() - context.startedAt);
  const ratio = Math.min(0.94, elapsed / ACCOUNT_CHECK_VISUAL_MS);
  byId("account-check-progress-bar").style.width = `${Math.round(ratio * 100)}%`;
  byId("account-check-progress-text").textContent = text.accountCheckElapsed
    .replace("{seconds}", String(Math.floor(elapsed / 1000)));
  const state = context.job?.state || "launching";
  byId("account-check-running-state").textContent =
    state === "checking" ? text.accountCheckRunningReading : text.accountCheckRunningOpening;
}

function startCheckTicker() {
  stopCheckTicker();
  accountCheckTicker = setInterval(renderCheckElapsed, 250);
}

function renderCheckProxies(selectedId = "") {
  const select = byId("account-check-proxy");
  const previous = selectedId || select.value;
  select.textContent = "";
  const direct = document.createElement("option");
  direct.value = "";
  direct.textContent = text.accountCheckProxyDirect;
  select.append(direct);
  for (const proxy of checkProxies) {
    const option = document.createElement("option");
    option.value = proxy.id;
    option.textContent = `${proxy.name || proxy.id} · ${formatAddress(proxy)}`;
    select.append(option);
  }
  select.value = checkProxies.some((proxy) => proxy.id === previous) ? previous : "";
}

async function refreshCheckProxies(selectedId = "") {
  try {
    const data = await api("api/proxies");
    if (Array.isArray(data?.proxies)) checkProxies = data.proxies;
  } catch {
    // Keep the bootstrap list if the read failed; the dialog still works.
  }
  renderCheckProxies(selectedId);
}

function openAccountCheck(account) {
  if (accountCheckContext?.active) {
    toast(text.accountCheckBusy);
    return;
  }
  const dialog = byId("account-check-dialog");
  const view = accountDisplay(account);
  accountCheckContext = {
    provider: view.provider,
    key: view.key,
    account,
    active: false,
    lastCheck: view.lastCheck,
    startedAt: 0,
    job: null,
  };
  byId("account-check-copy").textContent = text.accountCheckCopy;
  byId("account-check-identity").textContent =
    `${view.fingerprint.id || text.accountFingerprintNone} · ${view.providerLabel}`;
  setCheckError("");
  setCheckView("setup");
  renderCheckProxies(view.lastCheck?.proxyId || "");
  if (!dialog.open) dialog.showModal();
  refreshCheckProxies(view.lastCheck?.proxyId || "");
  renderAccounts();
}

async function startAccountCheck() {
  const context = accountCheckContext;
  if (!context || context.active) return;
  const selected = byId("account-check-proxy").value;
  const proxyId = selected || null;
  context.active = true;
  context.startedAt = Date.now();
  context.job = { state: "launching", proxyId };
  setCheckError("");
  setCheckView("running");
  renderCheckElapsed();
  startCheckTicker();
  renderAccounts();
  try {
    const data = await api(accountCheckPath(context.provider, context.key), {
      method: "POST",
      body: { proxyId },
    });
    if (accountCheckContext !== context) return;
    context.job = data?.job || { state: "launching", proxyId };
    startCheckPolling();
  } catch (error) {
    if (accountCheckContext !== context) return;
    context.active = false;
    stopCheckTicker();
    setCheckError(serverErrorText(error));
    setCheckView("setup");
    renderAccounts();
  }
}

function checkExitLabel(job, context) {
  if (job?.proxyName || job?.region) return formatExit(job, text.accountExitDirect);
  const proxy = checkProxies.find((item) => item?.id === context?.job?.proxyId);
  return proxy?.name || text.accountExitDirect;
}

function renderCheckResult(job) {
  const grade = String(job?.grade || "—");
  const node = byId("account-check-grade");
  node.className = `proxy-score account-check-grade ${gradeTone(grade)}`;
  node.textContent = grade;
  const time = formatTime(job?.finishedAt || job?.startedAt);
  byId("account-check-summary").textContent = text.accountCheckSummary
    .replace("{exit}", checkExitLabel(job, accountCheckContext))
    .replace("{time}", time);
  byId("account-check-verdict").textContent = text[`gradeMeaning${grade}`] || "";
  byId("account-check-grade-value").textContent = grade;
  byId("account-check-exit").textContent = checkExitLabel(job, accountCheckContext);
  byId("account-check-time").textContent = time;
  const lines = byId("account-check-lines");
  lines.textContent = "";
  for (const value of formatCheckSummary(job, {
    exposure: text.accountCheckExposure,
    clean: text.accountCheckNoExposure,
  })) {
    const item = document.createElement("li");
    item.dataset.tone = "note";
    item.textContent = value;
    lines.append(item);
  }
  setCheckView("result");
}

// Failure is NOT a bad verdict: no new verdict exists. The previous one is
// shown again verbatim, and the server (which writes no history on failure)
// is re-read so the table keeps that previous verdict.
function renderCheckFailed(job, previous) {
  const context = accountCheckContext;
  const exit = checkExitLabel(job, context);
  byId("account-check-failed-title").textContent = text.accountCheckFailedTitle;
  byId("account-check-failed-detail").textContent = text.accountCheckFailedDetail
    .replace("{reason}", checkReason(job))
    .replace("{exit}", exit);
  const lines = byId("account-check-failed-lines");
  lines.textContent = "";
  const head = document.createElement("li");
  head.dataset.tone = "warn";
  head.textContent = text.accountCheckFailedNoVerdict;
  lines.append(head);
  const keep = document.createElement("li");
  keep.dataset.tone = "note";
  keep.textContent = previous
    ? text.accountCheckFailedKeepPrevious
        .replace("{grade}", String(previous.grade || "—"))
        .replace("{time}", formatTime(previous.at))
        .replace("{exit}", formatExit(previous, text.accountExitDirect))
    : text.accountCheckFailedNoPrevious;
  lines.append(keep);
  const exitLine = document.createElement("li");
  exitLine.dataset.tone = "note";
  exitLine.textContent = text.accountCheckFailedExit.replace("{exit}", exit);
  lines.append(exitLine);
  setCheckView("failed");
}

async function finishAccountCheck(context, ok) {
  stopCheckPolling();
  stopCheckTicker();
  context.active = false;
  if (ok) renderCheckResult(context.job);
  else renderCheckFailed(context.job, context.lastCheck);
  // Re-read the list: on success it carries the new history, on failure it
  // still carries the previous verdict because the service wrote nothing.
  await loadAccountIdentities();
  renderAccounts();
  if (ok) toast(text.toastCheckDone.replace("{grade}", String(context.job?.grade || "—")));
}

async function pollAccountCheck() {
  accountCheckTimer = null;
  const context = accountCheckContext;
  if (!context || !context.active || !byId("account-check-dialog").open) return;
  try {
    const data = await api(accountCheckPath(context.provider, context.key));
    if (accountCheckContext !== context) return;
    if (data?.job) context.job = data.job;
  } catch (error) {
    if (accountCheckContext !== context) return;
    setCheckError(serverErrorText(error));
    startCheckPolling();
    return;
  }
  renderCheckElapsed();
  const state = context.job?.state || "";
  if (state === "done") {
    await finishAccountCheck(context, true);
    return;
  }
  if (state === "error" || state === "cancelled") {
    await finishAccountCheck(context, false);
    return;
  }
  startCheckPolling();
}

async function cancelAccountCheck() {
  const context = accountCheckContext;
  if (!context) return;
  try {
    const data = await api(`${accountCheckPath(context.provider, context.key)}/cancel`, {
      method: "POST",
    });
    if (accountCheckContext !== context) return;
    if (data?.job) context.job = data.job;
  } catch (error) {
    if (accountCheckContext === context) setCheckError(serverErrorText(error));
    return;
  }
  stopCheckPolling();
  stopCheckTicker();
  context.active = false;
  byId("account-check-dialog").close();
  toast(text.toastCheckCancelled);
  await loadAccountIdentities();
  renderAccounts();
}

function showCheckSetup() {
  stopCheckPolling();
  stopCheckTicker();
  if (accountCheckContext) accountCheckContext.active = false;
  setCheckError("");
  setCheckView("setup");
  byId("account-check-proxy").focus();
  renderAccounts();
}

function openDetailsFromCheck() {
  const context = accountCheckContext;
  if (!context) return;
  const account = accountIdentities.find(
    (item) => item?.provider === context.provider && item?.key === context.key,
  ) || context.account;
  byId("account-check-dialog").close();
  openAccountDetail(account);
}

function closeAccountCheck() {
  const dialog = byId("account-check-dialog");
  if (accountCheckContext?.active) {
    cancelAccountCheck();
    return;
  }
  if (dialog.open) dialog.close();
}

function cleanupAccountCheck() {
  stopCheckPolling();
  stopCheckTicker();
  accountCheckContext = null;
  setCheckError("");
  renderAccounts();
}

applyText();
renderGuide();
byId("tab-providers").addEventListener("click", () => selectTab("providers"));
byId("tab-proxies").addEventListener("click", () => selectTab("proxies"));
// The manual is static prose: switching to it must not refetch anything.
byId("tab-guide").addEventListener("click", () => selectTab("guide"));
// Reading progress for the top hairline. Decoration only: the value comes from
// the scroll position and is never persisted.
const progressLine = byId("progress-line");
const updateProgress = () => {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const ratio = max > 0 ? window.scrollY / max : 0;
  progressLine.style.transform = `scaleX(${Math.min(1, Math.max(0, ratio))})`;
};
window.addEventListener("scroll", updateProgress, { passive: true });
window.addEventListener("resize", updateProgress);
updateProgress();
// Searching re-renders on every keystroke; the list is a few dozen cards, so
// there is nothing to debounce. `search` covers the browser's own clear (x).
for (const event of ["input", "search"]) {
  byId("providers-search").addEventListener(event, (nativeEvent) => {
    providerQuery = nativeEvent.target.value;
    renderProviders(providerCatalog);
    revealProviderMatches();
  });
}
byId("providers-category").addEventListener("change", () => {
  providerCategory = byId("providers-category").value || "all";
  renderProviders(providerCatalog);
  revealProviderMatches();
});
byId("providers-refresh").addEventListener("click", refreshProviders);
byId("retry").addEventListener("click", () => location.reload());
byId("add-proxy").addEventListener("click", () => openProxyDialog());
byId("add-proxy-empty").addEventListener("click", () => openProxyDialog());
byId("proxies-test-all").addEventListener("click", testAllVisibleProxies);
byId("proxies-test-cancel").addEventListener("click", cancelBulkTests);
byId("proxies-bulk-open").addEventListener("click", openProxyBulkDialog);
byId("proxy-bulk-close").addEventListener("click", closeProxyBulkDialog);
byId("proxy-bulk-cancel").addEventListener("click", closeProxyBulkDialog);
byId("proxy-bulk-submit").addEventListener("click", submitProxyBulk);
byId("proxy-bulk-input").addEventListener("input", () => {
  setProxyBulkError("");
  updateProxyBulkSummary();
});
byId("proxy-bulk-type").addEventListener("change", updateProxyBulkSummary);
byId("proxy-bulk-prefix").addEventListener("input", updateProxyBulkSummary);
byId("proxy-bulk-dialog").addEventListener("close", () => {
  setProxyBulkError("");
});
byId("proxy-bulk-dialog").addEventListener("cancel", (event) => {
  if (proxyBulkBusy) event.preventDefault();
});
// Save is wired to a plain click, not to form submission. magpie hosts page
// plugins in <iframe sandbox="allow-scripts"> with no allow-forms, so the
// browser blocks form submission before a submit event can fire and a
// type="submit" button never reaches saveProxy(). The dialog must not depend on
// implicit submission either; keep the explicit click below as the real path.
byId("save-proxy").addEventListener("click", () => {
  saveProxy();
});
// Kept for a normal (non-sandboxed) browser, where pressing Enter in the form
// still submits. The button is type="button" now, so clicking it does not
// double-trigger this path, and saveProxy() guards re-entry via context.saving.
byId("proxy-form").addEventListener("submit", (event) => {
  event.preventDefault();
  saveProxy();
});
// In the sandboxed frame the browser never fires `submit`, so Enter in a text
// field would do nothing at all. Wire it explicitly; saveProxy() still runs
// validation first, so an incomplete form just focuses the bad field.
byId("proxy-form").addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
  event.preventDefault();
  saveProxy();
});
byId("test-proxy").addEventListener("click", testDialogProxy);
byId("proxy-cancel").addEventListener("click", closeProxyDialog);
byId("proxy-close").addEventListener("click", closeProxyDialog);
byId("proxy-dialog").addEventListener("close", cleanupProxyDialog);
byId("proxy-form").addEventListener("input", () => {
  if (!dialogContext) return;
  dialogContext.lastTest = null;
  if (dialogContext.testing) {
    cancelDialogTest();
    setDialogBusy(false);
  }
  clearTestResult();
  // A validation error names a field; leaving it up while the user edits that
  // field reads as if the new value were already wrong.
  setFormError("");
});
byId("proxy-clear-password").addEventListener("change", () => {
  const clear = byId("proxy-clear-password").checked;
  byId("proxy-password").disabled = clear;
  if (clear) byId("proxy-password").value = "";
  if (dialogContext) {
    dialogContext.lastTest = null;
    if (dialogContext.testing) {
      cancelDialogTest();
      setDialogBusy(false);
    }
  }
  clearTestResult();
});
byId("proxy-password").addEventListener("input", () => {
  if (byId("proxy-password").value) {
    byId("proxy-clear-password").checked = false;
    byId("proxy-password").disabled = false;
  }
});
byId("confirm-cancel").addEventListener("click", () => {
  confirmController.cancel();
  closeConfirmDialog();
});
byId("confirm-close").addEventListener("click", () => {
  confirmController.cancel();
  closeConfirmDialog();
});
byId("confirm-action").addEventListener("click", confirmDelete);
byId("confirm-dialog").addEventListener("close", cleanupConfirmDialog);
byId("confirm-dialog").addEventListener("cancel", (event) => {
  if (deleting) event.preventDefault();
});
window.addEventListener("pagehide", () => {
  bulkTestController?.abort();
  bulkTestController = null;
  bulkTestActive = false;
  for (const id of [...rowTests.keys()]) cancelRowTest(id);
  cancelDialogTest();
  cancelSignInProxyTests();
  stopEnvironmentPolling();
  stopSignInPolling();
  stopScorePolling();
  stopPluginScanPolling();
  stopCheckPolling();
  stopCheckTicker();
});
// The plugin-scan follow-up pauses while the page is hidden; resume it (same
// bounded budget) when the page comes back.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (pluginScanPoll && !pluginScanPoll.timer && !pluginScanPoll.inflight) schedulePluginScanPoll();
});
byId("filter-reset").addEventListener("click", resetProxyFilters);
byId("proxy-test-target").addEventListener("change", () => {
  selectedTestTarget = byId("proxy-test-target").value || "";
  renderTargetNote();
  renderProxies();
});
for (const event of ["input", "search"]) {
  byId("filter-search").addEventListener(event, (nativeEvent) => {
    proxyFilter.search = nativeEvent.target.value;
    renderProxies();
  });
}
byId("filter-status").addEventListener("change", () => {
  proxyFilter.status = byId("filter-status").value || "all";
  renderProxies();
});
byId("filter-usage").addEventListener("change", () => {
  proxyFilter.usage = byId("filter-usage").value || "all";
  renderProxies();
});
byId("proxy-sort").addEventListener("change", () => {
  proxySort = byId("proxy-sort").value || "default";
  renderProxies();
});
byId("filter-latency-min").addEventListener("input", () => {
  proxyFilter.minLatency = byId("filter-latency-min").value;
  renderProxies();
});
byId("filter-latency-max").addEventListener("input", () => {
  proxyFilter.maxLatency = byId("filter-latency-max").value;
  renderProxies();
});
byId("score-cancel").addEventListener("click", cancelScore);
byId("environment-prepare").addEventListener("click", prepareEnvironment);
byId("environment-cancel").addEventListener("click", cancelEnvironment);
byId("environment-retry").addEventListener("click", prepareEnvironment);
// The chosen method decides which fields are needed, so the field block is
// rebuilt on every change instead of only when the dialog opens.
byId("signin-method").addEventListener("change", () => {
  if (signInContext) renderSignInInputs(signInContext.card);
});
byId("signin-start").addEventListener("click", startSignIn);
byId("signin-submit-code").addEventListener("click", submitSignInCode);
byId("signin-code").addEventListener("keydown", (event) => {
  if (event.key === "Enter") submitSignInCode();
});
byId("signin-cancel").addEventListener("click", cancelSignIn);
byId("signin-close").addEventListener("click", closeSignInDialog);
byId("signin-close-footer").addEventListener("click", closeSignInDialog);
byId("report-close").addEventListener("click", closeReportDialog);
byId("report-cancel").addEventListener("click", closeReportDialog);
byId("report-copy-body").addEventListener("click", copyReportBody);
byId("report-open").addEventListener("click", openReportOnGitHub);
byId("report-note").addEventListener("input", scheduleReport);
byId("signin-dialog").addEventListener("close", cleanupSignInDialog);
// Escape closes the dialog natively; intercept so a running flow is cancelled
// first instead of being left invisible in the background.
byId("signin-dialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  closeSignInDialog();
});
// --- accounts tab / panel wiring ---
byId("tab-accounts").addEventListener("click", () => {
  selectTab("accounts");
  loadAccountIdentities();
});
byId("accounts-refresh").addEventListener("click", refreshAccounts);
byId("accounts-import").addEventListener("click", openImportPanel);
byId("accounts-import-confirm").addEventListener("click", runImport);
byId("accounts-import-cancel").addEventListener("click", closeImportPanel);
byId("account-search").addEventListener("input", () => {
  accountQuery = byId("account-search").value;
  renderAccounts();
});
byId("account-sort").addEventListener("change", () => {
  accountSort = byId("account-sort").value;
  renderAccounts();
});
byId("account-filter-all").addEventListener("click", () => setAccountFilter("all"));
byId("account-filter-signed-in").addEventListener("click", () => setAccountFilter("signedIn"));
byId("account-filter-signed-out").addEventListener("click", () => setAccountFilter("signedOut"));
byId("account-filter-hosting-paused").addEventListener("click", () => setAccountFilter("hostingPaused"));
byId("account-filter-expiring-soon").addEventListener("click", () => setAccountFilter("expiringSoon"));
byId("account-provider-more-toggle").addEventListener("click", () => {
  setAccountProviderPanel(!accountProviderPanelOpen);
});
// The catalog search narrows only the collapsed list. It never touches the
// account query, so the two searches cannot silently overwrite each other.
for (const event of ["input", "search"]) {
  byId("account-provider-search").addEventListener(event, (nativeEvent) => {
    accountProviderQuery = nativeEvent.target.value;
    renderAccountProviderOptions(accountProviderOptions(accountIdentities, providerCatalog, {
      unknownLabel: text.accountProviderUnknown,
    }));
  });
}
byId("account-filter-reset").addEventListener("click", resetAccountFilters);
// The catalog is a popover, not a <details>: the page is hosted in a sandboxed
// frame and the markup contract allows exactly one <details>. Both dismissals
// below mirror what a native disclosure would do.
document.addEventListener("click", (nativeEvent) => {
  if (!accountProviderPanelOpen) return;
  if (byId("account-provider-more-wrap").contains(nativeEvent.target)) return;
  setAccountProviderPanel(false);
});
document.addEventListener("keydown", (nativeEvent) => {
  if (nativeEvent.key !== "Escape" || !accountProviderPanelOpen) return;
  setAccountProviderPanel(false);
  byId("account-provider-more-toggle").focus();
});
byId("account-detail-close").addEventListener("click", closeAccountDetail);
byId("account-detail-dismiss").addEventListener("click", closeAccountDetail);
byId("account-detail-browser").addEventListener("click", toggleBrowserFromDetail);
byId("account-detail-check").addEventListener("click", openCheckFromDetail);
byId("account-detail-note-save").addEventListener("click", saveAccountNote);
byId("account-detail-exit-save").addEventListener("click", saveAccountExit);
byId("account-detail-dialog").addEventListener("close", cleanupAccountDetail);
byId("account-hosting-close").addEventListener("click", closeAccountHosting);
byId("account-hosting-dismiss").addEventListener("click", closeAccountHosting);
byId("account-hosting-dialog").addEventListener("close", cleanupAccountHosting);
byId("account-hosting-toggle").addEventListener("click", () => {
  // Read the button's own label back into the boolean, so the click can only
  // ever ask for the opposite of what the dialog is currently showing.
  const enabled = byId("account-hosting-toggle").textContent === text.accountHostingDisable;
  void setAccountHostingEnabled(!enabled);
});
byId("account-hosting-run").addEventListener("click", () => void runAccountHosting());
byId("account-hosting-cancel").addEventListener("click", () => void cancelAccountHosting());
byId("hosting-alert-open").addEventListener("click", () => {
  const paused = accountIdentities.filter((item) => item?.hosting?.state === "paused");
  selectTab("accounts");
  if (paused.length) openAccountHosting(paused[0]);
});
byId("hosting-alert-dismiss").addEventListener("click", () => {
  const paused = accountIdentities.filter((item) => item?.hosting?.state === "paused");
  hostingAlertDismissed = hostingAlertSignature(paused);
  renderHostingAlert();
});
byId("account-check-close").addEventListener("click", closeAccountCheck);
byId("account-check-dismiss").addEventListener("click", closeAccountCheck);
byId("account-check-start").addEventListener("click", startAccountCheck);
byId("account-check-again").addEventListener("click", startAccountCheck);
byId("account-check-retry").addEventListener("click", startAccountCheck);
byId("account-check-reexit").addEventListener("click", showCheckSetup);
byId("account-check-change-exit").addEventListener("click", showCheckSetup);
byId("account-check-cancel").addEventListener("click", cancelAccountCheck);
byId("account-check-details").addEventListener("click", openDetailsFromCheck);
byId("account-check-dialog").addEventListener("close", cleanupAccountCheck);
byId("account-check-dialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  closeAccountCheck();
});
// --- assets tab / panel wiring ---
byId("tab-assets").addEventListener("click", () => {
  selectTab("assets");
  loadAssets();
});
byId("asset-add").addEventListener("click", () => openAssetDialog());
byId("asset-add-empty").addEventListener("click", () => openAssetDialog());
byId("asset-search").addEventListener("input", () => {
  assetQuery = byId("asset-search").value;
  renderAssets();
});
byId("asset-filter").addEventListener("change", () => {
  assetFilterType = byId("asset-filter").value || "all";
  renderAssets();
});
byId("asset-save").addEventListener("click", saveAsset);
byId("asset-cancel").addEventListener("click", closeAssetDialog);
byId("asset-close").addEventListener("click", closeAssetDialog);
byId("asset-dialog").addEventListener("close", () => {
  assetDialogContext = null;
});
byId("asset-delete-confirm").addEventListener("click", confirmAssetDelete);
byId("asset-delete-cancel").addEventListener("click", closeAssetDeleteDialog);
byId("asset-delete-close").addEventListener("click", closeAssetDeleteDialog);
byId("asset-delete-dialog").addEventListener("close", () => {
  assetDeleteContext = null;
  setAssetDeleteError("");
});

load();
