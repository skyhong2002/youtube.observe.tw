/** Shared classes for the reader and admin pages. Plain module, so server components and SSR tests get
 * the strings. Controls are 44px tall with 16px text on phones (thumb-sized, and iOS does not zoom into
 * a focused field), and return to the compact desktop size from `sm` up. A disabled control turns grey
 * instead of fading, so its label stays readable (at least 4.5:1) in both themes. */
export const note='mt-4 text-sm text-zinc-600 dark:text-zinc-400';
export const card='rounded-lg border border-zinc-200 bg-white text-sm dark:border-zinc-800 dark:bg-zinc-900';
export const button='inline-flex min-h-11 max-w-full items-center justify-center rounded-full border border-zinc-300 px-4 text-sm hover:border-brand-600 disabled:cursor-not-allowed disabled:opacity-100 disabled:border-zinc-200 disabled:bg-zinc-100 disabled:text-zinc-600 dark:disabled:border-zinc-700 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-400 sm:min-h-9 sm:px-3 dark:border-zinc-700';
export const primary='inline-flex min-h-11 max-w-full items-center justify-center rounded-full bg-brand-700 px-5 text-sm font-medium text-white hover:bg-brand-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-100 disabled:bg-zinc-200 disabled:text-zinc-600 sm:min-h-9 sm:px-4 dark:bg-brand-600 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-400';
export const field='min-h-11 min-w-0 max-w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-base disabled:cursor-not-allowed disabled:opacity-100 disabled:bg-zinc-100 disabled:text-zinc-600 sm:min-h-9 sm:text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-400';
export const muted='text-zinc-600 dark:text-zinc-400';
export const danger='text-sm text-red-700 dark:text-red-300';
export const link='text-brand-700 underline underline-offset-4 dark:text-brand-300';
/** A text-only control inside a sentence or notice; padded so it is still easy to hit. */
export const textButton='inline-flex min-h-8 items-center px-1 underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-100 disabled:text-zinc-600 disabled:no-underline dark:disabled:text-zinc-400';
