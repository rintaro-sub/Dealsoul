import {useEffect,useState} from 'react';
type InstallPrompt=Event & {prompt:()=>Promise<void>;userChoice:Promise<{outcome:string}>};
export function useInstallApp(){
 const [prompt,setPrompt]=useState<InstallPrompt|null>(null),[status,setStatus]=useState(''),[installed,setInstalled]=useState(()=>window.matchMedia?.('(display-mode: standalone)').matches ?? false);
 useEffect(()=>{
  const ready=(e:Event)=>{e.preventDefault();setPrompt(e as InstallPrompt);};
  const complete=()=>{setPrompt(null);setInstalled(true);setStatus('インストールしました。ホーム画面の Dealsoul から起動できます。');};
  window.addEventListener('beforeinstallprompt',ready);window.addEventListener('appinstalled',complete);
  return()=>{window.removeEventListener('beforeinstallprompt',ready);window.removeEventListener('appinstalled',complete);};
 },[]);
 return {prompt,setPrompt,status,setStatus,installed};
}
export default function InstallApp({prompt,setPrompt,status,setStatus,installed}:ReturnType<typeof useInstallApp>){
 const [installing,setInstalling]=useState(false);
 async function install(){
  if(!prompt || installing)return;
  setPrompt(null);setInstalling(true);setStatus('');
  try{await prompt.prompt();const choice=await prompt.userChoice;if(choice.outcome==='dismissed')setStatus('インストールを見送りました。Chrome のメニューからいつでも追加できます。');}
  catch{setStatus('ブラウザのメニューからインストールしてください。');}
  finally{setInstalling(false);}
 }
 return <section className="panel install-app"><h2>アプリとして使う</h2>{installed?<p>Dealsoul はアプリとして利用できます。</p>:<><p>Android の Chrome は右上の ⋮ →「ホーム画面に追加」→「インストール」から追加できます。iPhone / iPad は Safari の共有メニュー →「ホーム画面に追加」。表示はブラウザによって異なります。</p>{(prompt||installing)&&<button className="primary" disabled={installing} onClick={()=>void install()}>{installing?'インストールを確認中…':'Dealsoul をインストール'}</button>}</>}<p>プレイには通信が必要です。ホーム画面のアイコンから専用ウィンドウで起動できます。</p>{status&&<p role="status">{status}</p>}</section>;
}
