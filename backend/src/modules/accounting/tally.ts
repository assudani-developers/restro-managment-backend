export interface TallyLine {
  ledger: string;
  amount: number;
  side: 'Dr' | 'Cr';
}

export interface TallyVoucher {
  type: 'Sales' | 'Payment' | 'Journal';
  date: string; // YYYY-MM-DD
  narration: string;
  lines: TallyLine[];
}

const esc = (s: string) =>
  s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Tally Prime / ERP 9 "Import Data > Vouchers" XML. */
export function tallyXml(ledgers: Map<string, string>, vouchers: TallyVoucher[]): string {
  const masters = [...ledgers].map(
    ([name, parent]) =>
      `<TALLYMESSAGE><LEDGER NAME="${esc(name)}" ACTION="Create"><NAME>${esc(name)}</NAME><PARENT>${esc(parent)}</PARENT></LEDGER></TALLYMESSAGE>`,
  );
  const entries = vouchers.map((v) => {
    const lines = v.lines
      .filter((l) => Math.abs(l.amount) >= 0.005)
      .map((l) => {
        // A negative amount flips the side. Tally marks debits as
        // "deemed positive" with a negative figure.
        const debit = (l.side === 'Dr') === l.amount > 0;
        const value = Math.abs(l.amount) * (debit ? -1 : 1);
        return `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${esc(l.ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${debit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><AMOUNT>${value.toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`;
      });
    return `<TALLYMESSAGE><VOUCHER VCHTYPE="${v.type}" ACTION="Create"><DATE>${v.date.replace(/-/g, '')}</DATE><VOUCHERTYPENAME>${v.type}</VOUCHERTYPENAME><NARRATION>${esc(v.narration)}</NARRATION>${lines.join('')}</VOUCHER></TALLYMESSAGE>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC><REQUESTDATA>
${[...masters, ...entries].join('\n')}
</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>
`;
}
