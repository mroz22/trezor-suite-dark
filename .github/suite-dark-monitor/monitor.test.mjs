// Suite Dark: simulated failures for check.mjs and report.mjs on local servers. CI does not run it; after a change:
//
//     node --test .github/suite-dark-monitor/monitor.test.mjs

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { createServer as createTlsServer } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { checkCertificates, checkDomain, checkFeed, checkWebsite, runChecks } from './check.mjs';

const directory = mkdtempSync(join(tmpdir(), 'suite-dark-monitor-'));
after(() => rmSync(directory, { recursive: true }));

const listen = async (t, server) => {
    await new Promise(resolve => server.listen(0, 'localhost', resolve));
    t.after(() => server.close());

    return server.address().port;
};

const serveFiles = async (t, files) => {
    const server = createServer(({ url }, response) => {
        const content = files[url] ?? '';
        response.writeHead(url in files ? 200 : 404, { 'content-length': content.length });
        response.end(content);
    });

    return `http://localhost:${await listen(t, server)}`;
};

const getMessages = async problems => (await problems).map(({ message }) => message);
const getStatus = async run => (await runChecks([{ name: 'Check', run }], 0))[0].status;
const inDays = days => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

const FEED = `version: 1.2.3-suitedark.20270101000000.gabcdef12
files:
  - url: app.exe
    sha512: ${'a'.repeat(86)}==
    size: 9
releaseNotes: |
  ### Notes: with a colon

  - text
releaseDate: '2027-01-01T00:00:00.000Z'
`;
const FEED_SERVER = {
    '/latest.yml': FEED,
    '/latest-mac.yml': FEED,
    '/latest-linux.yml': FEED,
    '/latest-linux-arm64.yml': FEED,
    '/app.exe': 'installer',
    '/app.exe.asc': 'signature',
};

test('feed: valid, missing files, wrong size, invalid content', async t => {
    assert.deepEqual(await getMessages(checkFeed(await serveFiles(t, FEED_SERVER))), []);

    const { '/app.exe': _, '/latest-mac.yml': __, ...missing } = FEED_SERVER;
    const missingMessages = await getMessages(checkFeed(await serveFiles(t, missing)));
    assert.match(missingMessages.join(), /app\.exe: HTTP 404.*latest-mac\.yml: HTTP 404/);

    const partial = await serveFiles(t, { ...FEED_SERVER, '/app.exe': 'inst' });
    assert.match((await getMessages(checkFeed(partial)))[0], /4 bytes, the feed says 9/);

    for (const [content, reason] of [
        ['<!DOCTYPE html>', /line 1 is not valid/],
        ['', /no valid version/],
        [FEED.slice(0, FEED.indexOf('releaseDate')), /no valid releaseDate/],
        [FEED.replace('sha512: a', 'sha512: '), /no valid url, sha512 or size/],
        [FEED.replace('    size', 'size: 1\n???'), /line 6 is not valid/],
    ]) {
        const url = await serveFiles(t, { ...FEED_SERVER, '/latest.yml': content });
        const messages = await getMessages(checkFeed(url));
        assert.equal(messages.length, 1);
        assert.match(messages[0], reason);
    }
});

test('website: valid, missing installer, no links, down', async t => {
    const page = '<a href="/app.exe">Windows</a>';
    const valid = await serveFiles(t, { '/': page, '/app.exe': 'installer' });
    assert.deepEqual(await getMessages(checkWebsite(valid)), []);
    const missing = await serveFiles(t, { '/': page });
    assert.match((await getMessages(checkWebsite(missing)))[0], /app\.exe: HTTP 404/);
    const empty = await serveFiles(t, { '/': 'Welcome to Caddy' });
    assert.match((await getMessages(checkWebsite(empty)))[0], /no installer links/);
    assert.equal(await getStatus(() => checkWebsite('http://localhost:1')), 'failed');
});

