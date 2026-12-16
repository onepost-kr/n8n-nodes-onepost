// Unit tests (node:test). Run: npm test  (builds first)
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const sig = require('../dist/nodes/OnePost/signature.js');
const { OnePost } = require('../dist/nodes/OnePost/OnePost.node.js');
const { OnePostTrigger } = require('../dist/nodes/OnePost/OnePostTrigger.node.js');
const { OnePostApi } = require('../dist/credentials/OnePostApi.credentials.js');

// The signing secret used below is a dummy test value, not a real credential.
const TEST_SECRET = 'whsec_unit_test_dummy';

function sign(secret, t, body) {
	return 't=' + t + ',v1=' + crypto.createHmac('sha256', secret).update(String(t) + '.').update(body).digest('hex');
}

test('HMAC-SHA256 matches node:crypto for ascii, unicode and long keys', () => {
	const cases = [
		['key', 'The quick brown fox jumps over the lazy dog'],
		['', ''],
		[TEST_SECRET, '1700000000.{"type":"post.published","data":{"title":"한글 캡션 🎉"}}'],
		['x'.repeat(200), 'long key'],
	];
	for (const [k, m] of cases) {
		const expected = crypto.createHmac('sha256', k).update(m, 'utf8').digest('hex');
		assert.equal(sig.hmacSha256Hex(k, sig.utf8Bytes(m)), expected);
	}
});

test('verifyOnePostSignature accepts a valid signature and rejects tampering', () => {
	const body = Buffer.from(JSON.stringify({ id: 'evt_1', type: 'post.published', data: { title: '테스트' } }));
	const now = 1800000000;
	const header = sign(TEST_SECRET, now, body);
	assert.equal(sig.verifyOnePostSignature(TEST_SECRET, header, body, 300, now + 10).ok, true);
	assert.equal(sig.verifyOnePostSignature('other', header, body, 300, now).ok, false);
	assert.equal(sig.verifyOnePostSignature(TEST_SECRET, header, Buffer.from('{}'), 300, now).ok, false);
	assert.equal(sig.verifyOnePostSignature(TEST_SECRET, header, body, 300, now + 1000).ok, false);
	assert.equal(sig.verifyOnePostSignature(TEST_SECRET, undefined, body, 300, now).ok, false);
	assert.equal(sig.verifyOnePostSignature(TEST_SECRET, 't=abc,v1=00', body, 300, now).ok, false);
});

test('credential sends the API key as a Bearer token and tests against /me', () => {
	const c = new OnePostApi();
	assert.equal(c.name, 'onePostApi');
	assert.equal(c.authenticate.properties.headers.Authorization, '=Bearer {{$credentials.apiKey}}');
	assert.equal(c.test.request.url, '/me');
	assert.equal(c.properties[0].typeOptions.password, true);
});

function makeExecuteCtx(params, responses, calls) {
	return {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, _i, fallback) => (name in params ? params[name] : fallback),
		getNode: () => ({ name: 'OnePost' }),
		continueOnFail: () => false,
		helpers: {
			httpRequestWithAuthentication: async function (_cred, opts) {
				calls.push(opts);
				return responses.shift();
			},
		},
	};
}

test('Draft > Create posts the draft body and unwraps data', async () => {
	const calls = [];
	const ctx = makeExecuteCtx(
		{
			resource: 'draft',
			operation: 'create',
			clientId: 'cl_1',
			mediaType: 'images',
			additionalFields: { caption: 'hello', channels: 'instagram, youtube', uploadIds: 'up_1\nu p_2'.replace(' ', ''), idempotencyKey: 'k1' },
		},
		[{ data: { id: 'dr_1', status: 'needs_approval', approvalUrl: 'https://1post.kr/a' } }],
		calls,
	);
	const out = await new OnePost().execute.call(ctx);
	assert.equal(calls[0].method, 'POST');
	assert.equal(calls[0].url, 'https://1post.kr/api/v1/drafts');
	assert.deepEqual(calls[0].body, {
		clientId: 'cl_1',
		mediaType: 'images',
		caption: 'hello',
		channels: ['instagram', 'youtube'],
		uploadIds: ['up_1', 'up_2'],
	});
	assert.equal(calls[0].headers['Idempotency-Key'], 'k1');
	assert.equal(out[0][0].json.id, 'dr_1');
});

test('Draft > Get Many follows next_cursor when Return All is on', async () => {
	const calls = [];
	const ctx = makeExecuteCtx(
		{ resource: 'draft', operation: 'getAll', filters: { status: 'approved' }, returnAll: true },
		[
			{ data: [{ id: 'd1' }, { id: 'd2' }], next_cursor: 'c2', has_more: true },
			{ data: [{ id: 'd3' }], next_cursor: null, has_more: false },
		],
		calls,
	);
	const out = await new OnePost().execute.call(ctx);
	assert.equal(calls.length, 2);
	assert.equal(calls[0].qs.status, 'approved');
	assert.equal(calls[1].qs.cursor, 'c2');
	assert.deepEqual(out[0].map((o) => o.json.id), ['d1', 'd2', 'd3']);
});

