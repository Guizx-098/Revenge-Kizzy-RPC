(function (exports, React, metro, common, plugin, storage) {
  'use strict';

  const logger = console;
  let cleanupFunction;

  function makeUnscoped() {
    const finders = {
      filters: { withProps: (...props) => props },
      lookupModule: props => metro.findByProps(...(Array.isArray(props) ? props : [props]))
    };
    return { modules: { finders } };
  }

  function makeJsonStorage() {
    return {
      get cache() { return plugin.storage; },
      set: patch => Object.assign(plugin.storage, patch)
    };
  }

  /* Kizzy RPC for Revenge — independent implementation of Custom RPC + Console RPC.
   * No Discord account token, Gateway login, or credential collection is used.
   */
  const DEFAULT_APP_ID = "1054951789318909972";
  const GAMES_ENDPOINT = "https://kizzy-api.cjjdxhdjd.workers.dev/games";
  const TYPES = [
    { label: "Jogando", value: 0 },
    { label: "Transmitindo", value: 1 },
    { label: "Ouvindo", value: 2 },
    { label: "Assistindo", value: 3 },
    { label: "Competindo", value: 5 },
  ];
  const STATUSES = ["online", "idle", "dnd", "invisible", "offline"];
  const PLATFORMS = ["Android", "Desktop", "Embedded", "iOS", "PS4", "PS5", "Samsung", "Xbox"];
  const blankConfig = () => ({
    name: "", details: "", state: "", type: 0, status: "online", platform: "Desktop",
    largeImg: "", smallImg: "", largeText: "", smallText: "",
    button1: "", button1link: "", button2: "", button2link: "",
    timestampsStart: 0, timestampsStop: 0, partyCurrentSize: 0, partyMaxSize: 0,
    applicationId: DEFAULT_APP_ID,
  });
  const defaults = {
    enabled: false,
    activeProfile: "default",
    profiles: { default: blankConfig() },
    games: [],
    gamesLoaded: false,
    gamesError: "",
    importText: "",
  };

  function cleanConfig(input) {
    const src = input && typeof input === "object" ? input : {};
    const base = blankConfig();
    const out = { ...base };
    for (const key of Object.keys(base)) {
      if (src[key] !== undefined && src[key] !== null) out[key] = src[key];
    }
    out.type = Number(out.type);
    out.timestampsStart = Number(out.timestampsStart) || 0;
    out.timestampsStop = Number(out.timestampsStop) || 0;
    out.partyCurrentSize = Math.max(0, Number(out.partyCurrentSize) || 0);
    out.partyMaxSize = Math.max(0, Number(out.partyMaxSize) || 0);
    out.applicationId = String(out.applicationId || DEFAULT_APP_ID).trim();
    for (const k of ["name", "details", "state", "platform", "largeImg", "smallImg", "largeText", "smallText", "button1", "button1link", "button2", "button2link", "status"]) out[k] = String(out[k] ?? "");
    return out;
  }
  function normalizeGame(item, platform) {
    if (!item || typeof item !== "object") return null;
    const title = item.game_title || item.title || item.name || item.label;
    if (!title) return null;
    return {
      title: String(title),
      platform: String(item.platform || platform || "Console"),
      large_image: String(item.large_image || item.largeImg || item.largeImage || item.image || ""),
      small_image: String(item.small_image || item.smallImg || item.smallImage || ""),
    };
  }
  async function resolveAssetKeys(unscoped, applicationId, assets) {
    const keys = [assets?.large_image, assets?.small_image];
    if (!keys.some(Boolean)) return assets;
    try {
      const finder = unscoped?.modules?.finders;
      const filters = finder?.filters;
      if (!finder?.lookupModule || !filters?.withProps) return assets;
      const found = finder.lookupModule(filters.withProps("getAssetIds", "fetchAssetIds"));
      const mod = Array.isArray(found) ? found[0] : found;
      const manager = mod?.default?.getAssetIds ? mod.default : mod;
      if (typeof manager?.getAssetIds !== "function") return assets;
      let ids = manager.getAssetIds(applicationId, keys);
      if ((!Array.isArray(ids) || !ids.some(Boolean)) && typeof manager.fetchAssetIds === "function") {
        ids = await manager.fetchAssetIds(applicationId, keys);
      }
      if (Array.isArray(ids)) {
        return {
          ...assets,
          ...(keys[0] ? { large_image: ids[0] || keys[0] } : {}),
          ...(keys[1] ? { small_image: ids[1] || keys[1] } : {}),
        };
      }
    } catch (_) { /* Keep caller-provided asset keys if resolver is unavailable. */ }
    return assets;
  }
  function asArray(json) {
    if (Array.isArray(json)) return json;
    if (Array.isArray(json?.games)) return json.games;
    if (Array.isArray(json?.data)) return json.data;
    if (Array.isArray(json?.results)) return json.results;
    return [];
  }


  function startPlugin() {
    for (const [key, value] of Object.entries(defaults)) {
      if (plugin.storage[key] === undefined) plugin.storage[key] = value;
    }
    const jsonStorage = makeJsonStorage();
    const unscoped = makeUnscoped();
    const cleanup = fn => { cleanupFunction = fn; };
    const store = jsonStorage;
    const state = store.cache || defaults;
      const modules = unscoped?.modules?.finders;
      const filters = unscoped?.modules?.finders?.filters;
      let dispatcher;
      try {
        if (modules?.lookupModule && filters?.withProps) {
          const found = modules.lookupModule(filters.withProps("dispatch", "subscribe"));
          const candidate = Array.isArray(found) ? found[0] : found;
          dispatcher = candidate?.default?.dispatch ? candidate.default : candidate;
        }
      } catch (e) { logger?.warn?.("Could not resolve Discord Flux dispatcher", e); }

      const dispatchPresence = async (raw) => {
        if (!dispatcher || typeof dispatcher.dispatch !== "function") {
          throw new Error("Flux dispatcher do Discord não foi encontrado nesta versão.");
        }
        if (!raw) {
          dispatcher.dispatch({ type: "LOCAL_ACTIVITY_UPDATE", activity: null, pid: 1608, socketId: "KizzyRPC@Revenge" });
          return;
        }
        const c = cleanConfig(raw);
        const activity = {
          name: c.name || "Custom RPC",
          application_id: c.applicationId || DEFAULT_APP_ID,
          type: TYPES.some(t => t.value === c.type) ? c.type : 0,
          flags: 0,
          details: c.details || undefined,
          state: c.state || undefined,
          assets: {},
          timestamps: {},
          party: c.partyMaxSize > 0 ? { size: [c.partyCurrentSize, c.partyMaxSize] } : undefined,
        };
        if (c.largeImg) activity.assets.large_image = c.largeImg;
        if (c.smallImg) activity.assets.small_image = c.smallImg;
        if (c.largeText) activity.assets.large_text = c.largeText;
        if (c.smallText) activity.assets.small_text = c.smallText;
        if (c.timestampsStart > 0) activity.timestamps.start = c.timestampsStart;
        if (c.timestampsStop > 0) activity.timestamps.end = c.timestampsStop;
        if (!Object.keys(activity.assets).length) delete activity.assets;
        else activity.assets = await resolveAssetKeys(unscoped, activity.application_id, activity.assets);
        if (!Object.keys(activity.timestamps).length) delete activity.timestamps;
        if (c.button1 || c.button2) {
          const buttons = [];
          if (c.button1 && c.button1link) buttons.push({ label: c.button1, url: c.button1link });
          if (c.button2 && c.button2link) buttons.push({ label: c.button2, url: c.button2link });
          if (buttons.length) {
            activity.buttons = buttons.map(x => x.label);
            activity.metadata = { button_urls: buttons.map(x => x.url) };
          }
        }
        dispatcher.dispatch({ type: "LOCAL_ACTIVITY_UPDATE", activity, pid: 1608, socketId: "KizzyRPC@Revenge" });
      };

      const current = () => {
        const s = store.cache || state;
        const key = s.activeProfile || "default";
        return cleanConfig(s.profiles?.[key] || blankConfig());
      };
      if (state.enabled) dispatchPresence(current()).catch(e => logger?.error?.("Initial presence failed", e));
      cleanup(() => {
        try { dispatcher?.dispatch?.({ type: "LOCAL_ACTIVITY_UPDATE", activity: null, pid: 1608, socketId: "KizzyRPC@Revenge" }); }
        catch (e) { logger?.warn?.("Presence cleanup failed", e); }
      });
      logger?.log?.("Kizzy RPC loaded — Custom RPC + Console RPC only");

      // Public helpers are kept on the plugin's storage for the settings screen.
      store.set({ ...state, profiles: state.profiles || defaults.profiles });
      store.__kizzyDispatch = dispatchPresence;
      store.__kizzyLoadGames = async () => {
        const response = await fetch(GAMES_ENDPOINT);
        if (!response.ok) throw new Error(`Catálogo respondeu HTTP ${response.status}`);
        const providers = await response.json();
        const records = [];
        for (const provider of asArray(providers)) {
          const link = provider?.link || provider?.url;
          const platform = provider?.title || provider?.label || "Console";
          if (link && typeof link === "string") {
            try {
              const res = await fetch(link);
              if (!res.ok) continue;
              const list = asArray(await res.json());
              for (const row of list) {
                const game = normalizeGame(row, platform);
                if (game) records.push(game);
              }
            } catch (e) { logger?.warn?.(`Catalog source failed: ${platform}`, e); }
          } else {
            const game = normalizeGame(provider, platform);
            if (game) records.push(game);
          }
        }
        const unique = [...new Map(records.map(g => [`${g.platform}:${g.title}`, g])).values()];
        store.set({ ...(store.cache || defaults), games: unique, gamesLoaded: true, gamesError: "" });
        return unique;
      };

  }


  function SettingsComponent({ api }) {

      const React = api.unscoped.react.React;
      const RN = api.unscoped.react.ReactNative;
      const h = React.createElement;
      const settings = api.jsonStorage.use() || defaults;
      const [tab, setTab] = React.useState("custom");
      const [search, setSearch] = React.useState("");
      const [profileName, setProfileName] = React.useState("");
      const [importText, setImportText] = React.useState("");
      const [busy, setBusy] = React.useState(false);
      const key = settings.activeProfile || "default";
      const cfg = cleanConfig(settings.profiles?.[key] || blankConfig());
      const setAll = patch => api.jsonStorage.set({ ...settings, ...patch });
      const setConfig = patch => setAll({ profiles: { ...(settings.profiles || {}), [key]: { ...cfg, ...patch } } });
      const field = (label, value, onChange, opts = {}) => h(RN.View, { style: { marginBottom: 10 } },
        h(RN.Text, { style: { color: "#c9c9d2", marginBottom: 5, fontSize: 13 } }, label),
        h(RN.TextInput, { value: String(value ?? ""), onChangeText: onChange, placeholder: opts.placeholder || label, placeholderTextColor: "#777784", multiline: !!opts.multiline, keyboardType: opts.keyboardType || "default", style: { color: "#fff", backgroundColor: "#252530", borderRadius: 9, padding: 11, minHeight: opts.multiline ? 74 : 42, textAlignVertical: opts.multiline ? "top" : "center" } })
      );
      const button = (label, onPress, primary = false) => h(RN.Pressable, { onPress, style: { padding: 12, borderRadius: 9, backgroundColor: primary ? "#5865F2" : "#30303c", marginVertical: 4, alignItems: "center" } }, h(RN.Text, { style: { color: "white", fontWeight: "600" } }, label));
      const section = (label, children) => h(RN.View, { style: { marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: "#1d1d27" } }, h(RN.Text, { style: { color: "#fff", fontWeight: "700", fontSize: 16, marginBottom: 10 } }, label), children);
      const optionsField = (label, value, values, onChange) => h(RN.View, { style: { marginBottom: 12 } },
        h(RN.Text, { style: { color: "#c9c9d2", marginBottom: 6 } }, label),
        h(RN.View, { style: { flexDirection: "row", flexWrap: "wrap", gap: 6 } }, ...values.map(v => h(RN.Pressable, { key: String(v.value ?? v), onPress: () => onChange(v.value ?? v), style: { paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, backgroundColor: (v.value ?? v) === value ? "#5865F2" : "#30303c" } }, h(RN.Text, { style: { color: "white", fontSize: 12 } }, v.label ?? String(v)))))
      );
      const profileKeys = Object.keys(settings.profiles || { default: blankConfig() });
      const filteredGames = (settings.games || []).filter(g => `${g.title} ${g.platform}`.toLowerCase().includes(search.toLowerCase())).slice(0, 100);
      const activate = async config => {
        try {
          const s = api.jsonStorage.cache || settings;
          api.jsonStorage.set({ ...s, enabled: true });
          const dispatcherFinder = api.unscoped.modules?.finders;
          const filters = api.unscoped.modules?.finders?.filters;
          const found = dispatcherFinder?.lookupModule?.(filters?.withProps?.("dispatch", "subscribe"));
          const mod = Array.isArray(found) ? found[0] : found;
          const dispatcher = mod?.default?.dispatch ? mod.default : mod;
          if (!dispatcher?.dispatch) throw new Error("Dispatcher indisponível; recarregue o Discord e tente novamente.");
          const c = cleanConfig(config);
          const activity = { name: c.name || "Console RPC", application_id: c.applicationId || DEFAULT_APP_ID, type: c.type, flags: 0, details: c.details || undefined, state: c.state || undefined };
          if (c.largeImg || c.smallImg || c.largeText || c.smallText) {
            activity.assets = Object.fromEntries([["large_image",c.largeImg],["small_image",c.smallImg],["large_text",c.largeText],["small_text",c.smallText]].filter(([,v])=>v));
            activity.assets = await resolveAssetKeys(api.unscoped, activity.application_id, activity.assets);
          }
          if (c.timestampsStart || c.timestampsStop) activity.timestamps = Object.fromEntries([["start",c.timestampsStart],["end",c.timestampsStop]].filter(([,v])=>Number(v)>0));
          if (c.partyMaxSize) activity.party = { size: [c.partyCurrentSize, c.partyMaxSize] };
          const buttons = [[c.button1,c.button1link],[c.button2,c.button2link]].filter(([a,b])=>a&&b);
          if (buttons.length) { activity.buttons = buttons.map(x=>x[0]); activity.metadata = { button_urls: buttons.map(x=>x[1]) }; }
          dispatcher.dispatch({ type: "LOCAL_ACTIVITY_UPDATE", activity, pid: 1608, socketId: "KizzyRPC@Revenge" });
        } catch (e) { RN.Alert?.alert?.("Kizzy RPC", String(e?.message || e)); }
      };
      const chooseGame = game => {
        const next = cleanConfig({ ...blankConfig(), name: game.platform, details: game.title, type: 0, status: "dnd", platform: game.platform, largeImg: game.large_image, smallImg: game.small_image, timestampsStart: Date.now(), applicationId: DEFAULT_APP_ID });
        const profiles = { ...(settings.profiles || {}), [key]: next };
        api.jsonStorage.set({ ...settings, profiles, enabled: true });
        activate(next);
      };
      const customContent = h(RN.View, null,
        section("Perfil", h(RN.View, null,
          h(RN.View, { style: { flexDirection: "row", flexWrap: "wrap", gap: 6 } }, ...profileKeys.map(k => button(k, () => setAll({ activeProfile: k }), k === key))),
          field("Nome do novo perfil", profileName, setProfileName),
          button("Salvar como novo perfil", () => { const n = profileName.trim(); if (!n) return; setAll({ profiles: { ...settings.profiles, [n]: cfg }, activeProfile: n }); setProfileName(""); }),
          button("Excluir perfil atual", () => { if (key === "default") return RN.Alert?.alert?.("Perfil padrão", "O perfil padrão não pode ser excluído."); const p = { ...settings.profiles }; delete p[key]; setAll({ profiles: p, activeProfile: "default" }); })
        )),
        section("Atividade", h(RN.View, null,
          field("Nome da atividade", cfg.name, v => setConfig({ name: v })),
          field("Detalhes", cfg.details, v => setConfig({ details: v })),
          field("Estado", cfg.state, v => setConfig({ state: v })),
          optionsField("Tipo", cfg.type, TYPES, v => setConfig({ type: v })),
          optionsField("Plataforma", cfg.platform, PLATFORMS, v => setConfig({ platform: v })),
          optionsField("Status de presença (metadado local)", cfg.status, STATUSES, v => setConfig({ status: v })),
          field("Application ID do Discord", cfg.applicationId, v => setConfig({ applicationId: v }))
        )),
        section("Imagens e textos ao passar o mouse", h(RN.View, null,
          field("Imagem grande (URL, asset key ou URI)", cfg.largeImg, v => setConfig({ largeImg: v })),
          field("Texto da imagem grande", cfg.largeText, v => setConfig({ largeText: v })),
          field("Imagem pequena (URL, asset key ou URI)", cfg.smallImg, v => setConfig({ smallImg: v })),
          field("Texto da imagem pequena", cfg.smallText, v => setConfig({ smallText: v }))
        )),
        section("Botões", h(RN.View, null,
          field("Texto do botão 1", cfg.button1, v => setConfig({ button1: v })),
          field("URL do botão 1", cfg.button1link, v => setConfig({ button1link: v })),
          field("Texto do botão 2", cfg.button2, v => setConfig({ button2: v })),
          field("URL do botão 2", cfg.button2link, v => setConfig({ button2link: v }))
        )),
        section("Tempo e tamanho da festa", h(RN.View, null,
          field("Timestamp inicial (ms Unix; vazio = desativado)", cfg.timestampsStart || "", v => setConfig({ timestampsStart: Number(v) || 0 }), { keyboardType: "numeric" }),
          field("Timestamp final (ms Unix; vazio = desativado)", cfg.timestampsStop || "", v => setConfig({ timestampsStop: Number(v) || 0 }), { keyboardType: "numeric" }),
          field("Pessoas atuais", cfg.partyCurrentSize, v => setConfig({ partyCurrentSize: Number(v) || 0 }), { keyboardType: "numeric" }),
          field("Tamanho máximo", cfg.partyMaxSize, v => setConfig({ partyMaxSize: Number(v) || 0 }), { keyboardType: "numeric" })
        )),
        section("Ações", h(RN.View, null,
          button("Ativar RPC", () => activate(cfg), true),
          button("Desativar RPC", () => { setAll({ enabled: false }); try { const f=api.unscoped.modules.finders, q=api.unscoped.modules.finders.filters, m=f.lookupModule(q.withProps("dispatch","subscribe")), d=Array.isArray(m)?m[0]:m; (d?.default||d)?.dispatch?.({type:"LOCAL_ACTIVITY_UPDATE",activity:null,pid:1608,socketId:"KizzyRPC@Revenge"}); } catch {} }),
          button("Pré-visualizar dados JSON", () => RN.Alert?.alert?.("Prévia da atividade", JSON.stringify({ name: cfg.name, details: cfg.details, state: cfg.state, type: cfg.type, assets: { large_image: cfg.largeImg, small_image: cfg.smallImg }, buttons: [cfg.button1,cfg.button2].filter(Boolean) }, null, 2))),
          button("Limpar todos os campos", () => setAll({ profiles: { ...settings.profiles, [key]: blankConfig() } })),
          button("Exportar configuração (compartilhar)", async () => { try { await RN.Share.share({ message: JSON.stringify(cfg, null, 2), title: "Kizzy RPC config" }); } catch(e) { RN.Alert?.alert?.("Exportação", String(e)); } }),
          field("Importar configuração JSON (cole aqui)", importText, setImportText, { multiline: true }),
          button("Importar JSON", () => { try { const parsed = JSON.parse(importText); const imported = cleanConfig(parsed); setAll({ profiles: { ...settings.profiles, [key]: imported } }); setImportText(""); } catch(e) { RN.Alert?.alert?.("JSON inválido", String(e?.message || e)); } }),
          button("Salvar configuração", () => setAll({ profiles: { ...settings.profiles, [key]: cfg } }), true)
        ))
      );
      const consoleContent = h(RN.View, null,
        section("Console RPC", h(RN.View, null,
          h(RN.Text, { style: { color: "#c9c9d2", marginBottom: 8 } }, "Catálogo de consoles do Kizzy. Escolha um jogo para preencher e ativar a atividade."),
          field("Buscar jogo ou plataforma", search, setSearch),
          button(busy ? "Carregando catálogo…" : "Carregar / atualizar catálogo", async () => {
            if (busy) return;
            setBusy(true);
            try {
              const response = await fetch(GAMES_ENDPOINT);
              if (!response.ok) throw new Error(`HTTP ${response.status}`);
              const providers = await response.json();
              const games = [];
              for (const provider of asArray(providers)) {
                const link = provider?.link || provider?.url;
                const platform = provider?.title || provider?.label || "Console";
                if (link) {
                  const res = await fetch(link);
                  if (!res.ok) continue;
                  for (const row of asArray(await res.json())) { const g = normalizeGame(row, platform); if (g) games.push(g); }
                } else { const g = normalizeGame(provider, platform); if (g) games.push(g); }
              }
              const unique = [...new Map(games.map(g=>[`${g.platform}:${g.title}`,g])).values()];
              setAll({ games: unique, gamesLoaded: true, gamesError: "" });
              RN.Alert?.alert?.("Console RPC", `${unique.length} jogos carregados.`);
            } catch(e) { setAll({ gamesError: String(e?.message || e) }); RN.Alert?.alert?.("Falha ao carregar catálogo", String(e?.message || e)); }
            finally { setBusy(false); }
          }, true),
          settings.gamesError ? h(RN.Text, { style: { color: "#ff7777", marginVertical: 8 } }, settings.gamesError) : null,
          h(RN.Text, { style: { color: "#c9c9d2", marginVertical: 8 } }, `${filteredGames.length} resultados exibidos de ${(settings.games || []).length} jogos`),
          ...filteredGames.map((game, i) => h(RN.Pressable, { key: `${game.platform}:${game.title}:${i}`, onPress: () => chooseGame(game), style: { padding: 12, borderRadius: 9, marginVertical: 3, backgroundColor: "#252530" } },
            h(RN.Text, { style: { color: "white", fontWeight: "600" } }, game.title),
            h(RN.Text, { style: { color: "#aaa", marginTop: 3, fontSize: 12 } }, game.platform)
          )),
          (settings.games || []).length === 0 ? h(RN.Text, { style: { color: "#aaa", padding: 10 } }, "Toque em Carregar catálogo para buscar os jogos.") : null
        ))
      );
      return h(RN.ScrollView, { style: { flex: 1, backgroundColor: "#111118" }, contentContainerStyle: { padding: 14, paddingBottom: 40 } },
        h(RN.Text, { style: { color: "white", fontSize: 22, fontWeight: "800", marginBottom: 4 } }, "Kizzy RPC"),
        h(RN.Text, { style: { color: "#aaa", marginBottom: 14 } }, "Custom RPC + Console RPC • Revenge"),
        h(RN.View, { style: { flexDirection: "row", gap: 8, marginBottom: 10 } },
          button("Custom RPC", () => setTab("custom"), tab === "custom"),
          button("Console RPC", () => setTab("console"), tab === "console")
        ),
        tab === "custom" ? customContent : consoleContent
      );

  }

  const settings = () => {
    const api = {
      unscoped: {
        ...makeUnscoped(),
        react: { React, ReactNative: common.ReactNative }
      },
      jsonStorage: {
        use: () => storage.useProxy(plugin.storage),
        set: patch => Object.assign(plugin.storage, patch),
        get cache() { return plugin.storage; }
      }
    };
    return React.createElement(SettingsComponent, { api });
  };

  var index = {
    onLoad: startPlugin,
    onUnload: () => {
      try { cleanupFunction?.(); } catch (error) { logger.warn(error); }
      cleanupFunction = undefined;
    }
  };

  exports.default = index;
  exports.settings = settings;

  Object.defineProperty(exports, '__esModule', { value: true });

  return exports;

})({}, vendetta.metro.common.React, vendetta.metro, vendetta.metro.common, vendetta.plugin, vendetta.storage);
