import 'dotenv/config';
import {createServer} from 'vite';
import {createServer as createHttpServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRuntime} from '../server/runtime.js';

const portArg=process.argv.indexOf('--port');
const port=Number(portArg>=0?process.argv[portArg+1]:process.env.PORT??3000);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid development port.');
const host='127.0.0.1';
const hostnames=['localhost',host];
const hosts=new Set(hostnames.flatMap(name=>port===80?[name,`${name}:80`]:[`${name}:${port}`]));
const noncePlaceholder='__GOC_MAY_CSP_NONCE__';
const httpServer=createHttpServer();
const vite=await createServer({
  html:{cspNonce:noncePlaceholder},
  server:{host,middlewareMode:true,hmr:{server:httpServer},allowedHosts:hostnames,cors:false},
  appType:'custom',
});
const {app,close}=await createRuntime(hostnames.map(name=>`ws://${name}:${port}`)).catch(async error=>{
  await vite.close();
  throw error;
});
app.use(vite.middlewares);
app.get('/{*path}',async(req,res,next)=>{
  if(!req.accepts('html')){next();return;}
  const template=await readFile('index.html','utf8');
  const html=await vite.transformIndexHtml(req.originalUrl,template);
  res.set('Cache-Control','no-store').type('html').send(html.replaceAll(noncePlaceholder,res.locals.cspNonce));
});
httpServer.on('request',(req,res)=>{
  if(!hosts.has(req.headers.host?.toLowerCase()??'')){
    res.writeHead(403,{'Content-Type':'text/plain; charset=utf-8'}).end('Host not allowed');
    return;
  }
  app(req,res);
});
httpServer.listen(port,host,()=>console.log(`Góc Máy development server listening at http://localhost:${port}`));

let shuttingDown=false;
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{
 if(shuttingDown)return;shuttingDown=true;
 // Close Vite/HMR sockets before waiting for HTTP connections to finish.
 void vite.close().catch(()=>{}).then(()=>httpServer.close(()=>{void close().finally(()=>process.exit(0));}));
});
