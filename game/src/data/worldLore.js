/**
 * World lore, biome taxonomy, resources, lighthouses, NPCs, waystones, and upgrades.
 * English-first, i18n-ready single source of truth for HUD, Sea Chart, and Dialogue.
 */

export const GAME_TITLE = 'Aether Reach';
export const GAME_SUBTITLE = 'The Last Wayfinder';

export const BIOMES = Object.freeze({
  WATER: 0, SETTLEMENT: 1, COAST: 2, WOODS: 3, FEN: 4, CRAGS: 5,
});

export const BIOME_META = Object.freeze({
  [BIOMES.WATER]: { id: 'water', name: 'Aether Bay', subtitle: 'Open Archipelago Waters', mapColor: '#1b5d7a', accent: '#4cd3c2' },
  [BIOMES.SETTLEMENT]: { id: 'settlement', name: 'Solhaven Quay', subtitle: 'Last Harbor of the Wayfinders', mapColor: '#98b472', accent: '#f7c66a' },
  [BIOMES.COAST]: { id: 'coast', name: 'Shatterglass Coast', subtitle: 'Coral Shoals & Wrecked Hulls', mapColor: '#e4cf9f', accent: '#39d0c4' },
  [BIOMES.WOODS]: { id: 'woods', name: 'Whisperbough Woods', subtitle: 'Ancient Amber Canopy', mapColor: '#2d7253', accent: '#9ee07a' },
  [BIOMES.FEN]: { id: 'fen', name: 'Mireglow Fen', subtitle: 'Luminous Bog & Boardwalks', mapColor: '#485d56', accent: '#7bf2d6' },
  [BIOMES.CRAGS]: { id: 'crags', name: 'Windspire Crags', subtitle: 'Basalt Terraces & Sky Winds', mapColor: '#7b8793', accent: '#c9a6ff' },
});

export const SURFACES = Object.freeze({
  DEEP_WATER: 0, SHALLOW_WATER: 1, SAND: 2, GRASS: 3, ROAD: 4, BRIDGE: 5, MUD: 6, STONE: 7, DOCK: 8,
});

export const RESOURCES = Object.freeze({
  tideglass: { id: 'tideglass', name: 'Tideglass', biome: BIOMES.COAST, color: '#46e2d6', glow: '#9bfaf0', shape: 'diamond' },
  heartamber: { id: 'heartamber', name: 'Heartamber', biome: BIOMES.WOODS, color: '#f5b342', glow: '#ffe29a', shape: 'hex' },
  glowspore: { id: 'glowspore', name: 'Glowspore', biome: BIOMES.FEN, color: '#7bf2c3', glow: '#c9ffea', shape: 'circle' },
  skyshard: { id: 'skyshard', name: 'Skyshard', biome: BIOMES.CRAGS, color: '#c79dff', glow: '#ebd8ff', shape: 'triangle' },
});

export const RESOURCE_ORDER = Object.freeze(['tideglass', 'heartamber', 'glowspore', 'skyshard']);
export const SKIFF_REPAIR_COST = Object.freeze({ tideglass: 1, heartamber: 1 });

export const LIGHTHOUSE_SPECS = Object.freeze([
  {
    id: 'tidecall', name: 'Tidecall Spire', region: 'Shatterglass Coast', biome: BIOMES.COAST,
    tx: 118, ty: 84, cost: { tideglass: 3, heartamber: 3 },
    beamColor: '#56f0e2', beamCore: '#d9fffc',
    windEffect: 'Eastern sea currents awaken (+12% Skiff speed)',
    lore: 'Guides ships past the coral teeth of Shatterglass Coast.',
  },
  {
    id: 'heartwood', name: 'Heartwood Beacon', region: 'Whisperbough & Fen', biome: BIOMES.FEN,
    tx: 76, ty: 42, cost: { glowspore: 3, heartamber: 3 },
    beamColor: '#8df79f', beamCore: '#e8ffdf',
    windEffect: 'Fen mists part & central bay tailwinds rise (+12% Skiff speed)',
    lore: 'Rooted where ancient amber boughs meet the luminous bog.',
  },
  {
    id: 'skycrown', name: 'Skycrown Lighthouse', region: 'Windspire Crags', biome: BIOMES.CRAGS,
    tx: 32, ty: 24, cost: { skyshard: 3, tideglass: 3 },
    beamColor: '#d3b2ff', beamCore: '#f6ecff',
    windEffect: 'Highland gales align toward Solhaven (+12% Skiff speed)',
    lore: 'Crowned in basalt above the clouds, calling lost sails home.',
  },
]);