test('certificate: valid, expiring, untrusted, unreachable', async t => {
    const serveCertificate = async days => {
        const [key, cert] = ['key', 'cert'].map(name => join(directory, `${name}-${days}.pem`));
        execFileSync(
            'openssl',
            `req -x509 -newkey rsa:2048 -nodes -days ${days} -subj /CN=localhost -addext subjectAltName=DNS:localhost -keyout ${key} -out ${cert}`.split(
                ' ',
            ),
            { stdio: 'ignore' },
        );
        const ca = readFileSync(cert);

        return { ca, port: await listen(t, createTlsServer({ key: readFileSync(key), cert: ca })) };
    };
    const getCertificateMessages = options =>
        getMessages(checkCertificates(['localhost'], options));

    // Just above the limit; Caddy renews even 45-day certificates earlier, with 15 days left.
    const valid = await serveCertificate(11);
    assert.deepEqual(await getCertificateMessages(valid), []);
    assert.match((await getCertificateMessages({ port: valid.port }))[0], /SELF_SIGNED/);
    const expiring = await serveCertificate(9);
    assert.match((await getCertificateMessages(expiring))[0], /8 days left \(alert below 10\)/);
    assert.equal(await getStatus(() => checkCertificates(['localhost'], { port: 1 })), 'unknown');
});

test('domain: valid, expiring, lookup refused', async t => {
    const getRegistration = days =>
        JSON.stringify({ events: [{ eventAction: 'expiration', eventDate: inDays(days) }] });
    const url = await serveFiles(t, { '/ok': getRegistration(46), '/soon': getRegistration(44) });
    assert.equal(await getStatus(() => checkDomain('ok', `${url}/`)), 'ok');
    assert.equal(await getStatus(() => checkDomain('soon', `${url}/`)), 'failed');
    assert.equal(await getStatus(() => checkDomain('refused', `${url}/`)), 'unknown');
});

test('a failure that passes when repeated is no failure', async () => {
    let runs = 0;
    const failTwice = async () => (++runs < 3 ? [new Error('blip')] : []);
    assert.equal(await getStatus(failTwice), 'ok');
    assert.equal(runs, 3);
});

test('issues: opened once, updated, left alone without a result, closed on recovery', async t => {
    // An outsider's issue with the same title must neither be closed nor stop the alert.
    const issues = [
        { number: 1, title: 'Monitoring: Website', state: 'open', creator: 'outsider' },
    ];
    const requests = [];
    const server = createServer(async (request, response) => {
        const { pathname, searchParams } = new URL(request.url, 'http://localhost');
        const body = JSON.parse(Buffer.concat(await request.toArray()).toString() || 'null');
        const issue = issues.find(({ number }) => number === Number(pathname.split('/')[5]));
        requests.push(`${request.method} ${pathname.replace('/repos/owner/repo/', '')}`);
        let result = {};
        if (request.method === 'GET') {
            result = issues.filter(
                ({ state, creator }) =>
                    state === searchParams.get('state') && creator === searchParams.get('creator'),
            );
        } else if (request.method === 'PATCH') Object.assign(issue, body);
        else if (!issue) {
            result = { number: 2, state: 'open', creator: 'github-actions[bot]', ...body };
            issues.push(result);
        }
        response.end(JSON.stringify(result));
    });
    const apiUrl = `http://localhost:${await listen(t, server)}`;
    const report = async (status, ...details) => {
        const resultsFile = join(directory, 'results.json');
        writeFileSync(resultsFile, JSON.stringify([{ name: 'Website', status, details }]));
        requests.length = 0;
        await promisify(execFile)(
            process.execPath,
            [fileURLToPath(new URL('report.mjs', import.meta.url)), resultsFile],
            {
                env: {
                    GITHUB_API_URL: apiUrl,
                    GITHUB_REPOSITORY: 'owner/repo',
                    GITHUB_REPOSITORY_OWNER: 'owner',
                },
            },
        );

        return requests.slice(1);
    };

    assert.deepEqual(await report('failed', 'HTTP 500 `@someone`'), ['POST issues']);
    assert.match(issues[1].body, /```\nHTTP 500 '@someone'\n```/);
    assert.deepEqual(issues[1].assignees, ['owner']);
    assert.deepEqual(await report('failed', 'HTTP 502'), ['PATCH issues/2']);
    assert.match(issues[1].body, /HTTP 502/);
    assert.deepEqual(await report('unknown', 'no answer'), []);
    assert.deepEqual(await report('ok'), ['POST issues/2/comments', 'PATCH issues/2']);
    assert.equal(issues[1].state, 'closed');
    assert.deepEqual(await report('ok'), []);
    assert.equal(issues[0].state, 'open');
});
