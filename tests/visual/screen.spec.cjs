const {test,expect}=require('@playwright/test');
for(const name of ['login','registration','lobby','settings','profile','request-form','geber-bierkopf','game-bierkopf','game-schleifer','game-schniffelkopf','game-klopfer','game-backwards','game-schafkopf','game-krawallo','game-schnauz','krawallo-teams','schafkopf-settings'])test(name,async({page},info)=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.goto('/fixtures/'+name+'.html');await page.evaluate(()=>document.fonts.ready);
 expect(await page.locator('link[rel=stylesheet]').evaluateAll(links=>links.every(link=>!!link.sheet&&link.sheet.cssRules.length>0))).toBe(true);
 expect(await page.locator('img[src]').evaluateAll(images=>images.filter(img=>img.getAttribute('src')&&!img.naturalWidth).map(img=>img.getAttribute('src')?.slice(0,80)))).toEqual([]);
 if(name.startsWith('game-')){
  const title=page.locator('#hhCurrentRoomTitle');
  if(await title.isVisible())expect(await title.evaluate(n=>getComputedStyle(n).whiteSpace)).toBe('nowrap');
 }
 const metrics=await page.evaluate(()=>{
  const scrolled=n=>{for(let p=n.parentElement;p;p=p.parentElement){const s=getComputedStyle(p),r=p.getBoundingClientRect();if(/auto|scroll/.test(s.overflowX)&&p.scrollWidth>p.clientWidth&&r.left>=-2&&r.right<=innerWidth+2)return true}return false};
  const visible=n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};
  const navs=[...document.querySelectorAll('#hhLobbyNav,.bottom-nav,#hhTournamentPlayNav')].filter(n=>visible(n)&&!n.closest('[hidden]'));
  return{width:innerWidth,height:innerHeight,visualHeight:visualViewport?.height,docWidth:document.documentElement.scrollWidth,navs:navs.map(n=>({bottom:n.getBoundingClientRect().bottom,top:n.getBoundingClientRect().top})),controls:[...document.querySelectorAll('button,input,select')].filter(visible).filter(n=>!n.closest('[hidden],.hide')).filter(n=>{const r=n.getBoundingClientRect();return (r.right>innerWidth+2||r.left< -2)&&!scrolled(n)}).map(n=>({text:n.textContent?.slice(0,30),id:n.id,cls:n.className,parent:n.parentElement.className})),stack:[...document.querySelectorAll('#play>.panel')].filter(visible).map(n=>({top:n.getBoundingClientRect().top,bottom:n.getBoundingClientRect().bottom,left:n.getBoundingClientRect().left}))};
 });
 await info.attach('geometry',{body:JSON.stringify(metrics,null,2),contentType:'application/json'});
 if(name==='krawallo-teams')expect(await page.locator('.kw-roster .extra-player-choice').evaluateAll(buttons=>buttons.every(b=>{const r=b.getBoundingClientRect(),f=b.querySelector('.hh-selection-face').getBoundingClientRect();return f.left>=r.left-1&&f.right<=r.right+1&&f.width>=55&&f.height>=55}))).toBe(true);
 if(name==='game-schnauz'){
  await expect(page.locator('.snz-player')).toHaveCount(6);await expect(page.locator('.snz-swimmer')).not.toHaveCount(0);
  expect(await page.locator('.snz-player').evaluateAll(nodes=>nodes.every(n=>n.getBoundingClientRect().height>=44))).toBe(true);
  const abort=page.locator('#hhSchnauzAbort');await expect(abort).toBeVisible();await expect(abort).toHaveText('Partie abbrechen');
  expect(await abort.evaluate(n=>{const r=n.getBoundingClientRect(),p=n.parentElement.getBoundingClientRect(),undo=n.previousElementSibling.getBoundingClientRect(),history=n.nextElementSibling.getBoundingClientRect();return r.height>=44&&r.left>=p.left&&r.right<=p.right&&r.top>=undo.bottom-1&&history.top>=r.bottom-1})).toBe(true);
 }
 if(name==='game-krawallo')expect(await page.locator('.kw-person').evaluateAll(people=>people.every(p=>{const r=p.getBoundingClientRect(),a=p.querySelector('.avatar-action').getBoundingClientRect();return a.left>=r.left-1&&a.right<=r.right+1&&a.width>=35&&a.height>=35}))).toBe(true);
 expect(errors).toEqual([]);expect(metrics.docWidth).toBeLessThanOrEqual(metrics.width+2);expect(metrics.controls).toEqual([]);
 if(['game-bierkopf','game-schleifer'].includes(name))for(let i=1;i<metrics.stack.length;i++)expect(metrics.stack[i].top).toBeGreaterThanOrEqual(metrics.stack[i-1].bottom-1);
 if(!['login','registration'].includes(name)){
  const nav=page.locator('#hhLobbyNav:visible,.bottom-nav:visible,#hhTournamentPlayNav:visible').first();await expect(nav).toBeVisible();
  const before=await nav.boundingBox();await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));const after=await nav.boundingBox();expect(Math.abs(after.y-before.y)).toBeLessThanOrEqual(2);expect(Math.abs(after.y+after.height-metrics.height)).toBeLessThanOrEqual(2);
 }
 if(name==='geber-bierkopf'){await expect(page.locator('.score-dock .hh-dealer-badge')).toBeVisible();await expect(page.locator('.hh-dealer-status')).toContainText('Spieler 1');await expect(page.locator('.hh-dealer-bar select')).toHaveCount(0);}
 if(name==='schafkopf-settings')await expect(page.locator('#hhRoomSchafTarget')).toBeVisible();
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.screenshot({path:info.outputPath(name+'.png'),fullPage:true});
});

