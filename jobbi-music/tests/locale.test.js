import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ES,translateUi} from '../src/locale.js';

test('every explicit literal UI translation has a Spanish catalog entry',()=>{
  const components=['main.jsx','NowPlaying.jsx','PlaylistTools.jsx','PlaylistTransfer.jsx','SocialSpace.jsx','EqualizerPanel.jsx'];
  for(const component of components){
    const source=readFileSync(new URL('../src/'+component,import.meta.url),'utf8');
    for(const m of source.matchAll(/\btrUi\((['"])([^'"\n]+)\1\)/g)){
      assert.ok(Object.hasOwn(ES,m[2]),component+': missing '+m[2]);
      assert.ok(ES[m[2]].trim(),component+': empty '+m[2]);
    }
  }
});
test('known dynamic messages translate without modifying opaque diagnostic content',()=>{
  assert.equal(translateUi('es','Good morning'),'Buenos días');
  assert.equal(translateUi('es','Queue failed: Failed to fetch'),'Falló la cola: No se pudo conectar');
  assert.equal(translateUi('es','Queue failed: upstream code 502'),'Falló la cola: upstream code 502');
  assert.equal(translateUi('en','Good morning'),'Good morning');
  assert.equal(translateUi('es','Unrecognized source diagnostic 123'),'Unrecognized source diagnostic 123');
  assert.equal(translateUi('es',null),null);
});
