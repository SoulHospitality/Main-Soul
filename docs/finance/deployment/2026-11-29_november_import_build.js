// Builds the November 2026 import from the owner's sheets: journal entries, a balance proof, a preview workbook
// and the SQL. Writes nothing to the database. node build.js
const fs = require('fs');
const XLSX = require('C:/Users/i7/Desktop/Main-Soul/Server/node_modules/xlsx');

const ACC = {
  '101000': 'Bank - ADIB', '102000': 'Bank - CIB', '103000': 'Cash - EGP', '108001': 'Petty Cash - North Coast',
  '108002': 'Petty Cash - Sokhna', '108003': 'Petty Cash - Gouna',
  '110001': 'Recoverable - Tatweer Misr custody (Sokhna)', '112000': 'Staff advances and recoverables',
  '202000': 'Owner Accounts Payable', '204000': 'Guest Insurance Payable', '302000': 'Retained Earnings',
  '304000': "Partners' current accounts", '404000': 'Direct Rental Revenue',
  '501000': 'Housekeeping salaries', '508000': 'Staff Buffet & Meals', '602000': 'Salaries', '603000': 'Marketing',
  '605000': 'General & Administrative Expenses', '608000': 'Utilities (electricity, water, internet, phone)',
  '609000': 'Sales Agent Commission Expense', '610000': 'Charity (Sadaqat)', '613000': 'Fixed Monthly Charges (rent)',
  '616000': 'Laundry', '617000': 'Uniform',
};
const TREASURY = { '101000': 1, '102000': 1, '103000': 1, '108002': 1 };
const OPEN_31_OCT = { '101000': 1426849.49, '102000': 147732.0, '103000': 15213.27 }; // Sokhna computed below
const POSTED_25_NOV = { '101000': 631317.71, '102000': 147732.0, '103000': 4753.27, '108002': 424.0 }; // MAN-33..36
const TARGET = { '101000': 368061.71, '102000': 147732.0, '103000': 9528.27, '108002': 1684.0 }; // owner, 29 Nov

const r2 = (n) => Math.round(n * 100) / 100;
const entries = [];
const flags = [];
function add(date, dr, cr, amount, description, source, flag) {
  if (!(amount > 0)) throw new Error(`bad amount ${amount} ${source}`);
  for (const c of [dr, cr]) if (!ACC[c]) throw new Error(`unknown account ${c} ${source}`);
  const exp = /^[56]/.test(dr), rev = /^4/.test(cr);
  entries.push({ date, dr, cr, amount: r2(amount), description, source, type: exp ? 'expense' : rev ? 'revenue' : 'journal' });
  if (flag) flags.push({ source, date, amount: r2(amount), account: `${dr} ${ACC[dr]} / ${cr} ${ACC[cr]}`, note: flag, description });
}

