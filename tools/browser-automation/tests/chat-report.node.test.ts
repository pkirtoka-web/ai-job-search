import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { VacancyStore } from '../src/vacancy-store.ts'
import { renderDailyChat } from '../src/chat-report.ts'

test('the finalized chat report contains all 20 IT vacancies including 15 unscored', () => {
  const dir = mkdtempSync(resolve(tmpdir(),'scrape-chat-'))
  const store = new VacancyStore(resolve(dir,'run.sqlite'))
  try {
    store.begin('dec15')
    for(let i=0;i<52;i++)store.save('dec15',{
      source:'linkedin',externalVacancyId:String(4600000000+i),
      title:i<20?'Head of IT':'Construction Engineer',
      company:'Company '+i,relevanceStatus:i<20?'MATCH':'REJECTED',
      fitScore:i<5?70-i:null,enrichmentStatus:i<5?'COMPLETE':'PENDING',
      applicationStatus:i===19?'SAVED':'UNKNOWN'
    })
    store.finish('dec15')
    const report=store.writeReport('dec15',dir)
    const out=report.dailyChatPages.join('\n')
    const final=readFileSync(resolve(dir,'job_scraper/runs/dec15-it.md'),'utf8')
    assert.equal(report.records.length,52)
    assert.equal(report.dailyList.length,20)
    assert.equal(report.dailyChatPages.length,2)
    assert.deepEqual([...out.matchAll(/^(\d+)\./gm)].map(m=>Number(m[1])),Array.from({length:20},(_,i)=>i+1))
    assert.equal((out.match(/без оценки/g)??[]).length,15)
    assert.match(final,/Company 19.*jobs\/view\/4600000019.*SAVED/)
    assert.ok(!final.includes('Construction Engineer'))
  }finally{store.close()}
})
test('no fabricated link and partial-safe text for empty lists',()=>{
  assert.match(renderDailyChat([{company:'A',originalTitle:'CTO',canonicalUrl:'javascript:alert(1)'}])[0],/прямая ссылка не извлечена/)
  assert.match(renderDailyChat([])[0],/не подтверждает/)
})
