// Suite Dark: turns the results of check.mjs into GitHub issues, one per failing check: opens it, keeps its text
// current while the check fails and closes it once the check passes. Runs in suite-dark-monitor.yml only.

import { readFile } from 'node:fs/promises';

const {
    GITHUB_API_URL,
    GITHUB_REPOSITORY,
    GITHUB_REPOSITORY_OWNER,
    GITHUB_RUN_ID,
    GITHUB_SERVER_URL,
    GITHUB_TOKEN,
} = process.env;
const REPOSITORY_URL = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}`;
const RUN_URL = `${REPOSITORY_URL}/actions/runs/${GITHUB_RUN_ID}`;

const callApi = async (method, path, body) => {
    const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, {
        method,
        headers: {
            accept: 'application/vnd.github+json',
            authorization: `Bearer ${GITHUB_TOKEN}`,
        },
        body: body && JSON.stringify(body),
    });
    if (!response.ok) {
        throw new Error(`${method} ${path}: HTTP ${response.status} ${await response.text()}`);
    }

    return response.json();
};

const getIssueBody = details => `The scheduled check fails, also when repeated:

\`\`\`
${details.join('\n').replaceAll('`', "'").slice(0, 10_000)}
\`\`\`

[What to do](${REPOSITORY_URL}/blob/main/SUITE_DARK.md#monitoring) · [Latest failed run](${RUN_URL})

This text follows the latest run. The issue closes itself once the check passes.`;

const results = JSON.parse(await readFile(process.argv[2], 'utf8'));
// Anyone can open an issue with the same title, so only the workflow's own issues count.
const openIssues = await callApi(
    'GET',
    `issues?state=open&per_page=100&creator=${encodeURIComponent('github-actions[bot]')}`,
);

for (const { name, status, details } of results) {
    const title = `Monitoring: ${name}`;
    const issue = openIssues.find(openIssue => openIssue.title === title);

    if (status === 'failed' && issue) {
        await callApi('PATCH', `issues/${issue.number}`, { body: getIssueBody(details) });
        console.log(`Still failing: ${title}, issue ${issue.number}`);
    } else if (status === 'failed') {
        const { number } = await callApi('POST', 'issues', {
            title,
            body: getIssueBody(details),
            assignees: [GITHUB_REPOSITORY_OWNER],
        });
        console.log(`Opened: ${title}, issue ${number}`);
    } else if (status === 'ok' && issue) {
        await callApi('POST', `issues/${issue.number}/comments`, {
            body: `The check passes again: ${RUN_URL}`,
        });
        await callApi('PATCH', `issues/${issue.number}`, { state: 'closed' });
        console.log(`Recovered: ${title}, issue ${issue.number}`);
    } else if (status === 'unknown') {
        console.log(`::warning title=${title}::No result, issues unchanged: ${details.join(', ')}`);
    }
}
