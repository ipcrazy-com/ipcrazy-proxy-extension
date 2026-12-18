import fs from 'node:fs';
import path from 'node:path';

const extensionId =
  process.env.CWS_EXTENSION_ID || 'gconplafmabijincjjiocmlkbgilenoh';
const clientId = process.env.CWS_CLIENT_ID || '';
const clientSecret = process.env.CWS_CLIENT_SECRET || '';
const refreshToken = process.env.CWS_REFRESH_TOKEN || '';
const skipPublish = process.env.CWS_SKIP_PUBLISH === 'true';

const root = process.cwd();
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, 'extension', 'manifest.json'), 'utf8')
);
const zipPath =
  process.env.CWS_ZIP_PATH ||
  path.join(root, 'dist', `ipcrazy-proxy-v${manifest.version}.zip`);

if (!fs.existsSync(zipPath)) {
  console.error(`ZIP not found: ${zipPath}`);
  process.exit(1);
}

if (!clientId || !clientSecret || !refreshToken) {
  console.error(
    'Missing required Chrome Web Store OAuth secrets: CWS_CLIENT_ID, CWS_CLIENT_SECRET, CWS_REFRESH_TOKEN.'
  );
  process.exit(1);
}

async function getAccessToken() {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(
      `OAuth token exchange failed (${res.status}): ${JSON.stringify(data)}`
    );
  }
  return data.access_token;
}

async function uploadPackage(accessToken) {
  const zipBytes = fs.readFileSync(zipPath);
  const res = await fetch(
    `https://www.googleapis.com/upload/chromewebstore/v1.1/items/${encodeURIComponent(extensionId)}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'x-goog-api-version': '2',
        'Content-Type': 'application/zip',
      },
      body: zipBytes,
    }
  );
  const data = await res.json();
  if (!res.ok || data.uploadState === 'FAILURE') {
    throw new Error(
      `CWS upload failed (${res.status}): ${JSON.stringify(data)}`
    );
  }
  return data;
}

async function publishPackage(accessToken) {
  const res = await fetch(
    `https://www.googleapis.com/chromewebstore/v1.1/items/${encodeURIComponent(extensionId)}/publish`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'x-goog-api-version': '2',
        'Content-Length': '0',
      },
    }
  );
  const data = await res.json();
  if (!res.ok || (Array.isArray(data.status) && !data.status.includes('OK'))) {
    throw new Error(
      `CWS publish failed (${res.status}): ${JSON.stringify(data)}`
    );
  }
  return data;
}

const accessToken = await getAccessToken();
const uploadResult = await uploadPackage(accessToken);
console.log(
  `Uploaded ${path.basename(zipPath)} to Chrome Web Store (${extensionId}): uploadState=${uploadResult.uploadState}`
);

if (skipPublish) {
  console.log('CWS_SKIP_PUBLISH=true -> uploaded as draft only.');
} else {
  const publishResult = await publishPackage(accessToken);
  console.log(
    `Submitted ${extensionId} for Chrome Web Store review: status=${JSON.stringify(publishResult.status)}`
  );
}
