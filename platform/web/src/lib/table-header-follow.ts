/** Clamp the header to its own table; a table below the site header never shifts. */
export function tableHeaderShift(tableTop: number, tableHeight: number, headHeight: number, headerBottom: number): number {
    return Math.min(Math.max(0, headerBottom - tableTop), Math.max(0, tableHeight - headHeight));
}

/** Horizontal overflow prevents native sticky from following the page vertically.
 * Use current geometry rather than a cached document offset or animation range. */
export function followTableHeader(scroller: HTMLElement): (() => void) | undefined {
    const head = scroller.querySelector('thead');
    const table = head?.closest('table');
    if (!head || !table) return;
    const siteHeader = document.querySelector('[data-site-header]');
    let frame = 0;
    const follow = () => {
        frame = 0;
        const rect = table.getBoundingClientRect();
        // Hidden mobile tables have no geometry. Re-measure when they become visible.
        const scale = table.offsetHeight ? rect.height / table.offsetHeight : 0;
        const shift = tableHeaderShift(rect.top, rect.height, head.getBoundingClientRect().height,
            Math.max(0, siteHeader?.getBoundingClientRect().bottom ?? 0));
        head.style.transform = `translateY(${scale > 0 ? shift / scale : 0}px)`;
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(follow); };
    head.classList.add('table-head-shift');
    follow();
    const observer = new ResizeObserver(schedule);
    for (const element of [table, head, document.body, siteHeader]) {
        if (element) observer.observe(element);
    }
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
        observer.disconnect();
        window.removeEventListener('scroll', schedule);
        window.removeEventListener('resize', schedule);
        cancelAnimationFrame(frame);
        head.classList.remove('table-head-shift');
        head.style.transform = '';
    };
}
