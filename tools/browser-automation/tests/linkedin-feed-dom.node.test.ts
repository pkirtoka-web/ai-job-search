import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { linkedInFeedScript } from '../src/linkedin-feed-dom.ts'

const name = 'Мария Примерова-Тестова'
const body = 'Открыта вакансия СТО!\nНужен опыт банковского ИТ.'
const link = {innerText:name,href:'https://www.linkedin.com/in/example/'}
const reaction = {innerText:'Other reader',href:'https://www.linkedin.com/in/reader/'}

function examplePage() {
  const pane = {scrollTop:0,scrollHeight:900,clientHeight:300,parentElement:null}
  const row = {
    innerText:['Feed post','Other reader likes this',name,' • 2nd','Executive search','10h •','Follow',body,'… more','Show translation','12'].join('\n'),
    parentElement:pane,
    closest:()=>null, contains:()=>false, getAttribute:()=>null,
    querySelectorAll:(s:string)=>s==='a[href]'?[reaction,link]:[],
  }
  const heading = {innerText:'Feed post',closest:()=>row}
  const classic = {
    ...row,innerText:'Second author\n2d •\nOrdinary post',
    getAttribute:(s:string)=>s==='data-urn'?'urn:li:activity:12345':null,
    querySelectorAll:(s:string)=>s.startsWith('.update-components-actor__name')?[{innerText:'Second author'}]:[],
  }
  const recommended = {...row,innerText:'Feed post\nRecommended for you\nExample profile'}
  let more = 0
  const button = {getClientRects:()=>[{}],getAttribute:()=>null,innerText:'Show more posts',click:()=>{more++}}
  const root = {
    querySelectorAll:(s:string)=>s.startsWith('h1,h2')?[heading]:s.startsWith('article,')?[classic,recommended]:
      s==='button'?[{...button,innerText:'Follow',click:()=>assert.fail('unexpected click')},button]:[],
  }
  const document = {title:'Feed',querySelector:(s:string)=>s.startsWith('main')?root:null,scrollingElement:{scrollTop:0}}
  const location = new URL('https://www.linkedin.com/feed/foryou/')
  const read = (scroll=false) => runInNewContext('('+linkedInFeedScript(scroll)+')()', {
    document,location,getComputedStyle:()=>({overflowY:'auto'}),setTimeout:(fn:()=>void)=>fn(),
  })
  return {read,location,pane,more:()=>more}
}

test('rendered cards keep the publisher and body separate from reactions and recommendations',async()=>{
  const {read,pane}=examplePage()
  const first=await read()
  assert.equal(pane.scrollTop,0)
  assert.equal(first.posts.length,2)
  const modern=first.posts.find((p:any)=>p.authorFullName===name)
  assert.equal(modern.authorProfileUrl,link.href)
  assert.equal(modern.body,body)
  assert.equal(modern.originalPostUrl,null)
  assert.equal(modern.publicationDateRaw,'10h')
  assert.match(modern.text,/likes this/)
  assert.ok(first.posts.some((p:any)=>p.urn==='urn:li:activity:12345'&&p.authorFullName==='Second author'))
})

test('scroll the inner column, advance only the load-more button and stop on a challenge',async()=>{
  const {read,pane,location,more}=examplePage()
  assert.equal((await read(true)).moved,true)
  assert.equal(pane.scrollTop,300)
  assert.equal((await read(true)).atBottom,true)
  await read(true)
  assert.equal(more(),1)
  location.pathname='/checkpoint/challenge/'
  const blocked=await read(true)
  assert.equal(blocked.blocked,true)
  assert.equal(blocked.posts.length,0)
  assert.equal(more(),1)
})
