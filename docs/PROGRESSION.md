# Progression rules

All of this is decided on the server from recorded attempts.

**Stars.** 60% earns one star, 78% two, 92% three. A mission may set its own thresholds. Using a hint caps the result at two stars. A rule marked as a fail condition gives zero.

**XP.** Each mission has a base value by stage: intro 40, concept 50, guided 60, practice 80, review 90, applied 100, special 110, boss 220, capstone 320. One star pays 60% of it, two stars 80%, three stars 100%. Repeating pays only the improvement. Trading profit never pays XP.

**Levels.** Level *n* starts at 50 × (n − 1) × n XP: 0, 100, 300, 600, 1,000 and so on.

**Unlocking.** A mission opens when its prerequisites are passed.

| World | Opens after |
|---|---|
| 1 Crypto Foundations | Open from the start |
| 2 Wallets & Blockchain | World 1, level 5 |
| 3 Spot Trading Academy | World 1 boss |
| 4 Futures & Risk | World 3 boss |
| 5 Portfolio & Investing | World 3, level 5 |
| 6 Market Analysis | World 3, level 4 |
| 7 DeFi & Web3 | World 2 boss, World 3 level 5, World 8 level 4 |
| 8 Security & Investigations | World 2, level 3 |
| 9 Automation & Quant | World 3 boss, World 6 level 4 |
| 10 Professional Mastery | Each capstone has its own list |

**Second chapters.** Worlds 1 to 9 continue past their boss with four or five deeper levels and a second boss. No later world needs them, and recommendations put a new world first.

Tools open the same way. For example, spot trading on the main account needs the first mission. The list is `GATES` in `src/content/worlds.js`, and it is enforced on the server.

**Skill levels.** Quizzes alone cannot go past *Exposure*.

| Level | Needs |
|---|---|
| Exposure | Any passed mission for the skill |
| Practised | A passed practical mission |
| Competent | Two stars on two different practical missions |
| Consistent | Three stars without hints on three practical missions, or on two plus a repeat under new numbers |

**Certificates.** A career needs its missions, its capstone and its skill levels. Each has a public code to verify. They are issued by GamHub and are not an accredited qualification.

**Streaks.** One missed day in any seven is forgiven. Losing a streak removes nothing.

**Leaderboards.** Learning (XP), mastery (average best score, ten missions or more), risk-adjusted (return ÷ the larger of maximum drawdown and 5%, with at least ten trades and seven days) and the weekly tournament (mission score). Balance size is never ranked. Learners can opt out.
