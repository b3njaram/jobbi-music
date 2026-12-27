export const WEB_THEMES = ['system', 'light', 'dark'];
export const WEB_ACCENTS = [
  {id:'rose', label:'Rose', color:'#e75b86'},
  {id:'red', label:'Red', color:'#e05252'},
  {id:'orange', label:'Orange', color:'#f09242'},
  {id:'gold', label:'Gold', color:'#d5a522'},
  {id:'green', label:'Green', color:'#45a66b'},
  {id:'teal', label:'Teal', color:'#36b7a5'},
  {id:'blue', label:'Blue', color:'#5189e8'},
  {id:'violet', label:'Violet', color:'#9575df'},
  {id:'pink', label:'Pink', color:'#d86bc8'},
  {id:'slate', label:'Slate', color:'#879bad'},
];
export const DEFAULT_WEB_APPEARANCE = Object.freeze({theme:'system', accent:'rose', custom:'#e75b86'});
const isHex = value => typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value);
export function normalizeAppearance(value={}){
  return {
    theme:WEB_THEMES.includes(value.theme)?value.theme:DEFAULT_WEB_APPEARANCE.theme,
    accent:value.accent==='custom'||WEB_ACCENTS.some(a=>a.id===value.accent)?value.accent:DEFAULT_WEB_APPEARANCE.accent,
    custom:isHex(value.custom)?value.custom.toLowerCase():DEFAULT_WEB_APPEARANCE.custom,
  };
}
export function readWebAppearance(storage){
  try{return normalizeAppearance({theme:storage.getItem('jobbi-web-theme'),accent:storage.getItem('jobbi-web-accent'),custom:storage.getItem('jobbi-web-custom-accent')})}
  catch{return {...DEFAULT_WEB_APPEARANCE}}
}
export function saveWebAppearance(storage,value){
  const {theme,accent,custom}=normalizeAppearance(value);
  try{
    storage.setItem('jobbi-web-theme',theme);
    storage.setItem('jobbi-web-accent',accent);
    storage.setItem('jobbi-web-custom-accent',custom);
  }catch{/* Themes still work when persistent storage is unavailable. */}
}
export function resolveWebTheme(theme,systemDark){
  return theme==='system'?(systemDark?'dark':'light'):theme;
}
const rgb = hex => [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const mix = (hex,target,amount) => '#'+rgb(hex).map((n,i)=>Math.round(n+(rgb(target)[i]-n)*amount).toString(16).padStart(2,'0')).join('');
const luminance = hex => rgb(hex).map(n=>{const c=n/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4}).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
export function contrastRatio(a,b){
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
function contrastingColor(color,backgrounds,toward,minimum=4.5){
  for(let i=0;i<=100;i++){
    const candidate=mix(color,toward,i/100);
    if(backgrounds.every(bg=>contrastRatio(candidate,bg)>=minimum))return candidate;
  }
  return toward;
}
export function getWebPalette(appearance,systemDark){
  const {theme,accent,custom}=normalizeAppearance(appearance);
  const dark=resolveWebTheme(theme,systemDark)==='dark';
  const base=accent==='custom'?custom:WEB_ACCENTS.find(a=>a.id===accent).color;
  const bg=dark?'#0c0c0c':'#ebebeb',panel=dark?'#080808':'#f0f0f0';
  const toward=dark?'#ffffff':'#000000';
  const readable=contrastingColor(base,[bg,panel],toward,5.5);
  const soft=mix(panel,base,dark ? .13 : .09);
  return {theme:dark?'dark':'light',bg,panel,accent:contrastingColor(readable,[bg,panel,soft],toward),strong:contrastingColor(base,['#ffffff'],'#000000'),soft,artworkAccent:contrastingColor(base,['#151019'],'#ffffff',7)};
}
export function applyWebAppearance(root,appearance,systemDark){
  const normalized=normalizeAppearance(appearance);
  const palette=getWebPalette(normalized,systemDark);
  root.dataset.jobbiWeb='true';
  root.dataset.jobbiTheme=palette.theme;
  root.dataset.jobbiAccent=normalized.accent;
  for(const [key,value] of Object.entries({'--jb-accent':palette.accent,'--jb-accent-strong':palette.strong,'--jb-soft':palette.soft,'--jb-artwork-accent':palette.artworkAccent})){
    root.style.setProperty(key,value);
  }
  return palette;
}
