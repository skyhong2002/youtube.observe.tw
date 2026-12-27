// One copy of each cell, including links, media and follow controls. On phones
// the rows become cards and the column labels move next to their values.
export const reportCards = {
    table: 'max-sm:block max-sm:whitespace-normal max-sm:[&_thead]:hidden',
    body: 'max-sm:grid max-sm:gap-3',
    row: 'max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-2 max-sm:rounded-xl max-sm:border max-sm:border-(--line) max-sm:bg-(--panel) max-sm:p-3',
    cell: 'max-sm:static max-sm:min-w-0 max-sm:border-0 max-sm:p-0 max-sm:text-left max-sm:[overflow-wrap:anywhere]',
    label: 'max-sm:before:block max-sm:before:text-xs max-sm:before:font-normal max-sm:before:leading-5 max-sm:before:text-(--muted) max-sm:before:content-[attr(data-label)]',
    wide: 'max-sm:col-span-full',
};
