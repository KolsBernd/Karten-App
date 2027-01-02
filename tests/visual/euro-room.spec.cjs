const {test,expect}=require('@playwright/test');
async function start(page){const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());await page.goto('/fixtures/euro-room.html');await expect.poll(()=>page.evaluate(()=>!!window.testEuroReady)).toBe(true);return errors;}
const view=page=>page.locator('#hhEuroRoom');
test('Euro inline: Eintragen, Einstellungen sperren, bestätigte Schlussrechnung',async({page},info)=>{
 const errors=await start(page),root=view(page);await expect(root).toBeVisible();await expect(page.locator('iframe')).toHaveCount(0);await expect(root.getByRole('button',{name:'Einstellungen',exact:true})).toBeVisible();
 await root.getByRole('button',{name:'Einstellungen',exact:true}).click();const settings=root.getByRole('dialog',{name:'Euro-Spieleinstellungen'});await expect(settings).toBeVisible();await expect(settings.getByRole('columnheader',{name:'Punkte',exact:true})).toHaveCount(0);await expect(settings.getByText('Nur bei Ramsch',{exact:true})).toBeVisible();await expect(settings.locator('[data-option="Ramsch"] img')).toHaveAttribute('src','cards/euro-ramsch.svg');await expect(settings.locator('[data-option="Solo"] img')).toHaveAttribute('src','cards/euro-solo.svg');
 await page.waitForTimeout(6500);await expect(settings).toBeVisible();await settings.getByRole('button',{name:'Zurück',exact:true}).click();
 await root.getByRole('button',{name:'Partie eintragen',exact:true}).click();await expect(root.getByRole('button',{name:'Einstellungen',exact:true})).toHaveCount(0);await expect(root.locator('.score')).toContainText('0,60');const picker=page.locator('.game-switch'),euro=picker.locator('#hhEuroDummy'),ordinary=picker.locator('#gameSegments button[data-game]');await expect(picker).toBeVisible();await expect(picker).toHaveClass(/hh-euro-picker-locked/);await expect(euro).toBeVisible();await expect(euro).toHaveAttribute('aria-pressed','true');await expect(picker.locator('button[aria-pressed="true"]')).toHaveCount(1);for(const b of await ordinary.all())await expect(b).toBeHidden();const bounds=await euro.boundingBox();expect(bounds.height).toBeGreaterThanOrEqual(44);
 await root.getByRole('button',{name:'Abrechnung',exact:true}).click();await page.locator('#testNo').click();await expect(root.getByRole('heading',{name:'Schlussrechnung',exact:true})).toHaveCount(0);
 await root.getByRole('button',{name:'Abrechnung',exact:true}).click();await page.locator('#testYes').click();await expect(root.getByRole('heading',{name:'Schlussrechnung',exact:true}).first()).toBeVisible();await expect(root.locator('.transfer')).toHaveCount(3);await expect(root.getByRole('button',{name:'Einstellungen',exact:true})).toBeVisible();await expect(picker).not.toHaveClass(/hh-euro-picker-locked/);await expect(euro).toBeVisible();for(const b of await ordinary.all())await expect(b).toBeVisible();
 await page.locator('#testRanks').click();await expect(page.locator('#hhEuroRoomRanks')).toContainText('0,60');await expect(page.locator('#hhEuroRoomRanks')).toContainText('Nur dieser Raum');await page.locator('#testHistory').click();await expect(page.locator('#hhEuroRoomHistory details')).toHaveCount(1);
 await page.locator('#testPlay').click();await root.getByRole('button',{name:'Neue Abrechnung',exact:true}).click();await expect(root.locator('.score')).toContainText('0,00');await expect(root.getByRole('button',{name:'Einstellungen',exact:true})).toBeVisible();
 const size=await page.evaluate(()=>({width:innerWidth,doc:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+2&&e.getBoundingClientRect().width>0).slice(0,12).map(e=>({tag:e.tagName,id:e.id,cls:String(e.className),right:Math.round(e.getBoundingClientRect().right),width:Math.round(e.getBoundingClientRect().width)}))}));expect(size.doc,JSON.stringify(size)).toBeLessThanOrEqual(size.width+2);expect(errors).toEqual([]);
});
test('Euro: kompakte Einstellungen und Ramsch-Symbole',async({page},info)=>{
 await start(page);const root=view(page);await root.getByRole('button',{name:'Einstellungen',exact:true}).click();const settings=root.getByRole('dialog');await settings.getByRole('checkbox',{name:'Ramsch freigeben',exact:true}).check();await expect(settings.getByRole('checkbox',{name:'Kreuzspiel freigeben',exact:true})).not.toBeChecked();
 await settings.getByRole('button',{name:'Einstellungen speichern',exact:true}).click();await root.getByRole('button',{name:'Ramsch',exact:true}).click();await expect(root.getByRole('heading',{name:'Jungfrau · nur bei Ramsch',exact:true})).toBeVisible();await expect(root.locator('.games img[src="cards/euro-ramsch.svg"]')).toBeVisible();
 await page.locator('#testTheme').click();await expect(root).toHaveAttribute('data-theme','dark');
});

