import assert from 'node:assert/strict';
import type {ReactNode} from 'react';
import {renderToReadableStream} from 'react-dom/server';

/** Test helper: the finished markup, after every bounded follow-up read. `renderToStaticMarkup` cannot wait for them.
 * A read streamed behind a Suspense boundary fails here: it would hold one of the gateway's HTML buffers. */
export async function renderSettled(node:ReactNode){
 const stream=await renderToReadableStream(node);
 await stream.allReady;
 const html=await new Response(stream).text();
 assert.doesNotMatch(html,/\$RC\(/,'a follow-up read was streamed after the document');
 return html.replace(/<!--.*?-->/g,'');
}
