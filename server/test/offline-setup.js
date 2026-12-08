// Tests must never contact a real provider, even when deployment env vars exist.
import {config} from '../src/config.js';
config.disableLlm=true;
globalThis.fetch=async()=>{throw new Error('Test network blocked: install an explicit fixture transport');};
