"use client";
import { usePathname } from "next/navigation";
import { ErrorRecovery, type ErrorBoundaryProps } from "./ErrorRecovery";
import { reportFamilyIndex } from "@/lib/report-family-index";
import { LiveStreamNavigation } from "./LiveStreamNavigation";
/** error.tsx body for report segments: the root page's retry and auto re-read, plus a link back to the
 * report family's listing (e.g. a failed channel report offers 頻道觀測). The browser keeps the public
 * path while the proxy renders /render-filtered, so usePathname is the reader's URL. */
export function ReportError(props: ErrorBoundaryProps) {
    const path = usePathname();
    const live = path === '/live/current' ? 'current' : path === '/live/upcoming' ? 'upcoming' : null;
    return <ErrorRecovery {...props} navigation={live && <LiveStreamNavigation current={live} />} back={live ? null : reportFamilyIndex(path)} />;
}
