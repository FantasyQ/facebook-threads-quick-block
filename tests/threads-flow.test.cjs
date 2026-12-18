const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');

// Exercise the complete native-flow state machine, with independently delayed
// dialog content and server-result toasts. No live accounts or network calls.
function setup({mismatch=false,missingOption=false,delay=400,oldToast=false,result=true,changeActor=false}={}) {
 const listeners=new Map();let clock=0,stage='post',openedAt=0,submitted=0,actor='viewer';
 const element=(text='',extra={})=>({textContent:text,isConnected:true,getClientRects:()=>[{}],closest:()=>null,getAttribute:()=>null,...extra});
 const time=element();
 const link=element('alice',{href:'https://www.threads.com/@alice'});
 const post=element('',{href:'https://www.threads.com/@alice/post/test',querySelector:s=>s==='time'?time:null});
 const menuButton=element('',{getAttribute:n=>n==='aria-label'?'更多':null,click:()=>{stage='menu';}});
 const root=element('',{querySelectorAll:s=>s==='a[href]'?[link,post]:s.includes('aria-haspopup')?[menuButton]:[]});
 const option=element(missingOption?'限制':'封鎖',{click:()=>{stage='dialog';openedAt=clock;}});
 const menu=element('',{querySelectorAll:()=>[option]});
 const title=element();
 let statuses=oldToast?[element('已封鎖')]:[];
 const confirm=element('封鎖',{click:()=>{submitted++;stage='done';if(result)statuses.push(element('已封鎖'));}});
 const dialog=element('',{querySelector:()=>{title.textContent=clock-openedAt<delay?'':`封鎖${mismatch?'alice2':'alice'}？`;return title;},querySelectorAll:()=>clock-openedAt<delay?[]:[confirm]});
 const doc={
  querySelectorAll:s=>{
   if(s==='nav a[href],[role="navigation"] a[href]')return [element('',{href:`https://www.threads.com/@${actor}`,getAttribute:n=>n==='aria-label'?'個人檔案':null})];
   if(s==='[role="dialog"],[role="menu"]')return [];
   if(s==='[role="menu"]')return stage==='menu'?[menu]:[];
   if(s==='[role="dialog"]')return stage==='dialog'?[dialog]:[];
   if(s==='[role="status"],[role="alert"]')return statuses;
   return [];
  },addEventListener:(n,f)=>listeners.set(n,f),removeEventListener:n=>listeners.delete(n)
 };
 const context=vm.createContext({module:{exports:{}},URL,location:{href:'https://www.threads.com/'},getComputedStyle:()=>({visibility:'visible'})});
 vm.runInContext(fs.readFileSync(require.resolve('../extension/threads.js'),'utf8'),context);
 const client=context.module.exports.createClient({doc,now:()=>clock,sleep:async ms=>{clock+=ms;if(changeActor&&stage==='dialog')actor='different';}});
 const run=()=>client.block(link.href,{name:'alice',url:link.href,root,actor:'https://www.threads.com/@viewer'});
 return {run,submitted:()=>submitted,clock:()=>clock,listeners};
}
test('Threads waits for initially empty title and controls before confirming exactly once',async()=>{
 const h=setup({delay:500});assert.equal((await h.run()).ok,true);assert.equal(h.submitted(),1);assert.ok(h.clock()>=500);assert.equal(h.listeners.size,0);
});
test('Threads new generic success toast is accepted even while previous identical toast remains',async()=>{
 const h=setup({oldToast:true});await h.run();assert.equal(h.submitted(),1);
});
test('Threads an old toast alone never confirms a failed or unknown mutation',async()=>{
 const h=setup({oldToast:true,result:false});await assert.rejects(h.run(),/未能確認/);assert.equal(h.submitted(),1);assert.equal(h.listeners.size,0);
});
test('Threads populated menu without block explains missing action without submitting',async()=>{
 const h=setup({missingOption:true});await assert.rejects(h.run(),/未提供「封鎖」/);assert.equal(h.submitted(),0);assert.ok(h.clock()>=600);assert.ok(h.clock()<12000);
});
test('Threads wrong target and login change fail before the final click',async()=>{
 for(const options of [{mismatch:true},{changeActor:true}]){const h=setup(options);await assert.rejects(h.run(),/帳號不符|登入身分/);assert.equal(h.submitted(),0);assert.equal(h.listeners.size,0);}
});
test('Threads missing dialog content times out with the exact stage and never submits',async()=>{
 const h=setup({delay:20000});await assert.rejects(h.run(),/載入封鎖確認視窗/);assert.equal(h.submitted(),0);
});
