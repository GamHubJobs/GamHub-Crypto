// A tiny smart-contract sandbox: each contract is a small state machine that mirrors a well-known pattern.
// It teaches behaviour (state, permissions, gas, reverts). It is not an EVM and runs no user code.
const short = n => Number(n.toFixed(6));
const need = (c, m) => { if (!c) throw new Error(m); };
export const ROLES = { you: 'You', owner: 'Contract owner', attacker: 'Attacker' };
export const CONTRACTS = {
  token: {
    name: 'Token with allowances', learn: 'An approval lets another address move your tokens later, without asking again.', code: ['contract SimToken {', '  function approve(spender, amount) {', '    allowance[msg.sender][spender] = amount;', '  }', '  function transferFrom(from, to, amount) {', '    require(allowance[from][msg.sender] >= amount);', '    allowance[from][msg.sender] -= amount;', '    balance[from] -= amount; balance[to] += amount;', '  }', '}'],
    init: () => ({ balances: { you: 1000, owner: 5000, attacker: 0 }, allowance: {} }),
    fns: {
      transfer: { args: ['to', 'amount'], gas: 51000, run(s, w, { to, amount }) { need(s.balances[w] >= amount, 'Balance too low'); s.balances[w] -= amount; s.balances[to] += amount; return `${ROLES[w]} sent ${amount} to ${ROLES[to]}.`; } },
      approve: { args: ['spender', 'amount'], gas: 46000, run(s, w, { spender, amount }) { s.allowance[`${w}>${spender}`] = amount; return `${ROLES[spender]} may now move up to ${amount} of ${ROLES[w] === 'You' ? 'your' : 'their'} tokens at any time.`; } },
      transferFrom: { args: ['from', 'amount'], gas: 63000, run(s, w, { from, amount }) { const k = `${from}>${w}`; need((s.allowance[k] || 0) >= amount, 'Allowance too low'); need(s.balances[from] >= amount, 'Balance too low'); s.allowance[k] -= amount; s.balances[from] -= amount; s.balances[w] += amount; return `${ROLES[w]} moved ${amount} out of ${ROLES[from] === 'You' ? 'your' : 'the'} wallet. No new signature was needed.`; } },
    }, invariant: s => Object.values(s.balances).reduce((a, b) => a + b, 0) === 6000 || 'Total supply changed',
    try: ['As You, approve the attacker for 1000.', 'As the attacker, call transferFrom on your address.', 'Reset, then approve only 50 and compare the damage.', 'Approve 0 to revoke.'],
  },
  vault: {
    name: 'Vault that pays before it records', learn: 'Sending money before updating the balance lets a contract call back in and be paid again. This is reentrancy.', code: ['contract SimVault {', '  function deposit() payable {', '    credit[msg.sender] += msg.value;', '  }', '  function withdraw() {', '    uint amount = credit[msg.sender];', '    msg.sender.call{value: amount}("");   // pays first', '    credit[msg.sender] = 0;                // records second', '  }', '}'],
    init: () => ({ balances: { you: 10, owner: 0, attacker: 1 }, credit: { you: 0, owner: 20, attacker: 0 }, vault: 20, guard: false }),
    fns: {
      deposit: { args: ['amount'], gas: 43000, run(s, w, { amount }) { need(s.balances[w] >= amount, 'Balance too low'); s.balances[w] -= amount; s.credit[w] += amount; s.vault += amount; return `${ROLES[w]} deposited ${amount} ETH.`; } },
      withdraw: { args: [], gas: 38000, run(s, w) { const a = s.credit[w]; need(a > 0, 'Nothing to withdraw'); need(s.vault >= a, 'The vault cannot pay: its money is gone'); if (w === 'attacker' && !s.guard) { let n = 0; while (s.vault >= a && n < 50) { s.vault -= a; s.balances[w] += a; n++; } s.credit[w] = 0; return `The attacker's contract called withdraw again ${n - 1} times before its balance was set to zero, and took ${short(n * a)} ETH.`; } s.credit[w] = 0; s.vault -= a; s.balances[w] += a; return `${ROLES[w]} withdrew ${short(a)} ETH.`; } },
      deployFix: { args: [], gas: 900000, label: 'Deploy the fixed version', run(s, w) { need(w === 'owner', 'Only the owner can deploy the fix'); s.guard = true; return 'The new version sets the balance to zero before it pays. Calling back in now finds nothing to withdraw.'; } },
    }, invariant: s => Object.values(s.credit).reduce((a, b) => a + b, 0) <= s.vault + 1e-9 || 'The vault owes more than it holds',
    try: ['As You, deposit 5.', 'As the attacker, deposit 1 and then withdraw.', 'As You, try to withdraw.', 'Reset, deploy the fix as the owner, and repeat the attack.'],
  },
  admin: {
    name: 'Token with a hidden switch', learn: 'Permissions decide who really controls a token. A mint or pause function in one hand is a risk even if it is never used.', code: ['contract MoonToken {', '  function mint(to, amount) onlyOwner {', '    totalSupply += amount; balance[to] += amount;', '  }', '  function setSelling(bool on) onlyOwner {', '    selling = on;', '  }', '  function sell(amount) {', '    require(selling || msg.sender == owner);', '    ...', '  }', '}'],
    init: () => ({ balances: { you: 100, owner: 100, attacker: 0 }, supply: 1000, pool: 50000, selling: true, usd: { you: 0, owner: 0, attacker: 0 } }),
    fns: {
      mint: { args: ['amount'], gas: 52000, run(s, w, { amount }) { need(w === 'owner', 'Ownable: caller is not the owner'); s.supply += amount; s.balances.owner += amount; return `The owner created ${amount} new tokens from nothing.`; } },
      setSelling: { args: ['on'], gas: 29000, run(s, w, { on }) { need(w === 'owner', 'Ownable: caller is not the owner'); s.selling = on; return on ? 'Selling is open to everyone.' : 'Nobody except the owner can sell now. The price can still go up, because people can still buy.'; } },
      sell: { args: ['amount'], gas: 118000, run(s, w, { amount }) { need(s.selling || w === 'owner', 'Selling is disabled'); need(s.balances[w] >= amount, 'Balance too low'); const out = s.pool * amount / (s.supply + amount); s.balances[w] -= amount; s.pool -= out; s.usd[w] += out; return `${ROLES[w]} sold ${amount} tokens for $${out.toFixed(2)}.`; } },
    }, invariant: () => true, try: ['As the owner, switch selling off.', 'As You, try to sell.', 'As the owner, mint 100000 and sell them.', 'Switch selling on and see what your tokens are worth now.'],
  },
};
export const ARGS = { to: 'address', spender: 'address', from: 'address', amount: 'number', on: 'bool' };
export const fresh = id => ({ id, s: CONTRACTS[id].init(), nonce: 0, log: [] });
/** Execute a call. A revert leaves state untouched but still costs gas, as on a real chain. */
export function callFn(inst, fn, who, args) {
  const c = CONTRACTS[inst.id], f = Object.hasOwn(c.fns, fn) ? c.fns[fn] : null; if (!f || !Object.hasOwn(ROLES, who)) throw new Error('Unknown function'); const a = {};
  for (const k of f.args) { const t = ARGS[k], v = args[k]; if (t === 'address') { if (!Object.hasOwn(ROLES, v)) throw new Error('Choose an address.'); a[k] = v; } else if (t === 'bool') a[k] = v === true || v === 'true'; else { const n = Number(v); if (!(Number.isFinite(n) && n >= 0 && n <= 1e9) || v === '') throw new Error('Enter an amount of zero or more.'); a[k] = n; } }
  const s = structuredClone(inst.s), gas = f.gas; let ok = true, text; try { text = f.run(s, who, a); } catch (e) { ok = false; text = `Reverted: ${e.message}. Nothing changed, but the gas was still spent.`; } const inv = ok ? c.invariant(s) : true;
  return { ...inst, s: ok ? s : inst.s, nonce: inst.nonce + 1, log: [{ n: inst.nonce + 1, who, fn, args: a, ok, gas: ok ? gas : Math.round(gas * 0.55), text, broken: inv === true ? null : inv }, ...inst.log].slice(0, 30) };
}
