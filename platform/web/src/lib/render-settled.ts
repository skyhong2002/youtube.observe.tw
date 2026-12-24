import type {ReactNode} from 'react';
import {renderToReadableStream} from 'react-dom/server';

/** Test helper: the finished markup, after every bounded follow-up read. `renderToStaticMarkup` cannot wait for them. */
export async function renderSettled(node:ReactNode){
 const stream=await renderToReadableStream(node);
 await stream.allReady;
 return (await new Response(stream).text()).replace(/<!--.*?-->/g,'');
}
