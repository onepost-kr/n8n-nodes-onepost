import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { verifyOnePostSignature } from './signature';

const BASE_URL = 'https://1post.kr/api/v1';
const CREDENTIAL = 'onePostApi';

export class OnePostTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'OnePost Trigger',
		name: 'onePostTrigger',
		icon: { light: 'file:onepost.svg', dark: 'file:onepost.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description:
			'Starts the workflow when a OnePost event happens (draft, publishing result, channel status)',
		defaults: { name: 'OnePost Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: CREDENTIAL, required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['post.published', 'post.failed'],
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
				description:
					'Events that start this workflow. The API key needs the "Manage webhooks (webhooks:write)" scope.',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Brand ID',
						name: 'clientId',
						type: 'string',
						default: '',
						description: 'Only receive events of this brand. Leave empty for all brands.',
					},
					{
						displayName: 'Include Test Events',
						name: 'includeTestEvents',
						type: 'boolean',
						default: true,
						description: 'Whether to also start the workflow for webhook.test events sent with "Send Test"',
					},
					{
						displayName: 'Verify Signature',
						name: 'verifySignature',
						type: 'boolean',
						default: true,
						description: 'Whether to reject requests whose OnePost-Signature header does not match the signing secret of the webhook created by this node',
					},
				],
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				if (!data.webhookId) return false;
				try {
					const res = (await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL, {
						method: 'GET',
						url: BASE_URL + '/webhooks/' + encodeURIComponent(String(data.webhookId)),
						json: true,
					})) as IDataObject;
					const hook = (res.data ?? {}) as IDataObject;
					return hook.url === this.getNodeWebhookUrl('default');
				} catch (error) {
					this.logger.debug(
						'OnePost Trigger: stored webhook not found, creating a new one: ' +
							(error as Error).message,
					);
					delete data.webhookId;
					delete data.webhookSecret;
					return false;
				}
			},
			async create(this: IHookFunctions): Promise<boolean> {
				const webhookUrl = this.getNodeWebhookUrl('default');
				if (!webhookUrl || !webhookUrl.startsWith('https://')) {
					throw new NodeOperationError(
						this.getNode(),
						'OnePost only sends webhooks to HTTPS URLs. The n8n webhook URL must start with https://',
					);
				}
				const body: IDataObject = {
					url: webhookUrl,
					events: this.getNodeParameter('events') as string[],
					description: 'Created by n8n OnePost Trigger',
				};
				const options = this.getNodeParameter('options', {}) as IDataObject;
				if (options.clientId) body.clientId = options.clientId;
				const res = (await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL, {
					method: 'POST',
					url: BASE_URL + '/webhooks',
					body,
					json: true,
				})) as IDataObject;
				const hook = (res.data ?? {}) as IDataObject;
				if (!hook.id) return false;
				const data = this.getWorkflowStaticData('node');
				data.webhookId = hook.id;
				if (hook.secret) data.webhookSecret = hook.secret;
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				if (data.webhookId) {
					try {
						await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL, {
							method: 'DELETE',
							url: BASE_URL + '/webhooks/' + encodeURIComponent(String(data.webhookId)),
							json: true,
						});
					} catch (error) {
						// The webhook may already be gone (deleted in OnePost); clear local state either way.
						this.logger.warn(
							'OnePost Trigger: could not delete webhook ' +
								String(data.webhookId) +
								': ' +
								(error as Error).message,
						);
					}
					delete data.webhookId;
					delete data.webhookSecret;
				}
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const res = this.getResponseObject();
		const headers = this.getHeaderData() as IDataObject;
		const options = this.getNodeParameter('options', {}) as IDataObject;

		if ((options.verifySignature ?? true) as boolean) {
			const data = this.getWorkflowStaticData('node');
			const secret = String(data.webhookSecret ?? '');
			let raw: Uint8Array | undefined = req.rawBody;
			if (!raw && typeof req.readRawBody === 'function') {
				await req.readRawBody();
				raw = req.rawBody;
			}
			if (!raw) {
				res.status(400).send('Raw body unavailable; cannot verify signature');
				return { noWebhookResponse: true };
			}
			const check = verifyOnePostSignature(
				secret,
				headers['onepost-signature'] as string | undefined,
				raw,
			);
			if (!check.ok) {
				res.status(401).send('Invalid signature: ' + check.reason);
				return { noWebhookResponse: true };
			}
		}

		const body = this.getBodyData() as IDataObject;
		const type = String(body.type ?? headers['onepost-event'] ?? '');
		if (type === 'webhook.test' && !((options.includeTestEvents ?? true) as boolean)) {
			return {};
		}

		return {
			workflowData: [this.helpers.returnJsonArray(body)],
		};
	};
}
