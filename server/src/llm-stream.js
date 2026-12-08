export class LlmStreamError extends Error {}
// Linear, resumable JSON lexer. Only a root object's selected string is exposed.
// Final JSON/schema validation remains mandatory; these deltas are provisional.
export function stringExtractor(field, emit) {
  let output='';
  let depth=0, mode='key', key='', inString=false, isKey=false, selected=false, escape='', unicode='', high='';
  function decoded(c) {
    if(isKey){key+=c;return;}
    if(!selected)return;
    let out='';
    for(let i=0;i<c.length;i++){
      const ch=c[i];
      const n=ch.charCodeAt(0);
      if(high){if(n>=0xdc00&&n<=0xdfff){out+=high+ch;high='';continue;}throw new SyntaxError('Unpaired JSON surrogate');}
      if(n>=0xd800&&n<=0xdbff)high=ch;else if(n>=0xdc00&&n<=0xdfff)throw new SyntaxError('Unpaired JSON surrogate');else out+=ch;
    }
    if(out)output+=out;
  }
  return chunk=>{
    output='';
    for(const c of chunk){
      if(inString){
        if(escape==='u'){if(!/[0-9a-f]/i.test(c))throw new SyntaxError('Invalid JSON unicode escape');unicode+=c;if(unicode.length===4){decoded(String.fromCharCode(parseInt(unicode,16)));escape='';unicode='';}continue;}
        if(escape){const map={'"':'"','\\':'\\','/':'/','b':'\b','f':'\f','n':'\n','r':'\r','t':'\t'};if(c==='u'){escape='u';continue;}if(!(c in map))throw new SyntaxError('Invalid JSON escape');escape='';decoded(map[c]);continue;}
        if(c==='\\'){escape='slash';continue;}
        if(c==='"'){if(high)throw new SyntaxError('Unpaired JSON surrogate');inString=false;if(isKey)mode='colon';else if(depth===1)mode='comma';selected=false;continue;}
        if(c.charCodeAt(0)<32)throw new SyntaxError('Invalid JSON control character');decoded(c);continue;
      }
      if(c==='"'){inString=true;isKey=depth===1&&mode==='key';if(isKey)key='';selected=depth===1&&mode==='value'&&key===field;continue;}
      if(c==='{'||c==='['){depth++;continue;}
      if(c==='}'||c===']'){depth--;continue;}
      if(depth===1&&c===':')mode='value';else if(depth===1&&c===',')mode='key';
    }
    if(output)emit(output);
  };
}

export async function readCompletionStream(response, onContent) {
  if(!response.headers?.get('content-type')?.includes('text/event-stream')||!response.body){await response.body?.cancel().catch(()=>{});throw new LlmStreamError('LLM streaming unsupported: expected SSE response');}
  const reader=response.body.getReader(), decoder=new TextDecoder('utf-8',{fatal:true});
  let scan=0;
  let buffer='', content='', doneMarker=false, finished=false;
  function block(raw){
    let event='',data=[];
    for(const line of raw.split(/\r\n|\n|\r/)){if(line.startsWith('event:'))event=line.slice(6).trim();if(line.startsWith('data:'))data.push(line.slice(5).replace(/^ /,''));}
    if(!data.length){if(event==='error')throw new LlmStreamError('LLM SSE error');return;}
    if(event==='error')throw new LlmStreamError('LLM SSE provider error');
    const value=data.join('\n');if(value==='[DONE]'){doneMarker=true;return;}
    if(doneMarker)throw new LlmStreamError('LLM data after DONE');
    const parsed=JSON.parse(value);if(event==='error'||parsed.error)throw new LlmStreamError('LLM SSE provider error');
    const choice=parsed.choices?.find(c=>c.index===0) ?? (parsed.choices?.length===1?parsed.choices[0]:null);
    if(!choice)return;
    if(choice.finish_reason!=null){if(choice.finish_reason!=='stop')throw new LlmStreamError('LLM incomplete completion');finished=true;}
    const delta=choice.delta?.content;
    if(delta!=null&&typeof delta!=='string')throw new LlmStreamError('LLM invalid content delta');
    if(delta){if(content.length+delta.length>200000)throw new LlmStreamError('LLM response too large');content+=delta;onContent(delta);}
  }
  try{
    while(true){const {value,done}=await reader.read();buffer+=decoder.decode(value,{stream:!done});let match;const separator=/\r\n\r\n|\n\n|\r\r/g;separator.lastIndex=scan;while((match=separator.exec(buffer))){block(buffer.slice(0,match.index));buffer=buffer.slice(match.index+match[0].length);separator.lastIndex=0;}scan=Math.max(0,buffer.length-3);if(buffer.length>1000000)throw new LlmStreamError('LLM SSE frame too large');if(done)break;if(doneMarker)break;}
    if(!doneMarker||!finished||!content)throw new LlmStreamError('LLM stream interrupted or missing completion/DONE');
    return content;
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
