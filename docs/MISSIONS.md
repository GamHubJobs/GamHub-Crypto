# Writing missions

A mission is plain data. Built-in ones are in `src/content/w01.js` to `w10.js`, `ch2a.js` and `ch2b.js` (second chapters), and `extra.js`. Administrators can edit them, or add new ones, as JSON in **Admin > Missions**. Saving checks the mission, and publishing makes it live within about 20 seconds.

## Outline

```json
{
  "id": "w1-20", "world": 1, "level": 20, "stage": "practice",
  "title": "Size a first purchase", "desc": "Keep one trade small.",
  "difficulty": 2, "minutes": 4,
  "skills": ["risk"], "objectives": ["Limit one position to a share of the account"],
  "requires": ["w1-09"],
  "params": { "cap": { "lo": 5, "hi": 15, "step": 5 } },
  "derive": { "usd": "10000 * cap / 100" },
  "recap": "Decide the most you will risk before you choose the coin.",
  "steps": [
    { "k": "brief", "t": "One limit", "body": ["Your plan allows **{{cap}}%** in one asset."] },
    { "k": "num", "q": "How many dollars is that on a $10,000 account?", "ans": "usd", "unit": "$",
      "why": "{{cap}}% of $10,000 is {{$usd}}.", "hint": "Multiply by the percentage and divide by 100." }
  ]
}
```

- `params` are drawn again for each attempt, so numbers cannot be memorised. `derive` calculates from them.
- `{{name}}` inserts a value, `{{$name}}` formats it as money, and `{{a * 2}}` calculates.
- Formulas allow arithmetic, comparisons, `&&`, `||`, `min max abs sqrt floor ceil pow log round if`. Nothing else runs.
- `stage` sets the XP: `intro concept guided practice review applied special boss capstone`.
- `skills` must be ids from `SKILLS` in `src/content/worlds.js`.

## Step types

| `k` | Learner does | Main fields |
|---|---|---|
| `brief` | Reads | `t`, `body` |
| `choice` | Picks an answer with a consequence | `q`, `opts` [{`p` 0 to 1, `t`, `why`, `set`}]; with `multi`: [{`ok`, `t`, `why`}] |
| `num` | Enters a number | `q`, `ans`, `tol` (share) or `abs`, `unit`, `why` |
| `order` | Puts items in order | `items` in the right order |
| `sort` | Sorts into groups | `buckets`, `items` [{`t`, `b`, `why`}] |
| `write` | Writes a reflection (not scored) | `q`, `min` |
| `market` | Trades in a scenario | `scn`, `allow`, `goals`, `fail`, `until`, `acct`, `demo` |
| `chart` | Reads a chart | `scn`, `ind`, `asks` |
| `alloc` | Builds a portfolio | `assets`, `goals`, `run` |
| `tune` | Sets sliders until rules are met | `sliders`, `out`, `goals` |
| `strat` | Builds and tests a rule-based strategy | `goals`, `hist` or `scn`, `maxRuns` |
| `send` | Sends a simulated transfer | `to`, `nets`, `fees` |
| `sign` | Approves or rejects wallet requests | `reqs` |
| `seed` | Handles a recovery phrase | `store` |
| `hunt` | Traces transactions | `txs`, `labels`, `bad` |
| `code` | Finds the flaw in a contract | `code`, `bad`, `why` |

Every step may also have `w` (weight), `hint`, and `when` (a condition for showing it, which is how branches work with `set`).

## Market scenarios

`scn` describes price behaviour: `bars`, `warmup`, `tf`, `symbols` [{`sym`, `start`, `vol`, `drift`, `range`, `depth`, `spread`, `funding`}], `events` [{`type`, `at`, `jitter`, `headline`}] and `news`. Event types include `bull`, `crash`, `spike`, `dry`, `regulation`, `breach`, `euphoria` and `fear`.

`goals` are formulas over `m` (the account): `ret pnl dd risk lev liq conc minCash cover trades stops limits fees funding hold last.SYM qty.SYM weight.SYM`, plus `avgPx`, `avgSlip`, `spent` and `opened`.

Reward good process over luck: prefer "kept risk under 2%" to "made 10%". `demo` holds a set of orders that passes, and the test suite plays it.

## Before publishing

Built-in missions are tested by `npm test`: each must be winnable across several random draws, and careless answers must fail. For missions written in the admin page, the save check covers structure and formulas only, so play it once yourself.
