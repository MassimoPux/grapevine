// "Needs" checks: an objective is only offered if the Mole's incoming message has what it needs.
const re = words => new RegExp(`\\b(${words.join('|')})\\b`, 'i');

const NUMBER = re(['\\d+', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty', 'forty', 'fifty',
  'sixty', 'seventy', 'eighty', 'ninety', 'hundred', 'thousand', 'dozen', 'second', 'third', 'fourth', 'fifth', 'sixth',
  'seventh', 'eighth', 'ninth', 'tenth']);
const COLOUR = re(['red', 'blue', 'green', 'yellow', 'purple', 'pink', 'orange', 'black', 'white', 'grey', 'gray', 'brown',
  'silver', 'gold', 'golden', 'copper', 'crimson', 'scarlet', 'violet', 'navy', 'beige', 'turquoise']);
const GENDERED = re(['he', 'she', 'his', 'her', 'him', 'hers', 'man', 'men', 'woman', 'women', 'boy', 'boys', 'girl', 'girls',
  'lady', 'guy', 'uncle', 'aunt', 'grandmother', 'grandma', 'nan', 'nana', 'grandad', 'grandpa', 'mr', 'mrs', 'ms', 'sir',
  'king', 'queen', 'prince', 'princess', 'lord', 'fisherman', 'witch', 'wizard', 'husband', 'wife', 'father', 'mother', 'son', 'daughter']);
const TIME = re(['\\d{1,2}:\\d{2}', '\\d{1,2}\\s?(am|pm)', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday',
  'sunday', 'morning', 'afternoon', 'evening', 'night', 'midnight', 'midday', 'noon', 'dawn', 'dusk', 'tonight', "o'clock"]);

// Names: any known name, or a capitalised word mid-sentence that isn't a day, month or known place.
// Add names you use at the start of sentences to KNOWN_NAMES, and place names to NOT_NAMES.
const KNOWN_NAMES = ['gary', 'sarah', 'patel', 'orla', 'doris', 'bernard', 'clive', 'pauline', 'tom', 'priya', 'dave', 'emma',
  'lee', 'jake', 'jack', 'jess', 'aldric', 'morwen', 'fen', 'finn', 'fenna', 'hale', 'kevin'];
const NOT_NAMES = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'january', 'february',
  'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'i', 'mr', 'mrs', 'ms',
  'sir', 'riverside', 'hotel', 'brighton', 'golden', 'anchor', 'detective', 'uncle']);
const KNOWN_RE = re(KNOWN_NAMES);
function hasName(t) {
  if (KNOWN_RE.test(t)) return true;
  const words = t.split(/\s+/);
  for (let i = 1; i < words.length; i++) {
    if (/[.!?]$/.test(words[i - 1])) continue;              // sentence start, capital doesn't mean a name
    const w = words[i].replace(/[^A-Za-z]/g, '');
    if (/^[A-Z][a-z]+$/.test(w) && !NOT_NAMES.has(w.toLowerCase())) return true;
  }
  return false;
}

const NEEDS = {
  number: t => NUMBER.test(t),       // contains a number (digits, number words or ordinals)
  colour: t => COLOUR.test(t),       // contains a colour
  gendered: t => GENDERED.test(t),   // contains a person with a gender (he/she, man/woman, Mr/Mrs, king/queen…)
  time: t => TIME.test(t),           // contains a time or day
  name: t => hasName(t),             // contains a person's name
  multiSentence: t => (t.match(/[.!?](\s|$)/g) || []).length >= 2, // more than one sentence
};

function meetsNeeds(objective, text) {
  return (objective.needs || []).every(n => NEEDS[n] ? NEEDS[n](text || '') : true);
}

module.exports = { NEEDS, meetsNeeds };
