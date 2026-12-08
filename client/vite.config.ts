import { defineConfig } from 'vite';
export default defineConfig(({command})=>({
 base:command==='build'?'/dealsoul/':'/',
 server:{host:'127.0.0.1',proxy:{'/api':'http://127.0.0.1:3000'}}
}));
