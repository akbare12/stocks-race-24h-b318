import { runBars } from './vendor/makefun-bars.ts';

// b318 DCA: sleeve 763, chunk 98 per symbol every 101 bars (NVDAX/QQQX/SPYX/TSLAX),
// TP 194bps / SL 154bps per position, SPYX pacer 6 flipped after 45 bars,
// cash reserve 42, target at least 26 filled trades.
const SYMS = ['NVDAX', 'QQQX', 'SPYX', 'TSLAX'];
const SLEEVE = 763n;
const CHUNK = 98n;
const EVERY = 101;
const TP_BPS = 194n;
const SL_BPS = 154n;
const PACER_USD = 6n;
const PACER_FLIP = 45;
const RESERVE = 42n;
const BUY_SLIP = 60;
const SELL_SLIP = 120;

let filled = 0;
let pacerQty = 0n;
let pacerBuySeq = -1;
let pacerPendingId = '';
let orderSeq = 0;

function cid(tag: string): string {
  orderSeq += 1;
  return `b318${tag}${orderSeq}`;
}

await runBars({
  onBatch(state, batch) {
    for (const f of batch.fills) {
      if (f.status === 'filled') {
        filled += 1;
        if (f.client_id === pacerPendingId && f.side === 'buy') {
          pacerQty = BigInt(f.qty);
          pacerPendingId = '';
        }
      } else if (f.client_id === pacerPendingId) {
        pacerPendingId = '';
        pacerBuySeq = -1;
      }
    }
    if (state.warmingUp) return [];
    const rel = state.seq - state.warmupBars;
    const unit = 10n ** BigInt(state.hello.capital.quote_scale);
    const orders: Array<
      | { side: 'buy'; symbol: string; notional_quote_units: bigint; max_slippage_bps: number; client_id: string }
      | { side: 'sell'; symbol: string; qty: bigint; max_slippage_bps: number; client_id: string }
    > = [];

    // TP / SL exits first, full position, sell slippage 120.
    const soldFull = new Set<string>();
    for (const sym of SYMS) {
      const pos = state.positions.get(sym);
      if (!pos || pos.qty <= 0n || pos.cost <= 0n) continue;
      const val = state.value(sym, pos.qty);
      if (val <= 0n) continue;
      const gainBps = ((val - pos.cost) * 10000n) / pos.cost;
      if (gainBps >= TP_BPS || gainBps <= -SL_BPS) {
        orders.push({ side: 'sell', symbol: sym, qty: pos.qty, max_slippage_bps: SELL_SLIP, client_id: cid('x') });
        soldFull.add(sym);
        if (sym === 'SPYX') { pacerQty = 0n; pacerBuySeq = -1; }
      }
    }
    if (orders.length > 0) return orders;

    // Pacer flip: sell the tracked SPYX pacer lot 45 bars after its buy.
    if (pacerQty > 0n && pacerBuySeq >= 0 && rel - pacerBuySeq >= PACER_FLIP) {
      const pos = state.positions.get('SPYX');
      const qty = pos && pos.qty < pacerQty ? pos.qty : pacerQty;
      if (qty > 0n) {
        orders.push({ side: 'sell', symbol: 'SPYX', qty, max_slippage_bps: SELL_SLIP, client_id: cid('p') });
        pacerQty = 0n;
        pacerBuySeq = -1;
        return orders;
      }
      pacerQty = 0n;
      pacerBuySeq = -1;
    }

    const reserve = RESERVE * unit;
    const spendable = state.cash > reserve ? state.cash - reserve : 0n;
    if (spendable <= 0n) return orders;

    // Pacer buy: 6 of SPYX whenever no pacer lot is open (flip cycle paces fills).
    if (pacerQty === 0n && pacerBuySeq < 0 && rel % PACER_FLIP === 0) {
      let amt = PACER_USD * unit;
      const room = state.weightRoom('SPYX');
      if (amt > room) amt = room;
      if (amt > spendable) amt = spendable;
      if (amt > 0n && amt >= BigInt(state.hello.fees.min_notional_quote_units) && state.close('SPYX') !== null) {
        const id = cid('p');
        pacerPendingId = id;
        pacerBuySeq = rel;
        orders.push({ side: 'buy', symbol: 'SPYX', notional_quote_units: amt, max_slippage_bps: BUY_SLIP, client_id: id });
      }
    }

    // DCA core: chunk 98 per symbol every 101 bars, sleeve-capped at 763.
    if (rel % EVERY === 0) {
      let heldVal = 0n;
      for (const s of SYMS) {
        const p = state.positions.get(s);
        if (p && p.qty > 0n) heldVal += state.value(s, p.qty);
      }
      const sleeveCap = SLEEVE * unit;
      let sleeveRoom = sleeveCap > heldVal ? sleeveCap - heldVal : 0n;
      let cashLeft = spendable - (orders.length > 0 && orders[0]!.side === 'buy' ? orders[0]!.notional_quote_units : 0n);
      const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
      for (const sym of SYMS) {
        let amt = CHUNK * unit;
        const room = state.weightRoom(sym);
        if (amt > room) amt = room;
        if (amt > sleeveRoom) amt = sleeveRoom;
        if (amt > cashLeft) amt = cashLeft;
        if (amt > 0n && amt >= minNotional && state.close(sym) !== null) {
          orders.push({ side: 'buy', symbol: sym, notional_quote_units: amt, max_slippage_bps: BUY_SLIP, client_id: cid('d') });
          sleeveRoom -= amt;
          cashLeft -= amt;
        }
      }
    }
    void filled;
    return orders;
  },
});
