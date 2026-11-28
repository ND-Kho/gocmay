import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({command,mode})=>{
  const env=loadEnv(mode,process.cwd(),['APP_MODE','VITE_']);
  const dataMode=env.VITE_DATA_MODE??(command==='serve'?'preview':undefined);
  if(dataMode!=='preview'&&dataMode!=='live')throw new Error('VITE_DATA_MODE must be live or preview.');
  if(command==='serve'&&(env.APP_MODE??'preview')!==dataMode)throw new Error('APP_MODE and VITE_DATA_MODE must match in development.');
  if(dataMode==='live'){
    const url=URL.parse(env.VITE_SUPABASE_URL??'');
    if(url?.protocol!=='https:'||url.username||url.password||url.search||url.hash||!env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()){
      throw new Error('Live frontend requires an HTTPS VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.');
    }
  }
  return {
    plugins:[react(),{
      name:'goc-may-build-mode',
      apply:'build',
      transformIndexHtml:()=>[{tag:'meta',attrs:{name:'goc-may-data-mode',content:dataMode},injectTo:'head'}],
    }],
    server:{host:'127.0.0.1',allowedHosts:['localhost','127.0.0.1']},
    build:{outDir:'dist'},
  };
});