// ---------- Daily Cash (Finance sheet): ADIB, CIB, Cash EGP ----------
const daily = require('./nov-daily.json');
const EXP = {
  'مرتبات': '602000', 'سكن موظفين': '613000', 'صيانة واصلاح': '605000', 'ادوات مكتبية وكتابية': '605000',
  'مصروفات اوبر': '605000', 'بدل انتقالات': '605000', 'تسويق': '603000', 'هاتف وانترنت': '608000',
  'صدقات': '610000', 'بوفيه': '508000', 'عمولة موظفين': '609000', 'مجاملات': '605000',
  'مصروفات تعويضية للملاك': '605000', 'ملابس وزي موحد للموظفين': '617000', 'كهرباء ومياه': '608000',
};
const INSURANCE_IN_RECEIPT = { 2984: 5000, 3006: 3850 }; // refunded later in November (Cash row 2996, Sokhna row 399)
for (const x of daily) {
  const src = `Daily Cash row ${x.row} (voucher ${x.v})`;
  const d = x.desc;
  const treasuryOut = x.ao ? '101000' : x.co ? '102000' : x.cout ? '103000' : null;
  const out = x.ao || x.co || x.cout;
  // Same row, cash in = bank out: money moved from ADIB to the office cash.
  if (x.cin && x.ao && r2(x.cin) === r2(x.ao) && !x.cout && !x.ai) { add(x.d, '103000', '101000', x.cin, `Transfer ADIB → Cash EGP: ${d}`, src); continue; }
  if (x.ai && x.ao && r2(x.ai) === r2(x.ao)) {
    add(x.d, '202000', '101000', x.ao, d, src);
    add(x.d, '101000', '202000', x.ai, `Returned: ${d}`, src);
    continue;
  }
  if (x.acct === 'عهدة موظفين' && x.cout && /السخنة/.test(d)) { add(x.d, '108002', '103000', x.cout, `Transfer Cash EGP → Petty cash Sokhna: ${d}`, src); continue; }
  if (!x.acct && x.ai) { add(x.d, '101000', '304000', x.ai, d, src); continue; }
  if (!x.acct && x.ao) { add(x.d, '304000', '101000', x.ao, d, src); continue; }
  if (x.acct === 'حساب الملاك' || x.acct === 'حساب ملاك ديل السخنة') { add(x.d, '202000', treasuryOut, out, d, src); continue; }
  if (x.acct === 'تأمينات المستأجرين') { add(x.d, '204000', treasuryOut, out, d, src); continue; }
  if (x.acct === 'حجزوات') {
    const ins = INSURANCE_IN_RECEIPT[x.row] || 0;
    if (ins) add(x.d, '101000', '204000', ins, `Insurance part of: ${d}`, src, 'Receipt split: the insurance part refunded later in November goes to guest insurance');
    add(x.d, '101000', '404000', x.ai - ins, d, src);
    continue;
  }
  if (x.acct === 'هاتف وانترنت' && /هتترد/.test(d)) {
    add(x.d, '112000', treasuryOut, out, d, src, 'Sheet says it will be paid back, so it is a receivable from Saif, not an expense');
    continue;
  }
  let acct = EXP[x.acct];
  if (!acct) throw new Error(`no mapping for ${src}: ${x.acct}`);
  if (x.acct === 'مرتبات' && /هاوس كيبينج/.test(d)) acct = '501000';
  let flag = null;
  if (x.row === 3046) flag = 'Sheet calls it marketing, but the text says part is an advance to Abdelrahman deducted from his old account. Kept as marketing';
  if (x.ai || x.ci || x.cin) throw new Error(`unexpected inflow ${src}`);
  add(x.d, acct, treasuryOut, out, d, src, flag);
}

// ---------- Petty Cash Sokhna sheet ----------
const sok = require('./Petty_Cash.json');
// The sheet mixes day/month and month/day; dates follow the row order (checked by hand against the balances).
const SOK_DATE = {
  379: '01', 380: '01', 381: '02', 382: '02', 383: '05', 384: '05', 385: '05', 386: '05', 387: '05', 389: '01', 390: '01',
  391: '09', 392: '09', 393: '13', 394: '13', 395: '14', 396: '14', 397: '15', 398: '15', 399: '15', 400: '15', 401: '15',
  402: '16', 403: '17', 404: '18', 405: '19', 406: '20', 407: '22', 408: '24', 409: '24', 410: '24', 411: '25', 412: '27', 413: '27',
};
const sokRows = sok.filter((x) => SOK_DATE[x.row]);
const sokBefore = sok.find((x) => x.row === 378).bal - sok.find((x) => x.row === 388).cout; // row 388 is dated 30 Oct
const transfersIn = daily.filter((x) => x.acct === 'عهدة موظفين' && x.cout && /السخنة/.test(x.desc)).reduce((s, x) => s + x.cout, 0);
let sokIn = 0;
for (const x of sokRows) {
  const date = `2026-11-${SOK_DATE[x.row]}`;
  const src = `Petty Cash Sokhna row ${x.row}`;
  const d = [x.desc, x.unit !== x.desc ? x.unit : ''].filter(Boolean).join(' · ');
  if (x.cin) { sokIn += x.cin; continue; } // the same money as the Cash EGP → Sokhna transfers above
  const t = `${x.unit} ${x.cost} ${x.desc}`;
  let acct = '605000', flag = null;
  if (/مغسله/.test(t)) acct = '616000';
  else if (/تطوير|B3-CH15-G02|C2-CH37-01-01/.test(t)) acct = '110001';
  else if (/كهرباء|انبوبه/.test(t)) acct = '608000';
  else if (/تجديد الانترنت/.test(t)) acct = '608000';
  else if (/التامين/.test(t)) acct = '204000';
  else if (/عمرو موسى/.test(t)) { acct = '112000'; flag = 'To be deducted from Amr Moussa: receivable from staff'; }
  else if (/نبراوى/.test(t)) flag = 'Paid to Nabarawy with no detail: put in general expenses; could be commission or an advance';
  else if (/Beach Access/.test(t)) flag = 'Beach access paid for a guest stay: general expenses (could be charged to the reservation)';
  else if (x.row === 405) flag = 'Unit B1-CH33-01-01, no detail: general expenses (could be owner-chargeable)';
  if (acct === '110001') flag = flag || 'Internet for a Tatweer Misr unit: recoverable from Tatweer (same as the existing Tatweer custody account)';
  add(date, acct, '108002', x.cout, d, src, flag);
}
if (r2(sokIn) !== r2(transfersIn)) throw new Error(`Sokhna top-ups ${sokIn} ≠ Cash EGP transfers ${transfersIn}`);
OPEN_31_OCT['108002'] = r2(sokBefore);

