/** SSE decoder: normalize line endings after buffering, including split CRLF. */
export async function readEvents(response: Response, receive: (event: string, data: any) => void) {
 if (!response.body) throw new Error('応答の本文がありません。');
 const sse = response.headers.get('content-type')?.includes('text/event-stream');
 const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = '';
 function emit(block: string) {
  let event = 'message', raw = block;
  if (sse) {
   const lines = block.split(/\r\n|\r|\n/);
   event = lines.find(l=>l.startsWith('event:'))?.slice(6).trim() || 'message';
   raw = lines.filter(l=>l.startsWith('data:')).map(l=>l.slice(5).replace(/^ /,'')).join('\n');
  }
  if (!raw || raw === '[DONE]') return;
  let data; try { data = JSON.parse(raw); } catch { throw new Error('サーバーのストリームが不正です。状態を再読込してください。'); }
  receive(event, data);
 }
 try {
  while (true) {
   const {done,value} = await reader.read(); buffer += decoder.decode(value,{stream:!done});
   const separator = sse ? /\r\n\r\n|\n\n|\r\r/ : /\r\n|\n/;
   let match;
   while ((match=separator.exec(buffer))) { emit(buffer.slice(0,match.index));buffer=buffer.slice(match.index+match[0].length); }
   if (done) { if(buffer.trim()) emit(buffer);break; }
  }
 } finally { await reader.cancel().catch(()=>{});reader.releaseLock(); }
}
