import {createServer} from 'node:http';

const now = '2026-12-02T02:00:00.000Z';
const liveTitle = '合成直播｜市議會交通專案質詢';
const upcomingTitle = '合成預告｜青年住宅政策說明會';
const endedTitle = '合成回放｜已結束的交通公聽會';

const live = Array.from({length: 6}, (_, i) => ({
    id: `testLIVE0${i}`, channelId: i + 1, channelTitle: '合成公共頻道', title: i ? `合成直播｜地方新聞第 ${i} 台` : liveTitle,
    youtubeChannelId: '', description: '', thumbnail: null, publishedAt: now, updatedAt: now,
    views: null, likes: null, comments: null, youtubeUrl: '', startedAt: now,
    currentViewers: 2400 - 120 * i, todayPeak: 3000, allTimePeak: null, trend: [], tags: [],
}));
const broadcasts = [
    {id: live[0].id, title: liveTitle, channelTitle: live[0].channelTitle, scheduledAt: '2026-12-02T03:00:00.000Z', startedAt: now, endedAt: null},
    {id: 'testFUT0001', title: upcomingTitle, channelTitle: '合成市政頻道', scheduledAt: '2026-12-02T04:00:00.000Z', startedAt: null, endedAt: null},
    {id: 'testFUT0002', title: '合成預告｜跨縣市合作與大眾運輸多年期建設計畫說明記者會', channelTitle: '合成交通觀測頻道', scheduledAt: '2026-12-03T00:30:00.000Z', startedAt: null, endedAt: null},
    {id: 'testEND0001', title: endedTitle, channelTitle: '合成交通觀測頻道', scheduledAt: '2026-12-02T05:00:00.000Z', startedAt: '2026-12-02T00:00:00.000Z', endedAt: now},
];
const terms = ['青年住宅', '大眾運輸', '地方新聞', '公共建設', '市議會', '交通安全'];
const keywords = {
    status: 'synchronized', version: 'fixture-v1', updatedAt: now, from: '2026-11-26', to: '2026-12-02',
    rows: terms.map((term, i) => ({key: term, term, videoCount: 27 - i * 2, channelCount: 10 - i, heatScore: 50 - i * 6, trend: [], rise: null})),
};
const meta = {schemaVersion: 1, requestedAt: now, updatedAt: now, timezone: 'Asia/Taipei', source: 'mariadb', dataset: 'fixture', coverage: {}, warnings: []};
let state = 'normal';
const modes = new Set(['normal', 'empty', 'upcoming-unavailable', 'current-unavailable', 'home-unavailable']);

const server = createServer((req, res) => {
    const {pathname} = new URL(req.url, 'http://localhost');
    if (req.method === 'PUT' && modes.has(pathname.slice(1))) {
        state = pathname.slice(1);
        res.writeHead(204).end();
        return;
    }
    res.setHeader('Content-Type', 'application/json');
    const rows = state === 'empty' ? [] : live;
    const upcoming = state === 'empty' ? [] : broadcasts.filter(row => row.scheduledAt > now && !row.startedAt && !row.endedAt)
        .map(({id, title, channelTitle, scheduledAt}) => ({id, title, channelTitle, scheduledAt, updatedAt: now}));
    const data = {
        '/api/v1/home': {summary: {channels: 82, videos: 84000, liveChannels: rows.length, liveViewers: rows.reduce((sum, row) => sum + row.currentViewers, 0)}, channels: [], live: rows, events: [], aiDate: '2026-12-02', exploration: {categories: {status: 'available', rows: []}, keywords, keywordToday: {...keywords, from: '2026-12-02'}}},
        '/api/v1/live/current': {rows, total: rows.length, limit: 50, offset: 0},
        '/api/v1/live/upcoming': {rows: upcoming, hasMore: false, through: '2026-12-09T02:00:00.000Z'},
        '/api/v1/keywords/illustrations': {},
    }[pathname];
    const unavailable = pathname.endsWith('/' + state.replace(/-unavailable$/, '')) && state.endsWith('-unavailable');
    res.writeHead(unavailable ? 503 : data ? 200 : 404).end(JSON.stringify(unavailable || !data
        ? {error: unavailable ? 'Fixture API unavailable' : 'Fixture endpoint missing'}
        : {data, meta}));
});
server.listen(Number(process.env.HOME_LIVE_FIXTURE_PORT || 43721), '127.0.0.1');
