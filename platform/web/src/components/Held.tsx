import type {ReactNode} from 'react';

/** Bounded follow-up reads, rendered with the page instead of streamed after it. The gateway holds one of
 * four HTML buffers from the first byte until the document ends, so a Suspense boundary here would keep that
 * buffer busy while the read runs. In-app navigation has no such buffer and waits the same bounded time. */
export const Held=({children}:{children:ReactNode})=><>{children}</>;