test('Euro: bestätigte Mitglieder lesen ohne Schreibrechte',async({page})=>{
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());await page.goto('/fixtures/euro-room.html#reader');await expect.poll(()=>page.evaluate(()=>!!window.testEuroReady)).toBe(true);const root=view(page);await expect(root).toBeVisible();await expect(root.getByText('Nur freigeschaltete Mitglieder dieses Raums können Ergebnisse eintragen und abrechnen.',{exact:true})).toBeVisible();await expect(root.getByRole('button',{name:'Partie eintragen',exact:true})).toHaveCount(0);await expect(root.getByRole('button',{name:'Abrechnung',exact:true})).toHaveCount(0);await expect(root.locator('.score')).toContainText('0,60');
});

test('Euro: veraltete Bestätigung und Einstellungen überschreiben nichts',async({page})=>{
 await start(page);const root=view(page);await root.getByRole('button',{name:'Einstellungen',exact:true}).click();const settings=root.getByRole('dialog');await page.evaluate(()=>window.testEuroPeerConfigure());await expect(settings).toBeVisible();await settings.getByRole('button',{name:'Einstellungen speichern',exact:true}).click();await expect(settings.getByRole('alert')).toContainText('zwischenzeitlich geändert');expect(await page.evaluate(()=>window.testEuroState().current.config.Solo.cents)).toBe(30);await settings.getByRole('button',{name:'Zurück',exact:true}).click();
 await root.getByRole('button',{name:'Partie eintragen',exact:true}).click();await root.getByRole('button',{name:'Abrechnung',exact:true}).click();await page.evaluate(()=>window.testEuroPeerAdd());await page.locator('#testYes').click();expect(await page.evaluate(()=>window.testEuroState().current.closed)).toBe(false);await expect(root.locator('.status')).toContainText('erneut prüfen');
 await root.getByRole('button',{name:'Abrechnung',exact:true}).click();await page.locator('#testYes').click();expect(await page.evaluate(()=>window.testEuroState().current.closed)).toBe(true);expect(await page.evaluate(()=>window.testEuroState().current.transfers.length)).toBe(2);
});

test('V60 Euro profile dealer and undo',async({page})=>{
 await page.addInitScript({path:require('node:path').resolve(__dirname,'../../dealer-rotation.js')});
 const errors=await start(page),root=view(page);
 await root.getByRole('button',{name:'Statistik von Clara Test anzeigen'}).click();
 const dlg=root.getByRole('dialog',{name:'Spielerstatistik · Schafkopf (€)'});await expect(dlg).toBeVisible();await expect(dlg).toContainText('Clara Test');
 await dlg.getByRole('button',{name:'Als Geber auswählen'}).click();
 await expect(root.locator('.hh-is-dealer')).toHaveAttribute('data-dealer-player','3');
 await root.getByRole('button',{name:'Partie eintragen',exact:true}).click();
 await expect(root.locator('.hh-is-dealer')).toHaveAttribute('data-dealer-player','4');
 await root.getByRole('button',{name:'Letzte Partie zurücknehmen',exact:true}).click();await page.locator('#testYes').click();
 await expect(root.locator('.hh-is-dealer')).toHaveAttribute('data-dealer-player','3');expect(errors).toEqual([]);
});
test('V60 Euro reader profile has no dealer action',async({page})=>{
 await page.addInitScript({path:require('node:path').resolve(__dirname,'../../dealer-rotation.js')});
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());await page.goto('/fixtures/euro-room.html#reader');await expect.poll(()=>page.evaluate(()=>!!window.testEuroReady)).toBe(true);
 const root=view(page);await root.getByRole('button',{name:'Statistik von Clara Test anzeigen'}).click();const dlg=root.getByRole('dialog',{name:'Spielerstatistik · Schafkopf (€)'});await expect(dlg).toBeVisible();await expect(dlg.getByRole('button',{name:'Als Geber auswählen'})).toHaveCount(0);
});
