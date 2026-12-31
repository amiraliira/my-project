import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const ts = createRequire(import.meta.url)('typescript');
const code = ts.transpileModule(readFileSync(new URL('../src/pmReference.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {lookupReference,referenceDraft}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const key={templateId:'t1',specialty:'برق',hall:'فرآیند',family:'equipment',memberCodes:['35-07']};
const row={templateId:'t1',unit:'برق',hall:'فرآیند',code:'35-07',row:160,weeks:6,slots:[3,9,15,21,27,33,39,45]};
const data={format:'PAK-PM48-v1',rows:[row]};
test('48 week reference creates only a repeat rule for the chosen sheet and year',()=>{
 const found=lookupReference(data,key,6);
 assert.deepEqual(referenceDraft(found,1405),{mode:'source-period',unit:'week',interval:6,anchorYear:1405,anchorMonth:1,week:3,meterPolicy:'calendar-only'});
 assert.equal(JSON.stringify(data).includes('active'),false);
});
test('refuse partial identities, other units, groups, multiple matches and incorrect calendars',()=>{
 for (const change of [{memberCodes:['07-35']},{memberCodes:[]},{specialty:'مکانیک'},{family:'lubrication'},{groupedSheet:true},{hall:'شیر'},{templateId:'other'}])
  assert.throws(()=>lookupReference(data,{...key,...change},6));
 for (const rows of [[row,row],[],[{...row,slots:[]}],[{...row,slots:[3,9,15,21,27,33,39,47]}],[{...row,row:0}],[{...row,weeks:2}]])
  assert.throws(()=>lookupReference({...data,rows},key,6));
 assert.throws(()=>lookupReference(data,key,4));
});
