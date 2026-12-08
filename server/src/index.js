import { config } from './config.js';
import { GameStore } from './db.js';
import { createServer } from './http.js';
import { validateBind } from './auth.js';

if (!Number.isInteger(config.port)||config.port<1||config.port>65535) throw new Error('DEALSOUL_PORT must be 1..65535');
validateBind(config.host, config.auth);
const store=new GameStore(config.dbPath);
const server=createServer(store);
server.listen(config.port,config.host,()=>console.log(`Dealsoul server listening on http://${config.host}:${config.port}`));
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>server.close(()=>{store.close();process.exit(0);}));
