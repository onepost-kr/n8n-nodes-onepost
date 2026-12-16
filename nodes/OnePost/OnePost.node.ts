import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

const BASE_URL = 'https://1post.kr/api/v1';
const CREDENTIAL = 'onePostApi';

interface ListResponse {
	data?: IDataObject[];
	next_cursor?: string | null;
	has_more?: boolean;
}

function splitList(value: unknown): string[] {
	if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter((v) => v !== '');
	return String(value ?? '')
		.split(/[\n,]/)
		.map((v) => v.trim())
		.filter((v) => v !== '');
}

function parseJsonField(
	ctx: IExecuteFunctions,
	value: unknown,
	label: string,
	itemIndex: number,
): IDataObject | undefined {
	if (value === undefined || value === null || value === '') return undefined;
	if (typeof value === 'object') return value as IDataObject;
	try {
		return JSON.parse(String(value)) as IDataObject;
	} catch {
		throw new NodeOperationError(ctx.getNode(), label + ' must be valid JSON', { itemIndex });
	}
}

function unwrap(response: unknown): IDataObject | IDataObject[] {
	let res = response;
	if (typeof res === 'string') {
		try {
			res = JSON.parse(res);
		} catch {
			return { raw: String(res) };
		}
	}
	if (res && typeof res === 'object' && 'data' in (res as IDataObject)) {
		return (res as IDataObject).data as IDataObject | IDataObject[];
	}
	return res as IDataObject;
}

