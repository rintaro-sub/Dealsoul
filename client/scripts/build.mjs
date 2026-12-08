import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,cpSync,chmodSync,rmSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
let temporary;
function run(command,args){const result=spawnSync(command,args,{stdio:'inherit'});if(result.error)throw result.error;if(result.status!==0)throw new Error(`Build command exited ${result.status}`);}
try {
 // Native TypeScript 7 may be installed on filesystems that cannot retain +x.
 // Stage its libraries with it; no downloads, global mutations, or shell needed.
 if(process.platform==='linux' && process.arch==='arm64'){
  temporary=mkdtempSync(path.join(tmpdir(),'dealsoul-tsc-'));
  const library=path.dirname(require.resolve('@typescript/typescript-linux-arm64/package.json'))+'/lib';
  cpSync(library,temporary,{recursive:true});
  const executable=path.join(temporary,'tsc');chmodSync(executable,0o755);run(executable,['-b']);
 }else run(process.execPath,[path.join(path.dirname(require.resolve('typescript/package.json')),'bin/tsc'),'-b']);
 run(process.execPath,[path.join(path.dirname(require.resolve('vite/package.json')),'bin/vite.js'),'build']);
 const dist=path.resolve('dist');
 const hash=createHash('sha256');
 for(const name of readdirSync(path.join(dist,'assets')).sort())hash.update(readFileSync(path.join(dist,'assets',name)));
 for(const name of ['index.html','offline.html','manifest.webmanifest','install.js','sw.js',...readdirSync(path.join(dist,'icons')).sort().map(name=>'icons/'+name)])hash.update(readFileSync(path.join(dist,name)));
 const worker=path.join(dist,'sw.js');writeFileSync(worker,readFileSync(worker,'utf8').replace('__BUILD_VERSION__',hash.digest('hex').slice(0,16)));
} catch(error){console.error(error.message);process.exitCode=1;}
finally{if(temporary)rmSync(temporary,{recursive:true,force:true});}