export const UPGRADE_SPECS = Object.freeze([
  { id: 'aetherSail', name: 'Aether Sail', description: '+22% Skiff sailing speed across open water', cost: { tideglass: 2, skyshard: 1 } },
  { id: 'mireBoots', name: 'Fenstrider Boots', description: 'Walk across Mireglow Fen mud at full speed', cost: { heartamber: 2, glowspore: 1 } },
]);

export const SHORTCUT_SPECS = Object.freeze([
  { id: 'northSpan', name: 'North Bay Timber Span', region: 'Heartwood — Crags', tx: 65, ty: 42, cost: { heartamber: 1 }, hint: 'Links Rootbridge Isle directly west toward Windspire Crags.' },
  { id: 'fenCauseway', name: 'Lantern Causeway', region: 'Coast — Mireglow Fen', tx: 112, ty: 71, cost: { glowspore: 1 }, hint: 'Raises lantern planks across the eastern channel to Mireglow Fen.' },
  { id: 'cragSteps', name: 'Gale Arch Stairs', region: 'Woods — Windspire Crags', tx: 36, ty: 60, cost: { skyshard: 1 }, hint: 'Clears the northern stone arch from Whisperbough Woods up to Windspire Crags.' },
]);

export const WAYSTONE_SPECS = Object.freeze([
  { id: 'ws_harbor', name: 'Waystone of First Tides', tx: 65, ty: 105, biome: BIOMES.SETTLEMENT, reward: { tideglass: 1 }, text: '"Three lights hold back the Pale Drift; one skiff keeps the sea whole."' },
  { id: 'ws_wreck', name: 'Halcyon Wreck Cairn', tx: 109, ty: 106, biome: BIOMES.COAST, reward: { tideglass: 1 }, text: 'The Halcyon missed Tidecall Spire by a cable length; her hold still glints with sea glass.' },
  { id: 'ws_reef', name: 'Wayfarer Reef Obelisk', tx: 72, ty: 68, biome: BIOMES.COAST, reward: { tideglass: 1, heartamber: 1 }, text: 'At the bay heart, all three lighthouse beams cross when the archipelago wakes.' },
  { id: 'ws_grove', name: 'Amber Hollow Stele', tx: 26, ty: 82, biome: BIOMES.WOODS, reward: { heartamber: 1 }, text: 'Old sap hardens into golden lenses that focus Aether light across leagues of fog.' },
  { id: 'ws_fen', name: 'Lantern Bog Marker', tx: 114, ty: 34, biome: BIOMES.FEN, reward: { glowspore: 1 }, text: 'Follow pale reeds and boardwalk pilings; Mireglow spores never burn out in rain.' },
  { id: 'ws_crags', name: 'Cloudwatch Pillar', tx: 23, ty: 34, biome: BIOMES.CRAGS, reward: { skyshard: 1 }, text: 'From this basalt rim you can trace every island, wind lane, and distant spire.' },
]);

