// Tree species for the anime tree engine (paintTree2). Each is just numbers: crown envelope, trunk, bark, leaf ramp.
// Tree units: canvas 720 x 1280, trunk base at (337, 1066). Keep the crown inside x 10..710 and above y 60.
import {Species, STUDY} from './paintTree2';

export const SPECIES: Record<string, Species> = {
  // the study tree (tree_1): round dome, grey-lavender bark, summer green
  oak: STUDY,
  // tall oval, fresh yellow-green, brown bark
  linden: {id: 'linden', cy: 520, rx: 238, ryT: 345, ryB: 270, taper: 0.16, fork: 870, tw: 0.85, bark: 'brown', leaf: 'lime', ls: 0.95},
  // narrow column (poplar / cypress-like), dark green
  poplar: {id: 'poplar', cy: 500, rx: 132, ryT: 410, ryB: 340, rz: 120, taper: 0.06, rag: 0.7, fork: 930, tw: 0.7, leader: -0.25, limbs: 1, bark: 'grey', leaf: 'deep', ls: 0.85, bunches: 3},
  // wide, low, spreading crown on a short thick trunk
  spread: {id: 'spread', cx: 350, cy: 640, rx: 330, ryT: 178, ryB: 150, rz: 200, taper: 0.6, fork: 862, tw: 1.25, bark: 'grey', leaf: 'green', accent: ['olive', 0.18]},
  // slender white birch, small light leaves, a few yellowing clumps
  birch: {id: 'birch', cy: 480, rx: 200, ryT: 340, ryB: 285, taper: 0.22, rag: 1.3, fork: 880, tw: 0.5, bark: 'birch', leaf: 'lime', accent: ['gold', 0.16], ls: 0.78, bunches: 5},
  // conifer: pointed, drooping tiers of needle sprays, dark red-brown bark
  pine: {id: 'pine', cy: 560, rx: 205, ryT: 460, ryB: 400, rz: 170, shape: 'cone', tiers: 8, rag: 0.8, fork: 985, tw: 0.75, leader: -0.95, limbs: 0, bark: 'dark', leaf: 'pine', needle: true, bunches: 0, open: false},
  // soft cone (young fir / broadleaf cone), no tiers
  fir: {id: 'fir', cy: 545, rx: 232, ryT: 440, ryB: 345, rz: 180, shape: 'cone', rag: 1.1, fork: 935, tw: 0.75, leader: -0.7, limbs: 1, bark: 'brown', leaf: 'deep', bunches: 3, open: false},
  // autumn: orange-brown crown, some clumps still olive
  autumn: {id: 'autumn', cy: 560, rx: 285, ryT: 280, ryB: 250, fork: 860, bark: 'brown', leaf: 'autumn', accent: ['olive', 0.28]},
  // faded, drying tree: dusty brown-olive, thinner crown
  faded: {id: 'faded', cy: 575, rx: 262, ryT: 262, ryB: 238, rag: 1.25, fork: 868, tw: 0.9, bark: 'brown', leaf: 'faded', accent: ['olive', 0.35], dens: 0.72, bunches: 5},
  // green with yellow flowering / sun-bleached clumps
  gold: {id: 'gold', cy: 520, rx: 250, ryT: 330, ryB: 265, taper: 0.2, fork: 870, tw: 0.85, bark: 'grey', leaf: 'green', accent: ['gold', 0.32]},
  // leaning tree with a curved trunk, crown pushed to one side
  lean: {id: 'lean', cy: 470, rx: 245, ryT: 215, ryB: 200, taper: 0.35, rag: 1.2, fork: 820, lean: 72, curve: -32, tw: 0.78, bark: 'grey', leaf: 'green', bunches: 5},
  // dense blue-green round crown
  teal: {id: 'teal', cy: 560, rx: 278, ryT: 285, ryB: 245, fork: 862, bark: 'grey', leaf: 'teal'},
  // small red-orange maple
  rust: {id: 'rust', cy: 600, rx: 245, ryT: 245, ryB: 215, fork: 880, tw: 0.8, bark: 'brown', leaf: 'rust', accent: ['autumn', 0.4], bunches: 6},
  // the ancient hero tree: thick gnarled trunk, wide layered crown set a little left of the trunk (an overhanging
  // surface roots are added by the scene)
  hero: {id: 'hero', cx: 337, cy: 560, rx: 322, ryT: 300, ryB: 240, rz: 260, taper: 0.4, rag: 1.15, fork: 830, curve: -10, tw: 1.4, girth: 2.7, leader: 0.4, limbs: 4, bark: 'brown', leaf: 'green', accent: ['olive', 0.22], dens: 1.35, bunches: 13, open: true},
  // shrubs: stems from the ground, no trunk
  shrub: {id: 'shrub', cy: 952, rx: 250, ryT: 125, ryB: 108, rz: 150, rag: 1.4, fork: 1066, tw: 0.4, stems: 5, bark: 'brown', leaf: 'green', accent: ['olive', 0.25], ls: 0.85, bunches: 0, open: false},
  shrubDry: {id: 'shrubDry', cy: 975, rx: 190, ryT: 95, ryB: 86, rz: 120, rag: 1.5, fork: 1066, tw: 0.35, stems: 4, bark: 'brown', leaf: 'olive', accent: ['faded', 0.3], ls: 0.8, bunches: 0, open: false},
};
export const SPECIES_IDS = Object.keys(SPECIES);
