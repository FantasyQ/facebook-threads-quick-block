/* Threads adapter: validate author/header, then use the site's native block flow. */
(() => {
  const normalize=text=>String(text||'').replace(/\s+/g,' ').trim();
  function profileURL(raw,base='https://www.threads.com') {
    try {const u=new URL(raw,base);if(u.protocol!=='https:'||!['www.threads.com','www.threads.net','threads.com','threads.net'].includes(u.hostname)||u.port||u.username||u.password)return null;
      const match=/^\/@([a-zA-Z0-9._]+)\/?$/.exec(u.pathname);return match?`${u.origin}/@${match[1].toLowerCase()}`:null;
    } catch{return null;}
  }
  function confirmationMatches(title,name) {return [`封鎖${name}？`,`封鎖 ${name}？`,`Block ${name}?`,`Block @${name}?`].includes(normalize(title));}
  function successMatches(text,name) {
    text=normalize(text);
    return ['已封鎖','已封鎖。',`已封鎖${name}`,`已封鎖 ${name}`,`已封鎖「${name}」。`,`${name}已封鎖`,`${name} blocked`,`Blocked ${name}`].includes(text);
  }
  function confirmation(doc,name) {
    const dialogs=[...doc.querySelectorAll('[role="dialog"]')].filter(visible);
    if(dialogs.length!==1)return null;
    const dialog=dialogs[0],title=normalize(dialog.querySelector('h1,h2,h3,[role="heading"]')?.textContent);
    // Threads mounts an empty dialog before loading its title and controls.
    if(!title)return null;
    if(!confirmationMatches(title,name))throw Error('Threads 確認視窗的帳號不符，已停止。');
    const buttons=[...dialog.querySelectorAll('button,[role="button"]')].filter(el=>visible(el)&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&['封鎖','Block'].includes(normalize(el.textContent)));
    return buttons.length===1?{dialog,button:buttons[0]}:null;
  }
  const visible=el=>el?.isConnected&&el.getClientRects().length>0&&!el.closest('[aria-hidden="true"]')&&getComputedStyle(el).visibility!=='hidden';
  function moreButtons(root) {return [...root.querySelectorAll('[role="button"][aria-haspopup="menu"],button[aria-haspopup="menu"]')].filter(el=>['更多','More'].includes(el.getAttribute('aria-label')||el.querySelector('svg title')?.textContent||el.querySelector('svg')?.getAttribute('title')));}
  function author(root) {
    const menus=moreButtons(root);if(menus.length!==1)return null;
    const candidates=[...root.querySelectorAll('a[href]')].map(link=>({link,url:profileURL(link.href),name:normalize(link.textContent)})).filter(p=>p.url&&p.name===new URL(p.url).pathname.slice(2));
    if(candidates.length!==1)return null;
    const person=candidates[0];
    const posts=[...root.querySelectorAll('a[href]')].filter(a=>{try{const u=new URL(a.href);return u.origin===new URL(person.url).origin&&u.pathname.startsWith(`/@${person.name}/post/`)&&a.querySelector('time');}catch{return false;}});
    return posts.length===1?{...person,menu:menus[0],root}:null;
  }
  function headers(doc) {
    const result=new Set();
    for(const menu of moreButtons(doc))for(let root=menu.parentElement,n=0;root&&n<9;root=root.parentElement,n++) {
      if(root.matches('nav,[role="navigation"]'))break;
      if(author(root)){result.add(root);break;}
    }
    return [...result];
  }
  function credentials(doc) {
    const links=[...doc.querySelectorAll('nav a[href],[role="navigation"] a[href]')].filter(a=>/^(個人檔案|Profile)( 個人檔案| Profile)?$/.test(normalize(a.getAttribute('aria-label')||a.textContent))||a.querySelector('svg[title="個人檔案"],svg[title="Profile"],svg[aria-label="個人檔案"],svg[aria-label="Profile"]'));
    const urls=[...new Set(links.map(a=>profileURL(a.href)).filter(Boolean))];
    if(urls.length!==1)throw Error('無法確認 Threads 登入帳號，請重新整理並確認已登入。');
    return {actor:urls[0]};
  }
  function createClient({doc,now=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}) {
    async function block(url,person) {
      const current=author(person.root);
      if(!current||current.url!==url||current.name!==person.name||!visible(current.menu))throw Error('此留言已離開畫面或作者已改變，請回到留言後重試。');
      if(credentials(doc).actor===url)throw Error('不能封鎖目前登入的帳號。');
      if([...doc.querySelectorAll('[role="dialog"],[role="menu"]')].some(visible))throw Error('請先關閉 Threads 的選單或對話框，再繼續佇列。');
      const startURL=location.href;let interrupted=false,submitted=false,stage='開啟選單';
      const input=event=>{if(event.isTrusted&&!event.composedPath().some(el=>el?.id==='fbqb-queue'||el?.classList?.contains('fbqb-button')))interrupted=true;};
      doc.addEventListener('pointerdown',input,true);doc.addEventListener('keydown',input,true);
      const check=()=>{if(interrupted||location.href!==startURL)throw Error('操作已中斷；請確認封鎖狀態後再繼續。');};
      const wait=async read=>{
        const deadline=now()+12000;
        for(;;){check();const value=read();if(value)return value;if(now()>deadline)throw Error(submitted?'未能確認 Threads 封鎖結果，請先查看封鎖名單。':`Threads 在「${stage}」階段逾時，佇列已暫停。`);await sleep(100);}
      };
      try {
        current.menu.click();
        let menuSignature='',menuChangedAt=now();
        const option=await wait(()=>{
          const menus=[...doc.querySelectorAll('[role="menu"]')].filter(visible);
          if(menus.length!==1)return null;
          const items=[...menus[0].querySelectorAll('[role="menuitem"]')].filter(visible);
          const list=items.filter(el=>['封鎖','Block'].includes(normalize(el.textContent)));
          if(list.length===1)return list[0];
          const signature=items.map(el=>normalize(el.textContent)).join('\n');
          if(signature!==menuSignature){menuSignature=signature;menuChangedAt=now();}
          if(items.length&&!list.length&&now()-menuChangedAt>=600)throw Error('Threads 此貼文選單未提供「封鎖」（例如已追蹤的帳號）；請到對方個人檔案使用原生封鎖功能。');
          return null;
        });
        stage='載入封鎖確認視窗';
        check();option.click();
        const confirmed=await wait(()=>confirmation(doc,person.name));
        const statuses=()=>[...doc.querySelectorAll('[role="status"],[role="alert"]')];
        // A previous person's generic "已封鎖" toast must not suppress a new
        // identical toast on a different node, or count as this request's success.
        const before=new Map(statuses().map(el=>[el,normalize(el.textContent)]));check();
        if(credentials(doc).actor!==person.actor)throw Error('登入身分已改變，已停止。');
        // Re-check the exact dialog immediately before the consequential click.
        const ready=confirmation(doc,person.name);
        if(!ready||ready.dialog!==confirmed.dialog||ready.button!==confirmed.button)throw Error('Threads 確認視窗已改變，已停止。');
        submitted=true;ready.button.click();
        await wait(()=>statuses().some(el=>visible(el)&&before.get(el)!==normalize(el.textContent)&&successMatches(el.textContent,person.name)));
        return {ok:true};
      } finally {doc.removeEventListener('pointerdown',input,true);doc.removeEventListener('keydown',input,true);}
    }
    return {block,resolve:async raw=>{const url=profileURL(raw);if(!url)throw Error('請開啟 Threads 個人檔案。');return url;}};
  }
  const api={profileURL,confirmationMatches,successMatches,confirmation,author,headers,credentials,createClient};
  if(typeof module!=='undefined')module.exports=api;else globalThis.FBQuickBlockThreads=api;
})();
