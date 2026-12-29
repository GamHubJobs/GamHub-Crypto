# GamHub Crypto Sim

Learn crypto by making decisions that have consequences, with virtual money only. Learners start with a simulated $10,000, work through ten mission worlds, and use what they learn in a trading terminal, wallet, explorer and labs.

> Nothing here is real money. There are no deposits, withdrawals, real wallets or real orders. It is education, not financial advice.

## Run it locally

Needs Node 22+ and PostgreSQL 15+ installed (the script starts its own throwaway database).

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000. Sign-up works locally without email. Data is discarded when you stop it.

## Checks

| Command | What it covers |
|---|---|
| `npm test` | Calculations, missions, progression, pop-ups, market data, tokens |
| `npm run test:integration` | The real API against a real PostgreSQL database |
| `npm run test:e2e` | Full journeys in a browser, desktop and phone, with accessibility checks (needs Playwright) |

## Documentation

| Topic | File |
|---|---|
| What is finished, and what is not | [docs/STATUS.md](docs/STATUS.md) |
| Going live | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| Settings, pop-ups, admin | [docs/CONFIGURATION.md](docs/CONFIGURATION.md) |
| How the system is built | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Database | [docs/DATABASE.md](docs/DATABASE.md) |
| Writing missions | [docs/MISSIONS.md](docs/MISSIONS.md) |
| Stars, XP, skills, careers | [docs/PROGRESSION.md](docs/PROGRESSION.md) |
| Trading calculations | [docs/SIMULATION.md](docs/SIMULATION.md) |
| Prices and data sources | [docs/MARKET_DATA.md](docs/MARKET_DATA.md) |
| Security and its audit | [docs/SECURITY.md](docs/SECURITY.md) |
| Performance audit | [docs/PERFORMANCE.md](docs/PERFORMANCE.md) |
| Testing | [docs/TESTING.md](docs/TESTING.md) |
| Starting-point audit | [docs/AUDIT.md](docs/AUDIT.md) |