export const NPC_SPECS = Object.freeze([
  {
    id: 'maren', name: 'Elder Maren', role: 'Harbor Keeper', tx: 70, ty: 96, shirtColor: '#c95c3e', cloakColor: '#2c4c6b',
    getDialogue(state) {
      const lit = state.litLighthouses.size;
      if (!state.skiffRepaired) return { line: 'The Pale Drift closes in, Wayfinder. Gather 1 Tideglass and 1 Heartamber along the quay to patch your Skiff.', tip: 'Click any glowing node or press [E] near it, then repair your Skiff at Solhaven Pier.' };
      if (lit === 0) return { line: 'Your Skiff floats true! Relight the 3 Ancient Lighthouses in any order — Tidecall Spire east is closest.', tip: 'Press [M] for the Sea Chart and click any lighthouse to set a golden Waypoint.' };
      if (lit === 1) return { line: 'One beam cuts the fog already! Feel the tailwinds rise across Aether Bay — two spires remain.', tip: 'Scoop floating Tide Drift crystals while sailing to keep your speed combo alive.' };
      if (lit === 2) return { line: 'Two beams answer Solhaven! Light the final tower and the Pale Drift will break for good.', tip: 'Ring any dock bell with [B] to summon your Skiff to shore.' };
      return { line: 'All three beams converge on Solhaven Quay! The sea lanes are open again, Last Wayfinder.', tip: 'Keep exploring Waystones, shortcuts, and optional upgrades at your leisure.' };
    },
  },
  {
    id: 'bram', name: 'Tinker Bram', role: 'Lensmith & Outfitter', tx: 77, ty: 94, shirtColor: '#d99a38', cloakColor: '#5c4132', offersUpgrades: true,
    getDialogue(state) {
      if (!state.skiffRepaired) return { line: 'Morning tide washed Tideglass onto the east jetty, and amber sap dropped west of the square. Grab one of each for your hull!', tip: 'Click directly on distant crystals to walk over and harvest automatically.' };
      if (state.litLighthouses.size >= 3) return { line: 'Look at those three beams sing! If you want extra speed for charting Waystones, my workbench stays open.', tip: 'Optional upgrades remain available below.' };
      if (state.upgrades.aetherSail && state.upgrades.mireBoots) return { line: 'Both your Aether Sail and Fenstrider Boots are tuned to perfection. Fair winds across the Reach!', tip: 'All optional upgrades equipped.' };
      return { line: 'Spare crystals? I can stitch an Aether Sail for swift crossings or Fenstrider Boots for the luminous bog.', tip: 'Optional upgrades below — none are required to complete the voyage.' };
    },
  },
  {
    id: 'veyra', name: 'Scout Veyra', role: 'Woods & Fen Pathwarden', tx: 35, ty: 66, shirtColor: '#4da37c', cloakColor: '#294238',
    getDialogue(state) {
      if (state.litLighthouses.size >= 3) return { line: 'Every forest trail and bog channel glows beneath the Great Convergence. Fine work, Wayfinder!', tip: 'Try opening Gale Arch Stairs just north to link Woods and Crags on foot.' };
      if (state.litLighthouses.has('heartwood')) return { line: 'Heartwood Beacon burns emerald over the canopy! Just north stands Gale Arch leading up to Windspire Crags.', tip: 'Bring 1 Skyshard to clear the Gale Arch shortcut.' };
      return { line: 'Sail from Whisper Cove Dock to Mireglow Jetty for Heartwood Beacon. It calls for 3 Heartamber and 3 Glowspore.', tip: 'Follow wooden boardwalks across the bog pools to stay swift.' };
    },
  },
  {
    id: 'olin', name: 'Archivist Olin', role: 'Highland Chronicler', tx: 46, ty: 41, shirtColor: '#8d79c9', cloakColor: '#363b52',
    getDialogue(state) {
      const ws = state.discoveredWaystones.size;
      if (state.litLighthouses.size >= 3) return { line: `The Convergence fulfills the old tablets! You have attuned ${ws}/6 Waystones across Aether Reach.`, tip: 'Open the Sea Chart [M] to reread every Waystone inscription you discovered.' };
      if (ws >= 6) return { line: 'All six Waystones attuned! You know Aether Reach better than my oldest charts.', tip: 'Skycrown Lighthouse waits atop the northwest basalt summit.' };
      if (state.litLighthouses.has('skycrown')) return { line: `Skycrown Lighthouse sings in the wind! (${ws}/6 Waystones logged — check the Sea Chart for any missing obelisks.)`, tip: 'Sail from Cragfoot Wharf to see the beams meet at Solhaven.' };
      return { line: `Climb the stone terraces northwest to Skycrown Lighthouse (3 Skyshard + 3 Tideglass). You have logged ${ws}/6 Waystones so far.`, tip: 'Seek purple Skyshard spires along each terrace.' };
    },
  },
]);

export const LANDMARK_SPECS = Object.freeze([
  { id: 'lm_solhaven', name: 'Solhaven Quay', tx: 72, ty: 97, biome: BIOMES.SETTLEMENT, major: true },
  { id: 'lm_sundial', name: 'Aether Sundial', tx: 72, ty: 101, biome: BIOMES.SETTLEMENT, major: false },
  { id: 'lm_coast', name: 'Shatterglass Coast', tx: 112, ty: 99, biome: BIOMES.COAST, major: true },
  { id: 'lm_wreck', name: 'Halcyon Wreck', tx: 106, ty: 109, biome: BIOMES.COAST, major: false },
  { id: 'lm_tidecall', name: 'Tidecall Spire', tx: 118, ty: 84, biome: BIOMES.COAST, major: true },
  { id: 'lm_reef', name: "Wayfarer's Reef", tx: 72, ty: 68, biome: BIOMES.COAST, major: false },
  { id: 'lm_woods', name: 'Whisperbough Woods', tx: 34, ty: 82, biome: BIOMES.WOODS, major: true },
  { id: 'lm_heartwood', name: 'Heartwood Beacon', tx: 76, ty: 42, biome: BIOMES.FEN, major: true },
  { id: 'lm_fen', name: 'Mireglow Fen', tx: 110, ty: 38, biome: BIOMES.FEN, major: true },
  { id: 'lm_crags', name: 'Windspire Crags', tx: 36, ty: 34, biome: BIOMES.CRAGS, major: true },
  { id: 'lm_skycrown', name: 'Skycrown Lighthouse', tx: 32, ty: 24, biome: BIOMES.CRAGS, major: true },
]);
