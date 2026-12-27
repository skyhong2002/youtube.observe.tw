"use client";
import ConfirmPanel from './reader/ConfirmPanel';
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
    BOARD_STORAGE_KEY,
    boardUrl,
    SEARCH_MAX_LENGTH,
    BOARD_KEYWORD_MAX,
    normalizeChannelIds,
    parseBoardRequest,
    parseBoards,
    updateBoards,
    type Board,
    type BoardDraft,
} from "@/lib/boards";
export function BoardEditor({ initial, pickers }: { initial: BoardDraft; pickers: ReactNode }) {
    const [boards, setBoards] = useState<Board[]>([]);
    const [writable, setWritable] = useState(false);
    const [ready, setReady] = useState(false);
    const [confirming, setConfirming] = useState<string | null>(null);
    const feedback = useRef<HTMLDivElement>(null);
    const [message, setMessage] = useState("");
    const [shareUrl, setShareUrl] = useState("");
    function refresh() {
        try {
            const result = parseBoards(
                localStorage.getItem(BOARD_STORAGE_KEY),
            );
            setBoards(result.boards);
            setWritable(result.writable);
        } catch {
            setWritable(false);
        }
    }
    useEffect(() => {
        const sync = (event: StorageEvent) => {
            if (event.key === BOARD_STORAGE_KEY || event.key === null)
                refresh();
        };
        refresh();
        setReady(true);
        window.addEventListener("storage", sync);
        return () => window.removeEventListener("storage", sync);
    }, []);
    function notify(message: string, url = "") {
        setShareUrl(url);
        setMessage(message);
        requestAnimationFrame(() => feedback.current?.focus());
    }
    function save(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        setConfirming(null);
        const data = new FormData(form);
        const input = new URLSearchParams();
        for (const [key, value] of data) input.append(key, String(value));
        const parsed = parseBoardRequest(input);
        if (parsed && (event.nativeEvent as SubmitEvent).submitter?.id === "preview-board") {
            window.location.assign(boardUrl(parsed.board));
            return;
        }
        if (!parsed) {
            notify(String(input.get("from")) > String(input.get("to")) && input.get("to")
                ? "發布迄日早於起日，請調整日期。原有收藏已保留。"
                : "篩選條件無效。請確認分類、日期先後與文字長度；原有收藏已保留。");
            return;
        }
        if (!writable) return;
        if (boards.length >= 50) {
            notify("最多可以收藏 50 個看板，請先移除不需要的收藏。");
            return;
        }
        const board: Board = {
            ...parsed.board,
            id: globalThis.crypto?.randomUUID?.() ??
                `board-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            name: parsed.board.name.trim() || "我的看板",
        };
        try {
            const next = updateBoards(
                localStorage.getItem(BOARD_STORAGE_KEY),
                (current) => {
                    if (current.length >= 50) throw new Error("BOARD_LIMIT");
                    return [...current, board];
                },
            );
            localStorage.setItem(BOARD_STORAGE_KEY, JSON.stringify(next));
            setBoards(next);
            notify("已收藏「" + board.name + "」，儲存在此瀏覽器。");
        } catch {
            notify("無法更新收藏，原有資料已保留。可複製下方網址保留這個看板。", new URL(boardUrl(board), window.location.origin).href);
        }
    }
    function remove(id: string) {
        setConfirming(null);
        try {
            const next = updateBoards(
                localStorage.getItem(BOARD_STORAGE_KEY),
                (current) => current.filter((board) => board.id !== id),
            );
            localStorage.setItem(BOARD_STORAGE_KEY, JSON.stringify(next));
            setBoards(next);
            notify("已移除本機收藏。");
        } catch {
            notify("無法更新收藏，原有資料已保留。");
        }
    }
    async function share(board: Board) {
        const url = new URL(boardUrl(board), window.location.origin).href;
        setConfirming(null);
        if (!window.isSecureContext || !navigator.clipboard) {
            notify("請選取並複製下方分享網址。網址包含看板名稱與篩選條件。", url);
            return;
        }
        try {
            await navigator.clipboard.writeText(url);
            notify("已複製分享網址。網址會包含看板名稱與篩選條件。", url);
        } catch {
            notify("請選取並複製下方分享網址。", url);
        }
    }
    return (
        <div className="split">
            <section>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold">此瀏覽器的看板 {ready && writable && <small className="text-sm font-normal tabular-nums">{boards.length} / 50</small>}</h2>
                    <a href="#new-board" className="inline-flex min-h-10 items-center text-sm text-brand-700 underline underline-offset-4 dark:text-brand-300">{ready && !writable ? "預覽看板" : "新增看板"}<span className="ml-1 min-[801px]:hidden">↓</span></a>
                </div>
                {ready && !writable && <div role="status" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm leading-relaxed text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                    <p className="font-medium">無法確認收藏數，已暫停修改</p>
                    <p>瀏覽器限制儲存或部分資料無法讀取，原有資料已保留。{boards.length>0?'仍可開啟與分享下方看板。':''}可以先預覽結果，複製網址保留條件。</p>
                    <button className="mt-1 min-h-10 underline" onClick={refresh}>重新讀取收藏</button>
                </div>}
                <div ref={feedback} tabIndex={-1} className={message ? "my-3 scroll-mt-24 rounded-lg border border-zinc-300 p-3 text-sm [overflow-wrap:anywhere] dark:border-zinc-700" : ""}>
                <p
                    role="status"
                    className="m-0"
                >
                    {message}
                </p>
                {shareUrl && (
                    <label className="board-editor">
                        分享網址
                        <input
                            aria-label="分享網址"
                            readOnly
                            value={shareUrl}
                            onFocus={(event) => event.currentTarget.select()}
                        />
                    </label>
                )}
            </div>
                {message && <a href="#new-board" className="mb-3 inline-flex min-h-10 items-center text-sm underline">回到新增表單</a>}
                {ready && writable && !boards.length && (
                    <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-4 text-sm leading-relaxed dark:border-zinc-700 dark:bg-zinc-900">
                        <h3 className="mb-1 font-semibold">建立自己的觀測範圍</h3>
                        <p>填入名稱，選擇需要的條件。可以先預覽結果，再收藏到這台裝置。</p>
                    </div>
                )}
                {boards.length>0 && <p className="mb-3 text-sm">分享網址會包含看板名稱和篩選條件。</p>}
                <div className="board-list">
                    {boards.map((board) => (
                        <article className="board-item" key={board.id}>
                            <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                                <h3 style={{ marginBottom: 4 }}>
                                    <Link href={boardUrl(board)}>
                                        {board.name}
                                    </Link>
                                </h3>
                                <small>
                                    {board.channelIds
                                        ? `${normalizeChannelIds(board.channelIds)?.split(",").length ?? 0} 個頻道`
                                        : "全部觀測頻道"}
                                    {board.keyword && ` · 共同標籤：${board.keyword}`}
                                    {board.query && ` · 文字：${board.query}`}
                                    {(board.tagid || board.or || board.not) && " · 已設頻道分類"}
                                    {(board.from || board.to) && ` · ${board.from || "不限起日"}～${board.to || "不限迄日"}`}
                                </small>
                            </div>
                            <div className="board-actions">
                                <Link className="button" href={boardUrl(board)}>
                                    開啟
                                </Link>
                                <button
                                    className="button"
                                    onClick={() => share(board)}
                                >
                                    分享
                                </button>
                                <button
                                    className="button"
                                    disabled={!writable}
                                    onClick={() => setConfirming(board.id)}
                                    aria-label={`移除 ${board.name} 的收藏`}
                                >
                                    移除
                                </button>
                            </div>
                            {writable && confirming === board.id && <ConfirmPanel className="basis-full"
                                title={`要移除「${board.name}」嗎？`} confirmLabel="確認移除"
                                onConfirm={() => remove(board.id)} onCancel={() => setConfirming(null)}>
                                只會移除此瀏覽器的收藏，已分享的網址仍可使用。
                            </ConfirmPanel>}
                        </article>
                    ))}
                </div>
            </section>
            <section className="panel min-w-0">
                <h2 id="new-board" tabIndex={-1} className="mb-3 scroll-mt-24 text-lg font-semibold">{ready && !writable ? "預覽看板" : "新增看板"}</h2>
                <form className="board-editor" onSubmit={save} action="/boards/view">
                    <label>
                        看板名稱（收藏時必填）
                        <input
                            name="name"
                            defaultValue={initial.name}
                            required
                            maxLength={80}
                            placeholder="例如：地方新聞觀測"
                        />
                    </label>
                    {pickers}
                    <small>每組最多選擇 20 項；分類條件會與來源頻道、日期及文字條件同時套用。</small>
                    <label>
                        共同標籤（新文易數）
                        <input name="keyword" maxLength={BOARD_KEYWORD_MAX} defaultValue={initial.keyword || ""} placeholder="請使用共同詞彙中的完整標籤名稱" />
                    </label>
                    <small><Link href="/vocabulary">瀏覽共同詞彙</Link>並選擇標籤建立看板。依目前版本的影片標題與描述比對；不等同頻道分類。</small>
                    <label>
                        影片文字搜尋
                        <input name="q" maxLength={SEARCH_MAX_LENGTH} defaultValue={initial.query} placeholder="搜尋標題與描述，最多 100 字" />
                    </label>
                    <label>
                        發布起日（台北時間）
                        <input name="from" type="date" defaultValue={initial.from || ""} />
                    </label>
                    <label>
                        發布迄日（含當日）
                        <input name="to" type="date" defaultValue={initial.to || ""} />
                    </label>
                    <div className="flex flex-wrap gap-2">
                    <button
                        type="submit"
                        className="button button-primary disabled:opacity-50"
                        disabled={!writable || !ready}
                    >
                        建立並收藏
                    </button>
                    <button id="preview-board" type="submit" formNoValidate className={writable?"button":"button button-primary"} disabled={!ready}>預覽結果</button>
                    </div>
                </form>
                <p style={{ fontSize: 13, marginTop: 14, marginBottom: 0 }}>
                    收藏僅儲存在目前瀏覽器。分享網址包含名稱與篩選條件，不包含登入資訊。
                </p>
            </section>

        </div>
    );
}
