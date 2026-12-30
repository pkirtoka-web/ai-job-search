import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {writeFileSync,existsSync,readdirSync} from 'node:fs'
const root=resolve(import.meta.dirname,'../../..')
const runId=process.argv[2]
if(!/^scrape-\d+-[a-f\d]{8}$/.test(runId))throw Error('Expected run ID')
const cwd=resolve(root,'tools/browser-automation')
const dir=resolve(root,'job_scraper/runs',runId)
if(!existsSync(dir))throw Error('Missing run')
const checks=[]
function run(bin,args,folder=cwd){
 const result=spawnSync(bin,args,{cwd:folder,windowsHide:true,encoding:'utf8',timeout:180000,maxBuffer:12*1024*1024})
 const output=result.stdout+'\n'+result.stderr
 const pass=output.match(/(?:ℹ|#) pass (\d+)/)?.[1]??output.match(/(\d+) pass\b/)?.[1]
 const fail=output.match(/(?:ℹ|#) fail (\d+)/)?.[1]??output.match(/(\d+) fail\b/)?.[1]
 checks.push({command:[bin,...args].join(' '),exit:result.status,passed:pass?Number(pass):undefined,failed:fail?Number(fail):undefined,tests:output.split('\n').filter(l=>/^(?:✔|✖|\(pass\)|\(fail\))/.test(l)),error:result.error?.message??(result.status?output.slice(-1500):null)})
}
run('node',['node_modules/typescript/bin/tsc','--noEmit'])
run('node',['--experimental-strip-types','--test',...readdirSync(resolve(cwd,'tests')).filter(f=>f.endsWith('.node.test.ts')).map(f=>'tests/'+f)])
run('bun',['test','tests/production-pipeline.test.ts','tests/scrape-command-router.test.ts','tests/source-discovery.test.ts'],root)
const status=checks.every(c=>c.exit===0)?'PASS':'FAIL'
writeFileSync(resolve(dir,'regression-test-results.json'),JSON.stringify({runId,mode:'OFFLINE',at:new Date(),status,checks},null,2))
console.log(status,checks.map(({exit,passed,failed,error})=>({exit,passed,failed,error})))
if(status==='FAIL')process.exitCode=1
