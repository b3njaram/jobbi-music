import React from 'react';
import {Check, Monitor, Moon, Sun, RotateCcw} from 'lucide-react';
import {useLanguage} from './i18n.jsx';
import {DEFAULT_WEB_APPEARANCE,WEB_ACCENTS} from './web-appearance.js';

const modes=[
  {id:'system',label:'System',icon:Monitor},
  {id:'light',label:'Light',icon:Sun},
  {id:'dark',label:'Dark',icon:Moon},
];
function ThemePreview({mode}){
  return <span className={'appearance-preview preview-'+mode} aria-hidden="true">
    <span className="preview-sidebar"><i/><i/><i/></span>
    <span className="preview-content"><i/><span className="preview-albums"><b/><b/><b/></span><i/></span>
    <span className="preview-player"><b/><i/></span>
  </span>;
}
export default function WebAppearance({appearance,onChange}){
  const {trUi}=useLanguage();
  const update=patch=>onChange({...appearance,...patch});
  return <section className="admin-card web-appearance" aria-labelledby="appearance-title">
    <div className="appearance-header">
      <div><h2 id="appearance-title">{trUi('Appearance')}</h2><p>{trUi('Make Jobbi Music yours. Changes are saved in this browser.')}</p></div>
      <button type="button" className="ghost-button appearance-reset" onClick={()=>onChange({...DEFAULT_WEB_APPEARANCE})}><RotateCcw size={15}/>{trUi('Reset appearance')}</button>
    </div>
    <fieldset className="appearance-field" id="web-theme">
      <legend>{trUi('Theme')}</legend>
      <div className="appearance-modes">{modes.map(mode=><label className="appearance-mode" key={mode.id}>
        <input type="radio" name="jobbi-theme" value={mode.id} checked={appearance.theme===mode.id} onChange={()=>update({theme:mode.id})}/>
        <span className="appearance-mode-card"><ThemePreview mode={mode.id}/><span className="appearance-mode-name"><mode.icon size={15}/>{trUi(mode.label)}{appearance.theme===mode.id&&<Check size={16} className="appearance-check" aria-hidden="true"/>}</span></span>
      </label>)}</div>
    </fieldset>
    <fieldset className="appearance-field" id="web-accent">
      <legend>{trUi('Accent color')}</legend>
      <div className="appearance-colors">{WEB_ACCENTS.map(accent=><label className="appearance-swatch" key={accent.id}>
        <input type="radio" name="jobbi-accent" value={accent.id} checked={appearance.accent===accent.id} onChange={()=>update({accent:accent.id})}/>
        <span className="appearance-swatch-chip" style={{'--swatch':accent.color}}>{appearance.accent===accent.id&&<Check size={17} aria-hidden="true"/>}</span>
        <span>{trUi(accent.label)}</span>
      </label>)}</div>
      <div className="appearance-custom">
        <label className="appearance-custom-radio"><input type="radio" name="jobbi-accent" value="custom" checked={appearance.accent==='custom'} onChange={()=>update({accent:'custom'})}/>{trUi('Custom color')}</label>
        <input className="appearance-picker" type="color" aria-label={trUi('Pick custom accent color')} value={appearance.custom} onChange={e=>update({accent:'custom',custom:e.target.value})}/>
        <span className="appearance-hex">{appearance.custom.toUpperCase()}</span>
      </div>
    </fieldset>
  </section>;
}
