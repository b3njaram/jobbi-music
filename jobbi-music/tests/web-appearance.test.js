import test from 'node:test';
import assert from 'node:assert/strict';
import {WEB_ACCENTS,DEFAULT_WEB_APPEARANCE,normalizeAppearance,readWebAppearance,saveWebAppearance,resolveWebTheme,getWebPalette,contrastRatio,applyWebAppearance} from '../src/web-appearance.js';
test('appearance preserves existing browser choices and validates invalid values',()=>{
  const map=new Map([['jobbi-web-theme','dark'],['jobbi-web-accent','teal']]);
  const storage={getItem:key=>map.get(key),setItem:(key,value)=>map.set(key,value)};
  assert.deepEqual(readWebAppearance(storage),{theme:'dark',accent:'teal',custom:DEFAULT_WEB_APPEARANCE.custom});
  saveWebAppearance(storage,{theme:'light',accent:'custom',custom:'#12ABEF'});
  assert.deepEqual(readWebAppearance(storage),{theme:'light',accent:'custom',custom:'#12abef'});
  assert.deepEqual(normalizeAppearance({theme:'invalid',accent:'unknown',custom:'url(x)'}),DEFAULT_WEB_APPEARANCE);
  assert.deepEqual(readWebAppearance(undefined),DEFAULT_WEB_APPEARANCE);
});
test('system follows OS, explicit appearance does not',()=>{
  assert.equal(resolveWebTheme('system',true),'dark');
  assert.equal(resolveWebTheme('system',false),'light');
  assert.equal(resolveWebTheme('dark',false),'dark');
  assert.equal(resolveWebTheme('light',true),'light');
});
test('all built-in colors and extreme custom colors remain readable in both modes',()=>{
  for(const theme of ['dark','light']){
    for(const accent of [...WEB_ACCENTS.map(a=>a.id),'custom']){
      for(const custom of ['#ffffff','#000000','#ffff00','#0000ff']){
        const p=getWebPalette({theme,accent,custom},false);
        for(const background of [p.bg,p.panel,p.soft])assert.ok(contrastRatio(p.accent,background)>=4.5,theme+' '+accent);
        assert.ok(contrastRatio(p.strong,'#ffffff')>=4.5,theme+' '+accent+' button');
      }
    }
  }
});
test('applies palette variables and resolved theme to root',()=>{
  const properties=new Map();
  const root={dataset:{},style:{setProperty:(key,value)=>properties.set(key,value)}};
  const result=applyWebAppearance(root,{theme:'system',accent:'custom',custom:'#1496ff'},true);
  assert.deepEqual(root.dataset,{jobbiWeb:'true',jobbiTheme:'dark',jobbiAccent:'custom'});
  assert.equal(properties.get('--jb-accent'),result.accent);
  assert.equal(properties.get('--jb-accent-strong'),result.strong);
  assert.equal(properties.get('--jb-soft'),result.soft);
});