test('V60 Spielerstatistik Geber, ohne Dropdown, keyboard and layout',async({page},info)=>{
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.goto('/fixtures/geber-profil.html');
 await page.evaluate(()=>{const d=document.querySelector('#profileDialog');if(d.open)d.close();d.showModal();});
 const modal=page.locator('#profileDialog');await expect(modal).toBeVisible();await expect(modal.getByRole('button',{name:'Als Geber auswählen'})).toBeEnabled();
 await expect(page.locator('.hh-dealer-bar select')).toHaveCount(0);
 await expect(modal).toContainText('Spieler 3');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth+2));
 await page.screenshot({path:info.outputPath('geber-profil.png')});
});
test('V60 segmented marker and reduced-motion',async({page})=>{
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.addInitScript({path:require('node:path').resolve(__dirname,'../../segmented-marker.js')});
 await page.goto('/fixtures/geber-bierkopf.html');
 const root=page.locator('#gameSegments');
 await expect(root).toHaveAttribute('data-marker-ready','true');
 const prior=await root.evaluate(el=>el.style.getPropertyValue('--marker-x'));
 await root.evaluate(el=>{const b=[...el.querySelectorAll('button')];b.forEach((v,i)=>v.setAttribute('aria-pressed',String(i===1)))});
 await expect.poll(()=>root.evaluate(el=>el.style.getPropertyValue('--marker-x'))).not.toBe(prior);
 expect(await root.evaluate(el=>getComputedStyle(el,'::before').transitionDuration)).toBe('0s');
});

test('V61 Plus, Bierkopf signed ranking, hidden colors and optional guest locality',async({page},info)=>{
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.goto('/fixtures/lobby.html');const room=page.getByRole('button',{name:'Neuen Kartabend erstellen'});await expect(room).toBeVisible();const roomStyle=await room.evaluate(b=>{const x=getComputedStyle(b);return [x.width,x.height,x.borderRadius,x.backgroundColor,x.color,x.fontSize]});
 await page.goto('/fixtures/v61-turnier-liste.html');const tour=page.getByRole('button',{name:'Neues Turnier erstellen'});await expect(tour).toBeVisible();expect(await tour.evaluate(b=>{const x=getComputedStyle(b);return [x.width,x.height,x.borderRadius,x.backgroundColor,x.color,x.fontSize]})).toEqual(roomStyle);
 await page.goto('/fixtures/v61-bierkopf-rangliste.html');const table=page.locator('.tt-ranking').first();await expect(table).toBeVisible();expect(await table.locator('tbody tr').evaluateAll(rows=>rows.map(r=>[r.children[0].textContent,r.children[4].textContent,r.children[5].textContent]))).toEqual([['1','1','+11'],['1','1','+11'],['3','0','-11'],['3','0','-11']]);await table.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('v61-rangliste.png')});
 await page.goto('/fixtures/v61-bierkopf-settings.html');await expect(page.locator('.tt-capture-colors')).toBeHidden();await expect(page.locator('#ttGame')).toHaveValue('Bierkopf');
 await page.goto('/fixtures/v61-bierkopf-gast.html');await expect(page.locator('#ttGuestlocality')).toBeVisible();expect(await page.locator('#ttGuestlocality').evaluate(x=>x.required)).toBe(false);await page.screenshot({path:info.outputPath('v61-gast.png')});
});