test('Draft > Request Approval calls publish-request (does not publish)', async () => {
	const calls = [];
	const ctx = makeExecuteCtx(
		{ resource: 'draft', operation: 'requestApproval', draftId: 'dr_9' },
		[{ data: { draftId: 'dr_9', approvalUrl: 'https://1post.kr/approve/dr_9' } }],
		calls,
	);
	const out = await new OnePost().execute.call(ctx);
	assert.equal(calls[0].url, 'https://1post.kr/api/v1/drafts/dr_9/publish-request');
	assert.equal(out[0][0].json.approvalUrl, 'https://1post.kr/approve/dr_9');
});

test('Media > Upload From URL sends urls array', async () => {
	const calls = [];
	const ctx = makeExecuteCtx(
		{ resource: 'media', operation: 'uploadUrl', clientId: 'cl_1', urls: 'https://example.com/a.jpg\nhttps://example.com/b.jpg' },
		[{ data: [{ id: 'up_1' }, { id: 'up_2' }] }],
		calls,
	);
	const out = await new OnePost().execute.call(ctx);
	assert.deepEqual(calls[0].body, { clientId: 'cl_1', urls: ['https://example.com/a.jpg', 'https://example.com/b.jpg'] });
	assert.equal(out[0].length, 2);
});

function makeHookCtx(params, staticData, responses, calls) {
	return {
		getWorkflowStaticData: () => staticData,
		getNodeWebhookUrl: () => params.__url ?? 'https://n8n.example.com/webhook/abc/webhook',
		getNodeParameter: (name, fallback) => (name in params ? params[name] : fallback),
		getNode: () => ({ name: 'OnePost Trigger' }),
		logger: { warn: () => {}, debug: () => {} },
		helpers: {
			httpRequestWithAuthentication: async function (_cred, opts) {
				calls.push(opts);
				const r = responses.shift();
				if (r instanceof Error) throw r;
				return r;
			},
		},
	};
}

test('Trigger registers and deletes the webhook through the API', async () => {
	const calls = [];
	const sd = {};
	const node = new OnePostTrigger();
	const ctx = makeHookCtx({ events: ['post.published'], options: { clientId: 'cl_2' } }, sd, [{ data: { id: 'we_1', secret: 'whsec_dummy_created' } }, {}], calls);
	assert.equal(await node.webhookMethods.default.create.call(ctx), true);
	assert.equal(calls[0].url, 'https://1post.kr/api/v1/webhooks');
	assert.deepEqual(calls[0].body.events, ['post.published']);
	assert.equal(calls[0].body.clientId, 'cl_2');
	assert.equal(sd.webhookId, 'we_1');
	assert.equal(await node.webhookMethods.default.delete.call(ctx), true);
	assert.equal(calls[1].method, 'DELETE');
	assert.equal(calls[1].url, 'https://1post.kr/api/v1/webhooks/we_1');
	assert.equal(sd.webhookId, undefined);
});

test('Trigger refuses non-HTTPS webhook URLs', async () => {
	const node = new OnePostTrigger();
	const ctx = makeHookCtx({ events: ['*'], options: {}, __url: 'http://localhost:5678/webhook/x' }, {}, [], []);
	await assert.rejects(() => node.webhookMethods.default.create.call(ctx), /HTTPS/);
});

function makeWebhookCtx(body, raw, header, sd, options) {
	const sent = {};
	return {
		sent,
		getRequestObject: () => ({ rawBody: raw }),
		getResponseObject: () => ({
			status(code) {
				sent.status = code;
				return this;
			},
			send(msg) {
				sent.body = msg;
			},
		}),
		getHeaderData: () => ({ 'onepost-signature': header }),
		getNodeParameter: () => options,
		getWorkflowStaticData: () => sd,
		getBodyData: () => body,
		helpers: { returnJsonArray: (b) => [{ json: b }] },
	};
}

test('Trigger webhook verifies the signature before emitting the event', async () => {
	const node = new OnePostTrigger();
	const event = { id: 'evt_2', type: 'post.failed', data: { jobId: 'job_1' } };
	const raw = Buffer.from(JSON.stringify(event));
	const now = Math.floor(Date.now() / 1000);
	const sd = { webhookSecret: TEST_SECRET };

	const ok = makeWebhookCtx(event, raw, sign(TEST_SECRET, now, raw), sd, {});
	const res = await node.webhook.call(ok);
	assert.equal(res.workflowData[0][0].json.type, 'post.failed');

	const bad = makeWebhookCtx(event, raw, sign('wrong', now, raw), sd, {});
	const res2 = await node.webhook.call(bad);
	assert.equal(res2.noWebhookResponse, true);
	assert.equal(bad.sent.status, 401);

	const off = makeWebhookCtx(event, raw, 'garbage', sd, { verifySignature: false });
	const res3 = await node.webhook.call(off);
	assert.equal(res3.workflowData[0][0].json.id, 'evt_2');
});
