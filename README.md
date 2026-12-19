# Through The Grapevine

An online Telephone-style social deduction game. A message is passed player to player. Each player sees it briefly and rewrites it from memory. One secret **Mole** steers it towards a hidden objective. Afterwards everyone studies the chain of messages and votes on who the Mole was.

Built with Node, Express and Socket.io. It's designed for phones.

## Run locally

```
npm install
npm start        # http://localhost:3000
npm test         # plays a full game against bots and checks message privacy
```

## Deploy on Render

New → Web Service → connect this repo. `render.yaml` sets the build and start commands (`npm install` and `npm start`). Players join with the 4-digit lobby code or an invite link.

## How a round works

1. **Transmission.** The order is random and the Mole can be in any position. When it's your turn, you press **I'm ready**. The button only arms after 1.5 seconds, so a tap carried over from the waiting mini-game can't trigger it. Then the message shows for `viewSec` seconds and locks. Your writing timer (`turnSec`) only starts once it locks, and you can't type before then.
   - **The Mole** keeps the message on screen for their whole turn and picks one of 3 objectives. Their turn takes exactly as long as everyone else's.
   - **Timeouts:** if the writing timer runs out, whatever the player had typed is passed on as it is. Only an empty box, or missing the ready button, passes on the incoming message with half of its words replaced by `[static]`.
   - Waiting players never see whose turn it is or how long anyone takes.
2. **Discussion.** The full chain is revealed, with word-level changes highlighted, and there's a chat.
3. **Voting.** Votes are secret and simultaneous. You can't vote for yourself, and you can skip if the host allows it.
4. **Judging.** The Mole and their objective are revealed. The host always judges whether the objective was achieved, even when the host was the Mole.
5. **Results.**

## Scoring

| | |
|---|---|
| Innocent votes for the Mole | +2 |
| Innocent votes for an innocent | −1 |
| Innocent skips | 0 |
| `preservePct`% of the original details survive (default 75%) | +1 to every innocent |
| Mole achieves their objective | +3 |
| Mole isn't caught (caught = more than half of the innocent players voted for them) | +2 |

By default there is one round per player, and the Mole rotates so everyone gets a turn.

## Writing messages — `data/messages.json`

```json
{
  "id": "mystery-01",
  "category": "mystery",
  "difficulty": "medium",
  "text": "At 7:45 on Thursday evening, a man in a green jacket entered...",
  "details": [["7:45", "seven forty-five"], ["green"], ["jacket", "coat"]]
}
```

- `category` is anything you like. Each category gets its own toggle in the lobby.
- Each entry in `details` is one detail, listed as all the spellings you'll accept. The first spelling is the label shown in results. A detail survives if **any** of its spellings appears in the final message.
- The messages in the file now are placeholders. Replace them with your own.

## Writing objectives — `data/objectives.json`

Every objective is shared by all messages. The Mole is offered 3 that fit their **incoming** message (which may already differ from the original).

- `text`: what the Mole sees.
- `skipIf` (optional): words meaning it's probably already done, so it isn't offered. They match at the start of a word, so `burn` also catches "burnt". End an entry with a space to match the whole word only (`"am "`).
- `needs` (optional): what the message must contain for the objective to make sense. One or more of `number`, `colour`, `gendered` (he/she, man/woman, Mr/Mrs, king/queen…) `time` (a time or day), `name` (a person's name) or `multiSentence`. These are defined in `lib/needs.js`. Name detection uses a list of known names plus capitalised words mid-sentence, so add new names to `KNOWN_NAMES` and new place names to `NOT_NAMES` there.

- `hardOnly` (optional): only offered when the lobby difficulty is set to **hard**. All the introduce and outcome objectives use it.

If fewer than 3 objectives fit perfectly, the game tops up with ones that meet `needs` but might already be done.

## Testing alone

The host can add **debug bots** in the lobby. Normally bots play themselves: they press ready, make small random mistakes and vote at random.

Turn on **Debug mode** in the lobby to control every bot yourself instead. A "Playing as" bar appears at the top, with a chip for you and each bot. Tap a chip to see that player's screen and act as them. Chips marked • still need to act. Switch to anyone at any time. **Follow turn** (on by default) jumps to whoever's turn it is during transmission. Switching by hand turns it off, and tapping it again turns it back on. For judging, it switches back to you. Timers still run, so you may want to lengthen them in the lobby while testing.