// ---------- Openings, cut-over, correction ----------
const opening = Object.entries(OPEN_31_OCT).map(([code, amt]) => ({ date: '2026-11-01', dr: code, cr: '302000', amount: r2(amt), description: `Opening balance 1 Nov 2026 - ${ACC[code]}`, source: 'Sheets: balance at 31 Oct', type: 'journal' }));
const movement = (code, upTo) => entries.filter((e) => e.date <= upTo).reduce((s, e) => s + (e.dr === code ? e.amount : 0) - (e.cr === code ? e.amount : 0), 0);
const cut = [], fix = [];
for (const code of Object.keys(TREASURY)) {
  const end24 = r2(OPEN_31_OCT[code] + movement(code, '2026-11-24'));
  if (end24 > 0) cut.push({ date: '2026-11-24', dr: '302000', cr: code, amount: end24, description: `Carried into the 25 Nov 2026 opening balances - ${ACC[code]}`, source: 'Cut-over to the posted 25 Nov opening entries', type: 'journal' });
  const diff = r2(end24 - POSTED_25_NOV[code]);
  if (diff > 0) fix.push({ date: '2026-11-25', dr: code, cr: '302000', amount: diff, description: `Correction to the 25 Nov opening balance - ${ACC[code]} (sheet updated after 25 Nov)`, source: 'Sheet balance at 24 Nov vs posted opening', type: 'journal' });
  if (diff < 0) fix.push({ date: '2026-11-25', dr: '302000', cr: code, amount: -diff, description: `Correction to the 25 Nov opening balance - ${ACC[code]} (sheet updated after 25 Nov)`, source: 'Sheet balance at 24 Nov vs posted opening', type: 'journal' });
}
const all = [...opening, ...entries, ...cut, ...fix].sort((a, b) => a.date.localeCompare(b.date));

// ---------- Proof: the books (openings + all entries + the posted 25 Nov openings) end at the owner's balances ----------
const bal = {};
const post = (dr, cr, a) => { bal[dr] = r2((bal[dr] || 0) + a); bal[cr] = r2((bal[cr] || 0) - a); };
for (const e of all) post(e.dr, e.cr, e.amount);
for (const [code, a] of Object.entries(POSTED_25_NOV)) post(code, '302000', a);
const proof = Object.keys(TARGET).map((c) => ({ account: `${c} ${ACC[c]}`, books: bal[c], owner: TARGET[c], ok: bal[c] === TARGET[c] }));
const ledgerFrom25 = {}; // what the stored ledger (from 25 Nov) will hold
for (const e of all.filter((e) => e.date >= '2026-11-25')) { ledgerFrom25[e.dr] = r2((ledgerFrom25[e.dr] || 0) + e.amount); ledgerFrom25[e.cr] = r2((ledgerFrom25[e.cr] || 0) - e.amount); }
for (const [c, a] of Object.entries(POSTED_25_NOV)) { ledgerFrom25[c] = r2((ledgerFrom25[c] || 0) + a); }
const ledgerProof = Object.keys(TARGET).map((c) => ({ account: c, ledger: ledgerFrom25[c] || 0, owner: TARGET[c], ok: (ledgerFrom25[c] || 0) === TARGET[c] }));
const sumBy = (pred) => r2(all.filter(pred).reduce((s, e) => s + e.amount, 0));
console.table(proof);
console.table(ledgerProof);
console.log({ entries: all.length, imported: entries.length, sokhnaOpening: OPEN_31_OCT['108002'], cut, fix, flags: flags.length,
  expenses: sumBy((e) => /^[56]/.test(e.dr)), revenue: sumBy((e) => /^4/.test(e.cr)) });
