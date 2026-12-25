// Suite Dark: checks the website, the update feeds, the TLS certificates and the domain registration
// (SUITE_DARK.md, Monitoring). Needs only Node and a checkout, no install:
//
//     node .github/suite-dark-monitor/check.mjs [results.json]
//
// Exits with 1 when a check fails. The workflow suite-dark-monitor.yml runs it on a schedule and passes the
// results to report.mjs, which opens and closes the issues.

import { realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { connect } from 'node:tls';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = new URL('../../', import.meta.url);
const AUTO_UPDATER = 'suite-app/desktop-app-main/src/modules/auto-updater.ts';
const EARLY_ACCESS_DIALOG =
    'suite-app/desktop-app-renderer/src/support/DesktopUpdater/EarlyAccessDisable.tsx';

// The files the release workflow publishes to each feed, one per platform the updater asks for.
const FEED_FILES = ['latest.yml', 'latest-mac.yml', 'latest-linux.yml', 'latest-linux-arm64.yml'];
// The registry's own RDAP server for .fyi, as listed in https://data.iana.org/rdap/dns.json.
const RDAP_URL = 'https://rdap.identitydigital.services/rdap/domain/';

// Caddy renews with about a third of the lifetime left: 30, 21 or 15 days for certificates of 90, 64 or 45 days.
const MIN_CERTIFICATE_DAYS = 10;
const MIN_DOMAIN_DAYS = 45;
const REQUEST_TIMEOUT_MS = 30_000;
// Two waits of a minute outlast a short outage; a local run should answer quickly.
const RETRY_DELAY_MS = 60_000;
const LOCAL_RETRY_DELAY_MS = 2_000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The check could not tell: neither an alert nor a recovery. */
class InconclusiveError extends Error {}

const request = async (url, method = 'GET') => {
    try {
        const response = await fetch(url, {
            method,
            // A compressed response has no Content-Length to compare with the feed.
            headers: { 'accept-encoding': 'identity' },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        return { text: await response.text(), size: response.headers.get('content-length') };
    } catch (error) {
        throw new Error(`${url}: ${error.cause?.code ?? error.cause?.message ?? error.message}`);
    }
};

const checkFile = async (url, expectedSize) => {
    const { size } = await request(url, 'HEAD');
    // A response may come without a size; then only the file's existence is checked.
    if (expectedSize && size && size !== expectedSize) {
        throw new Error(`${url}: ${size} bytes, the feed says ${expectedSize}`);
    }
};

const getProblems = async promises =>
    (await Promise.allSettled(promises))
        .filter(({ status }) => status === 'rejected')
        .map(({ reason }) => reason);

const unquote = value => value.replace(/^(['"])(.*)\1$/, '$2');

/**
 * Parses the subset of YAML that electron-builder writes, because a YAML package would need an install. Indented
 * lines outside `files` are the text of the release notes.
 */
export const parseFeed = text => {
    const feed = { files: [] };
    let key;
    text.split('\n').forEach((line, index) => {
        const [, topLevelKey, topLevelValue = ''] = /^(\w+):(?: (.*))?$/.exec(line) ?? [];
        const [, dash, fileKey, fileValue] = /^ {2}(-| ) (\w+): (.+)$/.exec(line) ?? [];
        if (topLevelKey) {
            key = topLevelKey;
            if (key !== 'files') feed[key] = unquote(topLevelValue);
        } else if (key === 'files' && fileKey && (dash === '-' || feed.files.length > 0)) {
            if (dash === '-') feed.files.push({});
            feed.files.at(-1)[fileKey] = unquote(fileValue);
        } else if (
            line !== '' &&
            (key === undefined || key === 'files' || !line.startsWith('  '))
        ) {
            throw new Error(`line ${index + 1} is not valid: ${line.slice(0, 80)}`);
        }
    });

    if (!/^\d+\.\d+\.\d+/.test(feed.version)) throw new Error('no valid version');
    if (Number.isNaN(Date.parse(feed.releaseDate))) throw new Error('no valid releaseDate');
    if (feed.files.length === 0) throw new Error('no files');
    for (const { url, sha512, size } of feed.files) {
        if (!url || !/^[\w+/]{86}==$/.test(sha512) || !(Number(size) > 0)) {
            throw new Error(`no valid url, sha512 or size for ${url}`);
        }
    }

    return feed;
};

const checkFeedFile = async url => {
    const { text } = await request(url);
    let feed;
    try {
        feed = parseFeed(text);
    } catch (error) {
        throw new Error(`${url}: ${error.message}`);
    }

    return getProblems(
        feed.files.flatMap(file => {
            const installer = new URL(file.url, url).href;

            // The updater refuses an installer without its signature.
            return [checkFile(installer, file.size), checkFile(`${installer}.asc`)];
        }),
    );
};

export const checkFeed = async feedUrl => {
    const results = await Promise.allSettled(
        FEED_FILES.map(file => checkFeedFile(`${feedUrl}/${file}`)),
    );

    return results.flatMap(({ value, reason }) => value ?? [reason]);
};

export const checkWebsite = async url => {
    const { text } = await request(url);
    const installers = [...text.matchAll(/href="([^"]+\.(?:dmg|exe|AppImage))"/g)];
    if (installers.length === 0) return [new Error(`${url}: no installer links on the page`)];

    return getProblems(installers.map(([, link]) => checkFile(new URL(link, url).href)));
};

const checkExpiration = (subject, expiration, minDays) => {
    const daysLeft = (expiration - Date.now()) / DAY_MS;
    if (Number.isNaN(daysLeft)) throw new InconclusiveError(`${subject}: no expiration date`);
    if (daysLeft < minDays) {
        throw new Error(
            `${subject} expires on ${expiration.toISOString().slice(0, 10)}, ` +
                `${Math.floor(daysLeft)} days left (alert below ${minDays})`,
        );
    }
};

const readCertificate = (host, options) =>
    new Promise((resolve, reject) => {
        const socket = connect({
            host,
            port: 443,
            servername: host,
            // An invalid certificate is reported below, with its reason.
            rejectUnauthorized: false,
            timeout: REQUEST_TIMEOUT_MS,
            ...options,
        });
        socket.on('secureConnect', () => {
            resolve({
                invalidReason: socket.authorizationError,
                expiration: new Date(socket.getPeerCertificate().valid_to),
            });
            socket.destroy();
        });
        socket.on('timeout', () => socket.destroy(new Error('connection timed out')));
        socket.on('error', ({ code, message }) =>
            // The website and feed checks report a server that is down.
            reject(new InconclusiveError(`${host}: ${code ?? message}`)),
        );
    });

export const checkCertificates = (hosts, options) =>
    getProblems(
        hosts.map(async host => {
            const { invalidReason, expiration } = await readCertificate(host, options);
            checkExpiration(`The certificate of ${host}`, expiration, MIN_CERTIFICATE_DAYS);
            if (invalidReason) {
                throw new Error(`The certificate of ${host} is not valid: ${invalidReason}`);
            }
        }),
    );

export const checkDomain = async (domain, rdapUrl = RDAP_URL) => {
    let expiration;
    try {
        const { events } = JSON.parse((await request(`${rdapUrl}${domain}`)).text);
        expiration = events.find(({ eventAction }) => eventAction === 'expiration').eventDate;
    } catch (error) {
        // The registry throttles lookups, and GitHub's runners share their addresses with others.
        throw new InconclusiveError(error.message);
    }
    checkExpiration(`The registration of ${domain}`, new Date(expiration), MIN_DOMAIN_DAYS);

    return [];
};

const runCheck = async ({ name, run }) => {
    const problems = await run().catch(error => [error]);
    const failures = problems.filter(problem => !(problem instanceof InconclusiveError));
    const inconclusiveStatus = problems.length > 0 ? 'unknown' : 'ok';

    return {
        name,
        status: failures.length > 0 ? 'failed' : inconclusiveStatus,
        details: problems.map(({ message }) => message),
    };
};

/** Repeats the checks that did not pass, so that a short outage raises no alert. */
export const runChecks = async (checks, retryDelayMs, attempts = 3) => {
    let results = await Promise.all(checks.map(runCheck));
    for (let attempt = 1; attempt < attempts; attempt++) {
        if (results.every(({ status }) => status === 'ok')) break;
        await sleep(retryDelayMs);
        results = await Promise.all(
            results.map((result, index) =>
                result.status === 'ok' ? result : runCheck(checks[index]),
            ),
        );
    }

    return results;
};

const readUrl = async (path, name) => {
    const source = await readFile(new URL(path, REPOSITORY_ROOT), 'utf8');
    const url = new RegExp(`\\b${name}(?:: | = )'(https://[^']+)'`).exec(source)?.[1];
    if (!url) throw new Error(`${path} has no URL in ${name} any more; update check.mjs`);

    return url;
};

const main = async resultsFile => {
    const stableFeed = await readUrl(AUTO_UPDATER, 'latest');
    const earlyAccessFeed = await readUrl(AUTO_UPDATER, 'preRelease');
    const website = await readUrl(EARLY_ACCESS_DIALOG, 'SUITE_DARK_URL');
    const websiteHost = new URL(website).hostname;
    // The bare domain redirects to the website and has its own certificate.
    const domain = websiteHost.split('.').slice(-2).join('.');
    const hosts = new Set([websiteHost, domain, new URL(stableFeed).hostname]);
    hosts.add(new URL(earlyAccessFeed).hostname);

    // The names are the titles of the issues: renaming one orphans its open issue.
    const checks = [
        { name: 'Website', run: () => checkWebsite(website) },
        { name: 'Stable update feed', run: () => checkFeed(stableFeed) },
        { name: 'Early Access update feed', run: () => checkFeed(earlyAccessFeed) },
        { name: 'TLS certificates', run: () => checkCertificates([...hosts]) },
        { name: 'Domain registration', run: () => checkDomain(domain) },
    ];
    const results = await runChecks(checks, resultsFile ? RETRY_DELAY_MS : LOCAL_RETRY_DELAY_MS);

    for (const { name, status, details } of results) {
        console.log([`${status}: ${name}`, ...details].join('\n  - '));
    }
    if (resultsFile) await writeFile(resultsFile, JSON.stringify(results));
    if (results.some(({ status }) => status === 'failed')) process.exitCode = 1;
};

// The module URL has symlinks resolved, the argument has not.
if (realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv[2]);
