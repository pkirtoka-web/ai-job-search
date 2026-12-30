import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,writeFileSync,mkdirSync,readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {PersistentSearch} from '../src/persistent-search.ts'
test('independent verifier fails closed on missing Markdown link or HTML description',()=>{
 const root=mkdtempSync(resolve(tmpdir(),'verify-extraction-'))
 const dir=resolve(root,'job_scraper/runs/run')
 mkdirSync(dir,{recursive:true})
 const s=new PersistentSearch(root,'run')
 const url='https://example.test/jobs/42'
 const descriptionRaw='Работать с распределенными системами и управлять группой разработки.'
 try{
  s.save({source:'career',sourceId:'one',company:'Example',title:'CTO',url,descriptionRaw})
  s.finish()
 }finally{s.close()}
 writeFileSync(resolve(dir,'source-execution-plan.json'),'{}')
 writeFileSync(resolve(dir,'browser-tab-lifecycle.jsonl'),'{"event":"baseline","pageIds":[]}')
 const cmd=fileURLToPath(new URL('../src/verify-extraction.ts',import.meta.url))
 const verify=()=>spawnSync(process.execPath,['--experimental-strip-types',cmd,'run'],{cwd:root,encoding:'utf8'})
 const initial=verify()
 assert.equal(initial.status,0,initial.stdout+initial.stderr)
 for(const [ext,value] of [['md',url],['html',descriptionRaw]]){
  const path=dir+'.'+ext
  const original=readFileSync(path,'utf8')
  writeFileSync(path,original.replaceAll(value,''))
  assert.equal(verify().status,1)
  writeFileSync(path,original)
 }
})
