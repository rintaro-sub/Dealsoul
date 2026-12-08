import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './style.css';
createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);

if('serviceWorker' in navigator && window.isSecureContext) {
 window.addEventListener('load',()=>{const base=new URL(import.meta.env.BASE_URL,location.origin);void navigator.serviceWorker.register(new URL('sw.js',base),{scope:base.pathname,updateViaCache:'none'}).catch(()=>{});});
}
