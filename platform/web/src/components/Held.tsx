import type {ReactNode} from 'react';

/** Bounded follow-up reads, rendered with the page instead of streamed after it. The gateway holds one of
 * four HTML buffers from the first byte until the document ends, and shows readers nothing earlier, so a
 * Suspense boundary here would only keep that buffer busy while the read runs. */
export const Held=({children}:{children:ReactNode})=><>{children}</>;
