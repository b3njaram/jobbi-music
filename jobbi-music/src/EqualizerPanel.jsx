import React from 'react';
import {BANDS,PRESETS,setPreset,normalizeEQ} from './equalizer.js';
import {useLanguage} from './i18n.jsx';
export default function EqualizerPanel({value,onChange,error}){
  const {trUi}=useLanguage();
  return <section className="admin-card equalizer-panel" aria-label={trUi("Equalizer")}>
    <div className="settings-row"><h2>{trUi("Equalizer")}</h2><label className="eq-enable"><input type="checkbox" checked={value.enabled} onChange={e=>onChange({...value,enabled:e.target.checked})}/> {trUi("Enable equalizer")}</label></div>
    <div className="settings-row"><label htmlFor="eq-preset">{trUi("Preset")}</label><select id="eq-preset" value={value.preset} onChange={e=>onChange(setPreset(value,e.target.value))}>{Object.keys(PRESETS).map(name=><option key={name} value={name}>{trUi(name)}</option>)}{value.preset==='Custom'&&<option value="Custom">{trUi("Custom")}</option>}</select></div>
    <div className="eq-bands">{BANDS.map((frequency,i)=><label className="eq-band" key={frequency}><span>{frequency>=1000?frequency/1000+' kHz':frequency+' Hz'}</span><input type="range" min="-12" max="12" step="1" aria-label={frequency+' Hz'} value={value.gains[i]} onChange={e=>onChange(normalizeEQ({enabled:true,gains:value.gains.map((gain,n)=>n===i?Number(e.target.value):gain)}))}/><output>{value.gains[i]>0?'+':''}{value.gains[i]} dB</output></label>)}</div>
    <button type="button" className="ghost-button" onClick={()=>onChange(setPreset(value,'Flat'))}>{trUi("Reset to flat")}</button>
    <p>{trUi("Changes apply to playback on this device. Automatic headroom reduces clipping.")}</p>{error&&<p role="status">{error}</p>}
  </section>;
}