export class OnePost implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'OnePost',
		name: 'onePost',
		icon: { light: 'file:onepost.svg', dark: 'file:onepost.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Create drafts, upload media and check publishing status in OnePost',
		defaults: { name: 'OnePost' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: CREDENTIAL, required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Brand', value: 'brand' },
					{ name: 'Draft', value: 'draft' },
					{ name: 'Media', value: 'media' },
					{ name: 'Publishing Job', value: 'job' },
					{ name: 'Webhook', value: 'webhook' },
				],
				default: 'draft',
			},
			// ---------- Account ----------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['account'] } },
				options: [
					{
						name: 'Get',
						value: 'get',
						action: 'Get account and key info',
						description: 'Get the key owner, key scopes and plan',
					},
					{
						name: 'Get Usage',
						value: 'getUsage',
						action: 'Get usage',
						description: 'Get this month usage, plan and rate limit',
					},
				],
				default: 'get',
			},
			// ---------- Brand ----------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['brand'] } },
				options: [
					{
						name: 'Get Channels',
						value: 'getChannels',
						action: 'Get brand channels',
						description: 'List the channels of a brand and their connection status',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						action: 'Get many brands',
						description: 'List brands (clients)',
					},
				],
				default: 'getAll',
			},
			// ---------- Draft ----------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['draft'] } },
				options: [
					{
						name: 'Create',
						value: 'create',
						action: 'Create a draft',
						description: 'Create a draft. A person must approve it in OnePost before it is published.',
					},
					{
						name: 'Get',
						value: 'get',
						action: 'Get a draft',
						description: 'Get a draft and its approval status',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						action: 'Get many drafts',
						description: 'List drafts',
					},
					{
						name: 'Request Approval',
						value: 'requestApproval',
						action: 'Request approval for a draft',
						description: 'Get the approval URL of a draft. This does not publish.',
					},
					{
						name: 'Update',
						value: 'update',
						action: 'Update a draft',
						description: 'Update a draft that has not been approved yet',
					},
				],
				default: 'create',
			},
			// ---------- Media ----------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['media'] } },
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						action: 'Get many media files',
						description: 'List uploaded media files',
					},
					{
						name: 'Upload From Binary',
						value: 'uploadBinary',
						action: 'Upload a media file',
						description: 'Upload a binary file from the workflow',
					},
					{
						name: 'Upload From URL',
						value: 'uploadUrl',
						action: 'Upload media from ur ls',
						description: 'Import media files from public URLs',
					},
				],
				default: 'uploadUrl',
			},
			// ---------- Job ----------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['job'] } },
				options: [
					{
						name: 'Get',
						value: 'get',
						action: 'Get a publishing job',
						description: 'Get a publishing job and its per-channel results',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						action: 'Get many publishing jobs',
						description: 'List publishing jobs',
					},
				],
				default: 'get',
			},
			// ---------- Webhook ----------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['webhook'] } },
				options: [
					{
						name: 'Create',
						value: 'create',
						action: 'Create a webhook',
						description: 'Register an HTTPS webhook endpoint',
					},
					{ name: 'Delete', value: 'delete', action: 'Delete a webhook' },
					{ name: 'Get', value: 'get', action: 'Get a webhook' },
					{ name: 'Get Many', value: 'getAll', action: 'Get many webhooks' },
					{
						name: 'Send Test',
						value: 'test',
						action: 'Send a test webhook',
						description: 'Send a webhook.test event to the endpoint',
					},
				],
				default: 'getAll',
			},

			// ---------- Shared: brand ----------
			{
				displayName: 'Brand Name or ID',
				name: 'clientId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getBrands' },
				default: '',
				required: true,
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				displayOptions: {
					show: {
						resource: ['draft', 'media', 'brand'],
						operation: ['create', 'uploadUrl', 'uploadBinary', 'getChannels'],
					},
				},
			},

			// ---------- Draft: create ----------
			{
				displayName: 'Media Type',
				name: 'mediaType',
				type: 'options',
				options: [
					{ name: 'Images', value: 'images' },
					{ name: 'Text', value: 'text' },
					{ name: 'Video', value: 'video' },
				],
				default: 'images',
				required: true,
				displayOptions: { show: { resource: ['draft'], operation: ['create'] } },
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['draft'], operation: ['create'] } },
				options: [
					{
						displayName: 'Caption',
						name: 'caption',
						type: 'string',
						typeOptions: { rows: 4 },
						default: '',
					},
					{
						displayName: 'Channels',
						name: 'channels',
						type: 'string',
						default: '',
						placeholder: 'instagram, youtube',
						description:
							'Comma-separated channel IDs. Leave empty to use all connected healthy channels.',
					},
					{
						displayName: 'Cover Image Upload ID',
						name: 'coverImageUploadId',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Idempotency Key',
						name: 'idempotencyKey',
						type: 'string',
						default: '',
						description: 'Same key with the same body returns the first response for 24 hours',
					},
					{
						displayName: 'Media Upload IDs',
						name: 'uploadIds',
						type: 'string',
						default: '',
						description: 'Comma-separated upload IDs returned by the media upload operations (max 20)',
					},
					{
						displayName: 'Publish Options (JSON)',
						name: 'publishOptions',
						type: 'json',
						default: '',
						description: 'Channel-specific publish options as a JSON object',
					},
					{
						displayName: 'Scheduled At',
						name: 'scheduledAt',
						type: 'string',
						default: '',
						placeholder: '2026-12-16T09:00',
						description: 'Korea time, format YYYY-MM-DDTHH:mm, at most 3 days ahead',
					},
					{ displayName: 'Title', name: 'title', type: 'string', default: '' },
					{
						displayName: 'YouTube Thumbnail Upload ID',
						name: 'youtubeThumbnailUploadId',
						type: 'string',
						default: '',
					},
				],
			},

			// ---------- Draft: get / update / request approval ----------
			{
				displayName: 'Draft ID',
				name: 'draftId',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: { resource: ['draft'], operation: ['get', 'update', 'requestApproval'] },
				},
			},
			{
				displayName: 'Expected Version',
				name: 'expectedVersion',
				type: 'number',
				default: 1,
				required: true,
				description:
					'Current version of the draft (field "version" from Get a Draft). The update is rejected if the draft changed.',
				displayOptions: { show: { resource: ['draft'], operation: ['update'] } },
			},
			{
				displayName: 'Update Fields',
				name: 'updateFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['draft'], operation: ['update'] } },
				options: [
					{
						displayName: 'Caption',
						name: 'caption',
						type: 'string',
						typeOptions: { rows: 4 },
						default: '',
					},
					{
						displayName: 'Channels',
						name: 'channels',
						type: 'string',
						default: '',
						description: 'Comma-separated channel IDs',
					},
					{
						displayName: 'Media Type',
						name: 'mediaType',
						type: 'options',
						options: [
							{ name: 'Images', value: 'images' },
							{ name: 'Text', value: 'text' },
							{ name: 'Video', value: 'video' },
						],
						default: 'images',
					},
					{
						displayName: 'Media Upload IDs',
						name: 'uploadIds',
						type: 'string',
						default: '',
						description: 'Comma-separated upload IDs',
					},
					{
						displayName: 'Publish Options (JSON)',
						name: 'publishOptions',
						type: 'json',
						default: '',
					},
					{
						displayName: 'Scheduled At',
						name: 'scheduledAt',
						type: 'string',
						default: '',
						placeholder: '2026-12-16T09:00',
						description: 'Korea time, format YYYY-MM-DDTHH:mm',
					},
					{ displayName: 'Title', name: 'title', type: 'string', default: '' },
				],
			},

			// ---------- Media ----------
			{
				displayName: 'Media URLs',
				name: 'urls',
				type: 'string',
				typeOptions: { rows: 3 },
				default: '',
				required: true,
				placeholder: 'https://example.com/photo.jpg',
				description:
					'Public HTTPS URLs of images or videos, one per line or comma-separated (max 20)',
				displayOptions: { show: { resource: ['media'], operation: ['uploadUrl'] } },
			},
			{
				displayName: 'Input Binary Field',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				required: true,
				hint: 'The name of the input binary field containing the file to upload',
				displayOptions: { show: { resource: ['media'], operation: ['uploadBinary'] } },
			},

			// ---------- Job ----------
			{
				displayName: 'Job ID',
				name: 'jobId',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { resource: ['job'], operation: ['get'] } },
			},

			// ---------- Webhook ----------
			{
				displayName: 'Webhook ID',
				name: 'webhookId',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: { resource: ['webhook'], operation: ['get', 'delete', 'test'] },
				},
			},
			{
				displayName: 'Endpoint URL',
				name: 'webhookUrl',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'https://example.com/webhook',
				description: 'HTTPS URL that receives the events',
				displayOptions: { show: { resource: ['webhook'], operation: ['create'] } },
			},
			{
				displayName: 'Events',
				name: 'webhookEvents',
				type: 'multiOptions',
				options: [
					{ name: 'All Events', value: '*' },
					{ name: 'Channel Disconnected', value: 'channel.disconnected' },
					{ name: 'Channel Post Failed', value: 'post.channel_failed' },
					{ name: 'Channel Post Published', value: 'post.channel_published' },
					{ name: 'Draft Approved', value: 'draft.approved' },
					{ name: 'Draft Created', value: 'draft.created' },
					{ name: 'Post Failed', value: 'post.failed' },
					{ name: 'Post Published', value: 'post.published' },
				],
				default: ['post.published', 'post.failed'],
				required: true,
				displayOptions: { show: { resource: ['webhook'], operation: ['create'] } },
			},
			{
				displayName: 'Webhook Options',
				name: 'webhookOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['webhook'], operation: ['create'] } },
				options: [
					{
						displayName: 'Brand ID',
						name: 'clientId',
						type: 'string',
						default: '',
						description: 'Only receive events of this brand',
					},
					{ displayName: 'Description', name: 'description', type: 'string', default: '' },
				],
			},

			// ---------- List filters ----------
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				displayOptions: {
					show: {
						resource: ['draft', 'media', 'job'],
						operation: ['getAll'],
					},
				},
				options: [
					{
						displayName: 'Brand Name or ID',
						name: 'clientId',
						type: 'options',
						typeOptions: { loadOptionsMethod: 'getBrands' },
						default: '',
						description:
							'Only return items of this brand. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
					},
					{
						displayName: 'Status',
						name: 'status',
						type: 'options',
						displayOptions: { show: { '/resource': ['draft'] } },
						options: [
							{ name: 'Approved', value: 'approved' },
							{ name: 'Approving', value: 'approving' },
							{ name: 'Expired', value: 'expired' },
							{ name: 'Needs Approval', value: 'needs_approval' },
							{ name: 'Rejected', value: 'rejected' },
						],
						default: 'needs_approval',
						description: 'Only return drafts with this status',
					},
				],
			},

			// ---------- Lists ----------
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: false,
				description: 'Whether to return all results or only up to a given limit',
				displayOptions: {
					show: {
						resource: ['brand', 'draft', 'media', 'job', 'webhook'],
						operation: ['getAll'],
					},
				},
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 50,
				description: 'Max number of results to return',
				displayOptions: {
					show: {
						resource: ['brand', 'draft', 'media', 'job', 'webhook'],
						operation: ['getAll'],
						returnAll: [false],
					},
				},
			},
		],
	};

	methods = {
		loadOptions: {
			async getBrands(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const options: INodePropertyOptions[] = [];
				let cursor: string | undefined;
				for (let page = 0; page < 20; page++) {
					const qs: IDataObject = { limit: 100 };
					if (cursor) qs.cursor = cursor;
					const res = (await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL, {
						method: 'GET',
						url: BASE_URL + '/clients',
						qs,
						json: true,
					})) as ListResponse;
					for (const c of res.data ?? []) {
						options.push({ name: String(c.name ?? c.id), value: String(c.id) });
					}
					if (!res.has_more || !res.next_cursor) break;
					cursor = res.next_cursor;
				}
				return options;
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const request = async (options: IHttpRequestOptions): Promise<unknown> =>
			await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL, {
				json: true,
				...options,
			});

		const listAll = async (
			path: string,
			qs: IDataObject,
			returnAll: boolean,
			limit: number,
		): Promise<IDataObject[]> => {
			const out: IDataObject[] = [];
			let cursor: string | undefined;
			for (let page = 0; page < 1000; page++) {
				const pageSize = returnAll ? 100 : Math.min(100, Math.max(1, limit - out.length));
				const query: IDataObject = { ...qs, limit: pageSize };
				if (cursor) query.cursor = cursor;
				const res = (await request({
					method: 'GET',
					url: BASE_URL + path,
					qs: query,
				})) as ListResponse;
				out.push(...(res.data ?? []));
				if (!returnAll && out.length >= limit) return out.slice(0, limit);
				if (!res.has_more || !res.next_cursor) break;
				cursor = res.next_cursor;
			}
			return out;
		};

		const push = (value: IDataObject | IDataObject[], itemIndex: number) => {
			const arr = Array.isArray(value) ? value : [value];
			for (const v of arr) returnData.push({ json: v, pairedItem: { item: itemIndex } });
		};

		for (let i = 0; i < items.length; i++) {
			const resource = this.getNodeParameter('resource', i) as string;
			const operation = this.getNodeParameter('operation', i) as string;
			try {
				let result: IDataObject | IDataObject[] = {};

				if (resource === 'account') {
					result = unwrap(
						await request({
							method: 'GET',
							url: BASE_URL + (operation === 'getUsage' ? '/usage' : '/me'),
						}),
					);
				} else if (resource === 'brand' && operation === 'getAll') {
					result = await listAll(
						'/clients',
						{},
						this.getNodeParameter('returnAll', i) as boolean,
						this.getNodeParameter('limit', i, 50) as number,
					);
				} else if (resource === 'brand' && operation === 'getChannels') {
					const clientId = this.getNodeParameter('clientId', i) as string;
					const res = (await request({
						method: 'GET',
						url: BASE_URL + '/clients/' + encodeURIComponent(clientId) + '/channels',
					})) as IDataObject;
					const channels = (res.data as IDataObject[]) ?? [];
					result = channels.map((c) => ({ ...c, defaultChannels: res.defaultChannels }));
				} else if (resource === 'draft') {
					if (operation === 'create') {
						const extra = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
						const body: IDataObject = {
							clientId: this.getNodeParameter('clientId', i) as string,
							mediaType: this.getNodeParameter('mediaType', i) as string,
						};
						if (extra.caption) body.caption = extra.caption;
						if (extra.title) body.title = extra.title;
						if (extra.channels) body.channels = splitList(extra.channels);
						if (extra.uploadIds) body.uploadIds = splitList(extra.uploadIds);
						if (extra.scheduledAt) body.scheduledAt = extra.scheduledAt;
						if (extra.coverImageUploadId) body.coverImageUploadId = extra.coverImageUploadId;
						if (extra.youtubeThumbnailUploadId)
							body.youtubeThumbnailUploadId = extra.youtubeThumbnailUploadId;
						const po = parseJsonField(this, extra.publishOptions, 'Publish Options', i);
						if (po) body.publishOptions = po;
						const headers: IDataObject = {};
						if (extra.idempotencyKey) headers['Idempotency-Key'] = String(extra.idempotencyKey);
						result = unwrap(
							await request({ method: 'POST', url: BASE_URL + '/drafts', body, headers }),
						);
					} else if (operation === 'get') {
						const draftId = this.getNodeParameter('draftId', i) as string;
						result = unwrap(
							await request({
								method: 'GET',
								url: BASE_URL + '/drafts/' + encodeURIComponent(draftId),
							}),
						);
					} else if (operation === 'getAll') {
						const qs: IDataObject = {};
						const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
						if (filters.clientId) qs.clientId = filters.clientId;
						if (filters.status) qs.status = filters.status;
						result = await listAll(
							'/drafts',
							qs,
							this.getNodeParameter('returnAll', i) as boolean,
							this.getNodeParameter('limit', i, 50) as number,
						);
					} else if (operation === 'update') {
						const draftId = this.getNodeParameter('draftId', i) as string;
						const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
						const body: IDataObject = {
							expectedVersion: this.getNodeParameter('expectedVersion', i) as number,
						};
						for (const key of ['caption', 'title', 'mediaType', 'scheduledAt']) {
							if (fields[key] !== undefined) body[key] = fields[key];
						}
						if (fields.channels !== undefined) body.channels = splitList(fields.channels);
						if (fields.uploadIds !== undefined) body.uploadIds = splitList(fields.uploadIds);
						const po = parseJsonField(this, fields.publishOptions, 'Publish Options', i);
						if (po) body.publishOptions = po;
						result = unwrap(
							await request({
								method: 'PATCH',
								url: BASE_URL + '/drafts/' + encodeURIComponent(draftId),
								body,
							}),
						);
					} else if (operation === 'requestApproval') {
						const draftId = this.getNodeParameter('draftId', i) as string;
						result = unwrap(
							await request({
								method: 'POST',
								url:
									BASE_URL + '/drafts/' + encodeURIComponent(draftId) + '/publish-request',
							}),
						);
					}
				} else if (resource === 'media') {
					if (operation === 'getAll') {
						const qs: IDataObject = {};
						const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
						if (filters.clientId) qs.clientId = filters.clientId;
						result = await listAll(
							'/media',
							qs,
							this.getNodeParameter('returnAll', i) as boolean,
							this.getNodeParameter('limit', i, 50) as number,
						);
					} else if (operation === 'uploadUrl') {
						const urls = splitList(this.getNodeParameter('urls', i));
						if (urls.length === 0)
							throw new NodeOperationError(this.getNode(), 'At least one media URL is required', {
								itemIndex: i,
							});
						const body: IDataObject = {
							clientId: this.getNodeParameter('clientId', i) as string,
							urls,
						};
						result = unwrap(await request({ method: 'POST', url: BASE_URL + '/media', body }));
					} else if (operation === 'uploadBinary') {
						const prop = this.getNodeParameter('binaryPropertyName', i, 'data') as string;
						const binary = this.helpers.assertBinaryData(i, prop);
						const buffer = await this.helpers.getBinaryDataBuffer(i, prop);
						const form = new FormData();
						form.append('clientId', this.getNodeParameter('clientId', i) as string);
						form.append(
							'file',
							new Blob([new Uint8Array(buffer)], {
								type: binary.mimeType || 'application/octet-stream',
							}),
							binary.fileName || 'upload',
						);
						result = unwrap(
							await request({
								method: 'POST',
								url: BASE_URL + '/media',
								body: form,
								json: false,
								headers: { Accept: 'application/json' },
							}),
						);
					}
				} else if (resource === 'job') {
					if (operation === 'get') {
						const jobId = this.getNodeParameter('jobId', i) as string;
						result = unwrap(
							await request({
								method: 'GET',
								url: BASE_URL + '/jobs/' + encodeURIComponent(jobId),
							}),
						);
					} else {
						const qs: IDataObject = {};
						const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
						if (filters.clientId) qs.clientId = filters.clientId;
						result = await listAll(
							'/jobs',
							qs,
							this.getNodeParameter('returnAll', i) as boolean,
							this.getNodeParameter('limit', i, 50) as number,
						);
					}
				} else if (resource === 'webhook') {
					const webhookId = ['get', 'delete', 'test'].includes(operation)
						? (this.getNodeParameter('webhookId', i) as string)
						: '';
					const path = '/webhooks/' + encodeURIComponent(webhookId);
					if (operation === 'create') {
						const opts = this.getNodeParameter('webhookOptions', i, {}) as IDataObject;
						const body: IDataObject = {
							url: this.getNodeParameter('webhookUrl', i) as string,
							events: this.getNodeParameter('webhookEvents', i) as string[],
						};
						if (opts.clientId) body.clientId = opts.clientId;
						if (opts.description) body.description = opts.description;
						result = unwrap(
							await request({ method: 'POST', url: BASE_URL + '/webhooks', body }),
						);
					} else if (operation === 'getAll') {
						result = await listAll(
							'/webhooks',
							{},
							this.getNodeParameter('returnAll', i) as boolean,
							this.getNodeParameter('limit', i, 50) as number,
						);
					} else if (operation === 'get') {
						result = unwrap(await request({ method: 'GET', url: BASE_URL + path }));
					} else if (operation === 'delete') {
						result = unwrap(
							await request({ method: 'DELETE' as IHttpRequestMethods, url: BASE_URL + path }),
						);
					} else if (operation === 'test') {
						result = unwrap(await request({ method: 'POST', url: BASE_URL + path + '/test' }));
					}
				}

				push(result ?? {}, i);
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	};
}
