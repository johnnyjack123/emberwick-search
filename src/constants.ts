/**
 * Every name of the product and its runtime lives here, so renaming the product is a
 * search and replace in this one file (plus manifest, package.json and the docs).
 */

/** Product name of the runtime's maker, shown to users. */
export const PRODUCT_NAME = 'Emberwick';

/** Display name of the local AI runtime, as its manager app is called in the Start menu. */
export const RUNTIME_DISPLAY_NAME = `${PRODUCT_NAME} Runtime`;

/** Plugin id; must match `manifest.json`. */
export const PLUGIN_ID = 'emberwick-search';

/** Plugin name; must match `manifest.json`. */
export const PLUGIN_NAME = `${PRODUCT_NAME} Search`;

/**
 * Name this plugin gives in `runtime.hello`. Together with the folder of Obsidian.exe it
 * is the identity the runtime binds folder approvals to, so it must never change between
 * versions, or the user would be asked again.
 */
export const RUNTIME_CLIENT_NAME = `obsidian-${PLUGIN_ID}`;

/** JSON-RPC protocol version this plugin speaks. */
export const PROTOCOL_VERSION = 1;

/** Base name of the runtime's named pipe; a hash of the user's account follows after a dot. */
export const PIPE_BASE_NAME = `${PRODUCT_NAME}.Runtime`;

/** Prefix of every Windows named pipe path. */
export const PIPE_PREFIX = '\\\\.\\pipe\\';

/**
 * Link that starts the runtime. Its installer registers the scheme for the user. The
 * handler passes nothing after the colon to the runtime, and a second runtime exits
 * again while one is running, so opening the link is safe at any time.
 */
export const RUNTIME_START_URL = `${PRODUCT_NAME.toLowerCase()}-runtime:start`;

/** Where users get the runtime: it comes with the product's setup. */
export const RUNTIME_INSTALL_URL = 'https://github.com/johnnyjack123/emberwick';

/** Development override for the pipe name, honoured like the runtime's Rust client does. */
export const ENV_RUNTIME_PIPE = `${PRODUCT_NAME.toUpperCase()}_RUNTIME_PIPE`;

/** View type of the plugin's own sidebar view. */
export const SIDEBAR_VIEW_TYPE = `${PLUGIN_ID}-view`;

/** Prefix of every CSS class this plugin adds. */
export const CSS_PREFIX = 'ews';

/** Close the pipe after this long without requests, so the runtime can exit when idle. */
export const IDLE_CLOSE_MS = 5_000;

/** Wait this long for the pipe after opening the start link (the docs allow about 15 s). */
export const CONNECT_TIMEOUT_MS = 15_000;

/** Delay between attempts to open the pipe while the runtime starts. */
export const CONNECT_RETRY_MS = 40;

/** Wait for a search this long; the first one loads the model (about 1.5 s). */
export const SEARCH_TIMEOUT_MS = 30_000;

/** Wait for the user's consent this long; the runtime itself gives up after 2 minutes. */
export const CONSENT_TIMEOUT_MS = 130_000;

/** Wait for any other request this long. */
export const DEFAULT_CALL_TIMEOUT_MS = 10_000;

/** Debounce between keystrokes and the semantic search. */
export const QUERY_DEBOUNCE_MS = 300;

/** Poll the index state this often while it syncs and a panel shows it. */
export const SYNC_POLL_MS = 2_000;

/** Reuse a known runtime or vault state this long before asking again. */
export const STATUS_TTL_MS = 30_000;

/** Longest query the runtime accepts. */
export const MAX_QUERY_CHARS = 2_000;

/** Queries with fewer letters or digits than this are not sent. */
export const MIN_QUERY_CHARS = 3;
