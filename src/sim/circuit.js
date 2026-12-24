// Kestrel Ridge: a fictional 4+ km circuit.
// x is right and z is down on the map; lap direction is clockwise on that map.
// Each corner is a vertex of the course polygon with its own radius (metres).
export const KESTREL_RIDGE = {
  name: 'Kestrel Ridge',
  start: [120, 0],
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
  pit: { from: -470, laneFrom: -395, laneTo: 170, to: 255, offset: 20, wallOffset: 12.5, speed: 80 / 3.6 },
};
