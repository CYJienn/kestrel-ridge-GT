// The circuits. All of them are made up, except Sepang and Marina Bay.
// x is right and z is down on the map. Each corner is a vertex of the course polygon with its own radius (metres).

/**
 * Lay a course on the map. It is written down in one way for all of them: the start line at 0,0, the first straight to the left
 * and the infield above it. `flip` mirrors it, so the lap runs the other way round, and `turn` rotates it (degrees).
 */
function lay({ flip = false, turn = 0, corners, sea, ...def }) {
  const a = (turn * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const at = (x, z) => { const u = flip ? -x : x; return [Math.round((u * c - z * s) * 1000) / 1000, Math.round((u * s + z * c) * 1000) / 1000]; };
  return { start: [0, 0], ...def, corners: corners.map(([x, z, r, name]) => { const [u, v] = at(x, z); return { x: u, z: v, r, name }; }), ...(sea && { sea: { ...sea, ...(sea.dir && { dir: at(...sea.dir) }) } }) };
}

/**
 * The shape of the land around the road, in metres. `near` is how bumpy it is behind the barriers, `hill` how high the hills are,
 * `far` the mountains on the horizon. `form` picks another kind of hill.
 */
export const LANDS = {
  forest: { near: 7, hill: 95, far: 330 }, coast: { near: 3, hill: 40, far: 170 }, desert: { near: 5, hill: 0, far: 0, form: 'mesa' }, alpine: { near: 9, hill: 170, far: 1050, form: 'peaks' },
  autumn: { near: 7, hill: 80, far: 260 }, tropic: { near: 4, hill: 60, far: 0 }, volcano: { near: 7, hill: 45, far: 120, form: 'cone' }, city: { near: 0.4, hill: 5, far: 150 },
  sepang: { near: 4, hill: 38, far: 190 }, plain: { near: 1.2, hill: 5, far: 25 }, moor: { near: 9, hill: 75, far: 240 }, marina: { near: 0.3, hill: 4, far: 30 },
};

/** Everything next to the main straight, in metres from the start line: where the straight begins and ends, and the pit lane on the driver's right. */
const LONG = { straight: [-455, 340], pit: { from: -470, laneFrom: -395, laneTo: 170, to: 255, offset: 20, wallOffset: 12.5, speed: 80 / 3.6, gap: 21 } };
const SHORT = { straight: [-395, 215], pit: { from: -400, laneFrom: -330, laneTo: 110, to: 190, offset: 20, wallOffset: 12.5, speed: 80 / 3.6, gap: 15.5 }, queue: [130, 9.5] };

// Kestrel Ridge: a fictional 4+ km circuit. The lap direction is clockwise on the map.
export const KESTREL_RIDGE = {
  id: 'kestrel', name: 'Kestrel Ridge', km: 4.2, len: 4195, par: 88.7, about: 'Wooded hills and 27 metres of climb', theme: 'forest', ...LONG,
  start: [120, 0], wide: [-480, 460],
  corners: [
    { x: -455, z: 0, r: 34, name: 'Anvil' },
    { x: -400, z: -205, r: 85, name: 'Anvil Exit' },
    { x: -545, z: -400, r: 95, name: 'Larkspur' },
    { x: -480, z: -600, r: 70, name: 'Summit' },
    { x: -250, z: -590, r: 90, name: 'The Drop' },
    { x: -165, z: -400, r: 75, name: 'Quarry' },
    { x: 40, z: -445, r: 80, name: 'Pinewood' },
    { x: 130, z: -655, r: 78, name: 'Crest' },
    { x: 440, z: -590, r: 210, name: 'Long Acre' },
    { x: 860, z: -390, r: 30, name: 'Hairpin' },
    { x: 560, z: -330, r: 60, name: 'Weir' },
    { x: 500, z: -165, r: 48, name: 'Chapel' },
    { x: 740, z: -190, r: 110, name: 'Mill' },
    { x: 860, z: 0, r: 55, name: 'Kestrel' },
  ],
  // [fraction of lap, height in metres]
  elevation: [
    [0.0, 0], [0.1, 0.5], [0.16, 6], [0.24, 17], [0.31, 27], [0.37, 25], [0.44, 11],
    [0.5, 9], [0.56, 16], [0.62, 19], [0.7, 12], [0.78, 5], [0.84, 7], [0.9, 3.5], [0.95, 0.8],
  ],
  halfWidth: 6.2,
  straightHalfWidth: 7.4,
  stands: [[448, 1, 50, 11, 9], [1960, 1, 50, 9, 7], [2790, 1, 64, 12, 9], [3560, 1, 56, 10, 8]], bridge: 2330, // metres from the start, side, length, rows, gap to the barrier
};

/** The other nine that are made up. `par` is the ideal dry lap in seconds, which also tells the room server what is possible, `km` the length, and `len` the same in metres. */
const more = [
  {
    id: 'saltmarsh', name: 'Saltmarsh Bay', km: 4.7, len: 4738, par: 84.0, about: 'Fast bends along the beach', theme: 'coast', ...LONG, turn: 20, sea: { dir: [0, 1], at: [62, 125], level: -1 }, halfWidth: 6.6, straightHalfWidth: 7.6,
    corners: [[-560, 10, 62, 'Lighthouse'], [-610, -270, 200, 'Dune'], [-470, -520, 108, 'Reed Bed'], [-560, -800, 120, 'Saltpan'], [-280, -930, 95, 'Causeway'], [60, -760, 170, 'Heron'], [340, -900, 130, 'Mudflat'], [640, -820, 105, 'Skiff'], [540, -520, 110, 'Estuary'], [800, -390, 110, 'Groyne'], [1040, -420, 75, 'Harbour Wall'], [990, 0, 68, 'Breakwater']],
    elevation: [[0, 2], [0.12, 2.5], [0.22, 7], [0.32, 10], [0.42, 8], [0.52, 12], [0.62, 9], [0.72, 5], [0.84, 7], [0.93, 3]],
  },
  {
    id: 'mesa', name: 'Red Mesa', km: 4.3, len: 4250, par: 90.1, about: 'Desert canyon with blind climbs', theme: 'desert', ...LONG, turn: -35, halfWidth: 6.2, straightHalfWidth: 7.4,
    corners: [[-430, 0, 40, 'Coyote'], [-350, -190, 62, 'Dry Wash'], [-570, -340, 72, 'Arroyo'], [-620, -570, 80, 'Hoodoo'], [-370, -700, 62, 'Rimrock'], [-280, -480, 58, 'Slot'], [-50, -420, 88, 'Sandstone'], [60, -630, 72, 'Mesa Top'], [350, -710, 115, 'Long Shadow'], [510, -510, 60, 'Rattler'], [370, -330, 52, 'Gulch'], [620, -240, 75, 'Cactus'], [830, -330, 70, 'Thunderhead'], [840, 0, 62, 'Homestead']],
    elevation: [[0, 0], [0.09, 1], [0.17, 9], [0.27, 24], [0.35, 33], [0.43, 24], [0.5, 20], [0.58, 34], [0.66, 30], [0.74, 15], [0.82, 9], [0.9, 7], [0.96, 1.5]],
  },
  {
    id: 'glacier', name: 'Glacier Pass', km: 4.9, len: 4941, par: 106.8, about: 'Hairpins up a snowy mountain', theme: 'alpine', ...LONG, flip: true, turn: 10, halfWidth: 6, straightHalfWidth: 7.2,
    corners: [[-400, 0, 46, 'Chalet'], [-500, -250, 80, 'Tunnel'], [-130, -290, 27, 'First Zig'], [-520, -440, 27, 'Second Zig'], [-130, -520, 27, 'Third Zig'], [-520, -690, 48, 'Icefall'], [-330, -870, 85, 'Summit Hut'], [20, -830, 115, 'Ridge'], [150, -560, 75, 'Avalanche'], [430, -520, 72, 'Moraine'], [540, -760, 78, 'Cable Car'], [830, -690, 95, 'Meltwater'], [780, -350, 150, 'Valley'], [840, 0, 60, 'Village']],
    elevation: [[0, 0], [0.08, 1], [0.15, 9], [0.24, 24], [0.33, 39], [0.42, 53], [0.49, 60], [0.56, 55], [0.63, 42], [0.71, 34], [0.79, 24], [0.87, 10], [0.94, 2]],
  },
  {
    id: 'maple', name: 'Maple Hollow', km: 3.7, len: 3742, par: 72.3, about: 'Flowing curves through autumn woods', theme: 'autumn', ...LONG, turn: 60, halfWidth: 6.4, straightHalfWidth: 7.4,
    corners: [[-420, 0, 82, 'Woodpile'], [-530, -220, 100, 'Acorn'], [-360, -420, 90, 'Leaf Fall'], [-500, -620, 82, 'Sugar Shack'], [-220, -730, 105, 'Amber'], [0, -560, 90, 'Hollow'], [-50, -340, 62, 'Millpond'], [200, -270, 78, 'Stone Bridge'], [390, -450, 88, 'Russet'], [640, -420, 88, 'Orchard'], [780, -200, 80, 'Barn'], [720, 0, 62, 'Lantern']],
    elevation: [[0, 0], [0.1, 3], [0.2, 11], [0.3, 7], [0.4, 14], [0.5, 19], [0.58, 11], [0.66, 6], [0.75, 13], [0.85, 9], [0.94, 1.5]],
  },
  {
    id: 'palma', name: 'Tanjung Palma', km: 4.6, len: 4596, par: 102.8, about: 'Tight and twisty on a tropical island', theme: 'tropic', ...LONG, flip: true, turn: -20, sea: { at: [85, 170], level: -0.5 }, halfWidth: 6.1, straightHalfWidth: 7.4,
    corners: [[-370, 0, 38, 'Jetty'], [-330, -170, 50, 'Coconut'], [-540, -240, 52, 'Lagoon'], [-620, -450, 66, 'Mangrove'], [-420, -590, 66, 'Sampan'], [-450, -800, 54, 'Reef'], [-160, -850, 62, 'Monsoon'], [-90, -630, 48, 'Kelong'], [130, -580, 56, 'Hibiscus'], [180, -800, 58, 'Hornbill'], [450, -830, 90, 'Surf'], [650, -620, 76, 'Turtle Bay'], [440, -440, 58, 'Rambutan'], [570, -250, 56, 'Kampung'], [840, -310, 62, 'Lighthouse'], [830, 0, 66, 'Palm Row']],
    elevation: [[0, 3], [0.1, 3], [0.2, 8], [0.3, 13], [0.4, 9], [0.5, 15], [0.6, 11], [0.7, 6], [0.8, 10], [0.9, 5], [0.96, 3]],
  },
  {
    id: 'cinder', name: 'Cinder Cone', km: 3.6, len: 3646, par: 86.8, about: 'Short and busy on black lava', theme: 'volcano', ...SHORT, turn: 45, cone: [-900, -1500], halfWidth: 6, straightHalfWidth: 7.2,
    corners: [[-330, 0, 34, 'Vent'], [-400, -190, 55, 'Ash'], [-240, -320, 44, 'Pumice'], [-430, -460, 48, 'Lava Tube'], [-330, -650, 58, 'Caldera'], [-90, -570, 42, 'Magma'], [-10, -350, 46, 'Basalt'], [190, -400, 50, 'Fissure'], [200, -620, 44, 'Sulfur'], [420, -660, 62, 'Obsidian'], [520, -460, 40, 'Geyser'], [400, -290, 44, 'Tremor'], [650, -200, 52, 'Ember'], [640, 0, 46, 'Crater']],
    elevation: [[0, 0], [0.1, 3], [0.2, 11], [0.3, 21], [0.4, 29], [0.5, 22], [0.6, 14], [0.68, 20], [0.76, 24], [0.84, 13], [0.92, 4]],
  },
  {
    id: 'harbour', name: 'Harbour City', km: 4.1, len: 4091, par: 106.3, about: 'Walls on both sides and square corners', theme: 'city', ...SHORT, turn: -12, sea: { dir: [0, 1], at: [62, 70], level: -0.8 }, halfWidth: 6.3, straightHalfWidth: 7.2,
    corners: [[-320, 0, 24, 'Customs'], [-310, -190, 24, 'Tram Stop'], [-520, -200, 24, 'Market'], [-530, -450, 30, 'Library'], [-270, -460, 22, 'Theatre'], [-260, -670, 26, 'Cathedral'], [90, -680, 26, 'Arcade'], [100, -470, 22, 'Post Office'], [310, -470, 24, 'Embassy'], [330, -700, 28, 'Grand Hotel'], [640, -690, 34, 'Boulevard'], [690, -400, 70, 'Ferry'], [540, -200, 40, 'Warehouse'], [690, -150, 40, 'Crane'], [680, 0, 26, 'Dock Gate']],
    elevation: [[0, 2], [0.15, 2.5], [0.3, 6], [0.45, 9], [0.6, 7], [0.75, 4], [0.9, 2.2]], bar: 9, run: 3.5, street: true, thirst: 1.1,
  },
  {
    id: 'lowfield', name: 'Lowfield', km: 5.1, len: 5087, par: 82.5, about: 'Flat out between the wind turbines', theme: 'plain', ...LONG, turn: 80, halfWidth: 7.1, straightHalfWidth: 7.8,
    corners: [[-760, 0, 95, 'Windmill'], [-890, -440, 330, 'Barley'], [-640, -780, 125, 'Haystack'], [-190, -790, 58, 'Ditch In'], [-90, -890, 58, 'Ditch Out'], [420, -910, 260, 'Tulip'], [880, -720, 130, 'Silo'], [760, -420, 125, 'Tractor'], [1120, -260, 110, 'Dyke'], [1080, 0, 78, 'Farm Gate']],
    elevation: [[0, 0], [0.2, 1.5], [0.4, 3], [0.6, 2], [0.8, 3.5], [0.92, 1]],
  },
  {
    id: 'highmoor', name: 'Highmoor', km: 4.8, len: 4763, par: 89.5, about: 'Blind crests over open moorland', theme: 'moor', ...LONG, flip: true, turn: -50, halfWidth: 6.3, straightHalfWidth: 7.4,
    corners: [[-450, 0, 105, 'Curlew'], [-610, -230, 125, 'Heather'], [-430, -450, 100, 'Cairn'], [-650, -660, 105, 'Tor'], [-460, -900, 95, 'Bracken'], [-110, -840, 150, 'Standing Stones'], [70, -610, 88, 'Peat'], [350, -690, 110, 'Skyline'], [460, -920, 80, 'Shepherd'], [760, -850, 92, 'Grouse'], [770, -550, 135, 'Beck'], [590, -340, 84, 'Drystone'], [860, -230, 84, 'Lodge'], [850, 0, 62, 'Moor Gate']],
    elevation: [[0, 0], [0.08, 2], [0.15, 13], [0.21, 7], [0.28, 20], [0.35, 13], [0.42, 27], [0.5, 19], [0.57, 29], [0.64, 17], [0.72, 23], [0.8, 11], [0.87, 15], [0.94, 2]],
  },
];

/**
 * Sepang International Circuit in Malaysia. The course follows measured points of the real road
 * (bacinger/f1-circuits, MIT, see public/licenses.txt), so its corners and straights are where they are in reality.
 * Heights, scenery and the pit lane are only made to look like it. The start line is further back than the real one, because
 * 24 cars and the pit entry of this game have to fit on the straight.
 */
const SEPANG = {
  id: 'sepang', name: 'Sepang International Circuit', km: 5.5, len: 5503, par: 124.0, about: 'The real one: two long straights and 15 corners', theme: 'sepang', fest: true, run: 14, straight: [-318, 515], start: [80, -81],
  pit: { from: -300, laneFrom: -240, laneTo: 190, to: 268, offset: 20, wallOffset: 12.5, speed: 80 / 3.6, gap: 14 }, queue: [112, 8.4], stands: [...[4395, 4503, 4611, 4719, 4827, 4935].map((s) => [s, 1, 98, 14, 7]), [652, 1, 76, 12, 31, { lift: 7.6, text: 'SEPANG', full: 0.1 }]], more: true,
  venue: { accent: 0x0b6b43, seats: [0x0f7a49, 0xe6e8e0], sign: { text: 'Sepang International Circuit', bg: '#f4f4ef', ink: '#0b5c3a', flag: 'my' } }, halfWidth: 7.6, straightHalfWidth: 8.6,
  corners: [[-506, -34], [-520, -35], [-532, -41], [-541, -50], [-546, -63], [-546, -77], [-541, -91], [-530, -102], [-514, -107], [-495, -103], [-461, -91], [-450, -93], [-440, -102], [-437, -114], [-440, -129], [-450, -145], [-474, -174], [-483, -191], [-490, -212], [-493, -233], [-493, -256], [-487, -314], [-478, -341], [-464, -369], [-449, -387], [-427, -407], [-404, -423], [-380, -432], [-242, -476], [-139, -517], [-71, -547], [-26, -567], [-11, -573], [0, -573], [10, -566], [14, -554], [33, -447], [45, -392], [61, -326], [73, -300], [86, -282], [110, -263], [132, -251], [155, -245], [177, -244], [203, -248], [229, -258], [247, -272], [283, -310], [301, -321], [329, -330], [352, -331], [376, -328], [395, -320], [411, -307], [613, -77], [614, -66], [610, -53], [575, 24], [565, 31], [553, 34], [369, 45], [196, 65], [101, 81], [92, 88], [89, 100], [97, 114], [165, 151], [179, 166], [190, 188], [195, 211], [194, 244], [190, 271], [184, 298], [168, 332], [143, 367], [130, 376], [118, 378], [103, 375], [92, 368], [-119, 194], [-134, 188], [-153, 187], [-174, 192], [-251, 232], [-271, 238], [-296, 242], [-317, 241], [-357, 234], [-384, 223], [-402, 209], [-426, 178], [-434, 154], [-435, 140], [-425, 124], [-404, 115], [433, -39], [445, -49], [454, -69], [449, -86], [434, -102], [409, -106]].map(([x, z]) => ({ x, z, r: 400 })),
  elevation: [[0, 0], [0.09, 0], [0.13, -3.5], [0.18, -2.5], [0.24, 4], [0.29, 8], [0.35, 3.5], [0.42, 2], [0.5, -1], [0.56, 0], [0.6, 7], [0.65, 9.5], [0.71, 5], [0.77, 7], [0.82, 3.5], [0.9, 2], [0.96, 0.5]],
};

/**
 * Marina Bay Street Circuit in Singapore, with the layout used since 2023. Its course follows measured points as well (the same source).
 * Always raced at night, as the real one is. `sea` is the bay and the river mouth, as a polygon.
 */
const MARINA_BAY = {
  id: 'marina', name: 'Marina Bay Street Circuit', km: 4.9, len: 4894, par: 118.9, about: 'The real one: Singapore at night, between the walls', theme: 'marina', fest: true, night: true, street: true, bar: 10, run: 5, straight: [-230, 258], start: [683, -137],
  pit: { from: -222, laneFrom: -176, laneTo: 186, to: 250, offset: 19, wallOffset: 12, speed: 80 / 3.6, gap: 13 }, queue: [112, 8], halfWidth: 6.2, straightHalfWidth: 7.4,
  corners: [[714, 109], [652, -408], [649, -422], [642, -431], [630, -436], [606, -434], [586, -439], [563, -451], [553, -459], [548, -467], [542, -474], [531, -487], [521, -489], [511, -488], [498, -475], [489, -454], [484, -400], [484, -376], [487, -357], [492, -342], [501, -323], [533, -235], [543, -181], [546, -141], [543, -124], [534, -107], [519, -96], [500, -87], [486, -85], [122, -106], [93, -112], [51, -128], [-207, -277], [-216, -282], [-231, -289], [-240, -286], [-249, -273], [-297, -191], [-333, -120], [-343, -101], [-355, -110], [-447, -207], [-469, -222], [-487, -233], [-507, -229], [-513, -224], [-527, -211], [-543, -182], [-631, -25], [-699, 97], [-716, 126], [-715, 141], [-712, 159], [-706, 171], [-689, 186], [-668, 201], [-650, 212], [-630, 219], [-619, 223], [-616, 230], [-622, 242], [-624, 253], [-625, 266], [-617, 295], [-608, 307], [-595, 320], [-573, 341], [-529, 376], [-519, 385], [-511, 404], [-499, 421], [-487, 435], [-483, 437], [-473, 437], [-464, 436], [-457, 431], [-454, 426], [-451, 421], [-401, 166], [-377, 39], [-367, -2], [-349, -58], [-343, -64], [-333, -71], [-320, -73], [-310, -72], [-302, -66], [-259, -29], [-158, 60], [-133, 73], [-108, 79], [-74, 83], [212, 99], [313, 104], [333, 105], [353, 106], [356, 112], [356, 123], [357, 142], [364, 161], [372, 170], [383, 177], [401, 181], [538, 196], [628, 201], [647, 202], [656, 201], [662, 198], [669, 189], [704, 135], [711, 123]].map(([x, z]) => ({ x, z, r: 400 })),
  elevation: [[0, 0], [0.12, 0], [0.25, 1], [0.38, 1.5], [0.5, 0.5], [0.555, 3], [0.6, 1.5], [0.64, 2.6], [0.7, 1], [0.8, 0], [0.9, 0]],
  gate: 1060, fireworks: [[60, 430, 0, 620], [640, -640, 0.3, 330], [60, 430, 0, 620]], venue: { decks: 2, cut: 96, shift: 4, tower: -128, roof: 'frame', accent: 0xd8202c, seats: [0xe0a81c, 0x2360b5], sign: { text: 'Singapore', bg: '#d8202c', ink: '#ffffff', flag: 'sg' } }, bridge: 1240, more: true,
  stands: [[318, -1, 44, 11, 9], [560, -1, 84, 13, 7], [1010, 1, 90, 13, 7], [2290, 1, 104, 15, 7], [3830, -1, 100, 16, 7], [3940, -1, 100, 16, 7], [4050, -1, 100, 16, 7]],
  sea: { level: -2.6, at: [0, 7], area: [[-372, 115], [-235, 150], [40, 158], [330, 158], [395, 240], [640, 262], [790, 236], [1000, 320], [1000, 430], [640, 372], [420, 392], [268, 420], [205, 462], [118, 520], [112, 700], [60, 900], [-120, 980], [-300, 900], [-390, 700], [-372, 425], [-395, 330], [-470, 330], [-560, 312], [-592, 280], [-560, 236], [-480, 214], [-395, 214]] },
};

export const CIRCUITS = [KESTREL_RIDGE, ...more.map(lay), SEPANG, MARINA_BAY];
export const circuitById = (id) => CIRCUITS.find((c) => c.id === id) ?? KESTREL_RIDGE;
