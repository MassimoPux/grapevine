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

const NEEDS = {
  number: t => NUMBER.test(t),       // contains a number (digits, number words or ordinals)
  colour: t => COLOUR.test(t),       // contains a colour
  gendered: t => GENDERED.test(t),   // contains a person with a gender (he/she, man/woman, Mr/Mrs, king/queen…)
  time: t => TIME.test(t),           // contains a time or day
};

function meetsNeeds(objective, text) {
  return (objective.needs || []).every(n => NEEDS[n] ? NEEDS[n](text || '') : true);
}

module.exports = { NEEDS, meetsNeeds };
