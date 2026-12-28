#!/usr/bin/env python3
"""Rebuild data/historical/*.json from Binance's public market-data archive (real, unmodified OHLCV).
Usage: python3 scripts/fetch-historical.py [set ...]   Source: https://data.binance.vision (served from S3)."""
import io, json, sys, time, urllib.error, concurrent.futures as cf, urllib.request, zipfile, datetime as dt, pathlib, hashlib
BASE = "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision/data/spot/monthly/klines"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "historical"
def months(a, b):
    y, m = map(int, a[:7].split("-")); y2, m2 = map(int, b[:7].split("-"))
    while (y, m) <= (y2, m2):
        yield f"{y}-{m:02d}"; m += 1
        if m > 12: y, m = y + 1, 1
def get(url):
    for attempt in range(4):
        try: return urllib.request.urlopen(url, timeout=20).read()
        except urllib.error.HTTPError: raise
        except OSError:
            if attempt == 3: raise
            time.sleep(2 ** attempt)
def fetch(sym, tf, a, b):
    lo, hi = (int(dt.datetime.fromisoformat(x + "T00:00:00+00:00").timestamp()) for x in (a, b)); rows = []
    def one(mo):
        rows = []
        name = f"{sym}USDT-{tf}-{mo}"; url = f"{BASE}/{sym}USDT/{tf}/{name}.zip"
        raw = get(url)
        want = get(url + ".CHECKSUM").decode().split()[0]
        assert hashlib.sha256(raw).hexdigest() == want, "checksum mismatch " + name
        for line in zipfile.ZipFile(io.BytesIO(raw)).read(name + ".csv").decode().splitlines():
            c = line.split(",")
            if not c[0].isdigit(): continue
            t = int(c[0][:10])
            if lo <= t < hi: rows.append([t] + [float(x) for x in c[1:5]] + [round(float(c[5]), 2)])
        return rows
    with cf.ThreadPoolExecutor(8) as ex:
        for part in ex.map(one, months(a, b)): rows += part
    rows.sort(); assert all(rows[i][0] < rows[i + 1][0] for i in range(len(rows) - 1)); return rows
SETS = {
 "covid-2020": ("4h", ["BTC", "ETH"], "2020-02-08", "2020-04-20"),
 "may-2021": ("4h", ["BTC", "ETH"], "2021-04-10", "2021-06-20"),
 "terra-2022": ("4h", ["BTC", "ETH", "LUNA"], "2022-04-10", "2022-05-13"),
 "ftx-2022": ("4h", ["BTC", "SOL", "FTT"], "2022-10-10", "2022-11-30"),
 "bull-2020": ("1d", ["BTC", "ETH"], "2020-08-01", "2021-05-01"),
 "daily": ("1d", ["BTC", "ETH", "BNB", "XRP"], "2018-06-01", "2025-01-01"),
}
OUT.mkdir(parents=True, exist_ok=True)
only = sys.argv[1:]
for name, (tf, syms, a, b) in SETS.items():
    if only and name not in only: continue
    d = {"id": name, "tf": tf, "source": "Binance public market data archive (USDT spot pairs)", "from": a, "to": b, "series": {s: fetch(s, tf, a, b) for s in syms}}
    (OUT / f"{name}.json").write_text(json.dumps(d, separators=(",", ":")))
    print(name, {s: len(r) for s, r in d["series"].items()})