const byAcct = {};
for (const e of entries) for (const [c, s] of [[e.dr, 1], [e.cr, -1]]) if (!TREASURY[c]) byAcct[c] = r2((byAcct[c] || 0) + s * e.amount);
console.table(Object.entries(byAcct).sort().map(([c, v]) => ({ account: c, name: ACC[c], net_debit: v })));

// ---------- Outputs ----------
fs.writeFileSync('import-entries.json', JSON.stringify(all, null, 1));
const wb = XLSX.utils.book_new();
const rows = all.map((e) => ({ Date: e.date, 'Debit account': `${e.dr} ${ACC[e.dr]}`, 'Credit account': `${e.cr} ${ACC[e.cr]}`, Amount: e.amount, Description: e.description, Source: e.source }));
const ws1 = XLSX.utils.json_to_sheet(rows); ws1['!cols'] = [{ wch: 11 }, { wch: 40 }, { wch: 40 }, { wch: 13 }, { wch: 70 }, { wch: 32 }];
XLSX.utils.book_append_sheet(wb, ws1, 'Entries');
const summary = Object.entries(byAcct).sort().map(([c, v]) => ({ Account: `${c} ${ACC[c]}`, 'November total (debit +)': v }));
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), 'By account');
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(proof.map((p) => ({ Treasury: p.account, 'Books on 28 Nov': p.books, 'Your balance': p.owner, Match: p.ok ? 'yes' : 'NO' }))), 'Balances');
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(flags.map((f) => ({ Date: f.date, Amount: f.amount, Booked: f.account, 'Why it needs a look': f.note, Description: f.description, Source: f.source }))), 'Please check');
XLSX.writeFile(wb, 'November import preview.xlsx');

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const values = all.map((e) => `  (${q(e.type)}, NULL, ${q(e.description.slice(0, 480))}, ${e.amount.toFixed(2)}, DATE ${q(e.date)}, ${q('Nov 2026 import - ' + e.source)}, ${q(e.dr)}, ${q(e.cr)})`);
fs.writeFileSync('import.sql', `-- November 2026 import from the owner's sheets (Finance / Daily Cash, Petty Cash Sokhna). ${all.length} entries.
-- Idempotent: removes an earlier run of this import first. One transaction.
BEGIN;
INSERT INTO public.financial_custom_accounts (code, name, account_group, parent_code, created_at) VALUES
  ('304000', 'Partners'' current accounts (جاري الشركاء)', 'equity', NULL, now()),
  ('112000', 'Staff advances and recoverables (سلف موظفين)', 'assets', NULL, now()),
  ('108003', 'Petty Cash - Gouna', 'assets', '108000', now())
ON CONFLICT (code) DO NOTHING;
INSERT INTO public.petty_cash_accounts (location_key, name, destination, opening_amount, account_code)
VALUES ('gouna', 'Gouna', 'El Gouna', 0, '108003') ON CONFLICT (location_key) DO NOTHING;
INSERT INTO public.petty_cash_settings (location, opening_balance, updated_at) VALUES ('gouna', 0, now())
ON CONFLICT (location) DO NOTHING;
DELETE FROM public.financial_manual_entries WHERE notes LIKE 'Nov 2026 import - %';
INSERT INTO public.financial_manual_entries (entry_type, misc_flow, description, amount, entry_date, notes, debit_account_code, credit_account_code) VALUES
${values.join(',\n')};
SELECT count(*) AS imported, sum(amount) AS total FROM public.financial_manual_entries WHERE notes LIKE 'Nov 2026 import - %';
COMMIT;
`);
console.log('written: import-entries.json, November import preview.xlsx, import.sql');
