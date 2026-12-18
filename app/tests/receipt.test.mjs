import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
const source=await readFile(new URL('../src/lib/receipt.ts',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {shareableReceipt,receiptText,receiptSvg,formatReceiptDateTime}=await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const data={title:'A shared purpose',subtitle:'Your contribution',status:'Contribution confirmed',demo:false,rows:[{name:'Private Name Q',amount:178.1234567,txHash:'secret-transaction-reference'}]};
for(const [name,amount] of [[true,false],[false,true],[true,true]]){
  test(`Mask name=${name}, amount=${amount} survives all export formats`,()=>{
    const r=shareableReceipt(data,[{name,amount}]);
    for(const out of [JSON.stringify(r),receiptText(r),receiptSvg(r)]){
      if(name)assert.ok(!out.includes('Private Name Q'));
      if(amount)assert.ok(!out.includes('178.1234567'));
      assert.ok(!out.includes('secret-transaction-reference'));
      assert.ok(out.includes('****'));
    }
    assert.equal(r.total,amount?'****':'178.1234567');
  });
}
test('An amount hidden in one row also hides the total, while other rows remain visible',()=>{
  const r=shareableReceipt({...data,rows:[...data.rows,{name:'Visible person',amount:25}]},[{name:false,amount:true},{name:false,amount:false}]);
  assert.equal(r.total,'****');assert.equal(r.rows[1].amount,'25');assert.equal(r.rows[0].name,'Private Name Q');assert.equal(r.masked,true);
});
test('Unmasked contribution preserves transaction reference and exact precision',()=>{
  const r=shareableReceipt(data,[]);assert.equal(r.total,'178.1234567');assert.equal(r.transaction,'secret-transaction-reference');assert.equal(r.masked,false);
});
test('SVG treats custom labels as text, never markup',()=>{
  const r=shareableReceipt(data,[],['<script>alert("x")</script> & Jane']);const svg=receiptSvg(r);
  assert.ok(!svg.includes('<script>'));assert.ok(svg.includes('&lt;script&gt;'));assert.ok(svg.includes('&amp;'));
});
test('Demo exports carry an explicit sample label',()=>{
  const r=shareableReceipt({...data,demo:true},[]);assert.match(receiptText(r),/SAMPLE · NOT A TRANSACTION/);assert.match(receiptSvg(r),/SAMPLE RECEIPT/);
});
test('Long statements include the last row without truncation',()=>{
  const r=shareableReceipt({...data,rows:Array.from({length:120},(_,i)=>({name:`Contributor ${i+1}`,amount:1}))},[]);
  assert.equal(r.total,'120');assert.match(receiptSvg(r),/Contributor 120/);assert.match(receiptText(r),/Contributor 120/);
});

test('Receipt dates are Africa/Lagos (WAT) from unix seconds and ISO alike',()=>{
  // Pool 8 deadline: 18 Dec 2026 17:00 WAT is 16:00 UTC.
  assert.equal(formatReceiptDateTime(1797609600),'Fri 18 Dec 2026, 17:00 WAT');
  assert.equal(formatReceiptDateTime('2026-12-18T16:00:00Z'),'Fri 18 Dec 2026, 17:00 WAT');
  assert.equal(formatReceiptDateTime('not a date'),'');
});
test('Timeline, generated stamp and row times reach text and SVG exports',()=>{
  const r=shareableReceipt({...data,
    dates:[{label:'Pool created',value:'Fri 18 Dec 2026, 16:05 WAT'},{label:'Closed',value:'Fri 18 Dec 2026, 17:00 WAT'}],
    generatedAt:'Fri 18 Dec 2026, 17:12 WAT',
    rows:[{...data.rows[0],at:'Fri 18 Dec 2026, 16:20 WAT'}]},[]);
  for(const out of [receiptText(r),receiptSvg(r)]){
    assert.ok(out.includes('Fri 18 Dec 2026, 16:05 WAT'));
    assert.ok(out.includes('Fri 18 Dec 2026, 17:00 WAT'));
    assert.ok(out.includes('Fri 18 Dec 2026, 17:12 WAT'));
    assert.ok(out.includes('Fri 18 Dec 2026, 16:20 WAT'));
  }
  assert.match(receiptText(r),/Receipt generated: Fri 18 Dec 2026, 17:12 WAT/);
});
test('Masking a row also drops its time from every export',()=>{
  const withTime={...data,rows:[{...data.rows[0],at:'Fri 18 Dec 2026, 16:20 WAT'}]};
  for(const mask of [{name:true,amount:false},{name:false,amount:true}]){
    const r=shareableReceipt(withTime,[mask]);
    for(const out of [JSON.stringify(r),receiptText(r),receiptSvg(r)])
      assert.ok(!out.includes('16:20'),`row time leaked under mask ${JSON.stringify(mask)}`);
  }
});
