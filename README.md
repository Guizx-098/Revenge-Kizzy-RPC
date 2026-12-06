# Kizzy RPC for Revenge — Custom RPC + Console RPC

Independent Revenge plugin implementation scoped to the two requested Kizzy 6.2 areas.

## Included
- Custom activity name, details, state, activity type, platform and application ID.
- Large/small image keys or URIs and hover text fields.
- Two clickable buttons and URL metadata.
- Start/end timestamps and party size.
- Multiple named profiles, save, delete, clear, JSON import/export via Android share sheet.
- Preview of the activity payload.
- Console catalog fetch, search by game/platform, game selection and activation.
- Local Rich Presence dispatch and cleanup when plugin stops.

## Safety / privacy
- Does not ask for, read, store, or transmit a Discord account token.
- Does not log in to Discord Gateway.
- Console catalog is requested from the public Kizzy API endpoint configured in `index.js`.

## Important runtime notes
- This is a JavaScript Revenge plugin. It cannot directly reproduce Kizzy's Android-only image gallery picker, native Android date/time picker, foreground service, or notification listener without a supported native bridge. Image fields accept Discord asset keys, URLs, and URI strings. Timestamps are entered as Unix milliseconds.
- Discord presence status (`online`, `idle`, `dnd`, `invisible`, `offline`) is retained as a config value, but a local activity update cannot force the account's actual presence status. The plugin does not claim otherwise.
- Console catalog availability depends on the Kizzy API and network/CORS behavior on the installed Revenge runtime.
- The local `LOCAL_ACTIVITY_UPDATE` event and Discord asset behavior are version-sensitive internal interfaces. The plugin checks for a compatible dispatcher and reports an error instead of pretending activation succeeded.
- The archive is a sideloadable plugin package layout. It has not been installed or exercised inside a live Revenge/Discord client in this environment.

## Install
In Revenge, use the plugin ZIP installation flow and select this ZIP. Enable the plugin in Settings > Revenge > Plugins. If it fails to load, copy the plugin's error from Debug Logs.

## Files
- `manifest.json` — current Revenge manifest format 1.
- `index.js` — plugin entry script.
