// The standalone Next route and the gateway publish the same discovery policy.
export const robotsPolicy = {
    rules: {userAgent:'*',allow:'/',disallow:[
        '/auth', '/login', '/my', '/admin', '/manage', '/ops', '/api/', '/runtime/',
        '/feeds/u/', '/boards', '/redir/', '/prompt/',
        '/search', '/*?q=', '/*&q=',
    ]},
    sitemap:'https://youtube.observe.tw/sitemap.xml',
};

const {userAgent,allow,disallow}=robotsPolicy.rules;
export const robotsText = [
    `User-Agent: ${userAgent}`, `Allow: ${allow}`,
    ...disallow.map(path=>`Disallow: ${path}`),
    '', `Sitemap: ${robotsPolicy.sitemap}`, '',
].join('\n');
